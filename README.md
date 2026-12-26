# sports-schedule-mcp

[![npm](https://img.shields.io/npm/v/sports-schedule-mcp.svg)](https://www.npmjs.com/package/sports-schedule-mcp)
[![CI](https://github.com/Huntsman1756/sports-schedule-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/Huntsman1756/sports-schedule-mcp/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Node.js >= 20](https://img.shields.io/badge/node-%3E%3D20-brightgreen.svg)](package.json)
[![MCP 2026-07-28](https://img.shields.io/badge/MCP-2026--07--28-purple.svg)](https://modelcontextprotocol.io/docs/2026-07-28/getting-started/intro)

Find fixtures, standings and results across 14 sports. Check whether kickoff times are confirmed before exporting events to a calendar.

[Quick start](#quick-start) · [Agent instructions](SKILL.md) · [Automation examples](examples/automations.md) · [MCP catalog](https://huntsman1756.github.io/spain-daily-mcp/)

## Try it before installing

The [Glama listing](https://glama.ai/mcp/servers/Huntsman1756/sports-schedule-mcp) lets you browse the tools, check the quality score and test the server online with MCP Inspector.

[![sports-schedule-mcp MCP server](https://glama.ai/mcp/servers/Huntsman1756/sports-schedule-mcp/badges/score.svg)](https://glama.ai/mcp/servers/Huntsman1756/sports-schedule-mcp)

## Connect your agent

Only connect calendars intended for your agent. Events can include identifying details. Store private feed URLs and API keys outside version control.

Give an agent with terminal access and permission to configure your MCP client this prompt.

> Install `sports-schedule-mcp` using `npx -y sports-schedule-mcp` and follow its `SKILL.md` instructions. Keep existing servers, verify the tool list, and answer this question: When does Real Betis play next? Show which kickoffs are confirmed.

Built on `@modelcontextprotocol/server` v2, `sports-schedule-mcp` implements **MCP 2026-07-28** compliance with automatic backward compatibility for **`2025-*`** clients over both `stdio` (via `serveStdio`) and stateless `Streamable HTTP` (via `createMcpHandler`).

In competitions like LaLiga, full matchdays are published months in advance, while exact kickoff dates and times are often confirmed only 2–3 weeks before matchday. `sports-schedule-mcp` surfaces that status explicitly (`confirmed`, `provisional`, `postponed`, `cancelled`, `finished`, `live`, `tbd`) alongside localized kickoff times, match lifecycle milestones, period scores, venue information, and available broadcasts so AI agents never present a provisional fixture date as a confirmed kickoff time.

Starting with **Football** (LaLiga, Spanish Liga F, UEFA Champions League, UEFA Europa League, UEFA Conference League, Premier League, Copa del Rey, Serie A, Bundesliga), the architecture spans 14 sports including **Basketball**, **Formula 1**, **MotoGP**, **Tennis**, **Cycling**, **Handball**, **American Football**, **Ice Hockey**, **Fighting**, **Golf**, **Cricket**, **Baseball**, and **Rugby**.

---

> **Independence & Project Notice**
>
> `sports-schedule-mcp` is an independent, **read-only** open-source community project (MIT License). It is **not affiliated with, sponsored by, or endorsed by** LaLiga, Liga F, UEFA, FIFA, RFEF, Premier League, EuroLeague, NBA, ACB, Formula 1, MotoGP, ATP, WTA, UCI, ASOBAL, EHF, NFL, NHL, UFC, PGA Tour, IPL, MLB, clubs, or television broadcasters.
> All data is retrieved from public APIs or official endpoints using user-supplied credentials (**BYOK — Bring Your Own Key**) or open-access APIs, without web scraping or redistribution of copyrighted media assets.

---

## Supported Providers & Sports

The server ships ready to run out of the box and supports multi-sport queries across all 14 sports (`football`, `basketball`, `f1`, `motogp`, `tennis`, `cycling`, `handball`, `american_football`, `ice_hockey`, `fighting`, `golf`, `cricket`, `baseball`, `rugby`).

| Provider | ID | Configuration | Supported Sports | Coverage & Highlights |
| :--- | :--- | :--- | :--- | :--- |
| **Football-Data.org** | `football-data` | Optional — **BYOK** (`FOOTBALL_DATA_API_KEY`) | `football` | Free-tier team search covers 10 competitions (`PD`, `CL`, `PL`, `SA`, `BL1`, `FL1`, `DED`, `PPL`, `ELC`, `BSA`) with in-memory caching and smart nickname/alias matching (`Barça`, `Atleti`, `Inter`, `PSG`, `Man Utd`, etc.). Accurately distinguishes `TIMED` (confirmed kickoff) from `SCHEDULED` (provisional date). EL/ECL require a paid tier. |
| **OpenFootball** | `openfootball` | Works out of the box (**no API key required**) | `football` | Keyless CC0 season calendars and match results for 5 leagues (`PL` Premier League, `PD` Primera División, `BL1` Bundesliga, `SA` Serie A, `FL1` Ligue 1) via `openfootball/football.json`. Marks unplayed dates as `provisional` because kickoff times are not established by OpenFootball. |
| **Jolpica-F1** (+ **OpenF1** in `get_motorsport_weekend`) | `jolpica-f1` | Works out of the box (**no API key required**; configurable via `JOLPICA_F1_BASE_URL`) | `f1` | Open-source Ergast successor covering the full-season Formula 1 race schedule (confirmed UTC race times) plus Drivers & Constructors Championship standings. In `get_motorsport_weekend`, merges with **OpenF1** (`api.openf1.org`) for practice, qualifying, sprint, and race session calendars with cancellation flags. |
| **Custom ICS Feeds** | `ics` | Optional — `SPORTS_MCP_ICS_FEEDS` or `providers.ics.feeds` | Any of the 14 supported sports (configured per feed) | Plug in any public club or league `.ics` URL for unsupported or local competitions (e.g., futsal, padel, lower divisions) with zero scraping. |
| **TheSportsDB** | `thesportsdb` | Works out of the box (defaults to public test key `"123"`; configurable via `THESPORTSDB_API_KEY`) | `football`, `basketball`, `f1`, `motogp`, `tennis`, `cycling`, `handball`, `american_football`, `ice_hockey`, `fighting`, `golf`, `cricket`, `baseball`, `rugby` | Curated coverage across Football, Basketball, Motorsport (F1 & MotoGP), Tennis, Cycling, Handball, American Football, Ice Hockey, Fighting, Golf, Cricket, Baseball, and Rugby (see table below). |

### Curated Competitions (`TheSportsDB`)

| Sport | Competitions (`Code` / `TheSportsDB ID`) |
| :--- | :--- |
| **Football** (`football`) | LaLiga (`PD`/`4335`), Spanish Liga F (`LIGAF`/`5106`), UEFA Champions League (`CL`/`4480`), UEFA Europa League (`EL`/`4481`), UEFA Conference League (`ECL`/`5071`), Copa del Rey (`CDR`/`4483`), Premier League (`PL`/`4328`), Serie A (`SA`/`4332`), Bundesliga (`BL1`/`4331`) |
| **Basketball** (`basketball`) | EuroLeague (`EUROLEAGUE`/`4546`), NBA (`NBA`/`4387`), Liga ACB (`ACB`/`4408`) |
| **Motorsport** (`f1`, `motogp`) | Formula 1 (`F1`/`4370`), MotoGP (`MOTOGP`/`4407`) |
| **Tennis** (`tennis`) | ATP World Tour (`ATP`/`4464`), WTA Tour (`WTA`/`4517`) |
| **Cycling** (`cycling`) | UCI World Tour (`UCI`/`4465`) |
| **Handball** (`handball`) | Spanish Liga ASOBAL (`ASOBAL`/`4534`), EHF Champions League (`EHFCL`/`4980`) |
| **American Football** (`american_football`) | NFL (`NFL`/`4391`) |
| **Ice Hockey** (`ice_hockey`) | NHL (`NHL`/`4380`) |
| **Fighting** (`fighting`) | UFC (`UFC`/`4443`), Boxing (`BOXING`/`4445`) |
| **Golf** (`golf`) | PGA Tour (`PGA`/`4425`) |
| **Cricket** (`cricket`) | Indian Premier League (`IPL`/`4460`) |
| **Baseball** (`baseball`) | MLB (`MLB`/`4424`) |
| **Rugby** (`rugby`) | Six Nations (`6N`/`4714`) |

Default provider priority: `football-data,openfootball,jolpica-f1,ics,thesportsdb`. When `FOOTBALL_DATA_API_KEY` is not set, `football-data` is gracefully skipped; when no custom `.ics` feeds are configured, `ics` is skipped; and queries automatically fall back to `openfootball` (for its 5 football leagues), `jolpica-f1` (for Formula 1), and `thesportsdb`.

> **Smart Team Search & Caching:** Team queries normalize accents and resolve common nicknames/aliases (`Barça`, `Atleti`, `Inter`, `PSG`, `Man Utd`, `Juve`, `Bayern`, `BVB`, `Spurs`, etc.). With `football-data`, `search_teams` searches across 10 free-tier leagues (`PD`, `CL`, `PL`, `SA`, `BL1` primary; `FL1`, `DED`, `PPL`, `ELC`, `BSA` secondary) using an in-memory competition-teams cache (6-hour TTL) to minimize upstream API requests.

> **Custom ICS Feeds (`ics`):** Add any public `http://` or `https://` iCalendar (`.ics`) feed via `SPORTS_MCP_ICS_FEEDS` or `providers.ics.feeds` to query unsupported or local competitions — such as futsal, padel, youth leagues, or lower divisions — with zero scraping.

> **Provider Coverage Note:** `OpenFootball` provides keyless full-season football fixtures and results for `PL`, `PD`, `BL1`, `SA`, and `FL1` (marking unplayed dates as `provisional`). `Jolpica-F1` provides full-season Formula 1 race schedules and Drivers & Constructors Championship standings without an API key, and `get_motorsport_weekend` complements it with **OpenF1** session calendars. TheSportsDB's free public test key (`"123"`) only returns limited upcoming events per team or league; adding a free `FOOTBALL_DATA_API_KEY` (**BYOK**) unlocks full-season fixtures, league standings tables, and exact `TIMED` vs. `SCHEDULED` kickoff confirmation tracking for supported football competitions.

---

## Quick Start

Requires Node.js 20 or later. Run directly from npm with zero cloning or manual build:

```bash
npx -y sports-schedule-mcp
```

### Terminal access without an MCP client

```bash
npx -y sports-schedule-mcp tools
echo '{"sport":"basketball"}' | npx -y sports-schedule-mcp call list_competitions -
```

The CLI prints JSON. Pass an object as the last argument or use `-` to read UTF-8 JSON from stdin. Errors return a nonzero exit code.

For browser clients, set `SPORTS_MCP_ALLOWED_ORIGIN` to the exact origin, such as `https://agent.example`, without a trailing slash. Clients without an Origin header need no origin setting.

### Local Mode (`stdio`)

Default transport for local MCP clients (Claude Desktop, Cursor, VS Code, Hermes, Instinct, Dots, etc.), powered by `serveStdio` from `@modelcontextprotocol/server/stdio` (MCP `2026-07-28` with automatic `2025-*` client fallback):

```bash
npx -y sports-schedule-mcp
```

### Remote Mode (`Streamable HTTP`)

Starts a **stateless** MCP Streamable HTTP server via `createMcpHandler` (default MCP endpoint at `/mcp`, supporting MCP `2026-07-28` with automatic `2025-*` client fallback) together with a public `/health` readiness endpoint:

```bash
npx -y sports-schedule-mcp --transport http --host 127.0.0.1 --port 3000 --path /mcp
```

For private remote deployments, protect `/mcp` with optional HTTP Bearer authentication via `SPORTS_MCP_AUTH_TOKEN`, `--auth-token <token>`, or `http.authToken` in JSON config:

```bash
npx -y sports-schedule-mcp --transport http --host 0.0.0.0 --port 3000 --auth-token "your-secret-token"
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
  "version": "0.8.1",
  "protocol": "2026-07-28 (with 2025-* fallback)",
  "authEnabled": false,
  "providers": [...]
}
```

> **Note:** In stateless Streamable HTTP mode, MCP requests are sent via `POST` to the configured MCP path (`/mcp`). `GET` and `DELETE` requests on `/mcp` return `405 Method Not Allowed`.

### For Developers (From Source)

To contribute, run the test suite, or build from a local checkout (requires Node.js 20 or later and Git):

```bash
git clone https://github.com/Huntsman1756/sports-schedule-mcp.git
cd sports-schedule-mcp
npm install
npm run build
```

Then run locally with `npm start` (`node dist/index.js`), `npm run start:http`, or pack and test a tarball with `npm pack` and `npx --yes --package="./sports-schedule-mcp-0.8.1.tgz" sports-schedule-mcp tools`.

---

## Client Configuration Snippets

All standard MCP clients can run `sports-schedule-mcp` directly via `npx` with no manual installation or build step. To enable Football-Data.org (optional BYOK), add `"FOOTBALL_DATA_API_KEY": "your_api_key"` inside the `env` object.

### Claude Desktop (`stdio`)

In `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "sports-schedule-mcp": {
      "command": "npx",
      "args": ["-y", "sports-schedule-mcp"],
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
      "command": "npx",
      "args": ["-y", "sports-schedule-mcp"],
      "env": {
        "SPORTS_MCP_TIMEZONE": "Europe/Madrid"
      }
    }
  }
}
```

> For VS Code `.vscode/mcp.json` (under `"servers"`), add `"type": "stdio"` if required by your version.

#### Option B: `Streamable HTTP` (local background process or remote server)

With `sports-schedule-mcp` running via `npx -y sports-schedule-mcp --transport http`:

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
    command: npx
    args:
      - -y
      - sports-schedule-mcp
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
| `SPORTS_MCP_ALLOWED_ORIGIN` | *(empty)* | Optional exact HTTP(S) browser origin allowed for HTTP requests carrying an `Origin` header (no path or trailing slash). |
| `SPORTS_MCP_TIMEZONE` | `Europe/Madrid` | Default IANA timezone for human-readable kickoff formatting. |
| `SPORTS_MCP_CACHE_TTL_SCHEDULES` | `900` | Cache TTL in seconds for schedules/events (minimum `10`). |
| `SPORTS_MCP_CACHE_TTL_METADATA` | `21600` | Cache TTL in seconds for competitions and team metadata (minimum `60`). |
| `SPORTS_MCP_PROVIDERS` | `football-data,openfootball,jolpica-f1,ics,thesportsdb` | Comma-separated provider priority order. |
| `FOOTBALL_DATA_API_KEY` | *(empty)* | Optional Football-Data.org API key (**BYOK**). Never commit real keys to public repositories. |
| `THESPORTSDB_API_KEY` | `123` | Optional TheSportsDB API key (defaults to public test key `"123"`). |
| `JOLPICA_F1_BASE_URL` | `https://api.jolpi.ca/ergast/f1` | Optional Jolpica-F1 API base URL (open-source Ergast successor; no API key required). |
| `SPORTS_MCP_ICS_FEEDS` | *(empty)* | Optional JSON array of custom public `.ics` feed objects (`id`, `name`, `sport`, `url`, optional `teamName`). |
| `SPORTS_MCP_HISTORY_FILE` | *(empty)* | Optional file for detected kickoff changes (see [Kickoff change history](#kickoff-change-history)). Nothing is stored when empty. |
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
  "history": {
    "file": "/path/to/sports-history.jsonl"
  },
  "providers": {
    "priority": ["football-data", "openfootball", "jolpica-f1", "ics", "thesportsdb"],
    "footballData": {
      "baseUrl": "https://api.football-data.org/v4"
    },
    "jolpicaF1": {
      "baseUrl": "https://api.jolpi.ca/ergast/f1"
    },
    "ics": {
      "feeds": [
        {
          "id": "local-futsal",
          "name": "Local Futsal League",
          "sport": "football",
          "url": "https://example.com/futsal-schedule.ics",
          "teamName": "Club Futsal"
        }
      ]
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

All 9 tools expose official MCP safety annotations for read-only external queries:

- `readOnlyHint: true`
- `destructiveHint: false`
- `idempotentHint: true`
- `openWorldHint: true`

| Tool | Description | Parameters | Annotations |
| :--- | :--- | :--- | :--- |
| `list_competitions` | List available sports competitions and leagues from configured providers. | `sport` (`"football" \| "basketball" \| "f1" \| "motogp" \| "tennis" \| "cycling" \| "handball" \| "american_football" \| "ice_hockey" \| "fighting" \| "golf" \| "cricket" \| "baseball" \| "rugby"`, optional, default `"football"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `search_teams` | Search teams by name to resolve namespaced `team_id` values for schedule queries. | `query` (`string`, required, min 2 characters); `sport` (optional, default `"football"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_team_schedule` | Get matches for a team, from today onwards unless dates are given, explicitly distinguishing `[CONFIRMED]` from `[PROVISIONAL]` kickoff times. | `team_id` (`string`, optional, e.g. `"football-data:86"` or `"thesportsdb:133738"`); `team_name` (`string`, optional — either `team_id` or `team_name` is required); `sport` (optional, default `"football"`); `from_date` (`YYYY-MM-DD`, optional); `to_date` (`YYYY-MM-DD`, optional); `confirmed_only` (`boolean`, optional, default `false`); `limit` (`1`–`50`, optional, default `15`); `timezone` (IANA, optional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_competition_schedule` | Get fixtures for a competition or league, from today onwards unless dates or a round are given, highlighting `[CONFIRMED]` vs. `[PROVISIONAL]` kickoff times. | `competition_id` (`string`, required, e.g. `"football-data:PD"`, `"openfootball:PD"`, or `"thesportsdb:4335"`); `sport` (optional, default `"football"`); `round` (`string`, optional, e.g. `"31"`); `from_date` (`YYYY-MM-DD`, optional); `to_date` (`YYYY-MM-DD`, optional); `confirmed_only` (`boolean`, optional, default `false`); `limit` (`1`–`100`, optional, default `20`); `timezone` (IANA, optional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_event_details` | Get detailed kickoff confirmation status, local/UTC time, venue, score, and broadcasts for a specific event. | `event_id` (`string`, required, e.g. `"football-data:497410"` or `"thesportsdb:2051234"`); `timezone` (IANA, optional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_competition_standings` | Get league or competition standings table(s) including points, goal difference, and recent form. | `competition_id` (`string`, required, e.g. `"football-data:PD"` or `"thesportsdb:4335"`); `sport` (optional, default `"football"`); `season` (`string`, optional, e.g. `"2025"` or `"2025-2026"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `export_schedule_ics` | Export a team or competition schedule as an RFC 5545 iCalendar (`.ics`) block and 1-click Google Calendar links, marking `[PROVISIONAL]` fixtures clearly. | `team_id` (`string`, optional); `team_name` (`string`, optional); `competition_id` (`string`, optional — at least one of `team_id`, `team_name`, or `competition_id` is required); `sport` (optional, default `"football"`); `round` (`string`, optional); `from_date` (`YYYY-MM-DD`, optional); `to_date` (`YYYY-MM-DD`, optional); `confirmed_only` (`boolean`, optional, default `false`); `limit` (`1`–`50`, optional, default `10`); `timezone` (IANA, optional); `calendar_name` (`string`, optional). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_sports_briefing` | Combine team and competition schedules for a day, weekend, or custom date range, and estimate viewing overlaps for confirmed and live events. | `team_names` (`string[]`, optional, max 10, default `[]`); `competition_ids` (`string[]`, optional, max 10, default `[]` — at least one team or competition is required); `sport` (optional, default `"football"`); `period` (`"day" \| "weekend" \| "custom"`, optional, default `"day"`); `date` (`YYYY-MM-DD`, optional anchor date for `day`/`weekend`); `from_date` (`YYYY-MM-DD`, optional, required for `custom`); `to_date` (`YYYY-MM-DD`, optional, required for `custom`); `timezone` (IANA, optional); `limit` (`1`–`100`, optional, default `50`); `duration_minutes` (`30`–`300`, optional, default `120`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |
| `get_motorsport_weekend` | Find the next Formula 1 race weekend or a specific round, merging Jolpica-F1 and OpenF1 session calendars (practice, qualifying, sprint, and race) when available. | `date` (`YYYY-MM-DD`, optional — first local race date to consider, defaults to today); `round` (`1`–`40`, optional — exact F1 round in the year of `date`, overriding the `date` filter); `timezone` (IANA, optional, default `"Europe/Madrid"`). | `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, `openWorldHint: true` |

### Kickoff Change History

Set `SPORTS_MCP_HISTORY_FILE` to a writable path to let agents answer "has this match moved?". Schedules and event details then include `scheduleChanges`:

```text
- Schedule change: 2027-01-03 [PROVISIONAL] → 2027-01-04 21:00 GMT+1 [CONFIRMED], detected 2026-12-26T11:00:00.000Z
```

- Changes are detected when a schedule is queried, so ask regularly. `detectedAt` is when this server saw the change, not when it was announced.
- Each fixture is only compared with earlier data from the same provider, so switching providers is not reported as a change.
- The file stays on your machine, only grows, and contains team names and event IDs from every queried source, including private ICS feeds. Delete it to start again.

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

1. **Extend supported sports**: Add new sport keys to `SUPPORTED_SPORTS` in `src/types.ts` (beyond `football`, `basketball`, `f1`, `motogp`, `tennis`, `cycling`, `handball`, `american_football`, `ice_hockey`, `fighting`, `golf`, `cricket`, `baseball`, `rugby`) and map their competitions in the relevant adapter(s).
2. **Add a provider adapter**:
   - Create `src/providers/<provider>.ts` implementing `SportsProviderAdapter` with namespaced IDs (`"<provider-id>:<raw-id>"`).
   - Map upstream kickoff statuses explicitly to `ScheduleStatus` (`confirmed`, `provisional`, `postponed`, `cancelled`, `finished`, `live`, `tbd`) and populate `scheduleStatusReason`.
   - Register the adapter in `createProviders()` in `src/providers/index.ts`, and expose any new settings in `src/config.ts` and `.env.example`.

---

## Data Attribution & Legal Notes

- **OpenFootball**: Season football schedules and match results from the CC0 public-domain [openfootball/football.json](https://github.com/openfootball/football.json) dataset (`"OpenFootball CC0 football data (https://github.com/openfootball/football.json)"`), requiring no API key. Unplayed dates without verified kickoffs are explicitly marked `provisional`.
- **Jolpica-F1**: Formula 1 race schedule and championship standings data from this adapter is sourced from the open-source [Jolpica-F1](https://api.jolpi.ca/ergast/f1) API (the community-maintained successor to the Ergast F1 API), requiring no API key and providing attribution in every MCP response.
- **OpenF1**: Open-access Formula 1 session calendar data from [OpenF1](https://openf1.org) (`https://api.openf1.org/v1/sessions`), used alongside Jolpica-F1 in `get_motorsport_weekend` with no API key required.
- **TheSportsDB**: Data from this adapter is sourced from the [TheSportsDB](https://www.thesportsdb.com) API (`"Sports data provided by TheSportsDB (https://www.thesportsdb.com)"`), with attribution included in every MCP response. The public test key `"123"` is intended for testing and development; consult TheSportsDB's terms and tiers for production or commercial usage.
- **Football-Data.org (BYOK Policy)**: `sports-schedule-mcp` does not bundle or distribute [Football-Data.org](https://www.football-data.org) API keys. Users and operators must supply their own key via `FOOTBALL_DATA_API_KEY` (**Bring Your Own Key**) and comply with Football-Data.org's rate limits and terms of service (`"Football data provided by the Football-Data.org API (https://www.football-data.org)"`).
- **Competition Tier Coverage**: On free setups without a paid Football-Data.org plan, UEFA Europa League (`EL`/`4481`) and UEFA Conference League (`ECL`/`5071`) are covered via TheSportsDB (whereas Football-Data.org's free tier covers competitions such as Serie A, LaLiga, UEFA Champions League, Premier League, and Bundesliga, with EL/ECL requiring a paid Football-Data.org tier).
- **Broadcast / TV Information**: Broadcast channel entries (`broadcasts`) are only returned when explicitly provided by upstream public APIs (such as `strTVStation` in TheSportsDB). `sports-schedule-mcp` never scrapes television listings, never embeds or links to unauthorized streams, and respects regional broadcast rights.
- **Custom ICS Feeds (`ics`)**: Only reads user-configured public iCalendar (`.ics`) URLs over HTTP/HTTPS (`SPORTS_MCP_ICS_FEEDS` / `providers.ics.feeds`), without scraping web pages or bypassing access controls.
- **No scraping**: This server never performs web scraping or circumvents access controls; it exclusively consumes documented JSON APIs and user-configured public `.ics` feeds.
- **No copyrighted logos or media assets**: Responses contain structured text metadata only (team names, dates, kickoff times, venues, scores, and broadcast names). No club crests, league badges, or copyrighted images are downloaded, cached, or redistributed.

## License

Licensed under the [MIT License](LICENSE). Copyright (c) 2026 sports-schedule-mcp contributors.
