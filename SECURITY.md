# Security Policy

## Scope

`sports-schedule-mcp` is a **read-only** Model Context Protocol (MCP) server designed to query sports schedules from public APIs or official data providers using user-supplied credentials (BYOK).

## Deployment Best Practices

- **Never commit private API keys** (such as `FOOTBALL_DATA_API_KEY` or paid `TheSportsDB` keys) to public repositories, pull requests, or log excerpts.
- When running the server in remote HTTP mode (`--transport http`), bind to `127.0.0.1` behind a reverse proxy (Caddy, Nginx, Cloudflare, etc.) with TLS and appropriate rate limiting if exposed to the internet.

- The server only writes to disk if `SPORTS_MCP_HISTORY_FILE` is set. That file lists the fixtures you query, including those from private ICS feeds, so keep it out of shared folders and repositories.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, credential leakage in logs or tool outputs, HTTP server DoS vectors, or insufficient input validation):

1. **Do not** open a public GitHub issue with exploitable details.
2. Use the **Security → Advisories → Report a vulnerability** tab in this repository on GitHub to submit a private report.
3. Include minimal reproduction steps and the affected version.
