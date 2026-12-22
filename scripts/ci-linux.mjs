#!/usr/bin/env node
/**
 * Linux CI in Docker (run 2, task 3). For each Node version (default 22, 24
 * and 26) a fresh `node:<version>` container installs and runs typecheck, lint,
 * test, build and check:publish, against real Redis and Postgres containers
 * on a private docker network. Versions run one after the other.
 *
 * The containers get the working tree (git-tracked files plus untracked files
 * that are not ignored), copied from a read-only bind mount, so uncommitted
 * changes are tested and nothing in the repo is modified. The network, Redis
 * and Postgres are removed afterwards; the pnpm store volume
 * (`trpc-mcp-ci-pnpm-store`) is kept as a download cache.
 *
 * Usage: pnpm ci:linux [--node 22,24,26] [--keep]
 *   --node   comma-separated Node major versions (default "22,24,26"; engines is >=22)
 *   --keep   keep the network, Redis and Postgres after the run
 * Needs: docker. Logs: printed paths under the OS temp directory.
 */

import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, existsSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dirname, "..");
const { values } = parseArgs({
  options: {
    node: { type: "string", default: "22,24,26" },
    keep: { type: "boolean", default: false },
  },
});
const nodeVersions = values.node
  .split(",")
  .map((v) => v.trim())
  .filter(Boolean);

const STORE_VOLUME = "trpc-mcp-ci-pnpm-store";
const id = `trpc-mcp-ci-${Date.now().toString(36)}`;
const network = id;
const redisName = `${id}-redis`;
const postgresName = `${id}-postgres`;
// Throwaway credentials for a container that lives for one run.
const pg = { user: "trpcmcp", password: "trpcmcp-ci-only", db: "trpcmcp" };

function docker(args, { allowFail = false } = {}) {
  const r = spawnSync("docker", args, { encoding: "utf8" });
  if (r.status !== 0 && !allowFail) {
    throw new Error(`docker ${args.join(" ")} failed:\n${r.stderr || r.stdout}`);
  }
  return { ok: r.status === 0, out: (r.stdout ?? "").trim() };
}

async function waitFor(what, check, timeoutMs = 90_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`${what} did not become ready within ${timeoutMs / 1000}s`);
}

/** git-tracked plus untracked, non-ignored files that exist (deleted ones are skipped). */
function workingTreeFiles() {
  const r = spawnSync("git", ["ls-files", "-z", "--cached", "--others", "--exclude-standard"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) throw new Error(`git ls-files failed: ${r.stderr}`);
  return r.stdout.split("\0").filter((f) => f !== "" && existsSync(join(root, f)));
}

function gitDescribe() {
  const head = spawnSync("git", ["rev-parse", "--short", "HEAD"], { cwd: root, encoding: "utf8" });
  const dirty = spawnSync("git", ["status", "--porcelain"], { cwd: root, encoding: "utf8" });
  return `${head.stdout.trim()}${dirty.stdout.trim() === "" ? "" : " + uncommitted changes"}`;
}

// Runs inside the container. Every step runs even if an earlier one failed
// (except install), and reports "STEP <name> <exit code> <seconds>".
const RUN_SH = [
  "#!/usr/bin/env bash",
  "set -uo pipefail",
  "mkdir -p /work",
  "tar -C /src --null -T /ci/files.lst -cf - | tar -C /work -xf -",
  "cd /work",
  `PNPM_VERSION=$(node -p "require('./package.json').packageManager.split('@')[1]")`,
  'npm install -g "pnpm@${PNPM_VERSION}" --silent --no-fund --no-audit || { echo "STEP pnpm-setup 1 0"; exit 1; }',
  'echo "env: node $(node -v), pnpm $(pnpm -v), $(uname -sm), $(nproc) cpus"',
  "step() {",
  '  local name="$1"; shift',
  '  local start=$SECONDS; echo "=== $name: $*"',
  '  "$@"; local code=$?',
  '  echo "STEP $name $code $((SECONDS - start))"',
  "  return $code",
  "}",
  "step install pnpm install --frozen-lockfile --store-dir /pnpm-store || exit 1",
  "step typecheck pnpm typecheck",
  "step lint pnpm lint",
  "step test pnpm test",
  "step build pnpm build",
  "step check:publish pnpm check:publish",
  "exit 0",
  "",
].join("\n");

function runContainer(version, ciDir, logFile) {
  const args = [
    "run",
    "--rm",
    "--name",
    `${id}-node${version}`,
    "--network",
    network,
    "--mount",
    `type=bind,source=${root},target=/src,readonly`,
    "--mount",
    `type=bind,source=${ciDir},target=/ci,readonly`,
    "--mount",
    `type=volume,source=${STORE_VOLUME},target=/pnpm-store`,
    "-e",
    "CI=true",
    "-e",
    `REDIS_URL=redis://${redisName}:6379`,
    "-e",
    `DATABASE_URL=postgres://${pg.user}:${pg.password}@${postgresName}:5432/${pg.db}`,
    "-e",
    "TURBO_TELEMETRY_DISABLED=1",
    "-e",
    "NEXT_TELEMETRY_DISABLED=1",
    "-e",
    "DO_NOT_TRACK=1",
    "-e",
    "NO_COLOR=1",
    `node:${version}`,
    "bash",
    "/ci/run.sh",
  ];
  const log = createWriteStream(logFile);
  return new Promise((resolvePromise) => {
    const child = spawn("docker", args, { stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    const onData = (chunk) => {
      const text = chunk.toString();
      output += text;
      log.write(text);
      // Live progress: step boundaries and failures only (the full log is on disk).
      for (const line of text.split("\n")) {
        if (/^(=== |STEP |env: )|ERR!|ERROR|FAIL/.test(line))
          process.stdout.write(`[node ${version}] ${line}\n`);
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("close", (code) => {
      log.end();
      resolvePromise({ code, output });
    });
  });
}

function summarize(version, rawOutput) {
  // turbo and vitest color their output even with CI=true.
  // eslint-disable-next-line no-control-regex
  const output = rawOutput.replace(/\x1b\[[0-9;]*m/g, "");
  const steps = [...output.matchAll(/^STEP (\S+) (\d+) (\d+)/gm)].map((m) => ({
    name: m[1],
    code: Number(m[2]),
    seconds: Number(m[3]),
  }));
  // Per-package vitest totals, e.g. "@trpc-mcp/core:test:       Tests  109 passed (109)".
  const tests = [...output.matchAll(/^(\S+?):test:\s+Tests\s+(.+?)\s*$/gm)].map(
    (m) => `${m[1]}: ${m[2]}`,
  );
  const env = output.match(/^env: (.*)$/m)?.[1] ?? `node:${version}`;
  return { version, env, steps, tests };
}

const results = [];
const ciDir = mkdtempSync(join(tmpdir(), "trpc-mcp-ci-"));
let started = false;

function cleanup() {
  if (!started || values.keep) return;
  docker(["rm", "-f", redisName, postgresName], { allowFail: true });
  docker(["network", "rm", network], { allowFail: true });
}
process.on("SIGINT", () => {
  cleanup();
  process.exit(130);
});

try {
  docker(["version", "--format", "{{.Server.Version}}"]);
  const files = workingTreeFiles();
  writeFileSync(join(ciDir, "files.lst"), `${files.join("\0")}\0`);
  writeFileSync(join(ciDir, "run.sh"), RUN_SH);
  const source = gitDescribe();
  process.stdout.write(`ci:linux ${id}: ${files.length} files from ${source}; logs in ${ciDir}\n`);

  started = true;
  docker(["network", "create", network]);
  docker(["run", "-d", "--name", redisName, "--network", network, "redis:8-alpine"]);
  docker([
    "run",
    "-d",
    "--name",
    postgresName,
    "--network",
    network,
    "-e",
    `POSTGRES_USER=${pg.user}`,
    "-e",
    `POSTGRES_PASSWORD=${pg.password}`,
    "-e",
    `POSTGRES_DB=${pg.db}`,
    "postgres:17-alpine",
  ]);
  await waitFor(
    "Redis",
    () => docker(["exec", redisName, "redis-cli", "ping"], { allowFail: true }).out === "PONG",
  );
  // TCP check: during initdb the temporary server listens on the socket only.
  await waitFor(
    "Postgres",
    () =>
      docker(
        [
          "exec",
          "-e",
          `PGPASSWORD=${pg.password}`,
          postgresName,
          "psql",
          "-h",
          "127.0.0.1",
          "-U",
          pg.user,
          "-d",
          pg.db,
          "-tAc",
          "select 1",
        ],
        { allowFail: true },
      ).out === "1",
  );
  process.stdout.write(
    `services up: ${redisName} (redis:8-alpine), ${postgresName} (postgres:17-alpine)\n`,
  );

  for (const version of nodeVersions) {
    const logFile = join(ciDir, `node${version}.log`);
    process.stdout.write(`\n--- node:${version} (log: ${logFile})\n`);
    const { code, output } = await runContainer(version, ciDir, logFile);
    results.push({ ...summarize(version, output), exit: code, logFile });
  }
} finally {
  cleanup();
}

let failed = false;
process.stdout.write("\n## ci:linux summary\n");
for (const r of results) {
  process.stdout.write(
    `\n### node:${r.version} (${r.env})\n\n| Step | Result | Time |\n|---|---|---|\n`,
  );
  for (const s of r.steps) {
    if (s.code !== 0) failed = true;
    process.stdout.write(
      `| ${s.name} | ${s.code === 0 ? "pass" : `FAIL (exit ${s.code})`} | ${s.seconds}s |\n`,
    );
  }
  const expected = ["install", "typecheck", "lint", "test", "build", "check:publish"];
  const missing = expected.filter((name) => !r.steps.some((s) => s.name === name));
  if (missing.length > 0) {
    failed = true;
    process.stdout.write(`| ${missing.join(", ")} | not run (container exit ${r.exit}) | |\n`);
  }
  if (r.tests.length > 0)
    process.stdout.write(`\nTests:\n${r.tests.map((t) => `- ${t}`).join("\n")}\n`);
  process.stdout.write(`\nLog: ${r.logFile}\n`);
}
process.exitCode = failed || results.length !== nodeVersions.length ? 1 : 0;
