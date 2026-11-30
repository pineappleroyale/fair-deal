// Independent reference implementation of pineapple-deck-v1, written from SPEC.md with
// node:crypto only. It shares no code with src/ (which uses @noble/hashes), so the test vectors
// are confirmed by two implementations rather than by the code that generated them.

import { createHash, createHmac } from "node:crypto";

type Context = {
  seats: number;
  buttonSeat: number;
  core: string;
  deckMode: string;
  fantasylandCardsBySeat: Record<string, number | null>;
};

type Pull = { kind: "street"; street: number } | { kind: "fantasyland" };

const sha256 = (data: Buffer): Buffer => createHash("sha256").update(data).digest();

const uint32 = (value: number): Buffer => {
  const out = Buffer.alloc(4);
  out.writeUInt32BE(value);
  return out;
};

const lengthPrefixed = (data: Buffer): Buffer => Buffer.concat([uint32(data.length), data]);

export function refCommitment(serverSeedHex: string): string {
  return sha256(Buffer.from(serverSeedHex, "hex")).toString("hex");
}

export function refDeckSeedMessage(input: {
  randomness: string;
  matchId: string;
  roundId: string;
  handNumber: number;
  deckMode: string;
}): string {
  return Buffer.concat([
    lengthPrefixed(Buffer.from("pineapple-deck-v1", "utf8")),
    lengthPrefixed(Buffer.from(input.randomness, "hex")),
    lengthPrefixed(Buffer.from(input.matchId, "utf8")),
    lengthPrefixed(Buffer.from(input.roundId, "utf8")),
    uint32(input.handNumber),
    lengthPrefixed(Buffer.from(input.deckMode, "utf8")),
  ]).toString("hex");
}

export function refDeckSeed(serverSeedHex: string, messageHex: string): string {
  return createHmac("sha256", Buffer.from(serverSeedHex, "hex")).update(Buffer.from(messageHex, "hex")).digest("hex");
}

/** Infinite stream of u32be words: SHA-256(deckSeed ‖ u32be(k)) for k = 0, 1, … */
export function* refWords(deckSeedHex: string): Generator<number, never, void> {
  const seed = Buffer.from(deckSeedHex, "hex");
  for (let k = 0; ; k += 1) {
    const block = sha256(Buffer.concat([seed, uint32(k)]));
    for (let offset = 0; offset < 32; offset += 4) {
      yield block.readUInt32BE(offset);
    }
  }
}

/** nextIndex(n) by rejection sampling, computed with BigInt. */
export function refIndexStream(deckSeedHex: string): { next: (n: number) => number; consumed: () => number } {
  const words = refWords(deckSeedHex);
  let consumed = 0;
  const range = 1n << 32n;
  return {
    next(n: number): number {
      const bn = BigInt(n);
      const limit = range - (range % bn);
      for (;;) {
        const x = BigInt(words.next().value);
        consumed += 1;
        if (x < limit) {
          return Number(x % bn);
        }
      }
    },
    consumed: () => consumed,
  };
}

export function refCanonicalDeck(deckMode: string): string[] {
  const deck: string[] = [];
  for (const rank of "23456789TJQKA") {
    for (const suit of "shdc") {
      deck.push(rank + suit);
    }
  }
  if (deckMode === "jokers54") {
    deck.push("X1", "X2");
  }
  return deck;
}

export function refShuffle(deck: readonly string[], nextIndex: (n: number) => number): { deck: string[]; indices: number[] } {
  const out = [...deck];
  const indices: number[] = [];
  for (let i = out.length - 1; i >= 1; i -= 1) {
    const j = nextIndex(i + 1);
    indices.push(j);
    [out[i], out[j]] = [out[j] as string, out[i] as string];
  }
  return { deck: out, indices };
}

/** Deals from the top (the end of the array) following the fixed schedule. */
export function refDeal(shuffled: readonly string[], context: Context): {
  plan: { seat: number; fantasyland: string[] | null; streets: string[][] | null }[];
  dealingOrder: { position: number; card: string; seat: number | null; pull: Pull | null }[];
} {
  const stack = [...shuffled];
  const dealingOrder: { position: number; card: string; seat: number | null; pull: Pull | null }[] = [];
  const take = (count: number, seat: number, pull: Pull): string[] => {
    const cards: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const card = stack.pop() as string;
      cards.push(card);
      dealingOrder.push({ position: dealingOrder.length + 1, card, seat, pull });
    }
    return cards;
  };
  const flCount = (seat: number): number | null => context.fantasylandCardsBySeat[String(seat)] ?? null;

  const plan = Array.from({ length: context.seats }, (_, seat) => ({
    seat,
    fantasyland: null as string[] | null,
    streets: null as string[][] | null,
  }));
  for (const entry of plan) {
    const count = flCount(entry.seat);
    if (count !== null) {
      entry.fantasyland = take(count, entry.seat, { kind: "fantasyland" });
    }
  }
  const order: number[] = [];
  for (let step = 1; step <= context.seats; step += 1) {
    const seat = (context.buttonSeat + step) % context.seats;
    if (flCount(seat) === null) {
      order.push(seat);
      (plan[seat] as (typeof plan)[number]).streets = [];
    }
  }
  const counts = context.core === "pineapple" ? [5, 3, 3, 3, 3] : [5, 1, 1, 1, 1, 1, 1, 1, 1];
  counts.forEach((count, index) => {
    for (const seat of order) {
      (plan[seat]?.streets as string[][]).push(take(count, seat, { kind: "street", street: index + 1 }));
    }
  });
  while (stack.length > 0) {
    dealingOrder.push({ position: dealingOrder.length + 1, card: stack.pop() as string, seat: null, pull: null });
  }
  return { plan, dealingOrder };
}

export function refBeaconRandomness(signatureHex: string): string {
  return sha256(Buffer.from(signatureHex, "hex")).toString("hex");
}

export const refRoundAt = (t: number, genesis: number, period: number): number => Math.floor((t - genesis) / period) + 1;
export const refTimeOf = (round: number, genesis: number, period: number): number => genesis + (round - 1) * period;
