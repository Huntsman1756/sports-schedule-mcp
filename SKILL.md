---
name: sports-schedule-mcp
description: Find fixtures, standings and results across 14 sports. Check whether kickoff times are confirmed before exporting events to a calendar.
---

# Sports Schedule MCP

## Setup

From the repository root with Node.js 20 or later, run `npm ci` and `npm run build`. Register `node` with the absolute path to `dist/index.js` as its argument over stdio. Preserve existing client settings. Check that `tools/list` includes `list_competitions`.

With terminal access only, run `node dist/index.js tools` to inspect input schemas. Run `node dist/index.js call list_competitions -` with `{"sport":"basketball"}` on stdin. Check `isError` before using `structuredContent`.

## Answering questions

- Use `search_teams` with `query` and `sport`. Resolve ambiguous matches before using the returned `team_id` in `get_team_schedule`.
- Find competition IDs with `list_competitions`. Use `get_competition_schedule` for fixtures and `get_competition_standings` for rankings.
- Show the requested time zone and distinguish confirmed and provisional kickoffs. Use `confirmed_only` for definite times and `export_schedule_ics` for calendar files.
- Keep feed URLs and API keys out of prompts and logs. Only connect sports calendars intended for this agent.

Reply in the user's language. Schedule recurring checks only when requested and supported by the client. The server is read-only.
