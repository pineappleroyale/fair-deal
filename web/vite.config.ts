import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import type { Plugin } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";
import { defineConfig } from "vitest/config";
import { DRAND_RELAY_URLS } from "../dist/constants.js";
import { addContentSecurityPolicy } from "./scripts/csp.js";

// The page uses the committed build of the core package at the repository root (../dist), the same
// files that consumers install. CI checks that dist/ matches src/.
const coreEntry = fileURLToPath(new URL("../dist/index.js", import.meta.url));
const webDir = fileURLToPath(new URL(".", import.meta.url));

const git = (...args: string[]): string => execFileSync("git", args, { cwd: webDir, encoding: "utf8" }).trim();

/**
 * Commit the page is built from, shown on the page. A build from a working tree with uncommitted
 * changes to tracked files is marked as modified, so it never claims a commit it does not match.
 */
function sourceCommit(): string {
  try {
    const sha = git("rev-parse", "HEAD");
    return git("status", "--porcelain", "--untracked-files=no") === "" ? sha : `${sha}-modified`;
  } catch {
    return "unknown";
  }
}

/** Post-build step: once the single file is written, adds its Content-Security-Policy (scripts/csp.ts). */
function contentSecurityPolicy(): Plugin {
  let outDir = "";
  return {
    name: "fair-deal:content-security-policy",
    apply: "build",
    enforce: "post",
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    closeBundle() {
      const file = join(outDir, "index.html");
      writeFileSync(file, addContentSecurityPolicy(readFileSync(file, "utf8"), DRAND_RELAY_URLS));
    },
  };
}

export default defineConfig({
  base: "./",
  define: {
    __SOURCE_COMMIT__: JSON.stringify(sourceCommit()),
  },
  resolve: {
    alias: { "@pineappleroyale/fair-deal-core": coreEntry },
  },
  plugins: [viteSingleFile(), contentSecurityPolicy()],
  build: {
    target: "es2022",
    modulePreload: false,
    reportCompressedSize: false,
  },
  server: {
    fs: { allow: [".."] },
  },
  test: {
    include: ["test/**/*.test.ts"],
  },
});
