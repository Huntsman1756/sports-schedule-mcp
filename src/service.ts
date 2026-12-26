import {
  expandTeamSearchTerms,
  matchesTeamQuery,
  normalizeSearchText,
  resolveCanonicalTeamName,
  teamIdentityKey,
} from "./aliases.js";
import { TtlCache } from "./cache.js";
import type { AppConfig } from "./config.js";
import { ScheduleHistory } from "./history.js";
import type {
  Competition,
  CompetitionScheduleQuery,
  CompetitionStandings,
  CompetitionStandingsQuery,
  SourceAttribution,
  Sport,
  SportEvent,
  SportsProviderAdapter,
  Team,
  TeamScheduleQuery,
} from "./types.js";

const DEFAULT_TEAM_LIMIT = 15;
const MAX_TEAM_LIMIT = 50;
const DEFAULT_COMPETITION_LIMIT = 20;
const MAX_COMPETITION_LIMIT = 100;
/** Results missing a provider's data are retried soon instead of kept for the full TTL. */
const DEGRADED_TTL_SECONDS = 60;
/** Providers that publish fixture dates but never confirm kickoff times. */
const DATE_ONLY_PROVIDERS: ReadonlySet<string> = new Set(["openfootball"]);
/** How far a fixture may move from its placeholder matchday date, e.g. Sunday to Monday. */
const MAX_RESCHEDULE_DAYS = 3;

/**
 * Formats a UTC ISO-8601 timestamp into a readable local date/time string
 * for the requested IANA timezone, falling back to UTC if invalid.
 */
export function formatLocalTime(
  utcIso: string | null,
  timezone: string,
): string | null {
  if (!utcIso) {
    return null;
  }

  const date = new Date(utcIso);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  const baseOptions: Intl.DateTimeFormatOptions = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZoneName: "short",
  };

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      ...baseOptions,
      timeZone: timezone,
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-CA", {
      ...baseOptions,
      timeZone: "UTC",
    });
  }

  const parts = formatter.formatToParts(date);
  const lookup = new Map<string, string>();
  for (const part of parts) {
    if (part.type !== "literal") {
      lookup.set(part.type, part.value);
    }
  }

  const year = lookup.get("year");
  const month = lookup.get("month");
  const day = lookup.get("day");
  const hour = lookup.get("hour");
  const minute = lookup.get("minute");
  const tzName = lookup.get("timeZoneName");

  if (!year || !month || !day || !hour || !minute) {
    return formatter.format(date);
  }

  return tzName
    ? `${year}-${month}-${day} ${hour}:${minute} ${tzName}`
    : `${year}-${month}-${day} ${hour}:${minute}`;
}

function getErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parsePrefixedId(id: string): { providerId: string; rawId: string } | null {
  const idx = id.indexOf(":");
  if (idx <= 0 || idx === id.length - 1) {
    return null;
  }
  return {
    providerId: id.slice(0, idx),
    rawId: id.slice(idx + 1),
  };
}

function cacheTtl(ttlSeconds: number, degraded: boolean): number {
  return degraded ? Math.min(ttlSeconds, DEGRADED_TTL_SECONDS) : ttlSeconds;
}

function shiftDate(date: string, days: number): string {
  return new Date(Date.parse(date) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
}

/**
 * Start date for queries without any date: today in UTC or in the requested time zone,
 * whichever is earlier, so matches still under way around midnight are kept.
 */
function defaultFromDate(timezone: string): string {
  const now = new Date();
  const utcToday = now.toISOString().slice(0, 10);
  let localToday = utcToday;
  try {
    localToday = new Intl.DateTimeFormat("sv-SE", { timeZone: timezone }).format(
      now,
    );
  } catch {
    // Unknown time zones are displayed in UTC, so use the UTC date too.
  }
  return localToday < utcToday ? localToday : utcToday;
}

function noUpcomingWarning(
  events: SportEvent[],
  upcomingFrom: string | undefined,
): string[] {
  const hasUpcoming = events.some(
    ({ date }) => !upcomingFrom || !date || date >= upcomingFrom,
  );
  return events.length === 0 || hasUpcoming
    ? []
    : ["No upcoming events found. Set from_date to include past events."];
}

/** Reads the team name out of a name-based ID such as "openfootball:team:real%20betis". */
function decodeTeamName(teamId: string): string | null {
  const match = /(?:^|:)team:(.+)$/.exec(teamId);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return null;
  }
}

function clampLimit(
  value: number | undefined,
  defaultLimit: number,
  maxLimit: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return defaultLimit;
  }
  return Math.min(maxLimit, Math.max(1, Math.floor(value)));
}

function deduplicateSources(sources: SourceAttribution[]): SourceAttribution[] {
  const seen = new Set<string>();
  const result: SourceAttribution[] = [];
  for (const source of sources) {
    const key = `${source.provider}|${source.sourceUrl ?? ""}`;
    if (!seen.has(key)) {
      seen.add(key);
      result.push(source);
    }
  }
  return result;
}

function deduplicateCompetitions(competitions: Competition[]): Competition[] {
  const seenIds = new Set<string>();
  const seenCodes = new Set<string>();
  const seenNames = new Set<string>();
  const result: Competition[] = [];

  for (const comp of competitions) {
    if (seenIds.has(comp.id)) {
      continue;
    }

    const codeKey = comp.code
      ? `${comp.sport}:${comp.code.trim().toLowerCase()}`
      : null;
    if (codeKey && seenCodes.has(codeKey)) {
      continue;
    }

    const nameKey = `${comp.sport}:${comp.name.trim().toLowerCase()}:${(comp.country ?? "").trim().toLowerCase()}`;
    if (seenNames.has(nameKey)) {
      continue;
    }

    seenIds.add(comp.id);
    if (codeKey) {
      seenCodes.add(codeKey);
    }
    seenNames.add(nameKey);
    result.push(comp);
  }

  return result;
}

function deduplicateTeams(teams: Team[]): Team[] {
  const seenIds = new Set<string>();
  const seenNameCountry = new Set<string>();
  const result: Team[] = [];

  for (const team of teams) {
    if (seenIds.has(team.id)) {
      continue;
    }

    const nameCountryKey = `${team.sport}:${team.name.trim().toLowerCase()}:${(team.country ?? "").trim().toLowerCase()}`;
    if (seenNameCountry.has(nameCountryKey)) {
      continue;
    }

    seenIds.add(team.id);
    seenNameCountry.add(nameCountryKey);
    result.push(team);
  }

  return result;
}

function pickBestTeamMatch(teams: Team[], query: string): Team {
  const terms = expandTeamSearchTerms(query);
  if (terms.length === 0) {
    return teams[0];
  }

  const canonical = resolveCanonicalTeamName(query);
  const normalizedCanonical = canonical
    ? normalizeSearchText(canonical)
    : undefined;

  const orderedTerms = normalizedCanonical
    ? [
        normalizedCanonical,
        ...terms.filter((term) => term !== normalizedCanonical),
      ]
    : terms;

  const exactNameOrShort = teams.find((team) => {
    const name = normalizeSearchText(team.name);
    const shortName = team.shortName
      ? normalizeSearchText(team.shortName)
      : undefined;
    return terms.some(
      (term) => name === term || (shortName !== undefined && shortName === term),
    );
  });
  if (exactNameOrShort) {
    return exactNameOrShort;
  }

  const exactTla = teams.find((team) => {
    if (!team.tla) return false;
    const tla = normalizeSearchText(team.tla);
    return terms.some((term) => tla === term);
  });
  if (exactTla) {
    return exactTla;
  }

  for (const term of orderedTerms) {
    const partialMatch = teams.find((team) => {
      const name = normalizeSearchText(team.name);
      const shortName = team.shortName
        ? normalizeSearchText(team.shortName)
        : undefined;
      return (
        name.includes(term) ||
        (shortName !== undefined && shortName.includes(term))
      );
    });
    if (partialMatch) {
      return partialMatch;
    }
  }

  for (const term of orderedTerms) {
    const tokenMatch = teams.find((team) => matchesTeamQuery(team, term));
    if (tokenMatch) {
      return tokenMatch;
    }
  }

  return teams[0];
}

function processEvents(
  events: SportEvent[],
  options: {
    fromDate?: string;
    toDate?: string;
    confirmedOnly?: boolean;
    timezone: string;
    limit: number;
  },
): SportEvent[] {
  const filtered = events.filter((event) => {
    if (options.confirmedOnly && event.scheduleStatus !== "confirmed") {
      return false;
    }

    const eventDate =
      event.date ?? (event.startTimeUtc ? event.startTimeUtc.slice(0, 10) : null);

    if (options.fromDate && (!eventDate || eventDate < options.fromDate)) {
      return false;
    }

    if (options.toDate && (!eventDate || eventDate > options.toDate)) {
      return false;
    }

    return true;
  });

  const sorted = [...filtered].sort((a, b) => {
    const aKey = a.startTimeUtc ?? a.date ?? "";
    const bKey = b.startTimeUtc ?? b.date ?? "";
    if (aKey < bKey) return -1;
    if (aKey > bKey) return 1;
    return 0;
  });

  return sorted.slice(0, options.limit).map((event) => ({
    ...event,
    timezone: options.timezone,
    localTime: formatLocalTime(event.startTimeUtc, options.timezone),
  }));
}

/**
 * Orchestrates provider selection, TTL caching, timezone enrichment, and schedule filtering.
 */
export class SportsScheduleService {
  private readonly providers: SportsProviderAdapter[];
  private readonly config: AppConfig;
  private readonly cache: TtlCache;
  private readonly history?: ScheduleHistory;

  constructor(
    providers: SportsProviderAdapter[],
    config: AppConfig,
    cache?: TtlCache,
  ) {
    this.providers = providers;
    this.config = config;
    this.cache = cache ?? new TtlCache(config.cache.maxEntries);
    if (config.history.file) {
      this.history = new ScheduleHistory(config.history.file);
    }
  }

  getConfiguredProviders(): Array<{
    id: string;
    displayName: string;
    supportedSports: readonly Sport[];
    attribution: string;
  }> {
    return this.getActiveProviders().map((provider) => ({
      id: provider.id,
      displayName: provider.displayName,
      supportedSports: provider.supportedSports,
      attribution: provider.attribution,
    }));
  }

  async listCompetitions(sport?: Sport): Promise<{
    competitions: Competition[];
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const targetSport: Sport = sport ?? "football";
    const cacheKey = `competitions:${targetSport}`;

    const { value } = await this.cache.getOrSet(
      cacheKey,
      ({ warnings }) =>
        cacheTtl(this.config.cache.metadataTtlSeconds, warnings.length > 0),
      async () => {
        const eligible = this.getActiveProviders(targetSport);
        if (eligible.length === 0) {
          return {
            competitions: [],
            sources: [],
            warnings: [`No configured provider supports sport "${targetSport}".`],
          };
        }

        const settled = await Promise.allSettled(
          eligible.map((provider) => provider.listCompetitions(targetSport)),
        );

        const competitions: Competition[] = [];
        const sources: SourceAttribution[] = [];
        const warnings: string[] = [];
        let successCount = 0;

        settled.forEach((outcome, idx) => {
          const provider = eligible[idx];
          if (outcome.status === "fulfilled") {
            successCount += 1;
            competitions.push(...outcome.value.data);
            sources.push(outcome.value.source);
            if (outcome.value.warnings) {
              warnings.push(...outcome.value.warnings);
            }
          } else {
            warnings.push(
              `Provider "${provider.id}" failed to list competitions: ${getErrorMessage(outcome.reason)}`,
            );
          }
        });

        if (successCount === 0) {
          throw new Error(
            `All providers failed for listCompetitions(${targetSport}): ${warnings.join("; ")}`,
          );
        }

        return {
          competitions: deduplicateCompetitions(competitions),
          sources: deduplicateSources(sources),
          warnings,
        };
      },
    );

    return value;
  }

  async searchTeams(
    query: string,
    sport?: Sport,
  ): Promise<{
    teams: Team[];
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const trimmed = query.trim();
    if (!trimmed) {
      return {
        teams: [],
        sources: [],
        warnings: ["Search query is empty."],
      };
    }

    const canonicalQuery = resolveCanonicalTeamName(trimmed) ?? trimmed;
    const cacheKey = `teams:${sport ?? "all"}:${normalizeSearchText(canonicalQuery)}`;

    const { value } = await this.cache.getOrSet(
      cacheKey,
      ({ warnings }) =>
        cacheTtl(this.config.cache.metadataTtlSeconds, warnings.length > 0),
      async () => {
        const eligible = this.getActiveProviders(sport);
        if (eligible.length === 0) {
          return {
            teams: [],
            sources: [],
            warnings: [
              sport
                ? `No configured provider supports sport "${sport}".`
                : "No configured providers available.",
            ],
          };
        }

        const settled = await Promise.allSettled(
          eligible.map((provider) =>
            provider.searchTeams(canonicalQuery, sport),
          ),
        );

        const teams: Team[] = [];
        const sources: SourceAttribution[] = [];
        const warnings: string[] = [];
        let successCount = 0;

        settled.forEach((outcome, idx) => {
          const provider = eligible[idx];
          if (outcome.status === "fulfilled") {
            successCount += 1;
            teams.push(...outcome.value.data);
            sources.push(outcome.value.source);
            if (outcome.value.warnings) {
              warnings.push(...outcome.value.warnings);
            }
          } else {
            warnings.push(
              `Provider "${provider.id}" failed to search teams: ${getErrorMessage(outcome.reason)}`,
            );
          }
        });

        if (successCount === 0) {
          throw new Error(
            `All providers failed for searchTeams("${trimmed}"): ${warnings.join("; ")}`,
          );
        }

        return {
          teams: deduplicateTeams(teams),
          sources: deduplicateSources(sources),
          warnings,
        };
      },
    );

    return value;
  }

  async getTeamSchedule(query: TeamScheduleQuery): Promise<{
    team?: Team;
    events: SportEvent[];
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const rawTeamId = query.teamId?.trim();
    const rawTeamName = query.teamName?.trim();

    if (!rawTeamId && !rawTeamName) {
      throw new Error("Either teamId or teamName must be provided.");
    }

    const timezone = this.resolveTimezone(query.timezone);
    const limit = clampLimit(query.limit, DEFAULT_TEAM_LIMIT, MAX_TEAM_LIMIT);
    const upcomingFrom =
      query.fromDate || query.toDate ? undefined : defaultFromDate(timezone);
    const cacheKey = `team-schedule:${JSON.stringify({
      teamId: rawTeamId ?? null,
      teamName: rawTeamName?.toLowerCase() ?? null,
      sport: query.sport ?? null,
      fromDate: query.fromDate ?? upcomingFrom ?? null,
      toDate: query.toDate ?? null,
      confirmedOnly: Boolean(query.confirmedOnly),
      limit,
      timezone,
    })}`;

    let degraded = false;
    const { value } = await this.cache.getOrSet(
      cacheKey,
      () => cacheTtl(this.config.cache.scheduleTtlSeconds, degraded),
      async () => {
        let resolvedTeam: Team | undefined;
        let targetId = rawTeamId;
        const preSources: SourceAttribution[] = [];
        const preWarnings: string[] = [];

        if (!targetId && rawTeamName) {
          const searchResult = await this.searchTeams(rawTeamName, query.sport);
          preSources.push(...searchResult.sources);
          preWarnings.push(...searchResult.warnings);
          degraded = searchResult.warnings.length > 0;

          if (searchResult.teams.length === 0) {
            return {
              events: [],
              sources: deduplicateSources(preSources),
              warnings: [
                ...preWarnings,
                `No team found matching "${rawTeamName}".`,
              ],
            };
          }

          resolvedTeam = pickBestTeamMatch(searchResult.teams, rawTeamName);
          targetId = resolvedTeam.id;
        }

        const providerOptions = {
          sport: query.sport ?? resolvedTeam?.sport,
          fromDate: query.fromDate,
          toDate: query.toDate,
          // Applied after filtering, or past events would use up the limit.
          limit: query.confirmedOnly || upcomingFrom ? undefined : limit,
        };

        const fetchResult = await this.executeTargetedOrFallback(
          targetId!,
          providerOptions.sport,
          (provider, id) => provider.getTeamSchedule(id, providerOptions),
          (events) => events.length > 0,
        );

        const confirmed = await this.confirmDateOnlyEvents(
          targetId!,
          fetchResult.data ?? [],
          providerOptions,
        );
        degraded ||= confirmed.warnings.length > 0;
        const tracked = this.trackChanges(
          [...(fetchResult.data ?? []), ...confirmed.events],
          confirmed.events,
        );

        const combinedSources = deduplicateSources([
          ...preSources,
          ...fetchResult.sources,
          ...confirmed.sources,
        ]);
        const combinedWarnings = [
          ...new Set([
            ...preWarnings,
            ...fetchResult.warnings,
            ...confirmed.warnings,
            ...tracked.warnings,
            ...noUpcomingWarning(confirmed.events, upcomingFrom),
          ]),
        ];
        const processed = processEvents(tracked.events, {
          fromDate: query.fromDate ?? upcomingFrom,
          toDate: query.toDate,
          confirmedOnly: query.confirmedOnly,
          timezone,
          limit,
        });

        return {
          ...(resolvedTeam ? { team: resolvedTeam } : {}),
          events: processed,
          sources: combinedSources,
          warnings: combinedWarnings,
        };
      },
    );

    return value;
  }

  async getCompetitionSchedule(query: CompetitionScheduleQuery): Promise<{
    events: SportEvent[];
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const competitionId = query.competitionId.trim();
    if (!competitionId) {
      throw new Error("competitionId must be provided.");
    }

    const timezone = this.resolveTimezone(query.timezone);
    const limit = clampLimit(
      query.limit,
      DEFAULT_COMPETITION_LIMIT,
      MAX_COMPETITION_LIMIT,
    );
    const upcomingFrom =
      query.fromDate || query.toDate || query.round
        ? undefined
        : defaultFromDate(timezone);

    const cacheKey = `competition-schedule:${JSON.stringify({
      competitionId,
      sport: query.sport ?? null,
      round: query.round ?? null,
      fromDate: query.fromDate ?? upcomingFrom ?? null,
      toDate: query.toDate ?? null,
      confirmedOnly: Boolean(query.confirmedOnly),
      limit,
      timezone,
    })}`;

    const { value } = await this.cache.getOrSet(
      cacheKey,
      this.config.cache.scheduleTtlSeconds,
      async () => {
        const providerOptions = {
          sport: query.sport,
          round: query.round,
          fromDate: query.fromDate,
          toDate: query.toDate,
          // Applied after filtering, or past events would use up the limit.
          limit: query.confirmedOnly || upcomingFrom ? undefined : limit,
        };

        const fetchResult = await this.executeTargetedOrFallback(
          competitionId,
          query.sport,
          (provider, id) => provider.getCompetitionSchedule(id, providerOptions),
          (events) => events.length > 0,
        );

        const fetched = fetchResult.data ?? [];
        const tracked = this.trackChanges(fetched, fetched);
        const processed = processEvents(tracked.events, {
          fromDate: query.fromDate ?? upcomingFrom,
          toDate: query.toDate,
          confirmedOnly: query.confirmedOnly,
          timezone,
          limit,
        });

        return {
          events: processed,
          sources: deduplicateSources(fetchResult.sources),
          warnings: [
            ...fetchResult.warnings,
            ...tracked.warnings,
            ...noUpcomingWarning(fetched, upcomingFrom),
          ],
        };
      },
    );

    return value;
  }

  async getCompetitionStandings(query: CompetitionStandingsQuery): Promise<{
    standings: CompetitionStandings | null;
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const competitionId = query.competitionId.trim();
    if (!competitionId) {
      throw new Error("competitionId must be provided.");
    }

    const season = query.season?.trim() || undefined;
    const cacheKey = `competition-standings:${JSON.stringify({
      competitionId,
      sport: query.sport ?? null,
      season: season ?? null,
    })}`;

    const { value } = await this.cache.getOrSet(
      cacheKey,
      this.config.cache.scheduleTtlSeconds,
      async () => {
        const parsed = parsePrefixedId(competitionId);

        if (parsed) {
          const targetProvider = this.providers.find(
            (provider) => provider.id === parsed.providerId,
          );

          if (!targetProvider) {
            return {
              standings: null,
              sources: [],
              warnings: [
                `No provider registered with id "${parsed.providerId}".`,
              ],
            };
          }

          if (!targetProvider.isConfigured()) {
            return {
              standings: null,
              sources: [],
              warnings: [
                `Provider "${parsed.providerId}" is not configured.`,
              ],
            };
          }

          if (typeof targetProvider.getCompetitionStandings !== "function") {
            return {
              standings: null,
              sources: [],
              warnings: [
                `Provider "${parsed.providerId}" does not support competition standings.`,
              ],
            };
          }

          const result = await targetProvider.getCompetitionStandings(
            parsed.rawId,
            {
              sport: query.sport,
              season,
            },
          );

          return {
            standings: result.data,
            sources: deduplicateSources([result.source]),
            warnings: result.warnings ? [...result.warnings] : [],
          };
        }

        const targetSport: Sport = query.sport ?? "football";
        const activeForSport = this.getActiveProviders(targetSport);
        const eligible = activeForSport.filter(
          (
            provider,
          ): provider is SportsProviderAdapter & {
            getCompetitionStandings: NonNullable<
              SportsProviderAdapter["getCompetitionStandings"]
            >;
          } => typeof provider.getCompetitionStandings === "function",
        );

        if (eligible.length === 0) {
          return {
            standings: null,
            sources: [],
            warnings: [
              activeForSport.length === 0
                ? `No configured provider supports sport "${targetSport}".`
                : `No configured provider supporting sport "${targetSport}" supports competition standings.`,
            ],
          };
        }

        const sources: SourceAttribution[] = [];
        const warnings: string[] = [];
        let successCount = 0;

        for (const provider of eligible) {
          try {
            const result = await provider.getCompetitionStandings(
              competitionId,
              {
                sport: targetSport,
                season,
              },
            );
            successCount += 1;
            sources.push(result.source);
            if (result.warnings) {
              warnings.push(...result.warnings);
            }
            if (result.data !== null) {
              return {
                standings: result.data,
                sources: deduplicateSources(sources),
                warnings,
              };
            }
          } catch (error) {
            warnings.push(
              `Provider "${provider.id}" failed: ${getErrorMessage(error)}`,
            );
          }
        }

        if (successCount === 0) {
          throw new Error(`All providers failed: ${warnings.join("; ")}`);
        }

        return {
          standings: null,
          sources: deduplicateSources(sources),
          warnings,
        };
      },
    );

    return value;
  }

  async getEventDetails(
    eventId: string,
    timezone?: string,
  ): Promise<{
    event: SportEvent | null;
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const trimmedId = eventId.trim();
    if (!trimmedId) {
      throw new Error("eventId must be provided.");
    }

    const effectiveTimezone = this.resolveTimezone(timezone);
    const cacheKey = `event:${trimmedId}:${effectiveTimezone}`;

    const { value } = await this.cache.getOrSet(
      cacheKey,
      this.config.cache.scheduleTtlSeconds,
      async () => {
        const fetchResult = await this.executeTargetedOrFallback(
          trimmedId,
          undefined,
          (provider, id) => provider.getEventDetails(id),
          (event) => event !== null,
        );

        const fetched = fetchResult.data ? [fetchResult.data] : [];
        const tracked = this.trackChanges(fetched, fetched);
        const [found] = tracked.events;
        const event = found
          ? {
              ...found,
              timezone: effectiveTimezone,
              localTime: formatLocalTime(found.startTimeUtc, effectiveTimezone),
            }
          : null;

        return {
          event,
          sources: deduplicateSources(fetchResult.sources),
          warnings: [...fetchResult.warnings, ...tracked.warnings],
        };
      },
    );

    return value;
  }

  /** Records fetched schedules and adds known changes. A storage failure never fails the query. */
  private trackChanges(
    fetched: SportEvent[],
    returned: SportEvent[],
  ): { events: SportEvent[]; warnings: string[] } {
    const { history } = this;
    if (!history) {
      return { events: returned, warnings: [] };
    }
    try {
      history.record(fetched);
    } catch (error) {
      return {
        events: returned,
        warnings: [`Schedule history unavailable: ${getErrorMessage(error)}`],
      };
    }
    return {
      events: returned.map((event) => {
        const scheduleChanges = history.changesFor(event);
        return scheduleChanges.length > 0 ? { ...event, scheduleChanges } : event;
      }),
      warnings: [],
    };
  }

  resolveTimezone(timezone?: string): string {
    const trimmed = timezone?.trim();
    return trimmed && trimmed.length > 0 ? trimmed : this.config.defaultTimezone;
  }

  /**
   * Replaces upcoming fixtures from date-only providers with the same fixture from
   * another provider that knows its kickoff. Unmatched fixtures stay provisional.
   */
  private async confirmDateOnlyEvents(
    teamId: string,
    events: SportEvent[],
    options: { fromDate?: string; toDate?: string },
  ): Promise<{
    events: SportEvent[];
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const unchanged = { events, sources: [], warnings: [] };
    // Yesterday rather than today, so late matches west of UTC are still covered.
    const earliest = shiftDate(new Date().toISOString(), -1);
    const needsKickoff = (event: SportEvent): boolean =>
      DATE_ONLY_PROVIDERS.has(event.source.provider) &&
      event.scheduleStatus === "provisional" &&
      event.date !== null &&
      event.date >= earliest;
    const teamName = decodeTeamName(teamId);
    const pending = events.find(needsKickoff);
    if (!teamName || !pending) {
      return unchanged;
    }

    const teamKey = teamIdentityKey(teamName);
    const { sport } = pending;
    const warnings: string[] = [];
    let candidates: Team[];
    try {
      const search = await this.searchTeams(teamKey, sport);
      warnings.push(...search.warnings);
      candidates = search.teams.filter(
        (team) =>
          !DATE_ONLY_PROVIDERS.has(team.provider) &&
          teamIdentityKey(team.name) === teamKey,
      );
    } catch (error) {
      return {
        ...unchanged,
        warnings: [`Could not look up kickoff times: ${getErrorMessage(error)}`],
      };
    }

    const known: SportEvent[] = [];
    const sources: SourceAttribution[] = [];
    for (const team of candidates) {
      try {
        const result = await this.executeTargetedOrFallback(
          team.id,
          sport,
          (provider, id) =>
            provider.getTeamSchedule(id, {
              sport,
              fromDate:
                options.fromDate &&
                shiftDate(options.fromDate, -MAX_RESCHEDULE_DAYS),
              toDate:
                options.toDate && shiftDate(options.toDate, MAX_RESCHEDULE_DAYS),
            }),
          (found) => found.length > 0,
        );
        known.push(...(result.data ?? []));
        sources.push(...result.sources);
      } catch (error) {
        warnings.push(
          `Could not check kickoff times with "${team.provider}": ${getErrorMessage(error)}`,
        );
      }
    }

    const isSameFixture = (listed: SportEvent, other: SportEvent): boolean => {
      if (!listed.date || !other.date) return false;
      const sameHome =
        teamIdentityKey(listed.homeTeam.name) ===
        teamIdentityKey(other.homeTeam.name);
      const sameAway =
        teamIdentityKey(listed.awayTeam.name) ===
        teamIdentityKey(other.awayTeam.name);
      if (sameHome && sameAway) {
        return (
          Math.abs(Date.parse(listed.date) - Date.parse(other.date)) <=
          MAX_RESCHEDULE_DAYS * 86_400_000
        );
      }
      // A football team plays at most once a day, so on the same date its own side is
      // enough, even when providers spell the opponent differently.
      const teamIsHome = teamIdentityKey(listed.homeTeam.name) === teamKey;
      return listed.date === other.date && (teamIsHome ? sameHome : sameAway);
    };
    return {
      events: events.map((event) => {
        if (!needsKickoff(event)) return event;
        const match = known.find(
          (other) =>
            other.scheduleStatus !== "provisional" &&
            other.scheduleStatus !== "tbd" &&
            isSameFixture(event, other),
        );
        if (!match) return event;
        return match.date === event.date
          ? match
          : {
              ...match,
              scheduleStatusReason: [
                match.scheduleStatusReason,
                `${event.source.provider} still lists this fixture on ${event.date}.`,
              ]
                .filter(Boolean)
                .join(" "),
            };
      }),
      sources,
      warnings,
    };
  }

  private getActiveProviders(sport?: Sport): SportsProviderAdapter[] {
    return this.providers.filter((provider) => {
      if (!provider.isConfigured()) {
        return false;
      }
      if (sport && !provider.supportedSports.includes(sport)) {
        return false;
      }
      return true;
    });
  }

  private async executeTargetedOrFallback<T>(
    id: string,
    sport: Sport | undefined,
    invoke: (
      provider: SportsProviderAdapter,
      rawOrUnprefixedId: string,
    ) => Promise<{ data: T; source: SourceAttribution; warnings?: string[] }>,
    hasMatch: (data: T) => boolean,
  ): Promise<{
    data: T | undefined;
    sources: SourceAttribution[];
    warnings: string[];
  }> {
    const parsed = parsePrefixedId(id);

    if (parsed) {
      const targetProvider = this.providers.find(
        (provider) => provider.id === parsed.providerId,
      );

      if (!targetProvider) {
        return {
          data: undefined,
          sources: [],
          warnings: [`No provider registered with id "${parsed.providerId}".`],
        };
      }

      if (!targetProvider.isConfigured()) {
        return {
          data: undefined,
          sources: [],
          warnings: [`Provider "${parsed.providerId}" is not configured.`],
        };
      }

      const result = await invoke(targetProvider, parsed.rawId);
      return {
        data: result.data,
        sources: [result.source],
        warnings: result.warnings ? [...result.warnings] : [],
      };
    }

    const eligible = this.getActiveProviders(sport);
    if (eligible.length === 0) {
      return {
        data: undefined,
        sources: [],
        warnings: [
          sport
            ? `No configured provider supports sport "${sport}".`
            : "No configured providers available.",
        ],
      };
    }

    const sources: SourceAttribution[] = [];
    const warnings: string[] = [];
    let successCount = 0;
    let lastData: T | undefined;

    for (const provider of eligible) {
      try {
        const result = await invoke(provider, id);
        successCount += 1;
        sources.push(result.source);
        if (result.warnings) {
          warnings.push(...result.warnings);
        }
        lastData = result.data;
        if (hasMatch(result.data)) {
          return {
            data: result.data,
            sources,
            warnings,
          };
        }
      } catch (error) {
        warnings.push(
          `Provider "${provider.id}" failed: ${getErrorMessage(error)}`,
        );
      }
    }

    if (successCount === 0) {
      throw new Error(`All providers failed: ${warnings.join("; ")}`);
    }

    return {
      data: lastData,
      sources,
      warnings,
    };
  }
}
