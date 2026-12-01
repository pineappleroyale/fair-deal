// Proof links: https://pineappleroyale.github.io/fair-deal/#v1.<payload>, where payload is the proof
// JSON (UTF-8) compressed with deflate-raw (RFC 1951), then encoded in base64url without padding
// (RFC 4648 §5). The fragment is never sent to any server.

/** Prefix of a version 1 proof fragment, after the `#`. */
export const FRAGMENT_PREFIX = "v1.";

/** Decoded proofs larger than this are refused, so a small link cannot expand into a huge document. */
export const MAX_PROOF_JSON_BYTES = 1024 * 1024;

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
const BASE64URL_VALUES = new Map([...BASE64URL].map((char, index) => [char, index]));

/** Why a fragment could not be decoded. */
export type FragmentErrorCode = "unknown_version" | "invalid_encoding" | "invalid_compression" | "too_large" | "invalid_text";

export class FragmentError extends Error {
  readonly code: FragmentErrorCode;

  constructor(code: FragmentErrorCode, message: string) {
    super(message);
    this.name = "FragmentError";
    this.code = code;
  }
}

/** base64url without padding. */
export function encodeBase64Url(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i] as number;
    const b1 = bytes[i + 1];
    const b2 = bytes[i + 2];
    out += BASE64URL[b0 >> 2];
    out += BASE64URL[((b0 & 0x03) << 4) | ((b1 ?? 0) >> 4)];
    if (b1 !== undefined) {
      out += BASE64URL[((b1 & 0x0f) << 2) | ((b2 ?? 0) >> 6)];
    }
    if (b2 !== undefined) {
      out += BASE64URL[b2 & 0x3f];
    }
  }
  return out;
}

/** Decodes base64url. Padding is optional; any other character outside the alphabet is rejected. */
export function decodeBase64Url(text: string): Uint8Array {
  const body = text.replace(/={1,2}$/, "");
  if (body.length % 4 === 1) {
    throw new FragmentError("invalid_encoding", "The link payload has an invalid length.");
  }
  const out = new Uint8Array(Math.floor((body.length * 3) / 4));
  let buffer = 0;
  let bits = 0;
  let index = 0;
  for (const char of body) {
    const value = BASE64URL_VALUES.get(char);
    if (value === undefined) {
      throw new FragmentError("invalid_encoding", "The link payload contains a character that is not base64url.");
    }
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[index++] = (buffer >> bits) & 0xff;
    }
  }
  return out;
}

async function readAll(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) {
      break;
    }
    total += value.length;
    if (total > maxBytes) {
      await reader.cancel();
      throw new FragmentError("too_large", "The proof in this link is too large.");
    }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}

const pipe = (bytes: Uint8Array, transform: CompressionStream | DecompressionStream): ReadableStream<Uint8Array> =>
  new Blob([bytes as Uint8Array<ArrayBuffer>]).stream().pipeThrough(transform);

/** Compresses `json` and returns the fragment `v1.<payload>`, without the leading `#`. */
export async function encodeProofFragment(json: string): Promise<string> {
  const compressed = await readAll(
    pipe(new TextEncoder().encode(json), new CompressionStream("deflate-raw")),
    Number.MAX_SAFE_INTEGER,
  );
  return FRAGMENT_PREFIX + encodeBase64Url(compressed);
}

/** True when a URL fragment (with or without its `#`) holds something other than nothing. */
export const hasFragment = (fragment: string): boolean => fragment.replace(/^#/, "") !== "";

/** Decodes a `v1.<payload>` fragment (with or without its leading `#`) into the proof JSON text. */
export async function decodeProofFragment(fragment: string): Promise<string> {
  const value = fragment.replace(/^#/, "");
  if (!value.startsWith(FRAGMENT_PREFIX)) {
    throw new FragmentError("unknown_version", "This link does not hold a version 1 proof.");
  }
  const compressed = decodeBase64Url(value.slice(FRAGMENT_PREFIX.length));
  let bytes: Uint8Array;
  try {
    bytes = await readAll(pipe(compressed, new DecompressionStream("deflate-raw")), MAX_PROOF_JSON_BYTES);
  } catch (error) {
    if (error instanceof FragmentError) {
      throw error;
    }
    throw new FragmentError("invalid_compression", "The proof in this link is incomplete or damaged.");
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new FragmentError("invalid_text", "The proof in this link is not valid UTF-8 text.");
  }
}
