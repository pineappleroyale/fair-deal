import { readFileSync } from "node:fs";
import type { FetchLike } from "@pineappleroyale/fair-deal-core";

export type Beacon = { round: number; signature: string; randomness?: string };

export type ProofCase = {
  name: string;
  proof: { viewerSeat: number; hands: { status: string }[] } & Record<string, unknown>;
  beacon: Beacon | null;
  expected: {
    commitment: boolean;
    beacon: boolean;
    timingAttested: boolean;
    consistency: boolean;
    hands: { number: number; status: string; notAttestedReasons: string[]; issues: string[] }[];
  };
};

export type MalformedCase = { name: string; proof: unknown; errorPath: string };

export const proofVectors = JSON.parse(
  readFileSync(new URL("../../test-vectors/proofs.json", import.meta.url), "utf8"),
) as { cases: ProofCase[]; malformed: MalformedCase[] };

/** A relay stand-in: answers every request with `beacon`, or fails when there is none. */
export function relayReturning(beacon: Beacon | null, requested: string[] = []): FetchLike {
  return async (url) => {
    requested.push(url);
    return beacon === null
      ? { ok: false, status: 503, json: async () => ({}) }
      : { ok: true, status: 200, json: async () => structuredClone(beacon) };
  };
}
