import { type CoreMode, type DeckCardCode, type DeckMode } from "./cards.js";
/** Cards taken by each non-Fantasyland seat at each street (§4.6), indexed by street − 1. */
export declare const STREET_PULL_COUNTS: Readonly<Record<CoreMode, readonly number[]>>;
/** Hand context that determines the deal schedule. Seats are numbered `0 … seats − 1`. */
export type DealContext = {
    readonly seats: number;
    readonly buttonSeat: number;
    readonly core: CoreMode;
    readonly deckMode: DeckMode;
    /** One entry per seat: its Fantasyland card count, or `null` for a normal seat. */
    readonly fantasylandCardsBySeat: Readonly<Record<number, number | null>>;
};
/** One pull of a seat: a normal street (numbered from 1) or its Fantasyland cards. */
export type PullRef = {
    readonly kind: "street";
    readonly street: number;
} | {
    readonly kind: "fantasyland";
};
/** One step of the deal schedule. */
export type ScheduledPull = {
    readonly seat: number;
    readonly pull: PullRef;
    readonly count: number;
};
/** Cards allocated to one seat: its Fantasyland cards, or its cards for each street (index = street − 1). */
export type SeatDeal = {
    readonly fantasyland: readonly DeckCardCode[];
    readonly streets: null;
} | {
    readonly fantasyland: null;
    readonly streets: readonly (readonly DeckCardCode[])[];
};
/** Complete deal plan of a hand, indexed by seat. */
export type DealPlan = readonly SeatDeal[];
/** One card of the shuffled deck in dealing order. */
export type DealtCard = {
    /** 1 for the first card dealt (the top of the shuffled deck). */
    readonly position: number;
    readonly card: DeckCardCode;
    /** Seat that receives the card, or `null` when the card is not dealt. */
    readonly seat: number | null;
    /** Pull that receives the card, or `null` when the card is not dealt. */
    readonly pull: PullRef | null;
};
/** Throws a `RangeError` or `TypeError` when the context is not a valid deal context. */
export declare function assertValidDealContext(context: DealContext): void;
/** The deal schedule of a context, in dealing order (§4.6). */
export declare function buildDealSchedule(context: DealContext): readonly ScheduledPull[];
/**
 * Lists every card of a shuffled deck in dealing order (position 1 = top = last array element),
 * with the seat and pull that receive it. Cards after the last scheduled pull are not dealt.
 */
export declare function listDealingOrder(shuffledDeck: readonly DeckCardCode[], context: DealContext): readonly DealtCard[];
/**
 * Builds the complete deal plan of a hand from its shuffled deck (§4.6): for each seat,
 * its Fantasyland cards or its cards for each street, each pull in dealing order.
 * Throws when the context is invalid or the deck is not a permutation of its deck mode.
 */
export declare function buildDealPlan(shuffledDeck: readonly DeckCardCode[], context: DealContext): DealPlan;
/**
 * Cards planned for one pull of a seat, or `null` when that seat has no such pull
 * (unknown seat, street out of range, or a pull kind that does not match the seat).
 */
export declare function getPlannedCards(plan: DealPlan, seat: number, pull: PullRef): readonly DeckCardCode[] | null;
/** Every card allocated to a seat (all its streets, or its Fantasyland cards), or `null` for an unknown seat. */
export declare function getSeatCards(plan: DealPlan, seat: number): readonly DeckCardCode[] | null;
