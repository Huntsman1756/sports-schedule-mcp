export const SUPPORTED_SPORTS = [
  "football",
  "basketball",
  "f1",
  "motogp",
  "tennis",
  "cycling",
  "handball",
  "american_football",
  "ice_hockey",
  "fighting",
  "golf",
  "cricket",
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

/**
 * Coarse-grained match lifecycle phase for milestone tracking
 * (kickoff, halftime, second half, extra time, penalties, full-time)
 * without requiring minute-by-minute live feeds.
 */
export type MatchPhase =
  | "pre_match"
  | "first_half"
  | "halftime"
  | "second_half"
  | "in_play"
  | "extra_time"
  | "penalties"
  | "finished"
  | "postponed"
  | "cancelled"
  | "unknown";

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

export interface PeriodScore {
  home: number | null;
  away: number | null;
}

export interface EventScore {
  home: number | null;
  away: number | null;
  halfTime?: PeriodScore;
  fullTime?: PeriodScore;
  extraTime?: PeriodScore;
  penalties?: PeriodScore;
}

export interface TeamLineup {
  formation?: string;
  coach?: string;
  starters: string[];
  substitutes?: string[];
}

export interface EventLineups {
  confirmed: boolean;
  home?: TeamLineup;
  away?: TeamLineup;
}

export interface ScheduleState {
  date: string | null;
  startTimeUtc: string | null;
  scheduleStatus: ScheduleStatus;
}

export interface ScheduleChange {
  /** When this server first saw the new schedule, not when it was announced. */
  detectedAt: string; // ISO-8601 UTC
  from: ScheduleState;
  to: ScheduleState;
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
  /** Changes seen by this server, oldest first. Requires a configured history file. */
  scheduleChanges?: ScheduleChange[];
  /** Coarse match lifecycle phase (kickoff, halftime, extra time, full-time). */
  matchPhase?: MatchPhase;
  venue?: string;
  score?: EventScore;
  lineups?: EventLineups;
  broadcasts?: BroadcastInfo[];
  source: SourceAttribution;
}

export interface StandingRow {
  position: number;
  team: {
    id?: string;
    name: string;
    shortName?: string;
    tla?: string;
  };
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  form?: string;
}

export interface StandingTable {
  stage?: string;
  type?: string; // e.g. "TOTAL", "HOME", "AWAY"
  group?: string;
  rows: StandingRow[];
}

export interface CompetitionStandings {
  competition: {
    id: string;
    code?: string;
    name: string;
  };
  season?: string;
  tables: StandingTable[];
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

export interface CompetitionStandingsQuery {
  competitionId: string;
  sport?: Sport;
  season?: string;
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

  getCompetitionStandings?(
    competitionId: string,
    options?: {
      sport?: Sport;
      season?: string;
    },
  ): Promise<ProviderResult<CompetitionStandings | null>>;
}
