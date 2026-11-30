import { sha256 } from "@noble/hashes/sha2.js";
import { concatBytes, hexToBytes, u32be } from "./bytes.js";

const TWO_POW_32 = 0x1_0000_0000;
const WORDS_PER_BLOCK = 8;
const MAX_BLOCK_INDEX = 0xffffffff;

/** Supplies an independent uniform integer in `[0, maxExclusive)`. */
export type RandomIndexGenerator = (maxExclusive: number) => number;

/** Deterministic index generator of `pineapple-deck-v1` (§4.4). */
export type IndexGenerator = {
  /** Next 32-bit word: `block(k) = SHA-256(deckSeed ‖ u32be(k))`, read as consecutive u32be words. */
  readonly nextWord: () => number;
  /** Uniform integer in `[0, n)` for `2 ≤ n ≤ 2^32`, by rejection sampling. */
  readonly nextIndex: RandomIndexGenerator;
  /** Number of words read so far, including rejected ones. */
  readonly wordsConsumed: () => number;
};

/**
 * Creates the synchronous index generator for a deck seed (32 bytes, lowercase hex).
 * `nextIndex` has the {@link RandomIndexGenerator} signature and can be passed on its own.
 */
export function createIndexGenerator(deckSeed: string): IndexGenerator {
  const seed = hexToBytes(deckSeed, 32, "deckSeed");
  let block: Uint8Array = new Uint8Array(0);
  let blockIndex = 0;
  let wordIndex = WORDS_PER_BLOCK;
  let consumed = 0;

  const nextWord = (): number => {
    if (wordIndex === WORDS_PER_BLOCK) {
      if (blockIndex > MAX_BLOCK_INDEX) {
        throw new RangeError("Index generator exhausted: block counter exceeds 2^32 − 1.");
      }
      block = sha256(concatBytes(seed, u32be(blockIndex)));
      blockIndex += 1;
      wordIndex = 0;
    }
    const offset = wordIndex * 4;
    const word =
      ((block[offset] << 24) |
        (block[offset + 1] << 16) |
        (block[offset + 2] << 8) |
        block[offset + 3]) >>>
      0;
    wordIndex += 1;
    consumed += 1;
    return word;
  };

  const nextIndex = (n: number): number => {
    if (!Number.isInteger(n) || n < 2 || n > TWO_POW_32) {
      throw new RangeError(`nextIndex expects an integer n with 2 ≤ n ≤ 2^32, got ${n}.`);
    }
    const limit = TWO_POW_32 - (TWO_POW_32 % n);
    for (;;) {
      const x = nextWord();
      if (x < limit) {
        return x % n;
      }
    }
  };

  return Object.freeze({ nextWord, nextIndex, wordsConsumed: () => consumed });
}
