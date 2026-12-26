import { briefingInputs, sportsBriefing, formatSportsBriefing } from "../briefing.js";
import { McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { z } from "zod";
import { buildGoogleCalendarUrl, generateIcsCalendar } from "../calendar.js";
import { registerMotorsport } from "../motorsport.js";
import { formatLocalTime, SportsScheduleService } from "../service.js";
import {
  SUPPORTED_SPORTS,
  type Competition,
  type CompetitionStandings,
  type EventScore,
  type PeriodScore,
  type ScheduleState,
  type ScheduleStatus,
  type SourceAttribution,
  type SportEvent,
  type StandingTable,
  type Team,
  type TeamLineup,
} from "../types.js";

export const SERVER_INFO = {
  name: "sports-schedule-mcp",
  version: "0.8.0",
} as const;

export const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: true,
} as const;

const STATUS_LABELS: Record<ScheduleStatus, string> = {
  confirmed: "[CONFIRMED]",
  provisional: "[PROVISIONAL]",
  postponed: "[POSTPONED]",
  cancelled: "[CANCELLED]",
  finished: "[FINISHED]",
  live: "[LIVE]",
  tbd: "[TBD]",
};

function formatStatusLabel(status: ScheduleStatus): string {
  return STATUS_LABELS[status];
}

function formatPeriodScores(score: EventScore): string | null {
  const periods: Array<[string, PeriodScore | undefined]> = [
    ["HT", score.halfTime],
    ["FT", score.fullTime],
    ["ET", score.extraTime],
    ["PEN", score.penalties],
  ];

  const parts = periods
    .filter(
      (entry): entry is [string, { home: number; away: number }] =>
        entry[1] !== undefined &&
        entry[1].home !== null &&
        entry[1].away !== null,
    )
    .map(([label, period]) => `${label} ${period.home}-${period.away}`);

  return parts.length > 0 ? parts.join(" | ") : null;
}

function formatScore(event: SportEvent): string {
  if (!event.score) return "";
  const { home, away } = event.score;
  const periodText = formatPeriodScores(event.score);
  if (home === null || away === null) {
    return periodText ? ` (${periodText})` : "";
  }
  return periodText
    ? ` (${home} - ${away} | ${periodText})`
    : ` (${home} - ${away})`;
}

function formatTeamLineup(teamName: string, lineup: TeamLineup): string {
  const formation = lineup.formation ? ` (${lineup.formation})` : "";
  const starters =
    lineup.starters.length > 0 ? lineup.starters.join(", ") : "TBD";
  const coach = lineup.coach ? ` [Coach: ${lineup.coach}]` : "";
  return `    - ${teamName}${formation}: ${starters}${coach}`;
}

function formatEventTime(event: SportEvent): string {
  const parts: string[] = [];
  if (event.localTime) {
    parts.push(
      event.timezone
        ? `${event.localTime} (${event.timezone})`
        : event.localTime,
    );
  } else if (event.date) {
    parts.push(`${event.date} (time not yet confirmed)`);
  } else {
    parts.push("Date/time TBD");
  }

  if (event.startTimeUtc) {
    parts.push(`UTC: ${event.startTimeUtc}`);
  }

  return parts.join(" | ");
}

function formatBroadcasts(event: SportEvent): string | null {
  if (!event.broadcasts || event.broadcasts.length === 0) {
    return null;
  }
  return event.broadcasts
    .map((b) => {
      const country = b.country ? ` (${b.country})` : "";
      const notes = b.notes ? ` - ${b.notes}` : "";
      return `${b.channel}${country}${notes}`;
    })
    .join(", ");
}

function formatScheduleState(state: ScheduleState, timezone?: string): string {
  const when =
    (timezone ? formatLocalTime(state.startTimeUtc, timezone) : null) ??
    state.startTimeUtc ??
    state.date ??
    "no date";
  return `${when} ${formatStatusLabel(state.scheduleStatus)}`;
}

function formatEventMarkdown(event: SportEvent): string {
  const statusTag = formatStatusLabel(event.scheduleStatus);
  const score = formatScore(event);
  const compLabel = event.competition.code
    ? `${event.competition.name} (${event.competition.code})`
    : event.competition.name;
  const roundLabel = event.round ? ` - ${event.round}` : "";

  const lines: string[] = [
    `- ${statusTag} **${event.homeTeam.name} vs ${event.awayTeam.name}**${score}`,
    `  - Competition: ${compLabel}${roundLabel}`,
    `  - Kickoff: ${formatEventTime(event)}`,
  ];

  if (event.matchPhase) {
    lines.push(`  - Phase: ${event.matchPhase}`);
  }
  if (event.scheduleStatusReason) {
    lines.push(`  - Schedule note: ${event.scheduleStatusReason}`);
  }
  for (const change of event.scheduleChanges ?? []) {
    lines.push(
      `  - Schedule change: ${formatScheduleState(change.from, event.timezone)} → ${formatScheduleState(change.to, event.timezone)}, detected ${change.detectedAt}`,
    );
  }
  if (event.venue) {
    lines.push(`  - Venue: ${event.venue}`);
  }

  if (event.lineups) {
    const lineupStatus = event.lineups.confirmed ? "confirmed" : "unconfirmed";
    const hasTeams = Boolean(event.lineups.home || event.lineups.away);
    lines.push(`  - Lineups (${lineupStatus})${hasTeams ? ":" : ""}`);
    if (event.lineups.home) {
      lines.push(formatTeamLineup(event.homeTeam.name, event.lineups.home));
    }
    if (event.lineups.away) {
      lines.push(formatTeamLineup(event.awayTeam.name, event.lineups.away));
    }
  }

  const broadcasts = formatBroadcasts(event);
  if (broadcasts) {
    lines.push(`  - Broadcasts: ${broadcasts}`);
  }

  lines.push(`  - Event ID: \`${event.id}\` | Source: ${event.source.provider}`);
  return lines.join("\n");
}

function formatFooterMarkdown(
  sources: SourceAttribution[],
  warnings: string[],
): string {
  const sections: string[] = [];

  if (warnings.length > 0) {
    sections.push(
      `### Warnings\n${warnings.map((warning) => `- ${warning}`).join("\n")}`,
    );
  }

  if (sources.length > 0) {
    const sourceLines = sources.map((s) => {
      const urlPart = s.sourceUrl ? ` (${s.sourceUrl})` : "";
      return `- ${s.attribution}${urlPart} — fetched ${s.fetchedAt}`;
    });
    sections.push(`### Data Sources\n${sourceLines.join("\n")}`);
  }

  return sections.join("\n\n");
}

function formatCompetitionsMarkdown(
  competitions: Competition[],
  sources: SourceAttribution[],
  warnings: string[],
  sport?: string,
): string {
  const header = `## Competitions${sport ? ` (${sport})` : ""} — ${competitions.length} found`;
  const body =
    competitions.length === 0
      ? "No competitions found matching the criteria."
      : competitions
          .map((c) => {
            const details: string[] = [`ID: \`${c.id}\``];
            if (c.code) details.push(`Code: ${c.code}`);
            if (c.country) details.push(c.country);
            if (c.season) details.push(`Season: ${c.season}`);
            details.push(`Provider: ${c.provider}`);
            return `- **${c.name}** (${details.join(" | ")})`;
          })
          .join("\n");

  const footer = formatFooterMarkdown(sources, warnings);
  return [header, body, footer].filter(Boolean).join("\n\n");
}

function formatTeamsMarkdown(
  query: string,
  teams: Team[],
  sources: SourceAttribution[],
  warnings: string[],
  sport?: string,
): string {
  const header = `## Team Search: "${query}"${sport ? ` (${sport})` : ""} — ${teams.length} found`;
  const body =
    teams.length === 0
      ? "No teams found matching your query."
      : teams
          .map((t) => {
            const meta: string[] = [`ID: \`${t.id}\``];
            if (t.tla) meta.push(`TLA: ${t.tla}`);
            else if (t.shortName) meta.push(t.shortName);
            if (t.country) meta.push(t.country);
            if (t.venue) meta.push(`Venue: ${t.venue}`);
            meta.push(`Provider: ${t.provider}`);
            return `- **${t.name}** (${meta.join(" | ")})`;
          })
          .join("\n");

  const footer = formatFooterMarkdown(sources, warnings);
  return [header, body, footer].filter(Boolean).join("\n\n");
}

function formatEventsListMarkdown(
  title: string,
  events: SportEvent[],
  sources: SourceAttribution[],
  warnings: string[],
): string {
  const confirmedCount = events.filter(
    (e) => e.scheduleStatus === "confirmed",
  ).length;
  const provisionalCount = events.filter(
    (e) => e.scheduleStatus === "provisional",
  ).length;

  const summary =
    events.length === 0
      ? "No events found matching the criteria."
      : `Found ${events.length} event(s) (${confirmedCount} confirmed, ${provisionalCount} provisional).`;

  const body = events.map(formatEventMarkdown).join("\n");
  const footer = formatFooterMarkdown(sources, warnings);
  return [`## ${title}`, summary, body, footer].filter(Boolean).join("\n\n");
}

function escapeMarkdownCell(value: string): string {
  return value.replace(/\|/g, "\\|");
}

function formatStandingsTableMarkdown(table: StandingTable): string {
  const labelParts = [table.stage, table.group, table.type].filter(
    (part): part is string => Boolean(part && part.trim().length > 0),
  );
  const heading =
    labelParts.length > 0 ? `### ${labelParts.join(" — ")}\n\n` : "";

  if (table.rows.length === 0) {
    return `${heading}No rows in this table.`;
  }

  const header = "| Pos | Team | P | W | D | L | GF | GA | GD | Pts | Form |";
  const separator = "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |";
  const rows = table.rows.map((row) => {
    const teamName = escapeMarkdownCell(row.team.name);
    const gd =
      row.goalDifference > 0
        ? `+${row.goalDifference}`
        : String(row.goalDifference);
    const form = row.form ? escapeMarkdownCell(row.form) : "-";
    return `| ${row.position} | ${teamName} | ${row.played} | ${row.won} | ${row.drawn} | ${row.lost} | ${row.goalsFor} | ${row.goalsAgainst} | ${gd} | ${row.points} | ${form} |`;
  });

  return `${heading}${[header, separator, ...rows].join("\n")}`;
}

function formatStandingsMarkdown(
  competitionId: string,
  standings: CompetitionStandings | null,
  sources: SourceAttribution[],
  warnings: string[],
): string {
  const footer = formatFooterMarkdown(sources, warnings);

  if (!standings) {
    return [
      `## Standings: ${competitionId}`,
      `No standings found for competition \`${competitionId}\`.`,
      footer,
    ]
      .filter(Boolean)
      .join("\n\n");
  }

  const compLabel = standings.competition.code
    ? `${standings.competition.name} (${standings.competition.code})`
    : standings.competition.name;
  const seasonLabel = standings.season ? ` — Season ${standings.season}` : "";
  const title = `## Standings: ${compLabel}${seasonLabel}`;

  const body =
    standings.tables.length === 0
      ? "No standings tables available."
      : standings.tables.map(formatStandingsTableMarkdown).join("\n\n");

  return [title, body, footer].filter(Boolean).join("\n\n");
}

interface GoogleCalendarLinkEntry {
  eventId: string;
  title: string;
  scheduleStatus: ScheduleStatus;
  url: string;
}

function formatCalendarExportMarkdown(
  calendarName: string,
  events: SportEvent[],
  ics: string,
  googleCalendarLinks: GoogleCalendarLinkEntry[],
  sources: SourceAttribution[],
  warnings: string[],
): string {
  const confirmedCount = events.filter(
    (e) => e.scheduleStatus === "confirmed",
  ).length;
  const provisionalCount = events.filter(
    (e) => e.scheduleStatus === "provisional",
  ).length;

  const summary =
    events.length === 0
      ? "No events found matching the criteria. Generated an empty iCalendar container."
      : `Exported ${events.length} event(s) (${confirmedCount} confirmed, ${provisionalCount} provisional). Provisional fixtures are clearly marked.`;

  const linksSection =
    googleCalendarLinks.length === 0
      ? "### Google Calendar Links\nNo direct Google Calendar links available (events lack scheduled dates or times)."
      : `### Google Calendar Links\n${googleCalendarLinks
          .map(
            (link) =>
              `- ${formatStatusLabel(link.scheduleStatus)} **${link.title}** — [Add to Google Calendar](${link.url})`,
          )
          .join("\n")}`;

  const icsSection = `### iCalendar (.ics)\n\`\`\`ics\n${ics.trimEnd()}\n\`\`\``;
  const footer = formatFooterMarkdown(sources, warnings);

  return [
    `## Calendar Export: ${calendarName}`,
    summary,
    linksSection,
    icsSection,
    footer,
  ]
    .filter(Boolean)
    .join("\n\n");
}

function createErrorResult(message: string): CallToolResult {
  return {
    isError: true,
    content: [{ type: "text", text: message }],
  };
}

function toErrorMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }
  return String(error);
}

async function runToolSafely(
  fn: () => Promise<CallToolResult>,
): Promise<CallToolResult> {
  try {
    return await fn();
  } catch (error) {
    return createErrorResult(`Error: ${toErrorMessage(error)}`);
  }
}

function normalizeOptionalText(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/**
 * Create and configure an McpServer instance with all read-only sports schedule tools.
 */
export function createMcpServer(service: SportsScheduleService): McpServer {
  const server = new McpServer(SERVER_INFO, {
    capabilities: { tools: {} },
  });
  registerMotorsport(server);

  server.registerTool(
    "list_competitions",
    {
      title: "List Competitions",
      description:
        "List available sports competitions and leagues from configured providers.",
      inputSchema: {
        sport: z
          .enum(SUPPORTED_SPORTS)
          .default("football")
          .describe("Sport to list competitions for (defaults to 'football')."),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runToolSafely(async () => {
        const result = await service.listCompetitions(args.sport);
        const text = formatCompetitionsMarkdown(
          result.competitions,
          result.sources,
          result.warnings,
          args.sport,
        );
        return {
          content: [{ type: "text", text }],
          structuredContent: {
            sport: args.sport,
            count: result.competitions.length,
            competitions: result.competitions,
            sources: result.sources,
            warnings: result.warnings,
          },
        };
      }),
  );

  server.registerTool(
    "search_teams",
    {
      title: "Search Teams",
      description:
        "Search teams by name to resolve namespaced team IDs for schedule queries.",
      inputSchema: {
        query: z
          .string()
          .min(2)
          .describe("Team name or partial query (minimum 2 characters)."),
        sport: z
          .enum(SUPPORTED_SPORTS)
          .default("football")
          .describe("Sport to search within (defaults to 'football')."),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runToolSafely(async () => {
        const query = args.query.trim();
        if (query.length < 2) {
          return createErrorResult(
            "Error: 'query' must contain at least 2 non-whitespace characters.",
          );
        }

        const result = await service.searchTeams(query, args.sport);
        const text = formatTeamsMarkdown(
          query,
          result.teams,
          result.sources,
          result.warnings,
          args.sport,
        );
        return {
          content: [{ type: "text", text }],
          structuredContent: {
            query,
            sport: args.sport,
            count: result.teams.length,
            teams: result.teams,
            sources: result.sources,
            warnings: result.warnings,
          },
        };
      }),
  );

  server.registerTool(
    "get_team_schedule",
    {
      title: "Get Team Schedule",
      description:
        "Get matches for a team, from today onwards unless dates are given, explicitly distinguishing [CONFIRMED] kickoff times from [PROVISIONAL] schedules.",
      inputSchema: {
        team_id: z
          .string()
          .optional()
          .describe(
            "Namespaced team ID (e.g. 'football-data:86' or 'thesportsdb:133738').",
          ),
        team_name: z
          .string()
          .optional()
          .describe("Team name to look up if team_id is not provided."),
        sport: z
          .enum(SUPPORTED_SPORTS)
          .default("football")
          .describe("Sport (defaults to 'football')."),
        from_date: z
          .string()
          .optional()
          .describe(
            "Filter events starting on or after YYYY-MM-DD. Defaults to today when no dates or round are given; set it to include past events.",
          ),
        to_date: z
          .string()
          .optional()
          .describe("Filter events on or before YYYY-MM-DD."),
        confirmed_only: z
          .boolean()
          .default(false)
          .describe(
            "When true, return only matches with confirmed kickoff times.",
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(15)
          .describe("Maximum number of events to return (1-50, default 15)."),
        timezone: z
          .string()
          .optional()
          .describe(
            "IANA timezone for local kickoff display (e.g. 'Europe/Madrid').",
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runToolSafely(async () => {
        const teamId = normalizeOptionalText(args.team_id);
        const teamName = normalizeOptionalText(args.team_name);
        if (!teamId && !teamName) {
          return createErrorResult(
            "Error: Either 'team_id' or 'team_name' must be provided. Use 'search_teams' to find a team_id if needed.",
          );
        }

        const result = await service.getTeamSchedule({
          teamId,
          teamName,
          sport: args.sport,
          fromDate: normalizeOptionalText(args.from_date),
          toDate: normalizeOptionalText(args.to_date),
          confirmedOnly: args.confirmed_only,
          limit: args.limit,
          timezone: normalizeOptionalText(args.timezone),
        });

        const title = result.team
          ? `Team Schedule: ${result.team.name} (${result.team.id})`
          : `Team Schedule: ${teamName ?? teamId}`;

        const text = formatEventsListMarkdown(
          title,
          result.events,
          result.sources,
          result.warnings,
        );

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            team: result.team ?? null,
            count: result.events.length,
            events: result.events,
            sources: result.sources,
            warnings: result.warnings,
          },
        };
      }),
  );

  server.registerTool(
    "get_competition_schedule",
    {
      title: "Get Competition Schedule",
      description:
        "Get fixtures for a competition/league, from today onwards unless dates or a round are given, highlighting [CONFIRMED] vs [PROVISIONAL] kickoff times.",
      inputSchema: {
        competition_id: z
          .string()
          .min(1)
          .describe(
            "Namespaced competition ID (e.g. 'football-data:PD' or 'thesportsdb:4335').",
          ),
        sport: z
          .enum(SUPPORTED_SPORTS)
          .default("football")
          .describe("Sport (defaults to 'football')."),
        round: z
          .string()
          .optional()
          .describe("Optional matchday/round filter (e.g. '31')."),
        from_date: z
          .string()
          .optional()
          .describe(
            "Filter events starting on or after YYYY-MM-DD. Defaults to today when no dates or round are given; set it to include past events.",
          ),
        to_date: z
          .string()
          .optional()
          .describe("Filter events on or before YYYY-MM-DD."),
        confirmed_only: z
          .boolean()
          .default(false)
          .describe(
            "When true, return only matches with confirmed kickoff times.",
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(100)
          .default(20)
          .describe("Maximum number of events to return (1-100, default 20)."),
        timezone: z
          .string()
          .optional()
          .describe(
            "IANA timezone for local kickoff display (e.g. 'Europe/Madrid').",
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runToolSafely(async () => {
        const competitionId = args.competition_id.trim();
        if (competitionId.length === 0) {
          return createErrorResult(
            "Error: 'competition_id' must be a non-empty string.",
          );
        }

        const result = await service.getCompetitionSchedule({
          competitionId,
          sport: args.sport,
          round: normalizeOptionalText(args.round),
          fromDate: normalizeOptionalText(args.from_date),
          toDate: normalizeOptionalText(args.to_date),
          confirmedOnly: args.confirmed_only,
          limit: args.limit,
          timezone: normalizeOptionalText(args.timezone),
        });

        const text = formatEventsListMarkdown(
          `Competition Schedule: ${competitionId}`,
          result.events,
          result.sources,
          result.warnings,
        );

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            competitionId,
            count: result.events.length,
            events: result.events,
            sources: result.sources,
            warnings: result.warnings,
          },
        };
      }),
  );

  server.registerTool(
    "get_event_details",
    {
      title: "Get Event Details",
      description:
        "Get detailed kickoff confirmation status, local time, venue, score, and broadcasts for a specific event.",
      inputSchema: {
        event_id: z
          .string()
          .min(1)
          .describe(
            "Namespaced event ID (e.g. 'football-data:497410' or 'thesportsdb:2051234').",
          ),
        timezone: z
          .string()
          .optional()
          .describe(
            "IANA timezone for local kickoff display (e.g. 'Europe/Madrid').",
          ),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runToolSafely(async () => {
        const eventId = args.event_id.trim();
        if (eventId.length === 0) {
          return createErrorResult(
            "Error: 'event_id' must be a non-empty string.",
          );
        }

        const result = await service.getEventDetails(
          eventId,
          normalizeOptionalText(args.timezone),
        );

        const body = result.event
          ? formatEventMarkdown(result.event)
          : `No event found for ID \`${eventId}\`.`;
        const footer = formatFooterMarkdown(result.sources, result.warnings);
        const text = [`## Event Details: ${eventId}`, body, footer]
          .filter(Boolean)
          .join("\n\n");

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            event: result.event,
            sources: result.sources,
            warnings: result.warnings,
          },
        };
      }),
  );

  server.registerTool(
    "get_competition_standings",
    {
      title: "Get Competition Standings",
      description:
        "Get league or competition standings table(s) including points, goal difference, and recent form.",
      inputSchema: {
        competition_id: z
          .string()
          .min(1)
          .describe(
            "Namespaced competition ID (e.g. 'football-data:PD' or 'thesportsdb:4335').",
          ),
        sport: z
          .enum(SUPPORTED_SPORTS)
          .default("football")
          .describe("Sport (defaults to 'football')."),
        season: z
          .string()
          .optional()
          .describe("Optional season filter (e.g. '2025' or '2025-2026')."),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runToolSafely(async () => {
        const competitionId = args.competition_id.trim();
        if (competitionId.length === 0) {
          return createErrorResult(
            "Error: 'competition_id' must be a non-empty string.",
          );
        }

        const season = normalizeOptionalText(args.season);
        const result = await service.getCompetitionStandings({
          competitionId,
          sport: args.sport,
          season,
        });

        const text = formatStandingsMarkdown(
          competitionId,
          result.standings,
          result.sources,
          result.warnings,
        );

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            competitionId,
            sport: args.sport,
            season: season ?? null,
            standings: result.standings,
            sources: result.sources,
            warnings: result.warnings,
          },
        };
      }),
  );

  server.registerTool(
    "export_schedule_ics",
    {
      title: "Export Schedule to Calendar (.ics)",
      description:
        "Export a team or competition schedule as an RFC 5545 iCalendar (.ics) block and direct Google Calendar links, marking provisional fixtures clearly.",
      inputSchema: {
        team_id: z
          .string()
          .optional()
          .describe(
            "Namespaced team ID (e.g. 'football-data:86' or 'thesportsdb:133738').",
          ),
        team_name: z
          .string()
          .optional()
          .describe("Team name to look up if team_id is not provided."),
        competition_id: z
          .string()
          .optional()
          .describe(
            "Namespaced competition ID (e.g. 'football-data:PD' or 'thesportsdb:4335').",
          ),
        sport: z
          .enum(SUPPORTED_SPORTS)
          .default("football")
          .describe("Sport (defaults to 'football')."),
        round: z
          .string()
          .optional()
          .describe(
            "Optional matchday/round filter for competition schedules (e.g. '31').",
          ),
        from_date: z
          .string()
          .optional()
          .describe(
            "Filter events starting on or after YYYY-MM-DD. Defaults to today when no dates or round are given; set it to include past events.",
          ),
        to_date: z
          .string()
          .optional()
          .describe("Filter events on or before YYYY-MM-DD."),
        confirmed_only: z
          .boolean()
          .default(false)
          .describe(
            "When true, export only matches with confirmed kickoff times.",
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .max(50)
          .default(10)
          .describe("Maximum number of events to export (1-50, default 10)."),
        timezone: z
          .string()
          .optional()
          .describe(
            "IANA timezone for local kickoff display (e.g. 'Europe/Madrid').",
          ),
        calendar_name: z
          .string()
          .optional()
          .describe("Optional custom name for the exported iCalendar."),
      },
      annotations: READ_ONLY_ANNOTATIONS,
    },
    async (args) =>
      runToolSafely(async () => {
        const teamId = normalizeOptionalText(args.team_id);
        const teamName = normalizeOptionalText(args.team_name);
        const competitionId = normalizeOptionalText(args.competition_id);

        if (!teamId && !teamName && !competitionId) {
          return createErrorResult(
            "Error: At least one of 'team_id', 'team_name', or 'competition_id' must be provided.",
          );
        }

        const fromDate = normalizeOptionalText(args.from_date);
        const toDate = normalizeOptionalText(args.to_date);
        const timezone = normalizeOptionalText(args.timezone);
        const round = normalizeOptionalText(args.round);
        const customCalendarName = normalizeOptionalText(args.calendar_name);

        let events: SportEvent[];
        let sources: SourceAttribution[];
        let warnings: string[];
        let defaultCalendarName: string;

        if (teamId || teamName) {
          const result = await service.getTeamSchedule({
            teamId,
            teamName,
            sport: args.sport,
            fromDate,
            toDate,
            confirmedOnly: args.confirmed_only,
            limit: args.limit,
            timezone,
          });
          events = result.events;
          sources = result.sources;
          warnings = result.warnings;
          defaultCalendarName = `${result.team?.name ?? teamName ?? teamId} Schedule`;
        } else {
          const result = await service.getCompetitionSchedule({
            competitionId: competitionId!,
            sport: args.sport,
            round,
            fromDate,
            toDate,
            confirmedOnly: args.confirmed_only,
            limit: args.limit,
            timezone,
          });
          events = result.events;
          sources = result.sources;
          warnings = result.warnings;
          const compName = events[0]?.competition.name ?? competitionId!;
          defaultCalendarName = `${compName} Schedule`;
        }

        const calendarName = customCalendarName ?? defaultCalendarName;
        const ics = generateIcsCalendar(events, calendarName);
        const googleCalendarLinks: GoogleCalendarLinkEntry[] = events
          .map((e) => ({
            eventId: e.id,
            title: `${e.homeTeam.name} vs ${e.awayTeam.name}`,
            scheduleStatus: e.scheduleStatus,
            url: buildGoogleCalendarUrl(e),
          }))
          .filter((entry): entry is GoogleCalendarLinkEntry => entry.url !== null);

        const text = formatCalendarExportMarkdown(
          calendarName,
          events,
          ics,
          googleCalendarLinks,
          sources,
          warnings,
        );

        return {
          content: [{ type: "text", text }],
          structuredContent: {
            calendarName,
            count: events.length,
            ics,
            googleCalendarLinks,
            events,
            sources,
            warnings,
          },
        };
      }),
  );

  server.registerTool("get_sports_briefing", {
    title: "Sports briefing",
    description: "Combine team and competition schedules for a day, weekend or date range. Estimate viewing conflicts for confirmed and live events.",
    inputSchema: briefingInputs,
    annotations: READ_ONLY_ANNOTATIONS,
  }, args => runToolSafely(async () => {
    const report = await sportsBriefing(service, args);
    return { content: [{type: "text", text: formatSportsBriefing(report)}], structuredContent: report };
  }));

  return server;
}
