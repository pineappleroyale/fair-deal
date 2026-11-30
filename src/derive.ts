import { hmac } from "@noble/hashes/hmac.js";
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, concatBytes, field, hexToBytes, isLowercaseHex, u32be, utf8 } from "./bytes.js";
import { createCanonicalDeck, isDeckMode, type DeckCardCode, type DeckMode } from "./cards.js";
import { FAIR_DEAL_ALGORITHM } from "./constants.js";
import { buildDealPlan, listDealingOrder, type DealContext, type DealPlan, type DealtCard } from "./deal-plan.js";
import { createIndexGenerator } from "./generator.js";
import { shuffleDeck } from "./shuffle.js";

/** `commitment = hex(SHA-256(serverSeed))` for a 32-byte server seed in lowercase hex (§4.1). */
export function computeCommitment(serverSeed: string): string {
  return bytesToHex(sha256(hexToBytes(serverSeed, 32, "serverSeed")));
}

/** Whether `serverSeed` (32 bytes, lowercase hex) matches `commitment` (lowercase hex). */
export function verifyCommitment(serverSeed: string, commitment: string): boolean {
  return isLowercaseHex(serverSeed, 32) && isLowercaseHex(commitment, 32) && computeCommitment(serverSeed) === commitment;
}

/** Inputs of the deck seed (§4.3). Byte values are lowercase hex. */
export type DeckSeedInput = {
  /** 32-byte server seed of the round. */
  readonly serverSeed: string;
  /** 32-byte drand randomness of the round's drand round. */
  readonly randomness: string;
  readonly matchId: string;
  readonly roundId: string;
  /** Hand number within the round: 1, 2, 3… */
  readonly handNumber: number;
  readonly deckMode: DeckMode;
};

/** The HMAC message of §4.3, before keying with the server seed. */
export function buildDeckSeedMessage(input: DeckSeedInput): Uint8Array {
  const { randomness, matchId, roundId, handNumber, deckMode } = input;
  if (!Number.isInteger(handNumber) || handNumber < 1 || handNumber > 0xffffffff) {
    throw new RangeError(`handNumber must be an integer in [1, 2^32), got ${handNumber}.`);
  }
  if (!isDeckMode(deckMode)) {
    throw new TypeError(`Unknown deck mode "${String(deckMode)}".`);
  }
  return concatBytes(
    field(utf8(FAIR_DEAL_ALGORITHM, "algorithm")),
    field(hexToBytes(randomness, 32, "randomness")),
    field(utf8(matchId, "matchId")),
    field(utf8(roundId, "roundId")),
    u32be(handNumber),
    field(utf8(deckMode, "deckMode")),
  );
}

/** `deckSeed = HMAC-SHA-256(key = serverSeed, message)`, as lowercase hex (§4.3). */
export function deriveDeckSeed(input: DeckSeedInput): string {
  const key = hexToBytes(input.serverSeed, 32, "serverSeed");
  return bytesToHex(hmac(sha256, key, buildDeckSeedMessage(input)));
}

/** Shuffles the canonical deck of `deckMode` with the index generator of `deckSeed` (§4.4–4.5). */
export function deriveShuffledDeck(deckSeed: string, deckMode: DeckMode): DeckCardCode[] {
  return shuffleDeck(createCanonicalDeck(deckMode), createIndexGenerator(deckSeed).nextIndex);
}

/** Inputs of a hand's deal: the deck seed inputs, with the deck mode taken from the context. */
export type HandDealInput = Omit<DeckSeedInput, "deckMode"> & {
  readonly context: DealContext;
};

/** A hand's derived deal. */
export type HandDeal = {
  readonly deckSeed: string;
  /** Shuffled deck as an array: the top of the deck is the last element. */
  readonly shuffledDeck: readonly DeckCardCode[];
  /** Every card in dealing order, with the seat and pull that receive it. */
  readonly dealingOrder: readonly DealtCard[];
  readonly plan: DealPlan;
};

/** Derives a hand's deck seed, shuffled deck, dealing order and deal plan. */
export function deriveHandDeal(input: HandDealInput): HandDeal {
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
