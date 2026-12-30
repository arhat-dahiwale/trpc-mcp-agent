#!/usr/bin/env node
/**
 * Peer-dependency matrix (Phase 9). For each cell, pin one peer through a
 * pnpm override, reinstall, and run the published packages' tests
 * (typecheck + vitest). pnpm-workspace.yaml and pnpm-lock.yaml are always
 * restored afterwards.
 *
 * Usage: node scripts/peer-matrix.mjs [cell ...]   (default: all cells)
 * Redis-backed tests run only if Redis is reachable (otherwise skipped).
 */

import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const root = resolve(import.meta.dirname, "..");
const workspaceFile = join(root, "pnpm-workspace.yaml");
const lockFile = join(root, "pnpm-lock.yaml");

const CELLS = {
  baseline: {},
  "zod-3": { zod: "^3.25.0" },
  "trpc-latest": { "@trpc/server": "latest" },
  "ai-latest": { ai: "latest" },
  "bullmq-latest": { bullmq: "latest" },
};
const PACKAGES = ["core", "mcp", "ai-sdk", "otel", "tasks-bullmq"];

function run(cmd, args) {
  const r = spawnSync(cmd, args, {
    cwd: root,
    shell: true,
    encoding: "utf8",
    env: { ...process.env, CI: "true" },
  });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}` };
}

function resolvedVersion(pkg, dep) {
  const r = run("pnpm", ["--filter", `@trpc-mcp/${pkg}`, "list", dep, "--depth", "0", "--json"]);
  try {
    const json = JSON.parse(r.out.slice(r.out.indexOf("[")));
    const entry = json[0];
    return (entry?.devDependencies?.[dep] ?? entry?.dependencies?.[dep])?.version ?? "?";
  } catch {
    return "?";
  }
}

const originalWorkspace = readFileSync(workspaceFile, "utf8");
const originalLock = readFileSync(lockFile, "utf8");
const wanted = process.argv.slice(2);
const cells = Object.entries(CELLS).filter(
  ([name]) => wanted.length === 0 || wanted.includes(name),
);
const results = [];

try {
  for (const [name, overrides] of cells) {
    let yaml = originalWorkspace;
    for (const [dep, version] of Object.entries(overrides)) {
      const line = `  "${dep}": ${JSON.stringify(version)}`;
      yaml = /^overrides:\s*$/m.test(yaml)
        ? yaml.replace(/^overrides:\s*$/m, `overrides:\n${line}`)
        : `${yaml.trimEnd()}\noverrides:\n${line}\n`;
      // A dependency-specific override wins over the generic zod one.
      if (dep === "zod") yaml = yaml.replace(/^\s+zod: .*$/m, "");
    }
    writeFileSync(workspaceFile, yaml);
    const install = run("pnpm", ["install", "--no-frozen-lockfile"]);
    if (!install.ok) {
      results.push({
        name,
        status: "install failed",
        versions: "",
        detail: install.out.slice(-400),
      });
      continue;
    }
    const versions = Object.keys(overrides)
      .map(
        (dep) =>
          `${dep}@${resolvedVersion(dep === "bullmq" ? "tasks-bullmq" : dep === "ai" ? "ai-sdk" : "core", dep)}`,
      )
      .join(", ");
    const filters = PACKAGES.flatMap((p) => ["--filter", `@trpc-mcp/${p}`]);
    const test = run("pnpm", ["exec", "turbo", "run", "typecheck", "test", "--force", ...filters]);
    const passed = [...test.out.matchAll(/Tests\s+(\d+) passed/g)].reduce(
      (n, m) => n + Number(m[1]),
      0,
    );
    const skipped = [...test.out.matchAll(/(\d+) skipped/g)].reduce((n, m) => n + Number(m[1]), 0);
    const failedTests = [...test.out.matchAll(/(\d+) failed/g)].reduce(
      (n, m) => n + Number(m[1]),
      0,
    );
    results.push({
      name,
      status: test.ok ? "pass" : "FAIL",
      versions: versions || "pinned workspace versions",
      detail: `${passed} passed, ${skipped} skipped, ${failedTests} failed`,
    });
    process.stdout.write(`${name}: ${test.ok ? "pass" : "FAIL"} (${versions}) ${passed} passed\n`);
  }
} finally {
  writeFileSync(workspaceFile, originalWorkspace);
  writeFileSync(lockFile, originalLock);
  run("pnpm", ["install", "--frozen-lockfile"]);
}

const table = [
  "| Cell | Resolved | Result | Tests |",
  "|---|---|---|---|",
  ...results.map((r) => `| ${r.name} | ${r.versions} | ${r.status} | ${r.detail} |`),
].join("\n");
process.stdout.write(`\n${table}\n`);
process.exitCode = results.every((r) => r.status === "pass") ? 0 : 1;
