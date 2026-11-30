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
export declare function createIndexGenerator(deckSeed: string): IndexGenerator;
