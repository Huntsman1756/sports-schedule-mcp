import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyFootballDataStatus,
  FootballDataAdapter,
} from "../src/providers/football-data.js";
import {
  classifyTheSportsDbStatus,
  TheSportsDBAdapter,
} from "../src/providers/thesportsdb.js";

function jsonResponse(
  body: unknown,
  init: { status?: number; statusText?: string; headers?: Record<string, string> } = {},
): Response {
  const status = init.status ?? 200;
  return new Response(JSON.stringify(body), {
    status,
    statusText: init.statusText ?? (status === 200 ? "OK" : "Error"),
    headers: {
      "Content-Type": "application/json",
      ...(init.headers ?? {}),
    },
  });
}

describe("classifyFootballDataStatus", () => {
  it("maps TIMED, SCHEDULED, POSTPONED, and FINISHED accurately", () => {
    assert.equal(
      classifyFootballDataStatus("TIMED", "2026-04-20T19:00:00Z").scheduleStatus,
      "confirmed",
    );
    assert.equal(
      classifyFootballDataStatus("SCHEDULED", "2026-05-10T00:00:00Z").scheduleStatus,
      "provisional",
    );
    assert.equal(
      classifyFootballDataStatus("POSTPONED", "2026-05-10T00:00:00Z").scheduleStatus,
      "postponed",
    );
    assert.equal(
      classifyFootballDataStatus("FINISHED", "2026-04-01T19:00:00Z").scheduleStatus,
      "finished",
    );
    assert.equal(
      classifyFootballDataStatus("CANCELLED", undefined).scheduleStatus,
      "cancelled",
    );
    assert.equal(
      classifyFootballDataStatus("IN_PLAY", undefined).scheduleStatus,
      "live",
    );
    assert.equal(
      classifyFootballDataStatus(undefined, undefined).scheduleStatus,
      "tbd",
    );
  });
});

describe("classifyTheSportsDbStatus", () => {
  it("classifies normal time, placeholder times, missing date, and Postponed", () => {
    assert.equal(
      classifyTheSportsDbStatus({
        dateEvent: "2026-04-25",
        strTime: "19:00:00",
        strStatus: "Not Started",
      }).scheduleStatus,
      "confirmed",
    );

    assert.equal(
      classifyTheSportsDbStatus({
        dateEvent: "2026-05-17",
        strTime: "00:00:00",
      }).scheduleStatus,
      "provisional",
    );

    assert.equal(
      classifyTheSportsDbStatus({
        dateEvent: "2026-05-17",
        strTime: "",
      }).scheduleStatus,
      "provisional",
    );

    assert.equal(
      classifyTheSportsDbStatus({
        dateEvent: "2026-05-17",
        strTime: "TBD",
      }).scheduleStatus,
      "provisional",
    );

    assert.equal(
      classifyTheSportsDbStatus({
        dateEvent: "",
        strTime: "19:00:00",
      }).scheduleStatus,
      "tbd",
    );

    assert.equal(
      classifyTheSportsDbStatus({
        dateEvent: null,
        strTime: null,
      }).scheduleStatus,
      "tbd",
    );

    assert.equal(
      classifyTheSportsDbStatus({
        dateEvent: "2026-04-25",
        strTime: "19:00:00",
        strStatus: "Postponed",
      }).scheduleStatus,
      "postponed",
    );
  });
});

describe("FootballDataAdapter", () => {
  it("reports configuration state based on apiKey", () => {
    assert.equal(new FootballDataAdapter().isConfigured(), false);
    assert.equal(new FootballDataAdapter({ apiKey: "   " }).isConfigured(), false);
    assert.equal(
      new FootballDataAdapter({ apiKey: "fd-test-key" }).isConfigured(),
      true,
    );
  });

  it("sends X-Auth-Token and distinguishes TIMED vs SCHEDULED T00:00:00Z matches", async () => {
    const capturedRequests: Array<{ url: string; headers: Headers }> = [];

    const mockFetch: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      capturedRequests.push({ url, headers: new Headers(init?.headers) });

      return jsonResponse({
        matches: [
          {
            id: 1001,
            utcDate: "2026-04-26T19:00:00Z",
            status: "TIMED",
            matchday: 33,
            venue: "Santiago Bernabeu",
            competition: { id: 2014, code: "PD", name: "Primera Division" },
            season: { startDate: "2025-08-15", endDate: "2026-05-25" },
            homeTeam: { id: 86, name: "Real Madrid CF" },
            awayTeam: { id: 81, name: "FC Barcelona" },
          },
          {
            id: 1002,
            utcDate: "2026-05-10T00:00:00Z",
            status: "SCHEDULED",
            matchday: 35,
            competition: { id: 2014, code: "PD", name: "Primera Division" },
            homeTeam: { id: 86, name: "Real Madrid CF" },
            awayTeam: { id: 78, name: "Club Atletico de Madrid" },
          },
        ],
      });
    };

    const adapter = new FootballDataAdapter({
      apiKey: "secret-fd-token",
      fetchFn: mockFetch,
    });

    const result = await adapter.getTeamSchedule("football-data:86");

    assert.equal(capturedRequests.length, 1);
    assert.equal(
      capturedRequests[0].url,
      "https://api.football-data.org/v4/teams/86/matches",
    );
    assert.equal(
      capturedRequests[0].headers.get("X-Auth-Token"),
      "secret-fd-token",
    );

    assert.equal(result.data.length, 2);

    const [confirmed, provisional] = result.data;
    assert.equal(confirmed.id, "football-data:1001");
    assert.equal(confirmed.scheduleStatus, "confirmed");
    assert.equal(confirmed.startTimeUtc, "2026-04-26T19:00:00Z");
    assert.equal(confirmed.date, "2026-04-26");
    assert.equal(confirmed.round, "Matchday 33");
    assert.equal(confirmed.season, "2025/2026");

    assert.equal(provisional.id, "football-data:1002");
    assert.equal(provisional.scheduleStatus, "provisional");
    assert.equal(provisional.startTimeUtc, null);
    assert.equal(provisional.date, "2026-05-10");
  });

  it("throws a clear rate-limit error on HTTP 429", async () => {
    const mockFetch: typeof fetch = async () =>
      jsonResponse(
        { message: "You reached your request limit." },
        {
          status: 429,
          statusText: "Too Many Requests",
          headers: { "Retry-After": "42" },
        },
      );

    const adapter = new FootballDataAdapter({
      apiKey: "secret-fd-token",
      fetchFn: mockFetch,
    });

    await assert.rejects(
      adapter.listCompetitions("football"),
      (err: unknown) => {
        assert.ok(err instanceof Error);
        assert.match(err.message, /rate limit/i);
        assert.match(err.message, /429/);
        assert.match(err.message, /42s/);
        return true;
      },
    );
  });

  it("returns null on HTTP 404 in getEventDetails", async () => {
    const adapter = new FootballDataAdapter({
      apiKey: "secret-fd-token",
      fetchFn: async () => jsonResponse({ message: "Not found" }, { status: 404 }),
    });

    const res = await adapter.getEventDetails("football-data:999999");
    assert.equal(res.data, null);
  });
});

describe("TheSportsDBAdapter", () => {
  it("lists curated competitions filtered by sport", async () => {
    const adapter = new TheSportsDBAdapter();
    const res = await adapter.listCompetitions("football");

    assert.ok(res.data.length > 0);
    assert.ok(res.data.every((c) => c.sport === "football"));
    assert.ok(res.data.some((c) => c.id === "thesportsdb:4335" && c.code === "PD"));
  });

  it("searches teams by sport and redacts non-default API key in sourceUrl", async () => {
    const requestedUrls: string[] = [];
    const customKey = "premium-secret-key-42";

    const adapter = new TheSportsDBAdapter({
      apiKey: customKey,
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        return jsonResponse({
          teams: [
            {
              idTeam: "133738",
              strTeam: "Real Madrid",
              strTeamShort: "RMA",
              strSport: "Soccer",
              strCountry: "Spain",
              strStadium: "Estadio Santiago Bernabeu",
            },
            {
              idTeam: "999999",
              strTeam: "Real Madrid Baloncesto",
              strTeamShort: "RMB",
              strSport: "Basketball",
              strCountry: "Spain",
            },
          ],
        });
      },
    });

    const result = await adapter.searchTeams("Real Madrid", "football");

    assert.equal(requestedUrls.length, 1);
    assert.ok(
      requestedUrls[0].includes(`/${customKey}/searchteams.php?t=Real%20Madrid`),
    );
    assert.equal(result.data.length, 1);
    assert.deepEqual(result.data[0], {
      id: "thesportsdb:133738",
      name: "Real Madrid",
      shortName: "RMA",
      tla: "RMA",
      sport: "football",
      country: "Spain",
      venue: "Estadio Santiago Bernabeu",
      provider: "thesportsdb",
    });

    assert.ok(result.source.sourceUrl);
    assert.ok(!result.source.sourceUrl.includes(customKey));
    assert.ok(result.source.sourceUrl.includes("/[REDACTED]/"));
  });

  it("maps confirmed and provisional team schedule events, broadcasts, and redacted sourceUrl", async () => {
    const customKey = "my-private-tsdb-key";
    const adapter = new TheSportsDBAdapter({
      apiKey: customKey,
      fetchFn: async () =>
        jsonResponse({
          events: [
            {
              idEvent: "2051001",
              idLeague: "4335",
              strLeague: "Spanish La Liga",
              strSport: "Soccer",
              strSeason: "2025-2026",
              intRound: "33",
              idHomeTeam: "133738",
              strHomeTeam: "Real Madrid",
              idAwayTeam: "133739",
              strAwayTeam: "Barcelona",
              dateEvent: "2026-04-26",
              strTime: "19:00:00",
              strTimestamp: "2026-04-26T19:00:00+00:00",
              strStatus: "Not Started",
              strVenue: "Santiago Bernabeu",
              strTVStation: "Movistar LaLiga",
            },
            {
              idEvent: "2051002",
              idLeague: "4335",
              strLeague: "Spanish La Liga",
              strSport: "Soccer",
              strSeason: "2025-2026",
              intRound: "35",
              idHomeTeam: "133738",
              strHomeTeam: "Real Madrid",
              idAwayTeam: "133730",
              strAwayTeam: "Atletico Madrid",
              dateEvent: "2026-05-10",
              strTime: "00:00:00",
              strStatus: "",
            },
          ],
        }),
    });

    const result = await adapter.getTeamSchedule("thesportsdb:133738");
    assert.equal(result.data.length, 2);

    const [confirmed, provisional] = result.data;
    assert.equal(confirmed.id, "thesportsdb:2051001");
    assert.equal(confirmed.scheduleStatus, "confirmed");
    assert.equal(confirmed.startTimeUtc, "2026-04-26T19:00:00.000Z");
    assert.equal(confirmed.date, "2026-04-26");
    assert.deepEqual(confirmed.broadcasts, [{ channel: "Movistar LaLiga" }]);
    assert.ok(confirmed.source.sourceUrl);
    assert.ok(!confirmed.source.sourceUrl.includes(customKey));
    assert.ok(confirmed.source.sourceUrl.includes("/[REDACTED]/"));

    assert.equal(provisional.id, "thesportsdb:2051002");
    assert.equal(provisional.scheduleStatus, "provisional");
    assert.equal(provisional.startTimeUtc, null);
    assert.equal(provisional.date, "2026-05-10");
    assert.equal(provisional.broadcasts, undefined);

    assert.ok(result.source.sourceUrl);
    assert.ok(!result.source.sourceUrl.includes(customKey));
    assert.ok(result.source.sourceUrl.includes("/[REDACTED]/"));
  });

  it("keeps default public API key unredacted in sourceUrl", async () => {
    const adapter = new TheSportsDBAdapter({
      fetchFn: async () => jsonResponse({ teams: [] }),
    });

    const result = await adapter.searchTeams("Real Madrid", "football");
    assert.ok(result.source.sourceUrl?.includes("/123/searchteams.php"));
  });
});
