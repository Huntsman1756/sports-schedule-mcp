# Contributing to sports-schedule-mcp

Thank you for your interest in contributing to **sports-schedule-mcp**! This is an open-source, MIT-licensed community project built to give any MCP-compatible AI agent reliable, read-only access to multi-sport schedules.

## Core Project Rules

1. **Legal, public data sources only**: We do not accept adapters that rely on aggressive web scraping, bypass anti-bot controls, or violate upstream terms of service.
2. **No private keys in the repository**: Any provider requiring an API key must follow the **BYOK (Bring Your Own Key)** model via environment variables or a gitignored local config file.
3. **Mandatory source attribution**: Every provider adapter must populate `SourceAttribution` in accordance with its upstream provider's attribution requirements.
4. **Honest schedule status reporting**: Never turn a date without a confirmed kickoff time into a fabricated `00:00` timestamp marked as `confirmed`. Use `scheduleStatus: "provisional"` and `startTimeUtc: null` (or explain why in `scheduleStatusReason`).
5. **Strictly read-only**: All MCP tools exposed by this server must maintain `readOnlyHint: true`, `destructiveHint: false`, `idempotentHint: true`, and `openWorldHint: true`.

## Adding a New Sport or Provider

1. Implement the `SportsProviderAdapter` interface from `src/types.ts` in `src/providers/<your-provider>.ts`, using namespaced IDs (`"<provider-id>:<raw-id>"`).
2. Register the adapter in `createProviders()` inside `src/providers/index.ts`, respecting `config.providers.priority`.
3. If you are adding a brand-new sport, update `SUPPORTED_SPORTS` in `src/types.ts` and ensure schemas and adapters handle it consistently.
4. Add unit tests with a mocked `fetchFn` in `tests/` (CI tests must not depend on live external network calls).
5. Update `README.md`, `src/config.ts`, and `.env.example` if you introduce new environment variables or configuration options.

## Local Checks Before Opening a Pull Request

```bash
npm run check
npm run build
npm run test:build
npm test
```
