// Cross-checks every vector against the independent node:crypto implementation in reference/.
import { describe, expect, it } from "vitest";
import {
  allVectorHands,
  readVector,
  type DealsVector,
  type DrandTimeVector,
  type GeneratorVector,
  type QuicknetVector,
} from "./helpers.js";
import {
  refBeaconRandomness,
  refCanonicalDeck,
  refCommitment,
  refDeal,
  refDeckSeed,
  refDeckSeedMessage,
  refIndexStream,
  refRoundAt,
  refShuffle,
  refTimeOf,
  refWords,
} from "./reference/reference.js";

const deals = readVector<DealsVector>("deals.json");
const generator = readVector<GeneratorVector>("generator.json");
const quicknet = readVector<QuicknetVector>("drand-quicknet.json");
const drandTime = readVector<DrandTimeVector>("drand-time.json");

describe("independent reference implementation", () => {
  it.each(deals.rounds)("$name: commitment", (round) => {
    expect(refCommitment(round.serverSeed)).toBe(round.commitment);
  });

  it.each(allVectorHands(deals).map(({ round, hand }) => ({ label: `${round.name} #${hand.handNumber}`, round, hand })))(
    "$label: deck seed, words, shuffle, dealing order and plan",
    ({ round, hand }) => {
      const message = refDeckSeedMessage({
        randomness: round.randomness,
        matchId: round.matchId,
        roundId: round.roundId,
        handNumber: hand.handNumber,
        deckMode: hand.context.deckMode,
      });
      expect(message).toBe(hand.deckSeedMessage);
      expect(refDeckSeed(round.serverSeed, message)).toBe(hand.deckSeed);

      const words = refWords(hand.deckSeed);
      expect(hand.firstWords.map(() => words.next().value)).toEqual(hand.firstWords);

      const { deck, indices } = refShuffle(refCanonicalDeck(hand.context.deckMode), refIndexStream(hand.deckSeed).next);
      expect(indices).toEqual(hand.shuffleIndices);
      expect(deck).toEqual(hand.shuffledDeck);

      const { plan, dealingOrder } = refDeal(deck, hand.context);
      expect(dealingOrder).toEqual(hand.dealingOrder);
      expect(plan).toEqual(hand.plan);
    },
  );

  it("generator draws", () => {
    const words = refWords(generator.deckSeed);
    expect(generator.words.map(() => words.next().value)).toEqual(generator.words);
    const stream = refIndexStream(generator.deckSeed);
    expect(generator.draws.map(({ n }) => ({ n, index: stream.next(n), wordsConsumed: stream.consumed() }))).toEqual(
      generator.draws,
    );
  });

  it("beacon randomness", () => {
    for (const beacon of quicknet.rounds) {
      expect(refBeaconRandomness(beacon.signature)).toBe(beacon.randomness);
    }
  });

  it("round arithmetic", () => {
    const { genesisTime, period } = quicknet.chain;
    for (const { unixSeconds, round } of drandTime.roundAt) {
      expect(refRoundAt(unixSeconds, genesisTime, period)).toBe(round);
    }
    for (const { round, unixSeconds } of drandTime.timeOf) {
      expect(refTimeOf(round, genesisTime, period)).toBe(unixSeconds);
    }
    for (const { commitTimeMs, drandRound } of drandTime.selectDrandRound) {
      expect(refRoundAt((commitTimeMs + 3000) / 1000, genesisTime, period) + 1).toBe(drandRound);
    }
  });
});
