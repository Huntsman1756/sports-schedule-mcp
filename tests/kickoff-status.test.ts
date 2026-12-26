import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { teamIdentityKey } from "../src/aliases.js";
import { sportsBriefing } from "../src/briefing.js";
import { buildGoogleCalendarUrl, generateIcsCalendar } from "../src/calendar.js";
import { loadConfig } from "../src/config.js";
import { parseIcsEvents } from "../src/providers/ics.js";
import { createProviders } from "../src/providers/index.js";
import {
  classifyTheSportsDbMatchPhase,
  classifyTheSportsDbStatus,
  TheSportsDBAdapter,
} from "../src/providers/thesportsdb.js";
import { SportsScheduleService } from "../src/service.js";
import type { ScheduleStatus, SportEvent } from "../src/types.js";

const feed = {
  id: "f",
  name: "Feed",
  sport: "football" as const,
  url: "https://example.com/a.ics",
};

function calendar(...props: string[]): string {
  return [
    "BEGIN:VCALENDAR",
    "BEGIN:VEVENT",
    "UID:1",
    "SUMMARY:A vs B",
    ...props,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

function parseOne(...props: string[]): SportEvent {
  const [event] = parseIcsEvents(calendar(...props), feed);
  assert.ok(event);
  return event;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status });
}

function isoDate(daysAhead: number): string {
  return new Date(Date.now() + daysAhead * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

describe("ICS kickoff status", () => {
  it("converts TZID times to UTC across daylight saving changes", () => {
    const cases = [
      ["Europe/Madrid", "20270110T210000", "2027-01-10T20:00:00.000Z"],
      ["Europe/Madrid", "20270710T210000", "2027-07-10T19:00:00.000Z"],
      // Clocks change at 01:00Z on 2027-03-28 and 2027-10-31.
      ["Europe/Madrid", "20270328T040000", "2027-03-28T02:00:00.000Z"],
      ["Europe/Madrid", "20271031T040000", "2027-10-31T03:00:00.000Z"],
      ["America/New_York", "20270110T200000", "2027-01-11T01:00:00.000Z"],
    ] as const;
    for (const [zone, wallClock, expected] of cases) {
      const event = parseOne(`DTSTART;TZID=${zone}:${wallClock}`);
      assert.equal(event.startTimeUtc, expected);
      assert.equal(event.date, expected.slice(0, 10));
      assert.equal(event.scheduleStatus, "confirmed");
    }
  });

  it("keeps times without a usable zone provisional", () => {
    for (const start of [
      "DTSTART:20270110T210000",
      "DTSTART;TZID=Custom Zone:20270110T210000",
    ]) {
      const event = parseOne(start);
      assert.equal(event.scheduleStatus, "provisional");
      assert.equal(event.startTimeUtc, null);
      assert.equal(event.date, "2027-01-10");
      assert.match(event.scheduleStatusReason ?? "", /21:00/);
    }
  });

  it("never confirms TENTATIVE events", () => {
    const event = parseOne("DTSTART:20270110T200000Z", "STATUS:TENTATIVE");
    assert.equal(event.scheduleStatus, "provisional");
    assert.equal(event.startTimeUtc, null);
    assert.equal(event.date, "2027-01-10");
  });
});

describe("TheSportsDB kickoff status", () => {
  const base = { dateEvent: "2027-01-10", strTime: "20:00:00" };

  it("does not confirm undefined times or postponed events", () => {
    const status = (extra: object) =>
      classifyTheSportsDbStatus({ ...base, ...extra }).scheduleStatus;
    assert.equal(status({ strStatus: "Time to be defined" }), "provisional");
    assert.equal(status({ strStatus: "TBD" }), "provisional");
    assert.equal(status({ strStatus: "NS", strPostponed: "yes" }), "postponed");
    assert.equal(status({ strStatus: "NS", strPostponed: "no" }), "confirmed");
    assert.equal(status({ strStatus: "FT", strPostponed: "yes" }), "finished");
    assert.equal(
      classifyTheSportsDbMatchPhase({ ...base, strStatus: "NS", strPostponed: "yes" }),
      "postponed",
    );
  });

  it("drops the listed time when it is still to be defined", async () => {
    const adapter = new TheSportsDBAdapter({
      fetchFn: async () =>
        json({
          events: [
            {
              ...base,
              idEvent: "1",
              strSport: "Soccer",
              strHomeTeam: "A",
              strAwayTeam: "B",
              strStatus: "Time to be defined",
            },
          ],
        }),
    });
    const [event] = (await adapter.getTeamSchedule("1")).data;
    assert.equal(event?.scheduleStatus, "provisional");
    assert.equal(event?.startTimeUtc, null);
  });
});

it("exports postponed and TBD events without a firm time and labels cancellations", () => {
  const withStatus = (scheduleStatus: ScheduleStatus): SportEvent => ({
    ...parseOne("DTSTART:20270110T200000Z"),
    scheduleStatus,
  });
  for (const status of ["postponed", "tbd"] as const) {
    const label = `[${status.toUpperCase()}] A vs B`;
    const ics = generateIcsCalendar([withStatus(status)]);
    assert.ok(ics.includes("DTSTART;VALUE=DATE:20270110\r\n"));
    assert.ok(ics.includes(`SUMMARY:${label}\r\n`));
    const url = new URL(buildGoogleCalendarUrl(withStatus(status))!);
    assert.equal(url.searchParams.get("text"), label);
    assert.equal(url.searchParams.get("dates"), "20270110/20270111");
  }
  const cancelled = generateIcsCalendar([withStatus("cancelled")]);
  assert.ok(cancelled.includes("SUMMARY:[CANCELLED] A vs B\r\n"));
  assert.ok(cancelled.includes("STATUS:CANCELLED\r\n"));
});

it("compares team names across providers without merging different squads", () => {
  for (const [a, b] of [
    ["Real Betis Balompié", "Real Betis"],
    ["Club Atlético de Madrid", "Atlético Madrid"],
    ["Athletic Club", "Athletic Bilbao"],
    ["Real Madrid CF", "Real Madrid"],
    ["FC Internazionale Milano", "Inter Milan"],
  ] as const) {
    assert.equal(teamIdentityKey(a), teamIdentityKey(b));
  }
  assert.notEqual(teamIdentityKey("Arsenal Women"), teamIdentityKey("Arsenal FC"));
  assert.notEqual(teamIdentityKey("Real Madrid B"), teamIdentityKey("Real Madrid"));
});

describe("service kickoff resolution", () => {
  const constructors = {
    MRData: { ConstructorTable: { Constructors: [{ constructorId: "ferrari", name: "Ferrari" }] } },
  };
  const races = {
    MRData: {
      RaceTable: {
        Races: [
          { season: "2027", round: "1", raceName: "Australian GP", date: "2027-03-07", time: "04:00:00Z" },
        ],
      },
    },
  };

  it("returns the F1 calendar only for F1 constructors", async () => {
    const config = loadConfig({}, {});
    const service = new SportsScheduleService(
      createProviders(config, async (input) => {
        const url = String(input);
        if (url.includes("constructors")) return json(constructors);
        if (url.includes("jolpi")) return json(races);
        return json({ matches: [], events: null });
      }),
      config,
    );
    assert.equal((await service.getTeamSchedule({ teamId: "133604" })).events.length, 0);
    assert.equal(
      (await service.getTeamSchedule({ teamId: "jolpica-f1:ferrari" })).events.length,
      1,
    );
  });

  function keylessService(
    sportsDb: { failSearch?: boolean; movedDays?: number } = {},
  ) {
    const config = loadConfig({}, {});
    const next = isoDate(3);
    const later = isoDate(10);
    const service = new SportsScheduleService(
      createProviders(config, async (input) => {
        const url = String(input);
        if (url.includes("en.1.json")) {
          return json({
            matches: [
              { date: next, team1: "Crystal Palace FC", team2: "Arsenal FC" },
              { date: later, team1: "Arsenal FC", team2: "Chelsea FC" },
            ],
          });
        }
        if (url.includes("searchteams.php")) {
          if (sportsDb.failSearch) return json({}, 500);
          return json({
            teams: [
              { idTeam: "2", strTeam: "Arsenal Women", strSport: "Soccer" },
              { idTeam: "1", strTeam: "Arsenal", strSport: "Soccer" },
            ],
          });
        }
        if (url.includes("eventsnext.php?id=1")) {
          return json({
            events: [
              {
                idEvent: "9",
                strSport: "Soccer",
                strHomeTeam: "Crystal Palace",
                strAwayTeam: "Arsenal",
                dateEvent: isoDate(3 + (sportsDb.movedDays ?? 0)),
                strTime: "19:00:00",
                strStatus: "NS",
              },
            ],
          });
        }
        return json({ matches: [] });
      }),
      config,
    );
    return { service, next, later };
  }

  it("confirms keyless fixtures with a provider that knows the kickoff", async () => {
    const { service, next } = keylessService();
    const query = { sport: "football" as const, fromDate: isoDate(0), toDate: isoDate(20) };
    for (const target of [
      { teamName: "Arsenal" },
      { teamId: "openfootball:team:arsenal%20fc" },
    ]) {
      const { events, sources } = await service.getTeamSchedule({ ...query, ...target });
      assert.deepEqual(
        events.map((e) => [e.id.split(":")[0], e.scheduleStatus, e.startTimeUtc]),
        [
          ["thesportsdb", "confirmed", `${next}T19:00:00.000Z`],
          ["openfootball", "provisional", null],
        ],
      );
      assert.ok(sources.some((s) => s.provider === "thesportsdb"));
    }
    const confirmed = await service.getTeamSchedule({
      ...query,
      teamName: "Arsenal",
      confirmedOnly: true,
    });
    assert.equal(confirmed.events.length, 1);
  });

  it("follows a fixture moved from its matchday date, but not to a distant one", async () => {
    const schedule = async (movedDays: number, toDate: string) => {
      const { service } = keylessService({ movedDays });
      const { events } = await service.getTeamSchedule({
        teamName: "Arsenal",
        sport: "football",
        fromDate: isoDate(0),
        toDate,
      });
      return events.map((e) => [e.date, e.scheduleStatus]);
    };
    const later = [isoDate(10), "provisional"];
    assert.deepEqual(await schedule(1, isoDate(20)), [
      [isoDate(4), "confirmed"],
      later,
    ]);
    assert.deepEqual(await schedule(5, isoDate(20)), [
      [isoDate(3), "provisional"],
      later,
    ]);
    // Moved out of the requested range: not listed on its old date.
    assert.deepEqual(await schedule(1, isoDate(3)), []);
  });

  it("mentions the outdated date and reports when OpenFootball was downloaded", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    const { service } = keylessService({ movedDays: 1 });
    const query = { sport: "football" as const, fromDate: isoDate(0), toDate: isoDate(20) };
    const downloadedAt = new Date().toISOString();
    await service.getCompetitionSchedule({ competitionId: "openfootball:PL" });
    t.mock.timers.tick(3_600_000);
    const { events } = await service.getTeamSchedule({ ...query, teamName: "Arsenal" });
    assert.ok(
      events[0]?.scheduleStatusReason?.includes(
        `openfootball still lists this fixture on ${isoDate(3)}`,
      ),
    );
    assert.equal(events[1]?.source.fetchedAt, downloadedAt);
  });

  it("searches TheSportsDB for Athletic Club under the name it uses", async () => {
    let requested = "";
    const adapter = new TheSportsDBAdapter({
      fetchFn: async (input) => {
        requested = String(input);
        return json({ teams: null });
      },
    });
    await adapter.searchTeams("Athletic Club", "football");
    assert.ok(requested.endsWith("t=Athletic%20Bilbao"));
  });

  it("keeps provisional fixtures and warns when the kickoff lookup fails", async () => {
    const { service } = keylessService({ failSearch: true });
    const { events, warnings } = await service.getTeamSchedule({
      teamName: "Arsenal",
      sport: "football",
      fromDate: isoDate(0),
      toDate: isoDate(20),
    });
    assert.deepEqual(events.map((e) => e.scheduleStatus), ["provisional", "provisional"]);
    assert.ok(warnings.some((w) => w.includes("thesportsdb")));
  });

  it("retries a failed provider after a minute, not after the metadata TTL", async (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
    let down = true;
    const config = loadConfig({}, { FOOTBALL_DATA_API_KEY: "k" });
    const service = new SportsScheduleService(
      createProviders(config, async (input) => {
        if (!String(input).includes("football-data.org")) return json({ matches: [] });
        return down
          ? json({}, 429)
          : json({ teams: [{ id: 57, name: "Arsenal FC", shortName: "Arsenal" }] });
      }),
      config,
    );
    assert.equal((await service.searchTeams("Arsenal", "football")).teams.length, 0);
    down = false;
    t.mock.timers.tick(61_000);
    assert.equal(
      (await service.searchTeams("Arsenal", "football")).teams[0]?.id,
      "football-data:57",
    );
  });
});

describe("schedules without dates", () => {
  const match = (days: number) => ({
    round: days < 0 ? "Matchday 1" : "Matchday 2",
    date: isoDate(days),
    team1: "Arsenal FC",
    team2: `Rival ${days} FC`,
  });
  const serviceWith = (...days: number[]) => {
    const config = loadConfig({}, {});
    return new SportsScheduleService(
      createProviders(config, async (input) =>
        json({ matches: String(input).includes("en.1.json") ? days.map(match) : [] }),
      ),
      config,
    );
  };
  const team = { teamName: "Arsenal", sport: "football" as const };
  const league = { competitionId: "openfootball:PL" };
  const dates = (result: { events: SportEvent[] }) => result.events.map((e) => e.date);

  it("starts today and applies the limit after skipping past events", async () => {
    const service = serviceWith(-14, -7, 0, 7);
    for (const result of [
      await service.getTeamSchedule({ ...team, limit: 2 }),
      await service.getCompetitionSchedule({ ...league, limit: 2 }),
    ]) {
      assert.deepEqual(dates(result), [isoDate(0), isoDate(7)]);
    }
  });

  it("still returns past events for explicit dates or rounds", async () => {
    const service = serviceWith(-7, 7);
    const toDate = isoDate(0);
    assert.deepEqual(dates(await service.getTeamSchedule({ ...team, toDate })), [isoDate(-7)]);
    assert.deepEqual(
      dates(await service.getCompetitionSchedule({ ...league, round: "1" })),
      [isoDate(-7)],
    );
  });

  it("explains an empty result when only past events exist", async () => {
    const service = serviceWith(-7);
    for (const result of [
      await service.getTeamSchedule(team),
      await service.getCompetitionSchedule(league),
    ]) {
      assert.equal(result.events.length, 0);
      assert.ok(result.warnings.some((w) => w.includes("from_date")));
    }
  });
});

describe("briefing deduplication", () => {
  async function brief(first: string, second: string) {
    const feeds = [
      { ...feed, id: "one", url: "https://example.com/one.ics" },
      { ...feed, id: "two", url: "https://example.com/two.ics" },
    ];
    const config = loadConfig({}, { SPORTS_MCP_ICS_FEEDS: JSON.stringify(feeds) });
    const service = new SportsScheduleService(
      createProviders(config, async (input) =>
        new Response(calendar(String(input).includes("one") ? first : second)),
      ),
      config,
    );
    return sportsBriefing(service, {
      team_names: [],
      competition_ids: ["ics:one", "ics:two"],
      sport: "football",
      period: "day",
      date: "2027-01-10",
      timezone: "UTC",
      limit: 50,
      duration_minutes: 120,
    });
  }
  const at20 = "DTSTART:20270110T200000Z";

  it("shows one fixture listed by two sources once, preferring the known kickoff", async () => {
    const same = await brief(at20, at20);
    assert.equal(same.count, 1);
    assert.equal(same.conflictCount, 0);
    const mixed = await brief("DTSTART;VALUE=DATE:20270110", at20);
    assert.deepEqual(mixed.events.map((e) => e.scheduleStatus), ["confirmed"]);
  });

  it("does not hide a cancellation or a different kickoff time", async () => {
    const cancelled = await brief(at20, `${at20}\r\nSTATUS:CANCELLED`);
    assert.deepEqual(cancelled.events.map((e) => e.scheduleStatus), ["cancelled"]);
    assert.equal((await brief(at20, "DTSTART:20270110T170000Z")).count, 2);
  });
});
