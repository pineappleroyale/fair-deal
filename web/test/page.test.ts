import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DRAND_RELAY_URLS } from "@pineappleroyale/fair-deal-core";
import { build } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { addContentSecurityPolicy, sha256Base64 } from "../scripts/csp.js";

const srcDir = new URL("../src/", import.meta.url);
const sourceFiles = readdirSync(srcDir).map((name) => ({ name, text: readFileSync(new URL(name, srcDir), "utf8") }));

describe("page source", () => {
  it.each(sourceFiles)("$name never parses HTML or evaluates code", ({ text }) => {
    for (const sink of [/innerHTML/, /outerHTML/, /insertAdjacentHTML/, /document\.write/, /DOMParser/, /\beval\s*\(/, /new Function/, /createContextualFragment/]) {
      expect(text).not.toMatch(sink);
    }
  });
});

const policyOf = (html: string): Map<string, string[]> => {
  const content = /<meta http-equiv="Content-Security-Policy" content="([^"]*)"/.exec(html)?.[1] ?? "";
  return new Map(
    content.split(";").map((part) => {
      const [name, ...values] = part.trim().split(/\s+/);
      return [name as string, values];
    }),
  );
};

describe("addContentSecurityPolicy", () => {
  const page = (body: string): string =>
    `<!doctype html><html><head><meta charset="utf-8" /><script type="module">run()</script><style>p{}</style></head><body>${body}</body></html>`;
  const relays = ["https://api.drand.sh"];

  it("allows the inline script and style by hash and nothing else", () => {
    const html = addContentSecurityPolicy(page("<p>x</p>"), relays);
    const policy = policyOf(html);
    expect(policy.get("default-src")).toEqual(["'none'"]);
    expect(policy.get("script-src")).toEqual([`'sha256-${sha256Base64("run()")}'`]);
    expect(policy.get("style-src")).toEqual([`'sha256-${sha256Base64("p{}")}'`]);
    expect(policy.get("connect-src")).toEqual(relays);
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script"));
  });

  it.each([
    ["an external script", '<script src="https://example.com/x.js"></script>'],
    ["an inline event handler", '<p onclick="x()">x</p>'],
    ["a style attribute", '<p style="color:red">x</p>'],
    ["a javascript: URL", '<a href="javascript:x()">x</a>'],
    ["a stylesheet link", '<link rel="stylesheet" href="x.css">'],
    ["an image", '<img src="x.png">'],
  ])("refuses a page with %s", (_label, body) => {
    expect(() => addContentSecurityPolicy(page(body), relays)).toThrow();
  });

  it("refuses a page that already has a policy", () => {
    const html = addContentSecurityPolicy(page(""), relays);
    expect(() => addContentSecurityPolicy(html, relays)).toThrow();
  });
});

describe("built page", () => {
  let outDir = "";
  let html = "";

  beforeAll(async () => {
    outDir = mkdtempSync(join(tmpdir(), "fair-deal-web-"));
    await build({
      configFile: new URL("../vite.config.ts", import.meta.url).pathname,
      logLevel: "silent",
      build: { outDir, emptyOutDir: true },
    });
    html = readFileSync(join(outDir, "index.html"), "utf8");
  }, 60_000);

  afterAll(() => {
    rmSync(outDir, { recursive: true, force: true });
  });

  it("is a single file", () => {
    expect(readdirSync(outDir)).toEqual(["index.html"]);
  });

  it("has a strict Content-Security-Policy whose hashes match its inline script and style", () => {
    const policy = policyOf(html);
    const scripts = [...html.matchAll(/<script\b[^>]*>([\s\S]*?)<\/script>/g)].map((match) => match[1] as string);
    const styles = [...html.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1] as string);
    expect(scripts).toHaveLength(1);
    expect(styles).toHaveLength(1);
    expect(policy.get("default-src")).toEqual(["'none'"]);
    expect(policy.get("script-src")).toEqual(scripts.map((code) => `'sha256-${sha256Base64(code)}'`));
    expect(policy.get("style-src")).toEqual(styles.map((code) => `'sha256-${sha256Base64(code)}'`));
    expect(policy.get("connect-src")).toEqual([...DRAND_RELAY_URLS]);
    expect(policy.get("require-trusted-types-for")).toEqual(["'script'"]);
    expect(policy.get("trusted-types")).toEqual(["'none'"]);
    expect(html.indexOf("Content-Security-Policy")).toBeLessThan(html.indexOf("<script"));
  });

  it("shows the commit it was built from", () => {
    expect(html).toMatch(/[`"'][0-9a-f]{40}(?:-modified)?[`"']/);
  });
});
