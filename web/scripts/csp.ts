// Post-build step: adds a strict Content-Security-Policy to the single-file page. The inline script
// and style are allowed by their SHA-256 hashes, computed from the final file, and the page may only
// connect to the drand relays. The step refuses to run on a page that holds anything the policy
// could not cover: external scripts or styles, inline event handlers, style attributes or
// javascript: URLs.

import { createHash } from "node:crypto";

const CSP_META = /<meta\b[^>]*http-equiv\s*=\s*["']?content-security-policy/i;
const SCRIPT = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
const STYLE = /<style\b([^>]*)>([\s\S]*?)<\/style>/gi;
const CHARSET_META = /<meta charset="utf-8"\s*\/?>/i;

/** Markup patterns that the policy would block or that would bypass the hash allowlist. */
const FORBIDDEN_MARKUP: readonly [RegExp, string][] = [
  [/<script\b[^>]*\bsrc\s*=/i, "an external script"],
  [/<link\b(?![^>]*\brel="icon")[^>]*>/i, "a <link> other than the empty icon"],
  [/<(?:img|iframe|object|embed|audio|video|source|track|frame|base|form)\b/i, "an element that loads or submits content"],
  [/\son[a-z]+\s*=/i, "an inline event handler"],
  [/\sstyle\s*=/i, "a style attribute"],
  [/javascript:/i, "a javascript: URL"],
];

export const sha256Base64 = (text: string): string => createHash("sha256").update(text, "utf8").digest("base64");

export function contentSecurityPolicy(
  hashes: { readonly scripts: readonly string[]; readonly styles: readonly string[] },
  relays: readonly string[],
): string {
  const sources = (list: readonly string[]): string => list.map((hash) => `'sha256-${hash}'`).join(" ");
  return [
    "default-src 'none'",
    `script-src ${sources(hashes.scripts)}`,
    `style-src ${hashes.styles.length === 0 ? "'none'" : sources(hashes.styles)}`,
    `connect-src ${relays.join(" ")}`,
    "img-src data:",
    "base-uri 'none'",
    "form-action 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types 'none'",
  ].join("; ");
}

/** Returns `html` with a CSP meta tag right after its charset declaration. Throws if the page cannot be covered. */
export function addContentSecurityPolicy(html: string, relays: readonly string[]): string {
  if (CSP_META.test(html)) {
    throw new Error("The page already has a Content-Security-Policy meta tag.");
  }
  if (relays.length === 0 || relays.some((relay) => !/^https:\/\/[a-z0-9.-]+$/.test(relay))) {
    throw new Error("Relays must be https origins.");
  }
  const scripts = [...html.matchAll(SCRIPT)].map((match) => match[2] as string);
  const styles = [...html.matchAll(STYLE)].map((match) => match[2] as string);
  if (scripts.length === 0) {
    throw new Error("The page has no inline script.");
  }
  const markup = html.replace(SCRIPT, "<script></script>").replace(STYLE, "<style></style>");
  for (const [pattern, what] of FORBIDDEN_MARKUP) {
    // External scripts are checked on the original tags, the rest outside script and style bodies.
    if (pattern.test(pattern.source.startsWith("<script") ? html : markup)) {
      throw new Error(`The page holds ${what}, which the Content-Security-Policy does not allow.`);
    }
  }
  const charset = CHARSET_META.exec(html);
  if (charset === null) {
    throw new Error('The page must declare <meta charset="utf-8">.');
  }
  const policy = contentSecurityPolicy({ scripts: scripts.map(sha256Base64), styles: styles.map(sha256Base64) }, relays);
  const end = charset.index + charset[0].length;
  const out = `${html.slice(0, end)}\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />${html.slice(end)}`;
  const metaIndex = out.search(CSP_META);
  const firstCode = Math.min(...[/<script\b/i, /<style\b/i].map((tag) => out.search(tag)).filter((index) => index >= 0));
  if (metaIndex > firstCode) {
    throw new Error("The Content-Security-Policy must come before every script and style.");
  }
  return out;
}
