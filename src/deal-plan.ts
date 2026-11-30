import {
  getCanonicalDeck,
  isCoreMode,
  isDeckMode,
  type CoreMode,
  type DeckCardCode,
  type DeckMode,
} from "./cards.js";

/** Cards taken by each non-Fantasyland seat at each street (§4.6), indexed by street − 1. */
export const STREET_PULL_COUNTS: Readonly<Record<CoreMode, readonly number[]>> = Object.freeze({
  pineapple: Object.freeze([5, 3, 3, 3, 3]),
  chinese: Object.freeze([5, 1, 1, 1, 1, 1, 1, 1, 1]),
});

/** Hand context that determines the deal schedule. Seats are numbered `0 … seats − 1`. */
export type DealContext = {
  readonly seats: number;
  readonly buttonSeat: number;
  readonly core: CoreMode;
  readonly deckMode: DeckMode;
  /** One entry per seat: its Fantasyland card count, or `null` for a normal seat. */
  readonly fantasylandCardsBySeat: Readonly<Record<number, number | null>>;
};

/** One pull of a seat: a normal street (numbered from 1) or its Fantasyland cards. */
export type PullRef =
  | { readonly kind: "street"; readonly street: number }
  | { readonly kind: "fantasyland" };

/** One step of the deal schedule. */
export type ScheduledPull = {
  readonly seat: number;
  readonly pull: PullRef;
  readonly count: number;
};

/** Cards allocated to one seat: its Fantasyland cards, or its cards for each street (index = street − 1). */
export type SeatDeal =
  | { readonly fantasyland: readonly DeckCardCode[]; readonly streets: null }
  | { readonly fantasyland: null; readonly streets: readonly (readonly DeckCardCode[])[] };

/** Complete deal plan of a hand, indexed by seat. */
export type DealPlan = readonly SeatDeal[];

/** One card of the shuffled deck in dealing order. */
export type DealtCard = {
  /** 1 for the first card dealt (the top of the shuffled deck). */
  readonly position: number;
  readonly card: DeckCardCode;
  /** Seat that receives the card, or `null` when the card is not dealt. */
  readonly seat: number | null;
  /** Pull that receives the card, or `null` when the card is not dealt. */
  readonly pull: PullRef | null;
};

// Only called after assertValidDealContext, which checks that every seat has an entry.
const fantasylandCardsOf = (context: DealContext, seat: number): number | null =>
  context.fantasylandCardsBySeat[seat] ?? null;

/** Throws a `RangeError` or `TypeError` when the context is not a valid deal context. */
export function assertValidDealContext(context: DealContext): void {
  const { seats, buttonSeat, core, deckMode, fantasylandCardsBySeat } = context;
  if (!Number.isSafeInteger(seats) || seats < 2) {
    throw new RangeError(`seats must be an integer ≥ 2, got ${seats}.`);
  }
  if (!Number.isSafeInteger(buttonSeat) || buttonSeat < 0 || buttonSeat >= seats) {
    throw new RangeError(`buttonSeat must be an integer in [0, ${seats}), got ${buttonSeat}.`);
  }
  if (!isCoreMode(core)) {
    throw new TypeError(`Unknown core "${String(core)}".`);
  }
  if (!isDeckMode(deckMode)) {
    throw new TypeError(`Unknown deck mode "${String(deckMode)}".`);
  }
  if (typeof fantasylandCardsBySeat !== "object" || fantasylandCardsBySeat === null) {
    throw new TypeError("fantasylandCardsBySeat must be an object keyed by seat.");
  }
  const keys = Object.keys(fantasylandCardsBySeat);
  const expectedKeys = Array.from({ length: seats }, (_, seat) => String(seat));
  if (keys.length !== seats || expectedKeys.some((key) => !Object.hasOwn(fantasylandCardsBySeat, key))) {
    throw new RangeError(`fantasylandCardsBySeat must have exactly one entry per seat 0…${seats - 1}.`);
  }
  for (let seat = 0; seat < seats; seat += 1) {
    const count: unknown = fantasylandCardsBySeat[seat];
    if (count !== null && (!Number.isSafeInteger(count) || (count as number) < 1)) {
      throw new RangeError(`Fantasyland card count of seat ${seat} must be a positive integer or null.`);
    }
  }
  const total = buildScheduleUnchecked(context).reduce((sum, step) => sum + step.count, 0);
  const deckSize = getCanonicalDeck(deckMode).length;
  if (total > deckSize) {
    throw new RangeError(`The deal needs ${total} cards but a ${deckMode} deck has ${deckSize}.`);
  }
}

function buildScheduleUnchecked(context: DealContext): ScheduledPull[] {
  const { seats, buttonSeat, core } = context;
  const schedule: ScheduledPull[] = [];
  // 1. Fantasyland seats, in ascending seat order.
  for (let seat = 0; seat < seats; seat += 1) {
    const count = fantasylandCardsOf(context, seat);
    if (count !== null) {
      schedule.push({ seat, pull: { kind: "fantasyland" }, count });
    }
  }
  // 2. Normal streets, non-Fantasyland seats in turn order from (buttonSeat + 1) mod seats.
  const turnOrder: number[] = [];
  for (let offset = 1; offset <= seats; offset += 1) {
    const seat = (buttonSeat + offset) % seats;
    if (fantasylandCardsOf(context, seat) === null) {
      turnOrder.push(seat);
    }
  }
  STREET_PULL_COUNTS[core].forEach((count, index) => {
    for (const seat of turnOrder) {
      schedule.push({ seat, pull: { kind: "street", street: index + 1 }, count });
    }
  });
  return schedule;
}

/** The deal schedule of a context, in dealing order (§4.6). */
export function buildDealSchedule(context: DealContext): readonly ScheduledPull[] {
  assertValidDealContext(context);
  return buildScheduleUnchecked(context);
}

const assertShuffledDeck = (shuffledDeck: readonly DeckCardCode[], deckMode: DeckMode): void => {
  const canonical = getCanonicalDeck(deckMode);
  if (!Array.isArray(shuffledDeck)) {
    throw new TypeError("The shuffled deck must be an array of card codes.");
  }
  const seen = new Set<string>(shuffledDeck);
  if (
    shuffledDeck.length !== canonical.length ||
    seen.size !== canonical.length ||
    canonical.some((card) => !seen.has(card))
  ) {
    throw new RangeError(`The shuffled deck is not a permutation of the ${deckMode} deck.`);
  }
};

/**
 * Lists every card of a shuffled deck in dealing order (position 1 = top = last array element),
 * with the seat and pull that receive it. Cards after the last scheduled pull are not dealt.
 */
export function listDealingOrder(
  shuffledDeck: readonly DeckCardCode[],
  context: DealContext,
): readonly DealtCard[] {
  const schedule = buildDealSchedule(context);
  assertShuffledDeck(shuffledDeck, context.deckMode);
  const cardAt = (position: number): DeckCardCode => shuffledDeck[shuffledDeck.length - position];
  const order: DealtCard[] = [];
  for (const { seat, pull, count } of schedule) {
    for (let i = 0; i < count; i += 1) {
      const position = order.length + 1;
      order.push({ position, card: cardAt(position), seat, pull });
    }
  }
  while (order.length < shuffledDeck.length) {
    const position = order.length + 1;
    order.push({ position, card: cardAt(position), seat: null, pull: null });
  }
  return order;
}

/**
 * Builds the complete deal plan of a hand from its shuffled deck (§4.6): for each seat,
 * its Fantasyland cards or its cards for each street, each pull in dealing order.
 * Throws when the context is invalid or the deck is not a permutation of its deck mode.
 */
export function buildDealPlan(shuffledDeck: readonly DeckCardCode[], context: DealContext): DealPlan {
  const fantasyland = new Map<number, DeckCardCode[]>();
  const streets = new Map<number, DeckCardCode[][]>();
  for (const { card, seat, pull } of listDealingOrder(shuffledDeck, context)) {
    if (seat === null || pull === null) {
      continue;
    }
    if (pull.kind === "fantasyland") {
      const cards = fantasyland.get(seat) ?? [];
      cards.push(card);
      fantasyland.set(seat, cards);
    } else {
      const seatStreets = streets.get(seat) ?? [];
      const cards = seatStreets[pull.street - 1] ?? [];
      cards.push(card);
      seatStreets[pull.street - 1] = cards;
      streets.set(seat, seatStreets);
    }
  }
  return Object.freeze(
    Array.from({ length: context.seats }, (_, seat): SeatDeal => {
      const fantasylandCards = fantasyland.get(seat);
      if (fantasylandCards !== undefined) {
        return Object.freeze({ fantasyland: Object.freeze(fantasylandCards), streets: null });
      }
      const seatStreets = (streets.get(seat) ?? []).map((cards) => Object.freeze(cards));
      return Object.freeze({ fantasyland: null, streets: Object.freeze(seatStreets) });
    }),
  );
}

/**
 * Cards planned for one pull of a seat, or `null` when that seat has no such pull
 * (unknown seat, street out of range, or a pull kind that does not match the seat).
 */
export function getPlannedCards(plan: DealPlan, seat: number, pull: PullRef): readonly DeckCardCode[] | null {
  const seatDeal = Number.isInteger(seat) ? plan[seat] : undefined;
  if (seatDeal === undefined) {
    return null;
  }
  if (pull.kind === "fantasyland") {
    return seatDeal.fantasyland;
  }
  if (seatDeal.streets === null || !Number.isInteger(pull.street) || pull.street < 1) {
    return null;
  }
  return seatDeal.streets[pull.street - 1] ?? null;
}

/** Every card allocated to a seat (all its streets, or its Fantasyland cards), or `null` for an unknown seat. */
export function getSeatCards(plan: DealPlan, seat: number): readonly DeckCardCode[] | null {
  const seatDeal = Number.isInteger(seat) ? plan[seat] : undefined;
  if (seatDeal === undefined) {
    return null;
  }
  if (seatDeal.fantasyland !== null) {
    return seatDeal.fantasyland;
  }
  return seatDeal.streets.flat();
}
