import { isDeckCardCode, type PullRef } from "@pineappleroyale/fair-deal-core";

const SUIT_SYMBOLS: Readonly<Record<string, string>> = { s: "♠", h: "♥", d: "♦", c: "♣" };

/** Suit colour class of a card code, for display only. */
export type CardColor = "black" | "red" | "joker" | "unknown";

/** A card for display: `As` → `A♠`, `Td` → `10♦`, `X1` → `Joker 1`. Anything else is shown as given. */
export function cardLabel(code: string): string {
  if (!isDeckCardCode(code)) {
    return code;
  }
  if (code.startsWith("X")) {
    return `Joker ${code.slice(1)}`;
  }
  const rank = code[0] === "T" ? "10" : (code[0] as string);
  return rank + SUIT_SYMBOLS[code[1] as string];
}

export function cardColor(code: string): CardColor {
  if (!isDeckCardCode(code)) {
    return "unknown";
  }
  if (code.startsWith("X")) {
    return "joker";
  }
  return code[1] === "h" || code[1] === "d" ? "red" : "black";
}

/** Cards for a sentence: `A♠ K♦ 7♥`. */
export const cardList = (codes: readonly string[]): string => codes.map(cardLabel).join(" ");

/** `Street 3`, `Fantasyland`, or `Not dealt`. */
export const pullLabel = (pull: PullRef | null): string =>
  pull === null ? "Not dealt" : pull.kind === "fantasyland" ? "Fantasyland" : `Street ${pull.street}`;
