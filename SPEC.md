# pineapple-deck-v1

This document is the normative specification of `pineapple-deck-v1`, the algorithm
Pineapple Royale uses to deal cards, and of the proof format and checks that let any
player verify a deal after the round. The algorithm is frozen once in production: any
change becomes `pineapple-deck-v2` with its own specification.

The reference implementation is the TypeScript package in [`src/`](src/). Every
implementation must reproduce the [test vectors](test-vectors/).

## 1. Overview

- When a round is created, the server picks a secret `serverSeed`, publishes its
  commitment `SHA-256(serverSeed)` and a drand round number that does not exist yet.
- The randomness of that drand round, published a few seconds later by the League of
  Entropy, is combined with the seed to derive each hand's deck.
- When the round ends, the seed is revealed. Anyone can then recompute every hand of the
  round and check it against the cards they received.

The server commits to its seed before the drand randomness exists, and cannot predict
or influence that randomness. Trying seeds until one gives a favorable deck is
therefore pointless, and a seed changed after the commitment fails the commitment
check. Each hand's cards are fixed before play and can be recomputed by anyone once
the seed is revealed.

## 2. Notation

`‖` is byte concatenation. `u32be(n)` and `u64be(n)` are big-endian unsigned integers.
`field(x) = u32be(byteLength(x)) ‖ x`. Strings are UTF-8. Hex is lowercase.

## 3. Randomness source: drand quicknet

drand is a distributed randomness beacon operated by the League of Entropy. Each round
is a BLS threshold signature: it cannot be predicted or biased unless a threshold of
operators colludes, and anyone can verify it against the chain public key.

Pinned chain parameters (values from the chain's `/info` endpoint):

| Parameter | Value |
|---|---|
| Chain hash | `52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971` |
| Scheme | `bls-unchained-g1-rfc9380` (signatures on G1, public key on G2) |
| Public key | `83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d1064510d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a` |
| Genesis time | `1692803367` (Unix seconds) |
| Period | `3` seconds |

Derived rules:

- `roundAt(t) = floor((t − genesis) / period) + 1` for a Unix time `t` in seconds.
- `timeOf(R) = genesis + (R − 1) × period`.
- `randomness(R) = SHA-256(signature(R))`, 32 bytes.
- Unchained scheme: the signed message is `SHA-256(u64be(R))`, verified with the
  RFC 9380 G1 hash-to-curve suite (domain separation tag
  `BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_`). Because the signature covers only the
  round number, a future round number can be referenced before it exists.

Relays (HTTPS JSON API, `GET /{chainHash}/public/{round}`, CORS `*`), in fallback order:

- `https://api.drand.sh`
- `https://api2.drand.sh`
- `https://drand.cloudflare.com`

Relays are untrusted transport. Verifiers always check the BLS signature. The
deprecated `fastnet` chain must not be used.

## 4. Algorithm `pineapple-deck-v1`

### 4.1 Server seed and commitment

One seed per round, generated when the round is created:

- `serverSeed`: 32 bytes from a cryptographically secure random number generator.
- `commitment = hex(SHA-256(serverSeed))`.

### 4.2 Beacon round

At commitment time `t` (server clock, milliseconds):

```
drandRound = roundAt((t + FAIR_DEAL_COMMIT_LEAD_MS) / 1000) + 1
```

The selected round is therefore published between `FAIR_DEAL_COMMIT_LEAD_MS` and
`FAIR_DEAL_COMMIT_LEAD_MS + period` after the commitment. The commitment and
`drandRound` are fixed together and never change for the round.

### 4.3 Deck seed

For the hand numbered `handNumber` within the round (1, 2, 3…):

```
message  = field("pineapple-deck-v1")
         ‖ field(randomness(drandRound))      # 32 bytes
         ‖ field(matchId)
         ‖ field(roundId)
         ‖ u32be(handNumber)
         ‖ field(deckMode)                    # "standard52" | "jokers54"
deckSeed = HMAC-SHA-256(key = serverSeed, message)
```

### 4.4 Index generator

The generator produces a stream of 32-bit words:

```
block(k) = SHA-256(deckSeed ‖ u32be(k))   for k = 0, 1, 2, …
words    = block(0)[0..4], block(0)[4..8], …, block(0)[28..32], block(1)[0..4], …
           (each word read as u32be)
```

`nextIndex(n)` returns a uniform integer in `[0, n)` for `2 ≤ n ≤ 2^32`:

```
limit = 2^32 − (2^32 mod n)
repeat x = nextWord() until x < limit
return x mod n
```

Rejection sampling removes modulo bias. The generator is synchronous: once the deck
seed is known, it needs no input or output.

### 4.5 Canonical deck and shuffle

- `standard52`: ranks `2 3 4 5 6 7 8 9 T J Q K A` ascending, and for each rank the
  suits `s h d c`, giving `2s 2h 2d 2c 3s … Ac`.
- `jokers54`: `standard52` followed by `X1 X2`.

This order is part of the frozen algorithm.

Shuffle (Fisher–Yates):

```
for i = length − 1 down to 1:
    j = nextIndex(i + 1)
    swap(deck[i], deck[j])
```

The **top** of the deck is the last element of the array: dealing takes cards from
the end.

This storage order is an implementation detail. Every presentation meant for a person
lists the deck in **dealing order**: card 1 is the first card dealt, and each card
shows the seat and street it went to. That covers verifier pages and their technical
details, the examples in this document, and any app screen. See the
[example](#8-example) below.

### 4.6 Deal schedule

In a live game, a Fantasyland seat may take its cards before its normal turn. If deck
positions followed the order of pulls, the positions a seat receives would depend on
timing, and whoever controls the order of pulls could steer which seat receives which
cards. `v1` therefore allocates cards with a fixed schedule computed from the hand
context:

1. **Fantasyland seats**, in ascending seat order: each takes its `fantasylandCards`
   count from the top of the deck, regardless of when it pulls.
2. **Normal streets**: for street `s = 1 … S`, for each non-Fantasyland seat in turn
   order starting at `(buttonSeat + 1) mod seats`, take `count(s)` cards from the top.
   - `pineapple`: `S = 5`, `count = 5, 3, 3, 3, 3`.
   - `chinese`: `S = 9`, `count = 5, 1, 1, 1, 1, 1, 1, 1, 1`.

Seats are numbered `0 … seats − 1`. The schedule's inputs are `seats`, `buttonSeat`,
`core`, `deckMode` and the per-seat `fantasylandCards` (null for normal seats). Within
one pull, cards are compared as a set.

The schedule fixes deck positions, not game rules. The rules define card counts and
when a player may act. They do not define deck positions. Every seat still receives
uniformly random cards.

**Deal plan.** One function turns a shuffled deck and its context into the complete
**deal plan**: for each seat, its Fantasyland cards or its cards for each street
(`buildDealPlan` in the reference implementation). Pineapple Royale computes this plan
when the deck is derived, and every pull returns its planned cards. The game and the
verifiers therefore apply the same function, and the allocation never depends on the
order, timing or absence of pulls. A seat that stops pulling cannot shift anyone else's
cards, so it can never cause a false "✗ Failed".

The schedule deliberately differs from live-table dealing, where street 1 is dealt one
card at a time. A fixed allocation of a uniformly shuffled deck gives the same
probabilities, and is simpler to specify and verify.

### 4.7 Test vectors

[`test-vectors/`](test-vectors/) contains:

- `serverSeed + randomness + ids + handNumber + deckMode → deckSeed`, the first
  generator words, the shuffle indices, the shuffled deck, the dealing order and the
  deal plan for representative contexts: heads-up and 3 seats, Fantasyland seats, both
  cores, both decks, several hand numbers of one round, and non-ASCII identifiers;
- generator draws that exercise rejection sampling;
- real quicknet rounds (round, signature, randomness) for signature tests, and invalid
  signatures;
- drand round arithmetic;
- proofs with their expected checks and statuses, and malformed proofs.

Every implementation must pass the same vectors. In this repository they are checked
against the reference implementation and against an independent implementation that
uses `node:crypto` only.

## 5. Proof format

A device that took part in a round records what it observed, then builds this proof
once the seed is revealed:

```json
{
  "format": "fair-deal-proof",
  "formatVersion": 1,
  "algorithm": "pineapple-deck-v1",
  "drandChainHash": "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971",
  "matchId": "…",
  "roundId": "…",
  "viewerSeat": 0,
  "commitment": "…",
  "drandRound": 34298452,
  "commitmentReceivedAt": "2026-11-26T10:15:02.120Z",
  "drandLatestRoundAtReceipt": 34298450,
  "serverSeed": "…",
  "hands": [
    {
      "number": 1,
      "handId": "…",
      "status": "derived",
      "context": {
        "seats": 2,
        "buttonSeat": 1,
        "core": "pineapple",
        "deckMode": "standard52",
        "fantasylandCardsBySeat": { "0": null, "1": null }
      },
      "ownPulls": [
        { "kind": "street", "street": 1, "cards": ["As", "Kd", "7h", "7c", "2s"] }
      ],
      "opponentFinalBoards": {
        "1": { "top": ["…"], "middle": ["…"], "bottom": ["…"] }
      }
    }
  ]
}
```

| Field | Meaning |
|---|---|
| `format`, `formatVersion`, `algorithm`, `drandChainHash` | Fixed values above. A verifier rejects any other value. |
| `matchId`, `roundId` | Identifiers used in the deck seed (§4.3). |
| `viewerSeat` | Seat of the device that built the proof. |
| `commitment`, `drandRound` | As first received by the device, before the round was played. |
| `commitmentReceivedAt` | When the device first received the commitment: an RFC 3339 timestamp in UTC (ending in `Z`) from the device clock, or `null`. |
| `drandLatestRoundAtReceipt` | Latest drand round a relay returned right after receipt, or `null` (the field may be omitted). It only guards against a slow device clock: a stale or cached relay response can be older than the real latest round. |
| `serverSeed` | The seed revealed at the end of the round. |
| `hands[].number`, `hands[].handId` | Hand number within the round (1, 2, 3…) and its identifier. |
| `hands[].status` | `"derived"` for a dealt hand, `"void"` for a hand whose deck was edited by test tooling, `"awaiting_beacon"` for a hand that was never dealt (a round cancelled before its first deal). |
| `hands[].context` | The deal schedule inputs (§4.6), as shown to the device. |
| `hands[].ownPulls` | Each pull of the viewer, as received: `{ "kind": "street", "street", "cards" }` or `{ "kind": "fantasyland", "cards" }`. `null` when the hand is missing from the device's journal (for example after a device change); `[]` when the device recorded the hand but received no cards. |
| `hands[].opponentFinalBoards` | Final boards of other seats, keyed by seat. May be omitted. |

Byte values are lowercase hex. Fields not listed here are ignored.

A verifier page opens a proof from the URL
`https://pineappleroyale.github.io/fair-deal/#v1.<payload>`, where `payload` is the JSON
compressed with `deflate-raw`, then base64url-encoded. The URL fragment is never sent to
any server. Above `FAIR_DEAL_PROOF_URL_MAX_BYTES`, the proof is shared as a `.json` file
instead, which the page imports.

## 6. Checks and statuses

Once per round:

1. **Commitment**: `SHA-256(serverSeed)` equals `commitment`.
2. **Beacon**: the drand round is fetched from the relays, its BLS signature is
   verified with the pinned public key, and the randomness is `SHA-256(signature)`.
3. **Timing**: the commitment was received before the drand round existed. Every
   available condition must hold:
   - `commitmentReceivedAt < timeOf(drandRound)` (device clock), always required;
   - `drandLatestRoundAtReceipt < drandRound`, when that field is present.

   The relay value can only make the check stricter. A stale or forged `/latest`
   response cannot produce "Verified" on its own, because the device clock bound is
   always required. A missing or failing condition yields "⚠ Not attested".

For each hand:

4. **Deal**: the recomputed deck and schedule (§4) contain exactly every recorded own
   pull, and every opponent final board is a subset of that seat's allocated cards.

Round consistency: hand numbers run from 1 without gaps.

| Status (per hand) | Meaning |
|---|---|
| ✓ Verified | Round checks 1–3 and hand check 4 pass |
| ⚠ Not attested | No check fails, but the beacon could not be confirmed, the device could not attest the timing for the round, or the hand is missing from the journal (`ownPulls: null`) |
| ✗ Failed | Check 1 or 4 fails, or a round consistency check fails |
| — Not applicable | Hand marked `void` (test tooling), or never dealt (`awaiting_beacon`), whatever the round checks give |

A network or relay problem never looks like cheating. The proof carries no beacon
data, so a beacon problem can only come from the relays: when no relay returns a
round whose signature verifies, the beacon is unconfirmed, the deals cannot be
recomputed, and every dealt hand is "⚠ Not attested" unless check 1 or round
consistency fails.

## 7. Constants

| Constant | Value | Purpose |
|---|---|---|
| `FAIR_DEAL_ALGORITHM` | `"pineapple-deck-v1"` | Frozen algorithm identifier |
| `DRAND_QUICKNET_*` | §3 | Chain hash, public key, genesis, period |
| `DRAND_RELAY_URLS` | §3, in that order | Relay fallback order |
| `FAIR_DEAL_COMMIT_LEAD_MS` | `3000` | Minimum delay between a round's commitment and its drand round |
| `DRAND_FETCH_TIMEOUT_MS` | `2000` | Per-relay timeout |
| `FAIR_DEAL_PROOF_URL_MAX_BYTES` | `32768` | Beyond this, a proof is shared as a file |

## 8. Example

The first hand of the first round in
[`test-vectors/deals.json`](test-vectors/deals.json): heads-up, `pineapple`,
`standard52`, `buttonSeat` 1, no Fantasyland seat. Turn order therefore starts at
seat 0. The whole deck in dealing order:

<!-- dealing-order-example:start -->
| # | Card | Seat | Pull |
|---:|---|---:|---|
| 1 | `As` | 0 | street 1 |
| 2 | `6h` | 0 | street 1 |
| 3 | `Ac` | 0 | street 1 |
| 4 | `4d` | 0 | street 1 |
| 5 | `7h` | 0 | street 1 |
| 6 | `3c` | 1 | street 1 |
| 7 | `Th` | 1 | street 1 |
| 8 | `Kd` | 1 | street 1 |
| 9 | `Qh` | 1 | street 1 |
| 10 | `6c` | 1 | street 1 |
| 11 | `7d` | 0 | street 2 |
| 12 | `3h` | 0 | street 2 |
| 13 | `4s` | 0 | street 2 |
| 14 | `8d` | 1 | street 2 |
| 15 | `8c` | 1 | street 2 |
| 16 | `2s` | 1 | street 2 |
| 17 | `2h` | 0 | street 3 |
| 18 | `5h` | 0 | street 3 |
| 19 | `Qc` | 0 | street 3 |
| 20 | `4c` | 1 | street 3 |
| 21 | `7c` | 1 | street 3 |
| 22 | `6s` | 1 | street 3 |
| 23 | `5c` | 0 | street 4 |
| 24 | `7s` | 0 | street 4 |
| 25 | `Qd` | 0 | street 4 |
| 26 | `5d` | 1 | street 4 |
| 27 | `Jc` | 1 | street 4 |
| 28 | `3d` | 1 | street 4 |
| 29 | `8h` | 0 | street 5 |
| 30 | `Ah` | 0 | street 5 |
| 31 | `Ts` | 0 | street 5 |
| 32 | `5s` | 1 | street 5 |
| 33 | `Jd` | 1 | street 5 |
| 34 | `Jh` | 1 | street 5 |
| 35 | `Ks` | — | not dealt |
| 36 | `9s` | — | not dealt |
| 37 | `8s` | — | not dealt |
| 38 | `2d` | — | not dealt |
| 39 | `Tc` | — | not dealt |
| 40 | `9d` | — | not dealt |
| 41 | `Kh` | — | not dealt |
| 42 | `Qs` | — | not dealt |
| 43 | `Td` | — | not dealt |
| 44 | `Kc` | — | not dealt |
| 45 | `Js` | — | not dealt |
| 46 | `4h` | — | not dealt |
| 47 | `2c` | — | not dealt |
| 48 | `3s` | — | not dealt |
| 49 | `9c` | — | not dealt |
| 50 | `6d` | — | not dealt |
| 51 | `9h` | — | not dealt |
| 52 | `Ad` | — | not dealt |
<!-- dealing-order-example:end -->
