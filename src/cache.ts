interface CacheEntry<V> {
  value: V;
  expiresAt: number;
}

/**
 * In-memory TTL cache with oldest-entry eviction and in-flight request deduplication.
 */
export class TtlCache<T = unknown> {
  private readonly maxEntries: number;
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly inFlight = new Map<string, Promise<unknown>>();
  private generation = 0;

  constructor(maxEntries = 1000) {
    this.maxEntries = Math.max(0, Math.floor(maxEntries));
  }

  get<V = T>(key: string): V | undefined {
    const entry = this.entries.get(key);
    if (!entry) {
      return undefined;
    }

    if (entry.expiresAt <= Date.now()) {
      this.entries.delete(key);
      return undefined;
    }

    return entry.value as V;
  }

  set<V = T>(key: string, value: V, ttlSeconds: number): void {
    this.pruneExpired();

    if (this.maxEntries <= 0 || ttlSeconds <= 0 || !Number.isFinite(ttlSeconds)) {
      this.entries.delete(key);
      return;
    }

    // Delete first so re-inserting moves the key to the newest position.
    this.entries.delete(key);

    while (this.entries.size >= this.maxEntries) {
      const oldestKey = this.entries.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.entries.delete(oldestKey);
    }

    this.entries.set(key, {
      value,
      expiresAt: Date.now() + ttlSeconds * 1000,
    });
  }

  delete(key: string): void {
    this.entries.delete(key);
  }

  clear(): void {
    this.generation += 1;
    this.entries.clear();
  }

  size(): number {
    this.pruneExpired();
    return this.entries.size;
  }

  async getOrSet<V = T>(
    key: string,
    ttlSeconds: number | ((value: V) => number),
    loader: () => Promise<V>,
  ): Promise<{ value: V; cached: boolean }> {
    const existing = this.entries.get(key);
    if (existing) {
      if (existing.expiresAt > Date.now()) {
        return { value: existing.value as V, cached: true };
      }
      this.entries.delete(key);
    }

    let pending = this.inFlight.get(key) as Promise<V> | undefined;
    if (!pending) {
      const gen = this.generation;
      pending = (async () => {
        try {
          const value = await loader();
          if (this.generation === gen) {
            this.set(
              key,
              value,
              typeof ttlSeconds === "function" ? ttlSeconds(value) : ttlSeconds,
            );
          }
          return value;
        } finally {
          this.inFlight.delete(key);
        }
      })();
      this.inFlight.set(key, pending);
    }

    const value = await pending;
    return { value, cached: false };
  }

  private pruneExpired(): void {
    const now = Date.now();
    for (const [key, entry] of this.entries.entries()) {
      if (entry.expiresAt <= now) {
        this.entries.delete(key);
      }
    }
  }
}
