import { type BeaconFetchOptions, type BeaconFetchResult, type BeaconInput } from "./beacon.js";
import { type DeckCardCode } from "./cards.js";
import { type DealContext, type PullRef } from "./deal-plan.js";
import { type HandDeal } from "./derive.js";
/** One pull of the viewer, as received. */
export type ProofPull = {
    readonly kind: "street";
    readonly street: number;
    readonly cards: readonly string[];
} | {
    readonly kind: "fantasyland";
    readonly cards: readonly string[];
};
/** An opponent's final board. */
export type ProofBoard = {
    readonly top: readonly string[];
    readonly middle: readonly string[];
    readonly bottom: readonly string[];
};
/** Hand status reported by the game: dealt, voided by test tooling, or never dealt. */
export type ProofHandStatus = "derived" | "void" | "awaiting_beacon";
export type ProofHand = {
    readonly number: number;
    readonly handId: string;
    readonly status: ProofHandStatus;
    readonly context: DealContext;
    /** The viewer's pulls as received, or `null` when the hand is missing from the device journal. */
    readonly ownPulls: readonly ProofPull[] | null;
    /** Final boards of other seats, keyed by seat number. */
    readonly opponentFinalBoards: Readonly<Record<string, ProofBoard>>;
};
/** A parsed `fair-deal-proof` file, format version 1. */
export type FairDealProof = {
    readonly format: "fair-deal-proof";
    readonly formatVersion: 1;
    readonly algorithm: "pineapple-deck-v1";
    readonly drandChainHash: string;
    readonly matchId: string;
    readonly roundId: string;
    readonly viewerSeat: number;
    readonly commitment: string;
    readonly drandRound: number;
    /** RFC 3339 UTC timestamp (device clock) of the first receipt of the commitment, or `null`. */
    readonly commitmentReceivedAt: string | null;
    /** Latest drand round returned by a relay right after receipt, or `null`. */
    readonly drandLatestRoundAtReceipt: number | null;
    readonly serverSeed: string;
    readonly hands: readonly ProofHand[];
};
/** Thrown by {@link parseProof} when the input is not a well-formed version 1 proof. */
export declare class ProofFormatError extends Error {
    /** JSON path of the offending value, for example `$.hands[0].context.seats`. */
    readonly path: string;
    constructor(path: string, message: string);
}
/**
 * Validates the structure of a proof (an already parsed JSON value) and returns a typed, frozen
 * copy. Throws {@link ProofFormatError} for a malformed proof, an unknown format version, another
 * algorithm or another drand chain. Values that only the deal checks can judge (seat ranges,
 * hand numbers, card codes) are not rejected here: they are reported by {@link verifyProof}.
 */
export declare function parseProof(input: unknown): FairDealProof;
/** Per-hand status. */
export type HandStatus = "verified" | "not_attested" | "failed" | "not_applicable";
/** Check 1: `SHA-256(serverSeed)` equals the commitment. */
export type CommitmentCheck = {
    readonly passed: boolean;
    readonly computed: string;
};
/** Check 2: the drand beacon verified against the pinned public key. */
export type BeaconCheck = {
    readonly passed: true;
    readonly signature: string;
    readonly randomness: string;
} | {
    readonly passed: false;
    readonly reason: "unavailable" | "round_mismatch" | "invalid_beacon";
};
export type TimingIssue = "receipt_time_missing" | "received_at_or_after_round_time" | "relay_round_already_published";
/** Check 3: the commitment was received before the drand round existed. */
export type TimingCheck = {
    readonly attested: boolean;
    readonly issues: readonly TimingIssue[];
};
/** Round consistency: hand numbers run from 1 without gaps or duplicates. */
export type ConsistencyCheck = {
    readonly passed: boolean;
    readonly handNumbers: readonly number[];
};
/** A discrepancy found by check 4 for one hand. */
export type HandIssue = {
    readonly code: "invalid_context";
    readonly message: string;
} | {
    readonly code: "viewer_seat_out_of_range";
    readonly seat: number;
} | {
    readonly code: "pull_mismatch";
    readonly pull: PullRef;
    readonly recorded: readonly string[];
    readonly planned: readonly DeckCardCode[] | null;
} | {
    readonly code: "board_seat_out_of_range";
    readonly seat: number;
} | {
    readonly code: "board_cards_not_allocated";
    readonly seat: number;
    readonly cards: readonly string[];
};
export type NotAttestedReason = "beacon_unavailable" | "timing_not_attested" | "not_in_journal";
export type HandReport = {
    readonly number: number;
    readonly handId: string;
    readonly status: HandStatus;
    /** Why the hand is not attested; empty unless `status` is `"not_attested"`. */
    readonly notAttestedReasons: readonly NotAttestedReason[];
    /** Check 4 discrepancies. */
    readonly issues: readonly HandIssue[];
    /** Recomputed deal, or `null` when it cannot be computed or the hand is not applicable. */
    readonly deal: HandDeal | null;
};
export type ProofReport = {
    readonly commitment: CommitmentCheck;
    readonly beacon: BeaconCheck;
    readonly timing: TimingCheck;
    readonly consistency: ConsistencyCheck;
    readonly hands: readonly HandReport[];
    readonly counts: Readonly<Record<HandStatus, number>>;
};
/**
 * Runs the checks of a proof against a drand beacon fetched by the caller (`null` when no relay
 * returned one) and returns the round checks and per-hand statuses:
 *
 * - `not_applicable`: the hand is `void` or was never dealt (`awaiting_beacon`);
 * - `failed`: the commitment does not match, hand numbers are inconsistent, or the recomputed
 *   deal does not contain a recorded pull or an opponent board;
 * - `not_attested`: otherwise, when the beacon is unavailable or does not verify, the timing
 *   cannot be attested, or the hand is missing from the journal;
 * - `verified`: every check passes.
 */
export declare function verifyProof(proof: FairDealProof, beacon: BeaconInput | null): ProofReport;
/**
 * Fetches the proof's drand round from the relays ({@link fetchVerifiedBeacon}) and runs
 * {@link verifyProof}. A relay failure never fails a hand: without a valid beacon, hands are
 * at best `not_attested`.
 */
export declare function fetchBeaconAndVerifyProof(proof: FairDealProof, options?: BeaconFetchOptions): Promise<{
    readonly report: ProofReport;
    readonly beaconFetch: BeaconFetchResult;
}>;
