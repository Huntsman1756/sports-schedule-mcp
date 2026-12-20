# sports-schedule-mcp

Open-source, **read-only** Model Context Protocol (MCP) server (v0.2.0) for querying multi-sport schedules, match lifecycle milestones, and standings from any compatible AI agent, explicitly distinguishing **confirmed** (`[CONFIRMED]`) kickoff times from **provisional** (`[PROVISIONAL]`) fixtures.

Built on `@modelcontextprotocol/server` v2, `sports-schedule-mcp` implements **MCP 2026-07-28** compliance with automatic backward compatibility for **`2025-*`** clients over both `stdio` (via `serveStdio`) and stateless `Streamable HTTP` (via `createMcpHandler`).

In competitions like LaLiga, full matchdays are published months in advance, while exact kickoff dates and times are often confirmed only 2–3 weeks before matchday. `sports-schedule-mcp` surfaces that status explicitly (`confirmed`, `provisional`, `postponed`, `cancelled`, `finished`, `live`, `tbd`) alongside localized kickoff times, match lifecycle milestones, period scores, venue information, and available broadcasts so AI agents never present a provisional fixture date as a confirmed kickoff time.

Starting with **Football** (LaLiga, UEFA Champions League, Premier League, Copa del Rey, Serie A, Bundesliga), the architecture is natively extensible across multiple sports including **Basketball**, **Formula 1**, **Baseball**, and **Rugby**.

---

> **Independence & Project Notice**
>
> `sports-schedule-mcp` is an independent, **read-only** open-source community project (MIT License). It is **not affiliated with, sponsored by, or endorsed by** LaLiga, UEFA, FIFA, RFEF, Premier League, NBA, ACB, Formula 1, MLB, clubs, or television broadcasters.
> All data is retrieved from public APIs or official endpoints using user-supplied credentials (**BYOK — Bring Your Own Key**), without web scraping or redistribution of copyrighted media assets.

---

## Supported Providers & Sports

The server ships ready to run for **Football** out of the box and supports multi-sport queries (`football`, `basketball`, `f1`, `baseball`, `rugby`).

| Provider | ID | Configuration | Supported Sports | Coverage & Highlights |
| :--- | :--- | :--- | :--- | :--- |
| **TheSportsDB** | `thesportsdb` | Works out of the box (defaults to public test key `"123"`; configurable via `THESPORTSDB_API_KEY`) | `football`, `basketball`, `f1`, `baseball`, `rugby` | Curated competitions include LaLiga (`4335`), UEFA Champions League (`4480`), Copa del Rey (`4483`), Premier League (`4328`), Serie A (`4332`), Bundesliga (`4331`), NBA (`4387`), Liga ACB (`4408`), Formula 1 (`4370`), MLB (`4424`), and Six Nations (`4714`). |
| **Football-Data.org** | `football-data` | Optional — **BYOK** (`FOOTBALL_DATA_API_KEY`) | `football` | Free tier covers LaLiga (`PD`), UEFA Champions League (`CL`), Premier League (`PL`), Serie A (`SA`), Bundesliga (`BL1`), and more. Accurately distinguishes `TIMED` (confirmed kickoff) from `SCHEDULED` (provisional date). |

Default provider priority: `football-data,thesportsdb`. When `FOOTBALL_DATA_API_KEY` is not set, `football-data` is gracefully skipped and queries automatically fall back to `thesportsdb`.

> **Provider Coverage Note:** TheSportsDB's free public test key (`"123"`) only returns the next upcoming event per team or league. Adding a free `FOOTBALL_DATA_API_KEY` (**BYOK**) unlocks full-season fixtures, league standings tables, and exact `TIMED` vs. `SCHEDULED` kickoff confirmation tracking for supported football competitions.

---

## Quick Start

Prerequisites: **Node.js >= 20.0.0**.

```bash
git clone https://github.com/Huntsman1756/sports-schedule-mcp.git
cd sports-schedule-mcp
npm install
npm run build
```

### Local Mode (`stdio`)

Default transport for local MCP clients (Claude Desktop, Cursor, VS Code, Hermes, Instinct, Dots, etc.), powered by `serveStdio` from `@modelcontextprotocol/server/stdio` (MCP `2026-07-28` with automatic `2025-*` client fallback):

```bash
npm start
# or directly after building:
node dist/index.js
```

### Remote Mode (`Streamable HTTP`)

Starts a **stateless** MCP Streamable HTTP server via `createMcpHandler` (default MCP endpoint at `/mcp`, supporting MCP `2026-07-28` with automatic `2025-*` client fallback) together with a public `/health` readiness endpoint:

```bash
npm run start:http
# equivalent to:
node dist/index.js --transport http --host 127.0.0.1 --port 3000 --path /mcp
```

For private remote deployments, protect `/mcp` with optional HTTP Bearer authentication via `SPORTS_MCP_AUTH_TOKEN`, `--auth-token <token>`, or `http.authToken` in JSON config:

```bash
node dist/index.js --transport http --host 0.0.0.0 --port 3000 --auth-token "your-secret-token"
```

When Bearer auth is enabled, requests to `/mcp` without a valid `Authorization: Bearer <token>` header receive `401 Unauthorized`, while `GET /health` remains public for load balancers and readiness probes.

Verify the health endpoint:

```bash
curl http://127.0.0.1:3000/health
```

Expected response (`200 OK`):

```json
{
  "status": "ok",
  "name": "sports-schedule-mcp",
  "version": "0.2.0",
  "protocol": "2026-07-28 (with 2025-* fallback)",
  "authEnabled": false,
  "providers": [...]
}
```

> **Note:** In stateless Streamable HTTP mode, MCP requests are sent via `POST` to the configured MCP path (`/mcp`). `GET` and `DELETE` requests on `/mcp` return `405 Method Not Allowed`.

---

## Client Configuration Snippets

Replace `/path/to/sports-schedule-mcp/dist/index.js` with the path where you built the repository. To enable Football-Data.org, add `"FOOTBALL_DATA_API_KEY": "your_api_key"` inside the `env` object.

### Claude Desktop (`stdio`)

In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "sports-schedule-mcp": {
      "command": "node",
      "args": ["/path/to/sports-schedule-mcp/dist/index.js"],
      "env": {
        "SPORTS_MCP_TIMEZONE": "Europe/Madrid"
      }
    }
  }
}
```

### Cursor / VS Code (`stdio` or `Streamable HTTP`)

#### Option A: `stdio` (`.cursor/mcp.json` or `.vscode/mcp.json`)

```json
{
  "mcpServers": {
    "sports-schedule-mcp": {
      "command": "node",
      "args": ["/path/to/sports-schedule-mcp/dist/index.js"],
      "env": {
        "SPORTS_MCP_TIMEZONE": "Europe/Madrid"
      }
    }
  }
}
```

> For VS Code `.vscode/mcp.json` (under `"servers"`), add `"type": "stdio"` if required by your version.

#### Option B: `Streamable HTTP` (local background process or remote server)

With `sports-schedule-mcp` running via `npm run start:http`:

```json
{
  "mcpServers": {
    "sports-schedule-mcp": {
      "type": "http",
      "url": "http://127.0.0.1:3000/mcp"
    }
  }
}
```

### OpenAI / ChatGPT & Remote MCP Clients (`Streamable HTTP`)

For remote MCP clients connecting over HTTPS (for example, behind a TLS reverse proxy or tunnel pointing to `sports-schedule-mcp --transport http`):

```text
https://your-domain.example/mcp
```

- **Transport**: Streamable HTTP (`POST` JSON-RPC to `/mcp`, stateless mode, MCP `2026-07-28` with `2025-*` fallback, CORS headers enabled).
- **Authentication (optional)**: If `SPORTS_MCP_AUTH_TOKEN`, `--auth-token`, or `http.authToken` is configured, include `Authorization: Bearer <token>` on requests to `/mcp`.
- **Health check**: `GET https://your-domain.example/health` (always public, even when Bearer auth is enabled on `/mcp`).
- **Safety hints**: All tools advertise `readOnlyHint: true`, signaling to clients that no writes or side effects occur.

### Generic MCP Agents (Hermes, Instinct, Dots, etc.)

Example `stdio` configuration (e.g., `~/.hermes/config.yaml` or equivalent agent YAML config):

```yaml
mcp_servers:
  sports-schedule-mcp:
    command: node
    args:
      - /path/to/sports-schedule-mcp/dist/index.js
    env:
      SPORTS_MCP_TIMEZONE: Europe/Madrid
      # FOOTBALL_DATA_API_KEY: "" # Optional BYOK
```

Or connecting via remote `Streamable HTTP`:

```yaml
mcp_servers:
  sports-schedule-mcp:
    url: http://127.0.0.1:3000/mcp
```

---

## Configuration Reference

Configuration precedence follows: **CLI flags > environment variables > JSON config file (`SPORTS_MCP_CONFIG`) > defaults**.

### Environment Variables (`.env.example`)

| Variable | Default | Description |
| :--- | :--- | :--- |
| `SPORTS_MCP_TRANSPORT` | `stdio` | Transport mode: `stdio` (local agents) or `http` (Streamable HTTP remote server). |
| `SPORTS_MCP_HOST` | `127.0.0.1` | Bind host in HTTP mode. |
| `SPORTS_MCP_PORT` | `3000` | Bind port in HTTP mode (`1`–`65535`). |
| `SPORTS_MCP_HTTP_PATH` | `/mcp` | MCP endpoint path in HTTP mode (must start with `/`). |
| `SPORTS_MCP_AUTH_TOKEN` | *(empty)* | Optional Bearer token protecting the HTTP MCP endpoint (`GET /health` remains public). |
| `SPORTS_MCP_TIMEZONE` | `Europe/Madrid` | Default IANA timezone for human-readable kickoff formatting. |
| `SPORTS_MCP_CACHE_TTL_SCHEDULES` | `900` | Cache TTL in seconds for schedules/events (minimum `10`). |
| `SPORTS_MCP_CACHE_TTL_METADATA` | `21600` | Cache TTL in seconds for competitions and team metadata (minimum `60`). |
| `SPORTS_MCP_PROVIDERS` | `football-data,thesportsdb` | Comma-separated provider priority order. |
| `FOOTBALL_DATA_API_KEY` | *(empty)* | Optional Football-Data.org API key (**BYOK**). Never commit real keys to public repositories. |
| `THESPORTSDB_API_KEY` | `123` | Optional TheSportsDB API key (defaults to public test key `"123"`). |
| `SPORTS_MCP_CONFIG` | *(empty)* | Optional path to a JSON configuration file overriding defaults. |

### CLI Flags (`src/index.ts`)

| Flag | Description |
| :--- | :--- |
| `--transport <stdio\|http>` | Transport mode (default: `stdio`). |
| `--host <host>` | HTTP bind host (default: `127.0.0.1`). |
| `--port <port>` | HTTP bind port (default: `3000`, integer `1`–`65535`). |
| `--path <path>` | HTTP MCP endpoint path (default: `/mcp`). |
| `--auth-token <token>` | Optional Bearer token required on the HTTP MCP endpoint (`GET /health` stays public). |
| `--config <file>` | Path to JSON configuration file. |
| `--timezone <tz>` | Default IANA timezone (default: `Europe/Madrid`). |
| `-h`, `--help` | Show CLI help message and exit. |

### JSON Configuration Schema (`SPORTS_MCP_CONFIG` / `--config`)

Validated at startup via `AppConfigSchema` in `src/config.ts`:

```json
{
  "transport": "http",
  "defaultTimezone": "Europe/Madrid",
  "http": {
    "host": "127.0.0.1",
    "port": 3000,
    "path": "/mcp",
    "authToken": "optional-bearer-token"
  },
  "cache": {
    "scheduleTtlSeconds": 900,
    "metadataTtlSeconds": 21600,
    "maxEntries": 1000
  },
  "providers": {
    "priority": ["football-data", "thesportsdb"],
    "footballData": {
      "baseUrl": "https://api.football-data.org/v4"
    },
    "theSportsDb": {
      "apiKey": "123",
      "baseUrl": "https://www.thesportsdb.com/api/v1/json"
    }
  }
}
```

> **Security tip:** Pass `FOOTBALL_DATA_API_KEY`, `SPORTS_MCP_AUTH_TOKEN`, and any other private credentials through environment variables (or CLI flags) rather than storing them inside tracked JSON files.

---

## MCP Tools Reference

All 6 tools expose official MCP safety annotations for read-only external queries:

- `readOnlyHint: true`
- `destructiveHint: false`
- `idempotentHint: true`
- `openWorldHint: true`

| Tool | Description | Parameters | Annotations |
| :--- | :--- | :--- | :--- |
| `list_competitions` | List available sports competitions and leagues from configured providers. | `sport` (`"football" \| "basketball" \| "f1" \| "baseball" \| "rugby"`, optional, default `"football"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `search_teams` | Search teams by name to resolve namespaced `team_id` values for schedule queries. | `query` (`string`, required, min 2 characters); `sport` (optional, default `"football"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_team_schedule` | Get upcoming or recent matches for a team, explicitly distinguishing `[CONFIRMED]` from `[PROVISIONAL]` kickoff times. | `team_id` (`string`, optional, e.g. `"football-data:86"` or `"thesportsdb:133738"`); `team_name` (`string`, optional — either `team_id` or `team_name` is required); `sport` (optional, default `"football"`); `from_date` (`YYYY-MM-DD`, optional); `to_date` (`YYYY-MM-DD`, optional); `confirmed_only` (`boolean`, optional, default `false`); `limit` (`1`–`50`, optional, default `15`); `timezone` (IANA, optional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_competition_schedule` | Get fixtures for a competition or league, highlighting `[CONFIRMED]` vs. `[PROVISIONAL]` kickoff times. | `competition_id` (`string`, required, e.g. `"football-data:PD"` or `"thesportsdb:4335"`); `sport` (optional, default `"football"`); `round` (`string`, optional, e.g. `"31"`); `from_date` (`YYYY-MM-DD`, optional); `to_date` (`YYYY-MM-DD`, optional); `confirmed_only` (`boolean`, optional, default `false`); `limit` (`1`–`100`, optional, default `20`); `timezone` (IANA, optional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_event_details` | Get detailed kickoff confirmation status, local/UTC time, venue, score, and broadcasts for a specific event. | `event_id` (`string`, required, e.g. `"football-data:497410"` or `"thesportsdb:2051234"`); `timezone` (IANA, optional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_competition_standings` | Get league or competition standings table(s) including points, goal difference, and recent form. | `competition_id` (`string`, required, e.g. `"football-data:PD"` or `"thesportsdb:4335"`); `sport` (optional, default `"football"`); `season` (`string`, optional, e.g. `"2025"` or `"2025-2026"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |

### Match Lifecycle Milestones, Period Scores & Lineups

Event responses (`get_team_schedule`, `get_competition_schedule`, and `get_event_details`) include rich match-state metadata when supplied by the upstream provider:

- **Match lifecycle milestones (`matchPhase`)**: Tracks key match states — `pre_match`, `first_half`, `halftime`, `second_half`, `extra_time`, `penalties`, and `finished` (as well as `in_play`, `postponed`, `cancelled`, and `unknown` when finer phase data is unavailable) — without requiring minute-by-minute live event streams.
- **Period scores (`score`)**: Reports regulation and tie-break breakdowns alongside the headline score when available:
  - `HT` (`score.halfTime`)
  - `FT` (`score.fullTime`)
  - `ET` (`score.extraTime`)
  - `PEN` (`score.penalties`)
- **Optional lineups (`lineups`)**: When returned by the upstream source, events expose `lineups.confirmed` along with `home` and `away` `TeamLineup` objects (`formation`, `coach`, `starters`, `substitutes`). Official lineups depend entirely on the configured data provider and subscription tier — they are **not** included in Football-Data.org's free tier.

---

## Adding New Sports or Providers

Data sources are decoupled from the MCP server via the `SportsProviderAdapter` interface in `src/types.ts`:

```ts
export interface SportsProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly attribution: string;
  readonly supportedSports: readonly Sport[];

  isConfigured(): boolean;
  listCompetitions(sport?: Sport): Promise<ProviderResult<Competition[]>>;
  searchTeams(query: string, sport?: Sport): Promise<ProviderResult<Team[]>>;
  getTeamSchedule(teamId: string, options?: ...): Promise<ProviderResult<SportEvent[]>>;
  getCompetitionSchedule(competitionId: string, options?: ...): Promise<ProviderResult<SportEvent[]>>;
  getEventDetails(eventId: string): Promise<ProviderResult<SportEvent | null>>;
  getCompetitionStandings?(competitionId: string, options?: ...): Promise<ProviderResult<CompetitionStandings | null>>;
}
```

Recommended steps:

1. **Extend supported sports**: Add new sport keys to `SUPPORTED_SPORTS` in `src/types.ts` (beyond `football`, `basketball`, `f1`, `baseball`, `rugby`) and map their competitions in the relevant adapter(s).
2. **Add a provider adapter**:
   - Create `src/providers/<provider>.ts` implementing `SportsProviderAdapter` with namespaced IDs (`"<provider-id>:<raw-id>"`).
   - Map upstream kickoff statuses explicitly to `ScheduleStatus` (`confirmed`, `provisional`, `postponed`, `cancelled`, `finished`, `live`, `tbd`) and populate `scheduleStatusReason`.
   - Register the adapter in `createProviders()` in `src/providers/index.ts`, and expose any new settings in `src/config.ts` and `.env.example`.

---

## Data Attribution & Legal Notes

- **TheSportsDB**: Data from this adapter is sourced from the [TheSportsDB](https://www.thesportsdb.com) API (`"Sports data provided by TheSportsDB (https://www.thesportsdb.com)"`), with attribution included in every MCP response. The public test key `"123"` is intended for testing and development; consult TheSportsDB's terms and tiers for production or commercial usage.
- **Football-Data.org (BYOK Policy)**: `sports-schedule-mcp` does not bundle or distribute [Football-Data.org](https://www.football-data.org) API keys. Users and operators must supply their own key via `FOOTBALL_DATA_API_KEY` (**Bring Your Own Key**) and comply with Football-Data.org's rate limits and terms of service (`"Football data provided by the Football-Data.org API (https://www.football-data.org)"`).
- **No scraping**: This server never performs web scraping or circumvents access controls; it exclusively consumes documented JSON APIs.
- **No copyrighted logos or media assets**: Responses contain structured text metadata only (team names, dates, kickoff times, venues, scores, and broadcast names). No club crests, league badges, or copyrighted images are downloaded, cached, or redistributed.

## License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 sports-schedule-mcp contributors.
