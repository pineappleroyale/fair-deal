import { fetchVerifiedBeacon, verifyBeacon, type BeaconFetchOptions, type BeaconFetchResult, type BeaconInput } from "./beacon.js";
import { isLowercaseHex, utf8 } from "./bytes.js";
import { isCoreMode, isDeckMode, type DeckCardCode } from "./cards.js";
import {
  DRAND_QUICKNET_CHAIN_HASH,
  FAIR_DEAL_ALGORITHM,
  FAIR_DEAL_PROOF_FORMAT,
  FAIR_DEAL_PROOF_FORMAT_VERSION,
} from "./constants.js";
import { getPlannedCards, getSeatCards, type DealContext, type PullRef } from "./deal-plan.js";
import { computeCommitment, deriveHandDeal, type HandDeal } from "./derive.js";
import { timeOf } from "./drand-round.js";

// ---------------------------------------------------------------------------
// Proof format (version 1)
// ---------------------------------------------------------------------------

/** One pull of the viewer, as received. */
export type ProofPull =
  | { readonly kind: "street"; readonly street: number; readonly cards: readonly string[] }
  | { readonly kind: "fantasyland"; readonly cards: readonly string[] };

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
export class ProofFormatError extends Error {
  /** JSON path of the offending value, for example `$.hands[0].context.seats`. */
  readonly path: string;

  constructor(path: string, message: string) {
    super(`${path}: ${message}`);
    this.name = "ProofFormatError";
    this.path = path;
  }
}

const SEAT_KEY = /^(?:0|[1-9][0-9]*)$/;
const RFC3339_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z$/;

type JsonObject = Readonly<Record<string, unknown>>;

const fail = (path: string, message: string): never => {
  throw new ProofFormatError(path, message);
};

const asObject = (value: unknown, path: string): JsonObject =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : fail(path, "expected an object");

const asArray = (value: unknown, path: string): readonly unknown[] =>
  Array.isArray(value) ? value : fail(path, "expected an array");

const asString = (value: unknown, path: string): string => {
  if (typeof value !== "string") {
    return fail(path, "expected a string");
  }
  try {
    utf8(value, path);
  } catch {
    return fail(path, "expected a well-formed Unicode string");
  }
  return value;
};

const asInteger = (value: unknown, path: string): number =>
  typeof value === "number" && Number.isSafeInteger(value) ? value : fail(path, "expected an integer");

const asStringArray = (value: unknown, path: string): readonly string[] =>
  Object.freeze(asArray(value, path).map((item, index) => asString(item, `${path}[${index}]`)));

const asLiteral = <T extends string | number>(value: unknown, expected: T, path: string): T =>
  value === expected ? expected : fail(path, `expected ${JSON.stringify(expected)}`);

const asHex32 = (value: unknown, path: string): string =>
  isLowercaseHex(value, 32) ? value : fail(path, "expected 32 bytes of lowercase hex");

const seatEntries = (value: unknown, path: string): [string, unknown][] =>
  Object.entries(asObject(value, path)).map(([key, item]): [string, unknown] =>
    SEAT_KEY.test(key) ? [key, item] : fail(`${path}.${key}`, "expected a seat number as key"),
  );

/** Milliseconds since the Unix epoch of an RFC 3339 UTC timestamp, truncated to the millisecond. */
const parseUtcTimestampMs = (value: string): number | null => {
  const match = RFC3339_UTC.exec(value);
  if (match === null) {
    return null;
  }
  const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number) as [
    number, number, number, number, number, number,
  ];
  const millis = Number((match[7] ?? "").padEnd(3, "0").slice(0, 3));
  const ms = Date.UTC(year, month - 1, day, hour, minute, second, millis);
  const check = new Date(ms);
  const valid =
    year >= 1970 &&
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day &&
    check.getUTCHours() === hour &&
    check.getUTCMinutes() === minute &&
    check.getUTCSeconds() === second;
  return valid ? ms : null;
};

const parseContext = (value: unknown, path: string): DealContext => {
  const context = asObject(value, path);
  const core = context["core"];
  const deckMode = context["deckMode"];
  return Object.freeze({
    seats: asInteger(context["seats"], `${path}.seats`),
    buttonSeat: asInteger(context["buttonSeat"], `${path}.buttonSeat`),
    core: isCoreMode(core) ? core : fail(`${path}.core`, 'expected "pineapple" or "chinese"'),
    deckMode: isDeckMode(deckMode) ? deckMode : fail(`${path}.deckMode`, 'expected "standard52" or "jokers54"'),
    fantasylandCardsBySeat: Object.freeze(
      Object.fromEntries(
        seatEntries(context["fantasylandCardsBySeat"], `${path}.fantasylandCardsBySeat`).map(([seat, count]) => [
          seat,
          count === null ? null : asInteger(count, `${path}.fantasylandCardsBySeat.${seat}`),
        ]),
      ),
    ),
  });
};

const parsePull = (value: unknown, path: string): ProofPull => {
  const pull = asObject(value, path);
  const cards = asStringArray(pull["cards"], `${path}.cards`);
  if (pull["kind"] === "street") {
    return Object.freeze({ kind: "street", street: asInteger(pull["street"], `${path}.street`), cards });
  }
  if (pull["kind"] === "fantasyland") {
    return Object.freeze({ kind: "fantasyland", cards });
  }
  return fail(`${path}.kind`, 'expected "street" or "fantasyland"');
};

const parseBoard = (value: unknown, path: string): ProofBoard => {
  const board = asObject(value, path);
  return Object.freeze({
    top: asStringArray(board["top"], `${path}.top`),
    middle: asStringArray(board["middle"], `${path}.middle`),
    bottom: asStringArray(board["bottom"], `${path}.bottom`),
  });
};

const parseHand = (value: unknown, path: string): ProofHand => {
  const hand = asObject(value, path);
  const status = hand["status"];
  if (status !== "derived" && status !== "void" && status !== "awaiting_beacon") {
    return fail(`${path}.status`, 'expected "derived", "void" or "awaiting_beacon"');
  }
  const ownPulls = hand["ownPulls"];
  const boards = hand["opponentFinalBoards"];
  return Object.freeze({
    number: asInteger(hand["number"], `${path}.number`),
    handId: asString(hand["handId"], `${path}.handId`),
    status,
    context: parseContext(hand["context"], `${path}.context`),
    ownPulls:
      ownPulls === null
        ? null
        : Object.freeze(asArray(ownPulls, `${path}.ownPulls`).map((pull, i) => parsePull(pull, `${path}.ownPulls[${i}]`))),
    opponentFinalBoards: Object.freeze(
      boards === undefined
        ? {}
        : Object.fromEntries(
            seatEntries(boards, `${path}.opponentFinalBoards`).map(([seat, board]) => [
              seat,
              parseBoard(board, `${path}.opponentFinalBoards.${seat}`),
            ]),
          ),
    ),
  });
};

/**
 * Validates the structure of a proof (an already parsed JSON value) and returns a typed, frozen
 * copy. Throws {@link ProofFormatError} for a malformed proof, an unknown format version, another
 * algorithm or another drand chain. Values that only the deal checks can judge (seat ranges,
 * hand numbers, card codes) are not rejected here: they are reported by {@link verifyProof}.
 */
export function parseProof(input: unknown): FairDealProof {
  const proof = asObject(input, "$");
  const receivedAt = proof["commitmentReceivedAt"];
  const latest = proof["drandLatestRoundAtReceipt"];
  const drandRound = asInteger(proof["drandRound"], "$.drandRound");
  if (drandRound < 1) {
    fail("$.drandRound", "expected a positive drand round");
  }
  if (receivedAt !== null && (typeof receivedAt !== "string" || parseUtcTimestampMs(receivedAt) === null)) {
    fail("$.commitmentReceivedAt", "expected an RFC 3339 UTC timestamp (ending in Z) or null");
  }
  return Object.freeze({
    format: asLiteral(proof["format"], FAIR_DEAL_PROOF_FORMAT, "$.format"),
    formatVersion: asLiteral(proof["formatVersion"], FAIR_DEAL_PROOF_FORMAT_VERSION, "$.formatVersion"),
    algorithm: asLiteral(proof["algorithm"], FAIR_DEAL_ALGORITHM, "$.algorithm"),
    drandChainHash: asLiteral(proof["drandChainHash"], DRAND_QUICKNET_CHAIN_HASH, "$.drandChainHash"),
    matchId: asString(proof["matchId"], "$.matchId"),
    roundId: asString(proof["roundId"], "$.roundId"),
    viewerSeat: asInteger(proof["viewerSeat"], "$.viewerSeat"),
    commitment: asHex32(proof["commitment"], "$.commitment"),
    drandRound,
    commitmentReceivedAt: receivedAt as string | null,
    drandLatestRoundAtReceipt:
      latest === undefined || latest === null ? null : asInteger(latest, "$.drandLatestRoundAtReceipt"),
    serverSeed: asHex32(proof["serverSeed"], "$.serverSeed"),
    hands: Object.freeze(asArray(proof["hands"], "$.hands").map((hand, i) => parseHand(hand, `$.hands[${i}]`))),
  });
}

// ---------------------------------------------------------------------------
// Checks and statuses
// ---------------------------------------------------------------------------

/** Per-hand status. */
export type HandStatus = "verified" | "not_attested" | "failed" | "not_applicable";

/** Check 1: `SHA-256(serverSeed)` equals the commitment. */
export type CommitmentCheck = {
  readonly passed: boolean;
  readonly computed: string;
};

/** Check 2: the drand beacon verified against the pinned public key. */
export type BeaconCheck =
  | { readonly passed: true; readonly signature: string; readonly randomness: string }
  | { readonly passed: false; readonly reason: "unavailable" | "round_mismatch" | "invalid_beacon" };

export type TimingIssue =
  | "receipt_time_missing"
  | "received_at_or_after_round_time"
  | "relay_round_already_published";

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
export type HandIssue =
  | { readonly code: "invalid_context"; readonly message: string }
  | { readonly code: "viewer_seat_out_of_range"; readonly seat: number }
  | {
      readonly code: "pull_mismatch";
      readonly pull: PullRef;
      readonly recorded: readonly string[];
      readonly planned: readonly DeckCardCode[] | null;
    }
  | { readonly code: "board_seat_out_of_range"; readonly seat: number }
  | { readonly code: "board_cards_not_allocated"; readonly seat: number; readonly cards: readonly string[] };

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

const checkBeacon = (proof: FairDealProof, beacon: BeaconInput | null): BeaconCheck => {
  if (beacon === null) {
    return { passed: false, reason: "unavailable" };
  }
  if (beacon.round !== proof.drandRound) {
    return { passed: false, reason: "round_mismatch" };
  }
  const verified = verifyBeacon(beacon);
  return verified === null
    ? { passed: false, reason: "invalid_beacon" }
    : { passed: true, signature: verified.signature, randomness: verified.randomness };
};

const checkTiming = (proof: FairDealProof): TimingCheck => {
  const issues: TimingIssue[] = [];
  const receivedAtMs = proof.commitmentReceivedAt === null ? null : parseUtcTimestampMs(proof.commitmentReceivedAt);
  if (receivedAtMs === null) {
    issues.push("receipt_time_missing");
  } else if (receivedAtMs >= timeOf(proof.drandRound) * 1000) {
    issues.push("received_at_or_after_round_time");
  }
  if (proof.drandLatestRoundAtReceipt !== null && proof.drandLatestRoundAtReceipt >= proof.drandRound) {
    issues.push("relay_round_already_published");
  }
  return { attested: issues.length === 0, issues };
};

const checkConsistency = (proof: FairDealProof): ConsistencyCheck => {
  const handNumbers = proof.hands.map((hand) => hand.number);
  const sorted = [...handNumbers].sort((a, b) => a - b);
  return { passed: sorted.every((number, index) => number === index + 1), handNumbers };
};

const isSameCardSet = (recorded: readonly string[], planned: readonly DeckCardCode[] | null): boolean =>
  planned !== null &&
  recorded.length === planned.length &&
  new Set(recorded).size === recorded.length &&
  recorded.every((card) => (planned as readonly string[]).includes(card));

const checkDeal = (proof: FairDealProof, hand: ProofHand, deal: HandDeal): HandIssue[] => {
  const issues: HandIssue[] = [];
  if (!Number.isInteger(proof.viewerSeat) || proof.viewerSeat < 0 || proof.viewerSeat >= hand.context.seats) {
    issues.push({ code: "viewer_seat_out_of_range", seat: proof.viewerSeat });
  } else {
    for (const pull of hand.ownPulls ?? []) {
      const ref: PullRef = pull.kind === "street" ? { kind: "street", street: pull.street } : { kind: "fantasyland" };
      const planned = getPlannedCards(deal.plan, proof.viewerSeat, ref);
      if (!isSameCardSet(pull.cards, planned)) {
        issues.push({ code: "pull_mismatch", pull: ref, recorded: pull.cards, planned });
      }
    }
  }
  for (const [seatKey, board] of Object.entries(hand.opponentFinalBoards)) {
    const seat = Number(seatKey);
    const allocated = getSeatCards(deal.plan, seat) as readonly string[] | null;
    if (allocated === null) {
      issues.push({ code: "board_seat_out_of_range", seat });
      continue;
    }
    const cards = [...board.top, ...board.middle, ...board.bottom].filter((card) => !allocated.includes(card));
    if (cards.length > 0) {
      issues.push({ code: "board_cards_not_allocated", seat, cards });
    }
  }
  return issues;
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
export function verifyProof(proof: FairDealProof, beacon: BeaconInput | null): ProofReport {
  const commitment: CommitmentCheck = {
    passed: computeCommitment(proof.serverSeed) === proof.commitment,
    computed: computeCommitment(proof.serverSeed),
  };
  const beaconCheck = checkBeacon(proof, beacon);
  const timing = checkTiming(proof);
  const consistency = checkConsistency(proof);
  const roundFailed = !commitment.passed || !consistency.passed;

  const hands = proof.hands.map((hand): HandReport => {
    const base = { number: hand.number, handId: hand.handId };
    if (hand.status !== "derived") {
      return { ...base, status: "not_applicable", notAttestedReasons: [], issues: [], deal: null };
    }
    let deal: HandDeal | null = null;
    const issues: HandIssue[] = [];
    if (beaconCheck.passed) {
      try {
        deal = deriveHandDeal({
          serverSeed: proof.serverSeed,
          randomness: beaconCheck.randomness,
          matchId: proof.matchId,
          roundId: proof.roundId,
          handNumber: hand.number,
          context: hand.context,
        });
      } catch (error) {
        issues.push({ code: "invalid_context", message: error instanceof Error ? error.message : String(error) });
      }
      if (deal !== null) {
        issues.push(...checkDeal(proof, hand, deal));
      }
    }
    const reasons: NotAttestedReason[] = [];
    if (!beaconCheck.passed) {
      reasons.push("beacon_unavailable");
    }
    if (!timing.attested) {
      reasons.push("timing_not_attested");
    }
    if (hand.ownPulls === null) {
      reasons.push("not_in_journal");
    }
    const status: HandStatus =
      roundFailed || issues.length > 0 ? "failed" : reasons.length > 0 ? "not_attested" : "verified";
    return { ...base, status, notAttestedReasons: status === "not_attested" ? reasons : [], issues, deal };
  });

  const counts: Record<HandStatus, number> = { verified: 0, not_attested: 0, failed: 0, not_applicable: 0 };
  for (const hand of hands) {
    counts[hand.status] += 1;
  }
  return { commitment, beacon: beaconCheck, timing, consistency, hands, counts };
}

/**
 * Fetches the proof's drand round from the relays ({@link fetchVerifiedBeacon}) and runs
 * {@link verifyProof}. A relay failure never fails a hand: without a valid beacon, hands are
 * at best `not_attested`.
 */
export async function fetchBeaconAndVerifyProof(
  proof: FairDealProof,
  options: BeaconFetchOptions = {},
): Promise<{ readonly report: ProofReport; readonly beaconFetch: BeaconFetchResult }> {
  const beaconFetch = await fetchVerifiedBeacon(proof.drandRound, options);
  const report = verifyProof(proof, beaconFetch.ok ? beaconFetch.beacon : null);
  return { report, beaconFetch };
}
