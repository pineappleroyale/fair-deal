import { deflateRawSync, inflateRawSync } from "node:zlib";
import { FAIR_DEAL_PROOF_URL_MAX_BYTES } from "@pineappleroyale/fair-deal-core";
import { describe, expect, it } from "vitest";
import {
  decodeBase64Url,
  decodeProofFragment,
  encodeBase64Url,
  encodeProofFragment,
  FRAGMENT_PREFIX,
  FragmentError,
  MAX_PROOF_JSON_BYTES,
} from "../src/fragment.js";
import { proofVectors } from "./vectors.js";

const PAGE_URL = "https://pineappleroyale.github.io/fair-deal/";

const fragmentError = async (fragment: string): Promise<FragmentError> => {
  try {
    await decodeProofFragment(fragment);
  } catch (error) {
    if (error instanceof FragmentError) {
      return error;
    }
    throw error;
  }
  throw new Error("expected a FragmentError");
};

describe("base64url", () => {
  it("matches Node's base64url encoding for every length modulo 3", () => {
    for (let length = 0; length < 64; length += 1) {
      const bytes = Uint8Array.from({ length }, (_, i) => (i * 37 + length * 11) & 0xff);
      const expected = Buffer.from(bytes).toString("base64url");
      expect(encodeBase64Url(bytes)).toBe(expected);
      expect(decodeBase64Url(expected)).toEqual(bytes);
    }
  });

  it("accepts padding but no character outside the alphabet", () => {
    expect(decodeBase64Url("_-8=")).toEqual(Uint8Array.from([0xff, 0xef]));
    expect(() => decodeBase64Url("ab+c")).toThrow(FragmentError);
    expect(() => decodeBase64Url("ab/c")).toThrow(FragmentError);
    expect(() => decodeBase64Url("abcde")).toThrow(FragmentError);
  });
});

describe("proof fragment", () => {
  it.each(proofVectors.cases)("round-trips the proof of $name", async ({ proof }) => {
    const json = JSON.stringify(proof);
    const fragment = await encodeProofFragment(json);
    expect(fragment.startsWith(FRAGMENT_PREFIX)).toBe(true);
    expect(fragment).toMatch(/^v1\.[A-Za-z0-9_-]+$/);
    expect(await decodeProofFragment(fragment)).toBe(json);
    expect(await decodeProofFragment(`#${fragment}`)).toBe(json);
    // The payload is standard raw deflate (RFC 1951), as other implementations produce it.
    expect(inflateRawSync(Buffer.from(fragment.slice(FRAGMENT_PREFIX.length), "base64url")).toString("utf8")).toBe(json);
    expect(new TextEncoder().encode(`${PAGE_URL}#${fragment}`).length).toBeLessThan(FAIR_DEAL_PROOF_URL_MAX_BYTES);
  });

  it("decodes a payload compressed by another deflate implementation", async () => {
    const json = JSON.stringify({ matchId: "match-🍍-é", text: "x".repeat(5000) });
    const payload = deflateRawSync(Buffer.from(json, "utf8"), { level: 9 }).toString("base64url");
    expect(await decodeProofFragment(`#v1.${payload}`)).toBe(json);
  });

  it("round-trips non-ASCII text", async () => {
    const json = JSON.stringify({ matchId: "match-🍍-é", roundId: "ラウンド" });
    expect(await decodeProofFragment(await encodeProofFragment(json))).toBe(json);
  });

  it("rejects another version prefix", async () => {
    expect((await fragmentError("#v2.abc")).code).toBe("unknown_version");
    expect((await fragmentError("#something")).code).toBe("unknown_version");
  });

  it("rejects a payload that is not base64url", async () => {
    expect((await fragmentError("#v1.abc$")).code).toBe("invalid_encoding");
  });

  it("rejects a truncated or damaged payload", async () => {
    const fragment = await encodeProofFragment(JSON.stringify(proofVectors.cases[0]?.proof));
    expect((await fragmentError(fragment.slice(0, fragment.length - 20))).code).toBe("invalid_compression");
    expect((await fragmentError("#v1.AAAA")).code).toBe("invalid_compression");
  });

  it("rejects text that is not UTF-8", async () => {
    const payload = deflateRawSync(Buffer.from([0x7b, 0xff, 0xfe, 0x7d])).toString("base64url");
    expect((await fragmentError(`#v1.${payload}`)).code).toBe("invalid_text");
  });

  it("refuses a small link that expands beyond the size limit", async () => {
    const payload = deflateRawSync(Buffer.alloc(MAX_PROOF_JSON_BYTES + 1, 0x20)).toString("base64url");
    expect(payload.length).toBeLessThan(5000);
    expect((await fragmentError(`#v1.${payload}`)).code).toBe("too_large");
  });
});
