// Regenerates the derived test vectors from the committed build in dist/ and the real drand
// beacons in test-vectors/drand-quicknet.json, then refreshes the dealing-order examples in
// README.md and SPEC.md. CI runs it and fails if anything changes.
//
// Usage: npm run build && npm run vectors

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  buildDeckSeedMessage,
  computeCommitment,
  createIndexGenerator,
  DRAND_QUICKNET_GENESIS_TIME,
  deriveHandDeal,
  getSeatCards,
  parseProof,
  roundAt,
  selectDrandRound,
  shuffleDeck,
  createCanonicalDeck,
  timeOf,
  verifyBeacon,
  verifyProof,
} from "../dist/index.js";

const root = new URL("../", import.meta.url);
const vectorsDir = new URL("test-vectors/", root);
const readJson = (url) => JSON.parse(readFileSync(url, "utf8"));
const bytesToHex = (bytes) => Buffer.from(bytes).toString("hex");
const labelSeed = (label) => createHash("sha256").update(`fair-deal test vector: ${label}`).digest("hex");

function assert(condition, message) {
  if (!condition) {
    throw new Error(`Vector generation check failed: ${message}`);
  }
}

// ---------------------------------------------------------------------------
// JSON formatting: small arrays and objects stay on one line.
// ---------------------------------------------------------------------------

function inlineJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(inlineJson).join(", ")}]`;
  }
  if (typeof value === "object" && value !== null) {
    const entries = Object.entries(value).map(([key, item]) => `${JSON.stringify(key)}: ${inlineJson(item)}`);
    return entries.length === 0 ? "{}" : `{ ${entries.join(", ")} }`;
  }
  return JSON.stringify(value);
}

const isPrimitiveArray = (value) =>
  Array.isArray(value) && value.every((item) => typeof item !== "object" || item === null);

function formatJson(value, indent = "") {
  const inline = inlineJson(value);
  if (typeof value !== "object" || value === null || isPrimitiveArray(value) || inline.length + indent.length <= 100) {
    return inline;
  }
  const next = `${indent}  `;
  if (Array.isArray(value)) {
    const items = value.map((item) => `${next}${formatJson(item, next)}`);
    return `[\n${items.join(",\n")}\n${indent}]`;
  }
  const entries = Object.entries(value).map(([key, item]) => `${next}${JSON.stringify(key)}: ${formatJson(item, next)}`);
  return `{\n${entries.join(",\n")}\n${indent}}`;
}

const writeJson = (name, value) => writeFileSync(new URL(name, vectorsDir), `${formatJson(value)}\n`);

// ---------------------------------------------------------------------------
// Real beacons
// ---------------------------------------------------------------------------

const quicknet = readJson(new URL("drand-quicknet.json", vectorsDir));
const beaconOf = (round) => {
  const beacon = quicknet.rounds.find((item) => item.round === round);
  assert(beacon !== undefined && verifyBeacon(beacon) !== null, `real beacon ${round} verifies`);
  return beacon;
};

// ---------------------------------------------------------------------------
// Deals: several hands of each round, with Fantasyland seats, both cores and both decks.
// ---------------------------------------------------------------------------

const fl = (...counts) => Object.fromEntries(counts.map((count, seat) => [String(seat), count]));

const ROUNDS = [
  {
    name: "Heads-up pineapple, standard52",
    label: "round A",
    drandRound: 34425000,
    matchId: "test-match-A",
    roundId: "test-round-A",
    hands: [
      { seats: 2, buttonSeat: 1, core: "pineapple", deckMode: "standard52", fantasylandCardsBySeat: fl(null, null) },
      { seats: 2, buttonSeat: 0, core: "pineapple", deckMode: "standard52", fantasylandCardsBySeat: fl(14, null) },
      { seats: 2, buttonSeat: 1, core: "pineapple", deckMode: "standard52", fantasylandCardsBySeat: fl(15, 14) },
      { seats: 2, buttonSeat: 0, core: "pineapple", deckMode: "standard52", fantasylandCardsBySeat: fl(null, 16) },
    ],
  },
  {
    name: "Three seats pineapple, jokers54",
    label: "round B",
    drandRound: 34425001,
    matchId: "test-match-B",
    roundId: "test-round-B",
    hands: [
      { seats: 3, buttonSeat: 0, core: "pineapple", deckMode: "jokers54", fantasylandCardsBySeat: fl(null, null, null) },
      { seats: 3, buttonSeat: 1, core: "pineapple", deckMode: "jokers54", fantasylandCardsBySeat: fl(null, null, 17) },
      { seats: 3, buttonSeat: 2, core: "pineapple", deckMode: "jokers54", fantasylandCardsBySeat: fl(14, null, 15) },
    ],
  },
  {
    name: "Three seats chinese, standard52",
    label: "round C",
    drandRound: 34425002,
    matchId: "test-match-C",
    roundId: "test-round-C",
    hands: [
      { seats: 3, buttonSeat: 2, core: "chinese", deckMode: "standard52", fantasylandCardsBySeat: fl(null, null, null) },
      { seats: 3, buttonSeat: 0, core: "chinese", deckMode: "standard52", fantasylandCardsBySeat: fl(null, 13, null) },
    ],
  },
  {
    name: "Heads-up chinese, jokers54, non-ASCII identifiers",
    label: "round D",
    drandRound: 34298452,
    matchId: "match-🍍-é",
    roundId: "round-ü",
    hands: [
      { seats: 2, buttonSeat: 0, core: "chinese", deckMode: "jokers54", fantasylandCardsBySeat: fl(null, 13) },
    ],
  },
];

const FIRST_WORDS = 16;

function deriveVectorHand(round, serverSeed, randomness, handNumber, context) {
  const seedInput = { serverSeed, randomness, matchId: round.matchId, roundId: round.roundId, handNumber, deckMode: context.deckMode };
  const deal = deriveHandDeal({ ...seedInput, context });

  const words = createIndexGenerator(deal.deckSeed);
  const firstWords = Array.from({ length: FIRST_WORDS }, () => words.nextWord());

  const generator = createIndexGenerator(deal.deckSeed);
  const shuffleIndices = [];
  const shuffled = shuffleDeck(createCanonicalDeck(context.deckMode), (n) => {
    const j = generator.nextIndex(n);
    shuffleIndices.push(j);
    return j;
  });
  assert(JSON.stringify(shuffled) === JSON.stringify(deal.shuffledDeck), "shuffle matches deriveHandDeal");

  return {
    handNumber,
    context,
    deckSeedMessage: bytesToHex(buildDeckSeedMessage(seedInput)),
    deckSeed: deal.deckSeed,
    firstWords,
    shuffleIndices,
    shuffledDeck: deal.shuffledDeck,
    dealingOrder: deal.dealingOrder,
    plan: deal.plan.map((seatDeal, seat) => ({ seat, ...seatDeal })),
  };
}

const dealRounds = ROUNDS.map((round) => {
  const serverSeed = labelSeed(round.label);
  const beacon = beaconOf(round.drandRound);
  return {
    name: round.name,
    serverSeed,
    commitment: computeCommitment(serverSeed),
    drandRound: round.drandRound,
    randomness: beacon.randomness,
    matchId: round.matchId,
    roundId: round.roundId,
    hands: round.hands.map((context, index) => deriveVectorHand(round, serverSeed, beacon.randomness, index + 1, context)),
  };
});

writeJson("deals.json", {
  description:
    "pineapple-deck-v1 deals. shuffledDeck is the array produced by the shuffle (the top of the deck is the last element); dealingOrder lists the same deck from the top (position 1 = first card dealt). shuffleIndices are the j values drawn for i = length − 1 down to 1. firstWords are the first generator words (u32be). plan streets are indexed by street − 1.",
  rounds: dealRounds,
});

// ---------------------------------------------------------------------------
// Generator: rejection sampling needs large n to show up.
// ---------------------------------------------------------------------------

const generatorSeed = dealRounds[0].hands[0].deckSeed;
const generatorSequence = [
  2, 3, 52, 54, 2 ** 32, 2 ** 32 - 1,
  ...Array(12).fill(2 ** 31 + 1),
  ...Array(8).fill(3 * 2 ** 30 + 1),
];
const indexStream = createIndexGenerator(generatorSeed);
const draws = generatorSequence.map((n) => ({ n, index: indexStream.nextIndex(n), wordsConsumed: indexStream.wordsConsumed() }));
assert(draws.at(-1).wordsConsumed > draws.length, "the generator vector exercises rejection sampling");
// Whole SHA-256 blocks (8 words each) covering every word the draws read.
const wordStream = createIndexGenerator(generatorSeed);
const generatorWords = Array.from({ length: Math.ceil(draws.at(-1).wordsConsumed / 8) * 8 }, () => wordStream.nextWord());

writeJson("generator.json", {
  description:
    "Index generator of pineapple-deck-v1 for one deck seed. words are the first words of the stream; draws call nextIndex(n) in order on a fresh generator, and wordsConsumed counts every word read so far, rejected ones included.",
  deckSeed: generatorSeed,
  words: generatorWords,
  draws,
});

// ---------------------------------------------------------------------------
// drand round arithmetic.
// ---------------------------------------------------------------------------

const genesisMs = DRAND_QUICKNET_GENESIS_TIME * 1000;
const roundAtTimes = [
  DRAND_QUICKNET_GENESIS_TIME,
  DRAND_QUICKNET_GENESIS_TIME + 2.999,
  DRAND_QUICKNET_GENESIS_TIME + 3,
  timeOf(34298452) - 0.001,
  timeOf(34298452),
  timeOf(34425000) + 1.5,
];
const commitTimesMs = [
  genesisMs - 3000,
  genesisMs - 1,
  timeOf(34425000) * 1000 - 3000 - 1,
  timeOf(34425000) * 1000 - 3000,
  timeOf(34425000) * 1000 - 3000 + 2999,
  Date.UTC(2026, 10, 26, 10, 15, 2, 120),
];
writeJson("drand-time.json", {
  description:
    "Quicknet round arithmetic. roundAt takes Unix seconds; timeOf returns Unix seconds; selectDrandRound takes the commitment time in Unix milliseconds and returns roundAt((t + 3000) / 1000) + 1.",
  roundAt: roundAtTimes.map((t) => ({ unixSeconds: t, round: roundAt(t) })),
  timeOf: [1, 2, 34298452, 34425000].map((round) => ({ round, unixSeconds: timeOf(round) })),
  selectDrandRound: commitTimesMs.map((commitTimeMs) => ({ commitTimeMs, drandRound: selectDrandRound(commitTimeMs) })),
});

// ---------------------------------------------------------------------------
// Proofs: one round seen from seat 0, then variations with their expected outcome.
// ---------------------------------------------------------------------------

const roundA = dealRounds[0];
const beaconA = beaconOf(roundA.drandRound);
const otherBeacon = beaconOf(roundA.drandRound + 1);
const isoAt = (ms) => new Date(ms).toISOString();
const roundTimeMs = timeOf(roundA.drandRound) * 1000;

const ownPullsOf = (hand, seat) => {
  const seatDeal = hand.plan[seat];
  return seatDeal.fantasyland !== null
    ? [{ kind: "fantasyland", cards: [...seatDeal.fantasyland].sort() }]
    : seatDeal.streets.map((cards, index) => ({ kind: "street", street: index + 1, cards: [...cards].sort() }));
};

const boardOf = (hand, seat) => {
  const cards = getSeatCards(hand.plan.map(({ fantasyland, streets }) => ({ fantasyland, streets })), seat);
  return { top: cards.slice(0, 3), middle: cards.slice(3, 8), bottom: cards.slice(8, 13) };
};

const baseProof = () => ({
  format: "fair-deal-proof",
  formatVersion: 1,
  algorithm: "pineapple-deck-v1",
  drandChainHash: quicknet.chain.hash,
  matchId: roundA.matchId,
  roundId: roundA.roundId,
  viewerSeat: 0,
  commitment: roundA.commitment,
  drandRound: roundA.drandRound,
  commitmentReceivedAt: isoAt(roundTimeMs - 4200),
  drandLatestRoundAtReceipt: roundA.drandRound - 2,
  serverSeed: roundA.serverSeed,
  hands: roundA.hands.map((hand) => ({
    number: hand.handNumber,
    handId: `test-hand-A${hand.handNumber}`,
    status: "derived",
    context: hand.context,
    ownPulls: ownPullsOf(hand, 0),
    opponentFinalBoards: { 1: boardOf(hand, 1) },
  })),
});

const withProof = (edit) => {
  const proof = baseProof();
  edit(proof);
  return proof;
};
const seat1Card = (handIndex) => getSeatCards(roundA.hands[handIndex].plan, 1)[0];
const seat0Card = (handIndex) => getSeatCards(roundA.hands[handIndex].plan, 0)[0];
const V = "verified";
const N = "not_attested";
const F = "failed";
const A = "not_applicable";

const PROOF_CASES = [
  { name: "all hands verified", proof: baseProof(), beacon: beaconA, statuses: [V, V, V, V] },
  {
    name: "revealed seed does not match the commitment",
    proof: withProof((p) => { p.serverSeed = labelSeed("another seed"); }),
    beacon: beaconA,
    statuses: [F, F, F, F],
  },
  {
    name: "a recorded pull differs from the recomputed deal",
    proof: withProof((p) => { p.hands[0].ownPulls[2].cards[0] = seat1Card(0); }),
    beacon: beaconA,
    statuses: [F, V, V, V],
  },
  {
    name: "a recorded Fantasyland pull for a seat that was not in Fantasyland",
    proof: withProof((p) => { p.hands[0].ownPulls = [{ kind: "fantasyland", cards: p.hands[1].ownPulls[0].cards }]; }),
    beacon: beaconA,
    statuses: [F, V, V, V],
  },
  {
    name: "an opponent board holds a card allocated to another seat",
    proof: withProof((p) => { p.hands[2].opponentFinalBoards[1].bottom[4] = seat0Card(2); }),
    beacon: beaconA,
    statuses: [V, V, F, V],
  },
  {
    name: "context that cannot be dealt",
    proof: withProof((p) => { p.hands[3].context = { ...p.hands[3].context, buttonSeat: 2 }; }),
    beacon: beaconA,
    statuses: [V, V, V, F],
  },
  {
    name: "hand numbers with a gap",
    proof: withProof((p) => { p.hands.splice(2, 1); }),
    beacon: beaconA,
    statuses: [F, F, F],
  },
  {
    name: "commitment received when the drand round was published",
    proof: withProof((p) => { p.commitmentReceivedAt = isoAt(roundTimeMs); }),
    beacon: beaconA,
    statuses: [N, N, N, N],
  },
  {
    name: "relay already had the drand round at receipt",
    proof: withProof((p) => { p.drandLatestRoundAtReceipt = roundA.drandRound; }),
    beacon: beaconA,
    statuses: [N, N, N, N],
  },
  {
    name: "no receipt time",
    proof: withProof((p) => { p.commitmentReceivedAt = null; p.drandLatestRoundAtReceipt = null; }),
    beacon: beaconA,
    statuses: [N, N, N, N],
  },
  {
    name: "no relay returned the beacon",
    proof: baseProof(),
    beacon: null,
    statuses: [N, N, N, N],
  },
  {
    name: "beacon signature for another round",
    proof: baseProof(),
    beacon: { round: roundA.drandRound, signature: otherBeacon.signature },
    statuses: [N, N, N, N],
  },
  {
    name: "a hand missing from the journal",
    proof: withProof((p) => { p.hands[1].ownPulls = null; }),
    beacon: beaconA,
    statuses: [V, N, V, V],
  },
  {
    name: "a hand voided by test tooling",
    proof: withProof((p) => { p.hands[3].status = "void"; }),
    beacon: beaconA,
    statuses: [V, V, V, A],
  },
  {
    name: "a round cancelled before its first deal",
    proof: withProof((p) => {
      p.hands = [{ ...p.hands[0], status: "awaiting_beacon", ownPulls: [], opponentFinalBoards: {} }];
    }),
    beacon: beaconA,
    statuses: [A],
  },
];

const proofCases = PROOF_CASES.map(({ name, proof, beacon, statuses }) => {
  const report = verifyProof(parseProof(proof), beacon);
  const actual = report.hands.map((hand) => hand.status);
  assert(JSON.stringify(actual) === JSON.stringify(statuses), `${name}: expected ${statuses}, got ${actual}`);
  return {
    name,
    proof,
    beacon,
    expected: {
      commitment: report.commitment.passed,
      beacon: report.beacon.passed,
      timingAttested: report.timing.attested,
      consistency: report.consistency.passed,
      hands: report.hands.map(({ number, status, notAttestedReasons, issues }) => ({
        number,
        status,
        notAttestedReasons,
        issues: issues.map((issue) => issue.code),
      })),
    },
  };
});

const MALFORMED_CASES = [
  { name: "unknown format version", path: "$.formatVersion", edit: (p) => { p.formatVersion = 2; } },
  { name: "another drand chain", path: "$.drandChainHash", edit: (p) => { p.drandChainHash = "00".repeat(32); } },
  { name: "uppercase hex commitment", path: "$.commitment", edit: (p) => { p.commitment = p.commitment.toUpperCase(); } },
  { name: "receipt time without a UTC designator", path: "$.commitmentReceivedAt", edit: (p) => { p.commitmentReceivedAt = p.commitmentReceivedAt.slice(0, -1); } },
  { name: "unknown pull kind", path: "$.hands[0].ownPulls[0].kind", edit: (p) => { p.hands[0].ownPulls[0].kind = "draw"; } },
  { name: "non-numeric seat key", path: "$.hands[0].opponentFinalBoards.x", edit: (p) => { p.hands[0].opponentFinalBoards = { x: p.hands[0].opponentFinalBoards[1] }; } },
];

const malformedCases = MALFORMED_CASES.map(({ name, path, edit }) => {
  const proof = withProof(edit);
  let thrownPath = null;
  try {
    parseProof(proof);
  } catch (error) {
    thrownPath = error.path ?? null;
  }
  assert(thrownPath === path, `${name}: expected a format error at ${path}, got ${thrownPath}`);
  return { name, proof, errorPath: path };
});

writeJson("proofs.json", {
  description:
    "Proof files (format version 1) with the beacon a relay returned (null: no relay answered) and the expected checks and per-hand statuses. The deals come from the first round of deals.json, seen from seat 0. malformed lists proofs that must be rejected as invalid files, with the JSON path of the offending value.",
  cases: proofCases,
  malformed: malformedCases,
});

// ---------------------------------------------------------------------------
// Dealing-order examples in README.md and SPEC.md.
// ---------------------------------------------------------------------------

const describePull = (pull) => (pull === null ? "not dealt" : pull.kind === "fantasyland" ? "Fantasyland" : `street ${pull.street}`);

function dealingOrderTable(hand, { dealtOnly }) {
  const rows = hand.dealingOrder
    .filter((entry) => !dealtOnly || entry.seat !== null)
    .map(({ position, card, seat, pull }) => `| ${position} | \`${card}\` | ${seat === null ? "—" : seat} | ${describePull(pull)} |`);
  return ["| # | Card | Seat | Pull |", "|---:|---|---:|---|", ...rows].join("\n");
}

function replaceBetween(file, marker, content) {
  const url = new URL(file, root);
  const text = readFileSync(url, "utf8");
  const start = `<!-- ${marker}:start -->`;
  const end = `<!-- ${marker}:end -->`;
  const from = text.indexOf(start);
  const to = text.indexOf(end);
  assert(from !== -1 && to > from, `${file} has the ${marker} markers`);
  writeFileSync(url, `${text.slice(0, from + start.length)}\n${content}\n${text.slice(to)}`);
}

const exampleHand = roundA.hands[0];
replaceBetween("README.md", "dealing-order-example", dealingOrderTable(exampleHand, { dealtOnly: true }));
replaceBetween("SPEC.md", "dealing-order-example", dealingOrderTable(exampleHand, { dealtOnly: false }));

console.log(
  `Wrote deals (${dealRounds.reduce((n, r) => n + r.hands.length, 0)} hands), generator, drand-time and proofs (${proofCases.length} + ${malformedCases.length} malformed) vectors.`,
);
