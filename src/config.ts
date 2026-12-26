import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { SUPPORTED_SPORTS } from "./types.js";

export const TransportModeSchema = z.enum(["stdio", "http"]);
export type TransportMode = z.infer<typeof TransportModeSchema>;

const HttpConfigSchema = z.object({
  host: z.string().min(1).default("127.0.0.1"),
  port: z.number().int().min(1).max(65535).default(3000),
  path: z.string().startsWith("/").default("/mcp"),
  allowedOrigin: z.url().refine((value) => {
    if (!URL.canParse(value)) return false;
    const url = new URL(value);
    return ["https:", "http:"].includes(url.protocol) && url.origin === value;
  }, "Expected an HTTP(S) origin without a path or trailing slash").optional(),
  authToken: z.string().min(1).optional(),
});

const CacheConfigSchema = z.object({
  scheduleTtlSeconds: z.number().int().min(10).default(900),
  metadataTtlSeconds: z.number().int().min(60).default(21600),
  maxEntries: z.number().int().min(50).default(1000),
});

const HistoryConfigSchema = z.object({
  /** JSON Lines file for detected schedule changes. Nothing is stored when unset. */
  file: z.string().min(1).optional(),
});

const FootballDataConfigSchema = z.object({
  apiKey: z.string().optional(),
  baseUrl: z.string().url().default("https://api.football-data.org/v4"),
});

const TheSportsDbConfigSchema = z.object({
  apiKey: z.string().min(1).default("123"),
  baseUrl: z
    .string()
    .url()
    .default("https://www.thesportsdb.com/api/v1/json"),
});

const JolpicaF1ConfigSchema = z.object({
  baseUrl: z.string().url().default("https://api.jolpi.ca/ergast/f1"),
});

export const IcsFeedConfigSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(1),
  sport: z.enum(SUPPORTED_SPORTS).default("football"),
  url: z
    .string()
    .url()
    .refine(
      (u) => u.startsWith("https://") || u.startsWith("http://"),
      "ICS feed URL must use http:// or https://",
    ),
  teamName: z.string().min(1).optional(),
});

export type IcsFeedConfig = z.infer<typeof IcsFeedConfigSchema>;

const IcsConfigSchema = z.object({
  feeds: z.array(IcsFeedConfigSchema).default([]),
});

const ProvidersConfigSchema = z.object({
  priority: z
    .array(z.string().min(1))
    .min(1)
    .default(["football-data", "openfootball", "jolpica-f1", "ics", "thesportsdb"]),
  footballData: FootballDataConfigSchema.prefault({}),
  jolpicaF1: JolpicaF1ConfigSchema.prefault({}),
  ics: IcsConfigSchema.prefault({}),
  theSportsDb: TheSportsDbConfigSchema.prefault({}),
});

export const AppConfigSchema = z.object({
  transport: TransportModeSchema.default("stdio"),
  http: HttpConfigSchema.prefault({}),
  defaultTimezone: z.string().min(1).default("Europe/Madrid"),
  cache: CacheConfigSchema.prefault({}),
  history: HistoryConfigSchema.prefault({}),
  providers: ProvidersConfigSchema.prefault({}),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export interface CliOverrides {
  transport?: TransportMode;
  host?: string;
  port?: number;
  httpPath?: string;
  authToken?: string;
  configPath?: string;
  timezone?: string;
}

function parseOptionalInt(value: string | undefined): number | undefined {
  if (!value || value.trim() === "") return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
}

function parseOptionalString(value: string | undefined): string | undefined {
  if (!value || value.trim() === "") return undefined;
  return value.trim();
}

function parseOptionalIcsFeeds(value: string | undefined): unknown[] | undefined {
  if (!value || value.trim() === "") return undefined;
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) {
    throw new Error("SPORTS_MCP_ICS_FEEDS must be a JSON array of feed objects.");
  }
  return parsed;
}

function readJsonConfigFile(filePath: string): Record<string, unknown> {
  const resolved = path.resolve(filePath);
  const raw = fs.readFileSync(resolved, "utf-8");
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Config file at ${resolved} must contain a JSON object.`);
  }
  return parsed as Record<string, unknown>;
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Partial<T> {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(obj)) {
    if (value !== undefined) {
      result[key] = value;
    }
  }
  return result as Partial<T>;
}

export function loadConfig(
  overrides: CliOverrides = {},
  env: NodeJS.ProcessEnv = process.env,
): AppConfig {
  const configFile = overrides.configPath ?? env.SPORTS_MCP_CONFIG;
  const fileConfig =
    configFile && configFile.trim() !== "" ? readJsonConfigFile(configFile) : {};

  const envProviders = env.SPORTS_MCP_PROVIDERS
    ? env.SPORTS_MCP_PROVIDERS.split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    : undefined;

  const fileHttp =
    typeof fileConfig.http === "object" && fileConfig.http !== null
      ? (fileConfig.http as Record<string, unknown>)
      : {};
  const fileCache =
    typeof fileConfig.cache === "object" && fileConfig.cache !== null
      ? (fileConfig.cache as Record<string, unknown>)
      : {};
  const fileHistory =
    typeof fileConfig.history === "object" && fileConfig.history !== null
      ? (fileConfig.history as Record<string, unknown>)
      : {};
  const fileProviders =
    typeof fileConfig.providers === "object" && fileConfig.providers !== null
      ? (fileConfig.providers as Record<string, unknown>)
      : {};
  const fileFootballData =
    typeof fileProviders.footballData === "object" &&
    fileProviders.footballData !== null
      ? (fileProviders.footballData as Record<string, unknown>)
      : {};
  const fileTheSportsDb =
    typeof fileProviders.theSportsDb === "object" &&
    fileProviders.theSportsDb !== null
      ? (fileProviders.theSportsDb as Record<string, unknown>)
      : {};
  const fileJolpicaF1 =
    typeof fileProviders.jolpicaF1 === "object" &&
    fileProviders.jolpicaF1 !== null
      ? (fileProviders.jolpicaF1 as Record<string, unknown>)
      : {};
  const fileIcs =
    typeof fileProviders.ics === "object" && fileProviders.ics !== null
      ? (fileProviders.ics as Record<string, unknown>)
      : {};

  const merged = {
    ...fileConfig,
    ...stripUndefined({
      transport: overrides.transport ?? env.SPORTS_MCP_TRANSPORT,
      defaultTimezone: overrides.timezone ?? env.SPORTS_MCP_TIMEZONE,
    }),
    http: {
      ...fileHttp,
      ...stripUndefined({
        host: overrides.host ?? env.SPORTS_MCP_HOST,
        port: overrides.port ?? parseOptionalInt(env.SPORTS_MCP_PORT),
        path: overrides.httpPath ?? env.SPORTS_MCP_HTTP_PATH,
        allowedOrigin: parseOptionalString(env.SPORTS_MCP_ALLOWED_ORIGIN),
        authToken:
          overrides.authToken ?? parseOptionalString(env.SPORTS_MCP_AUTH_TOKEN),
      }),
    },
    cache: {
      ...fileCache,
      ...stripUndefined({
        scheduleTtlSeconds: parseOptionalInt(env.SPORTS_MCP_CACHE_TTL_SCHEDULES),
        metadataTtlSeconds: parseOptionalInt(env.SPORTS_MCP_CACHE_TTL_METADATA),
      }),
    },
    history: {
      ...fileHistory,
      ...stripUndefined({
        file: parseOptionalString(env.SPORTS_MCP_HISTORY_FILE),
      }),
    },
    providers: {
      ...fileProviders,
      ...stripUndefined({
        priority: envProviders,
      }),
      footballData: {
        ...fileFootballData,
        ...stripUndefined({
          apiKey: parseOptionalString(env.FOOTBALL_DATA_API_KEY),
        }),
      },
      jolpicaF1: {
        ...fileJolpicaF1,
        ...stripUndefined({
          baseUrl: parseOptionalString(env.JOLPICA_F1_BASE_URL),
        }),
      },
      ics: {
        ...fileIcs,
        ...stripUndefined({
          feeds: parseOptionalIcsFeeds(env.SPORTS_MCP_ICS_FEEDS),
        }),
      },
      theSportsDb: {
        ...fileTheSportsDb,
        ...stripUndefined({
          apiKey: parseOptionalString(env.THESPORTSDB_API_KEY),
        }),
      },
    },
  };

  return AppConfigSchema.parse(merged);
}
