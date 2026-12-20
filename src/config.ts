import fs from "node:fs";
import path from "node:path";
import { z } from "zod";

export const TransportModeSchema = z.enum(["stdio", "http"]);
export type TransportMode = z.infer<typeof TransportModeSchema>;

export const AppConfigSchema = z.object({
  transport: TransportModeSchema.default("stdio"),
  http: z
    .object({
      host: z.string().min(1).default("127.0.0.1"),
      port: z.number().int().min(1).max(65535).default(3000),
      path: z.string().startsWith("/").default("/mcp"),
    })
    .default({}),
  defaultTimezone: z.string().min(1).default("Europe/Madrid"),
  cache: z
    .object({
      scheduleTtlSeconds: z.number().int().min(10).default(900),
      metadataTtlSeconds: z.number().int().min(60).default(21600),
      maxEntries: z.number().int().min(50).default(1000),
    })
    .default({}),
  providers: z
    .object({
      priority: z
        .array(z.string().min(1))
        .min(1)
        .default(["football-data", "thesportsdb"]),
      footballData: z
        .object({
          apiKey: z.string().optional(),
          baseUrl: z.string().url().default("https://api.football-data.org/v4"),
        })
        .default({}),
      theSportsDb: z
        .object({
          apiKey: z.string().min(1).default("123"),
          baseUrl: z
            .string()
            .url()
            .default("https://www.thesportsdb.com/api/v1/json"),
        })
        .default({}),
    })
    .default({}),
});

export type AppConfig = z.infer<typeof AppConfigSchema>;

export interface CliOverrides {
  transport?: TransportMode;
  host?: string;
  port?: number;
  httpPath?: string;
  configPath?: string;
  timezone?: string;
}

function parseOptionalInt(value: string | undefined): number | undefined {
  if (!value || value.trim() === "") return undefined;
  const parsed = Number.parseInt(value, 10);
  return Number.isNaN(parsed) ? undefined : parsed;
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
  const configFile = overrides.configPath ?? env.MCPDEPORTES_CONFIG;
  const fileConfig =
    configFile && configFile.trim() !== "" ? readJsonConfigFile(configFile) : {};

  const envProviders = env.MCPDEPORTES_PROVIDERS
    ? env.MCPDEPORTES_PROVIDERS.split(",")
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

  const merged = {
    ...fileConfig,
    ...stripUndefined({
      transport: overrides.transport ?? env.MCPDEPORTES_TRANSPORT,
      defaultTimezone: overrides.timezone ?? env.MCPDEPORTES_TIMEZONE,
    }),
    http: {
      ...fileHttp,
      ...stripUndefined({
        host: overrides.host ?? env.MCPDEPORTES_HOST,
        port: overrides.port ?? parseOptionalInt(env.MCPDEPORTES_PORT),
        path: overrides.httpPath ?? env.MCPDEPORTES_HTTP_PATH,
      }),
    },
    cache: {
      ...fileCache,
      ...stripUndefined({
        scheduleTtlSeconds: parseOptionalInt(env.MCPDEPORTES_CACHE_TTL_SCHEDULES),
        metadataTtlSeconds: parseOptionalInt(env.MCPDEPORTES_CACHE_TTL_METADATA),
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
          apiKey:
            env.FOOTBALL_DATA_API_KEY && env.FOOTBALL_DATA_API_KEY.trim() !== ""
              ? env.FOOTBALL_DATA_API_KEY.trim()
              : undefined,
        }),
      },
      theSportsDb: {
        ...fileTheSportsDb,
        ...stripUndefined({
          apiKey:
            env.THESPORTSDB_API_KEY && env.THESPORTSDB_API_KEY.trim() !== ""
              ? env.THESPORTSDB_API_KEY.trim()
              : undefined,
        }),
      },
    },
  };

  return AppConfigSchema.parse(merged);
}
