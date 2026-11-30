import { describe, expect, it } from "vitest";
import {
  assertValidDealContext,
  buildDealPlan,
  buildDealSchedule,
  createCanonicalDeck,
  createIndexGenerator,
  deriveShuffledDeck,
  getPlannedCards,
  getSeatCards,
  JOKERS54_DECK_CODES,
  listDealingOrder,
  roundAt,
  selectDrandRound,
  shuffleDeck,
  STANDARD52_DECK_CODES,
  timeOf,
  type DealContext,
} from "../src/index.js";
import * as dealEntry from "../src/deal.js";

const SEED = "07534cfd16be8880e74a82c14199031f75ddc89e60d5f838ae1082fe99add001";

const context = (overrides: Partial<DealContext> = {}): DealContext => ({
  seats: 2,
  buttonSeat: 1,
  core: "pineapple",
  deckMode: "standard52",
  fantasylandCardsBySeat: { 0: null, 1: null },
  ...overrides,
});

describe("canonical decks", () => {
  it("lists ranks ascending with suits s h d c, jokers last", () => {
    expect(STANDARD52_DECK_CODES.slice(0, 5)).toEqual(["2s", "2h", "2d", "2c", "3s"]);
    expect(STANDARD52_DECK_CODES.at(-1)).toBe("Ac");
    expect(STANDARD52_DECK_CODES).toHaveLength(52);
    expect(new Set(STANDARD52_DECK_CODES).size).toBe(52);
    expect(JOKERS54_DECK_CODES.slice(52)).toEqual(["X1", "X2"]);
    expect(Object.isFrozen(STANDARD52_DECK_CODES)).toBe(true);
  });

  it("returns mutable copies", () => {
    const deck = createCanonicalDeck("jokers54");
    deck.pop();
    expect(JOKERS54_DECK_CODES).toHaveLength(54);
  });
});

describe("index generator", () => {
  it("rejects n outside [2, 2^32]", () => {
    const { nextIndex } = createIndexGenerator(SEED);
    for (const n of [1, 0, -3, 2.5, 2 ** 32 + 1, Number.NaN]) {
      expect(() => nextIndex(n)).toThrow(RangeError);
    }
  });

  it("rejects malformed deck seeds", () => {
    expect(() => createIndexGenerator(SEED.toUpperCase())).toThrow(TypeError);
    expect(() => createIndexGenerator(SEED.slice(2))).toThrow(TypeError);
  });

  it("works as a detached RandomIndexGenerator", () => {
    const { nextIndex } = createIndexGenerator(SEED);
    expect(shuffleDeck(createCanonicalDeck("standard52"), nextIndex)).toEqual(deriveShuffledDeck(SEED, "standard52"));
  });
});

describe("shuffleDeck", () => {
  it("does not modify its input and rejects invalid indices", () => {
    const deck = createCanonicalDeck("standard52");
    shuffleDeck(deck, () => 0);
    expect(deck).toEqual(STANDARD52_DECK_CODES);
    expect(() => shuffleDeck(deck, (n) => n)).toThrow(/Invalid random index/);
    expect(() => shuffleDeck(deck, () => 0.5)).toThrow(/Invalid random index/);
  });
});

describe("deal schedule", () => {
  it("deals Fantasyland seats first in ascending order, then streets from the seat after the button", () => {
    const schedule = buildDealSchedule(
      context({ seats: 3, buttonSeat: 0, fantasylandCardsBySeat: { 0: null, 1: 15, 2: null } }),
    );
    expect(schedule.slice(0, 3)).toEqual([
      { seat: 1, pull: { kind: "fantasyland" }, count: 15 },
      { seat: 2, pull: { kind: "street", street: 1 }, count: 5 },
      { seat: 0, pull: { kind: "street", street: 1 }, count: 5 },
    ]);
    expect(schedule).toHaveLength(1 + 2 * 5);
  });

  it("uses 9 streets for chinese", () => {
    const schedule = buildDealSchedule(context({ core: "chinese" }));
    expect(schedule.map((step) => step.count)).toEqual([5, 5, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1]);
  });

  it("handles a hand where every seat is in Fantasyland", () => {
    const ctx = context({ fantasylandCardsBySeat: { 0: 14, 1: 17 } });
    const plan = buildDealPlan(deriveShuffledDeck(SEED, "standard52"), ctx);
    expect(plan.map((seat) => seat.fantasyland?.length)).toEqual([14, 17]);
    expect(plan.every((seat) => seat.streets === null)).toBe(true);
  });

  it.each([
    ["seats below 2", context({ seats: 1, buttonSeat: 0, fantasylandCardsBySeat: { 0: null } })],
    ["button out of range", context({ buttonSeat: 2 })],
    ["unknown core", context({ core: "omaha" as never })],
    ["unknown deck", context({ deckMode: "tarot" as never })],
    ["missing seat entry", context({ fantasylandCardsBySeat: { 0: null } })],
    ["extra seat entry", context({ fantasylandCardsBySeat: { 0: null, 1: null, 2: null } })],
    ["undefined entry", context({ fantasylandCardsBySeat: { 0: null, 1: undefined as never } })],
    ["zero Fantasyland cards", context({ fantasylandCardsBySeat: { 0: 0, 1: null } })],
    ["fractional Fantasyland cards", context({ fantasylandCardsBySeat: { 0: 13.5, 1: null } })],
    ["more cards than the deck", context({ seats: 4, buttonSeat: 0, fantasylandCardsBySeat: { 0: null, 1: null, 2: null, 3: null } })],
  ])("rejects %s", (_label, ctx) => {
    expect(() => assertValidDealContext(ctx)).toThrow();
  });

  it("accepts the largest pineapple and chinese tables", () => {
    expect(() => assertValidDealContext(context({ seats: 3, buttonSeat: 2, fantasylandCardsBySeat: { 0: null, 1: null, 2: 17 } }))).not.toThrow();
    expect(() =>
      assertValidDealContext(context({ seats: 4, buttonSeat: 0, core: "chinese", fantasylandCardsBySeat: { 0: null, 1: null, 2: null, 3: null } })),
    ).not.toThrow();
  });
});

describe("deal plan", () => {
  const ctx = context({ seats: 3, buttonSeat: 2, deckMode: "jokers54", fantasylandCardsBySeat: { 0: 14, 1: null, 2: null } });
  const deck = deriveShuffledDeck(SEED, "jokers54");
  const plan = buildDealPlan(deck, ctx);

  it("allocates distinct cards from the top of the deck", () => {
    const dealt = plan.flatMap((_, seat) => getSeatCards(plan, seat) ?? []);
    expect(new Set(dealt).size).toBe(dealt.length);
    expect(dealt).toHaveLength(14 + 2 * 17);
    const order = listDealingOrder(deck, ctx);
    expect(order[0]).toEqual({ position: 1, card: deck.at(-1), seat: 0, pull: { kind: "fantasyland" } });
    expect(order.filter((entry) => entry.seat === null)).toHaveLength(54 - dealt.length);
    expect(order.map((entry) => entry.card)).toEqual([...deck].reverse());
  });

  it("returns planned pulls and null for pulls a seat does not have", () => {
    expect(getPlannedCards(plan, 0, { kind: "fantasyland" })).toHaveLength(14);
    expect(getPlannedCards(plan, 0, { kind: "street", street: 1 })).toBeNull();
    expect(getPlannedCards(plan, 1, { kind: "fantasyland" })).toBeNull();
    expect(getPlannedCards(plan, 1, { kind: "street", street: 5 })).toHaveLength(3);
    expect(getPlannedCards(plan, 1, { kind: "street", street: 6 })).toBeNull();
    expect(getPlannedCards(plan, 1, { kind: "street", street: 0 })).toBeNull();
    expect(getPlannedCards(plan, 3, { kind: "street", street: 1 })).toBeNull();
    expect(getSeatCards(plan, -1)).toBeNull();
  });

  it("is frozen", () => {
    expect(Object.isFrozen(plan)).toBe(true);
    expect(Object.isFrozen(plan[1]?.streets?.[0])).toBe(true);
  });

  it("rejects a deck that is not a permutation of the deck mode", () => {
    expect(() => buildDealPlan(deck.slice(1), ctx)).toThrow(RangeError);
    expect(() => buildDealPlan([...deck.slice(1), deck[1] as never], ctx)).toThrow(RangeError);
    expect(() => buildDealPlan(deriveShuffledDeck(SEED, "standard52"), ctx)).toThrow(RangeError);
  });
});

describe("drand rounds", () => {
  it("selectDrandRound equals roundAt((t + lead) / 1000) + 1", () => {
    let t = 1_796_078_361_000;
    for (let i = 0; i < 5000; i += 1) {
      t += (i * 7919) % 1000;
      expect(selectDrandRound(t)).toBe(roundAt((t + 3000) / 1000) + 1);
    }
  });

  it("publishes the selected round more than the lead and at most lead + period after the commitment", () => {
    for (const t of [1_796_078_361_000, 1_796_078_361_001, 1_796_078_363_999]) {
      const delay = timeOf(selectDrandRound(t)) * 1000 - t;
      expect(delay).toBeGreaterThan(3000);
      expect(delay).toBeLessThanOrEqual(6000);
    }
  });

  it("rejects invalid inputs", () => {
    expect(() => roundAt(0)).toThrow(RangeError);
    expect(() => timeOf(0)).toThrow(RangeError);
    expect(() => timeOf(1.5)).toThrow(RangeError);
    expect(() => selectDrandRound(1.5)).toThrow(RangeError);
  });
});

describe("./deal entry point", () => {
  it("exposes the dealing API without beacon or proof code", () => {
    expect(dealEntry.deriveHandDeal).toBeTypeOf("function");
    expect(dealEntry.buildDealPlan).toBeTypeOf("function");
    expect("verifyBeacon" in dealEntry).toBe(false);
    expect("verifyProof" in dealEntry).toBe(false);
  });
});
