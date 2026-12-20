import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  classifyFootballDataMatchPhase,
  classifyFootballDataStatus,
  FootballDataAdapter,
} from "../src/providers/football-data.js";
import {
  classifyTheSportsDbMatchPhase,
  classifyTheSportsDbStatus,
  TheSportsDBAdapter,
} from "../src/providers/thesportsdb.js";
import { JolpicaF1Adapter } from "../src/providers/jolpica-f1.js";
import { OpenFootballAdapter } from "../src/providers/openfootball.js";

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

describe("OpenFootballAdapter", () => {
  const body = { name: "Premier League", matches: [
    { round: "Matchday 1", date: "2026-08-08", team1: "Arsenal", team2: "Chelsea" },
    { round: "Matchday 2", date: "2026-08-15", team1: "Chelsea", team2: "Arsenal", score: { ft: [2, 1] } },
    { round: "Matchday 3", date: "2026-08-22", team1: "Brighton", team2: "Arsenal" },
  ] };
  it("maps season fixtures without inventing confirmed kickoff times", async () => {
    const adapter = new OpenFootballAdapter({ fetchFn: async () => jsonResponse(body) });
    const result = await adapter.getCompetitionSchedule("openfootball:PL");
    assert.equal(result.data.length, 3);
    assert.equal(result.data[0]?.scheduleStatus, "provisional");
    assert.equal(result.data[0]?.startTimeUtc, null);
    assert.equal(result.data[1]?.scheduleStatus, "finished");
    assert.deepEqual(result.data[1]?.score, { home: 2, away: 1 });
    assert.equal((await adapter.getCompetitionSchedule("PL", { round: "1" })).data.length, 1);
  });

  it("searches teams in cached season downloads and applies team limit after filtering", async () => {
    let calls = 0;
    const adapter = new OpenFootballAdapter({ fetchFn: async () => { calls++; return jsonResponse(body); } });
    const teams = await adapter.searchTeams("arsenal");
    assert.ok(teams.data.some(t => t.name === "Arsenal" && t.id.startsWith("openfootball:team:")));
    const schedule = await adapter.getTeamSchedule("openfootball:team:arsenal", { limit: 1 });
    assert.equal((await adapter.getTeamSchedule("team:arsenal", { limit: 1 })).data.length, 1);
    assert.equal(schedule.data.length, 1);
    assert.equal(schedule.data[0]?.homeTeam.name, "Arsenal");
    assert.equal(calls, 5);
  });

  it("handles malformed IDs and loads the season appropriate to requested dates", async () => {
    const urls: string[] = [];
    const adapter = new OpenFootballAdapter({ fetchFn: async (input) => { urls.push(String(input)); return jsonResponse(body); } });
    assert.equal((await adapter.getCompetitionSchedule("openfootball:PL:bad")).data.length, 0);
    assert.equal((await adapter.getTeamSchedule("openfootball:team:%E0%A4%A")).data.length, 0);
    const result = await adapter.getCompetitionSchedule("PL", { fromDate: "2027-07-01", toDate: "2028-06-30" });
    assert.equal(result.data.length, 0);
    assert.ok(urls.some(url => url.includes("/2027-28/en.1.json")));
  });

  it("resolves event details from namespaced IDs", async () => {
    const adapter = new OpenFootballAdapter({ fetchFn: async () => jsonResponse(body) });
    const event = await adapter.getEventDetails("openfootball:PL:2026-27:1");
    assert.ok((await adapter.getEventDetails("PL:2026-27:1")).data);
    assert.equal(event.data?.homeTeam.name, "Arsenal");
    assert.equal((await adapter.getEventDetails("nonsense")).data, null);
  });
});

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

describe("classifyFootballDataMatchPhase", () => {
  it("maps TIMED, PAUSED, IN_PLAY durations, and FINISHED accurately", () => {
    assert.equal(classifyFootballDataMatchPhase("TIMED"), "pre_match");
    assert.equal(classifyFootballDataMatchPhase("PAUSED"), "halftime");
    assert.equal(
      classifyFootballDataMatchPhase("IN_PLAY", { duration: "EXTRA_TIME" }),
      "extra_time",
    );
    assert.equal(
      classifyFootballDataMatchPhase("IN_PLAY", {
        duration: "PENALTY_SHOOTOUT",
      }),
      "penalties",
    );
    assert.equal(classifyFootballDataMatchPhase("FINISHED"), "finished");
  });
});

describe("classifyTheSportsDbMatchPhase", () => {
  it("maps 1H, HT, 2H, ET, PEN, FT, and NS statuses accurately", () => {
    assert.equal(
      classifyTheSportsDbMatchPhase({ strStatus: "1H" }),
      "first_half",
    );
    assert.equal(
      classifyTheSportsDbMatchPhase({ strStatus: "HT" }),
      "halftime",
    );
    assert.equal(
      classifyTheSportsDbMatchPhase({ strStatus: "2H" }),
      "second_half",
    );
    assert.equal(
      classifyTheSportsDbMatchPhase({ strStatus: "ET" }),
      "extra_time",
    );
    assert.equal(
      classifyTheSportsDbMatchPhase({ strStatus: "PEN" }),
      "penalties",
    );
    assert.equal(
      classifyTheSportsDbMatchPhase({ strStatus: "FT" }),
      "finished",
    );
    assert.equal(
      classifyTheSportsDbMatchPhase({ strStatus: "NS" }),
      "pre_match",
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

  it("maps enriched period scores and optional lineups in getEventDetails", async () => {
    const adapter = new FootballDataAdapter({
      apiKey: "secret-fd-token",
      fetchFn: async () =>
        jsonResponse({
          id: 497410,
          utcDate: "2026-04-26T19:00:00Z",
          status: "FINISHED",
          matchday: 33,
          competition: { id: 2014, code: "PD", name: "Primera Division" },
          season: { startDate: "2025-08-15", endDate: "2026-05-25" },
          homeTeam: {
            id: 86,
            name: "Real Madrid CF",
            formation: "4-3-3",
            coach: { id: 1, name: "Carlo Ancelotti" },
            lineup: [
              { id: 10, name: "Thibaut Courtois" },
              { id: 11, name: "Vinicius Junior" },
            ],
            bench: [{ id: 12, name: "Luka Modric" }],
          },
          awayTeam: {
            id: 81,
            name: "FC Barcelona",
            formation: "4-2-3-1",
            coach: { id: 2, name: "Hansi Flick" },
            lineup: [{ id: 20, name: "Marc-Andre ter Stegen" }],
            bench: [{ id: 21, name: "Gavi" }],
          },
          score: {
            duration: "REGULAR",
            halfTime: { home: 1, away: 0 },
            fullTime: { home: 2, away: 1 },
          },
        }),
    });

    const res = await adapter.getEventDetails("football-data:497410");
    assert.ok(res.data);
    assert.equal(res.data.matchPhase, "finished");
    assert.deepEqual(res.data.score, {
      home: 2,
      away: 1,
      halfTime: { home: 1, away: 0 },
      fullTime: { home: 2, away: 1 },
    });
    assert.deepEqual(res.data.lineups, {
      confirmed: true,
      home: {
        formation: "4-3-3",
        coach: "Carlo Ancelotti",
        starters: ["Thibaut Courtois", "Vinicius Junior"],
        substitutes: ["Luka Modric"],
      },
      away: {
        formation: "4-2-3-1",
        coach: "Hansi Flick",
        starters: ["Marc-Andre ter Stegen"],
        substitutes: ["Gavi"],
      },
    });
  });

  it("filters TOTAL table in getCompetitionStandings and returns null on HTTP 404", async () => {
    const adapter = new FootballDataAdapter({
      apiKey: "secret-fd-token",
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        if (url.includes("/competitions/UNKNOWN/standings")) {
          return jsonResponse({ message: "Not found" }, { status: 404 });
        }

        return jsonResponse({
          competition: { id: 2014, code: "PD", name: "Primera Division" },
          season: { startDate: "2025-08-15", endDate: "2026-05-25" },
          standings: [
            {
              stage: "REGULAR_SEASON",
              type: "TOTAL",
              table: [
                {
                  position: 1,
                  team: {
                    id: 86,
                    name: "Real Madrid CF",
                    shortName: "Real Madrid",
                    tla: "RMA",
                  },
                  playedGames: 30,
                  won: 22,
                  draw: 5,
                  lost: 3,
                  goalsFor: 65,
                  goalsAgainst: 24,
                  goalDifference: 41,
                  points: 71,
                  form: "W,W,D,W,W",
                },
              ],
            },
            {
              stage: "REGULAR_SEASON",
              type: "HOME",
              table: [
                {
                  position: 1,
                  team: { id: 86, name: "Real Madrid CF" },
                  playedGames: 15,
                  won: 13,
                  draw: 1,
                  lost: 1,
                  goalsFor: 38,
                  goalsAgainst: 10,
                  goalDifference: 28,
                  points: 40,
                },
              ],
            },
          ],
        });
      },
    });

    const res = await adapter.getCompetitionStandings("football-data:PD");
    assert.ok(res.data);
    assert.equal(res.data.competition.id, "football-data:PD");
    assert.equal(res.data.competition.code, "PD");
    assert.equal(res.data.season, "2025/2026");
    assert.equal(res.data.tables.length, 1);
    assert.equal(res.data.tables[0].type, "TOTAL");
    assert.deepEqual(res.data.tables[0].rows[0], {
      position: 1,
      team: {
        id: "football-data:86",
        name: "Real Madrid CF",
        shortName: "Real Madrid",
        tla: "RMA",
      },
      played: 30,
      won: 22,
      drawn: 5,
      lost: 3,
      goalsFor: 65,
      goalsAgainst: 24,
      goalDifference: 41,
      points: 71,
      form: "W,W,D,W,W",
    });

    const notFoundRes = await adapter.getCompetitionStandings(
      "football-data:UNKNOWN",
    );
    assert.equal(notFoundRes.data, null);
  });

  it("uses two-tier searchTeams (primary PD,CL,PL,SA,BL1 -> secondary FL1,DED,PPL,ELC,BSA) and caches competition teams", async () => {
    const requestedCodes: string[] = [];

    const adapter = new FootballDataAdapter({
      apiKey: "secret-fd-token",
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        const match = /\/competitions\/([^/]+)\/teams$/.exec(url);
        const code = match ? match[1] : "";
        requestedCodes.push(code);

        if (code === "PD") {
          return jsonResponse({
            teams: [
              {
                id: 86,
                name: "Real Madrid CF",
                shortName: "Real Madrid",
                tla: "RMA",
                area: { name: "Spain" },
              },
            ],
          });
        }

        if (code === "FL1") {
          return jsonResponse({
            teams: [
              {
                id: 524,
                name: "Paris Saint-Germain FC",
                shortName: "PSG",
                tla: "PSG",
                venue: "Parc des Princes",
                area: { name: "France" },
              },
            ],
          });
        }

        return jsonResponse({ teams: [] });
      },
    });

    const firstSearch = await adapter.searchTeams("PSG", "football");
    assert.deepEqual(requestedCodes.slice(0, 5), ["PD", "CL", "PL", "SA", "BL1"]);
    assert.deepEqual(requestedCodes.slice(5), ["FL1", "DED", "PPL", "ELC", "BSA"]);
    assert.equal(requestedCodes.length, 10);
    assert.equal(firstSearch.data.length, 1);
    assert.deepEqual(firstSearch.data[0], {
      id: "football-data:524",
      name: "Paris Saint-Germain FC",
      shortName: "PSG",
      tla: "PSG",
      sport: "football",
      country: "France",
      venue: "Parc des Princes",
      provider: "football-data",
    });

    // Second search should reuse cached competition teams without duplicate HTTP calls
    const secondSearch = await adapter.searchTeams("PSG", "football");
    assert.equal(requestedCodes.length, 10);
    assert.equal(secondSearch.data.length, 1);
    assert.equal(secondSearch.data[0].id, "football-data:524");
  });
});

describe("TheSportsDBAdapter", () => {
  it("lists curated competitions filtered by sport", async () => {
    const adapter = new TheSportsDBAdapter();
    const footballRes = await adapter.listCompetitions("football");

    assert.ok(footballRes.data.length > 0);
    assert.ok(footballRes.data.every((c) => c.sport === "football"));
    assert.ok(
      footballRes.data.some(
        (c) => c.id === "thesportsdb:4335" && c.code === "PD",
      ),
    );
    assert.ok(
      footballRes.data.some(
        (c) => c.id === "thesportsdb:4481" && c.code === "EL",
      ),
    );
    assert.ok(
      footballRes.data.some(
        (c) => c.id === "thesportsdb:5071" && c.code === "ECL",
      ),
    );
    assert.ok(
      footballRes.data.some(
        (c) => c.id === "thesportsdb:4332" && c.code === "SA",
      ),
    );
    assert.ok(
      footballRes.data.some(
        (c) => c.id === "thesportsdb:5106" && c.code === "LIGAF",
      ),
    );

    const basketballRes = await adapter.listCompetitions("basketball");
    assert.ok(basketballRes.data.every((c) => c.sport === "basketball"));
    assert.ok(
      basketballRes.data.some(
        (c) => c.id === "thesportsdb:4546" && c.code === "EUROLEAGUE",
      ),
    );

    const motogpRes = await adapter.listCompetitions("motogp");
    assert.ok(motogpRes.data.every((c) => c.sport === "motogp"));
    assert.ok(
      motogpRes.data.some(
        (c) => c.id === "thesportsdb:4407" && c.code === "MOTOGP",
      ),
    );

    const tennisRes = await adapter.listCompetitions("tennis");
    assert.ok(tennisRes.data.every((c) => c.sport === "tennis"));
    assert.ok(
      tennisRes.data.some(
        (c) => c.id === "thesportsdb:4464" && c.code === "ATP",
      ),
    );
    assert.ok(
      tennisRes.data.some(
        (c) => c.id === "thesportsdb:4517" && c.code === "WTA",
      ),
    );

    const cyclingRes = await adapter.listCompetitions("cycling");
    assert.ok(cyclingRes.data.every((c) => c.sport === "cycling"));
    assert.ok(
      cyclingRes.data.some(
        (c) => c.id === "thesportsdb:4465" && c.code === "UCI",
      ),
    );

    const handballRes = await adapter.listCompetitions("handball");
    assert.ok(handballRes.data.every((c) => c.sport === "handball"));
    assert.ok(
      handballRes.data.some(
        (c) => c.id === "thesportsdb:4534" && c.code === "ASOBAL",
      ),
    );
    assert.ok(
      handballRes.data.some(
        (c) => c.id === "thesportsdb:4980" && c.code === "EHFCL",
      ),
    );

    const americanFootballRes =
      await adapter.listCompetitions("american_football");
    assert.ok(
      americanFootballRes.data.every((c) => c.sport === "american_football"),
    );
    assert.ok(
      americanFootballRes.data.some(
        (c) => c.id === "thesportsdb:4391" && c.code === "NFL",
      ),
    );

    const iceHockeyRes = await adapter.listCompetitions("ice_hockey");
    assert.ok(iceHockeyRes.data.every((c) => c.sport === "ice_hockey"));
    assert.ok(
      iceHockeyRes.data.some(
        (c) => c.id === "thesportsdb:4380" && c.code === "NHL",
      ),
    );

    const fightingRes = await adapter.listCompetitions("fighting");
    assert.ok(fightingRes.data.every((c) => c.sport === "fighting"));
    assert.ok(
      fightingRes.data.some(
        (c) => c.id === "thesportsdb:4443" && c.code === "UFC",
      ),
    );
    assert.ok(
      fightingRes.data.some(
        (c) => c.id === "thesportsdb:4445" && c.code === "BOXING",
      ),
    );

    const golfRes = await adapter.listCompetitions("golf");
    assert.ok(golfRes.data.every((c) => c.sport === "golf"));
    assert.ok(
      golfRes.data.some(
        (c) => c.id === "thesportsdb:4425" && c.code === "PGA",
      ),
    );

    const cricketRes = await adapter.listCompetitions("cricket");
    assert.ok(cricketRes.data.every((c) => c.sport === "cricket"));
    assert.ok(
      cricketRes.data.some(
        (c) => c.id === "thesportsdb:4460" && c.code === "IPL",
      ),
    );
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

  it("maps competition standings table rows and redacts custom API key", async () => {
    const customKey = "standings-secret-key-99";
    const requestedUrls: string[] = [];

    const adapter = new TheSportsDBAdapter({
      apiKey: customKey,
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        return jsonResponse({
          table: [
            {
              intRank: "1",
              idTeam: "133738",
              strTeam: "Real Madrid",
              intPlayed: "30",
              intWin: "22",
              intDraw: "5",
              intLoss: "3",
              intGoalsFor: "65",
              intGoalsAgainst: "24",
              intGoalDifference: "41",
              intPoints: "71",
              strForm: "WWDWW",
              strLeague: "Spanish La Liga",
              strSeason: "2025-2026",
            },
            {
              intRank: "2",
              idTeam: "133739",
              strTeam: "Barcelona",
              intPlayed: "30",
              intWin: "21",
              intDraw: "4",
              intLoss: "5",
              intGoalsFor: "60",
              intGoalsAgainst: "27",
              intGoalDifference: "33",
              intPoints: "67",
              strForm: "WWLWW",
              strLeague: "Spanish La Liga",
              strSeason: "2025-2026",
            },
          ],
        });
      },
    });

    const result = await adapter.getCompetitionStandings("thesportsdb:4335", {
      season: "2025-2026",
    });

    assert.equal(requestedUrls.length, 1);
    assert.ok(
      requestedUrls[0].includes(
        `/${customKey}/lookuptable.php?l=4335&s=2025-2026`,
      ),
    );
    assert.ok(result.data);
    assert.deepEqual(result.data.competition, {
      id: "thesportsdb:4335",
      code: "PD",
      name: "Spanish La Liga",
    });
    assert.equal(result.data.season, "2025-2026");
    assert.equal(result.data.tables.length, 1);
    assert.equal(result.data.tables[0].type, "TOTAL");
    assert.deepEqual(result.data.tables[0].rows[0], {
      position: 1,
      team: { id: "thesportsdb:133738", name: "Real Madrid" },
      played: 30,
      won: 22,
      drawn: 5,
      lost: 3,
      goalsFor: 65,
      goalsAgainst: 24,
      goalDifference: 41,
      points: 71,
      form: "WWDWW",
    });
    assert.equal(result.data.tables[0].rows[1].position, 2);
    assert.equal(result.data.tables[0].rows[1].points, 67);

    assert.ok(result.source.sourceUrl);
    assert.ok(!result.source.sourceUrl.includes(customKey));
    assert.ok(result.source.sourceUrl.includes("/[REDACTED]/"));
    assert.ok(result.data.source.sourceUrl);
    assert.ok(!result.data.source.sourceUrl.includes(customKey));
    assert.ok(result.data.source.sourceUrl.includes("/[REDACTED]/"));
  });

  it("resolves MOTOGP schedule (4407), maps sport motogp, broadcasts, and falls back to strEvent when teams are missing", async () => {
    const requestedUrls: string[] = [];
    const adapter = new TheSportsDBAdapter({
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        return jsonResponse({
          events: [
            {
              idEvent: "3050001",
              idLeague: "4407",
              strLeague: "MotoGP",
              strSport: "Motorsport",
              strSeason: "2026",
              intRound: "5",
              strEvent: "Spanish Grand Prix",
              idHomeTeam: null,
              strHomeTeam: null,
              idAwayTeam: null,
              strAwayTeam: "",
              dateEvent: "2026-04-26",
              strTime: "12:00:00",
              strTimestamp: "2026-04-26T12:00:00+00:00",
              strStatus: "Not Started",
              strVenue: "Circuito de Jerez",
              strTVStation: "DAZN",
            },
          ],
        });
      },
    });

    const result = await adapter.getCompetitionSchedule("MOTOGP", {
      sport: "motogp",
    });

    assert.equal(requestedUrls.length, 1);
    assert.ok(requestedUrls[0].includes("/eventsnextleague.php?id=4407"));
    assert.equal(result.data.length, 1);

    const [event] = result.data;
    assert.equal(event.id, "thesportsdb:3050001");
    assert.equal(event.sport, "motogp");
    assert.deepEqual(event.competition, {
      id: "thesportsdb:4407",
      code: "MOTOGP",
      name: "MotoGP",
    });
    assert.equal(event.homeTeam.name, "Spanish Grand Prix");
    assert.equal(event.awayTeam.name, "Spanish Grand Prix");
    assert.deepEqual(event.broadcasts, [{ channel: "DAZN" }]);
    assert.equal(event.scheduleStatus, "confirmed");
  });

  it("resolves EUROLEAGUE standings (4546) and maps standings rows", async () => {
    const requestedUrls: string[] = [];
    const adapter = new TheSportsDBAdapter({
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        return jsonResponse({
          table: [
            {
              intRank: "1",
              idTeam: "134900",
              strTeam: "Real Madrid Baloncesto",
              intPlayed: "34",
              intWin: "27",
              intDraw: "0",
              intLoss: "7",
              intGoalsFor: "2950",
              intGoalsAgainst: "2680",
              intGoalDifference: "270",
              intPoints: "54",
              strLeague: "EuroLeague Basketball",
              strSeason: "2025-2026",
            },
          ],
        });
      },
    });

    const result = await adapter.getCompetitionStandings("EUROLEAGUE", {
      sport: "basketball",
    });

    assert.equal(requestedUrls.length, 1);
    assert.ok(requestedUrls[0].includes("/lookuptable.php?l=4546"));
    assert.ok(result.data);
    assert.deepEqual(result.data.competition, {
      id: "thesportsdb:4546",
      code: "EUROLEAGUE",
      name: "EuroLeague Basketball",
    });
    assert.equal(result.data.season, "2025-2026");
    assert.equal(result.data.tables.length, 1);
    assert.deepEqual(result.data.tables[0].rows[0], {
      position: 1,
      team: { id: "thesportsdb:134900", name: "Real Madrid Baloncesto" },
      played: 34,
      won: 27,
      drawn: 0,
      lost: 7,
      goalsFor: 2950,
      goalsAgainst: 2680,
      goalDifference: 270,
      points: 54,
    });
  });
});

describe("JolpicaF1Adapter", () => {
  it("reports isConfigured() === true and lists F1 competition only for f1 sport", async () => {
    const adapter = new JolpicaF1Adapter();
    assert.equal(adapter.isConfigured(), true);

    const f1Res = await adapter.listCompetitions("f1");
    assert.deepEqual(f1Res.data, [
      {
        id: "jolpica-f1:F1",
        code: "F1",
        name: "Formula 1 World Championship",
        sport: "f1",
        country: "World",
        provider: "jolpica-f1",
      },
    ]);

    const footballRes = await adapter.listCompetitions("football");
    assert.deepEqual(footballRes.data, []);
  });

  it("searchTeams filters constructors from /current/constructors.json", async () => {
    const requestedUrls: string[] = [];
    const adapter = new JolpicaF1Adapter({
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        return jsonResponse({
          MRData: {
            ConstructorTable: {
              season: "2026",
              Constructors: [
                {
                  constructorId: "ferrari",
                  name: "Ferrari",
                  nationality: "Italian",
                },
                {
                  constructorId: "mclaren",
                  name: "McLaren",
                  nationality: "British",
                },
                {
                  constructorId: "red_bull",
                  name: "Red Bull",
                  nationality: "Austrian",
                },
              ],
            },
          },
        });
      },
    });

    const result = await adapter.searchTeams("Ferrari", "f1");
    assert.equal(requestedUrls.length, 1);
    assert.equal(
      requestedUrls[0],
      "https://api.jolpi.ca/ergast/f1/current/constructors.json",
    );
    assert.deepEqual(result.data, [
      {
        id: "jolpica-f1:ferrari",
        name: "Ferrari",
        sport: "f1",
        country: "Italian",
        provider: "jolpica-f1",
      },
    ]);
  });

  it("getCompetitionSchedule maps confirmed and provisional races", async () => {
    const requestedUrls: string[] = [];
    const adapter = new JolpicaF1Adapter({
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        return jsonResponse({
          MRData: {
            RaceTable: {
              season: "2026",
              Races: [
                {
                  season: "2026",
                  round: "1",
                  raceName: "Australian Grand Prix",
                  Circuit: {
                    circuitId: "albert_park",
                    circuitName: "Albert Park Grand Prix Circuit",
                    Location: {
                      locality: "Melbourne",
                      country: "Australia",
                    },
                  },
                  date: "2026-03-08",
                  time: "04:00:00Z",
                },
                {
                  season: "2026",
                  round: "2",
                  raceName: "Chinese Grand Prix",
                  Circuit: {
                    circuitId: "shanghai",
                    circuitName: "Shanghai International Circuit",
                    Location: {
                      locality: "Shanghai",
                      country: "China",
                    },
                  },
                  date: "2026-03-15",
                },
              ],
            },
          },
        });
      },
    });

    const result = await adapter.getCompetitionSchedule("F1");
    assert.equal(requestedUrls.length, 1);
    assert.equal(
      requestedUrls[0],
      "https://api.jolpi.ca/ergast/f1/current.json",
    );
    assert.equal(result.data.length, 2);

    const [confirmed, provisional] = result.data;
    assert.equal(confirmed.id, "jolpica-f1:2026-1");
    assert.equal(confirmed.sport, "f1");
    assert.equal(confirmed.scheduleStatus, "confirmed");
    assert.equal(confirmed.startTimeUtc, "2026-03-08T04:00:00Z");
    assert.equal(confirmed.date, "2026-03-08");
    assert.equal(
      confirmed.venue,
      "Albert Park Grand Prix Circuit, Melbourne, Australia",
    );
    assert.equal(confirmed.round, "Round 1");
    assert.equal(confirmed.homeTeam.name, "Australian Grand Prix");

    assert.equal(provisional.id, "jolpica-f1:2026-2");
    assert.equal(provisional.sport, "f1");
    assert.equal(provisional.scheduleStatus, "provisional");
    assert.equal(provisional.startTimeUtc, null);
    assert.equal(provisional.date, "2026-03-15");
    assert.equal(
      provisional.venue,
      "Shanghai International Circuit, Shanghai, China",
    );
  });

  it("getEventDetails fetches /2026/1.json and returns null on 404", async () => {
    const requestedUrls: string[] = [];
    const adapter = new JolpicaF1Adapter({
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        if (url.endsWith("/2026/99.json")) {
          return jsonResponse({ message: "Not found" }, { status: 404 });
        }
        return jsonResponse({
          MRData: {
            RaceTable: {
              season: "2026",
              round: "1",
              Races: [
                {
                  season: "2026",
                  round: "1",
                  raceName: "Australian Grand Prix",
                  Circuit: {
                    circuitId: "albert_park",
                    circuitName: "Albert Park Grand Prix Circuit",
                    Location: {
                      locality: "Melbourne",
                      country: "Australia",
                    },
                  },
                  date: "2026-03-08",
                  time: "04:00:00Z",
                },
              ],
            },
          },
        });
      },
    });

    const found = await adapter.getEventDetails("jolpica-f1:2026-1");
    assert.equal(requestedUrls[0], "https://api.jolpi.ca/ergast/f1/2026/1.json");
    assert.ok(found.data);
    assert.equal(found.data.id, "jolpica-f1:2026-1");
    assert.equal(found.data.homeTeam.name, "Australian Grand Prix");
    assert.equal(found.data.scheduleStatus, "confirmed");
    assert.equal(found.data.startTimeUtc, "2026-03-08T04:00:00Z");

    const notFound = await adapter.getEventDetails("jolpica-f1:2026-99");
    assert.equal(
      requestedUrls[1],
      "https://api.jolpi.ca/ergast/f1/2026/99.json",
    );
    assert.equal(notFound.data, null);
  });

  it("getCompetitionStandings fetches driverStandings and constructorStandings in parallel and maps both tables", async () => {
    const requestedUrls: string[] = [];
    const adapter = new JolpicaF1Adapter({
      fetchFn: async (input) => {
        const url = typeof input === "string" ? input : input.toString();
        requestedUrls.push(url);
        if (url.endsWith("/current/driverStandings.json")) {
          return jsonResponse({
            MRData: {
              StandingsTable: {
                season: "2026",
                StandingsLists: [
                  {
                    season: "2026",
                    round: "5",
                    DriverStandings: [
                      {
                        position: "1",
                        points: "110",
                        wins: "3",
                        Driver: {
                          driverId: "leclerc",
                          code: "LEC",
                          givenName: "Charles",
                          familyName: "Leclerc",
                        },
                        Constructors: [
                          {
                            constructorId: "ferrari",
                            name: "Ferrari",
                          },
                        ],
                      },
                    ],
                  },
                ],
              },
            },
          });
        }
        if (url.endsWith("/current/constructorStandings.json")) {
          return jsonResponse({
            MRData: {
              StandingsTable: {
                season: "2026",
                StandingsLists: [
                  {
                    season: "2026",
                    round: "5",
                    ConstructorStandings: [
                      {
                        position: "1",
                        points: "195",
                        wins: "4",
                        Constructor: {
                          constructorId: "ferrari",
                          name: "Ferrari",
                        },
                      },
                    ],
                  },
                ],
              },
            },
          });
        }
        return jsonResponse({}, { status: 404 });
      },
    });

    const result = await adapter.getCompetitionStandings("F1");
    assert.equal(requestedUrls.length, 2);
    assert.ok(
      requestedUrls.includes(
        "https://api.jolpi.ca/ergast/f1/current/driverStandings.json",
      ),
    );
    assert.ok(
      requestedUrls.includes(
        "https://api.jolpi.ca/ergast/f1/current/constructorStandings.json",
      ),
    );

    assert.ok(result.data);
    assert.deepEqual(result.data.competition, {
      id: "jolpica-f1:F1",
      code: "F1",
      name: "Formula 1 World Championship",
    });
    assert.equal(result.data.season, "2026");
    assert.equal(result.data.tables.length, 2);

    const [driversTable, constructorsTable] = result.data.tables;
    assert.equal(driversTable.type, "DRIVERS");
    assert.equal(driversTable.stage, "Drivers Championship");
    assert.deepEqual(driversTable.rows[0], {
      position: 1,
      team: {
        id: "jolpica-f1:leclerc",
        name: "Charles Leclerc (Ferrari)",
        tla: "LEC",
      },
      played: 0,
      won: 3,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 110,
    });

    assert.equal(constructorsTable.type, "CONSTRUCTORS");
    assert.equal(constructorsTable.stage, "Constructors Championship");
    assert.deepEqual(constructorsTable.rows[0], {
      position: 1,
      team: {
        id: "jolpica-f1:ferrari",
        name: "Ferrari",
      },
      played: 0,
      won: 4,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 195,
    });
  });
});
