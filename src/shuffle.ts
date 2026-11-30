import type { RandomIndexGenerator } from "./generator.js";

const getRandomIndex = (maxExclusive: number, random: RandomIndexGenerator): number => {
  const value = random(maxExclusive);
  if (!Number.isInteger(value) || value < 0 || value >= maxExclusive) {
    throw new Error(`Invalid random index "${value}": expected integer in [0, ${maxExclusive}).`);
  }
  return value;
};

/**
 * Fisher–Yates shuffle (§4.5): for `i = length − 1` down to `1`, swap `deck[i]` with
 * `deck[random(i + 1)]`. Returns a new array; the input is not modified.
 * The top of the deck is the last element.
 */
export const shuffleDeck = <T>(cards: readonly T[], random: RandomIndexGenerator): T[] => {
  const shuffled = [...cards];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = getRandomIndex(i + 1, random);
    const tmp = shuffled[i];
    shuffled[i] = shuffled[j];
    shuffled[j] = tmp;
  }
  return shuffled;
};
