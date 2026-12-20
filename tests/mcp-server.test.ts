import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { describe, it } from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { loadConfig, type AppConfig } from "../src/config.js";
import { createMcpServer } from "../src/mcp/server.js";
import { SportsScheduleService } from "../src/service.js";
import { startHttpServer } from "../src/transports/http.js";
import type {
  Competition,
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
  ];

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
  it("lists all 5 read-only tools with expected annotations", async () => {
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
        arguments: { competition_id: "mock-sports:PD" },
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
    } finally {
      await client.close();
      await server.close();
    }
  });
});

describe("Streamable HTTP transport", () => {
  it("serves GET /health (200) and rejects GET /mcp (405 JSON-RPC error)", async () => {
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

    const httpServer = await startHttpServer(service, config);
    try {
      const address = httpServer.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${address.port}`;

      const healthResponse = await fetch(`${baseUrl}/health`);
      assert.equal(healthResponse.status, 200);
      const healthBody = (await healthResponse.json()) as {
        status: string;
        name: string;
        providers: Array<{ id: string }>;
      };
      assert.equal(healthBody.status, "ok");
      assert.equal(healthBody.name, "sports-schedule-mcp");
      assert.equal(healthBody.providers[0]?.id, "mock-sports");

      const getMcpResponse = await fetch(`${baseUrl}/mcp`, { method: "GET" });
      assert.equal(getMcpResponse.status, 405);
      const mcpErrorBody = (await getMcpResponse.json()) as {
        jsonrpc: string;
        error: { code: number; message: string };
        id: null;
      };
      assert.equal(mcpErrorBody.jsonrpc, "2.0");
      assert.equal(mcpErrorBody.error.code, -32000);
      assert.equal(mcpErrorBody.id, null);
    } finally {
      await new Promise<void>((resolve, reject) => {
        httpServer.close((err) => {
          if (err) reject(err);
          else resolve();
        });
      });
    }
  });
});
