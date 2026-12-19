#!/usr/bin/env node
/**
 * Bundle size and tree-shaking check (Phase 9).
 *
 * For each published package: bundle its built ESM entry with esbuild
 * (minified, peers and workspace deps external), gzip it, and report.
 * Tree-shaking: bundle `import { createToolRegistry } from core` alone and
 * compare with the full entry. Fails when core exceeds the PRD limit
 * (15 KB min+gzip). Run after `pnpm build`.
 */

import { readFileSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gzipSync } from "node:zlib";

const root = resolve(import.meta.dirname, "..");
// esbuild is not a root dependency; use the copy tsup (a core devDependency) ships with.
const fromCore = createRequire(join(root, "packages/core/package.json"));
const esbuild = createRequire(fromCore.resolve("tsup"))("esbuild");

const LIMIT_CORE = 15 * 1024;
const packages = ["core", "mcp", "ai-sdk", "otel", "tasks-bullmq"];

function externalsFor(pkgDir) {
  const pkg = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
  const deps = [...Object.keys(pkg.peerDependencies ?? {}), ...Object.keys(pkg.dependencies ?? {})];
  return [...deps.flatMap((name) => [name, `${name}/*`]), "node:*"];
}

async function measure(entryContents, resolveDir, external) {
  const result = await esbuild.build({
    stdin: { contents: entryContents, resolveDir, sourcefile: "entry.mjs", loader: "js" },
    bundle: true,
    minify: true,
    format: "esm",
    platform: "node",
    target: "es2022",
    write: false,
    external,
    treeShaking: true,
  });
  const code = result.outputFiles[0].contents;
  return { min: code.length, gzip: gzipSync(code).length };
}

const kb = (n) => `${(n / 1024).toFixed(2)} KB`;
const rows = [];
let failed = false;

for (const name of packages) {
  const dir = join(root, "packages", name);
  const external = externalsFor(dir);
  const full = await measure(`export * from "./dist/index.js";`, dir, external);
  rows.push({ package: `@trpc-mcp/${name}`, entry: "everything", ...full });
  if (name === "core") {
    const shaken = await measure(
      `export { createToolRegistry } from "./dist/index.js";`,
      dir,
      external,
    );
    rows.push({ package: "@trpc-mcp/core", entry: "createToolRegistry only", ...shaken });
    const tasksOnly = await measure(
      `export { InMemoryTaskStore } from "./dist/index.js";`,
      dir,
      external,
    );
    rows.push({ package: "@trpc-mcp/core", entry: "InMemoryTaskStore only", ...tasksOnly });
    if (full.gzip > LIMIT_CORE) failed = true;
  }
}

const lines = [
  "| Package | Entry | min | min+gzip |",
  "|---|---|---|---|",
  ...rows.map((r) => `| ${r.package} | ${r.entry} | ${kb(r.min)} | ${kb(r.gzip)} |`),
];
process.stdout.write(`${lines.join("\n")}\n`);
process.stdout.write(`core limit (PRD): ${kb(LIMIT_CORE)} min+gzip -> ${failed ? "FAIL" : "ok"}\n`);

if (process.argv.includes("--write")) {
  const tmp = mkdtempSync(join(tmpdir(), "bundle-size-"));
  rmSync(tmp, { recursive: true, force: true });
  writeFileSync(join(root, "bundle-size.md"), `${lines.join("\n")}\n`);
}
process.exitCode = failed ? 1 : 0;
