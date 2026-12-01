# Fair deal

Verifiable card dealing for [Pineapple Royale](https://pineappleroyale.com), an Open Face
Chinese poker game. After each round, any player can recompute every hand that was dealt
and check it against the cards they received, with open-source tools and without having
to trust Pineapple Royale.

This repository holds:

- [`SPEC.md`](SPEC.md): the normative specification of the dealing algorithm
  `pineapple-deck-v1`, the proof format and the verification checks;
- [`src/`](src/): the reference implementation in TypeScript, also used by the game to
  deal;
- [`test-vectors/`](test-vectors/): test vectors that every implementation must
  reproduce;
- [`web/`](web/): the web verifier, a single HTML page that checks a proof in the
  browser. Each release publishes it at <https://pineappleroyale.github.io/fair-deal/>.

## How it works

1. **Commitment.** When a round starts, the server picks a secret 32-byte seed and
   publishes `SHA-256(seed)` together with the number of a drand round that does not
   exist yet.
2. **Public randomness.** A few seconds later, drand quicknet publishes that round.
   drand is a public randomness beacon run by the League of Entropy; each round is a
   threshold BLS signature that cannot be predicted unless a threshold of its operators
   colludes, and that anyone can check.
3. **Deck.** Each hand's deck is shuffled from an HMAC of the seed, the drand
   randomness, the match and round identifiers, and the hand number.
4. **Deal plan.** A fixed schedule allocates the shuffled deck to seats and streets,
   so the cards a seat receives never depend on when anyone pulls.
5. **Reveal.** When the round ends, the seed is revealed. The round can now be checked.

## What a verification shows

- The seed revealed at the end of the round matches the commitment received when the
  round started.
- The drand randomness is authentic (its BLS signature verifies against the drand
  quicknet public key) and was published after the commitment was received.
- The cards you received, and the cards on your opponents' final boards, are exactly
  those that the deck and the deal schedule give.

Together, these show that the cards were drawn before play from public randomness, and
were neither chosen nor altered. Each hand gets one of these statuses:

| Status | Meaning |
|---|---|
| ✓ Verified | Every check passes |
| ⚠ Not attested | No check fails, but one could not be completed: drand unreachable, commitment received too late to attest the timing, or a hand missing from the device's records |
| ✗ Failed | The seed does not match its commitment, or the recomputed deal differs from the cards received |
| — Not applicable | Test hand, or a hand that was never dealt |

This is a cryptographic verification by the players themselves. It is not an accredited
RNG test, and does not replace one where a jurisdiction requires it.

## Web verifier

The page at <https://pineappleroyale.github.io/fair-deal/> checks a round's proof
without the app. The app opens it with the proof in the link, after `#v1.`: the proof
JSON compressed with `deflate-raw`, then encoded in base64url. The part of a link after
`#` is never sent to any server. A player can also open a proof file exported from the
app. The page then fetches the drand round from the relays, verifies its signature and
runs every check in the browser. It shows one line per check, the status of each hand,
and, under "Technical details", the hashes and the recomputed decks in dealing order.

The page is a single `index.html` file, built from [`web/`](web/) with no external
resources, so it also works when saved and opened from disk. Its
Content-Security-Policy allows only its own inline script and style, by hash, and lets
it connect only to the three drand relays. Proof content is always rendered as text.

### Checking the page

Each release is built by GitHub Actions from a version tag on `main`. The release
workflow records a build provenance attestation for `index.html`, attaches the file and
its SHA-256 to the [GitHub release](https://github.com/pineappleroyale/fair-deal/releases),
and deploys the same file to GitHub Pages. The page shows the commit it was built from.

To check the page, download it from the release or from the site, then verify its
attestation with the [GitHub CLI](https://cli.github.com/):

```bash
curl -sSfo index.html https://pineappleroyale.github.io/fair-deal/index.html
gh attestation verify index.html --owner pineappleroyale
```

The page stays on `github.io`, without a custom domain: only a GitHub Pages deployment
from this repository can change what that address serves.

## Example: a deck in dealing order

Decks are always shown in dealing order: card 1 is the first card dealt. Here is the
first hand of [`test-vectors/deals.json`](test-vectors/deals.json), heads-up
Pineapple with seat 1 on the button, so seat 0 is dealt first:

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
<!-- dealing-order-example:end -->

Cards 35 to 52 are not dealt. [`SPEC.md` §8](SPEC.md#8-example) lists the whole deck.

## Reimplementing the verification

[`SPEC.md`](SPEC.md) is self-contained: SHA-256, HMAC-SHA-256 and a BLS12-381 library
are enough to reimplement it in any language. Run your implementation against
[`test-vectors/`](test-vectors/); the vectors are checked in CI both by the reference
implementation and by an independent implementation that only uses `node:crypto`
([`test/reference/`](test/reference/)).

## Using the package

The package `@pineappleroyale/fair-deal-core` is not published to npm. Install it from
this repository, pinned to a full commit SHA:

```json
"@pineappleroyale/fair-deal-core": "git+https://github.com/pineappleroyale/fair-deal.git#<full-commit-sha>"
```

It is ESM only and ships its compiled JavaScript and type declarations in `dist/`.

| Entry point | Contents | Dependencies |
|---|---|---|
| `@pineappleroyale/fair-deal-core/deal` | Constants, canonical decks, deck seed, index generator, shuffle, deal plan, drand round arithmetic. Pure and synchronous. | `@noble/hashes` |
| `@pineappleroyale/fair-deal-core` | Everything above, plus drand beacon verification and proof checks | `@noble/hashes`, `@noble/curves` |

Recompute a hand:

```ts
import { deriveHandDeal } from "@pineappleroyale/fair-deal-core/deal";

const deal = deriveHandDeal({
  serverSeed,  // 64 lowercase hex characters, revealed at the end of the round
  randomness,  // drand randomness of the round, 64 lowercase hex characters
  matchId,
  roundId,
  handNumber: 1,
  context: {
    seats: 2,
    buttonSeat: 1,
    core: "pineapple",
    deckMode: "standard52",
    fantasylandCardsBySeat: { 0: null, 1: null },
  },
});

deal.dealingOrder; // every card from the top: { position, card, seat, pull }
deal.plan[0];      // seat 0: { fantasyland: null, streets: [[5 cards], [3 cards], …] }
```

Check a proof file:

```ts
import { fetchBeaconAndVerifyProof, parseProof } from "@pineappleroyale/fair-deal-core";

const { report } = await fetchBeaconAndVerifyProof(parseProof(JSON.parse(text)));
report.hands.map((hand) => hand.status); // "verified" | "not_attested" | "failed" | "not_applicable"
```

## Development

Requires Node.js 22.

```bash
npm ci
npm test
npm run build    # rebuilds dist/, which is committed
npm run vectors  # regenerates test-vectors/ and the examples in README.md and SPEC.md from dist/
```

The web verifier has its own dependencies in `web/`. It uses the committed `dist/` of
the root package, so install the root dependencies first:

```bash
cd web
npm ci
npm test
npm run build    # writes web/dist/index.html, with its Content-Security-Policy
```

CI runs the type checks, the tests, the build and the vector generation on every push,
then type checks, tests and builds the web verifier, and fails if any committed file
changes.

## Security

See [`SECURITY.md`](SECURITY.md) to report a vulnerability.

## License

[MIT](LICENSE)
