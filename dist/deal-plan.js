import { getCanonicalDeck, isCoreMode, isDeckMode, } from "./cards.js";
/** Cards taken by each non-Fantasyland seat at each street (§4.6), indexed by street − 1. */
export const STREET_PULL_COUNTS = Object.freeze({
    pineapple: Object.freeze([5, 3, 3, 3, 3]),
    chinese: Object.freeze([5, 1, 1, 1, 1, 1, 1, 1, 1]),
});
// Only called after assertValidDealContext, which checks that every seat has an entry.
const fantasylandCardsOf = (context, seat) => context.fantasylandCardsBySeat[seat] ?? null;
/** Throws a `RangeError` or `TypeError` when the context is not a valid deal context. */
export function assertValidDealContext(context) {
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
        const count = fantasylandCardsBySeat[seat];
        if (count !== null && (!Number.isSafeInteger(count) || count < 1)) {
            throw new RangeError(`Fantasyland card count of seat ${seat} must be a positive integer or null.`);
        }
    }
    const total = buildScheduleUnchecked(context).reduce((sum, step) => sum + step.count, 0);
    const deckSize = getCanonicalDeck(deckMode).length;
    if (total > deckSize) {
        throw new RangeError(`The deal needs ${total} cards but a ${deckMode} deck has ${deckSize}.`);
    }
}
function buildScheduleUnchecked(context) {
    const { seats, buttonSeat, core } = context;
    const schedule = [];
    // 1. Fantasyland seats, in ascending seat order.
    for (let seat = 0; seat < seats; seat += 1) {
        const count = fantasylandCardsOf(context, seat);
        if (count !== null) {
            schedule.push({ seat, pull: { kind: "fantasyland" }, count });
        }
    }
    // 2. Normal streets, non-Fantasyland seats in turn order from (buttonSeat + 1) mod seats.
    const turnOrder = [];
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
export function buildDealSchedule(context) {
    assertValidDealContext(context);
    return buildScheduleUnchecked(context);
}
const assertShuffledDeck = (shuffledDeck, deckMode) => {
    const canonical = getCanonicalDeck(deckMode);
    if (!Array.isArray(shuffledDeck)) {
        throw new TypeError("The shuffled deck must be an array of card codes.");
    }
    const seen = new Set(shuffledDeck);
    if (shuffledDeck.length !== canonical.length ||
        seen.size !== canonical.length ||
        canonical.some((card) => !seen.has(card))) {
        throw new RangeError(`The shuffled deck is not a permutation of the ${deckMode} deck.`);
    }
};
/**
 * Lists every card of a shuffled deck in dealing order (position 1 = top = last array element),
 * with the seat and pull that receive it. Cards after the last scheduled pull are not dealt.
 */
export function listDealingOrder(shuffledDeck, context) {
    const schedule = buildDealSchedule(context);
    assertShuffledDeck(shuffledDeck, context.deckMode);
    const cardAt = (position) => shuffledDeck[shuffledDeck.length - position];
    const order = [];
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
export function buildDealPlan(shuffledDeck, context) {
    const fantasyland = new Map();
    const streets = new Map();
    for (const { card, seat, pull } of listDealingOrder(shuffledDeck, context)) {
        if (seat === null || pull === null) {
            continue;
        }
        if (pull.kind === "fantasyland") {
            const cards = fantasyland.get(seat) ?? [];
            cards.push(card);
            fantasyland.set(seat, cards);
        }
        else {
            const seatStreets = streets.get(seat) ?? [];
            const cards = seatStreets[pull.street - 1] ?? [];
            cards.push(card);
            seatStreets[pull.street - 1] = cards;
            streets.set(seat, seatStreets);
        }
    }
    return Object.freeze(Array.from({ length: context.seats }, (_, seat) => {
        const fantasylandCards = fantasyland.get(seat);
        if (fantasylandCards !== undefined) {
            return Object.freeze({ fantasyland: Object.freeze(fantasylandCards), streets: null });
        }
        const seatStreets = (streets.get(seat) ?? []).map((cards) => Object.freeze(cards));
        return Object.freeze({ fantasyland: null, streets: Object.freeze(seatStreets) });
    }));
}
/**
 * Cards planned for one pull of a seat, or `null` when that seat has no such pull
 * (unknown seat, street out of range, or a pull kind that does not match the seat).
 */
export function getPlannedCards(plan, seat, pull) {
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
export function getSeatCards(plan, seat) {
    const seatDeal = Number.isInteger(seat) ? plan[seat] : undefined;
    if (seatDeal === undefined) {
        return null;
    }
    if (seatDeal.fantasyland !== null) {
        return seatDeal.fantasyland;
    }
    return seatDeal.streets.flat();
}
