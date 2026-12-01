import {
  DRAND_QUICKNET_CHAIN_HASH,
  DRAND_RELAY_URLS,
  timeOf,
  type DealContext,
  type HandIssue,
  type HandReport,
  type HandStatus,
  type NotAttestedReason,
  type ProofHand,
  type TimingIssue,
} from "@pineappleroyale/fair-deal-core";
import { cardList, pullLabel } from "./cards.js";
import type { LoadedProof, Verification } from "./load.js";

// Turns a verification report into what the page shows: plain-language lines, per-hand notes,
// technical details and a report to copy. Everything here is plain text; the page renders it
// with textContent only.

export type Tone = "pass" | "warn" | "fail" | "none";

export const STATUS_DISPLAY: Readonly<Record<HandStatus, { readonly symbol: string; readonly label: string; readonly tone: Tone }>> = {
  verified: { symbol: "✓", label: "Verified", tone: "pass" },
  not_attested: { symbol: "⚠", label: "Not attested", tone: "warn" },
  failed: { symbol: "✗", label: "Failed", tone: "fail" },
  not_applicable: { symbol: "—", label: "Not applicable", tone: "none" },
};

const TONE_SYMBOL: Readonly<Record<Tone, string>> = { pass: "✓", warn: "⚠", fail: "✗", none: "—" };

export type CheckId = "commitment" | "beacon" | "timing" | "consistency" | "deals";

export type CheckLine = {
  readonly id: CheckId;
  readonly tone: Tone;
  readonly symbol: string;
  readonly title: string;
  readonly text: string;
};

export type DeckRow = {
  readonly position: number;
  readonly card: string;
  readonly seat: number | null;
  /** The card went to the seat of the device that built the proof. */
  readonly viewer: boolean;
  readonly pull: string;
};

export type HandView = {
  readonly number: number;
  readonly handId: string;
  readonly status: HandStatus;
  readonly tone: Tone;
  readonly symbol: string;
  readonly label: string;
  /** Plain-language reasons for the status. */
  readonly notes: readonly string[];
  readonly context: string;
  readonly deckSeed: string | null;
  /** Recomputed deck in dealing order (card 1 is dealt first), or `null` when it was not recomputed. */
  readonly deck: readonly DeckRow[] | null;
};

export type DetailRow = {
  readonly label: string;
  readonly value: string;
  /** Hashes, identifiers and other values to show in a monospace font. */
  readonly mono: boolean;
  readonly href: string | null;
};

export type Summary = {
  readonly tone: Tone;
  readonly symbol: string;
  readonly title: string;
  readonly text: string;
  /** Hand counts per status, for example `3 verified · 1 failed`. */
  readonly counts: string;
};

export type VerificationView = {
  readonly summary: Summary;
  readonly checks: readonly CheckLine[];
  readonly hands: readonly HandView[];
  /** Numbers of the hands that failed. */
  readonly failedHands: readonly number[];
  /** Plain-text report to copy, when a hand failed. */
  readonly report: string | null;
  readonly details: {
    readonly round: readonly DetailRow[];
    readonly commitment: readonly DetailRow[];
    readonly drand: readonly DetailRow[];
  };
  /** The beacon could not be confirmed: checking again later may help. */
  readonly canRetry: boolean;
};

export type PageInfo = {
  readonly sourceCommit: string;
  readonly checkedAt: Date;
};

// ---------------------------------------------------------------------------
// Wording helpers
// ---------------------------------------------------------------------------

const plural = (count: number, one: string, many: string = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** `1`, `1 and 2`, `1, 2 and 4`. */
const listNumbers = (numbers: readonly number[]): string =>
  numbers.length <= 1
    ? numbers.join("")
    : `${numbers.slice(0, -1).join(", ")} and ${numbers[numbers.length - 1]}`;

/** `hand 2`, `hands 1 and 3`. */
const handsPhrase = (numbers: readonly number[]): string =>
  `${numbers.length === 1 ? "hand" : "hands"} ${listNumbers(numbers)}`;

const capitalize = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** ISO 8601 UTC, without milliseconds when they are zero. */
const isoSeconds = (unixSeconds: number): string => new Date(unixSeconds * 1000).toISOString().replace(".000Z", "Z");

const describeContext = (context: DealContext): string => {
  const fantasyland = Object.entries(context.fantasylandCardsBySeat)
    .filter((entry): entry is [string, number] => entry[1] !== null)
    .map(([seat, count]) => `seat ${seat} (${plural(count, "card")})`);
  return [
    plural(context.seats, "seat"),
    `button on seat ${context.buttonSeat}`,
    context.core === "pineapple" ? "Pineapple" : "Chinese",
    context.deckMode === "standard52" ? "52-card deck" : "54-card deck with 2 jokers",
    fantasyland.length === 0 ? "no Fantasyland seat" : `Fantasyland: ${fantasyland.join(", ")}`,
  ].join(", ");
};

const describeIssue = (issue: HandIssue): string => {
  switch (issue.code) {
    case "invalid_context":
      return `The deal settings of this hand cannot be dealt (${issue.message}).`;
    case "viewer_seat_out_of_range":
      return `This device's seat (${issue.seat}) is not a seat of this hand.`;
    case "pull_mismatch":
      return issue.planned === null
        ? `${pullLabel(issue.pull)}: this device recorded ${cardList(issue.recorded)}, but the recomputed deal gives this seat no such cards.`
        : `${pullLabel(issue.pull)}: this device received ${cardList(issue.recorded)}, but the recomputed deal gives ${cardList(issue.planned)}.`;
    case "board_seat_out_of_range":
      return `Final board of seat ${issue.seat}: this hand has no seat ${issue.seat}.`;
    case "board_cards_not_allocated":
      return `Final board of seat ${issue.seat}: ${cardList(issue.cards)} ${issue.cards.length === 1 ? "was" : "were"} not dealt to that seat by the recomputed deal.`;
  }
};

const NOT_ATTESTED_TEXT: Readonly<Record<NotAttestedReason, string>> = {
  beacon_unavailable: "The drand randomness could not be confirmed, so this hand could not be recomputed.",
  timing_not_attested: "This device could not attest that it received the commitment before the drand round was published.",
  not_in_journal:
    "This hand is missing from this device's records, for example after a device change, so the cards this device received could not be compared.",
};

const timingText = (issue: TimingIssue, round: number): string => {
  switch (issue) {
    case "receipt_time_missing":
      return `The device did not record when it received the commitment, so it cannot attest that this was before drand round ${round} was published.`;
    case "received_at_or_after_round_time":
      return `The device received the commitment after drand round ${round} was published, so it cannot attest the timing.`;
    case "relay_round_already_published":
      return `A drand relay already had round ${round} when the device received the commitment, so the device cannot attest the timing.`;
  }
};

// ---------------------------------------------------------------------------
// View
// ---------------------------------------------------------------------------

const check = (id: CheckId, tone: Tone, title: string, text: string): CheckLine => ({
  id,
  tone,
  symbol: TONE_SYMBOL[tone],
  title,
  text,
});

function presentChecks(loaded: LoadedProof, verification: Verification): CheckLine[] {
  const { proof } = loaded;
  const { report } = verification;
  const round = proof.drandRound;
  const lines: CheckLine[] = [];

  lines.push(
    report.commitment.passed
      ? check("commitment", "pass", "Commitment", "The seed revealed at the end of the round matches the commitment this device received before play.")
      : check("commitment", "fail", "Commitment", "The seed revealed at the end of the round does not match the commitment this device received before play."),
  );

  lines.push(
    report.beacon.passed
      ? check("beacon", "pass", "Public randomness", `drand round ${round} is authentic: its signature verifies against the drand quicknet public key.`)
      : check(
          "beacon",
          "warn",
          "Public randomness",
          `drand round ${round} could not be confirmed: no drand relay returned it with a valid signature. This is a network or relay problem, not a failed check. Try again later.`,
        ),
  );

  lines.push(
    report.timing.attested
      ? check("timing", "pass", "Timing", `This device received the commitment before drand round ${round} was published.`)
      : check("timing", "warn", "Timing", report.timing.issues.map((issue) => timingText(issue, round)).join(" ")),
  );

  const numbers = report.consistency.handNumbers;
  lines.push(
    report.consistency.passed
      ? check(
          "consistency",
          numbers.length === 0 ? "none" : "pass",
          "Hand numbers",
          numbers.length === 0
            ? "The proof lists no hands."
            : numbers.length === 1
              ? "The round has a single hand, numbered 1."
              : `Hands run from 1 to ${numbers.length} without gaps.`,
        )
      : check("consistency", "fail", "Hand numbers", `Hand numbers do not run from 1 without gaps or repeats: ${numbers.join(", ")}.`),
  );

  const dealt = report.hands.filter((hand) => hand.status !== "not_applicable");
  const notApplicable = report.hands.filter((hand) => hand.status === "not_applicable").map((hand) => hand.number);
  const naSentence =
    notApplicable.length === 0 ? "" : ` ${capitalize(handsPhrase(notApplicable))} ${notApplicable.length === 1 ? "is" : "are"} not applicable.`;
  const mismatched = dealt.filter((hand) => hand.issues.length > 0).map((hand) => hand.number);
  if (dealt.length === 0) {
    lines.push(check("deals", "none", "Deals", `No hand of this round was dealt.${naSentence}`));
  } else if (!report.beacon.passed) {
    lines.push(
      check("deals", "warn", "Deals", `${capitalize(plural(dealt.length, "dealt hand"))} could not be recomputed without the drand randomness.${naSentence}`),
    );
  } else if (mismatched.length === 0) {
    lines.push(
      check(
        "deals",
        "pass",
        "Deals",
        `${dealt.length === 1 ? "The dealt hand matches" : `All ${dealt.length} dealt hands match`} the recomputed deck and deal plan: the cards this device received and the opponents' final boards.${naSentence}`,
      ),
    );
  } else {
    lines.push(
      check(
        "deals",
        "fail",
        "Deals",
        `${mismatched.length} of ${plural(dealt.length, "dealt hand")} ${mismatched.length === 1 ? "does" : "do"} not match the recomputed deck and deal plan: ${handsPhrase(mismatched)}.${naSentence}`,
      ),
    );
  }
  return lines;
}

function handNotes(verification: Verification, hand: HandReport, proofHand: ProofHand | undefined): string[] {
  const { report } = verification;
  switch (hand.status) {
    case "verified":
      return [];
    case "not_applicable":
      return [
        proofHand?.status === "awaiting_beacon"
          ? "Never dealt: the round ended before its first deal."
          : "Test hand: its deck was edited by test tooling, so it is not checked.",
      ];
    case "not_attested":
      return hand.notAttestedReasons.map((reason) => NOT_ATTESTED_TEXT[reason]);
    case "failed": {
      const notes: string[] = [];
      if (!report.commitment.passed) {
        notes.push("The revealed seed does not match the commitment.");
      }
      if (!report.consistency.passed) {
        notes.push("The hand numbers of the round do not run from 1 without gaps or repeats.");
      }
      notes.push(...hand.issues.map(describeIssue));
      return notes;
    }
  }
}

function presentHands(loaded: LoadedProof, verification: Verification): HandView[] {
  const { proof } = loaded;
  return verification.report.hands.map((hand, index) => {
    const proofHand = proof.hands[index];
    const display = STATUS_DISPLAY[hand.status];
    return {
      number: hand.number,
      handId: hand.handId,
      status: hand.status,
      tone: display.tone,
      symbol: display.symbol,
      label: display.label,
      notes: handNotes(verification, hand, proofHand),
      context: proofHand === undefined ? "" : describeContext(proofHand.context),
      deckSeed: hand.deal?.deckSeed ?? null,
      deck:
        hand.deal === null
          ? null
          : hand.deal.dealingOrder.map((entry) => ({
              position: entry.position,
              card: entry.card,
              seat: entry.seat,
              viewer: entry.seat !== null && entry.seat === proof.viewerSeat,
              pull: pullLabel(entry.pull),
            })),
    };
  });
}

function presentSummary(verification: Verification): Summary {
  const { counts, hands } = verification.report;
  const total = hands.length;
  const counted = (["verified", "not_attested", "failed", "not_applicable"] as const)
    .filter((status) => counts[status] > 0)
    .map((status) => `${counts[status]} ${STATUS_DISPLAY[status].label.toLowerCase()}`)
    .join(" · ");
  const dealt = total - counts.not_applicable;
  const failed = hands.filter((hand) => hand.status === "failed").map((hand) => hand.number);
  if (failed.length > 0) {
    return {
      tone: "fail",
      symbol: "✗",
      title: "Failed",
      text: `${capitalize(handsPhrase(failed))} of this round ${failed.length === 1 ? "does" : "do"} not pass the checks. Copy the report below to share it.`,
      counts: counted,
    };
  }
  if (counts.not_attested > 0) {
    return {
      tone: "warn",
      symbol: "⚠",
      title: "Not attested",
      text: `No check failed, but ${counts.not_attested} of ${plural(dealt, "dealt hand")} could not be fully verified. The reasons are listed below.`,
      counts: counted,
    };
  }
  if (counts.verified > 0) {
    return {
      tone: "pass",
      symbol: "✓",
      title: "Verified",
      text: `${dealt === 1 ? "The dealt hand" : `All ${dealt} dealt hands`} of this round passed every check: the cards were drawn before play from public randomness, and were neither chosen nor altered.`,
      counts: counted,
    };
  }
  return {
    tone: "none",
    symbol: "—",
    title: "Not applicable",
    text: "This round has no dealt hand to verify.",
    counts: counted === "" ? "no hands" : counted,
  };
}

const row = (label: string, value: string, mono = false, href: string | null = null): DetailRow => ({ label, value, mono, href });

/** Public value of a drand round on a relay. */
export const drandRoundUrl = (relay: string, round: number): string =>
  `${relay.replace(/\/+$/, "")}/${DRAND_QUICKNET_CHAIN_HASH}/public/${round}`;

function presentDetails(loaded: LoadedProof, verification: Verification): VerificationView["details"] {
  const { proof } = loaded;
  const { report, beaconFetch } = verification;
  const relay = beaconFetch.ok ? beaconFetch.relay : (DRAND_RELAY_URLS[0] as string);
  const drand = [
    row("Chain", `quicknet (${DRAND_QUICKNET_CHAIN_HASH})`, true),
    row("Round", String(proof.drandRound), true, drandRoundUrl(relay, proof.drandRound)),
    row("Published at", isoSeconds(timeOf(proof.drandRound))),
  ];
  if (report.beacon.passed) {
    drand.push(row("Signature", report.beacon.signature, true), row("Randomness (SHA-256 of the signature)", report.beacon.randomness, true));
  }
  if (beaconFetch.ok) {
    drand.push(row("Relay", beaconFetch.relay, true));
  }
  for (const attempt of beaconFetch.failedAttempts) {
    drand.push(row("Relay not used", `${attempt.relay}: ${attempt.error}`, true));
  }
  return {
    round: [
      row("Match", proof.matchId, true),
      row("Round", proof.roundId, true),
      row("Seat of this device", String(proof.viewerSeat)),
      row("Algorithm", proof.algorithm, true),
      row("Proof", loaded.source.kind === "link" ? "Opened from a link" : `Opened from the file ${loaded.source.name}`),
    ],
    commitment: [
      row("Commitment received before play", proof.commitment, true),
      row("Seed revealed at the end of the round", proof.serverSeed, true),
      row("SHA-256 of the revealed seed", report.commitment.computed, true),
      row("Commitment received at (device clock)", proof.commitmentReceivedAt ?? "not recorded", proof.commitmentReceivedAt !== null),
      row(
        "Latest drand round at receipt",
        proof.drandLatestRoundAtReceipt === null ? "not recorded" : String(proof.drandLatestRoundAtReceipt),
        proof.drandLatestRoundAtReceipt !== null,
      ),
    ],
    drand,
  };
}

function buildReport(loaded: LoadedProof, view: Omit<VerificationView, "report">, info: PageInfo): string {
  const { proof } = loaded;
  const lines = [
    "Pineapple Royale fair deal verification report",
    "",
    `Result: ${view.summary.symbol} ${view.summary.title} (${view.summary.counts})`,
    `Verifier commit: ${info.sourceCommit}`,
    `Checked at: ${info.checkedAt.toISOString()}`,
    `Match: ${proof.matchId}`,
    `Round: ${proof.roundId}`,
    `Seat of this device: ${proof.viewerSeat}`,
    `drand round: ${proof.drandRound}`,
    "",
    "Checks",
    ...view.checks.map((line) => `${line.symbol} ${line.title}: ${line.text}`),
    "",
    "Hands",
    ...view.hands.flatMap((hand) => [
      `${hand.symbol} Hand ${hand.number} (${hand.handId}): ${hand.label}`,
      ...hand.notes.map((note) => `  - ${note}`),
    ]),
    "",
    "Proof",
    JSON.stringify(loaded.json),
  ];
  return `${lines.join("\n")}\n`;
}

export function presentVerification(loaded: LoadedProof, verification: Verification, info: PageInfo): VerificationView {
  const hands = presentHands(loaded, verification);
  const failedHands = hands.filter((hand) => hand.status === "failed").map((hand) => hand.number);
  const view = {
    summary: presentSummary(verification),
    checks: presentChecks(loaded, verification),
    hands,
    failedHands,
    details: presentDetails(loaded, verification),
    canRetry: !verification.report.beacon.passed,
  };
  return { ...view, report: failedHands.length > 0 ? buildReport(loaded, view, info) : null };
}
