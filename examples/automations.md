# Weekly fixture check

For a weekend summary use `get_sports_briefing` with `{"team_names":["Real Betis","Real Madrid"],"period":"weekend","timezone":"Europe/Madrid","duration_minutes":120}`. Saturday and Sunday refer to the current or upcoming weekend. Overlaps estimate viewing time for confirmed or live events in the returned list. The report lists up to 20 overlap descriptions.

Use `{"competition_ids":["PD"],"period":"custom","from_date":"2026-12-01","to_date":"2026-12-07"}` to include league results. Use `openfootball:PD` to request that source directly.

## Formula 1

Call `get_motorsport_weekend` with `{"date":"2026-03-10","timezone":"Europe/Madrid"}` for the first race on or after that date (merges Jolpica-F1 and OpenF1 session calendars). Check provider warnings and cancellations before setting reminders. The tool can return partial results when one calendar is unavailable.

## Team reminders

> Every Friday, show Real Betis fixtures for the next seven days in Madrid time.

Run the MCP server via `npx -y sports-schedule-mcp` (or invoke CLI commands directly with `npx -y sports-schedule-mcp call ...`). Use the client's scheduler. Call `search_teams` with `{"query":"Real Betis","sport":"football"}`. Verify the team and pass its `team_id` to `get_team_schedule` with current `from_date`, `to_date` and `timezone` set to `Europe/Madrid`. Show provisional fixtures separately.

## Calendar export

Use `list_competitions` to resolve a league (or run `echo '{"sport":"football"}' | npx -y sports-schedule-mcp call list_competitions -`). Pass the returned `competition_id`, requested date range and `confirmed_only: true` to `export_schedule_ics`. Offer the result for import. Creating reminders requires a separate calendar integration and the user's request.
