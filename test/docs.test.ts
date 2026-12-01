import { readdirSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { readRepoFile, readVector, type DealsVector } from "./helpers.js";

const filesIn = (dir: string): string[] =>
  readdirSync(new URL(`../${dir}/`, import.meta.url)).map((name) => `${dir}/${name}`);

const PUBLIC_TEXT_FILES = [
  "README.md",
  "SPEC.md",
  "SECURITY.md",
  "test-vectors/README.md",
  "package.json",
  ...filesIn("src"),
  ...filesIn("scripts"),
  ...filesIn(".github/workflows"),
  // The web verifier: its page, source and build steps.
  "web/index.html",
  "web/package.json",
  "web/vite.config.ts",
  ...filesIn("web/src"),
  ...filesIn("web/scripts"),
].filter((name) => statSync(new URL(`../${name}`, import.meta.url)).isFile());

// Public wording: the scheme makes deals verifiable; it is not a certification or an endorsement.
const FORBIDDEN_WORDING = [/certified/i, /\bofficial/i, /guarantee/i, /100\s*%\s*random/i];

describe("public wording", () => {
  it.each(PUBLIC_TEXT_FILES)("%s avoids forbidden claims", (name) => {
    const text = readRepoFile(name);
    for (const pattern of FORBIDDEN_WORDING) {
      expect(text).not.toMatch(pattern);
    }
  });
});

describe("dealing-order examples", () => {
  const deals = readVector<DealsVector>("deals.json");
  const hand = deals.rounds[0]?.hands[0];

  const exampleRows = (file: string): string[] => {
    const text = readRepoFile(file);
    const block = text.slice(
      text.indexOf("<!-- dealing-order-example:start -->"),
      text.indexOf("<!-- dealing-order-example:end -->"),
    );
    return block.split("\n").filter((line) => /^\| \d+ \|/.test(line));
  };

  const expectedRows = (dealtOnly: boolean): string[] =>
    (hand?.dealingOrder ?? [])
      .filter((entry) => !dealtOnly || entry.seat !== null)
      .map(({ position, card, seat, pull }) => {
        const label = pull === null ? "not dealt" : pull.kind === "fantasyland" ? "Fantasyland" : `street ${pull.street}`;
        return `| ${position} | \`${card}\` | ${seat ?? "—"} | ${label} |`;
      });

  it("README.md lists the dealt cards of the first vector hand, first card dealt first", () => {
    expect(exampleRows("README.md")).toEqual(expectedRows(true));
    expect(exampleRows("README.md")).toHaveLength(34);
  });

  it("SPEC.md lists the whole deck of the first vector hand in dealing order", () => {
    expect(exampleRows("SPEC.md")).toEqual(expectedRows(false));
    expect(exampleRows("SPEC.md")).toHaveLength(52);
  });
});
