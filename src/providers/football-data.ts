import { matchesTeamQuery } from "../aliases.js";
import type {
  Competition,
  CompetitionStandings,
  EventLineups,
  EventScore,
  MatchPhase,
  PeriodScore,
  ProviderResult,
  ScheduleStatus,
  SourceAttribution,
  Sport,
  SportEvent,
  SportsProviderAdapter,
  StandingRow,
  StandingTable,
  Team,
  TeamLineup,
} from "../types.js";

const DEFAULT_BASE_URL = "https://api.football-data.org/v4";
const REQUEST_TIMEOUT_MS = 10_000;
const USER_AGENT =
  "sports-schedule-mcp/0.8.1 (+https://github.com/Huntsman1756/sports-schedule-mcp)";
const PRIMARY_SEARCH_COMPETITION_CODES = ["PD", "CL", "PL", "SA", "BL1"] as const;
const SECONDARY_SEARCH_COMPETITION_CODES = [
  "FL1",
  "DED",
  "PPL",
  "ELC",
  "BSA",
] as const;
const COMPETITION_TEAMS_CACHE_TTL_MS = 6 * 60 * 60 * 1000;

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

interface FootballDataPlayer {
  id?: number | null;
  name?: string | null;
  position?: string | null;
  shirtNumber?: number | null;
}

interface FootballDataCoach {
  id?: number | null;
  name?: string | null;
  nationality?: string | null;
}

interface FootballDataMatchTeam {
  id?: number | null;
  name?: string | null;
  shortName?: string | null;
  tla?: string | null;
  formation?: string | null;
  coach?: FootballDataCoach | null;
  lineup?: FootballDataPlayer[] | null;
  bench?: FootballDataPlayer[] | null;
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
    halfTime?: FootballDataScoreLine | null;
    fullTime?: FootballDataScoreLine | null;
    extraTime?: FootballDataScoreLine | null;
    penalties?: FootballDataScoreLine | null;
  };
}

interface FootballDataStandingTeam {
  id?: number | null;
  name?: string | null;
  shortName?: string | null;
  tla?: string | null;
}

interface FootballDataStandingRow {
  position: number;
  team?: FootballDataStandingTeam | null;
  playedGames: number;
  won: number;
  draw: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  form?: string | null;
}

interface FootballDataStandingTable {
  stage?: string | null;
  type?: string | null;
  group?: string | null;
  table?: FootballDataStandingRow[];
}

interface FootballDataStandingsResponse {
  competition?: FootballDataCompetition;
  season?: FootballDataSeason;
  standings?: FootballDataStandingTable[];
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

/**
 * Classifies a football-data.org match status and score metadata into
 * sports-schedule-mcp's coarse-grained MatchPhase.
 */
export function classifyFootballDataMatchPhase(
  status: string | undefined,
  score?: {
    duration?: string | null;
    extraTime?: { home?: number | null; away?: number | null } | null;
    penalties?: { home?: number | null; away?: number | null } | null;
  },
): MatchPhase {
  const normalized = status?.trim().toUpperCase();

  switch (normalized) {
    case "TIMED":
    case "SCHEDULED":
      return "pre_match";
    case "PAUSED":
      return "halftime";
    case "IN_PLAY":
    case "LIVE": {
      const duration = score?.duration?.trim().toUpperCase();
      if (
        duration === "PENALTY_SHOOTOUT" ||
        score?.penalties?.home != null ||
        score?.penalties?.away != null
      ) {
        return "penalties";
      }
      if (
        duration === "EXTRA_TIME" ||
        score?.extraTime?.home != null ||
        score?.extraTime?.away != null
      ) {
        return "extra_time";
      }
      return "in_play";
    }
    case "FINISHED":
      return "finished";
    case "POSTPONED":
      return "postponed";
    case "CANCELLED":
      return "cancelled";
    default:
      return "unknown";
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

function toPeriodScore(
  line?: FootballDataScoreLine | null,
): PeriodScore | undefined {
  if (!line) return undefined;
  if (line.home == null && line.away == null) return undefined;
  return {
    home: line.home ?? null,
    away: line.away ?? null,
  };
}

function mapScore(
  score?: FootballDataMatch["score"],
): EventScore | undefined {
  if (!score) return undefined;
  const halfTime = toPeriodScore(score.halfTime);
  const fullTime = toPeriodScore(score.fullTime);
  const extraTime = toPeriodScore(score.extraTime);
  const penalties = toPeriodScore(score.penalties);

  if (!halfTime && !fullTime && !extraTime && !penalties) {
    return undefined;
  }

  return {
    home: fullTime?.home ?? halfTime?.home ?? null,
    away: fullTime?.away ?? halfTime?.away ?? null,
    ...(halfTime ? { halfTime } : {}),
    ...(fullTime ? { fullTime } : {}),
    ...(extraTime ? { extraTime } : {}),
    ...(penalties ? { penalties } : {}),
  };
}

function mapTeamLineup(
  team?: FootballDataMatchTeam | null,
): TeamLineup | undefined {
  if (!Array.isArray(team?.lineup) || team.lineup.length === 0) {
    return undefined;
  }
  const starters = team.lineup
    .map((player) => player?.name?.trim())
    .filter((name): name is string => Boolean(name));
  if (starters.length === 0) {
    return undefined;
  }

  const substitutes = Array.isArray(team.bench)
    ? team.bench
        .map((player) => player?.name?.trim())
        .filter((name): name is string => Boolean(name))
    : [];

  const formation = team.formation?.trim() || undefined;
  const coach = team.coach?.name?.trim() || undefined;

  return {
    ...(formation ? { formation } : {}),
    ...(coach ? { coach } : {}),
    starters,
    ...(substitutes.length > 0 ? { substitutes } : {}),
  };
}

function mapLineups(match: FootballDataMatch): EventLineups | undefined {
  const home = mapTeamLineup(match.homeTeam);
  const away = mapTeamLineup(match.awayTeam);
  if (!home && !away) {
    return undefined;
  }
  return {
    confirmed: true,
    ...(home ? { home } : {}),
    ...(away ? { away } : {}),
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
  private readonly competitionTeamsCache = new Map<
    string,
    { teams: FootballDataTeam[]; expiresAt: number }
  >();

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

    const teamsById = new Map<number, Team>();
    const warnings: string[] = [];

    const primary = await this.searchCompetitionBatch(
      PRIMARY_SEARCH_COMPETITION_CODES,
      trimmedQuery,
      teamsById,
      warnings,
    );

    if (primary.successCount === 0 && primary.firstError !== undefined) {
      throw primary.firstError instanceof Error
        ? primary.firstError
        : new Error(String(primary.firstError));
    }

    if (teamsById.size === 0) {
      await this.searchCompetitionBatch(
        SECONDARY_SEARCH_COMPETITION_CODES,
        trimmedQuery,
        teamsById,
        warnings,
      );
    }

    return {
      data: Array.from(teamsById.values()),
      source,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  private async getCompetitionTeams(code: string): Promise<FootballDataTeam[]> {
    const now = Date.now();
    const cached = this.competitionTeamsCache.get(code);
    if (cached && cached.expiresAt > now) {
      return cached.teams;
    }

    const { payload } = await this.requestJson<FootballDataTeamsResponse>(
      `/competitions/${encodeURIComponent(code)}/teams`,
    );
    const teams = payload.teams ?? [];
    this.competitionTeamsCache.set(code, {
      teams,
      expiresAt: now + COMPETITION_TEAMS_CACHE_TTL_MS,
    });
    return teams;
  }

  private async searchCompetitionBatch(
    codes: readonly string[],
    query: string,
    teamsById: Map<number, Team>,
    warnings: string[],
  ): Promise<{ successCount: number; firstError: unknown }> {
    const results = await Promise.allSettled(
      codes.map((code) => this.getCompetitionTeams(code)),
    );

    let successCount = 0;
    let firstError: unknown;

    results.forEach((result, index) => {
      const code = codes[index];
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
      for (const rawTeam of result.value) {
        if (teamsById.has(rawTeam.id)) continue;
        if (!matchesTeamQuery(rawTeam, query)) continue;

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

    return { successCount, firstError };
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

  async getCompetitionStandings(
    competitionId: string,
    options?: {
      sport?: Sport;
      season?: string;
    },
  ): Promise<ProviderResult<CompetitionStandings | null>> {
    if (options?.sport && options.sport !== "football") {
      return {
        data: null,
        source: this.buildSource(`${this.baseUrl}/competitions`),
      };
    }

    const rawId = stripProviderPrefix(competitionId, this.id);
    const response = await this.requestJson<FootballDataStandingsResponse>(
      `/competitions/${encodeURIComponent(rawId)}/standings`,
      {
        season: options?.season,
      },
      { allowNotFound: true },
    );

    if (response.notFound) {
      return {
        data: null,
        source: this.buildSource(response.url),
      };
    }

    const fetchedAt = new Date().toISOString();
    const source = this.buildSource(response.url, fetchedAt);
    const rawStandings = response.payload.standings ?? [];
    const totalTables = rawStandings.filter(
      (table) => table.type?.trim().toUpperCase() === "TOTAL",
    );
    const selectedStandings =
      totalTables.length > 0 ? totalTables : rawStandings;

    const tables: StandingTable[] = selectedStandings.map((table) => ({
      ...(table.stage ? { stage: table.stage } : {}),
      ...(table.type ? { type: table.type } : {}),
      ...(table.group ? { group: table.group } : {}),
      rows: (table.table ?? []).map(
        (row): StandingRow => ({
          position: row.position,
          team: {
            ...(row.team?.id !== undefined && row.team?.id !== null
              ? { id: `${this.id}:${row.team.id}` }
              : {}),
            name: row.team?.name ?? row.team?.shortName ?? "Unknown Team",
            ...(row.team?.shortName ? { shortName: row.team.shortName } : {}),
            ...(row.team?.tla ? { tla: row.team.tla } : {}),
          },
          played: row.playedGames,
          won: row.won,
          drawn: row.draw,
          lost: row.lost,
          goalsFor: row.goalsFor,
          goalsAgainst: row.goalsAgainst,
          goalDifference: row.goalDifference,
          points: row.points,
          ...(row.form ? { form: row.form } : {}),
        }),
      ),
    }));

    const comp = response.payload.competition;
    const season = formatSeason(response.payload.season) ?? options?.season;

    return {
      data: {
        competition: {
          id: comp?.code
            ? `${this.id}:${comp.code}`
            : comp?.id !== undefined
              ? `${this.id}:${comp.id}`
              : `${this.id}:${rawId}`,
          ...(comp?.code ? { code: comp.code } : {}),
          name: comp?.name ?? rawId,
        },
        ...(season ? { season } : {}),
        tables,
        source,
      },
      source,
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
    const matchPhase = classifyFootballDataMatchPhase(match.status, match.score);
    const score = mapScore(match.score);
    const lineups = mapLineups(match);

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
      matchPhase,
      venue: match.venue ?? undefined,
      ...(score ? { score } : {}),
      ...(lineups ? { lineups } : {}),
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
