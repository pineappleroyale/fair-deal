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
export declare function beaconRandomness(signature: string): string;
/**
 * Verifies a quicknet signature: BLS on G1 with the pinned public key, over the unchained
 * message `SHA-256(u64be(round))` hashed to G1 with RFC 9380. Never throws.
 */
export declare function verifyBeaconSignature(round: number, signature: string): boolean;
/**
 * Verifies a beacon and returns it with its randomness, or `null` when the signature does not
 * verify or a provided `randomness` differs from `SHA-256(signature)`.
 */
export declare function verifyBeacon(beacon: BeaconInput): VerifiedBeacon | null;
/** Minimal `fetch` contract used to reach drand relays. */
export type FetchLike = (url: string, init: {
    readonly signal: AbortSignal;
}) => Promise<{
    readonly ok: boolean;
    readonly status: number;
    json(): Promise<unknown>;
}>;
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
export type BeaconFetchResult = {
    readonly ok: true;
    readonly beacon: VerifiedBeacon;
    readonly relay: string;
    /** Relays that failed before this one. */
    readonly failedAttempts: readonly BeaconFetchAttempt[];
} | {
    readonly ok: false;
    readonly failedAttempts: readonly BeaconFetchAttempt[];
};
/**
 * Fetches quicknet round `round` from the relays, in order, and returns the first beacon whose
 * signature verifies. Relays are untrusted: a relay that fails, times out or returns an invalid
 * beacon is skipped. Returns `ok: false` when no relay returned a valid beacon.
 */
export declare function fetchVerifiedBeacon(round: number, options?: BeaconFetchOptions): Promise<BeaconFetchResult>;
