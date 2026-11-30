// Internal byte helpers. Hex is always lowercase, as required by the specification.

const LOWERCASE_HEX = /^(?:[0-9a-f]{2})*$/;
// A lone UTF-16 surrogate cannot be encoded as UTF-8.
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;
const UTF8 = new TextEncoder();

export const isLowercaseHex = (value: unknown, byteLength?: number): value is string =>
  typeof value === "string" &&
  LOWERCASE_HEX.test(value) &&
  (byteLength === undefined || value.length === byteLength * 2);

export function hexToBytes(hex: string, byteLength: number, label: string): Uint8Array {
  if (!isLowercaseHex(hex, byteLength)) {
    throw new TypeError(`${label} must be ${byteLength} bytes of lowercase hex.`);
  }
  const bytes = new Uint8Array(byteLength);
  for (let i = 0; i < byteLength; i += 1) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export function bytesToHex(bytes: Uint8Array): string {
  let hex = "";
  for (const byte of bytes) {
    hex += byte.toString(16).padStart(2, "0");
  }
  return hex;
}

export function utf8(value: string, label: string): Uint8Array {
  if (typeof value !== "string" || LONE_SURROGATE.test(value)) {
    throw new TypeError(`${label} must be a well-formed Unicode string.`);
  }
  return UTF8.encode(value);
}

export function u32be(value: number): Uint8Array {
  if (!Number.isInteger(value) || value < 0 || value > 0xffffffff) {
    throw new RangeError(`u32be expects an integer in [0, 2^32), got ${value}.`);
  }
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, false);
  return bytes;
}

export function u64be(value: number): Uint8Array {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`u64be expects a non-negative safe integer, got ${value}.`);
  }
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setBigUint64(0, BigInt(value), false);
  return bytes;
}

export function concatBytes(...parts: readonly Uint8Array[]): Uint8Array {
  let length = 0;
  for (const part of parts) {
    length += part.length;
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

/** `field(x) = u32be(byteLength(x)) ‖ x`. */
export const field = (bytes: Uint8Array): Uint8Array => concatBytes(u32be(bytes.length), bytes);
