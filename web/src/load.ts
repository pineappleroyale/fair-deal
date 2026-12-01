import {
  fetchBeaconAndVerifyProof,
  parseProof,
  ProofFormatError,
  type BeaconFetchOptions,
  type BeaconFetchResult,
  type FairDealProof,
  type ProofReport,
} from "@pineappleroyale/fair-deal-core";
import { decodeProofFragment, FragmentError, MAX_PROOF_JSON_BYTES } from "./fragment.js";

/** Where the proof came from. */
export type ProofSource = { readonly kind: "link" } | { readonly kind: "file"; readonly name: string };

/** A proof that could not be opened, with a message for the player. */
export type LoadError = {
  readonly code: "link" | "file_too_large" | "not_json" | "invalid_proof";
  readonly message: string;
  /** For an invalid proof: JSON path of the offending value and what was expected there. */
  readonly detail: string | null;
};

export type LoadedProof = {
  readonly proof: FairDealProof;
  /** The proof as parsed from JSON, kept for the report. */
  readonly json: unknown;
  readonly source: ProofSource;
};

export type LoadResult = { readonly ok: true; readonly value: LoadedProof } | { readonly ok: false; readonly error: LoadError };

export type Verification = {
  readonly report: ProofReport;
  readonly beaconFetch: BeaconFetchResult;
};

/** Parses proof JSON text, then checks its structure with the core's `parseProof`. */
export function loadProofText(text: string, source: ProofSource): LoadResult {
  let json: unknown;
  try {
    json = JSON.parse(text.replace(/^﻿/, ""));
  } catch {
    return {
      ok: false,
      error: { code: "not_json", message: "This is not a proof file: it is not valid JSON.", detail: null },
    };
  }
  try {
    return { ok: true, value: { proof: parseProof(json), json, source } };
  } catch (error) {
    if (error instanceof ProofFormatError) {
      return {
        ok: false,
        error: {
          code: "invalid_proof",
          message: "This is not a valid fair deal proof (format version 1).",
          detail: error.message,
        },
      };
    }
    throw error;
  }
}

/** Decodes a `#v1.<payload>` fragment and loads the proof it holds. */
export async function loadProofFragment(fragment: string): Promise<LoadResult> {
  let text: string;
  try {
    text = await decodeProofFragment(fragment);
  } catch (error) {
    if (error instanceof FragmentError) {
      return { ok: false, error: { code: "link", message: error.message, detail: null } };
    }
    throw error;
  }
  return loadProofText(text, { kind: "link" });
}

/** Reads an imported file and loads the proof it holds. */
export async function loadProofFile(file: Blob & { readonly name: string }): Promise<LoadResult> {
  if (file.size > MAX_PROOF_JSON_BYTES) {
    return {
      ok: false,
      error: { code: "file_too_large", message: "This file is too large to be a proof file.", detail: null },
    };
  }
  return loadProofText(await file.text(), { kind: "file", name: file.name });
}

/** Fetches the proof's drand round from the relays, then runs every check. */
export async function verifyLoadedProof(loaded: LoadedProof, options: BeaconFetchOptions = {}): Promise<Verification> {
  return fetchBeaconAndVerifyProof(loaded.proof, options);
}
