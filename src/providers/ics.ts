import type { IcsFeedConfig } from "../config.js";
import {
  SUPPORTED_SPORTS,
  type Competition,
  type MatchPhase,
  type ProviderResult,
  type ScheduleStatus,
  type SourceAttribution,
  type Sport,
  type SportEvent,
  type SportsProviderAdapter,
  type Team,
} from "../types.js";

const PROVIDER_ID = "ics";
const PROVIDER_DISPLAY_NAME = "Custom ICS Feeds";
const PROVIDER_ATTRIBUTION =
  "Schedule data provided by configured public iCalendar (.ics) feeds";
const USER_AGENT = "sports-schedule-mcp/0.7.0";
const REQUEST_TIMEOUT_MS = 10_000;
const MAX_ICS_BYTES = 5 * 1024 * 1024; // 5 MiB

export interface IcsProviderAdapterOptions {
  feeds?: IcsFeedConfig[];
  fetchFn?: typeof fetch;
}

interface IcsProperty {
  name: string;
  params: Record<string, string>;
  value: string;
}

interface RawVEvent {
  uid?: IcsProperty;
  summary?: IcsProperty;
  dtstart?: IcsProperty;
  dtend?: IcsProperty;
  location?: IcsProperty;
  status?: IcsProperty;
}

type ParsedStart =
  | { kind: "missing" }
  | { kind: "date"; date: string }
  | {
      kind: "datetime";
      date: string;
      startTimeUtc: string;
      isUtc: boolean;
      tzid?: string;
    };

function stripProviderPrefix(id: string, providerId: string): string {
  const trimmed = id.trim();
  const prefix = `${providerId}:`;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function stripSurroundingQuotes(value: string): string {
  if (value.length >= 2 && value.startsWith('"') && value.endsWith('"')) {
    return value.slice(1, -1);
  }
  return value;
}

/**
 * Splits an unfolded RFC 5545 content line into property name, parameters,
 * and raw property value, respecting double-quoted parameter values.
 */
function parseContentLine(line: string): IcsProperty | null {
  if (!line) return null;

  let inQuotes = false;
  let colonIndex = -1;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ":" && !inQuotes) {
      colonIndex = i;
      break;
    }
  }

  if (colonIndex <= 0) {
    return null;
  }

  const left = line.slice(0, colonIndex);
  const value = line.slice(colonIndex + 1);

  const segments: string[] = [];
  let start = 0;
  inQuotes = false;

  for (let i = 0; i < left.length; i++) {
    const ch = left[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (ch === ";" && !inQuotes) {
      segments.push(left.slice(start, i));
      start = i + 1;
    }
  }
  segments.push(left.slice(start));

  const name = segments[0]?.trim().toUpperCase();
  if (!name) {
    return null;
  }

  const params: Record<string, string> = {};
  for (let i = 1; i < segments.length; i++) {
    const paramSeg = segments[i];
    const eqIndex = paramSeg.indexOf("=");
    if (eqIndex <= 0) continue;
    const paramName = paramSeg.slice(0, eqIndex).trim().toUpperCase();
    const paramValue = stripSurroundingQuotes(
      paramSeg.slice(eqIndex + 1).trim(),
    );
    if (paramName) {
      params[paramName] = paramValue;
    }
  }

  return { name, params, value };
}

/**
 * Unescapes RFC 5545 TEXT escapes in a single pass so escaped backslashes
 * before `n`, `,`, or `;` are not double-unescaped.
 */
function unescapeIcsText(text: string): string {
  return text.replace(/\\([\\,;nN])/g, (_match, ch: string) => {
    switch (ch) {
      case "n":
      case "N":
        return "\n";
      case ",":
        return ",";
      case ";":
        return ";";
      case "\\":
        return "\\";
      default:
        return ch;
    }
  });
}

function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const check = new Date(Date.UTC(year, month - 1, day));
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  );
}

/**
 * Converts a wall-clock time in an IANA time zone to UTC, or returns null when
 * the zone is unknown (for example a custom VTIMEZONE name).
 */
function zonedTimeToUtc(wallClockIso: string, timeZone: string): string | null {
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "numeric",
      day: "numeric",
      hour: "numeric",
      minute: "numeric",
      second: "numeric",
    });
  } catch {
    return null;
  }

  const offsetAt = (instant: number): number => {
    const parts = Object.fromEntries(
      formatter
        .formatToParts(new Date(instant))
        .map((part) => [part.type, Number(part.value)]),
    );
    return (
      Date.UTC(
        parts.year,
        parts.month - 1,
        parts.day,
        parts.hour,
        parts.minute,
        parts.second,
      ) - instant
    );
  };

  const wallClock = Date.parse(wallClockIso);
  // The second pass uses the offset in force at the kickoff itself, not at the first guess.
  const firstGuess = wallClock - offsetAt(wallClock);
  return new Date(wallClock - offsetAt(firstGuess)).toISOString();
}

function parseIcsDateTime(prop?: IcsProperty): ParsedStart {
  if (!prop) return { kind: "missing" };
  const raw = prop.value.trim();
  if (!raw) return { kind: "missing" };

  const valueParam = prop.params.VALUE?.toUpperCase();
  const dateOnlyMatch = /^(\d{4})(\d{2})(\d{2})$/.exec(raw);

  if (valueParam === "DATE" || dateOnlyMatch) {
    const match = /^(\d{4})(\d{2})(\d{2})/.exec(raw);
    if (!match) return { kind: "missing" };
    const year = Number.parseInt(match[1], 10);
    const month = Number.parseInt(match[2], 10);
    const day = Number.parseInt(match[3], 10);
    if (!isValidCalendarDate(year, month, day)) {
      return { kind: "missing" };
    }
    return {
      kind: "date",
      date: `${match[1]}-${match[2]}-${match[3]}`,
    };
  }

  const dateTimeMatch = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z)?$/i.exec(
    raw,
  );
  if (!dateTimeMatch) {
    return { kind: "missing" };
  }

  const [, yyyy, mm, dd, hh, min, ss, zSuffix] = dateTimeMatch;
  const year = Number.parseInt(yyyy, 10);
  const month = Number.parseInt(mm, 10);
  const day = Number.parseInt(dd, 10);
  const hour = Number.parseInt(hh, 10);
  const minute = Number.parseInt(min, 10);
  const second = Number.parseInt(ss, 10);

  if (
    !isValidCalendarDate(year, month, day) ||
    hour > 23 ||
    minute > 59 ||
    second > 60
  ) {
    return { kind: "missing" };
  }

  const clampedSecond = second === 60 ? "59" : ss;
  return {
    kind: "datetime",
    date: `${yyyy}-${mm}-${dd}`,
    startTimeUtc: `${yyyy}-${mm}-${dd}T${hh}:${min}:${clampedSecond}.000Z`,
    isUtc: Boolean(zSuffix),
    tzid: prop.params.TZID,
  };
}

function splitMatchupSummary(
  summary: string,
  fallbackHomeName?: string,
): { homeName: string; awayName: string } {
  const cleaned = summary.trim();
  const separators = [/\s+vs\s+/i, /\s+v\s+/i, /\s+-\s+/];

  for (const separator of separators) {
    const match = separator.exec(cleaned);
    if (match && match.index !== undefined) {
      const home = cleaned.slice(0, match.index).trim();
      const away = cleaned.slice(match.index + match[0].length).trim();
      if (home && away) {
        return { homeName: home, awayName: away };
      }
    }
  }

  return {
    homeName: fallbackHomeName?.trim() || cleaned,
    awayName: cleaned,
  };
}

/**
 * Pure zero-dependency RFC 5545 parser converting VEVENT blocks into SportEvent objects.
 */
export function parseIcsEvents(
  icsText: string,
  feed: IcsFeedConfig,
  fetchedAt = new Date().toISOString(),
): SportEvent[] {
  const unfolded = icsText.replace(/\r?\n[ \t]/g, "");
  const lines = unfolded.split(/\r?\n/);

  const rawEvents: RawVEvent[] = [];
  const componentStack: string[] = [];
  let currentEvent: RawVEvent | null = null;

  for (const line of lines) {
    if (!line.trim()) continue;

    const beginMatch = /^BEGIN:(.+)$/i.exec(line);
    if (beginMatch) {
      const component = beginMatch[1].trim().toUpperCase();
      componentStack.push(component);
      if (component === "VEVENT" && componentStack.length <= 2) {
        currentEvent = {};
      }
      continue;
    }

    const endMatch = /^END:(.+)$/i.exec(line);
    if (endMatch) {
      const component = endMatch[1].trim().toUpperCase();
      const top = componentStack[componentStack.length - 1];
      if (top === component) {
        componentStack.pop();
      }
      if (component === "VEVENT" && currentEvent) {
        rawEvents.push(currentEvent);
        currentEvent = null;
      }
      continue;
    }

    if (
      !currentEvent ||
      componentStack[componentStack.length - 1] !== "VEVENT"
    ) {
      continue;
    }

    const prop = parseContentLine(line);
    if (!prop) continue;

    switch (prop.name) {
      case "UID":
        currentEvent.uid = prop;
        break;
      case "SUMMARY":
        currentEvent.summary = prop;
        break;
      case "DTSTART":
        currentEvent.dtstart = prop;
        break;
      case "DTEND":
        currentEvent.dtend = prop;
        break;
      case "LOCATION":
        currentEvent.location = prop;
        break;
      case "STATUS":
        currentEvent.status = prop;
        break;
      default:
        break;
    }
  }

  return rawEvents.map((raw, index): SportEvent => {
    const uid = raw.uid ? unescapeIcsText(raw.uid.value).trim() : "";
    const resolvedUid = uid || String(index);

    const summaryRaw = raw.summary
      ? unescapeIcsText(raw.summary.value).trim()
      : "";
    const summary = summaryRaw || feed.name;
    const { homeName, awayName } = splitMatchupSummary(summary, feed.teamName);

    const location = raw.location
      ? unescapeIcsText(raw.location.value).trim()
      : "";

    const rawStatus = raw.status
      ? unescapeIcsText(raw.status.value).trim().toUpperCase()
      : "";

    const parsedStart = parseIcsDateTime(raw.dtstart);
    // Validate DTEND if present (retained on RawVEvent for RFC 5545 completeness)
    if (raw.dtend) {
      parseIcsDateTime(raw.dtend);
    }

    let date: string | null = null;
    let startTimeUtc: string | null = null;
    let scheduleStatus: ScheduleStatus;
    let scheduleStatusReason: string;
    let matchPhase: MatchPhase;

    if (parsedStart.kind === "date") {
      date = parsedStart.date;
      startTimeUtc = null;
      scheduleStatus = "provisional";
      scheduleStatusReason =
        "All-day date in ICS feed without a confirmed kickoff time.";
      matchPhase = "pre_match";
    } else if (parsedStart.kind === "datetime") {
      date = parsedStart.date;
      if (parsedStart.isUtc) {
        startTimeUtc = parsedStart.startTimeUtc;
      } else if (parsedStart.tzid) {
        startTimeUtc = zonedTimeToUtc(
          parsedStart.startTimeUtc,
          parsedStart.tzid,
        );
      }
      if (startTimeUtc) {
        date = startTimeUtc.slice(0, 10);
        scheduleStatus = "confirmed";
        scheduleStatusReason = "Kickoff date and time published in ICS feed.";
      } else {
        const listedTime = parsedStart.startTimeUtc.slice(11, 16);
        scheduleStatus = "provisional";
        scheduleStatusReason = parsedStart.tzid
          ? `ICS feed lists ${listedTime} in unrecognized time zone "${parsedStart.tzid}", so the exact kickoff is unknown.`
          : `ICS feed lists ${listedTime} without a time zone, so the exact kickoff is unknown.`;
      }
      matchPhase = "pre_match";
    } else {
      date = null;
      startTimeUtc = null;
      scheduleStatus = "tbd";
      scheduleStatusReason = "No kickoff date or time provided in ICS feed.";
      matchPhase = "unknown";
    }

    if (rawStatus === "CANCELLED") {
      scheduleStatus = "cancelled";
      matchPhase = "cancelled";
      scheduleStatusReason = "Event marked as CANCELLED in ICS feed.";
    } else if (rawStatus === "TENTATIVE" && scheduleStatus === "confirmed") {
      scheduleStatus = "provisional";
      scheduleStatusReason = `Event marked as TENTATIVE in ICS feed (listed time: ${startTimeUtc}).`;
      startTimeUtc = null;
    }

    return {
      id: `${PROVIDER_ID}:${feed.id}:${resolvedUid}`,
      sport: feed.sport,
      competition: {
        id: `${PROVIDER_ID}:${feed.id}`,
        code: feed.id.toUpperCase(),
        name: feed.name,
      },
      homeTeam: {
        name: homeName,
      },
      awayTeam: {
        name: awayName,
      },
      startTimeUtc,
      date,
      scheduleStatus,
      scheduleStatusReason,
      matchPhase,
      ...(location ? { venue: location } : {}),
      source: {
        provider: PROVIDER_ID,
        attribution: `Schedule provided by public iCalendar feed: ${feed.name}`,
        fetchedAt,
      },
    };
  });
}

function applyScheduleFilters(
  events: SportEvent[],
  options?: {
    fromDate?: string;
    toDate?: string;
    limit?: number;
  },
): SportEvent[] {
  let filtered = events;
  if (options?.fromDate) {
    filtered = filtered.filter(
      (event) => event.date !== null && event.date >= options.fromDate!,
    );
  }
  if (options?.toDate) {
    filtered = filtered.filter(
      (event) => event.date !== null && event.date <= options.toDate!,
    );
  }
  if (options?.limit !== undefined && options.limit > 0) {
    filtered = filtered.slice(0, options.limit);
  }
  return filtered;
}

/**
 * SportsProviderAdapter implementation for user-configured public iCalendar (.ics) feeds.
 */
export class IcsProviderAdapter implements SportsProviderAdapter {
  readonly id = PROVIDER_ID;
  readonly displayName = PROVIDER_DISPLAY_NAME;
  readonly attribution = PROVIDER_ATTRIBUTION;
  readonly supportedSports = SUPPORTED_SPORTS;

  private readonly feeds: IcsFeedConfig[];
  private readonly fetchFn: typeof fetch;

  constructor(options?: IcsProviderAdapterOptions) {
    this.feeds = [...(options?.feeds ?? [])];
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return this.feeds.length > 0;
  }

  async listCompetitions(
    sport?: Sport,
  ): Promise<ProviderResult<Competition[]>> {
    const filtered = sport
      ? this.feeds.filter((feed) => feed.sport === sport)
      : this.feeds;

    const competitions: Competition[] = filtered.map((feed) => ({
      id: `${this.id}:${feed.id}`,
      code: feed.id.toUpperCase(),
      name: feed.name,
      sport: feed.sport,
      provider: this.id,
    }));

    return {
      data: competitions,
      source: this.buildSource(),
    };
  }

  async searchTeams(
    query: string,
    sport?: Sport,
  ): Promise<ProviderResult<Team[]>> {
    const source = this.buildSource();
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      return { data: [], source };
    }

    const normalizedQuery = normalizeForSearch(trimmedQuery);
    const filtered = this.feeds.filter((feed) => {
      if (sport && feed.sport !== sport) return false;
      const candidates = [feed.teamName, feed.name].filter((v): v is string =>
        Boolean(v),
      );
      return candidates.some((candidate) =>
        normalizeForSearch(candidate).includes(normalizedQuery),
      );
    });

    const teams: Team[] = filtered.map((feed) => ({
      id: `${this.id}:${feed.id}`,
      name: feed.teamName ?? feed.name,
      sport: feed.sport,
      provider: this.id,
    }));

    return {
      data: teams,
      source,
    };
  }

  async getTeamSchedule(
    teamId: string,
    options?: {
      sport?: Sport;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    },
  ): Promise<ProviderResult<SportEvent[]>> {
    const feed = this.resolveFeed(teamId);
    if (!feed || (options?.sport && feed.sport !== options.sport)) {
      return {
        data: [],
        source: this.buildSource(),
      };
    }

    const fetchedAt = new Date().toISOString();
    const icsText = await this.fetchFeedText(feed.url);
    const events = applyScheduleFilters(
      parseIcsEvents(icsText, feed, fetchedAt),
      options,
    );

    return {
      data: events,
      source: this.buildSource(fetchedAt),
    };
  }

  async getCompetitionSchedule(
    competitionId: string,
    options?: {
      sport?: Sport;
      round?: string;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    },
  ): Promise<ProviderResult<SportEvent[]>> {
    const feed = this.resolveFeed(competitionId);
    if (!feed || (options?.sport && feed.sport !== options.sport)) {
      return {
        data: [],
        source: this.buildSource(),
      };
    }

    const fetchedAt = new Date().toISOString();
    const icsText = await this.fetchFeedText(feed.url);
    const events = applyScheduleFilters(
      parseIcsEvents(icsText, feed, fetchedAt),
      options,
    );

    return {
      data: events,
      source: this.buildSource(fetchedAt),
    };
  }

  async getEventDetails(
    eventId: string,
  ): Promise<ProviderResult<SportEvent | null>> {
    const raw = stripProviderPrefix(eventId, this.id);
    const colonIdx = raw.indexOf(":");
    if (colonIdx <= 0) {
      return { data: null, source: this.buildSource() };
    }

    const feedId = raw.slice(0, colonIdx).trim();
    const uid = raw.slice(colonIdx + 1);
    if (!feedId || !uid) {
      return { data: null, source: this.buildSource() };
    }

    const feed = this.resolveFeed(feedId);
    if (!feed) {
      return { data: null, source: this.buildSource() };
    }

    const fetchedAt = new Date().toISOString();
    const icsText = await this.fetchFeedText(feed.url);
    const events = parseIcsEvents(icsText, feed, fetchedAt);
    const targetId = `${this.id}:${feed.id}:${uid}`;
    const matched = events.find((event) => event.id === targetId) ?? null;

    return {
      data: matched,
      source: this.buildSource(fetchedAt),
    };
  }

  private resolveFeed(idOrFeedId: string): IcsFeedConfig | undefined {
    const rawId = stripProviderPrefix(idOrFeedId, this.id);
    if (!rawId) return undefined;
    return (
      this.feeds.find((feed) => feed.id === rawId) ??
      this.feeds.find((feed) => feed.id.toLowerCase() === rawId.toLowerCase())
    );
  }

  private buildSource(
    fetchedAt = new Date().toISOString(),
  ): SourceAttribution {
    return {
      provider: this.id,
      attribution: this.attribution,
      fetchedAt,
    };
  }

  private async fetchFeedText(url: string): Promise<string> {
    if (!url.startsWith("http://") && !url.startsWith("https://")) {
      throw new Error(
        `Unsafe ICS feed URL: only http:// and https:// URLs are allowed.`,
      );
    }

    // A feed URL may contain a private subscription token.
    const response = await this.fetchFn(url, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/calendar, text/plain;q=0.9, */*;q=0.1",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    }).catch(() => {
      throw new Error("ICS feed request failed");
    });

    if (!response.ok) {
      throw new Error(
        `ICS feed request failed: HTTP ${response.status}`,
      );
    }

    const contentLengthHeader = response.headers?.get?.("content-length");
    if (contentLengthHeader) {
      const contentLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_ICS_BYTES) {
        throw new Error(
          `ICS feed exceeds maximum allowed size of ${MAX_ICS_BYTES} bytes.`,
        );
      }
    }

    if (response.body && typeof response.body.getReader === "function") {
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let totalBytes = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        totalBytes += value.byteLength;
        if (totalBytes > MAX_ICS_BYTES) {
          await reader.cancel().catch(() => {});
          throw new Error(
            `ICS feed exceeds maximum allowed size of ${MAX_ICS_BYTES} bytes.`,
          );
        }
        chunks.push(value);
      }

      return Buffer.concat(chunks).toString("utf-8");
    }

    const text = await response.text();
    if (Buffer.byteLength(text, "utf-8") > MAX_ICS_BYTES) {
      throw new Error(
        `ICS feed exceeds maximum allowed size of ${MAX_ICS_BYTES} bytes.`,
      );
    }
    return text;
  }
}
