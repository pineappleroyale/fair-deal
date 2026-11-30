import { fetchVerifiedBeacon, verifyBeacon } from "./beacon.js";
import { isLowercaseHex, utf8 } from "./bytes.js";
import { isCoreMode, isDeckMode } from "./cards.js";
import { DRAND_QUICKNET_CHAIN_HASH, FAIR_DEAL_ALGORITHM, FAIR_DEAL_PROOF_FORMAT, FAIR_DEAL_PROOF_FORMAT_VERSION, } from "./constants.js";
import { getPlannedCards, getSeatCards } from "./deal-plan.js";
import { computeCommitment, deriveHandDeal } from "./derive.js";
import { timeOf } from "./drand-round.js";
/** Thrown by {@link parseProof} when the input is not a well-formed version 1 proof. */
export class ProofFormatError extends Error {
    /** JSON path of the offending value, for example `$.hands[0].context.seats`. */
    path;
    constructor(path, message) {
        super(`${path}: ${message}`);
        this.name = "ProofFormatError";
        this.path = path;
    }
}
const SEAT_KEY = /^(?:0|[1-9][0-9]*)$/;
const RFC3339_UTC = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?Z$/;
const fail = (path, message) => {
    throw new ProofFormatError(path, message);
};
const asObject = (value, path) => typeof value === "object" && value !== null && !Array.isArray(value)
    ? value
    : fail(path, "expected an object");
const asArray = (value, path) => Array.isArray(value) ? value : fail(path, "expected an array");
const asString = (value, path) => {
    if (typeof value !== "string") {
        return fail(path, "expected a string");
    }
    try {
        utf8(value, path);
    }
    catch {
        return fail(path, "expected a well-formed Unicode string");
    }
    return value;
};
const asInteger = (value, path) => typeof value === "number" && Number.isSafeInteger(value) ? value : fail(path, "expected an integer");
const asStringArray = (value, path) => Object.freeze(asArray(value, path).map((item, index) => asString(item, `${path}[${index}]`)));
const asLiteral = (value, expected, path) => value === expected ? expected : fail(path, `expected ${JSON.stringify(expected)}`);
const asHex32 = (value, path) => isLowercaseHex(value, 32) ? value : fail(path, "expected 32 bytes of lowercase hex");
const seatEntries = (value, path) => Object.entries(asObject(value, path)).map(([key, item]) => SEAT_KEY.test(key) ? [key, item] : fail(`${path}.${key}`, "expected a seat number as key"));
/** Milliseconds since the Unix epoch of an RFC 3339 UTC timestamp, truncated to the millisecond. */
const parseUtcTimestampMs = (value) => {
    const match = RFC3339_UTC.exec(value);
    if (match === null) {
        return null;
    }
    const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
    const millis = Number((match[7] ?? "").padEnd(3, "0").slice(0, 3));
    const ms = Date.UTC(year, month - 1, day, hour, minute, second, millis);
    const check = new Date(ms);
    const valid = year >= 1970 &&
        check.getUTCFullYear() === year &&
        check.getUTCMonth() === month - 1 &&
        check.getUTCDate() === day &&
        check.getUTCHours() === hour &&
        check.getUTCMinutes() === minute &&
        check.getUTCSeconds() === second;
    return valid ? ms : null;
};
const parseContext = (value, path) => {
    const context = asObject(value, path);
    const core = context["core"];
    const deckMode = context["deckMode"];
    return Object.freeze({
        seats: asInteger(context["seats"], `${path}.seats`),
        buttonSeat: asInteger(context["buttonSeat"], `${path}.buttonSeat`),
        core: isCoreMode(core) ? core : fail(`${path}.core`, 'expected "pineapple" or "chinese"'),
        deckMode: isDeckMode(deckMode) ? deckMode : fail(`${path}.deckMode`, 'expected "standard52" or "jokers54"'),
        fantasylandCardsBySeat: Object.freeze(Object.fromEntries(seatEntries(context["fantasylandCardsBySeat"], `${path}.fantasylandCardsBySeat`).map(([seat, count]) => [
            seat,
            count === null ? null : asInteger(count, `${path}.fantasylandCardsBySeat.${seat}`),
        ]))),
    });
};
const parsePull = (value, path) => {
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
const parseBoard = (value, path) => {
    const board = asObject(value, path);
    return Object.freeze({
        top: asStringArray(board["top"], `${path}.top`),
        middle: asStringArray(board["middle"], `${path}.middle`),
        bottom: asStringArray(board["bottom"], `${path}.bottom`),
    });
};
const parseHand = (value, path) => {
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
        ownPulls: ownPulls === null
            ? null
            : Object.freeze(asArray(ownPulls, `${path}.ownPulls`).map((pull, i) => parsePull(pull, `${path}.ownPulls[${i}]`))),
        opponentFinalBoards: Object.freeze(boards === undefined
            ? {}
            : Object.fromEntries(seatEntries(boards, `${path}.opponentFinalBoards`).map(([seat, board]) => [
                seat,
                parseBoard(board, `${path}.opponentFinalBoards.${seat}`),
            ]))),
    });
};
/**
 * Validates the structure of a proof (an already parsed JSON value) and returns a typed, frozen
 * copy. Throws {@link ProofFormatError} for a malformed proof, an unknown format version, another
 * algorithm or another drand chain. Values that only the deal checks can judge (seat ranges,
 * hand numbers, card codes) are not rejected here: they are reported by {@link verifyProof}.
 */
export function parseProof(input) {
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
        commitmentReceivedAt: receivedAt,
        drandLatestRoundAtReceipt: latest === undefined || latest === null ? null : asInteger(latest, "$.drandLatestRoundAtReceipt"),
        serverSeed: asHex32(proof["serverSeed"], "$.serverSeed"),
        hands: Object.freeze(asArray(proof["hands"], "$.hands").map((hand, i) => parseHand(hand, `$.hands[${i}]`))),
    });
}
const checkBeacon = (proof, beacon) => {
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
const checkTiming = (proof) => {
    const issues = [];
    const receivedAtMs = proof.commitmentReceivedAt === null ? null : parseUtcTimestampMs(proof.commitmentReceivedAt);
    if (receivedAtMs === null) {
        issues.push("receipt_time_missing");
    }
    else if (receivedAtMs >= timeOf(proof.drandRound) * 1000) {
        issues.push("received_at_or_after_round_time");
    }
    if (proof.drandLatestRoundAtReceipt !== null && proof.drandLatestRoundAtReceipt >= proof.drandRound) {
        issues.push("relay_round_already_published");
    }
    return { attested: issues.length === 0, issues };
};
const checkConsistency = (proof) => {
    const handNumbers = proof.hands.map((hand) => hand.number);
    const sorted = [...handNumbers].sort((a, b) => a - b);
    return { passed: sorted.every((number, index) => number === index + 1), handNumbers };
};
const isSameCardSet = (recorded, planned) => planned !== null &&
    recorded.length === planned.length &&
    new Set(recorded).size === recorded.length &&
    recorded.every((card) => planned.includes(card));
const checkDeal = (proof, hand, deal) => {
    const issues = [];
    if (!Number.isInteger(proof.viewerSeat) || proof.viewerSeat < 0 || proof.viewerSeat >= hand.context.seats) {
        issues.push({ code: "viewer_seat_out_of_range", seat: proof.viewerSeat });
    }
    else {
        for (const pull of hand.ownPulls ?? []) {
            const ref = pull.kind === "street" ? { kind: "street", street: pull.street } : { kind: "fantasyland" };
            const planned = getPlannedCards(deal.plan, proof.viewerSeat, ref);
            if (!isSameCardSet(pull.cards, planned)) {
                issues.push({ code: "pull_mismatch", pull: ref, recorded: pull.cards, planned });
            }
        }
    }
    for (const [seatKey, board] of Object.entries(hand.opponentFinalBoards)) {
        const seat = Number(seatKey);
        const allocated = getSeatCards(deal.plan, seat);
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
export function verifyProof(proof, beacon) {
    const commitment = {
        passed: computeCommitment(proof.serverSeed) === proof.commitment,
        computed: computeCommitment(proof.serverSeed),
    };
    const beaconCheck = checkBeacon(proof, beacon);
    const timing = checkTiming(proof);
    const consistency = checkConsistency(proof);
    const roundFailed = !commitment.passed || !consistency.passed;
    const hands = proof.hands.map((hand) => {
        const base = { number: hand.number, handId: hand.handId };
        if (hand.status !== "derived") {
            return { ...base, status: "not_applicable", notAttestedReasons: [], issues: [], deal: null };
        }
        let deal = null;
        const issues = [];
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
            }
            catch (error) {
                issues.push({ code: "invalid_context", message: error instanceof Error ? error.message : String(error) });
            }
            if (deal !== null) {
                issues.push(...checkDeal(proof, hand, deal));
            }
        }
        const reasons = [];
        if (!beaconCheck.passed) {
            reasons.push("beacon_unavailable");
        }
        if (!timing.attested) {
            reasons.push("timing_not_attested");
        }
        if (hand.ownPulls === null) {
            reasons.push("not_in_journal");
        }
        const status = roundFailed || issues.length > 0 ? "failed" : reasons.length > 0 ? "not_attested" : "verified";
        return { ...base, status, notAttestedReasons: status === "not_attested" ? reasons : [], issues, deal };
    });
    const counts = { verified: 0, not_attested: 0, failed: 0, not_applicable: 0 };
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
export async function fetchBeaconAndVerifyProof(proof, options = {}) {
    const beaconFetch = await fetchVerifiedBeacon(proof.drandRound, options);
    const report = verifyProof(proof, beaconFetch.ok ? beaconFetch.beacon : null);
    return { report, beaconFetch };
}
