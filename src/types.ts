export const SUPPORTED_SPORTS = [
  "football",
  "basketball",
  "f1",
  "baseball",
  "rugby",
] as const;

export type Sport = (typeof SUPPORTED_SPORTS)[number];

/**
 * Explicit kickoff confirmation status.
 * Crucial for leagues like LaLiga where matchdays are known months ahead
 * but exact kickoff times are confirmed only ~2-3 weeks before the match.
 */
export type ScheduleStatus =
  | "confirmed"
  | "provisional"
  | "postponed"
  | "cancelled"
  | "finished"
  | "live"
  | "tbd";

export interface SourceAttribution {
  provider: string;
  attribution: string;
  sourceUrl?: string;
  fetchedAt: string; // ISO-8601 UTC
}

export interface Competition {
  id: string; // Namespaced or canonical ID, e.g. "football-data:PD" or "thesportsdb:4335"
  code?: string; // Short code like "PD", "CL", "PL"
  name: string;
  sport: Sport;
  country?: string;
  season?: string;
  provider: string;
}

export interface Team {
  id: string; // Namespaced ID, e.g. "football-data:86" or "thesportsdb:133738"
  name: string;
  shortName?: string;
  tla?: string;
  sport: Sport;
  country?: string;
  venue?: string;
  provider: string;
}

export interface BroadcastInfo {
  channel: string;
  country?: string;
  notes?: string;
}

export interface EventScore {
  home: number | null;
  away: number | null;
}

export interface SportEvent {
  id: string; // Namespaced ID, e.g. "football-data:497410" or "thesportsdb:2051234"
  sport: Sport;
  competition: {
    id: string;
    code?: string;
    name: string;
  };
  season?: string;
  round?: string;
  homeTeam: {
    id?: string;
    name: string;
  };
  awayTeam: {
    id?: string;
    name: string;
  };
  /** Kickoff timestamp in ISO-8601 UTC when available. */
  startTimeUtc: string | null;
  /** Date-only YYYY-MM-DD when kickoff time is not yet confirmed or as quick reference. */
  date: string | null;
  /** Formatted local time computed by service according to requested/default timezone. */
  localTime?: string | null;
  timezone?: string;
  scheduleStatus: ScheduleStatus;
  /** Human-readable explanation of why a match is provisional or confirmed. */
  scheduleStatusReason?: string;
  venue?: string;
  score?: EventScore;
  broadcasts?: BroadcastInfo[];
  source: SourceAttribution;
}

export interface TeamScheduleQuery {
  teamId?: string;
  teamName?: string;
  sport?: Sport;
  fromDate?: string; // YYYY-MM-DD
  toDate?: string; // YYYY-MM-DD
  confirmedOnly?: boolean;
  limit?: number;
  timezone?: string;
}

export interface CompetitionScheduleQuery {
  competitionId: string;
  sport?: Sport;
  round?: string;
  fromDate?: string; // YYYY-MM-DD
  toDate?: string; // YYYY-MM-DD
  confirmedOnly?: boolean;
  limit?: number;
  timezone?: string;
}

export interface ProviderResult<T> {
  data: T;
  source: SourceAttribution;
  warnings?: string[];
}

export interface SportsProviderAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly attribution: string;
  readonly supportedSports: readonly Sport[];

  isConfigured(): boolean;

  listCompetitions(sport?: Sport): Promise<ProviderResult<Competition[]>>;

  searchTeams(query: string, sport?: Sport): Promise<ProviderResult<Team[]>>;

  getTeamSchedule(
    teamId: string,
    options?: {
      sport?: Sport;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    },
  ): Promise<ProviderResult<SportEvent[]>>;

  getCompetitionSchedule(
    competitionId: string,
    options?: {
      sport?: Sport;
      round?: string;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    },
  ): Promise<ProviderResult<SportEvent[]>>;

  getEventDetails(eventId: string): Promise<ProviderResult<SportEvent | null>>;
}
