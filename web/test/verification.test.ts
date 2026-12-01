import { DRAND_QUICKNET_CHAIN_HASH, DRAND_RELAY_URLS } from "@pineappleroyale/fair-deal-core";
import { describe, expect, it } from "vitest";
import { encodeProofFragment } from "../src/fragment.js";
import { loadProofFile, loadProofFragment, loadProofText, verifyLoadedProof, type LoadedProof } from "../src/load.js";
import { presentVerification, type Tone, type VerificationView } from "../src/present.js";
import { proofVectors, relayReturning, type ProofCase } from "./vectors.js";

const PAGE_INFO = { sourceCommit: "0".repeat(40), checkedAt: new Date("2026-12-01T00:00:00Z") };
const FORBIDDEN_WORDING = [/certified/i, /\bofficial/i, /guarantee/i, /100\s*%\s*random/i];

/** The page pipeline: link → proof → relays → checks → what the page shows. */
async function openLink(testCase: ProofCase, requested: string[] = []): Promise<{ loaded: LoadedProof; view: VerificationView }> {
  const loadResult = await loadProofFragment(`#${await encodeProofFragment(JSON.stringify(testCase.proof))}`);
  if (!loadResult.ok) {
    throw new Error(`could not load ${testCase.name}: ${loadResult.error.message}`);
  }
  const verification = await verifyLoadedProof(loadResult.value, { fetch: relayReturning(testCase.beacon, requested) });
  return { loaded: loadResult.value, view: presentVerification(loadResult.value, verification, PAGE_INFO) };
}

const allText = (view: VerificationView): string[] => [
  view.summary.title,
  view.summary.text,
  view.summary.counts,
  ...view.checks.flatMap((line) => [line.title, line.text]),
  ...view.hands.flatMap((hand) => [hand.label, hand.context, ...hand.notes]),
  ...Object.values(view.details).flatMap((rows) => rows.flatMap((row) => [row.label, row.value])),
  view.report ?? "",
];

describe.each(proofVectors.cases)("proof vector: $name", (testCase) => {
  const { expected } = testCase;
  const dealt = expected.hands.filter((hand) => hand.status !== "not_applicable");
  const failed = expected.hands.filter((hand) => hand.status === "failed").map((hand) => hand.number);

  it("shows each hand with the expected status", async () => {
    const { view } = await openLink(testCase);
    expect(view.hands.map(({ number, status }) => ({ number, status }))).toEqual(
      expected.hands.map(({ number, status }) => ({ number, status })),
    );
    for (const hand of view.hands) {
      expect(hand.symbol).toBe({ verified: "✓", not_attested: "⚠", failed: "✗", not_applicable: "—" }[hand.status]);
      // Every status other than verified says why, in plain language.
      expect(hand.notes.length > 0).toBe(hand.status !== "verified");
    }
    const failedExpected = expected.hands.filter((hand) => hand.status === "failed");
    for (const hand of failedExpected) {
      const shown = view.hands.find((item) => item.number === hand.number);
      expect(shown?.notes.length).toBeGreaterThanOrEqual(hand.issues.length);
    }
  });

  it("shows one plain-language line per check", async () => {
    const { view } = await openLink(testCase);
    const tone = (id: string): Tone | undefined => view.checks.find((line) => line.id === id)?.tone;
    expect(view.checks.map((line) => line.id)).toEqual(["commitment", "beacon", "timing", "consistency", "deals"]);
    expect(tone("commitment")).toBe(expected.commitment ? "pass" : "fail");
    expect(tone("beacon")).toBe(expected.beacon ? "pass" : "warn");
    expect(tone("timing")).toBe(expected.timingAttested ? "pass" : "warn");
    expect(tone("consistency")).toBe(expected.consistency ? "pass" : "fail");
    const dealsTone: Tone =
      dealt.length === 0 ? "none" : !expected.beacon ? "warn" : dealt.some((hand) => hand.issues.length > 0) ? "fail" : "pass";
    expect(tone("deals")).toBe(dealsTone);
    // The deals line gives the hand count.
    const deals = view.checks.find((line) => line.id === "deals")?.text ?? "";
    if (dealt.length > 1) {
      expect(deals).toContain(String(dealt.length));
    }
    for (const line of view.checks) {
      expect(line.symbol).toBe({ pass: "✓", warn: "⚠", fail: "✗", none: "—" }[line.tone]);
      expect(line.text.length).toBeGreaterThan(0);
    }
  });

  it("sums up the round", async () => {
    const { view } = await openLink(testCase);
    const statuses = expected.hands.map((hand) => hand.status);
    const summaryTone: Tone = statuses.includes("failed")
      ? "fail"
      : statuses.includes("not_attested")
        ? "warn"
        : statuses.includes("verified")
          ? "pass"
          : "none";
    expect(view.summary.tone).toBe(summaryTone);
    expect(view.canRetry).toBe(!expected.beacon);
  });

  it("names the failed hands and offers a report to copy", async () => {
    const { view } = await openLink(testCase);
    expect(view.failedHands).toEqual(failed);
    if (failed.length === 0) {
      expect(view.report).toBeNull();
      return;
    }
    for (const number of failed) {
      expect(view.summary.text).toContain(String(number));
    }
    const report = view.report ?? "";
    for (const hand of view.hands) {
      expect(report).toContain(`Hand ${hand.number} (${hand.handId}): ${hand.label}`);
      for (const note of hand.notes) {
        expect(report).toContain(note);
      }
    }
    for (const line of view.checks) {
      expect(report).toContain(line.text);
    }
    expect(report).toContain(JSON.stringify(testCase.proof));
    expect(report).toContain(PAGE_INFO.sourceCommit);
  });

  it("lists the recomputed decks in dealing order with seat and street", async () => {
    const { loaded, view } = await openLink(testCase);
    view.hands.forEach((hand, index) => {
      const proofHand = loaded.proof.hands[index];
      if (!expected.beacon || hand.status === "not_applicable" || proofHand === undefined) {
        expect(hand.deck).toBeNull();
        return;
      }
      if (hand.deck === null) {
        // Only a context that cannot be dealt has no deck.
        expect(expected.hands[index]?.issues).toContain("invalid_context");
        return;
      }
      const size = proofHand.context.deckMode === "standard52" ? 52 : 54;
      expect(hand.deck.map((row) => row.position)).toEqual(Array.from({ length: size }, (_, i) => i + 1));
      expect(hand.deckSeed).toMatch(/^[0-9a-f]{64}$/);
      for (const row of hand.deck) {
        expect(row.viewer).toBe(row.seat === loaded.proof.viewerSeat);
        expect(row.pull).toMatch(row.seat === null ? /^Not dealt$/ : /^(Street [1-9]|Fantasyland)$/);
      }
      // The viewer's recorded pulls are exactly its rows of the deck, unless the hand failed or was not journaled.
      const recorded = proofHand.ownPulls;
      if (hand.status === "verified" && recorded !== null) {
        const viewerCards = hand.deck.filter((row) => row.viewer).map((row) => row.card).sort();
        expect(viewerCards).toEqual(recorded.flatMap((pull) => pull.cards).sort());
      }
    });
  });

  it("links the drand round to a relay's public value", async () => {
    const requested: string[] = [];
    const { view } = await openLink(testCase, requested);
    const round = view.details.drand.find((row) => row.label === "Round");
    const proofRound = testCase.proof["drandRound"];
    expect(round?.href).toBe(`${DRAND_RELAY_URLS[0]}/${DRAND_QUICKNET_CHAIN_HASH}/public/${proofRound}`);
    expect(requested[0]).toBe(round?.href);
  });

  it("uses only permitted wording", async () => {
    const { view } = await openLink(testCase);
    for (const text of allText(view)) {
      for (const pattern of FORBIDDEN_WORDING) {
        expect(text).not.toMatch(pattern);
      }
    }
  });
});

describe.each(proofVectors.malformed)("malformed proof: $name", ({ proof, errorPath }) => {
  it("is refused from a link, naming the offending value", async () => {
    const result = await loadProofFragment(await encodeProofFragment(JSON.stringify(proof)));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("invalid_proof");
      expect(result.error.detail?.startsWith(`${errorPath}: `)).toBe(true);
    }
  });

  it("is refused from a file", async () => {
    const file = Object.assign(new Blob([JSON.stringify(proof, null, 2)], { type: "application/json" }), { name: "proof.json" });
    const result = await loadProofFile(file);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe("invalid_proof");
      expect(result.error.detail?.startsWith(`${errorPath}: `)).toBe(true);
    }
  });
});

describe("loading a proof", () => {
  const base = proofVectors.cases[0] as ProofCase;

  it("opens an exported file, with or without a byte order mark", async () => {
    const text = JSON.stringify(base.proof, null, 2);
    for (const content of [text, `﻿${text}`]) {
      const file = Object.assign(new Blob([content]), { name: "round.json" });
      const result = await loadProofFile(file);
      expect(result.ok && result.value.source).toEqual({ kind: "file", name: "round.json" });
    }
  });

  it("refuses text that is not JSON", () => {
    const result = loadProofText("{ not json", { kind: "link" });
    expect(!result.ok && result.error.code).toBe("not_json");
  });

  it("refuses a link that is not a proof link", async () => {
    const result = await loadProofFragment("#v2.abc");
    expect(!result.ok && result.error.code).toBe("link");
  });

  it("refuses a file larger than any proof", async () => {
    const file = Object.assign(new Blob([" ".repeat(1024 * 1024 + 1)]), { name: "big.json" });
    const result = await loadProofFile(file);
    expect(!result.ok && result.error.code).toBe("file_too_large");
  });

  it("keeps proof text as data: markup in identifiers stays plain text", async () => {
    const proof = structuredClone(base.proof);
    proof["matchId"] = '<img src=x onerror="alert(1)">';
    const { view } = await openLink({ ...base, proof });
    expect(view.details.round.find((row) => row.label === "Match")?.value).toBe(proof["matchId"]);
    // The identifiers enter the deck seed, so every hand now fails: a changed identifier is not accepted.
    expect(view.summary.tone).toBe("fail");
  });
});
