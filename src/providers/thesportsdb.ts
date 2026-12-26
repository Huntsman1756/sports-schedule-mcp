import { normalizeSearchText } from "../aliases.js";
import {
  SUPPORTED_SPORTS,
  type BroadcastInfo,
  type Competition,
  type CompetitionStandings,
  type EventScore,
  type MatchPhase,
  type ProviderResult,
  type ScheduleStatus,
  type SourceAttribution,
  type Sport,
  type SportEvent,
  type SportsProviderAdapter,
  type StandingRow,
  type Team,
} from "../types.js";

const DEFAULT_API_KEY = "123";
const DEFAULT_BASE_URL = "https://www.thesportsdb.com/api/v1/json";
const PROVIDER_ID = "thesportsdb";
const PROVIDER_DISPLAY_NAME = "TheSportsDB";
const PROVIDER_ATTRIBUTION =
  "Sports data provided by TheSportsDB (https://www.thesportsdb.com)";
const REQUEST_TIMEOUT_MS = 10_000;
const USER_AGENT =
  "sports-schedule-mcp/0.6.0 (+https://github.com/Huntsman1756/sports-schedule-mcp)";

const SPORT_TO_THESPORTSDB: Record<Sport, string> = {
  football: "Soccer",
  basketball: "Basketball",
  f1: "Motorsport",
  motogp: "Motorsport",
  tennis: "Tennis",
  cycling: "Cycling",
  handball: "Handball",
  american_football: "American Football",
  ice_hockey: "Ice Hockey",
  fighting: "Fighting",
  golf: "Golf",
  cricket: "Cricket",
  baseball: "Baseball",
  rugby: "Rugby",
};

const THESPORTSDB_TO_SPORT: Record<string, Sport> = {
  soccer: "football",
  football: "football",
  basketball: "basketball",
  motorsport: "f1",
  tennis: "tennis",
  cycling: "cycling",
  handball: "handball",
  "american football": "american_football",
  "ice hockey": "ice_hockey",
  fighting: "fighting",
  golf: "golf",
  cricket: "cricket",
  baseball: "baseball",
  rugby: "rugby",
};

/** Teams TheSportsDB only finds under a different name ("Athletic Club" returns a Brazilian club). */
const SEARCH_NAMES: Readonly<Record<string, string>> = {
  "athletic club": "Athletic Bilbao",
};

interface CuratedCompetitionEntry {
  rawId: string;
  code: string;
  name: string;
  sport: Sport;
  country: string;
}

const CURATED_COMPETITIONS: readonly CuratedCompetitionEntry[] = [
  {
    rawId: "4335",
    code: "PD",
    name: "LaLiga",
    sport: "football",
    country: "Spain",
  },
  {
    rawId: "4480",
    code: "CL",
    name: "UEFA Champions League",
    sport: "football",
    country: "Europe",
  },
  {
    rawId: "4481",
    code: "EL",
    name: "UEFA Europa League",
    sport: "football",
    country: "Europe",
  },
  {
    rawId: "5071",
    code: "ECL",
    name: "UEFA Conference League",
    sport: "football",
    country: "Europe",
  },
  {
    rawId: "4483",
    code: "CDR",
    name: "Copa del Rey",
    sport: "football",
    country: "Spain",
  },
  {
    rawId: "4328",
    code: "PL",
    name: "Premier League",
    sport: "football",
    country: "England",
  },
  {
    rawId: "4332",
    code: "SA",
    name: "Serie A",
    sport: "football",
    country: "Italy",
  },
  {
    rawId: "4331",
    code: "BL1",
    name: "Bundesliga",
    sport: "football",
    country: "Germany",
  },
  {
    rawId: "5106",
    code: "LIGAF",
    name: "Spanish Liga F",
    sport: "football",
    country: "Spain",
  },
  {
    rawId: "4387",
    code: "NBA",
    name: "NBA",
    sport: "basketball",
    country: "USA",
  },
  {
    rawId: "4408",
    code: "ACB",
    name: "Liga ACB",
    sport: "basketball",
    country: "Spain",
  },
  {
    rawId: "4546",
    code: "EUROLEAGUE",
    name: "EuroLeague Basketball",
    sport: "basketball",
    country: "Europe",
  },
  {
    rawId: "4370",
    code: "F1",
    name: "Formula 1",
    sport: "f1",
    country: "International",
  },
  {
    rawId: "4407",
    code: "MOTOGP",
    name: "MotoGP",
    sport: "motogp",
    country: "World",
  },
  {
    rawId: "4464",
    code: "ATP",
    name: "ATP World Tour",
    sport: "tennis",
    country: "World",
  },
  {
    rawId: "4517",
    code: "WTA",
    name: "WTA Tour",
    sport: "tennis",
    country: "World",
  },
  {
    rawId: "4465",
    code: "UCI",
    name: "UCI World Tour",
    sport: "cycling",
    country: "World",
  },
  {
    rawId: "4534",
    code: "ASOBAL",
    name: "Spanish Liga ASOBAL",
    sport: "handball",
    country: "Spain",
  },
  {
    rawId: "4980",
    code: "EHFCL",
    name: "EHF Champions League",
    sport: "handball",
    country: "Europe",
  },
  {
    rawId: "4391",
    code: "NFL",
    name: "NFL",
    sport: "american_football",
    country: "USA",
  },
  {
    rawId: "4380",
    code: "NHL",
    name: "NHL",
    sport: "ice_hockey",
    country: "USA/Canada",
  },
  {
    rawId: "4443",
    code: "UFC",
    name: "UFC",
    sport: "fighting",
    country: "World",
  },
  {
    rawId: "4445",
    code: "BOXING",
    name: "Boxing",
    sport: "fighting",
    country: "World",
  },
  {
    rawId: "4425",
    code: "PGA",
    name: "PGA Tour",
    sport: "golf",
    country: "USA",
  },
  {
    rawId: "4460",
    code: "IPL",
    name: "Indian Premier League",
    sport: "cricket",
    country: "India",
  },
  {
    rawId: "4424",
    code: "MLB",
    name: "MLB",
    sport: "baseball",
    country: "USA",
  },
  {
    rawId: "4714",
    code: "6N",
    name: "Six Nations",
    sport: "rugby",
    country: "Europe",
  },
] as const;

const CODE_TO_LEAGUE_ID: Record<string, string> = Object.fromEntries(
  CURATED_COMPETITIONS.map((entry) => [entry.code.toUpperCase(), entry.rawId]),
);

const LEAGUE_ID_TO_CURATED: Record<string, CuratedCompetitionEntry> =
  Object.fromEntries(
    CURATED_COMPETITIONS.map((entry) => [entry.rawId, entry]),
  );

export interface TheSportsDbAdapterOptions {
  apiKey?: string;
  baseUrl?: string;
  fetchFn?: typeof fetch;
}

export interface TheSportsDbRawTeam {
  idTeam?: string | null;
  strTeam?: string | null;
  strTeamShort?: string | null;
  strTeamAlternate?: string | null;
  strSport?: string | null;
  strCountry?: string | null;
  strStadium?: string | null;
}

export interface TheSportsDbRawEvent {
  idEvent?: string | null;
  idLeague?: string | null;
  strLeague?: string | null;
  strSport?: string | null;
  strSeason?: string | null;
  intRound?: string | null;
  strEvent?: string | null;
  idHomeTeam?: string | null;
  strHomeTeam?: string | null;
  idAwayTeam?: string | null;
  strAwayTeam?: string | null;
  intHomeScore?: string | number | null;
  intAwayScore?: string | number | null;
  dateEvent?: string | null;
  strTime?: string | null;
  strTimestamp?: string | null;
  strStatus?: string | null;
  strPostponed?: string | null;
  strVenue?: string | null;
  strTVStation?: string | null;
}

interface TheSportsDbTeamsResponse {
  teams?: TheSportsDbRawTeam[] | null;
}

interface TheSportsDbEventsResponse {
  events?: TheSportsDbRawEvent[] | null;
}

export interface TheSportsDbRawTableRow {
  intRank?: string | number | null;
  idTeam?: string | null;
  strTeam?: string | null;
  intPlayed?: string | number | null;
  intWin?: string | number | null;
  intDraw?: string | number | null;
  intLoss?: string | number | null;
  intGoalsFor?: string | number | null;
  intGoalsAgainst?: string | number | null;
  intGoalDifference?: string | number | null;
  intPoints?: string | number | null;
  strForm?: string | null;
  strLeague?: string | null;
  strSeason?: string | null;
}

interface TheSportsDbTableResponse {
  table?: TheSportsDbRawTableRow[] | null;
}

export interface ClassifiedStatus {
  scheduleStatus: ScheduleStatus;
  scheduleStatusReason: string;
}

function cleanString(value: string | null | undefined): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function isPlaceholderTime(strTime: string | null | undefined): boolean {
  const cleaned = cleanString(strTime);
  if (!cleaned) return true;
  const upper = cleaned.toUpperCase();
  if (upper === "TBD") return true;
  if (
    cleaned === "00:00" ||
    cleaned === "00:00:00" ||
    cleaned.startsWith("00:00:00")
  ) {
    return true;
  }
  return false;
}

function hasUndefinedKickoffTime(rawEvent: TheSportsDbRawEvent): boolean {
  return (
    isPlaceholderTime(rawEvent.strTime) ||
    /\b(tbd|time\s+to\s+be\s+(defined|confirmed))\b/i.test(
      cleanString(rawEvent.strStatus) ?? "",
    )
  );
}

function isFlaggedPostponed(rawEvent: TheSportsDbRawEvent): boolean {
  return /^yes$/i.test(cleanString(rawEvent.strPostponed) ?? "");
}

export function classifyTheSportsDbStatus(
  rawEvent: TheSportsDbRawEvent,
): ClassifiedStatus {
  const statusText = cleanString(rawEvent.strStatus) ?? "";

  if (/postponed/i.test(statusText) || /\bpst\b/i.test(statusText)) {
    return {
      scheduleStatus: "postponed",
      scheduleStatusReason: "Event marked as postponed by TheSportsDB.",
    };
  }

  if (/cancell?ed/i.test(statusText) || /\bcanc\b/i.test(statusText)) {
    return {
      scheduleStatus: "cancelled",
      scheduleStatusReason: "Event marked as cancelled by TheSportsDB.",
    };
  }

  if (
    /match\s+finished/i.test(statusText) ||
    /\b(ft|aet|pen)\b/i.test(statusText)
  ) {
    return {
      scheduleStatus: "finished",
      scheduleStatusReason: "Event marked as finished by TheSportsDB.",
    };
  }

  if (/\b(1h|2h|ht|live)\b/i.test(statusText)) {
    return {
      scheduleStatus: "live",
      scheduleStatusReason:
        "Event is currently live according to TheSportsDB.",
    };
  }

  // Checked after finished/live: the flag can outlast a rescheduled match being played.
  if (isFlaggedPostponed(rawEvent)) {
    return {
      scheduleStatus: "postponed",
      scheduleStatusReason: "Event flagged as postponed by TheSportsDB.",
    };
  }

  const dateEvent = cleanString(rawEvent.dateEvent);
  if (!dateEvent) {
    return {
      scheduleStatus: "tbd",
      scheduleStatusReason: "Event date has not been published yet.",
    };
  }

  if (hasUndefinedKickoffTime(rawEvent)) {
    return {
      scheduleStatus: "provisional",
      scheduleStatusReason:
        "Date listed without a confirmed kickoff time (time to be defined or placeholder).",
    };
  }

  return {
    scheduleStatus: "confirmed",
    scheduleStatusReason: "Kickoff date and time published by TheSportsDB.",
  };
}

/**
 * Classifies a raw TheSportsDB event's `strStatus` into a coarse `MatchPhase`.
 */
export function classifyTheSportsDbMatchPhase(
  rawEvent: TheSportsDbRawEvent,
): MatchPhase {
  const statusText = cleanString(rawEvent.strStatus) ?? "";
  if (!statusText) {
    return isFlaggedPostponed(rawEvent) ? "postponed" : "pre_match";
  }

  if (/\bpostponed\b/i.test(statusText) || /\bpst\b/i.test(statusText)) {
    return "postponed";
  }

  if (/\bcancell?ed\b/i.test(statusText) || /\bcanc\b/i.test(statusText)) {
    return "cancelled";
  }

  if (
    /\bmatch\s+finished\b/i.test(statusText) ||
    /\b(ft|aet)\b/i.test(statusText)
  ) {
    return "finished";
  }

  if (/\bpen\b/i.test(statusText)) {
    return "penalties";
  }

  if (/\bet\b/i.test(statusText)) {
    return "extra_time";
  }

  if (/\b(ht|half\s+time)\b/i.test(statusText)) {
    return "halftime";
  }

  if (/\b1h\b/i.test(statusText)) {
    return "first_half";
  }

  if (/\b2h\b/i.test(statusText)) {
    return "second_half";
  }

  if (/\blive\b/i.test(statusText)) {
    return "in_play";
  }

  if (/\b(ns|not\s+started|time\s+to\s+be\s+defined)\b/i.test(statusText)) {
    return isFlaggedPostponed(rawEvent) ? "postponed" : "pre_match";
  }

  return "unknown";
}

function parseIsoTimestampUtc(value: string): string | null {
  const isoLikeMatch = value.match(
    /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2}(?::\d{2})?(?:\.\d+)?)(Z|[+-]\d{2}:?\d{2})?$/i,
  );
  if (!isoLikeMatch) return null;

  const [, datePart, timePart, tzPart] = isoLikeMatch;
  const normalizedTime = timePart.length === 5 ? `${timePart}:00` : timePart;
  const normalizedTz = tzPart ? tzPart.toUpperCase() : "Z";
  const parsed = new Date(`${datePart}T${normalizedTime}${normalizedTz}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function buildStartTimeUtc(rawEvent: TheSportsDbRawEvent): string | null {
  const dateEvent = cleanString(rawEvent.dateEvent);
  if (!dateEvent || hasUndefinedKickoffTime(rawEvent)) {
    return null;
  }

  const rawTimestamp = cleanString(rawEvent.strTimestamp);
  if (rawTimestamp) {
    const parsedTimestamp = parseIsoTimestampUtc(rawTimestamp);
    if (parsedTimestamp) {
      return parsedTimestamp;
    }
  }

  const rawTime = cleanString(rawEvent.strTime);
  if (!rawTime || !/^\d{4}-\d{2}-\d{2}$/.test(dateEvent)) {
    return null;
  }

  const strippedTzWords = rawTime.replace(/\s+(GMT|UTC)$/i, "").trim();
  const timeMatch = strippedTzWords.match(
    /^(\d{2}:\d{2}(?::\d{2})?)(Z|[+-]\d{2}:?\d{2})?$/i,
  );
  if (!timeMatch) {
    return null;
  }

  const [, hhmmss, tzPart] = timeMatch;
  const normalizedTime = hhmmss.length === 5 ? `${hhmmss}:00` : hhmmss;
  const normalizedTz = tzPart ? tzPart.toUpperCase() : "Z";
  const parsed = new Date(`${dateEvent}T${normalizedTime}${normalizedTz}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

function parseScoreValue(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }
  const trimmed = value.trim();
  if (trimmed === "") return null;
  const parsed = Number.parseInt(trimmed, 10);
  return Number.isNaN(parsed) ? null : parsed;
}

function mapTheSportsDbSport(
  rawSport: string | null | undefined,
  strLeague?: string | null | undefined,
): Sport | undefined {
  const cleaned = cleanString(rawSport);
  if (!cleaned) return undefined;
  const lower = cleaned.toLowerCase();
  if (lower === "motorsport") {
    const league = cleanString(strLeague);
    if (league && /motogp/i.test(league)) {
      return "motogp";
    }
    return "f1";
  }
  return THESPORTSDB_TO_SPORT[lower];
}

function stripProviderPrefix(value: string): string {
  const trimmed = value.trim();
  const prefix = `${PROVIDER_ID}:`;
  return trimmed.startsWith(prefix) ? trimmed.slice(prefix.length) : trimmed;
}

function resolveLeagueId(competitionId: string): string {
  const raw = stripProviderPrefix(competitionId).trim();
  const fromCode = CODE_TO_LEAGUE_ID[raw.toUpperCase()];
  return fromCode ?? raw;
}

export class TheSportsDBAdapter implements SportsProviderAdapter {
  readonly id = PROVIDER_ID;
  readonly displayName = PROVIDER_DISPLAY_NAME;
  readonly attribution = PROVIDER_ATTRIBUTION;
  readonly supportedSports = SUPPORTED_SPORTS;

  private readonly apiKey: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(options?: TheSportsDbAdapterOptions) {
    this.apiKey = (options?.apiKey ?? DEFAULT_API_KEY).trim();
    this.baseUrl = (options?.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.fetchFn = options?.fetchFn ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey);
  }

  async listCompetitions(
    sport?: Sport,
  ): Promise<ProviderResult<Competition[]>> {
    const entries = sport
      ? CURATED_COMPETITIONS.filter((c) => c.sport === sport)
      : CURATED_COMPETITIONS;

    const competitions: Competition[] = entries.map((entry) => ({
      id: `${this.id}:${entry.rawId}`,
      code: entry.code,
      name: entry.name,
      sport: entry.sport,
      country: entry.country,
      provider: this.id,
    }));

    return {
      data: competitions,
      source: {
        provider: this.id,
        attribution: this.attribution,
        sourceUrl: "https://www.thesportsdb.com",
        fetchedAt: new Date().toISOString(),
      },
    };
  }

  async searchTeams(
    query: string,
    sport?: Sport,
  ): Promise<ProviderResult<Team[]>> {
    const trimmedQuery = query.trim();
    if (!trimmedQuery) {
      return {
        data: [],
        source: {
          provider: this.id,
          attribution: this.attribution,
          sourceUrl: "https://www.thesportsdb.com",
          fetchedAt: new Date().toISOString(),
        },
      };
    }

    const searchName =
      SEARCH_NAMES[normalizeSearchText(trimmedQuery)] ?? trimmedQuery;
    const url = this.buildUrl(
      `searchteams.php?t=${encodeURIComponent(searchName)}`,
    );
    const { payload, fetchedAt, safeUrl } =
      await this.fetchJson<TheSportsDbTeamsResponse>(url);

    const expectedSportsDbSport = sport ? SPORT_TO_THESPORTSDB[sport] : undefined;
    const rawTeams = payload.teams ?? [];
    const teams: Team[] = [];

    for (const rawTeam of rawTeams) {
      const idTeam = cleanString(rawTeam.idTeam);
      const name = cleanString(rawTeam.strTeam);
      if (!idTeam || !name) continue;

      if (expectedSportsDbSport) {
        const rawSport = cleanString(rawTeam.strSport);
        if (
          !rawSport ||
          rawSport.toLowerCase() !== expectedSportsDbSport.toLowerCase()
        ) {
          continue;
        }
      }

      const mappedSport = sport ?? mapTheSportsDbSport(rawTeam.strSport);
      if (!mappedSport) continue;

      const shortName = cleanString(rawTeam.strTeamShort);
      const tla =
        shortName && shortName.length <= 5 ? shortName.toUpperCase() : undefined;

      teams.push({
        id: `${this.id}:${idTeam}`,
        name,
        ...(shortName ? { shortName } : {}),
        ...(tla ? { tla } : {}),
        sport: mappedSport,
        ...(cleanString(rawTeam.strCountry)
          ? { country: cleanString(rawTeam.strCountry) }
          : {}),
        ...(cleanString(rawTeam.strStadium)
          ? { venue: cleanString(rawTeam.strStadium) }
          : {}),
        provider: this.id,
      });
    }

    return {
      data: teams,
      source: {
        provider: this.id,
        attribution: this.attribution,
        sourceUrl: safeUrl,
        fetchedAt,
      },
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
    const rawTeamId = stripProviderPrefix(teamId);
    if (!rawTeamId) {
      throw new Error("Team ID cannot be empty.");
    }

    const url = this.buildUrl(
      `eventsnext.php?id=${encodeURIComponent(rawTeamId)}`,
    );
    const { payload, fetchedAt, safeUrl } =
      await this.fetchJson<TheSportsDbEventsResponse>(url);

    const events = this.mapAndFilterEvents(payload.events ?? [], {
      sourceUrl: safeUrl,
      fetchedAt,
      sport: options?.sport,
      fromDate: options?.fromDate,
      toDate: options?.toDate,
      limit: options?.limit,
    });

    return {
      data: events,
      source: {
        provider: this.id,
        attribution: this.attribution,
        sourceUrl: safeUrl,
        fetchedAt,
      },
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
    const leagueId = resolveLeagueId(competitionId);
    if (!leagueId) {
      throw new Error("Competition ID cannot be empty.");
    }

    const url = this.buildUrl(
      `eventsnextleague.php?id=${encodeURIComponent(leagueId)}`,
    );
    const { payload, fetchedAt, safeUrl } =
      await this.fetchJson<TheSportsDbEventsResponse>(url);

    const curated = LEAGUE_ID_TO_CURATED[leagueId];
    const events = this.mapAndFilterEvents(payload.events ?? [], {
      sourceUrl: safeUrl,
      fetchedAt,
      sport: options?.sport,
      fallbackSport: curated?.sport,
      round: options?.round,
      fromDate: options?.fromDate,
      toDate: options?.toDate,
      limit: options?.limit,
    });

    return {
      data: events,
      source: {
        provider: this.id,
        attribution: this.attribution,
        sourceUrl: safeUrl,
        fetchedAt,
      },
    };
  }

  async getEventDetails(
    eventId: string,
  ): Promise<ProviderResult<SportEvent | null>> {
    const rawEventId = stripProviderPrefix(eventId);
    if (!rawEventId) {
      throw new Error("Event ID cannot be empty.");
    }

    const url = this.buildUrl(
      `lookupevent.php?id=${encodeURIComponent(rawEventId)}`,
    );
    const { payload, fetchedAt, safeUrl } =
      await this.fetchJson<TheSportsDbEventsResponse>(url);

    const rawEvent = payload.events?.[0];
    const mapped = rawEvent
      ? this.mapEvent(rawEvent, safeUrl, fetchedAt)
      : null;

    return {
      data: mapped,
      source: {
        provider: this.id,
        attribution: this.attribution,
        sourceUrl: safeUrl,
        fetchedAt,
      },
    };
  }

  async getCompetitionStandings(
    competitionId: string,
    options?: {
      sport?: Sport;
      season?: string;
    },
  ): Promise<ProviderResult<CompetitionStandings | null>> {
    const leagueId = resolveLeagueId(competitionId);
    if (!leagueId) {
      throw new Error("Competition ID cannot be empty.");
    }

    const requestedSeason = cleanString(options?.season);
    const pathAndQuery = requestedSeason
      ? `lookuptable.php?l=${encodeURIComponent(leagueId)}&s=${encodeURIComponent(requestedSeason)}`
      : `lookuptable.php?l=${encodeURIComponent(leagueId)}`;

    const url = this.buildUrl(pathAndQuery);
    const { payload, fetchedAt, safeUrl } =
      await this.fetchJson<TheSportsDbTableResponse>(url);

    const source: SourceAttribution = {
      provider: this.id,
      attribution: this.attribution,
      sourceUrl: safeUrl,
      fetchedAt,
    };

    const rawTable = payload.table;
    if (!Array.isArray(rawTable) || rawTable.length === 0) {
      return {
        data: null,
        source,
      };
    }

    const rows: StandingRow[] = [];
    for (let i = 0; i < rawTable.length; i += 1) {
      const rawRow = rawTable[i];
      const teamName = cleanString(rawRow.strTeam);
      if (!teamName) {
        continue;
      }

      const teamId = cleanString(rawRow.idTeam);
      const form = cleanString(rawRow.strForm);

      rows.push({
        position: parseScoreValue(rawRow.intRank) ?? i + 1,
        team: {
          ...(teamId ? { id: `${this.id}:${teamId}` } : {}),
          name: teamName,
        },
        played: parseScoreValue(rawRow.intPlayed) ?? 0,
        won: parseScoreValue(rawRow.intWin) ?? 0,
        drawn: parseScoreValue(rawRow.intDraw) ?? 0,
        lost: parseScoreValue(rawRow.intLoss) ?? 0,
        goalsFor: parseScoreValue(rawRow.intGoalsFor) ?? 0,
        goalsAgainst: parseScoreValue(rawRow.intGoalsAgainst) ?? 0,
        goalDifference: parseScoreValue(rawRow.intGoalDifference) ?? 0,
        points: parseScoreValue(rawRow.intPoints) ?? 0,
        ...(form ? { form } : {}),
      });
    }

    if (rows.length === 0) {
      return {
        data: null,
        source,
      };
    }

    const curated = LEAGUE_ID_TO_CURATED[leagueId];
    const firstRow = rawTable[0];
    const competitionName =
      cleanString(firstRow?.strLeague) ??
      curated?.name ??
      "Unknown Competition";
    const resolvedSeason =
      cleanString(firstRow?.strSeason) ?? requestedSeason;

    const standings: CompetitionStandings = {
      competition: {
        id: `${this.id}:${leagueId}`,
        ...(curated?.code ? { code: curated.code } : {}),
        name: competitionName,
      },
      ...(resolvedSeason ? { season: resolvedSeason } : {}),
      tables: [
        {
          type: "TOTAL",
          rows,
        },
      ],
      source,
    };

    return {
      data: standings,
      source,
    };
  }

  private buildUrl(pathAndQuery: string): string {
    return `${this.baseUrl}/${encodeURIComponent(this.apiKey)}/${pathAndQuery}`;
  }

  private sanitizeSourceUrl(url: string): string {
    if (this.apiKey === DEFAULT_API_KEY) {
      return url;
    }
    const encodedKey = encodeURIComponent(this.apiKey);
    return url.replace(`/${encodedKey}/`, "/[REDACTED]/");
  }

  private async fetchJson<T>(url: string): Promise<{
    payload: T;
    fetchedAt: string;
    safeUrl: string;
  }> {
    if (!this.isConfigured()) {
      throw new Error("TheSportsDB API key is not configured.");
    }

    const safeUrl = this.sanitizeSourceUrl(url);
    const fetchFn = this.fetchFn;
    const response = await fetchFn(url, {
      method: "GET",
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(
        `TheSportsDB request failed (${response.status} ${response.statusText}) for ${safeUrl}`,
      );
    }

    const payload = (await response.json()) as T;
    return {
      payload,
      fetchedAt: new Date().toISOString(),
      safeUrl,
    };
  }

  private mapAndFilterEvents(
    rawEvents: TheSportsDbRawEvent[],
    params: {
      sourceUrl: string;
      fetchedAt: string;
      sport?: Sport;
      fallbackSport?: Sport;
      round?: string;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    },
  ): SportEvent[] {
    const targetRound = cleanString(params.round);
    const results: SportEvent[] = [];

    for (const rawEvent of rawEvents) {
      if (targetRound !== undefined) {
        const eventRound = cleanString(rawEvent.intRound);
        if (eventRound !== targetRound) {
          continue;
        }
      }

      const mapped = this.mapEvent(
        rawEvent,
        params.sourceUrl,
        params.fetchedAt,
        params.fallbackSport,
      );
      if (!mapped) continue;

      if (params.sport && mapped.sport !== params.sport) {
        continue;
      }

      if (params.fromDate && (!mapped.date || mapped.date < params.fromDate)) {
        continue;
      }

      if (params.toDate && (!mapped.date || mapped.date > params.toDate)) {
        continue;
      }

      results.push(mapped);

      if (params.limit && params.limit > 0 && results.length >= params.limit) {
        break;
      }
    }

    return results;
  }

  private mapEvent(
    rawEvent: TheSportsDbRawEvent,
    sourceUrl: string,
    fetchedAt: string,
    fallbackSport?: Sport,
  ): SportEvent | null {
    const rawId = cleanString(rawEvent.idEvent);
    if (!rawId) return null;

    const leagueId = cleanString(rawEvent.idLeague);
    const curated = leagueId ? LEAGUE_ID_TO_CURATED[leagueId] : undefined;
    const mappedSport = mapTheSportsDbSport(
      rawEvent.strSport,
      cleanString(rawEvent.strLeague) ?? curated?.name,
    );
    const sport =
      curated?.sport ?? mappedSport ?? fallbackSport ?? "football";

    const competitionName =
      cleanString(rawEvent.strLeague) ?? curated?.name ?? "Unknown Competition";

    const homeTeamId = cleanString(rawEvent.idHomeTeam);
    const awayTeamId = cleanString(rawEvent.idAwayTeam);
    const eventName = cleanString(rawEvent.strEvent);
    const homeTeamName =
      cleanString(rawEvent.strHomeTeam) ?? eventName ?? "TBD";
    const awayTeamName =
      cleanString(rawEvent.strAwayTeam) ?? eventName ?? "TBD";

    const { scheduleStatus, scheduleStatusReason } =
      classifyTheSportsDbStatus(rawEvent);
    const matchPhase = classifyTheSportsDbMatchPhase(rawEvent);
    const date = cleanString(rawEvent.dateEvent) ?? null;
    const startTimeUtc = buildStartTimeUtc(rawEvent);

    const homeScore = parseScoreValue(rawEvent.intHomeScore);
    const awayScore = parseScoreValue(rawEvent.intAwayScore);
    const score: EventScore | undefined =
      homeScore !== null || awayScore !== null
        ? { home: homeScore, away: awayScore }
        : undefined;

    const tvStation = cleanString(rawEvent.strTVStation);
    const broadcasts: BroadcastInfo[] | undefined = tvStation
      ? [{ channel: tvStation }]
      : undefined;

    const round = cleanString(rawEvent.intRound);
    const season = cleanString(rawEvent.strSeason);
    const venue = cleanString(rawEvent.strVenue);

    return {
      id: `${this.id}:${rawId}`,
      sport,
      competition: {
        id: leagueId ? `${this.id}:${leagueId}` : `${this.id}:unknown`,
        ...(curated?.code ? { code: curated.code } : {}),
        name: competitionName,
      },
      ...(season ? { season } : {}),
      ...(round ? { round } : {}),
      homeTeam: {
        ...(homeTeamId ? { id: `${this.id}:${homeTeamId}` } : {}),
        name: homeTeamName,
      },
      awayTeam: {
        ...(awayTeamId ? { id: `${this.id}:${awayTeamId}` } : {}),
        name: awayTeamName,
      },
      startTimeUtc,
      date,
      scheduleStatus,
      scheduleStatusReason,
      matchPhase,
      ...(venue ? { venue } : {}),
      ...(score ? { score } : {}),
      ...(broadcasts ? { broadcasts } : {}),
      source: {
        provider: this.id,
        attribution: this.attribution,
        sourceUrl,
        fetchedAt,
      },
    };
  }
}
