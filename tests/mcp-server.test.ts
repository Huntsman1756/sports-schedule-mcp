import assert from "node:assert/strict";
import type http from "node:http";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/client";
import { InMemoryTransport } from "@modelcontextprotocol/server";
import { loadConfig, type AppConfig } from "../src/config.js";
import { createMcpServer } from "../src/mcp/server.js";
import { SportsScheduleService } from "../src/service.js";
import { startHttpServer } from "../src/transports/http.js";
import type {
  Competition,
  CompetitionStandings,
  ProviderResult,
  SourceAttribution,
  Sport,
  SportEvent,
  SportsProviderAdapter,
  Team,
} from "../src/types.js";

function createMockProvider(): SportsProviderAdapter {
  const fetchedAt = "2026-04-01T12:00:00.000Z";
  const source: SourceAttribution = {
    provider: "mock-sports",
    attribution: "Mock Sports Data Provider",
    sourceUrl: "https://mock.example/api",
    fetchedAt,
  };

  const competitions: Competition[] = [
    {
      id: "mock-sports:PD",
      code: "PD",
      name: "LaLiga",
      sport: "football",
      country: "Spain",
      season: "2025/2026",
      provider: "mock-sports",
    },
  ];

  const teams: Team[] = [
    {
      id: "mock-sports:86",
      name: "Real Madrid CF",
      shortName: "Real Madrid",
      tla: "RMA",
      sport: "football",
      country: "Spain",
      venue: "Santiago Bernabeu",
      provider: "mock-sports",
    },
  ];

  const events: SportEvent[] = [
    {
      id: "mock-sports:101",
      sport: "football",
      competition: { id: "mock-sports:PD", code: "PD", name: "LaLiga" },
      season: "2025/2026",
      round: "Matchday 33",
      homeTeam: { id: "mock-sports:86", name: "Real Madrid CF" },
      awayTeam: { id: "mock-sports:81", name: "FC Barcelona" },
      startTimeUtc: "2026-04-26T19:00:00Z",
      date: "2026-04-26",
      scheduleStatus: "confirmed",
      scheduleStatusReason: "Exact kickoff date and time confirmed.",
      venue: "Santiago Bernabeu",
      broadcasts: [{ channel: "Movistar LaLiga" }],
      source,
    },
    {
      id: "mock-sports:102",
      sport: "football",
      competition: { id: "mock-sports:PD", code: "PD", name: "LaLiga" },
      season: "2025/2026",
      round: "Matchday 35",
      homeTeam: { id: "mock-sports:86", name: "Real Madrid CF" },
      awayTeam: { id: "mock-sports:78", name: "Atletico Madrid" },
      startTimeUtc: null,
      date: "2026-05-10",
      scheduleStatus: "provisional",
      scheduleStatusReason: "Kickoff time not yet confirmed by league.",
      source,
    },
    {
      id: "mock-sports:103",
      sport: "football",
      competition: { id: "mock-sports:PD", code: "PD", name: "LaLiga" },
      season: "2025/2026",
      round: "Matchday 30",
      homeTeam: { id: "mock-sports:86", name: "Real Madrid CF" },
      awayTeam: { id: "mock-sports:559", name: "Sevilla FC" },
      startTimeUtc: "2026-04-05T19:00:00Z",
      date: "2026-04-05",
      scheduleStatus: "finished",
      scheduleStatusReason: "Match has finished.",
      matchPhase: "finished",
      venue: "Santiago Bernabeu",
      score: {
        home: 3,
        away: 1,
        halfTime: { home: 1, away: 1 },
        fullTime: { home: 3, away: 1 },
      },
      lineups: {
        confirmed: true,
        home: {
          formation: "4-3-3",
          coach: "Carlo Ancelotti",
          starters: ["Thibaut Courtois", "Jude Bellingham"],
          substitutes: ["Luka Modric"],
        },
        away: {
          formation: "4-2-3-1",
          coach: "Garcia Pimienta",
          starters: ["Orjan Nyland"],
        },
      },
      broadcasts: [{ channel: "Movistar LaLiga" }],
      source,
    },
  ];

  const standings: CompetitionStandings = {
    competition: { id: "mock-sports:PD", code: "PD", name: "LaLiga" },
    season: "2025/2026",
    tables: [
      {
        stage: "REGULAR_SEASON",
        type: "TOTAL",
        rows: [
          {
            position: 1,
            team: { id: "mock-sports:86", name: "Real Madrid CF", tla: "RMA" },
            played: 30,
            won: 22,
            drawn: 5,
            lost: 3,
            goalsFor: 65,
            goalsAgainst: 24,
            goalDifference: 41,
            points: 71,
            form: "WWDWW",
          },
          {
            position: 2,
            team: { id: "mock-sports:81", name: "FC Barcelona", tla: "FCB" },
            played: 30,
            won: 21,
            drawn: 4,
            lost: 5,
            goalsFor: 60,
            goalsAgainst: 27,
            goalDifference: 33,
            points: 67,
            form: "WWLWW",
          },
        ],
      },
    ],
    source,
  };

  return {
    id: "mock-sports",
    displayName: "Mock Sports",
    attribution: source.attribution,
    supportedSports: ["football"] as const,

    isConfigured(): boolean {
      return true;
    },

    async listCompetitions(sport?: Sport): Promise<ProviderResult<Competition[]>> {
      const filtered = sport
        ? competitions.filter((c) => c.sport === sport)
        : competitions;
      return { data: filtered, source };
    },

    async searchTeams(
      query: string,
      sport?: Sport,
    ): Promise<ProviderResult<Team[]>> {
      const q = query.trim().toLowerCase();
      const filtered = teams.filter(
        (t) =>
          (!sport || t.sport === sport) && t.name.toLowerCase().includes(q),
      );
      return { data: filtered, source };
    },

    async getTeamSchedule(): Promise<ProviderResult<SportEvent[]>> {
      return { data: events, source };
    },

    async getCompetitionSchedule(): Promise<ProviderResult<SportEvent[]>> {
      return { data: events, source };
    },

    async getEventDetails(
      eventId: string,
    ): Promise<ProviderResult<SportEvent | null>> {
      const rawId = eventId.includes(":") ? eventId.split(":")[1] : eventId;
      const found = events.find((e) => e.id.endsWith(`:${rawId}`)) ?? null;
      return { data: found, source };
    },

    async getCompetitionStandings(
      competitionId: string,
    ): Promise<ProviderResult<CompetitionStandings | null>> {
      const rawId = competitionId.includes(":")
        ? competitionId.split(":")[1]
        : competitionId;
      return {
        data: rawId.toUpperCase() === "PD" ? standings : null,
        source,
      };
    },
  };
}

function createTestService(): SportsScheduleService {
  const config = loadConfig({}, {});
  return new SportsScheduleService([createMockProvider()], config);
}

function getTextContent(result: { content: Array<{ type: string; text?: string }> }): string {
  return result.content
    .filter((item): item is { type: "text"; text: string } => item.type === "text" && typeof item.text === "string")
    .map((item) => item.text)
    .join("\n");
}

describe("MCP server tools and annotations", () => {
  it("lists the read-only sports tools with expected annotations", async () => {
    const service = createTestService();
    const server = createMcpServer(service);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    try {
      const { tools } = await client.listTools();
      const expectedNames = [
        "list_competitions",
        "search_teams",
        "get_team_schedule",
        "get_competition_schedule",
        "get_event_details",
        "get_competition_standings",
        "export_schedule_ics",
        "get_sports_briefing",
        "get_motorsport_weekend",
      ];

      assert.deepEqual(
        tools.map((tool) => tool.name).sort(),
        [...expectedNames].sort(),
      );

      for (const tool of tools) {
        assert.equal(
          tool.annotations?.readOnlyHint,
          true,
          `${tool.name} should have readOnlyHint === true`,
        );
        assert.equal(
          tool.annotations?.destructiveHint,
          false,
          `${tool.name} should have destructiveHint === false`,
        );
        assert.equal(
          tool.annotations?.idempotentHint,
          true,
          `${tool.name} should have idempotentHint === true`,
        );
      }
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("handles get_team_schedule with confirmed_only false/true and validates missing team args", async () => {
    const service = createTestService();
    const server = createMcpServer(service);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    try {
      const allResult = await client.callTool({
        name: "get_team_schedule",
        arguments: {
          team_id: "mock-sports:86",
          from_date: "2026-04-01",
          confirmed_only: false,
        },
      });
      assert.notEqual(allResult.isError, true);
      const allText = getTextContent(allResult as { content: Array<{ type: string; text?: string }> });
      assert.match(allText, /\[CONFIRMED\]/);
      assert.match(allText, /\[PROVISIONAL\]/);

      const confirmedResult = await client.callTool({
        name: "get_team_schedule",
        arguments: {
          team_id: "mock-sports:86",
          from_date: "2026-04-01",
          confirmed_only: true,
        },
      });
      assert.notEqual(confirmedResult.isError, true);
      const confirmedText = getTextContent(
        confirmedResult as { content: Array<{ type: string; text?: string }> },
      );
      assert.match(confirmedText, /\[CONFIRMED\]/);
      assert.doesNotMatch(confirmedText, /\[PROVISIONAL\]/);

      const missingTeamResult = await client.callTool({
        name: "get_team_schedule",
        arguments: {},
      });
      assert.equal(missingTeamResult.isError, true);

      const listRes = await client.callTool({
        name: "list_competitions",
        arguments: { sport: "football" },
      });
      assert.notEqual(listRes.isError, true);
      assert.match(
        getTextContent(listRes as { content: Array<{ type: string; text?: string }> }),
        /LaLiga/,
      );

      const searchRes = await client.callTool({
        name: "search_teams",
        arguments: { query: "Real", sport: "football" },
      });
      assert.notEqual(searchRes.isError, true);
      assert.match(
        getTextContent(searchRes as { content: Array<{ type: string; text?: string }> }),
        /Real Madrid CF/,
      );

      const compScheduleRes = await client.callTool({
        name: "get_competition_schedule",
        arguments: { competition_id: "mock-sports:PD", from_date: "2026-04-01" },
      });
      assert.notEqual(compScheduleRes.isError, true);
      assert.match(
        getTextContent(compScheduleRes as { content: Array<{ type: string; text?: string }> }),
        /\[CONFIRMED\]/,
      );

      const eventRes = await client.callTool({
        name: "get_event_details",
        arguments: { event_id: "mock-sports:101" },
      });
      assert.notEqual(eventRes.isError, true);
      assert.match(
        getTextContent(eventRes as { content: Array<{ type: string; text?: string }> }),
        /Movistar LaLiga/,
      );

      const enrichedEventRes = await client.callTool({
        name: "get_event_details",
        arguments: { event_id: "mock-sports:103" },
      });
      assert.notEqual(enrichedEventRes.isError, true);
      const enrichedEventText = getTextContent(
        enrichedEventRes as { content: Array<{ type: string; text?: string }> },
      );
      assert.match(enrichedEventText, /Phase: finished/);
      assert.match(enrichedEventText, /3 - 1 \| HT 1-1 \| FT 3-1/);
      assert.match(enrichedEventText, /Lineups \(confirmed\):/);
      assert.match(
        enrichedEventText,
        /Real Madrid CF \(4-3-3\): Thibaut Courtois, Jude Bellingham \[Coach: Carlo Ancelotti\]/,
      );
      assert.match(
        enrichedEventText,
        /Sevilla FC \(4-2-3-1\): Orjan Nyland \[Coach: Garcia Pimienta\]/,
      );

      const standingsRes = await client.callTool({
        name: "get_competition_standings",
        arguments: {
          competition_id: "mock-sports:PD",
          sport: "football",
          season: "2025/2026",
        },
      });
      assert.notEqual(standingsRes.isError, true);
      const standingsText = getTextContent(
        standingsRes as { content: Array<{ type: string; text?: string }> },
      );
      assert.match(standingsText, /## Standings: LaLiga \(PD\) — Season 2025\/2026/);
      assert.match(
        standingsText,
        /\| Pos \| Team \| P \| W \| D \| L \| GF \| GA \| GD \| Pts \| Form \|/,
      );
      assert.match(
        standingsText,
        /\| 1 \| Real Madrid CF \| 30 \| 22 \| 5 \| 3 \| 65 \| 24 \| \+41 \| 71 \| WWDWW \|/,
      );
      assert.match(
        standingsText,
        /\| 2 \| FC Barcelona \| 30 \| 21 \| 4 \| 5 \| 60 \| 27 \| \+33 \| 67 \| WWLWW \|/,
      );

      const structured = (
        standingsRes as { structuredContent?: Record<string, unknown> }
      ).structuredContent;
      assert.ok(structured);
      assert.equal(structured.competitionId, "mock-sports:PD");
      assert.equal(structured.sport, "football");
      assert.equal(structured.season, "2025/2026");
      assert.ok(structured.standings);
    } finally {
      await client.close();
      await server.close();
    }
  });

  it("exports schedule as ICS and Google Calendar links via export_schedule_ics and validates required inputs", async () => {
    const service = createTestService();
    const server = createMcpServer(service);
    const client = new Client({ name: "test-client", version: "1.0.0" });
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

    await Promise.all([
      server.connect(serverTransport),
      client.connect(clientTransport),
    ]);

    try {
      const exportRes = await client.callTool({
        name: "export_schedule_ics",
        arguments: {
          team_name: "Real Madrid",
          from_date: "2026-04-01",
        },
      });
      assert.notEqual(exportRes.isError, true);

      const exportText = getTextContent(
        exportRes as { content: Array<{ type: string; text?: string }> },
      );
      assert.match(exportText, /```ics\nBEGIN:VCALENDAR/);
      assert.match(exportText, /END:VCALENDAR\n```/);
      assert.match(
        exportText,
        /\[Add to Google Calendar\]\(https:\/\/calendar\.google\.com\/calendar\/render\?/,
      );
      assert.match(exportText, /\[PROVISIONAL\]/);

      const structured = (
        exportRes as { structuredContent?: Record<string, unknown> }
      ).structuredContent;
      assert.ok(structured);
      assert.equal(typeof structured.ics, "string");
      assert.ok((structured.ics as string).includes("BEGIN:VCALENDAR"));
      assert.ok((structured.ics as string).includes("DTSTART:20260426T190000Z"));
      assert.ok(
        (structured.ics as string).includes(
          "SUMMARY:[PROVISIONAL] Real Madrid CF vs Atletico Madrid",
        ),
      );

      const missingParamsRes = await client.callTool({
        name: "export_schedule_ics",
        arguments: {},
      });
      assert.equal(missingParamsRes.isError, true);
    } finally {
      await client.close();
      await server.close();
    }
  });
});

async function closeHttpServer(httpServer: http.Server): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    httpServer.close((err) => {
      if (err) reject(err);
      else resolve();
    });
  });
}

function createDiscoverPayload(): string {
  return JSON.stringify({
    jsonrpc: "2.0",
    id: 1,
    method: "server/discover",
    params: {
      _meta: {
        "io.modelcontextprotocol/protocolVersion": "2026-07-28",
        "io.modelcontextprotocol/clientInfo": {
          name: "test",
          version: "1.0.0",
        },
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    },
  });
}

interface McpDiscoverResponse {
  result?: {
    supportedVersions?: string[];
    capabilities?: Record<string, unknown>;
    _meta?: {
      "io.modelcontextprotocol/serverInfo"?: {
        name?: string;
        version?: string;
      };
    };
  };
}

async function parseMcpResponseBody(
  response: Response,
): Promise<McpDiscoverResponse> {
  const contentType = response.headers.get("content-type") ?? "";
  const rawBody = await response.text();

  if (contentType.includes("text/event-stream")) {
    const dataLines = rawBody
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice("data:".length).trim())
      .filter((line) => line.length > 0);
    assert.ok(dataLines.length > 0, `Expected SSE data lines in: ${rawBody}`);
    return JSON.parse(dataLines[dataLines.length - 1]) as McpDiscoverResponse;
  }

  return JSON.parse(rawBody) as McpDiscoverResponse;
}

describe("Streamable HTTP transport", () => {
  it("serves GET /health (200) and modern MCP 2026-07-28 POST /mcp server/discover (200)", async () => {
    const service = createTestService();
    const baseConfig = loadConfig({}, {});
    const config: AppConfig = {
      ...baseConfig,
      transport: "http",
      http: {
        host: "127.0.0.1",
        port: 0,
        path: "/mcp",
      },
    };

    config.http.allowedOrigin = loadConfig({}, {
      SPORTS_MCP_ALLOWED_ORIGIN: "https://agent.example",
    }).http.allowedOrigin;
    const httpServer = await startHttpServer(service, config);
    try {
      const address = httpServer.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const preflight = await fetch(`${baseUrl}/mcp`, {
        method: "OPTIONS",
        headers: {
          Origin: "https://agent.example",
          "Access-Control-Request-Method": "POST",
          "Access-Control-Request-Headers": "Mcp-Method,Mcp-Name,MCP-Protocol-Version",
        },
      });
      assert.equal(preflight.status, 204);
      assert.equal(preflight.headers.get("access-control-allow-origin"), "https://agent.example");
      const allowed = preflight.headers.get("access-control-allow-headers") ?? "";
      for (const header of ["Mcp-Method", "Mcp-Name", "MCP-Protocol-Version"]) {
        assert.ok(allowed.split(", ").includes(header));
      }
      const denied = await fetch(`${baseUrl}/mcp`, {
        method: "POST", headers: { Origin: "https://other.example" },
      });
      assert.equal(denied.status, 403);
      assert.equal(denied.headers.get("access-control-allow-origin"), null);

      const healthResponse = await fetch(`${baseUrl}/health`);
      assert.equal(healthResponse.status, 200);
      const healthBody = (await healthResponse.json()) as {
        status: string;
        name: string;
        version: string;
        authEnabled: boolean;
        providers: Array<{ id: string }>;
      };
      assert.equal(healthBody.status, "ok");
      assert.equal(healthBody.name, "sports-schedule-mcp");
      assert.equal(healthBody.version, "0.8.0");
      assert.equal(healthBody.authEnabled, false);
      assert.equal(healthBody.providers[0]?.id, "mock-sports");

      const discoverResponse = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "server/discover",
        },
        body: createDiscoverPayload(),
      });
      assert.equal(discoverResponse.status, 200);
      const discoverBody = await parseMcpResponseBody(discoverResponse);
      const serverInfo =
        discoverBody.result?._meta?.["io.modelcontextprotocol/serverInfo"];
      assert.equal(serverInfo?.name, "sports-schedule-mcp");
      assert.equal(serverInfo?.version, "0.8.0");
      assert.ok(discoverBody.result?.supportedVersions?.includes("2026-07-28"));
    } finally {
      await closeHttpServer(httpServer);
    }
  });

  it("enforces Bearer auth on /mcp while keeping /health public", async () => {
    const service = createTestService();
    const baseConfig = loadConfig({}, {});
    const config: AppConfig = {
      ...baseConfig,
      transport: "http",
      http: {
        host: "127.0.0.1",
        port: 0,
        path: "/mcp",
        authToken: "test-secret-token",
      },
    };

    const httpServer = await startHttpServer(service, config);
    try {
      const address = httpServer.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const healthResponse = await fetch(`${baseUrl}/health`);
      assert.equal(healthResponse.status, 200);
      const healthBody = (await healthResponse.json()) as {
        status: string;
        version: string;
        authEnabled: boolean;
      };
      assert.equal(healthBody.status, "ok");
      assert.equal(healthBody.version, "0.8.0");
      assert.equal(healthBody.authEnabled, true);

      const unauthResponse = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "server/discover",
        },
        body: createDiscoverPayload(),
      });
      assert.equal(unauthResponse.status, 401);
      assert.equal(unauthResponse.headers.get("www-authenticate"), "Bearer");

      const wrongTokenResponse = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "server/discover",
          Authorization: "Bearer wrong-token",
        },
        body: createDiscoverPayload(),
      });
      assert.equal(wrongTokenResponse.status, 401);

      const validTokenResponse = await fetch(`${baseUrl}/mcp`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          "MCP-Protocol-Version": "2026-07-28",
          "Mcp-Method": "server/discover",
          Authorization: "Bearer test-secret-token",
        },
        body: createDiscoverPayload(),
      });
      assert.equal(validTokenResponse.status, 200);
      const discoverBody = await parseMcpResponseBody(validTokenResponse);
      const serverInfo =
        discoverBody.result?._meta?.["io.modelcontextprotocol/serverInfo"];
      assert.equal(serverInfo?.name, "sports-schedule-mcp");
      assert.equal(serverInfo?.version, "0.8.0");
    } finally {
      await closeHttpServer(httpServer);
    }
  });
});

it("briefs the upcoming weekend with local dates and viewer overlaps across different teams", async () => {
  const provider = createMockProvider();
  const original = provider.getCompetitionSchedule.bind(provider);
  provider.getCompetitionSchedule = async (id, opts) => {
    if (id === "broken") throw new Error("unavailable");
    const result = await original("PD", opts);
    const first = result.data[0];
    result.data = [first, first,
      { ...first, id:"second", startTimeUtc:"2026-04-26T20:45:00Z", homeTeam:{name:"Betis"}, awayTeam:{name:"Valencia"} },
      { ...first, id:"nextDay", startTimeUtc:"2026-04-26T23:15:00Z" },
      { ...first, id:"uncertain", scheduleStatus:"provisional" },
    ];
    return result;
  };
  const service = new SportsScheduleService([provider], loadConfig({},{}));
  const server = createMcpServer(service);
  const client = new Client({name:"test",version:"1"});
  const [a,b] = InMemoryTransport.createLinkedPair();
  await Promise.all([client.connect(a), server.connect(b)]);
  try {
    const result = await client.callTool({name:"get_sports_briefing", arguments:{
      period:"weekend", date:"2026-04-24", timezone:"Europe/Madrid",
      competition_ids:["mock-sports:PD","mock-sports:broken"],
    }});
    assert.notEqual(result.isError,true,JSON.stringify(result.content));
    const report = result.structuredContent as Record<string, unknown>;
    assert.equal(report.fromDate,"2026-04-25");
    assert.equal(report.toDate,"2026-04-26");
    assert.equal(report.count,3);
    assert.equal(report.conflictCount,1);
    assert.equal(report.partialFailure,true);
  } finally { await Promise.all([client.close(),server.close()]); }
});
