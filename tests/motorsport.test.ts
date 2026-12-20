import { it } from "node:test";
import assert from "node:assert/strict";
import { TtlCache } from "../src/cache.js";
import { getWeekend } from "../src/motorsport.js";

const opts = { date: "2026-03-01", timezone: "Europe/Madrid" };
const race = {
  raceName: "Australian Grand Prix",
  round: "1",
  date: "2026-03-08",
  time: "04:00:00Z",
  FirstPractice: { date: "2026-03-06", time: "01:30:00Z" },
  Qualifying: { date: "2026-03-07", time: "05:00:00Z" },
};
const jolpica = { MRData: { RaceTable: { Races: [race] } } };
const session = {
  meeting_key: 10,
  session_name: "Race",
  location: "Melbourne",
  date_start: "2026-03-08T04:30:00+00:00",
  date_end: "2026-03-08T06:00:00+00:00",
};

it("merges the correct meeting, keeps cancellations and caches by season", async () => {
  const cache = new TtlCache();
  let requests = 0;
  const mock: typeof fetch = async (input) => {
    requests++;
    return Response.json(
      String(input).includes("jolpi.ca")
        ? jolpica
        : [
            session,
            {
              ...session,
              session_name: "Sprint",
              date_start: "2026-03-07T01:00:00Z",
              is_cancelled: true,
            },
            { ...session, meeting_key: 11, session_name: "Practice 3" },
          ],
    );
  };
  const report = await getWeekend(opts, mock, cache);
  assert.deepEqual(
    report.sessions.map((s) => s.name),
    ["Practice 1", "Sprint", "Qualifying", "Race"],
  );
  assert.equal(report.sessions[1].cancelled, true);
  assert.match(report.sessions[3].localStart!, /05:30/);
  assert.match(report.warnings.join(" "), /differs/);
  await getWeekend({ ...opts, round: 1 }, mock, cache);
  assert.equal(requests, 2);
});

it("retains a partial weekend if either calendar is unavailable", async () => {
  for (const useOpen of [true, false]) {
    const mock: typeof fetch = async (input) =>
      String(input).includes("openf1.org") === useOpen
        ? Response.json(useOpen ? [session] : jolpica)
        : new Response(null, { status: 503 });
    const result = await getWeekend(opts, mock, new TtlCache());
    assert.equal(result.sessions.at(-1)?.name, "Race");
    assert.equal(result.sources.length, 1);
    assert.equal(result.warnings.length, 1);
  }
  await assert.rejects(
    getWeekend(opts, async () => Response.json({}), new TtlCache()),
    /unavailable/,
  );
});
