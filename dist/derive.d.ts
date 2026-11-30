import { type DeckCardCode, type DeckMode } from "./cards.js";
import { type DealContext, type DealPlan, type DealtCard } from "./deal-plan.js";
/** `commitment = hex(SHA-256(serverSeed))` for a 32-byte server seed in lowercase hex (§4.1). */
export declare function computeCommitment(serverSeed: string): string;
/** Whether `serverSeed` (32 bytes, lowercase hex) matches `commitment` (lowercase hex). */
export declare function verifyCommitment(serverSeed: string, commitment: string): boolean;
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
export declare function buildDeckSeedMessage(input: DeckSeedInput): Uint8Array;
/** `deckSeed = HMAC-SHA-256(key = serverSeed, message)`, as lowercase hex (§4.3). */
export declare function deriveDeckSeed(input: DeckSeedInput): string;
/** Shuffles the canonical deck of `deckMode` with the index generator of `deckSeed` (§4.4–4.5). */
export declare function deriveShuffledDeck(deckSeed: string, deckMode: DeckMode): DeckCardCode[];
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
export declare function deriveHandDeal(input: HandDealInput): HandDeal;
