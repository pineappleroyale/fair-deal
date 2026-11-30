import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, field, hexToBytes, isLowercaseHex, u32be, utf8 } from "./bytes.js";
import { createCanonicalDeck, isDeckMode } from "./cards.js";
import { FAIR_DEAL_ALGORITHM } from "./constants.js";
import { buildDealPlan, listDealingOrder } from "./deal-plan.js";
import { createIndexGenerator } from "./generator.js";
import { shuffleDeck } from "./shuffle.js";
/** `commitment = hex(SHA-256(serverSeed))` for a 32-byte server seed in lowercase hex (§4.1). */
export function computeCommitment(serverSeed) {
    return bytesToHex(sha256(hexToBytes(serverSeed, 32, "serverSeed")));
}
/** Whether `serverSeed` (32 bytes, lowercase hex) matches `commitment` (lowercase hex). */
export function verifyCommitment(serverSeed, commitment) {
    return isLowercaseHex(serverSeed, 32) && isLowercaseHex(commitment, 32) && computeCommitment(serverSeed) === commitment;
}
/** The HMAC message of §4.3, before keying with the server seed. */
export function buildDeckSeedMessage(input) {
    const { randomness, matchId, roundId, handNumber, deckMode } = input;
    if (!Number.isInteger(handNumber) || handNumber < 1 || handNumber > 0xffffffff) {
        throw new RangeError(`handNumber must be an integer in [1, 2^32), got ${handNumber}.`);
    }
    if (!isDeckMode(deckMode)) {
        throw new TypeError(`Unknown deck mode "${String(deckMode)}".`);
    }
    return concatBytes(field(utf8(FAIR_DEAL_ALGORITHM, "algorithm")), field(hexToBytes(randomness, 32, "randomness")), field(utf8(matchId, "matchId")), field(utf8(roundId, "roundId")), u32be(handNumber), field(utf8(deckMode, "deckMode")));
}
/** `deckSeed = HMAC-SHA-256(key = serverSeed, message)`, as lowercase hex (§4.3). */
export function deriveDeckSeed(input) {
    const key = hexToBytes(input.serverSeed, 32, "serverSeed");
    return bytesToHex(hmac(sha256, key, buildDeckSeedMessage(input)));
}
/** Shuffles the canonical deck of `deckMode` with the index generator of `deckSeed` (§4.4–4.5). */
export function deriveShuffledDeck(deckSeed, deckMode) {
    return shuffleDeck(createCanonicalDeck(deckMode), createIndexGenerator(deckSeed).nextIndex);
}
/** Derives a hand's deck seed, shuffled deck, dealing order and deal plan. */
export function deriveHandDeal(input) {
    const deckSeed = deriveDeckSeed({
        serverSeed: input.serverSeed,
        randomness: input.randomness,
        matchId: input.matchId,
        roundId: input.roundId,
        handNumber: input.handNumber,
        deckMode: input.context.deckMode,
    });
    const shuffledDeck = Object.freeze(deriveShuffledDeck(deckSeed, input.context.deckMode));
    return Object.freeze({
        deckSeed,
        shuffledDeck,
        dealingOrder: listDealingOrder(shuffledDeck, input.context),
        plan: buildDealPlan(shuffledDeck, input.context),
    });
}
