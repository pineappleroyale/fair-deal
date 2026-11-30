import { bls12_381 } from "@noble/curves/bls12-381.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, hexToBytes, isLowercaseHex, u64be } from "./bytes.js";
import { DRAND_FETCH_TIMEOUT_MS, DRAND_QUICKNET_CHAIN_HASH, DRAND_QUICKNET_PUBLIC_KEY, DRAND_QUICKNET_SIGNATURE_DST, DRAND_RELAY_URLS, } from "./constants.js";
const SIGNATURE_BYTES = 48;
const PUBLIC_KEY = hexToBytes(DRAND_QUICKNET_PUBLIC_KEY, 96, "DRAND_QUICKNET_PUBLIC_KEY");
/** `randomness(R) = SHA-256(signature(R))` for a 48-byte signature in lowercase hex. */
export function beaconRandomness(signature) {
    return bytesToHex(sha256(hexToBytes(signature, SIGNATURE_BYTES, "signature")));
}
/**
 * Verifies a quicknet signature: BLS on G1 with the pinned public key, over the unchained
 * message `SHA-256(u64be(round))` hashed to G1 with RFC 9380. Never throws.
 */
export function verifyBeaconSignature(round, signature) {
    if (!Number.isSafeInteger(round) || round < 1 || !isLowercaseHex(signature, SIGNATURE_BYTES)) {
        return false;
    }
    try {
        const message = bls12_381.shortSignatures.hash(sha256(u64be(round)), DRAND_QUICKNET_SIGNATURE_DST);
        return bls12_381.shortSignatures.verify(hexToBytes(signature, SIGNATURE_BYTES, "signature"), message, PUBLIC_KEY);
    }
    catch {
        return false;
    }
}
/**
 * Verifies a beacon and returns it with its randomness, or `null` when the signature does not
 * verify or a provided `randomness` differs from `SHA-256(signature)`.
 */
export function verifyBeacon(beacon) {
    if (!verifyBeaconSignature(beacon.round, beacon.signature)) {
        return null;
    }
    const randomness = beaconRandomness(beacon.signature);
    if (beacon.randomness !== undefined && beacon.randomness !== randomness) {
        return null;
    }
    return Object.freeze({ round: beacon.round, signature: beacon.signature, randomness });
}
const describeError = (error) => error instanceof Error ? `${error.name}: ${error.message}` : String(error);
/**
 * Fetches quicknet round `round` from the relays, in order, and returns the first beacon whose
 * signature verifies. Relays are untrusted: a relay that fails, times out or returns an invalid
 * beacon is skipped. Returns `ok: false` when no relay returned a valid beacon.
 */
export async function fetchVerifiedBeacon(round, options = {}) {
    if (!Number.isSafeInteger(round) || round < 1) {
        throw new RangeError(`drand round must be a positive safe integer, got ${round}.`);
    }
    const relays = options.relays ?? DRAND_RELAY_URLS;
    const timeoutMs = options.timeoutMs ?? DRAND_FETCH_TIMEOUT_MS;
    const fetchFn = options.fetch ?? ((url, init) => globalThis.fetch(url, init));
    const failedAttempts = [];
    for (const relay of relays) {
        const url = `${relay.replace(/\/+$/, "")}/${DRAND_QUICKNET_CHAIN_HASH}/public/${round}`;
        try {
            const response = await fetchFn(url, { signal: AbortSignal.timeout(timeoutMs) });
            if (!response.ok) {
                failedAttempts.push({ relay, error: `HTTP ${response.status}` });
                continue;
            }
            const body = await response.json();
            const fields = typeof body === "object" && body !== null ? body : {};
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
        }
        catch (error) {
            failedAttempts.push({ relay, error: describeError(error) });
        }
    }
    return { ok: false, failedAttempts };
}
