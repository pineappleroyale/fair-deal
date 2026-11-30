import { describe, expect, it } from "vitest";
import {
  beaconRandomness,
  buildDealPlan,
  buildDeckSeedMessage,
  computeCommitment,
  createCanonicalDeck,
  createIndexGenerator,
  deriveDeckSeed,
  deriveHandDeal,
  DRAND_QUICKNET_CHAIN_HASH,
  DRAND_QUICKNET_GENESIS_TIME,
  DRAND_QUICKNET_PERIOD,
  DRAND_QUICKNET_PUBLIC_KEY,
  DRAND_QUICKNET_SCHEME,
  listDealingOrder,
  roundAt,
  selectDrandRound,
  shuffleDeck,
  timeOf,
  verifyBeacon,
  verifyBeaconSignature,
} from "../src/index.js";
import {
  allVectorHands,
  plain,
  readVector,
  type DealsVector,
  type DrandTimeVector,
  type GeneratorVector,
  type QuicknetVector,
} from "./helpers.js";

const deals = readVector<DealsVector>("deals.json");
const generator = readVector<GeneratorVector>("generator.json");
const quicknet = readVector<QuicknetVector>("drand-quicknet.json");
const drandTime = readVector<DrandTimeVector>("drand-time.json");

describe("deal vectors", () => {
  it("cover the representative contexts", () => {
    const contexts = allVectorHands(deals).map(({ hand }) => hand.context);
    expect(new Set(contexts.map((c) => c.seats))).toEqual(new Set([2, 3]));
    expect(new Set(contexts.map((c) => c.core))).toEqual(new Set(["pineapple", "chinese"]));
    expect(new Set(contexts.map((c) => c.deckMode))).toEqual(new Set(["standard52", "jokers54"]));
    expect(contexts.some((c) => Object.values(c.fantasylandCardsBySeat).some((n) => n !== null))).toBe(true);
    expect(deals.rounds.some((round) => round.hands.length >= 3)).toBe(true);
  });

  it.each(deals.rounds)("$name: commitment and real beacon", (round) => {
    expect(computeCommitment(round.serverSeed)).toBe(round.commitment);
    const beacon = quicknet.rounds.find((item) => item.round === round.drandRound);
    expect(beacon?.randomness).toBe(round.randomness);
  });

  describe.each(allVectorHands(deals).map(({ round, hand }) => ({ label: `${round.name} #${hand.handNumber}`, round, hand })))(
    "$label",
    ({ round, hand }) => {
      const seedInput = {
        serverSeed: round.serverSeed,
        randomness: round.randomness,
        matchId: round.matchId,
        roundId: round.roundId,
        handNumber: hand.handNumber,
        deckMode: hand.context.deckMode,
      };

      it("derives the deck seed", () => {
        expect(Buffer.from(buildDeckSeedMessage(seedInput)).toString("hex")).toBe(hand.deckSeedMessage);
        expect(deriveDeckSeed(seedInput)).toBe(hand.deckSeed);
      });

      it("produces the first generator words", () => {
        const stream = createIndexGenerator(hand.deckSeed);
        expect(hand.firstWords.map(() => stream.nextWord())).toEqual(hand.firstWords);
      });

      it("shuffles with the recorded indices", () => {
        const indices: number[] = [];
        const stream = createIndexGenerator(hand.deckSeed);
        const shuffled = shuffleDeck(createCanonicalDeck(hand.context.deckMode), (n) => {
          const j = stream.nextIndex(n);
          indices.push(j);
          return j;
        });
        expect(indices).toEqual(hand.shuffleIndices);
        expect(shuffled).toEqual(hand.shuffledDeck);
      });

      it("builds the dealing order and deal plan", () => {
        expect(plain(listDealingOrder(hand.shuffledDeck, hand.context))).toEqual(hand.dealingOrder);
        const plan = buildDealPlan(hand.shuffledDeck, hand.context);
        expect(plain(plan.map((seatDeal, seat) => ({ seat, ...seatDeal })))).toEqual(hand.plan);
      });

      it("derives the whole hand in one call", () => {
        const deal = deriveHandDeal({ ...seedInput, context: hand.context });
        expect(deal.deckSeed).toBe(hand.deckSeed);
        expect(deal.shuffledDeck).toEqual(hand.shuffledDeck);
        expect(plain(deal.dealingOrder)).toEqual(hand.dealingOrder);
      });
    },
  );
});

describe("generator vector", () => {
  it("reads the word stream", () => {
    const stream = createIndexGenerator(generator.deckSeed);
    expect(generator.words.map(() => stream.nextWord())).toEqual(generator.words);
  });

  it("draws indices with rejection sampling", () => {
    const stream = createIndexGenerator(generator.deckSeed);
    for (const draw of generator.draws) {
      expect(stream.nextIndex(draw.n)).toBe(draw.index);
      expect(stream.wordsConsumed()).toBe(draw.wordsConsumed);
    }
    expect(generator.draws.at(-1)?.wordsConsumed).toBeGreaterThan(generator.draws.length);
  });
});

describe("drand quicknet vectors", () => {
  it("pin the chain parameters", () => {
    expect(quicknet.chain).toEqual({
      hash: DRAND_QUICKNET_CHAIN_HASH,
      schemeID: DRAND_QUICKNET_SCHEME,
      publicKey: DRAND_QUICKNET_PUBLIC_KEY,
      genesisTime: DRAND_QUICKNET_GENESIS_TIME,
      period: DRAND_QUICKNET_PERIOD,
    });
  });

  it.each(quicknet.rounds)("verifies real round $round", (beacon) => {
    expect(verifyBeaconSignature(beacon.round, beacon.signature)).toBe(true);
    expect(beaconRandomness(beacon.signature)).toBe(beacon.randomness);
    expect(verifyBeacon(beacon)).toEqual(beacon);
  });

  it.each(quicknet.invalid)("rejects: $description", (beacon) => {
    expect(verifyBeaconSignature(beacon.round, beacon.signature)).toBe(false);
    expect(verifyBeacon(beacon)).toBeNull();
  });

  it("matches the round arithmetic", () => {
    for (const { unixSeconds, round } of drandTime.roundAt) {
      expect(roundAt(unixSeconds)).toBe(round);
    }
    for (const { round, unixSeconds } of drandTime.timeOf) {
      expect(timeOf(round)).toBe(unixSeconds);
    }
    for (const { commitTimeMs, drandRound } of drandTime.selectDrandRound) {
      expect(selectDrandRound(commitTimeMs)).toBe(drandRound);
    }
  });
});
