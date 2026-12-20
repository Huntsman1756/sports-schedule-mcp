import type {
  Competition,
  EventScore,
  ProviderResult,
  ScheduleStatus,
  SourceAttribution,
  Sport,
  SportEvent,
  SportsProviderAdapter,
  Team,
} from "../types.js";

const DEFAULT_BASE_URL = "https://api.football-data.org/v4";
const REQUEST_TIMEOUT_MS = 10_000;
const USER_AGENT =
  "sports-schedule-mcp/0.1.0 (+https://github.com/Huntsman1756/sports-schedule-mcp)";
const SEARCH_COMPETITION_CODES = ["PD", "CL", "PL"] as const;

interface FootballDataArea {
  id?: number;
  name?: string;
  code?: string;
}

interface FootballDataSeason {
  id?: number;
  startDate?: string;
  endDate?: string;
  currentMatchday?: number | null;
}

interface FootballDataCompetition {
  id: number;
  area?: FootballDataArea;
  name: string;
  code?: string;
  type?: string;
  currentSeason?: FootballDataSeason;
}

interface FootballDataCompetitionsResponse {
  competitions?: FootballDataCompetition[];
}

interface FootballDataTeam {
  id: number;
  name: string;
  shortName?: string;
  tla?: string;
  venue?: string;
  area?: FootballDataArea;
}

interface FootballDataTeamsResponse {
  teams?: FootballDataTeam[];
}

interface FootballDataMatchTeam {
  id?: number | null;
  name?: string | null;
  shortName?: string | null;
  tla?: string | null;
}

interface FootballDataScoreLine {
  home?: number | null;
  away?: number | null;
}

interface FootballDataMatch {
  id: number;
  utcDate?: string;
  status?: string;
  matchday?: number | null;
  stage?: string | null;
  group?: string | null;
  venue?: string | null;
  competition?: FootballDataCompetition;
  season?: FootballDataSeason;
  homeTeam?: FootballDataMatchTeam;
  awayTeam?: FootballDataMatchTeam;
  score?: {
    winner?: string | null;
    duration?: string | null;
    fullTime?: FootballDataScoreLine;
  };
}

interface FootballDataMatchesResponse {
  competition?: FootballDataCompetition;
  matches?: FootballDataMatch[];
}

interface FootballDataSingleMatchResponse extends FootballDataMatch {
  match?: FootballDataMatch;
}

export interface FootballDataAdapterOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

/**
 * Classifies a football-data.org match status into sports-schedule-mcp's explicit
 * ScheduleStatus with a human-readable explanation.
 */
export function classifyFootballDataStatus(
  status: string | undefined,
  utcDate: string | undefined,
): { scheduleStatus: ScheduleStatus; reason: string } {
  const normalized = status?.trim().toUpperCase();

  switch (normalized) {
    case "TIMED":
      return {
        scheduleStatus: "confirmed",
        reason:
          "Exact kickoff date and time confirmed (football-data.org TIMED status).",
      };
    case "SCHEDULED":
      return {
        scheduleStatus: "provisional",
        reason:
          "Matchday scheduled but exact kickoff time is not yet confirmed (football-data.org SCHEDULED status).",
      };
    case "POSTPONED":
      return {
        scheduleStatus: "postponed",
        reason: "Match has been postponed (football-data.org POSTPONED status).",
      };
    case "CANCELLED":
      return {
        scheduleStatus: "cancelled",
        reason: "Match has been cancelled (football-data.org CANCELLED status).",
      };
    case "FINISHED":
      return {
        scheduleStatus: "finished",
        reason: "Match has finished (football-data.org FINISHED status).",
      };
    case "IN_PLAY":
    case "PAUSED":
    case "LIVE":
      return {
        scheduleStatus: "live",
        reason: `Match is currently live (football-data.org ${normalized} status).`,
      };
    default: {
      const dateHint = utcDate ? ` Date reference: ${utcDate}.` : "";
      return {
        scheduleStatus: "tbd",
        reason: normalized
          ? `Kickoff status is ${normalized} (football-data.org).${dateHint}`
          : `Kickoff date and time are not yet determined.${dateHint}`,
      };
    }
  }
}

function stripProviderPrefix(id: string, providerId: string): string {
  const trimmed = id.trim();
  const prefix = `${providerId}:`;
  const raw = trimmed.startsWith(prefix)
    ? trimmed.slice(prefix.length)
    : trimmed;
  if (!raw) {
    throw new Error(`Invalid ${providerId} identifier: "${id}".`);
  }
  return raw;
}

function formatSeason(season?: FootballDataSeason): string | undefined {
  if (!season?.startDate) return undefined;
  const startYear = season.startDate.slice(0, 4);
  const endYear = season.endDate?.slice(0, 4);
  if (endYear && endYear !== startYear) {
    return `${startYear}/${endYear}`;
  }
  return startYear;
}

function normalizeForSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

function isProvisionalMidnightUtc(
  status: string | undefined,
  utcDate: string | undefined,
): boolean {
  return (
    status?.trim().toUpperCase() === "SCHEDULED" &&
    Boolean(utcDate && /T00:00:00(?:\.0+)?Z$/i.test(utcDate))
  );
}

function extractDateOnly(utcDate: string | undefined): string | null {
  if (!utcDate || !/^\d{4}-\d{2}-\d{2}/.test(utcDate)) {
    return null;
  }
  return utcDate.slice(0, 10);
}

function formatRound(match: FootballDataMatch): string | undefined {
  if (match.matchday !== undefined && match.matchday !== null) {
    return `Matchday ${match.matchday}`;
  }
  if (match.stage) {
    return match.group ? `${match.stage} (${match.group})` : match.stage;
  }
  return undefined;
}

function parseMatchdayParam(round: string | undefined): string | undefined {
  if (!round) return undefined;
  const trimmed = round.trim();
  if (!trimmed) return undefined;
  const numericMatch = trimmed.match(
    /^(?:matchday|jornada|round|md)?\s*(\d+)$/i,
  );
  return numericMatch ? numericMatch[1] : undefined;
}

function mapScore(
  score?: FootballDataMatch["score"],
): EventScore | undefined {
  const fullTime = score?.fullTime;
  if (!fullTime) return undefined;
  if (fullTime.home === null && fullTime.away === null) return undefined;
  if (fullTime.home === undefined && fullTime.away === undefined) {
    return undefined;
  }
  return {
    home: fullTime.home ?? null,
    away: fullTime.away ?? null,
  };
}

/**
 * SportsProviderAdapter implementation for the Football-Data.org v4 API.
 * Uses BYOK authentication via X-Auth-Token and never hardcodes credentials.
 */
export class FootballDataAdapter implements SportsProviderAdapter {
  readonly id = "football-data";
  readonly displayName = "Football-Data.org";
  readonly attribution =
    "Football data provided by the Football-Data.org API (https://www.football-data.org)";
  readonly supportedSports = ["football"] as const;

  private readonly apiKey?: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: FootballDataAdapterOptions) {
    this.apiKey = options?.apiKey;
    this.baseUrl = (options?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.apiKey.trim().length > 0);
  }

  async listCompetitions(
    sport?: Sport,
  ): Promise<ProviderResult<Competition[]>> {
    const source = this.buildSource(`${this.baseUrl}/competitions`);
    if (sport && sport !== "football") {
      return { data: [], source };
    }

    const { payload, url } = await this.requestJson<FootballDataCompetitionsResponse>(
      "/competitions",
    );
    const competitions: Competition[] = (payload.competitions ?? []).map((c) => ({
      id: `${this.id}:${c.code ?? c.id}`,
      code: c.code,
      name: c.name,
      sport: "football",
      country: c.area?.name,
      season: formatSeason(c.currentSeason),
      provider: this.id,
    }));

    return {
      data: competitions,
      source: this.buildSource(url),
    };
  }

  async searchTeams(
    query: string,
    sport?: Sport,
  ): Promise<ProviderResult<Team[]>> {
    const source = this.buildSource(`${this.baseUrl}/competitions`);
    if (sport && sport !== "football") {
      return { data: [], source };
    }

    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      return { data: [], source };
    }
    const normalizedQuery = normalizeForSearch(trimmedQuery);

    const results = await Promise.allSettled(
      SEARCH_COMPETITION_CODES.map((code) =>
        this.requestJson<FootballDataTeamsResponse>(
          `/competitions/${encodeURIComponent(code)}/teams`,
        ),
      ),
    );

    const teamsById = new Map<number, Team>();
    const warnings: string[] = [];
    let successCount = 0;
    let firstError: unknown;

    results.forEach((result, index) => {
      const code = SEARCH_COMPETITION_CODES[index];
      if (result.status === "rejected") {
        if (firstError === undefined) firstError = result.reason;
        const msg =
          result.reason instanceof Error
            ? result.reason.message
            : String(result.reason);
        warnings.push(
          `Could not fetch teams from competition ${code}: ${msg}`,
        );
        return;
      }

      successCount += 1;
      for (const rawTeam of result.value.payload.teams ?? []) {
        if (teamsById.has(rawTeam.id)) continue;

        const candidates = [rawTeam.name, rawTeam.shortName, rawTeam.tla].filter(
          (value): value is string => Boolean(value),
        );
        const matches = candidates.some((candidate) =>
          normalizeForSearch(candidate).includes(normalizedQuery),
        );
        if (!matches) continue;

        teamsById.set(rawTeam.id, {
          id: `${this.id}:${rawTeam.id}`,
          name: rawTeam.name,
          shortName: rawTeam.shortName,
          tla: rawTeam.tla,
          sport: "football",
          country: rawTeam.area?.name,
          venue: rawTeam.venue,
          provider: this.id,
        });
      }
    });

    if (successCount === 0 && firstError !== undefined) {
      throw firstError instanceof Error
        ? firstError
        : new Error(String(firstError));
    }

    return {
      data: Array.from(teamsById.values()),
      source,
      ...(warnings.length > 0 ? { warnings } : {}),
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
    if (options?.sport && options.sport !== "football") {
      return {
        data: [],
        source: this.buildSource(`${this.baseUrl}/teams`),
      };
    }

    const rawId = stripProviderPrefix(teamId, this.id);
    const { payload, url } = await this.requestJson<FootballDataMatchesResponse>(
      `/teams/${encodeURIComponent(rawId)}/matches`,
      {
        dateFrom: options?.fromDate,
        dateTo: options?.toDate,
      },
    );

    const fetchedAt = new Date().toISOString();
    let events = (payload.matches ?? []).map((match) =>
      this.mapMatchToEvent(match, payload.competition, fetchedAt),
    );
    if (options?.limit !== undefined && options.limit > 0) {
      events = events.slice(0, options.limit);
    }

    return {
      data: events,
      source: this.buildSource(url, fetchedAt),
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
    if (options?.sport && options.sport !== "football") {
      return {
        data: [],
        source: this.buildSource(`${this.baseUrl}/competitions`),
      };
    }

    const rawId = stripProviderPrefix(competitionId, this.id);
    const matchday = parseMatchdayParam(options?.round);
    const warnings: string[] = [];
    if (options?.round && !matchday) {
      warnings.push(
        `Football-Data.org competition schedule only filters numeric matchdays; ignoring non-numeric round "${options.round}".`,
      );
    }

    const { payload, url } = await this.requestJson<FootballDataMatchesResponse>(
      `/competitions/${encodeURIComponent(rawId)}/matches`,
      {
        matchday,
        dateFrom: options?.fromDate,
        dateTo: options?.toDate,
      },
    );

    const fetchedAt = new Date().toISOString();
    let events = (payload.matches ?? []).map((match) =>
      this.mapMatchToEvent(match, payload.competition, fetchedAt),
    );
    if (options?.limit !== undefined && options.limit > 0) {
      events = events.slice(0, options.limit);
    }

    return {
      data: events,
      source: this.buildSource(url, fetchedAt),
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  async getEventDetails(
    eventId: string,
  ): Promise<ProviderResult<SportEvent | null>> {
    const rawId = stripProviderPrefix(eventId, this.id);
    const response = await this.requestJson<FootballDataSingleMatchResponse>(
      `/matches/${encodeURIComponent(rawId)}`,
      undefined,
      { allowNotFound: true },
    );

    if (response.notFound) {
      return {
        data: null,
        source: this.buildSource(response.url),
      };
    }

    const fetchedAt = new Date().toISOString();
    const match = response.payload.match ?? response.payload;
    return {
      data: this.mapMatchToEvent(match, match.competition, fetchedAt),
      source: this.buildSource(response.url, fetchedAt),
    };
  }

  private buildSource(
    sourceUrl: string,
    fetchedAt = new Date().toISOString(),
  ): SourceAttribution {
    return {
      provider: this.id,
      attribution: this.attribution,
      sourceUrl,
      fetchedAt,
    };
  }

  private mapMatchToEvent(
    match: FootballDataMatch,
    fallbackCompetition: FootballDataCompetition | undefined,
    fetchedAt: string,
  ): SportEvent {
    const competition = match.competition ?? fallbackCompetition;
    const { scheduleStatus, reason } = classifyFootballDataStatus(
      match.status,
      match.utcDate,
    );
    const provisionalMidnight = isProvisionalMidnightUtc(
      match.status,
      match.utcDate,
    );
    const startTimeUtc = provisionalMidnight ? null : (match.utcDate ?? null);
    const date = extractDateOnly(match.utcDate);
    const score = mapScore(match.score);

    return {
      id: `${this.id}:${match.id}`,
      sport: "football",
      competition: {
        id: competition?.code
          ? `${this.id}:${competition.code}`
          : competition?.id !== undefined
            ? `${this.id}:${competition.id}`
            : `${this.id}:unknown`,
        code: competition?.code,
        name: competition?.name ?? "Unknown Competition",
      },
      season: formatSeason(match.season),
      round: formatRound(match),
      homeTeam: {
        id:
          match.homeTeam?.id !== undefined && match.homeTeam?.id !== null
            ? `${this.id}:${match.homeTeam.id}`
            : undefined,
        name: match.homeTeam?.name ?? match.homeTeam?.shortName ?? "TBD",
      },
      awayTeam: {
        id:
          match.awayTeam?.id !== undefined && match.awayTeam?.id !== null
            ? `${this.id}:${match.awayTeam.id}`
            : undefined,
        name: match.awayTeam?.name ?? match.awayTeam?.shortName ?? "TBD",
      },
      startTimeUtc,
      date,
      scheduleStatus,
      scheduleStatusReason: reason,
      venue: match.venue ?? undefined,
      ...(score ? { score } : {}),
      source: this.buildSource(`${this.baseUrl}/matches/${match.id}`, fetchedAt),
    };
  }

  private async requestJson<T>(
    path: string,
    queryParams?: Record<string, string | undefined>,
    options?: { allowNotFound?: boolean },
  ): Promise<{ payload: T; url: string; notFound?: boolean }> {
    if (!this.isConfigured()) {
      throw new Error(
        "Football-Data.org API key is not configured. Set FOOTBALL_DATA_API_KEY or providers.footballData.apiKey.",
      );
    }

    const url = new URL(`${this.baseUrl}${path}`);
    if (queryParams) {
      for (const [key, value] of Object.entries(queryParams)) {
        if (value !== undefined && value.trim() !== "") {
          url.searchParams.set(key, value.trim());
        }
      }
    }

    const urlString = url.toString();
    const response = await this.fetchFn(urlString, {
      method: "GET",
      headers: {
        "X-Auth-Token": this.apiKey!.trim(),
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (response.status === 429) {
      const retryAfter = response.headers.get("Retry-After");
      const retryHint = retryAfter ? ` Retry after ${retryAfter}s.` : "";
      throw new Error(
        `Football-Data.org rate limit exceeded (HTTP 429).${retryHint} Free tier allows up to 10 requests per minute.`,
      );
    }

    if (options?.allowNotFound && response.status === 404) {
      return { payload: {} as T, url: urlString, notFound: true };
    }

    if (!response.ok) {
      let detail = "";
      try {
        const body = (await response.json()) as { message?: string };
        if (body?.message) {
          detail = ` - ${body.message}`;
        }
      } catch {
        // Ignore non-JSON error payloads
      }
      throw new Error(
        `Football-Data.org API error: HTTP ${response.status} ${response.statusText}${detail}`,
      );
    }

    const payload = (await response.json()) as T;
    return { payload, url: urlString };
  }
}
