/** Card ranks, low to high. */
export declare const CARD_RANKS: readonly ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"];
export type CardRank = (typeof CARD_RANKS)[number];
/** Card suits, in canonical deck order. */
export declare const CARD_SUITS: readonly ["s", "h", "d", "c"];
export type CardSuit = (typeof CARD_SUITS)[number];
/** A standard card, for example `"As"` or `"Td"`. */
export type CardCode = `${CardRank}${CardSuit}`;
export declare const JOKER_CODES: readonly ["X1", "X2"];
export type JokerCode = (typeof JOKER_CODES)[number];
/** Any card of a supported deck. */
export type DeckCardCode = CardCode | JokerCode;
export declare const DECK_MODES: readonly ["standard52", "jokers54"];
export type DeckMode = (typeof DECK_MODES)[number];
export declare const CORE_MODES: readonly ["chinese", "pineapple"];
export type CoreMode = (typeof CORE_MODES)[number];
/** Canonical `standard52` deck: ranks ascending, and for each rank the suits `s h d c`. */
export declare const STANDARD52_DECK_CODES: readonly CardCode[];
/** Canonical `jokers54` deck: `standard52` followed by `X1 X2`. */
export declare const JOKERS54_DECK_CODES: readonly DeckCardCode[];
export declare const isDeckMode: (value: unknown) => value is DeckMode;
export declare const isCoreMode: (value: unknown) => value is CoreMode;
export declare const isDeckCardCode: (value: unknown) => value is DeckCardCode;
/** Returns the canonical deck of `deckMode` (frozen). */
export declare function getCanonicalDeck(deckMode: DeckMode): readonly DeckCardCode[];
/** Returns a mutable copy of the canonical deck of `deckMode`. */
export declare const createCanonicalDeck: (deckMode: DeckMode) => DeckCardCode[];
