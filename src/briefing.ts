import { z } from "zod";
import { teamIdentityKey } from "./aliases.js";
import type { SportsScheduleService } from "./service.js";
import {
  SUPPORTED_SPORTS,
  type ScheduleStatus,
  type SportEvent,
  type SourceAttribution,
} from "./types.js";

export const briefingInputs = {
  team_names: z
    .array(z.string().trim().min(1))
    .max(10)
    .default([])
    .describe("Teams to include, searched by name."),
  competition_ids: z
    .array(z.string().trim().min(1))
    .max(10)
    .default([])
    .describe("Namespaced or provider-supported competition IDs."),
  sport: z.enum(SUPPORTED_SPORTS).default("football"),
  period: z
    .enum(["day", "weekend", "custom"])
    .default("day")
    .describe("Day, Saturday-Sunday weekend, or custom dates."),
  date: z.iso
    .date()
    .optional()
    .describe(
      "Anchor date YYYY-MM-DD for day/weekend; defaults to today in the selected timezone.",
    ),
  from_date: z.iso
    .date()
    .optional()
    .describe("Required for custom period; start YYYY-MM-DD."),
  to_date: z.iso
    .date()
    .optional()
    .describe("Required for custom period; end YYYY-MM-DD."),
  timezone: z.string().optional().describe("IANA timezone for event display."),
  limit: z.number().int().min(1).max(100).default(50),
  duration_minutes: z
    .number()
    .int()
    .min(30)
    .max(300)
    .default(120)
    .describe("Estimated event duration for overlap conflict checks."),
};
const schema = z.object(briefingInputs);

function shift(date: string, days: number) {
  return new Date(Date.parse(date) + days * 86400000)
    .toISOString()
    .slice(0, 10);
}

function fixture(event: SportEvent) {
  return `${event.homeTeam.name} vs ${event.awayTeam.name}`;
}

/** When sources disagree about one fixture, the earliest status listed here is shown. */
const STATUS_PRIORITY: readonly ScheduleStatus[] = [
  "live",
  "finished",
  "cancelled",
  "postponed",
  "confirmed",
  "provisional",
  "tbd",
];

function isSameFixtureFromAnotherSource(a: SportEvent, b: SportEvent) {
  const sameSource =
    a.source.provider === b.source.provider &&
    a.competition.id === b.competition.id;
  return (
    !sameSource &&
    a.sport === b.sport &&
    teamIdentityKey(a.homeTeam.name) === teamIdentityKey(b.homeTeam.name) &&
    teamIdentityKey(a.awayTeam.name) === teamIdentityKey(b.awayTeam.name) &&
    // Different known kickoffs may be a doubleheader or a disagreement worth showing.
    (!a.startTimeUtc ||
      !b.startTimeUtc ||
      Date.parse(a.startTimeUtc) === Date.parse(b.startTimeUtc))
  );
}

function deduplicateFixtures(
  entries: Array<{ day: string; event: SportEvent }>,
): SportEvent[] {
  const kept: Array<{ day: string; event: SportEvent }> = [];
  for (const entry of entries) {
    const duplicate = kept.find(
      (other) =>
        other.day === entry.day &&
        isSameFixtureFromAnotherSource(other.event, entry.event),
    );
    if (!duplicate) {
      kept.push({ ...entry });
    } else if (
      STATUS_PRIORITY.indexOf(entry.event.scheduleStatus) <
      STATUS_PRIORITY.indexOf(duplicate.event.scheduleStatus)
    ) {
      duplicate.event = entry.event;
    }
  }
  return kept.map(({ event }) => event);
}

export async function sportsBriefing(
  service: SportsScheduleService,
  args: z.infer<typeof schema>,
) {
  const timezone = service.resolveTimezone(args.timezone);
  const local = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone });
  const anchor = args.date ?? local.format(new Date());
  let fromDate = anchor,
    toDate = anchor;
  if (args.period === "weekend") {
    const weekday = new Date(anchor).getUTCDay();
    fromDate = shift(anchor, weekday === 0 ? -1 : 6 - weekday);
    toDate = shift(fromDate, 1);
  } else if (args.period === "custom") {
    if (!args.from_date || !args.to_date || args.from_date > args.to_date) {
      throw new Error(
        "Provide an ordered from_date and to_date for a custom range.",
      );
    }
    fromDate = args.from_date;
    toDate = args.to_date;
  }
  // Request one extra UTC day on either side before filtering in the viewer's time zone.
  const query = {
    sport: args.sport,
    fromDate: shift(fromDate, -1),
    toDate: shift(toDate, 1),
    timezone,
  };
  const requests = [
    ...[...new Set(args.team_names)].map((teamName) => ({
      label: teamName,
      load: () => service.getTeamSchedule({ ...query, teamName, limit: 50 }),
    })),
    ...[...new Set(args.competition_ids)].map((competitionId) => ({
      label: competitionId,
      load: () =>
        service.getCompetitionSchedule({ ...query, competitionId, limit: 100 }),
    })),
  ];
  if (!requests.length)
    throw new Error("Provide at least one team or competition.");
  const warnings = new Set<string>();
  const sources = new Map<string, SourceAttribution>();
  const byId = new Map<string, { day: string; event: SportEvent }>();
  let partialFailure = false;
  const outcomes = await Promise.allSettled(
    requests.map((request) => request.load()),
  );
  outcomes.forEach((outcome, i) => {
    if (outcome.status === "rejected") {
      partialFailure = true;
      warnings.add(`Schedule unavailable for ${requests[i].label}.`);
      return;
    }
    for (const w of outcome.value.warnings) warnings.add(w);
    for (const s of outcome.value.sources)
      sources.set(s.provider + "|" + s.sourceUrl, s);
    for (const event of outcome.value.events) {
      const day = event.startTimeUtc
        ? local.format(new Date(event.startTimeUtc))
        : event.date;
      if (day && day >= fromDate && day <= toDate)
        byId.set(event.id, { day, event });
    }
  });
  const fixtures = deduplicateFixtures([...byId.values()]);
  const events = [...fixtures]
    .sort((a, b) =>
      (a.startTimeUtc ?? a.date ?? "").localeCompare(
        b.startTimeUtc ?? b.date ?? "",
      ),
    )
    .slice(0, args.limit);
  if (fixtures.length > events.length)
    warnings.add("Overlap estimates cover only the displayed events.");
  const timed = events.filter(
    (e) =>
      (e.scheduleStatus === "confirmed" || e.scheduleStatus === "live") &&
      e.startTimeUtc,
  );
  const conflicts: string[] = [];
  let conflictCount = 0;
  for (const [i, a] of timed.entries()) {
    for (const b of timed.slice(i + 1)) {
      if (
        Math.abs(Date.parse(b.startTimeUtc!) - Date.parse(a.startTimeUtc!)) >=
        args.duration_minutes * 60000
      )
        continue;
      conflictCount++;
      if (conflicts.length < 20)
        conflicts.push(
          `${fixture(a)} overlaps ${fixture(b)} (${a.localTime} / ${b.localTime}).`,
        );
    }
  }
  return {
    fromDate,
    toDate,
    timezone,
    count: events.length,
    events,
    conflicts,
    conflictCount,
    durationMinutes: args.duration_minutes,
    sources: [...sources.values()],
    warnings: [...warnings],
    partialFailure,
  };
}

export function formatSportsBriefing(
  report: Awaited<ReturnType<typeof sportsBriefing>>,
) {
  return [
    `## Sports briefing · ${report.fromDate} to ${report.toDate} · ${report.timezone}`,
    ...report.events.map(
      (e) =>
        `- ${e.localTime ?? e.date + " (time TBD)"} · ${fixture(e)} · ${e.competition.name} [${e.scheduleStatus.toUpperCase()}]` +
        (e.score?.home != null && e.score.away != null
          ? ` ${e.score.home}–${e.score.away}`
          : ""),
    ),
    `Estimated overlaps: ${report.conflictCount} (assuming ${report.durationMinutes} minutes per confirmed or live event).`,
    ...report.conflicts,
    ...report.warnings,
    ...new Set(report.sources.map((s) => s.attribution)),
  ].join("\n");
}
