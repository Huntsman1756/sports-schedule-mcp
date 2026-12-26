---
name: sports-schedule-mcp
description: Find fixtures, standings and results across 14 sports. Check whether kickoff times are confirmed before exporting events to a calendar.
---

# Sports Schedule MCP

## Setup

Requires Node.js 20 or later. Register `npx` with `["-y", "sports-schedule-mcp"]` as its arguments over `stdio` (no cloning or manual build required). Preserve existing client settings. Check that `tools/list` includes `list_competitions`.

With terminal access only, run `npx -y sports-schedule-mcp tools` to inspect input schemas. Run `npx -y sports-schedule-mcp call list_competitions -` with `{"sport":"basketball"}` on stdin. Check `isError` before using `structuredContent`.

*(Optional developer fallback: if running from a local source checkout, run `npm install && npm run build` and use `node dist/index.js` instead of `npx -y sports-schedule-mcp`.)*

## Answering questions

- Use `search_teams` with `query` and `sport`. Resolve ambiguous matches before using the returned `team_id` in `get_team_schedule`.
- Find competition IDs with `list_competitions`. Use `get_competition_schedule` for fixtures, `get_competition_standings` for rankings, and `get_event_details` for kickoff confirmation, venue, score, and broadcast details on a specific `event_id`.
- Schedules start today unless you pass dates or a round. Set `from_date` to include past results.
- Show the requested time zone and distinguish confirmed and provisional kickoffs. Use `confirmed_only` for definite times and `export_schedule_ics` for calendar files.
- When an event has `scheduleChanges`, tell the user what moved. `detectedAt` is when the server saw the change, not when it was announced. Without a configured `SPORTS_MCP_HISTORY_FILE`, do not claim that a match has not moved.
- Use `get_sports_briefing` to combine multiple teams or competitions into one day, weekend, or custom-range summary. Treat overlaps as estimates.
- Use `get_motorsport_weekend` for Formula 1 race weekends; it merges keyless Jolpica-F1 and OpenF1 session calendars (practice, qualifying, sprint, race).
- `openfootball` provides keyless season schedules and results for `PL`, `PD`, `BL1`, `SA`, and `FL1`; dates without verified kickoffs are always marked `provisional`.
- Keep feed URLs and API keys out of prompts and logs. Only connect sports calendars intended for this agent.

Reply in the user's language. Schedule recurring checks only when requested and supported by the client. The server is read-only.
