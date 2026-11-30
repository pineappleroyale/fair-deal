import type { RandomIndexGenerator } from "./generator.js";
/**
 * Fisher–Yates shuffle (§4.5): for `i = length − 1` down to `1`, swap `deck[i]` with
 * `deck[random(i + 1)]`. Returns a new array; the input is not modified.
 * The top of the deck is the last element.
 */
export declare const shuffleDeck: <T>(cards: readonly T[], random: RandomIndexGenerator) => T[];
