import { matchesTeamQuery } from "../aliases.js";
import { TtlCache } from "../cache.js";
import type {
  Competition,
  ProviderResult,
  SourceAttribution,
  Sport,
  SportEvent,
  SportsProviderAdapter,
  Team,
} from "../types.js";

const BASE =
  "https://raw.githubusercontent.com/openfootball/football.json/master";
const CACHE_TTL_SECONDS = 6 * 60 * 60;
const REQUEST_TIMEOUT_MS = 10_000;
const LEAGUES: Record<string, { name: string; file: string }> = {
  PL: { name: "Premier League", file: "en.1.json" },
  PD: { name: "Primera División", file: "es.1.json" },
  BL1: { name: "Bundesliga", file: "de.1.json" },
  SA: { name: "Serie A", file: "it.1.json" },
  FL1: { name: "Ligue 1", file: "fr.1.json" },
};
type Match = {
  round?: string;
  date?: string;
  team1?: string;
  team2?: string;
  score?: { ft?: unknown };
};
type SeasonData = { name?: string; matches?: Match[]; fetchedAt: string };


export class OpenFootballAdapter implements SportsProviderAdapter {
  readonly id = "openfootball";
  readonly displayName = "OpenFootball";
  readonly attribution =
    "OpenFootball CC0 football data (https://github.com/openfootball/football.json)";
  readonly supportedSports: readonly Sport[] = ["football"];
  private readonly fetchFn: typeof fetch;
  private readonly cache = new TtlCache(32);

  constructor(options: { fetchFn?: typeof fetch } = {}) {
    this.fetchFn = options.fetchFn ?? fetch;
  }
  isConfigured(): boolean {
    return true;
  }
  private source(
    url = BASE,
    fetchedAt = new Date().toISOString(),
  ): SourceAttribution {
    return {
      provider: this.id,
      attribution: this.attribution,
      sourceUrl: url,
      fetchedAt,
    };
  }

  private async get(url: string): Promise<SeasonData> {
    const {value} = await this.cache.getOrSet(url, CACHE_TTL_SECONDS, async () => {
      const res = await this.fetchFn(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
      if (!res.ok) throw new Error(`OpenFootball returned HTTP ${res.status}`);
      const raw: unknown = await res.json();
      if (
        !raw ||
        typeof raw !== "object" ||
        !Array.isArray((raw as SeasonData).matches)
      )
        throw new Error("OpenFootball returned an invalid season schedule.");
      const season = raw as SeasonData;
      if (!season.matches?.every(m => m && typeof m.team1 === "string" && typeof m.team2 === "string" &&
        (m.round === undefined || typeof m.round === "string") &&
        (m.date === undefined || typeof m.date === "string"))) throw new Error("Malformed OpenFootball match.");
      // The season is cached for hours, so keep the time of the download itself.
      return { ...season, fetchedAt: new Date().toISOString() };
    });
    return value;
  }

  private currentSeason(): string {
    const now = new Date();
    const year =
      now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
    return `${year}-${String(year + 1).slice(-2)}`;
  }
  private seasonForDate(date: string): string {
    const [yearText, monthText] = date.split("-");
    const year = Number(yearText),
      month = Number(monthText);
    const start = month >= 7 ? year : year - 1;
    return `${start}-${String(start + 1).slice(-2)}`;
  }
  private seasonsFor(options: {
    fromDate?: string;
    toDate?: string;
  }): string[] {
    if (!options.fromDate && !options.toDate) return [this.currentSeason()];
    const from = options.fromDate ?? options.toDate!;
    const to = options.toDate ?? options.fromDate!;
    const first = Number(from.slice(0, 4)),
      last = Number(to.slice(0, 4));
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(from) ||
      !/^\d{4}-\d{2}-\d{2}$/.test(to) ||
      from > to ||
      last - first > 5
    )
      return [];
    const seasons = new Set<string>();
    const cursor = new Date(`${from}T00:00:00Z`);
    const end = new Date(`${to}T00:00:00Z`);
    while (cursor <= end) {
      seasons.add(this.seasonForDate(cursor.toISOString().slice(0, 10)));
      cursor.setUTCMonth(cursor.getUTCMonth() + 1);
    }
    seasons.add(this.seasonForDate(to));
    return [...seasons];
  }
  private url(code: string, season: string): string {
    return `${BASE}/${season}/${LEAGUES[code]!.file}`;
  }
  private normalizeRound(round: string): string {
    return round
      .trim()
      .toLowerCase()
      .replace(/^match\s*day\s*/, "matchday ")
      .replace(/^matchday\s*/, "")
      .replace(/^0+/, "");
  }
  private mapMatches(
    code: string,
    season: string,
    json: SeasonData,
    url: string,
  ): SportEvent[] {
    return json.matches!.flatMap((m, index) => {
      if (
        !m.team1?.trim() ||
        !m.team2?.trim() ||
        (m.date && !/^\d{4}-\d{2}-\d{2}$/.test(m.date))
      )
        return [];
      const ft =
        Array.isArray(m.score?.ft) &&
        m.score.ft.length === 2 &&
        m.score.ft.every((n) => Number.isInteger(n) && Number(n) >= 0)
          ? (m.score.ft as number[])
          : null;
      return [
        {
          id: `openfootball:${code}:${season}:${index + 1}`,
          sport: "football",
          competition: {
            id: `openfootball:${code}`,
            code,
            name: json.name ?? LEAGUES[code]!.name,
          },
          season,
          round: m.round,
          homeTeam: { name: m.team1.trim() },
          awayTeam: { name: m.team2.trim() },
          startTimeUtc: null,
          date: m.date ?? null,
          scheduleStatus: ft ? ("finished" as const) : ("provisional" as const),
          scheduleStatusReason: ft
            ? undefined
            : "OpenFootball does not establish kickoff confirmation. Verify with the competition organizer.",
          score: { home: ft?.[0] ?? null, away: ft?.[1] ?? null },
          source: this.source(url, json.fetchedAt),
        },
      ];
    });
  }
  async listCompetitions(
    sport?: Sport,
  ): Promise<ProviderResult<Competition[]>> {
    const data = Object.entries(LEAGUES).map(([code, c]) => ({
      id: `openfootball:${code}`,
      code,
      name: c.name,
      sport: "football" as const,
      provider: this.id,
    }));
    return {
      data: sport && sport !== "football" ? [] : data,
      source: this.source(),
    };
  }
  async searchTeams(
    query: string,
    sport?: Sport,
  ): Promise<ProviderResult<Team[]>> {
    const text = query.trim().toLocaleLowerCase();
    if (!text || (sport && sport !== "football"))
      return { data: [], source: this.source() };
    const season = this.currentSeason();
    const results = await Promise.allSettled(
      Object.entries(LEAGUES).map(async ([code]) => {
        const url = this.url(code, season),
          json = await this.get(url);
        return (json.matches ?? []).flatMap((m) =>
          [m.team1, m.team2]
            .filter(
              (n): n is string => !!n && matchesTeamQuery({name: n}, text),
            )
            .map((name) => ({
              id: `openfootball:team:${encodeURIComponent(name.toLocaleLowerCase())}`,
              name,
              shortName: name.replace(/^(FC|AC|SSC) /i, "").replace(/ (CF|FC|AFC|Balompié)$/i, ""),
              sport: "football" as const,
              provider: this.id,
            })),
        );
      }),
    );
    const data = [
      ...new Map(
        results
          .flatMap((r) => (r.status === "fulfilled" ? r.value : []))
          .map((t) => [t.name.toLocaleLowerCase(), t]),
      ).values(),
    ];
    const warnings = results.flatMap((r, i) =>
      r.status === "rejected"
        ? [
            `OpenFootball ${Object.keys(LEAGUES)[i]} team search failed: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`,
          ]
        : [],
    );
    return {
      data,
      source: this.source(),
      ...(warnings.length ? { warnings } : {}),
    };
  }
  async getTeamSchedule(
    teamId: string,
    options: {
      sport?: Sport;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    } = {},
  ): Promise<ProviderResult<SportEvent[]>> {
    const raw = teamId.replace(/^(?:openfootball:)?team:/, "");
    let team: string;
    try {
      team = decodeURIComponent(raw).trim().toLocaleLowerCase();
    } catch {
      return {
        data: [],
        source: this.source(),
        warnings: ["Malformed OpenFootball team ID."],
      };
    }
    if (!team || team.includes(":"))
      return {
        data: [],
        source: this.source(),
        warnings: ["OpenFootball team IDs must contain a team name."],
      };
    const results = await Promise.allSettled(
      Object.keys(LEAGUES).map((code) =>
        this.getCompetitionSchedule(code, { ...options, limit: undefined }),
      ),
    );
    const good = results.flatMap((r) =>
      r.status === "fulfilled" ? [r.value] : [],
    );
    const data = good
      .flatMap((r) => r.data)
      .filter(
        (e) =>
          e.homeTeam.name.toLocaleLowerCase() === team ||
          e.awayTeam.name.toLocaleLowerCase() === team,
      )
      .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    const warnings = [
      ...good.flatMap((r) => r.warnings ?? []),
      ...results.flatMap((r, i) =>
        r.status === "rejected"
          ? [
              `OpenFootball ${Object.keys(LEAGUES)[i]} team schedule failed: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`,
            ]
          : [],
      ),
    ];
    return {
      data: options.limit ? data.slice(0, options.limit) : data,
      source: this.source(),
      ...(warnings.length ? { warnings } : {}),
    };
  }
  async getCompetitionSchedule(
    id: string,
    options: {
      sport?: Sport;
      round?: string;
      fromDate?: string;
      toDate?: string;
      limit?: number;
    } = {},
  ): Promise<ProviderResult<SportEvent[]>> {
    const code = id.startsWith("openfootball:")
      ? id.slice("openfootball:".length)
      : id;
    const league = LEAGUES[code.toUpperCase()];
    if (!league || code.includes(":"))
      return {
        data: [],
        source: this.source(),
        warnings: [`OpenFootball does not include competition ${code}.`],
      };
    const seasons = this.seasonsFor(options);
    if (!seasons.length)
      return {
        data: [],
        source: this.source(),
        warnings: ["Invalid or excessively wide OpenFootball date range."],
      };
    const results = await Promise.allSettled(
      seasons.map(async (season) => {
        const url = this.url(code.toUpperCase(), season);
        return { season, url, json: await this.get(url) };
      }),
    );
    const good = results.flatMap((r) =>
      r.status === "fulfilled" ? [r.value] : [],
    );
    const data = good
      .flatMap(({ season, url, json }) =>
        this.mapMatches(code.toUpperCase(), season, json, url),
      )
      .filter((e) => {
        const roundMatch =
          !options.round ||
          this.normalizeRound(e.round ?? "") ===
            this.normalizeRound(options.round);
        return (
          roundMatch &&
          (!options.fromDate || (!!e.date && e.date >= options.fromDate)) &&
          (!options.toDate || (!!e.date && e.date <= options.toDate))
        );
      })
      .sort((a, b) => (a.date ?? "").localeCompare(b.date ?? ""));
    const limited = options.limit ? data.slice(0, options.limit) : data;
    const warnings = results.flatMap((r, i) =>
      r.status === "rejected"
        ? [
            `OpenFootball ${seasons[i]} ${code.toUpperCase()} schedule failed: ${r.reason instanceof Error ? r.reason.message : String(r.reason)}`,
          ]
        : [],
    );
    return {
      data: limited,
      source: good.length
        ? this.source(good[0]!.url, good[0]!.json.fetchedAt)
        : this.source(),
      ...(warnings.length ? { warnings } : {}),
    };
  }
  async getEventDetails(
    id: string,
  ): Promise<ProviderResult<SportEvent | null>> {
    if (!id.startsWith("openfootball:")) id = "openfootball:" + id;
    const match = /^openfootball:([A-Z0-9]+):(\d{4}-\d{2}):(\d+)$/.exec(id);
    if (!match || !LEAGUES[match[1]!])
      return {
        data: null,
        source: this.source(),
        warnings: ["Malformed OpenFootball event ID."],
      };
    const result = await this.getCompetitionSchedule(match[1]!, {
      fromDate: `${match[2]!.slice(0, 4)}-07-01`,
      toDate: `${Number(match[2]!.slice(0, 4)) + 1}-06-30`,
    });
    const found = result.data.find((e) => e.id === id) ?? null;
    return { data: found, source: found?.source ?? this.source() };
  }
}
