/** Card ranks, low to high. */
export const CARD_RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
/** Card suits, in canonical deck order. */
export const CARD_SUITS = ["s", "h", "d", "c"];
export const JOKER_CODES = ["X1", "X2"];
export const DECK_MODES = ["standard52", "jokers54"];
export const CORE_MODES = ["chinese", "pineapple"];
/** Canonical `standard52` deck: ranks ascending, and for each rank the suits `s h d c`. */
export const STANDARD52_DECK_CODES = Object.freeze(CARD_RANKS.flatMap((rank) => CARD_SUITS.map((suit) => `${rank}${suit}`)));
/** Canonical `jokers54` deck: `standard52` followed by `X1 X2`. */
export const JOKERS54_DECK_CODES = Object.freeze([
    ...STANDARD52_DECK_CODES,
    ...JOKER_CODES,
]);
const DECK_CODES_BY_MODE = Object.freeze({
    standard52: STANDARD52_DECK_CODES,
    jokers54: JOKERS54_DECK_CODES,
});
const DECK_CARD_CODES = new Set(JOKERS54_DECK_CODES);
export const isDeckMode = (value) => typeof value === "string" && DECK_MODES.includes(value);
export const isCoreMode = (value) => typeof value === "string" && CORE_MODES.includes(value);
export const isDeckCardCode = (value) => typeof value === "string" && DECK_CARD_CODES.has(value);
/** Returns the canonical deck of `deckMode` (frozen). */
export function getCanonicalDeck(deckMode) {
    if (!isDeckMode(deckMode)) {
        throw new TypeError(`Unknown deck mode "${String(deckMode)}".`);
    }
    return DECK_CODES_BY_MODE[deckMode];
}
/** Returns a mutable copy of the canonical deck of `deckMode`. */
export const createCanonicalDeck = (deckMode) => [
    ...getCanonicalDeck(deckMode),
];
