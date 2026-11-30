import { bls12_381 } from "@noble/curves/bls12-381.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, isLowercaseHex, u64be } from "./bytes.js";
import {
  DRAND_FETCH_TIMEOUT_MS,
  DRAND_QUICKNET_CHAIN_HASH,
  DRAND_QUICKNET_PUBLIC_KEY,
  DRAND_QUICKNET_SIGNATURE_DST,
  DRAND_RELAY_URLS,
} from "./constants.js";

const SIGNATURE_BYTES = 48;
const PUBLIC_KEY = hexToBytes(DRAND_QUICKNET_PUBLIC_KEY, 96, "DRAND_QUICKNET_PUBLIC_KEY");

/** A quicknet beacon whose signature verified against the pinned public key. */
export type VerifiedBeacon = {
  readonly round: number;
  /** BLS signature on G1, compressed, lowercase hex. */
  readonly signature: string;
  /** `SHA-256(signature)`, lowercase hex. */
  readonly randomness: string;
};

/** A beacon as returned by a relay. Only `round` and `signature` are trusted after verification. */
export type BeaconInput = {
  readonly round: number;
  readonly signature: string;
  readonly randomness?: string;
};

/** `randomness(R) = SHA-256(signature(R))` for a 48-byte signature in lowercase hex. */
export function beaconRandomness(signature: string): string {
  return bytesToHex(sha256(hexToBytes(signature, SIGNATURE_BYTES, "signature")));
}

/**
 * Verifies a quicknet signature: BLS on G1 with the pinned public key, over the unchained
 * message `SHA-256(u64be(round))` hashed to G1 with RFC 9380. Never throws.
 */
export function verifyBeaconSignature(round: number, signature: string): boolean {
  if (!Number.isSafeInteger(round) || round < 1 || !isLowercaseHex(signature, SIGNATURE_BYTES)) {
    return false;
  }
  try {
    const message = bls12_381.shortSignatures.hash(sha256(u64be(round)), DRAND_QUICKNET_SIGNATURE_DST);
    return bls12_381.shortSignatures.verify(hexToBytes(signature, SIGNATURE_BYTES, "signature"), message, PUBLIC_KEY);
  } catch {
    return false;
  }
}

/**
 * Verifies a beacon and returns it with its randomness, or `null` when the signature does not
 * verify or a provided `randomness` differs from `SHA-256(signature)`.
 */
export function verifyBeacon(beacon: BeaconInput): VerifiedBeacon | null {
  if (!verifyBeaconSignature(beacon.round, beacon.signature)) {
    return null;
  }
  const randomness = beaconRandomness(beacon.signature);
  if (beacon.randomness !== undefined && beacon.randomness !== randomness) {
    return null;
  }
  return Object.freeze({ round: beacon.round, signature: beacon.signature, randomness });
}

/** Minimal `fetch` contract used to reach drand relays. */
export type FetchLike = (
  url: string,
  init: { readonly signal: AbortSignal },
) => Promise<{ readonly ok: boolean; readonly status: number; json(): Promise<unknown> }>;

export type BeaconFetchOptions = {
  /** Relay base URLs, tried in order. Defaults to {@link DRAND_RELAY_URLS}. */
  readonly relays?: readonly string[];
  /** Per-relay timeout in milliseconds. Defaults to {@link DRAND_FETCH_TIMEOUT_MS}. */
  readonly timeoutMs?: number;
  /** Defaults to the global `fetch`. */
  readonly fetch?: FetchLike;
};

export type BeaconFetchAttempt = {
  readonly relay: string;
  readonly error: string;
};

export type BeaconFetchResult =
  | {
      readonly ok: true;
      readonly beacon: VerifiedBeacon;
      readonly relay: string;
      /** Relays that failed before this one. */
      readonly failedAttempts: readonly BeaconFetchAttempt[];
    }
  | { readonly ok: false; readonly failedAttempts: readonly BeaconFetchAttempt[] };

const describeError = (error: unknown): string =>
  error instanceof Error ? `${error.name}: ${error.message}` : String(error);

/**
 * Fetches quicknet round `round` from the relays, in order, and returns the first beacon whose
 * signature verifies. Relays are untrusted: a relay that fails, times out or returns an invalid
 * beacon is skipped. Returns `ok: false` when no relay returned a valid beacon.
 */
export async function fetchVerifiedBeacon(
  round: number,
  options: BeaconFetchOptions = {},
): Promise<BeaconFetchResult> {
  if (!Number.isSafeInteger(round) || round < 1) {
    throw new RangeError(`drand round must be a positive safe integer, got ${round}.`);
  }
  const relays = options.relays ?? DRAND_RELAY_URLS;
  const timeoutMs = options.timeoutMs ?? DRAND_FETCH_TIMEOUT_MS;
  const fetchFn: FetchLike = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
  const failedAttempts: BeaconFetchAttempt[] = [];

  for (const relay of relays) {
    const url = `${relay.replace(/\/+$/, "")}/${DRAND_QUICKNET_CHAIN_HASH}/public/${round}`;
    try {
      const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
      if (!response.ok) {
        failedAttempts.push({ relay, error: `HTTP ${response.status}` });
        continue;
      }
      const body: unknown = await response.json();
      const fields = typeof body === "object" && body !== null ? (body as Record<string, unknown>) : {};
      if (fields["round"] !== round || typeof fields["signature"] !== "string") {
        failedAttempts.push({ relay, error: "Unexpected response body." });
        continue;
      }
      const beacon = verifyBeacon({
        round,
        signature: fields["signature"],
        ...(typeof fields["randomness"] === "string" ? { randomness: fields["randomness"] } : {}),
      });
      if (beacon === null) {
        failedAttempts.push({ relay, error: "Invalid beacon signature or randomness." });
        continue;
      }
      return { ok: true, beacon, relay, failedAttempts };
    } catch (error) {
      failedAttempts.push({ relay, error: describeError(error) });
    }
  }
  return { ok: false, failedAttempts };
}
