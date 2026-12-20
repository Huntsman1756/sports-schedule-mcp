import type { AppConfig } from "../config.js";
import type { SportsProviderAdapter } from "../types.js";
import { FootballDataAdapter } from "./football-data.js";
import { IcsProviderAdapter } from "./ics.js";
import { JolpicaF1Adapter } from "./jolpica-f1.js";
import { OpenFootballAdapter } from "./openfootball.js";
import { TheSportsDBAdapter } from "./thesportsdb.js";

/**
 * Instantiates known sports provider adapters and orders them according to
 * `config.providers.priority`. Includes unconfigured adapters so callers can
 * inspect `isConfigured()` and report status or fall back cleanly.
 */
export function createProviders(
  config: AppConfig,
  fetchFn?: typeof fetch,
): SportsProviderAdapter[] {
  const byId = new Map<string, SportsProviderAdapter>([
    [
      "football-data",
      new FootballDataAdapter({
        apiKey: config.providers.footballData.apiKey,
        baseUrl: config.providers.footballData.baseUrl,
        fetchFn,
      }),
    ],
    [
      "jolpica-f1",
      new JolpicaF1Adapter({
        baseUrl: config.providers.jolpicaF1.baseUrl,
        fetchFn,
      }),
    ],
    ["openfootball", new OpenFootballAdapter({ fetchFn })],
    [
      "ics",
      new IcsProviderAdapter({
        feeds: config.providers.ics.feeds,
        fetchFn,
      }),
    ],
    [
      "thesportsdb",
      new TheSportsDBAdapter({
        apiKey: config.providers.theSportsDb.apiKey,
        baseUrl: config.providers.theSportsDb.baseUrl,
        fetchFn,
      }),
    ],
  ]);

  const ordered: SportsProviderAdapter[] = [];
  const seen = new Set<string>();

  for (const id of config.providers.priority) {
    const normalized = id.trim().toLowerCase();
    if (seen.has(normalized)) continue;
    const adapter = byId.get(normalized);
    if (adapter) {
      ordered.push(adapter);
      seen.add(normalized);
    }
  }

  for (const [id, adapter] of byId) {
    if (!seen.has(id)) {
      ordered.push(adapter);
    }
  }

  return ordered;
}
