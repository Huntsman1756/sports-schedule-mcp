import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { TtlCache } from "../src/cache.js";

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("TtlCache", () => {
  it("stores and retrieves values, supports delete and size", () => {
    const cache = new TtlCache<string>(10);

    assert.equal(cache.get("missing"), undefined);
    assert.equal(cache.size(), 0);

    cache.set("k1", "v1", 60);
    cache.set("k2", "v2", 60);

    assert.equal(cache.get("k1"), "v1");
    assert.equal(cache.get("k2"), "v2");
    assert.equal(cache.size(), 2);

    cache.set("k1", "v1-updated", 60);
    assert.equal(cache.get("k1"), "v1-updated");

    cache.delete("k1");
    assert.equal(cache.get("k1"), undefined);
    assert.equal(cache.size(), 1);
  });

  it("ignores entries with non-positive TTL or zero maxEntries", () => {
    const cache = new TtlCache<string>(10);
    cache.set("zero", "val", 0);
    cache.set("neg", "val", -5);
    cache.set("inf", "val", Number.POSITIVE_INFINITY);
    assert.equal(cache.size(), 0);

    const disabledCache = new TtlCache<string>(0);
    disabledCache.set("k", "val", 60);
    assert.equal(disabledCache.get("k"), undefined);
    assert.equal(disabledCache.size(), 0);
  });

  it("expires entries after TTL elapses", (t) => {
    t.mock.timers.enable({ apis: ["Date"], now: 1_000_000 });

    const cache = new TtlCache<string>(10);
    cache.set("ephemeral", "hello", 5);

    assert.equal(cache.get("ephemeral"), "hello");

    t.mock.timers.tick(4_999);
    assert.equal(cache.get("ephemeral"), "hello");

    t.mock.timers.tick(1);
    assert.equal(cache.get("ephemeral"), undefined);
    assert.equal(cache.size(), 0);
  });

  it("evicts oldest entries when exceeding maxEntries and refreshes order on re-set", () => {
    const cache = new TtlCache<number>(2);

    cache.set("a", 1, 60);
    cache.set("b", 2, 60);
    assert.equal(cache.size(), 2);

    // Re-setting "a" moves it to newest; "b" becomes the oldest.
    cache.set("a", 10, 60);
    cache.set("c", 3, 60);

    assert.equal(cache.size(), 2);
    assert.equal(cache.get("b"), undefined);
    assert.equal(cache.get("a"), 10);
    assert.equal(cache.get("c"), 3);

    // Next insertion evicts "a".
    cache.set("d", 4, 60);
    assert.equal(cache.get("a"), undefined);
    assert.equal(cache.get("c"), 3);
    assert.equal(cache.get("d"), 4);
  });

  it("clear() empties entries and prevents pre-clear in-flight writes from populating cache", async () => {
    const cache = new TtlCache<string>(10);
    cache.set("existing", "value", 60);
    assert.equal(cache.size(), 1);

    cache.clear();
    assert.equal(cache.get("existing"), undefined);
    assert.equal(cache.size(), 0);

    const deferred = createDeferred<string>();
    const pending = cache.getOrSet("inflight-key", 60, () => deferred.promise);

    cache.clear();
    deferred.resolve("stale-result");

    const result = await pending;
    assert.deepEqual(result, { value: "stale-result", cached: false });
    assert.equal(cache.get("inflight-key"), undefined);
    assert.equal(cache.size(), 0);
  });

  it("deduplicates concurrent getOrSet calls and serves subsequent calls from cache", async () => {
    const cache = new TtlCache<string>(10);
    const deferred = createDeferred<string>();
    let loaderCalls = 0;

    const loader = (): Promise<string> => {
      loaderCalls += 1;
      return deferred.promise;
    };

    const p1 = cache.getOrSet("schedule:1", 60, loader);
    const p2 = cache.getOrSet("schedule:1", 60, loader);

    assert.equal(loaderCalls, 1);

    deferred.resolve("match-data");
    const [r1, r2] = await Promise.all([p1, p2]);

    assert.deepEqual(r1, { value: "match-data", cached: false });
    assert.deepEqual(r2, { value: "match-data", cached: false });
    assert.equal(loaderCalls, 1);

    const r3 = await cache.getOrSet("schedule:1", 60, loader);
    assert.deepEqual(r3, { value: "match-data", cached: true });
    assert.equal(loaderCalls, 1);
  });

  it("cleans up in-flight state when loader rejects so retries succeed", async () => {
    const cache = new TtlCache<string>(10);
    const deferred = createDeferred<string>();
    let attempt = 0;

    const failingLoader = (): Promise<string> => {
      attempt += 1;
      if (attempt === 1) {
        return deferred.promise;
      }
      return Promise.resolve("recovered");
    };

    const p1 = cache.getOrSet("retry-key", 60, failingLoader);
    const p2 = cache.getOrSet("retry-key", 60, failingLoader);
    assert.equal(attempt, 1);

    deferred.reject(new Error("upstream failure"));

    await assert.rejects(p1, /upstream failure/);
    await assert.rejects(p2, /upstream failure/);
    assert.equal(cache.get("retry-key"), undefined);

    const retryResult = await cache.getOrSet("retry-key", 60, failingLoader);
    assert.equal(attempt, 2);
    assert.deepEqual(retryResult, { value: "recovered", cached: false });

    const cachedResult = await cache.getOrSet("retry-key", 60, failingLoader);
    assert.equal(attempt, 2);
    assert.deepEqual(cachedResult, { value: "recovered", cached: true });
  });
});
