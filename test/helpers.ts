import { readFileSync } from "node:fs";
import type { DealContext, DealtCard, DeckCardCode } from "../src/index.js";

export const readVector = <T>(name: string): T =>
  JSON.parse(readFileSync(new URL(`../test-vectors/${name}`, import.meta.url), "utf8")) as T;

export const readRepoFile = (name: string): string => readFileSync(new URL(`../${name}`, import.meta.url), "utf8");

export type VectorHand = {
  handNumber: number;
  context: DealContext & { fantasylandCardsBySeat: Record<string, number | null> };
  deckSeedMessage: string;
  deckSeed: string;
  firstWords: number[];
  shuffleIndices: number[];
  shuffledDeck: DeckCardCode[];
  dealingOrder: DealtCard[];
  plan: { seat: number; fantasyland: DeckCardCode[] | null; streets: DeckCardCode[][] | null }[];
};

export type VectorRound = {
  name: string;
  serverSeed: string;
  commitment: string;
  drandRound: number;
  randomness: string;
  matchId: string;
  roundId: string;
  hands: VectorHand[];
};

export type DealsVector = { rounds: VectorRound[] };

export type GeneratorVector = {
  deckSeed: string;
  words: number[];
  draws: { n: number; index: number; wordsConsumed: number }[];
};

export type QuicknetVector = {
  chain: { hash: string; schemeID: string; publicKey: string; genesisTime: number; period: number };
  rounds: { round: number; signature: string; randomness: string }[];
  invalid: { description: string; round: number; signature: string }[];
};

export type DrandTimeVector = {
  roundAt: { unixSeconds: number; round: number }[];
  timeOf: { round: number; unixSeconds: number }[];
  selectDrandRound: { commitTimeMs: number; drandRound: number }[];
};

export type ProofsVector = {
  cases: {
    name: string;
    proof: unknown;
    beacon: { round: number; signature: string; randomness?: string } | null;
    expected: {
      commitment: boolean;
      beacon: boolean;
      timingAttested: boolean;
      consistency: boolean;
      hands: { number: number; status: string; notAttestedReasons: string[]; issues: string[] }[];
    };
  }[];
  malformed: { name: string; proof: unknown; errorPath: string }[];
};

/** Every hand of deals.json with its round. */
export const allVectorHands = (deals: DealsVector): { round: VectorRound; hand: VectorHand }[] =>
  deals.rounds.flatMap((round) => round.hands.map((hand) => ({ round, hand })));

/** Plain JSON copy, so frozen objects and arrays compare equal to parsed vectors. */
export const plain = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
