# Weekly fixture check

> Every Friday, show Real Betis fixtures for the next seven days in Madrid time.

Run the MCP server via `npx -y sports-schedule-mcp` (or invoke CLI commands directly with `npx -y sports-schedule-mcp call ...`). Use the client's scheduler. Call `search_teams` with `{"query":"Real Betis","sport":"football"}`. Verify the team and pass its `team_id` to `get_team_schedule` with current `from_date`, `to_date` and `timezone` set to `Europe/Madrid`. Show provisional fixtures separately.

## Calendar export

Use `list_competitions` to resolve a league (or run `echo '{"sport":"football"}' | npx -y sports-schedule-mcp call list_competitions -`). Pass the returned `competition_id`, requested date range and `confirmed_only: true` to `export_schedule_ics`. Offer the result for import. Creating reminders requires a separate calendar integration and the user's request.
