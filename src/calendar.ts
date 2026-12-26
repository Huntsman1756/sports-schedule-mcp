import type { ScheduleStatus, SportEvent } from "./types.js";

const DEFAULT_EVENT_DURATION_MS = 2 * 60 * 60 * 1000; // 2 hours
const CRLF = "\r\n";
const ALL_DAY_LABELS: Partial<Record<ScheduleStatus, string>> = {
  postponed: "POSTPONED",
  cancelled: "CANCELLED",
  tbd: "TBD",
};

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

function pad4(value: number): string {
  return String(value).padStart(4, "0");
}

function formatUtcTimestamp(date: Date): string {
  return (
    `${pad4(date.getUTCFullYear())}${pad2(date.getUTCMonth() + 1)}${pad2(date.getUTCDate())}` +
    `T${pad2(date.getUTCHours())}${pad2(date.getUTCMinutes())}${pad2(date.getUTCSeconds())}Z`
  );
}

/**
 * Escapes RFC 5545 TEXT values (`\`, `;`, `,`, and newlines).
 */
function escapeIcsText(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function parseIsoDateParts(
  dateStr: string,
): { year: number; month: number; day: number } | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  if (!match) return null;
  const year = Number.parseInt(match[1], 10);
  const month = Number.parseInt(match[2], 10);
  const day = Number.parseInt(match[3], 10);
  const check = new Date(Date.UTC(year, month - 1, day));
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return { year, month, day };
}

function formatAllDayRange(
  dateStr: string,
): { start: string; end: string } | null {
  const parts = parseIsoDateParts(dateStr);
  if (!parts) return null;
  const start = `${pad4(parts.year)}${pad2(parts.month)}${pad2(parts.day)}`;
  const nextDay = new Date(
    Date.UTC(parts.year, parts.month - 1, parts.day + 1),
  );
  const end = `${pad4(nextDay.getUTCFullYear())}${pad2(nextDay.getUTCMonth() + 1)}${pad2(nextDay.getUTCDate())}`;
  return { start, end };
}

function formatConfirmedUtcRange(
  startTimeUtc: string,
): { start: string; end: string } | null {
  const startDate = new Date(startTimeUtc);
  if (Number.isNaN(startDate.getTime())) {
    return null;
  }
  const endDate = new Date(startDate.getTime() + DEFAULT_EVENT_DURATION_MS);
  return {
    start: formatUtcTimestamp(startDate),
    end: formatUtcTimestamp(endDate),
  };
}

function buildBaseTitle(event: SportEvent): string {
  if (event.homeTeam.name === event.awayTeam.name) {
    return event.homeTeam.name;
  }
  return `${event.homeTeam.name} vs ${event.awayTeam.name}`;
}

function buildEventDescription(event: SportEvent): string {
  const lines: string[] = [
    `Competition: ${event.competition.name}${event.round ? ` (${event.round})` : ""}`,
    `Status: ${event.scheduleStatus}${event.scheduleStatusReason ? ` - ${event.scheduleStatusReason}` : ""}`,
  ];

  if (event.broadcasts && event.broadcasts.length > 0) {
    const formattedBroadcasts = event.broadcasts
      .map((b) => [b.channel, b.country, b.notes].filter(Boolean).join(" / "))
      .filter(Boolean)
      .join(", ");
    if (formattedBroadcasts) {
      lines.push(`Broadcasts: ${formattedBroadcasts}`);
    }
  }

  lines.push(`Source: ${event.source.attribution}`);
  return lines.join("\n");
}

function resolveCalendarTiming(event: SportEvent):
  | { kind: "timed"; start: string; end: string; title: string }
  | { kind: "all_day"; start: string; end: string; title: string }
  | null {
  const baseTitle = buildBaseTitle(event);
  const { scheduleStatus } = event;

  // A provisional, postponed or TBD event has no firm time to block out.
  if (
    event.startTimeUtc &&
    scheduleStatus !== "provisional" &&
    scheduleStatus !== "postponed" &&
    scheduleStatus !== "tbd"
  ) {
    const range = formatConfirmedUtcRange(event.startTimeUtc);
    if (range) {
      return {
        kind: "timed",
        start: range.start,
        end: range.end,
        title:
          scheduleStatus === "cancelled"
            ? `[CANCELLED] ${baseTitle}`
            : baseTitle,
      };
    }
  }

  const fallbackDate =
    event.date ??
    (event.startTimeUtc ? event.startTimeUtc.slice(0, 10) : null);
  if (fallbackDate) {
    const allDayRange = formatAllDayRange(fallbackDate);
    if (allDayRange) {
      return {
        kind: "all_day",
        start: allDayRange.start,
        end: allDayRange.end,
        title: `[${ALL_DAY_LABELS[scheduleStatus] ?? "PROVISIONAL"}] ${baseTitle}`,
      };
    }
  }

  return null;
}

function mapIcsEventStatus(event: SportEvent): string {
  if (event.scheduleStatus === "cancelled") {
    return "CANCELLED";
  }
  if (
    event.scheduleStatus === "provisional" ||
    event.scheduleStatus === "tbd" ||
    event.scheduleStatus === "postponed"
  ) {
    return "TENTATIVE";
  }
  return "CONFIRMED";
}

/**
 * Generates an RFC 5545 compliant iCalendar (.ics) string from a list of SportEvent objects.
 */
export function generateIcsCalendar(
  events: SportEvent[],
  calendarName = "Sports Schedule",
): string {
  const dtstamp = formatUtcTimestamp(new Date());
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//sports-schedule-mcp//EN",
    "CALSCALE:GREGORIAN",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
  ];

  for (const event of events) {
    const timing = resolveCalendarTiming(event);
    if (!timing) {
      continue;
    }

    const uid = `${event.id}@sports-schedule-mcp`;
    const description = buildEventDescription(event);

    lines.push("BEGIN:VEVENT");
    lines.push(`UID:${escapeIcsText(uid)}`);
    lines.push(`DTSTAMP:${dtstamp}`);

    if (timing.kind === "timed") {
      lines.push(`DTSTART:${timing.start}`);
      lines.push(`DTEND:${timing.end}`);
    } else {
      lines.push(`DTSTART;VALUE=DATE:${timing.start}`);
      lines.push(`DTEND;VALUE=DATE:${timing.end}`);
    }

    lines.push(`SUMMARY:${escapeIcsText(timing.title)}`);
    if (event.venue) {
      lines.push(`LOCATION:${escapeIcsText(event.venue)}`);
    }
    lines.push(`DESCRIPTION:${escapeIcsText(description)}`);
    lines.push(`STATUS:${mapIcsEventStatus(event)}`);
    lines.push("END:VEVENT");
  }

  lines.push("END:VCALENDAR");
  return `${lines.join(CRLF)}${CRLF}`;
}

/**
 * Builds a Google Calendar event creation link for a SportEvent, or returns null
 * if the event has neither a kickoff timestamp nor a calendar date.
 */
export function buildGoogleCalendarUrl(event: SportEvent): string | null {
  const timing = resolveCalendarTiming(event);
  if (!timing) {
    return null;
  }

  const url = new URL("https://calendar.google.com/calendar/render");
  url.searchParams.set("action", "TEMPLATE");
  url.searchParams.set("text", timing.title);
  url.searchParams.set("dates", `${timing.start}/${timing.end}`);
  url.searchParams.set("details", buildEventDescription(event));
  if (event.venue) {
    url.searchParams.set("location", event.venue);
  }
  return url.toString();
}
