import { describe, expect, it } from "vitest";
import { fetchBeaconAndVerifyProof, parseProof, ProofFormatError, verifyProof, type FetchLike } from "../src/index.js";
import { readVector, type ProofsVector, type QuicknetVector } from "./helpers.js";

const proofs = readVector<ProofsVector>("proofs.json");
const quicknet = readVector<QuicknetVector>("drand-quicknet.json");
const baseCase = proofs.cases[0];
if (baseCase === undefined) {
  throw new Error("missing proof vectors");
}
const clone = <T>(value: T): T => structuredClone(value);
type MutableProof = { [key: string]: unknown; hands: { [key: string]: unknown }[] };

describe("proof vectors", () => {
  it.each(proofs.cases)("$name", ({ proof, beacon, expected }) => {
    const report = verifyProof(parseProof(proof), beacon);
    expect({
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
    }).toEqual(expected);
  });

  it.each(proofs.malformed)("rejects a malformed proof: $name", ({ proof, errorPath }) => {
    const error = (() => {
      try {
        parseProof(proof);
      } catch (thrown) {
        return thrown;
      }
      return null;
    })();
    expect(error).toBeInstanceOf(ProofFormatError);
    expect((error as ProofFormatError).path).toBe(errorPath);
  });
});

describe("parseProof", () => {
  it("accepts a missing drandLatestRoundAtReceipt and opponentFinalBoards", () => {
    const proof = clone(baseCase.proof) as MutableProof;
    delete proof["drandLatestRoundAtReceipt"];
    delete proof.hands[0]?.["opponentFinalBoards"];
    const parsed = parseProof(proof);
    expect(parsed.drandLatestRoundAtReceipt).toBeNull();
    expect(parsed.hands[0]?.opponentFinalBoards).toEqual({});
  });

  it("accepts microsecond timestamps and compares them at millisecond precision", () => {
    const proof = clone(baseCase.proof) as MutableProof;
    proof["commitmentReceivedAt"] = "2026-11-30T22:39:23.999999Z";
    const report = verifyProof(parseProof(proof), baseCase.beacon);
    expect(report.timing.attested).toBe(true);
    proof["commitmentReceivedAt"] = "2026-11-30T22:39:24.000001Z";
    expect(verifyProof(parseProof(proof), baseCase.beacon).timing.issues).toEqual(["received_at_or_after_round_time"]);
  });

  it.each([
    ["not an object", () => 42, "$"],
    ["impossible date", (p: MutableProof) => { p["commitmentReceivedAt"] = "2026-02-30T10:00:00Z"; }, "$.commitmentReceivedAt"],
    ["offset timestamp", (p: MutableProof) => { p["commitmentReceivedAt"] = "2026-11-30T22:39:20+01:00"; }, "$.commitmentReceivedAt"],
    ["short server seed", (p: MutableProof) => { p["serverSeed"] = "abcd"; }, "$.serverSeed"],
    ["null server seed", (p: MutableProof) => { p["serverSeed"] = null; }, "$.serverSeed"],
    ["fractional seat count", (p: MutableProof) => { (p.hands[0]?.["context"] as Record<string, unknown>)["seats"] = 2.5; }, "$.hands[0].context.seats"],
    ["unknown hand status", (p: MutableProof) => { (p.hands[0] as Record<string, unknown>)["status"] = "dealt"; }, "$.hands[0].status"],
    ["card that is not a string", (p: MutableProof) => { ((p.hands[0]?.["ownPulls"] as { cards: unknown[] }[])[0] as { cards: unknown[] }).cards[0] = 7; }, "$.hands[0].ownPulls[0].cards[0]"],
    ["zero drand round", (p: MutableProof) => { p["drandRound"] = 0; }, "$.drandRound"],
  ])("rejects %s", (_label, edit, path) => {
    const proof = clone(baseCase.proof) as MutableProof;
    const replaced = edit(proof);
    expect(() => parseProof(replaced ?? proof)).toThrow(expect.objectContaining({ path }));
  });
});

describe("verifyProof", () => {
  it("returns the recomputed deal of every derived hand", () => {
    const report = verifyProof(parseProof(baseCase.proof), baseCase.beacon);
    expect(report.counts).toEqual({ verified: 4, not_attested: 0, failed: 0, not_applicable: 0 });
    for (const hand of report.hands) {
      expect(hand.deal?.dealingOrder[0]?.position).toBe(1);
    }
  });

  it("reports a beacon for another drand round as a round mismatch", () => {
    const beacon = quicknet.rounds.find((item) => item.round === 34425001);
    const report = verifyProof(parseProof(baseCase.proof), beacon ?? null);
    expect(report.beacon).toEqual({ passed: false, reason: "round_mismatch" });
    expect(report.hands.every((hand) => hand.status === "not_attested" && hand.deal === null)).toBe(true);
  });

  it("fails a hand whose viewer seat is outside the table", () => {
    const proof = clone(baseCase.proof) as MutableProof;
    proof["viewerSeat"] = 2;
    const report = verifyProof(parseProof(proof), baseCase.beacon);
    expect(report.hands[0]?.issues[0]).toEqual({ code: "viewer_seat_out_of_range", seat: 2 });
    expect(report.counts.failed).toBe(4);
  });

  it("compares pulls as sets but rejects duplicated cards", () => {
    const proof = clone(baseCase.proof) as MutableProof;
    const pull = (proof.hands[0]?.["ownPulls"] as { cards: string[] }[])[0] as { cards: string[] };
    pull.cards.reverse();
    expect(verifyProof(parseProof(proof), baseCase.beacon).hands[0]?.status).toBe("verified");
    pull.cards[1] = pull.cards[0] as string;
    expect(verifyProof(parseProof(proof), baseCase.beacon).hands[0]?.status).toBe("failed");
  });

  it("fetches the beacon from the relays before checking", async () => {
    const fetch: FetchLike = () =>
      Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(baseCase.beacon) });
    const { report, beaconFetch } = await fetchBeaconAndVerifyProof(parseProof(baseCase.proof), { fetch });
    expect(beaconFetch.ok).toBe(true);
    expect(report.counts.verified).toBe(4);

    const offline: FetchLike = () => Promise.reject(new Error("offline"));
    const unavailable = await fetchBeaconAndVerifyProof(parseProof(baseCase.proof), { fetch: offline });
    expect(unavailable.report.beacon).toEqual({ passed: false, reason: "unavailable" });
    expect(unavailable.report.counts.not_attested).toBe(4);
  });
});
