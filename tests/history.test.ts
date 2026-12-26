import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, it, type TestContext } from "node:test";
import { loadConfig } from "../src/config.js";
import { ScheduleHistory } from "../src/history.js";
import { createProviders } from "../src/providers/index.js";
import { SportsScheduleService } from "../src/service.js";
import type { SportEvent } from "../src/types.js";

function tempFile(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sports-history-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return path.join(dir, "nested", "history.jsonl");
}

function event(hour: number, overrides: Partial<SportEvent> = {}): SportEvent {
  return {
    id: "test:1",
    sport: "football",
    competition: { id: "test:PD", name: "LaLiga" },
    homeTeam: { name: "Real Betis" },
    awayTeam: { name: "Alavés" },
    startTimeUtc: null,
    date: "2027-01-03",
    scheduleStatus: "provisional",
    source: {
      provider: "test",
      attribution: "Test",
      fetchedAt: `2026-12-26T${String(hour).padStart(2, "0")}:00:00.000Z`,
    },
    ...overrides,
  };
}

const confirmed = {
  date: "2027-01-04",
  startTimeUtc: "2027-01-04T20:00:00.000Z",
  scheduleStatus: "confirmed",
} as const;

describe("ScheduleHistory", () => {
  it("reports a change once and keeps it across restarts", (t) => {
    const file = tempFile(t);
    const history = new ScheduleHistory(file);
    history.record([event(1)]);
    history.record([event(2)]);
    assert.deepEqual(history.changesFor(event(2)), []);

    history.record([event(3, confirmed)]);
    history.record([event(4, confirmed)]);
    const expected = [
      {
        detectedAt: "2026-12-26T03:00:00.000Z",
        from: { date: "2027-01-03", startTimeUtc: null, scheduleStatus: "provisional" },
        to: { ...confirmed },
      },
    ];
    assert.deepEqual(history.changesFor(event(4)), expected);
    assert.equal(fs.readFileSync(file, "utf8").trim().split("\n").length, 2);

    const restarted = new ScheduleHistory(file);
    restarted.record([event(5, confirmed)]);
    assert.deepEqual(restarted.changesFor(event(5)), expected);
  });

  it("ignores kickoffs, results, reused IDs and other sources", (t) => {
    const history = new ScheduleHistory(tempFile(t));
    history.record([event(1)]);
    history.record([
      event(2, { scheduleStatus: "live" }),
      event(2, { scheduleStatus: "finished" }),
      event(2, { ...confirmed, homeTeam: { name: "Another team" } }),
      event(2, { ...confirmed, id: "other:9" }),
    ]);
    assert.deepEqual(history.changesFor(event(2)), []);
  });

  it("shares one file between processes without accepting stale data", (t) => {
    const file = tempFile(t);
    const a = new ScheduleHistory(file);
    const b = new ScheduleHistory(file);
    a.record([event(1)]);
    b.record([event(3, confirmed)]);
    a.record([event(2)]);
    assert.equal(a.changesFor(event(3)).length, 1);
    assert.equal(b.changesFor(event(3)).length, 1);
  });

  it("skips damaged lines and restarts when the file is removed", (t) => {
    const file = tempFile(t);
    const history = new ScheduleHistory(file);
    history.record([event(1)]);
    fs.appendFileSync(file, 'not json\n{"key":1}\n');
    history.record([event(2, confirmed)]);
    assert.equal(history.changesFor(event(2)).length, 1);

    fs.rmSync(file);
    history.record([event(3, confirmed)]);
    assert.deepEqual(history.changesFor(event(3)), []);
  });
});

describe("schedule changes in the service", () => {
  function serviceWith(file: string | undefined, time: () => string) {
    const config = loadConfig({}, file ? { SPORTS_MCP_HISTORY_FILE: file } : {});
    return new SportsScheduleService(
      createProviders(config, async () =>
        new Response(
          JSON.stringify({
            events: [
              {
                idEvent: "1",
                strSport: "Soccer",
                strHomeTeam: "Betis",
                strAwayTeam: "Alavés",
                dateEvent: "2099-01-03",
                strTime: time(),
                strStatus: "NS",
              },
            ],
          }),
        ),
      ),
      config,
    );
  }
  const query = { teamId: "thesportsdb:1", sport: "football" as const };

  it("adds changes to schedules and event details only when enabled", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const file = tempFile(t);
    let time = "00:00:00";
    const tracked = serviceWith(file, () => time);
    const untracked = serviceWith(undefined, () => time);
    const first = await tracked.getTeamSchedule(query);
    assert.equal(first.events[0]?.scheduleChanges, undefined);
    await untracked.getTeamSchedule(query);

    time = "20:00:00";
    t.mock.timers.tick(901_000);
    const second = await tracked.getTeamSchedule(query);
    assert.equal(second.events[0]?.scheduleChanges?.length, 1);
    assert.equal(second.events[0]?.scheduleChanges?.[0]?.to.scheduleStatus, "confirmed");
    const details = await tracked.getEventDetails("thesportsdb:1");
    assert.equal(details.event?.scheduleChanges?.length, 1);
    const plain = await untracked.getTeamSchedule(query);
    assert.equal(plain.events[0]?.scheduleChanges, undefined);
  });

  it("still answers with a warning when the file cannot be written", async (t) => {
    const file = tempFile(t);
    fs.mkdirSync(file, { recursive: true });
    const result = await serviceWith(file, () => "20:00:00").getTeamSchedule(query);
    assert.equal(result.events.length, 1);
    assert.ok(result.warnings.some((w) => w.startsWith("Schedule history unavailable")));
  });
});
