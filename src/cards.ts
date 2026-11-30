/** Card ranks, low to high. */
export const CARD_RANKS = ["2", "3", "4", "5", "6", "7", "8", "9", "T", "J", "Q", "K", "A"] as const;
export type CardRank = (typeof CARD_RANKS)[number];

/** Card suits, in canonical deck order. */
export const CARD_SUITS = ["s", "h", "d", "c"] as const;
export type CardSuit = (typeof CARD_SUITS)[number];

/** A standard card, for example `"As"` or `"Td"`. */
export type CardCode = `${CardRank}${CardSuit}`;

export const JOKER_CODES = ["X1", "X2"] as const;
export type JokerCode = (typeof JOKER_CODES)[number];

/** Any card of a supported deck. */
export type DeckCardCode = CardCode | JokerCode;

export const DECK_MODES = ["standard52", "jokers54"] as const;
export type DeckMode = (typeof DECK_MODES)[number];

export const CORE_MODES = ["chinese", "pineapple"] as const;
export type CoreMode = (typeof CORE_MODES)[number];

/** Canonical `standard52` deck: ranks ascending, and for each rank the suits `s h d c`. */
export const STANDARD52_DECK_CODES: readonly CardCode[] = Object.freeze(
  CARD_RANKS.flatMap((rank) => CARD_SUITS.map((suit): CardCode => `${rank}${suit}`)),
);

/** Canonical `jokers54` deck: `standard52` followed by `X1 X2`. */
export const JOKERS54_DECK_CODES: readonly DeckCardCode[] = Object.freeze([
  ...STANDARD52_DECK_CODES,
  ...JOKER_CODES,
]);

const DECK_CODES_BY_MODE: Readonly<Record<DeckMode, readonly DeckCardCode[]>> = Object.freeze({
  standard52: STANDARD52_DECK_CODES,
  jokers54: JOKERS54_DECK_CODES,
});

const DECK_CARD_CODES: ReadonlySet<string> = new Set(JOKERS54_DECK_CODES);

export const isDeckMode = (value: unknown): value is DeckMode =>
  typeof value === "string" && (DECK_MODES as readonly string[]).includes(value);

export const isCoreMode = (value: unknown): value is CoreMode =>
  typeof value === "string" && (CORE_MODES as readonly string[]).includes(value);

export const isDeckCardCode = (value: unknown): value is DeckCardCode =>
  typeof value === "string" && DECK_CARD_CODES.has(value);

/** Returns the canonical deck of `deckMode` (frozen). */
export function getCanonicalDeck(deckMode: DeckMode): readonly DeckCardCode[] {
  if (!isDeckMode(deckMode)) {
    throw new TypeError(`Unknown deck mode "${String(deckMode)}".`);
  }
  return DECK_CODES_BY_MODE[deckMode];
}

/** Returns a mutable copy of the canonical deck of `deckMode`. */
export const createCanonicalDeck = (deckMode: DeckMode): DeckCardCode[] => [
  ...getCanonicalDeck(deckMode),
];
