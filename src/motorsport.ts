import type { McpServer } from "@modelcontextprotocol/server";
import { z } from "zod";
import { TtlCache } from "./cache.js";

const slot = z.object({ date: z.iso.date(), time: z.string().optional() });
const race = slot.extend({
  round: z.string(),
  raceName: z.string(),
  FirstPractice: slot.optional(),
  SecondPractice: slot.optional(),
  ThirdPractice: slot.optional(),
  Qualifying: slot.optional(),
  SprintQualifying: slot.optional(),
  Sprint: slot.optional(),
});
const calendar = z.object({
  MRData: z.object({ RaceTable: z.object({ Races: z.array(race) }) }),
});
const sessions = z.array(
  z.object({
    meeting_key: z.number(),
    session_name: z.string(),
    location: z.string(),
    date_start: z.iso.datetime({ offset: true }),
    date_end: z.iso.datetime({ offset: true }).nullable().optional(),
    is_cancelled: z.boolean().optional(),
  }),
);
const phases = {
  FirstPractice: "Practice 1",
  SecondPractice: "Practice 2",
  ThirdPractice: "Practice 3",
  SprintQualifying: "Sprint Qualifying",
  Sprint: "Sprint",
  Qualifying: "Qualifying",
} as const;
const inputs = {
  date: z.iso
    .date()
    .optional()
    .describe(
      "First local race date to consider (YYYY-MM-DD, defaults to today).",
    ),
  round: z
    .number()
    .int()
    .min(1)
    .max(40)
    .optional()
    .describe(
      "Exact F1 round in the year of date, overriding the date filter.",
    ),
  timezone: z
    .string()
    .default("Europe/Madrid")
    .describe("IANA timezone for all session times."),
};
const cache = new TtlCache(20);
type WeekendOptions = { date?: string; round?: number; timezone: string };

export async function getWeekend(
  opts: WeekendOptions,
  fetchFn: typeof fetch = fetch,
  store = cache,
) {
  const localDate = new Intl.DateTimeFormat("sv-SE", {
    timeZone: opts.timezone,
  });
  const localTime = new Intl.DateTimeFormat("sv-SE", {
    timeZone: opts.timezone,
    dateStyle: "short",
    timeStyle: "short",
  });
  const date = opts.date ?? localDate.format(new Date());
  const year = Number(date.slice(0, 4));
  const sources: { url: string; fetchedAt: string }[] = [];
  const warnings: string[] = [];
  async function load<T>(url: string, schema: z.ZodType<T>, name: string) {
    try {
      const { value } = await store.getOrSet(url, 900, async () => {
        const response = await fetchFn(url, {
          headers: { "User-Agent": "sports-schedule-mcp/0.7.0" },
          signal: AbortSignal.timeout(10000),
        });
        if (!response.ok) throw new Error();
        return {
          data: schema.parse(await response.json()),
          fetchedAt: new Date().toISOString(),
        };
      });
      sources.push({ url, fetchedAt: value.fetchedAt });
      return value.data;
    } catch {
      warnings.push(name + " calendar unavailable.");
      return undefined;
    }
  }
  async function season(y: number) {
    const [jolpica, open] = await Promise.all([
      load(
        "https://api.jolpi.ca/ergast/f1/" + y + ".json",
        calendar,
        "Jolpica",
      ),
      load("https://api.openf1.org/v1/sessions?year=" + y, sessions, "OpenF1"),
    ]);
    const races = jolpica?.MRData.RaceTable.Races ?? [];
    const start = (s: z.infer<typeof slot>) =>
      s.time ? s.date + "T" + s.time : undefined;
    const planned = races.find((r) =>
      opts.round
        ? Number(r.round) === opts.round
        : (r.time ? localDate.format(new Date(start(r)!)) : r.date) >= date,
    );
    const raceSessions = (open ?? [])
      .filter((s) => s.session_name === "Race")
      .sort((a, b) => Date.parse(a.date_start) - Date.parse(b.date_start));
    // Match on the UTC race date. Never infer a round number from array position.
    const actual = raceSessions.find((s) =>
      planned
        ? new Date(s.date_start).toISOString().slice(0, 10) === planned.date
        : !opts.round &&
          !s.is_cancelled &&
          localDate.format(new Date(s.date_start)) >= date,
    );
    if (!planned && !actual) return undefined;
    const byName = new Map<
      string,
      {
        name: string;
        startUtc?: string;
        endUtc?: string;
        date: string;
        provider: string;
        cancelled: boolean;
      }
    >();
    if (planned) {
      function add(name: string, s: z.infer<typeof slot>) {
        byName.set(name, {
          name,
          date: s.date,
          startUtc: start(s),
          provider: "Jolpica",
          cancelled: false,
        });
      }
      for (const key of Object.keys(phases) as (keyof typeof phases)[]) {
        const s = planned[key];
        if (s) add(phases[key], s);
      }
      add("Race", planned);
    }
    if (actual) {
      for (const s of open ?? []) {
        if (s.meeting_key !== actual.meeting_key) continue;
        const name =
          s.session_name === "Sprint Shootout"
            ? "Sprint Qualifying"
            : s.session_name;
        const old = byName.get(name);
        if (
          old?.startUtc &&
          Date.parse(old.startUtc) !== Date.parse(s.date_start)
        ) {
          warnings.push(name + " differs between providers. Showing OpenF1.");
        }
        byName.set(name, {
          name,
          startUtc: new Date(s.date_start).toISOString(),
          endUtc: s.date_end ?? undefined,
          date: s.date_start.slice(0, 10),
          provider: "OpenF1",
          cancelled: Boolean(s.is_cancelled),
        });
      }
    }
    return {
      race: planned?.raceName ?? actual?.location,
      round: planned?.round,
      sessions: [...byName.values()]
        .sort((a, b) =>
          (a.startUtc ?? a.date).localeCompare(b.startUtc ?? b.date),
        )
        .map((s) => ({
          ...s,
          localStart: s.startUtc
            ? localTime.format(new Date(s.startUtc))
            : null,
        })),
    };
  }
  let result = await season(year);
  if (!result && !opts.round && sources.length) result = await season(year + 1);
  if (!sources.length)
    throw new Error("F1 calendars unavailable. Try again later.");
  if (
    !result &&
    opts.round &&
    !sources.some((s) => s.url.includes("jolpi.ca"))
  ) {
    throw new Error(
      "Jolpica is needed to resolve an exact round. Try a date instead.",
    );
  }
  return {
    ...result,
    sessions: result?.sessions ?? [],
    timezone: opts.timezone,
    warnings,
    sources,
  };
}

export function registerMotorsport(server: McpServer) {
  server.registerTool(
    "get_motorsport_weekend",
    {
      title: "Formula 1 weekend",
      description:
        "Find the next F1 race weekend or a specific round. Includes practice, qualifying, sprint and race sessions when available.",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: true,
      },
      inputSchema: inputs,
    },
    async (args) => {
      try {
        const report = await getWeekend(args);
        const text = [
          report.race
            ? report.race + " · " + report.timezone
            : "No matching race in the available calendars.",
          ...report.sessions.map(
            (s) =>
              "- " +
              s.name +
              ": " +
              (s.localStart ?? s.date + " (time TBD)") +
              (s.cancelled ? " [CANCELLED]" : "") +
              " · " +
              s.provider,
          ),
          ...report.warnings,
          ...report.sources.map((s) => s.url),
        ].join("\n");
        return { content: [{ type: "text", text }], structuredContent: report };
      } catch (error) {
        return {
          isError: true,
          content: [
            {
              type: "text",
              text:
                error instanceof Error ? error.message : "Calendar unavailable",
            },
          ],
        };
      }
    },
  );
}
