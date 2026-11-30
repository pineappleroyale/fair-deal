import { describe, expect, it, vi } from "vitest";
import { DRAND_QUICKNET_CHAIN_HASH, DRAND_RELAY_URLS, fetchVerifiedBeacon, type FetchLike } from "../src/index.js";
import { readVector, type QuicknetVector } from "./helpers.js";

const quicknet = readVector<QuicknetVector>("drand-quicknet.json");
const real = quicknet.rounds.find((beacon) => beacon.round === 34425000);
if (real === undefined) {
  throw new Error("missing vector round");
}

const respond = (body: unknown, status = 200) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) });

describe("fetchVerifiedBeacon", () => {
  it("queries the relays in order and returns the first valid beacon", async () => {
    const fetch = vi.fn<FetchLike>((url) =>
      url.startsWith(DRAND_RELAY_URLS[0] as string) ? Promise.reject(new Error("offline")) : respond(real),
    );
    const result = await fetchVerifiedBeacon(real.round, { fetch });
    expect(result).toEqual({
      ok: true,
      beacon: real,
      relay: DRAND_RELAY_URLS[1],
      failedAttempts: [{ relay: DRAND_RELAY_URLS[0], error: "Error: offline" }],
    });
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(
      DRAND_RELAY_URLS.slice(0, 2).map((relay) => `${relay}/${DRAND_QUICKNET_CHAIN_HASH}/public/${real.round}`),
    );
  });

  it("skips relays that return a bad signature, wrong randomness, another round or an error", async () => {
    const other = quicknet.rounds.find((beacon) => beacon.round === 34425001);
    const bodies = [
      respond({ ...real, signature: other?.signature }),
      respond({ ...real, randomness: "00".repeat(32) }),
      respond(other),
      respond({ error: "not found" }, 404),
    ];
    let call = 0;
    const fetch: FetchLike = () => bodies[call++] as ReturnType<FetchLike>;
    const result = await fetchVerifiedBeacon(real.round, { fetch, relays: ["a", "b", "c", "d"] });
    expect(result.ok).toBe(false);
    expect(result.failedAttempts.map((attempt) => attempt.error)).toEqual([
      "Invalid beacon signature or randomness.",
      "Invalid beacon signature or randomness.",
      "Unexpected response body.",
      "HTTP 404",
    ]);
  });

  it("passes a timeout signal to every request", async () => {
    const signals: AbortSignal[] = [];
    const fetch: FetchLike = (_url, init) => {
      signals.push(init.signal);
      return respond(real);
    };
    await fetchVerifiedBeacon(real.round, { fetch, timeoutMs: 5 });
    expect(signals).toHaveLength(1);
    expect(signals[0]).toBeInstanceOf(AbortSignal);
  });

  it("rejects invalid rounds before any request", async () => {
    await expect(fetchVerifiedBeacon(0)).rejects.toThrow(RangeError);
  });
});
