# Changelog

All notable changes to `sports-schedule-mcp` are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.8.1] - 2026-12-26

### Added
- Metadata for the official MCP Registry (`server.json`, `mcpName`), published automatically with each release.
- Link to the Glama listing in the README.

## [0.8.0] - 2026-12-26

### Added
- **Kickoff change history**: Set `SPORTS_MCP_HISTORY_FILE` (or `history.file`) to record detected schedule changes. Schedules and event details then include `scheduleChanges`. Nothing is stored by default.
- Fixtures confirmed through a second provider now say when OpenFootball still lists an outdated date.

### Fixed
- OpenFootball's `fetchedAt` is now the time of the download instead of the time of the query.

## [0.7.0] - 2026-12-26

### Changed
- **Schedules without dates**: `get_team_schedule`, `get_competition_schedule` and `export_schedule_ics` now start today instead of at the beginning of the season. Set `from_date` to include past events; competition queries with a `round` are unchanged.

### Fixed
- **ICS feeds**: `TZID` times are converted to UTC instead of being read as UTC. Times without a recognized time zone, and events marked `STATUS:TENTATIVE`, are now `provisional` instead of `confirmed`.
- **TheSportsDB**: Events whose time is still to be defined are `provisional`, and events flagged `strPostponed` are `postponed`, instead of `confirmed`.
- **Calendar export**: Postponed and TBD events are exported as all-day entries labelled `[POSTPONED]` or `[TBD]` instead of at their old time. Cancelled events are labelled `[CANCELLED]`.
- **Team schedules without an API key**: Upcoming OpenFootball fixtures are replaced by the same fixture from another provider when that provider knows its kickoff, including fixtures moved up to 3 days from their matchday date, so they are no longer always `provisional`.
- **Formula 1**: `get_team_schedule` no longer returns the F1 calendar for team IDs that are not F1 constructors.
- **Cache**: Team and competition lookups with provider warnings are retried after 60 seconds instead of being kept for the full metadata TTL.
- **`get_sports_briefing`**: A fixture listed by several sources appears once and no longer overlaps with itself.

## [0.6.0] - 2026-12-20

### Added
- **OpenFootball provider (`openfootball`)**: Added a keyless CC0 season calendar and results adapter covering five European football leagues (`PL`, `PD`, `BL1`, `SA`, `FL1`) via `openfootball/football.json`, marking unplayed fixtures without verified kickoffs as `provisional` and adding `openfootball` to the default provider priority (`football-data,openfootball,jolpica-f1,ics,thesportsdb`).
- **`get_sports_briefing` read-only tool**: Added an 8th read-only MCP tool combining team and competition schedules over a `day`, `weekend`, or `custom` date range in a requested timezone, with estimated viewing overlap checks for confirmed and live events.
- **`get_motorsport_weekend` read-only tool**: Added a 9th read-only MCP tool merging **Jolpica-F1** and **OpenF1** session calendars for Formula 1 race weekends (practice, qualifying, sprint, and race), including session cancellation flags and provider-discrepancy warnings.

### Changed
- Updated `README.md`, `SKILL.md`, `llms.txt`, `examples/automations.md`, and `.env.example` to document all 9 read-only tools, `openfootball`, and the `openf1` motorsport weekend complement.

## [0.5.1] - 2026-12-20

- Update `README.md`, `SKILL.md`, `llms.txt`, and `examples/automations.md` to make `npx -y sports-schedule-mcp` the primary installation and execution method, moving source-build instructions into a secondary developer section.
- Add the npm version badge to `README.md`.

## [0.5.0] - 2026-12-20

- Add JSON commands `tools` and `call`, agent instructions and automation examples.
- Validate browser origins. Set `SPORTS_MCP_ALLOWED_ORIGIN` to the exact client origin for HTTP requests carrying Origin.
- Test MCP 2026-07-28 discovery and verify the packaged CLI in CI.

## [0.4.0] - 2026-12-20

### Added
- **Smart team nickname/alias search & 10-league cached Football-Data lookup**: Added accent-insensitive team alias resolution (`Barça`, `Atleti`, `Inter`, `PSG`, `Man Utd`, etc.) in `src/aliases.ts` and expanded `football-data` free-tier team search across 10 competitions (`PD`, `CL`, `PL`, `SA`, `BL1`, `FL1`, `DED`, `PPL`, `ELC`, `BSA`) backed by an in-memory competition-teams cache (6-hour TTL).
- **Custom ICS Feeds provider (`ics`)**: Added generic public iCalendar (`.ics`) adapter (`SPORTS_MCP_ICS_FEEDS` / `providers.ics.feeds`) so users can plug in any public club or league `.ics` URL for unsupported or local competitions (e.g., futsal, padel, lower divisions) with zero scraping.
- **`export_schedule_ics` read-only MCP tool**: Added 7th read-only tool generating RFC 5545 `.ics` calendar blocks and 1-click Google Calendar links while clearly marking `[PROVISIONAL]` fixtures.
- **npm distribution & publish workflow**: Added `bin` entry for single-command `npx -y sports-schedule-mcp` usage and `.github/workflows/publish.yml` with npm provenance and `NPM_TOKEN` support.

## [0.3.0] - 2026-12-20

### Added
- **Jolpica-F1 adapter** (`jolpica-f1`): open-source, no-API-key Formula 1 provider covering full-season confirmed/provisional race schedules, constructor search, and Drivers & Constructors Championship standings.
- Expanded coverage to **14 sports** by adding `cycling`, `handball`, `american_football`, `ice_hockey`, `fighting`, `golf`, and `cricket`.
- Added 10 live-verified competitions in `TheSportsDB`: Spanish Liga F (`LIGAF`), Spanish Liga ASOBAL (`ASOBAL`), EHF Champions League (`EHFCL`), UCI World Tour (`UCI`), NFL (`NFL`), NHL (`NHL`), UFC (`UFC`), Boxing (`BOXING`), PGA Tour (`PGA`), and Indian Premier League (`IPL`).
- Added unit test suites for `JolpicaF1Adapter` and newly added sports (33 tests total).

## [0.2.1] - 2026-12-20

### Added
- Added `tennis` (ATP World Tour, WTA Tour) and `motogp` (MotoGP) sports.
- Added UEFA Europa League (`EL`), UEFA Conference League (`ECL`), and EuroLeague Basketball (`EUROLEAGUE`) curated competitions.
- Added explicit legal notes on broadcast/TV listings and provider tier coverage in `README.md`.

## [0.2.0] - 2026-12-20

### Added
- Migrated to official **MCP v2 SDK** (`@modelcontextprotocol/server@2.6.0` + `@modelcontextprotocol/node@2.1.3`) supporting **MCP `2026-07-28`** (`server/discover`, stateless core) with automatic backward compatibility for `2025-*` clients over `stdio` and `Streamable HTTP`.
- Added `get_competition_standings` read-only tool across `football-data` and `thesportsdb`.
- Added coarse match lifecycle phases (`matchPhase`), period scores (`HT`, `FT`, `ET`, `PEN`), and optional `lineups` support.
- Added optional HTTP Bearer authentication (`SPORTS_MCP_AUTH_TOKEN` / `--auth-token`) using timing-safe comparison.

## [0.1.0] - 2026-12-20

### Added
- Initial open-source release with 5 read-only MCP tools (`list_competitions`, `search_teams`, `get_team_schedule`, `get_competition_schedule`, `get_event_details`), confirmed vs. provisional kickoff status tracking, TTL caching, `TheSportsDB` and `Football-Data.org` (BYOK) adapters, `stdio` and stateless `Streamable HTTP` transports, and CI workflow.
