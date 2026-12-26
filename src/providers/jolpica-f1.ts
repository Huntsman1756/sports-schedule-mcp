import type {
  Competition,
  CompetitionStandings,
  ProviderResult,
  ScheduleStatus,
  MatchPhase,
  SourceAttribution,
  Sport,
  SportEvent,
  SportsProviderAdapter,
  StandingRow,
  StandingTable,
  Team,
} from "../types.js";

const DEFAULT_BASE_URL = "https://api.jolpi.ca/ergast/f1";
const PROVIDER_ID = "jolpica-f1";
const PROVIDER_DISPLAY_NAME = "Jolpica-F1";
const PROVIDER_ATTRIBUTION =
  "Formula 1 data provided by Jolpica-F1 API (https://api.jolpi.ca)";
const REQUEST_TIMEOUT_MS = 10_000;
const USER_AGENT =
  "sports-schedule-mcp/0.7.0 (+https://github.com/Huntsman1756/sports-schedule-mcp)";

const F1_COMPETITION = {
  id: `${PROVIDER_ID}:F1`,
  code: "F1",
  name: "Formula 1 World Championship",
} as const;

interface JolpicaConstructor {
  constructorId: string;
  name: string;
  nationality?: string;
}

interface JolpicaConstructorsResponse {
  MRData?: {
    ConstructorTable?: {
      season?: string;
      Constructors?: JolpicaConstructor[];
    };
  };
}

interface JolpicaCircuit {
  circuitId?: string;
  circuitName?: string;
  Location?: {
    locality?: string;
    country?: string;
  };
}

interface JolpicaRace {
  season: string;
  round: string;
  raceName: string;
  Circuit?: JolpicaCircuit;
  date?: string;
  time?: string;
}

interface JolpicaRacesResponse {
  MRData?: {
    RaceTable?: {
      season?: string;
      round?: string;
      Races?: JolpicaRace[];
    };
  };
}

interface JolpicaDriver {
  driverId?: string;
  code?: string;
  givenName?: string;
  familyName?: string;
  nationality?: string;
}

interface JolpicaDriverStanding {
  position?: string;
  positionText?: string;
  points?: string;
  wins?: string;
  Driver?: JolpicaDriver;
  Constructors?: JolpicaConstructor[];
}

interface JolpicaConstructorStanding {
  position?: string;
  positionText?: string;
  points?: string;
  wins?: string;
  Constructor?: JolpicaConstructor;
}

interface JolpicaStandingsList {
  season?: string;
  round?: string;
  DriverStandings?: JolpicaDriverStanding[];
  ConstructorStandings?: JolpicaConstructorStanding[];
}

interface JolpicaStandingsResponse {
  MRData?: {
    StandingsTable?: {
      season?: string;
      StandingsLists?: JolpicaStandingsList[];
    };
  };
}

export interface JolpicaF1AdapterOptions {
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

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

function resolveSeasonFromCompetitionId(
  competitionId: string,
): { valid: true; season: string } | { valid: false } {
  const rawId = stripProviderPrefix(competitionId, PROVIDER_ID).trim();
  if (!rawId) {
    return { valid: false };
  }
  const lower = rawId.toLowerCase();
  if (lower === "f1" || lower === "current") {
    return { valid: true, season: "current" };
  }
  if (/^\d{4}$/.test(rawId)) {
    return { valid: true, season: rawId };
  }
  return { valid: false };
}

function parseNumber(value: string | undefined, fallback = 0): number {
  if (!value) return fallback;
  const parsed = Number.parseFloat(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function parseInteger(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
}

/**
 * SportsProviderAdapter implementation for the Jolpica-F1 (Ergast-compatible) API.
 * Open-source and keyless; requires no API credentials.
 */
export class JolpicaF1Adapter implements SportsProviderAdapter {
  readonly id = PROVIDER_ID;
  readonly displayName = PROVIDER_DISPLAY_NAME;
  readonly attribution = PROVIDER_ATTRIBUTION;
  readonly supportedSports = ["f1"] as const;

  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: JolpicaF1AdapterOptions) {
    this.baseUrl = (options?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return true;
  }

  async listCompetitions(
    sport?: Sport,
  ): Promise<ProviderResult<Competition[]>> {
    const source = this.buildSource(`${this.baseUrl}/current.json`);
    if (sport && sport !== "f1") {
      return { data: [], source };
    }

    return {
      data: [
        {
          id: F1_COMPETITION.id,
          code: F1_COMPETITION.code,
          name: F1_COMPETITION.name,
          sport: "f1",
          country: "World",
          provider: this.id,
        },
      ],
      source,
    };
  }

  async searchTeams(
    query: string,
    sport?: Sport,
  ): Promise<ProviderResult<Team[]>> {
    const fallbackSource = this.buildSource(
      `${this.baseUrl}/current/constructors.json`,
    );
    if (sport && sport !== "f1") {
      return { data: [], source: fallbackSource };
    }

    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      return { data: [], source: fallbackSource };
    }

    const normalizedQuery = normalizeForSearch(trimmedQuery);
    const { payload, url } =
      await this.requestJson<JolpicaConstructorsResponse>(
        "/current/constructors.json",
      );

    const constructors = payload.MRData?.ConstructorTable?.Constructors ?? [];
    const teams: Team[] = constructors
      .filter((constructor) => {
        const candidates = [
          constructor.name,
          constructor.constructorId,
          constructor.nationality,
        ].filter((value): value is string => Boolean(value));

        return candidates.some((candidate) =>
          normalizeForSearch(candidate).includes(normalizedQuery),
        );
      })
      .map((constructor) => ({
        id: `${this.id}:${constructor.constructorId}`,
        name: constructor.name,
        sport: "f1",
        ...(constructor.nationality
          ? { country: constructor.nationality }
          : {}),
        provider: this.id,
      }));

    return {
      data: teams,
      source: this.buildSource(url),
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
    if (options?.sport && options.sport !== "f1") {
      return {
        data: [],
        source: this.buildSource(`${this.baseUrl}/current.json`),
      };
    }

    const rawId = stripProviderPrefix(teamId, this.id).trim();
    if (!rawId) {
      throw new Error(`Invalid ${this.id} identifier: "${teamId}".`);
    }

    // Every constructor races the full calendar, but an unprefixed ID may belong to another provider.
    const { payload, url } =
      await this.requestJson<JolpicaConstructorsResponse>(
        "/current/constructors.json",
      );
    const constructors = payload.MRData?.ConstructorTable?.Constructors ?? [];
    if (
      !constructors.some(
        ({ constructorId }) =>
          constructorId?.toLowerCase() === rawId.toLowerCase(),
      )
    ) {
      return { data: [], source: this.buildSource(url) };
    }

    return this.getCompetitionSchedule(F1_COMPETITION.id, options);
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
    if (options?.sport && options.sport !== "f1") {
      return {
        data: [],
        source: this.buildSource(`${this.baseUrl}/current.json`),
      };
    }

    const resolved = resolveSeasonFromCompetitionId(competitionId);
    if (!resolved.valid) {
      return {
        data: [],
        source: this.buildSource(`${this.baseUrl}/current.json`),
      };
    }

    const trimmedRound = options?.round?.trim();
    const isNumericRound = Boolean(trimmedRound && /^\d+$/.test(trimmedRound));
    const warnings: string[] = [];
    if (trimmedRound && !isNumericRound) {
      warnings.push(
        `Jolpica-F1 competition schedule only filters numeric rounds; ignoring non-numeric round "${options?.round}".`,
      );
    }

    const path = isNumericRound
      ? `/${resolved.season}/${trimmedRound}.json`
      : `/${resolved.season}.json`;

    const { payload, url } = await this.requestJson<JolpicaRacesResponse>(path);
    const fetchedAt = new Date().toISOString();
    const source = this.buildSource(url, fetchedAt);

    let events = (payload.MRData?.RaceTable?.Races ?? []).map((race) =>
      this.mapRaceToEvent(race, url, fetchedAt),
    );

    if (options?.fromDate) {
      events = events.filter(
        (event) => event.date !== null && event.date >= options.fromDate!,
      );
    }
    if (options?.toDate) {
      events = events.filter(
        (event) => event.date !== null && event.date <= options.toDate!,
      );
    }
    if (options?.limit !== undefined && options.limit > 0) {
      events = events.slice(0, options.limit);
    }

    return {
      data: events,
      source,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  async getEventDetails(
    eventId: string,
  ): Promise<ProviderResult<SportEvent | null>> {
    const rawId = stripProviderPrefix(eventId, this.id).trim();
    const match = rawId.match(/^(\d{4}|current)-(\d+)$/i);
    if (!match) {
      return {
        data: null,
        source: this.buildSource(`${this.baseUrl}/current.json`),
      };
    }

    const season = match[1].toLowerCase();
    const round = match[2];
    const response = await this.requestJson<JolpicaRacesResponse>(
      `/${season}/${round}.json`,
      { allowNotFound: true },
    );

    const fetchedAt = new Date().toISOString();
    const source = this.buildSource(response.url, fetchedAt);
    if (response.notFound) {
      return { data: null, source };
    }

    const races = response.payload.MRData?.RaceTable?.Races ?? [];
    if (races.length === 0) {
      return { data: null, source };
    }

    return {
      data: this.mapRaceToEvent(races[0], response.url, fetchedAt),
      source,
    };
  }

  async getCompetitionStandings(
    competitionId: string,
    options?: {
      sport?: Sport;
      season?: string;
    },
  ): Promise<ProviderResult<CompetitionStandings | null>> {
    const fallbackSource = this.buildSource(
      `${this.baseUrl}/current/driverStandings.json`,
    );
    if (options?.sport && options.sport !== "f1") {
      return { data: null, source: fallbackSource };
    }

    const resolved = resolveSeasonFromCompetitionId(competitionId);
    if (!resolved.valid) {
      return { data: null, source: fallbackSource };
    }

    const season = options?.season?.trim() || resolved.season;
    const [driversResult, constructorsResult] = await Promise.allSettled([
      this.requestJson<JolpicaStandingsResponse>(
        `/${encodeURIComponent(season)}/driverStandings.json`,
        { allowNotFound: true },
      ),
      this.requestJson<JolpicaStandingsResponse>(
        `/${encodeURIComponent(season)}/constructorStandings.json`,
        { allowNotFound: true },
      ),
    ]);

    if (
      driversResult.status === "rejected" &&
      constructorsResult.status === "rejected"
    ) {
      const reason = driversResult.reason;
      throw reason instanceof Error ? reason : new Error(String(reason));
    }

    const warnings: string[] = [];
    const tables: StandingTable[] = [];
    let sourceUrl = `${this.baseUrl}/${encodeURIComponent(season)}/driverStandings.json`;
    let resolvedSeason: string | undefined =
      season !== "current" ? season : undefined;

    if (driversResult.status === "rejected") {
      const msg =
        driversResult.reason instanceof Error
          ? driversResult.reason.message
          : String(driversResult.reason);
      warnings.push(`Could not fetch F1 driver standings: ${msg}`);
    } else {
      sourceUrl = driversResult.value.url;
      if (!driversResult.value.notFound) {
        const list =
          driversResult.value.payload.MRData?.StandingsTable
            ?.StandingsLists?.[0];
        resolvedSeason =
          list?.season ??
          driversResult.value.payload.MRData?.StandingsTable?.season ??
          resolvedSeason;
        const driverRows = list?.DriverStandings ?? [];
        if (driverRows.length > 0) {
          tables.push({
            stage: "Drivers Championship",
            type: "DRIVERS",
            rows: driverRows.map(
              (entry, index): StandingRow => ({
                position: parseInteger(entry.position, index + 1),
                team: {
                  ...(entry.Driver?.driverId
                    ? { id: `${this.id}:${entry.Driver.driverId}` }
                    : {}),
                  name: `${entry.Driver?.givenName ?? ""} ${entry.Driver?.familyName ?? ""} (${entry.Constructors?.[0]?.name ?? ""})`.trim(),
                  ...(entry.Driver?.code ? { tla: entry.Driver.code } : {}),
                },
                played: 0,
                won: parseInteger(entry.wins, 0),
                drawn: 0,
                lost: 0,
                goalsFor: 0,
                goalsAgainst: 0,
                goalDifference: 0,
                points: parseNumber(entry.points, 0),
              }),
            ),
          });
        }
      }
    }

    if (constructorsResult.status === "rejected") {
      const msg =
        constructorsResult.reason instanceof Error
          ? constructorsResult.reason.message
          : String(constructorsResult.reason);
      warnings.push(`Could not fetch F1 constructor standings: ${msg}`);
    } else if (!constructorsResult.value.notFound) {
      if (driversResult.status === "rejected") {
        sourceUrl = constructorsResult.value.url;
      }
      const list =
        constructorsResult.value.payload.MRData?.StandingsTable
          ?.StandingsLists?.[0];
      resolvedSeason =
        resolvedSeason ??
        list?.season ??
        constructorsResult.value.payload.MRData?.StandingsTable?.season;
      const constructorRows = list?.ConstructorStandings ?? [];
      if (constructorRows.length > 0) {
        tables.push({
          stage: "Constructors Championship",
          type: "CONSTRUCTORS",
          rows: constructorRows.map(
            (entry, index): StandingRow => ({
              position: parseInteger(entry.position, index + 1),
              team: {
                ...(entry.Constructor?.constructorId
                  ? { id: `${this.id}:${entry.Constructor.constructorId}` }
                  : {}),
                name:
                  entry.Constructor?.name ??
                  entry.Constructor?.constructorId ??
                  "Unknown Constructor",
              },
              played: 0,
              won: parseInteger(entry.wins, 0),
              drawn: 0,
              lost: 0,
              goalsFor: 0,
              goalsAgainst: 0,
              goalDifference: 0,
              points: parseNumber(entry.points, 0),
            }),
          ),
        });
      }
    }

    const fetchedAt = new Date().toISOString();
    const source = this.buildSource(sourceUrl, fetchedAt);

    if (tables.length === 0) {
      return {
        data: null,
        source,
        ...(warnings.length > 0 ? { warnings } : {}),
      };
    }

    return {
      data: {
        competition: {
          id: F1_COMPETITION.id,
          code: F1_COMPETITION.code,
          name: F1_COMPETITION.name,
        },
        ...(resolvedSeason ? { season: resolvedSeason } : {}),
        tables,
        source,
      },
      source,
      ...(warnings.length > 0 ? { warnings } : {}),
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

  private mapRaceToEvent(
    race: JolpicaRace,
    sourceUrl: string,
    fetchedAt: string,
  ): SportEvent {
    const date = race.date?.trim() || null;
    const rawTime = race.time?.trim();
    const startTimeUtc =
      date && rawTime
        ? `${date}T${rawTime.endsWith("Z") ? rawTime : `${rawTime}Z`}`
        : null;

    let scheduleStatus: ScheduleStatus;
    let scheduleStatusReason: string;
    let matchPhase: MatchPhase;

    if (date && rawTime) {
      scheduleStatus = "confirmed";
      scheduleStatusReason =
        "Race date and start time published by Jolpica-F1.";
      matchPhase = "pre_match";
    } else if (date) {
      scheduleStatus = "provisional";
      scheduleStatusReason =
        "Race date listed without a confirmed start time.";
      matchPhase = "pre_match";
    } else {
      scheduleStatus = "tbd";
      scheduleStatusReason =
        "Race date and start time not yet published by Jolpica-F1.";
      matchPhase = "unknown";
    }

    const venueParts = [
      race.Circuit?.circuitName,
      race.Circuit?.Location?.locality,
      race.Circuit?.Location?.country,
    ].filter((part): part is string => Boolean(part && part.trim().length > 0));

    return {
      id: `${this.id}:${race.season}-${race.round}`,
      sport: "f1",
      competition: {
        id: F1_COMPETITION.id,
        code: F1_COMPETITION.code,
        name: F1_COMPETITION.name,
      },
      season: race.season,
      round: `Round ${race.round}`,
      homeTeam: {
        name: race.raceName,
      },
      awayTeam: {
        name: race.Circuit?.circuitName ?? "Formula 1",
      },
      startTimeUtc,
      date,
      scheduleStatus,
      scheduleStatusReason,
      matchPhase,
      ...(venueParts.length > 0 ? { venue: venueParts.join(", ") } : {}),
      source: this.buildSource(sourceUrl, fetchedAt),
    };
  }

  private async requestJson<T>(
    path: string,
    options?: { allowNotFound?: boolean },
  ): Promise<{ payload: T; url: string; notFound?: boolean }> {
    const urlString = `${this.baseUrl}${path}`;
    const response = await this.fetchFn(urlString, {
      method: "GET",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "application/json",
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (response.status === 429) {
      const retryAfter = response.headers.get("Retry-After");
      const retryHint = retryAfter ? ` Retry after ${retryAfter}s.` : "";
      throw new Error(
        `Jolpica-F1 rate limit exceeded (HTTP 429).${retryHint}`,
      );
    }

    if (options?.allowNotFound && response.status === 404) {
      return { payload: {} as T, url: urlString, notFound: true };
    }

    if (!response.ok) {
      throw new Error(
        `Jolpica-F1 API error: HTTP ${response.status} ${response.statusText}`,
      );
    }

    const payload = (await response.json()) as T;
    return { payload, url: urlString };
  }
}
