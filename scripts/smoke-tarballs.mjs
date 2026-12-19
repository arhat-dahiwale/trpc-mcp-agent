#!/usr/bin/env node
/**
 * Tarball smoke test (run 2, task 4). Builds and packs the five published
 * packages, installs ONLY those tarballs, their (non-optional) peer
 * dependencies and `ioredis` (the Redis client the README uses) into a new
 * empty project in the OS temp directory, outside the repo, and runs the
 * README against them:
 *
 *   1. the quickstart (router.ts + mcp-server.ts) over stdio, with a 2025-era
 *      and a 2026-07-28 client
 *   2. the HTTP handler snippet, driven by the MCP SDK client
 *   3. the AI SDK snippet, with a mock model (no API key; needs Node 22+)
 *   4. a durable task over stdio with RedisTaskStore + BullMqTaskExecutor
 *      against real Redis, including a second user who must not see it
 *   5. `withTracing` from the otel tarball around a registry (no OTel SDK)
 *
 * The README code blocks are read from README.md at run time and type-checked
 * against the tarballs, so a README change that does not match the packages
 * fails here. The harness adds only test tooling (MCP client, tsx,
 * typescript, @types/node).
 *
 * Usage: pnpm smoke:tarballs [--keep]
 * Needs: network access to the npm registry, Redis at REDIS_URL
 * (default redis://127.0.0.1:6399).
 */

import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createConnection } from "node:net";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";

const root = resolve(import.meta.dirname, "..");
const { values } = parseArgs({ options: { keep: { type: "boolean", default: false } } });
const PACKAGES = ["core", "mcp", "ai-sdk", "otel", "tasks-bullmq"];
const REDIS_URL = process.env.REDIS_URL ?? "redis://127.0.0.1:6399";
const nodeMajor = Number(process.versions.node.split(".")[0]);

const results = [];
function record(name, ok, detail = "") {
  results.push({ name, status: ok === null ? "skipped" : ok ? "pass" : "FAIL", detail });
  process.stdout.write(
    `${ok === null ? "SKIP" : ok ? "ok  " : "FAIL"} ${name}${detail ? `: ${detail}` : ""}\n`,
  );
}

function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
    ...opts,
    env: { ...process.env, CI: "true", ...(opts.env ?? {}) },
  });
  return { ok: r.status === 0, out: `${r.stdout ?? ""}${r.stderr ?? ""}`, error: r.error };
}

/** pnpm without a shell: the CLI that launched this script, else `pnpm` on PATH. */
function pnpm(args, opts) {
  const launcher = process.env.npm_execpath;
  if (launcher !== undefined && /pnpm/i.test(launcher)) {
    return /\.[cm]?js$/.test(launcher)
      ? run(process.execPath, [launcher, ...args], opts)
      : run(launcher, args, opts);
  }
  // Windows resolves pnpm.cmd only through a shell; quote nothing exotic.
  return process.platform === "win32"
    ? run([`pnpm`, ...args].join(" "), [], { ...opts, shell: true })
    : run("pnpm", args, opts);
}

function tail(text, lines = 40) {
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}

function redisReachable(url) {
  const { hostname, port } = new URL(url);
  return new Promise((resolvePromise) => {
    const socket = createConnection({ host: hostname, port: Number(port || 6379) });
    socket.setTimeout(1500);
    socket.once("connect", () => {
      socket.destroy();
      resolvePromise(true);
    });
    socket.once("timeout", () => {
      socket.destroy();
      resolvePromise(false);
    });
    socket.once("error", () => resolvePromise(false));
  });
}

/** Fenced code blocks with the heading they appear under. */
function readmeBlocks(markdown) {
  const blocks = [];
  let heading = "";
  let lang = "";
  let buffer;
  for (const line of markdown.split(/\r?\n/)) {
    if (buffer === undefined) {
      const h = /^#{1,6}\s+(.*)$/.exec(line);
      if (h) heading = h[1].trim();
      const fence = /^```(\w*)\s*$/.exec(line);
      if (fence) {
        lang = fence[1];
        buffer = [];
      }
    } else if (/^```\s*$/.test(line)) {
      blocks.push({ heading, lang, code: buffer.join("\n") });
      buffer = undefined;
    } else {
      buffer.push(line);
    }
  }
  return blocks;
}

/** "@scope/name/sub" -> "@scope/name", "ai/test" -> "ai", "zod@4" -> "zod"; relative and node: -> undefined. */
function packageOf(specifier) {
  if (specifier.startsWith(".") || specifier.startsWith("node:")) return undefined;
  const parts = specifier.split("/");
  const name = specifier.startsWith("@") ? `${parts[0]}/${parts[1] ?? ""}` : parts[0];
  const at = name.indexOf("@", 1);
  return at === -1 ? name : name.slice(0, at);
}

function importedPackages(code) {
  const found = new Set();
  for (const m of code.matchAll(/\bfrom\s+["']([^"']+)["']|\bimport\s+["']([^"']+)["']/g)) {
    const name = packageOf(m[1] ?? m[2]);
    if (name !== undefined) found.add(name);
  }
  return found;
}

const work = mkdtempSync(join(tmpdir(), "trpc-mcp-smoke-"));
const tarballDir = join(work, "tarballs");
const project = join(work, "project");
mkdirSync(tarballDir);
mkdirSync(join(project, "harness"), { recursive: true });
process.stdout.write(`smoke:tarballs: working in ${work} (outside the repo)\n`);

try {
  // 1. Build and pack.
  const build = pnpm(
    ["exec", "turbo", "run", "build", ...PACKAGES.flatMap((p) => ["--filter", `@trpc-mcp/${p}`])],
    { cwd: root },
  );
  record("build the five packages", build.ok, build.ok ? "" : tail(build.out));
  if (!build.ok) throw new Error("build failed");

  const packed = {};
  const peers = {};
  for (const dir of PACKAGES) {
    const pkgDir = join(root, "packages", dir);
    const manifest = JSON.parse(readFileSync(join(pkgDir, "package.json"), "utf8"));
    const pack = pnpm(["pack", "--pack-destination", tarballDir], { cwd: pkgDir });
    const file = `${manifest.name.replace("@", "").replace("/", "-")}-${manifest.version}.tgz`;
    if (!pack.ok || !existsSync(join(tarballDir, file))) {
      record(`pack ${manifest.name}`, false, tail(pack.out, 10));
      throw new Error("pack failed");
    }
    // Relative names only: GNU tar on Windows reads "C:" as a remote host.
    const list = run("tar", ["-tzf", file], { cwd: tarballDir });
    const entries = new Set(list.out.split(/\r?\n/).map((l) => l.trim()));
    const required = [
      "package.json",
      "README.md",
      "LICENSE",
      "dist/index.js",
      "dist/index.cjs",
      "dist/index.d.ts",
    ];
    const missing = required.filter((f) => !entries.has(`package/${f}`));
    const packedManifest = run("tar", ["-xzOf", file, "package/package.json"], { cwd: tarballDir });
    const leftover = /workspace:/.test(packedManifest.out);
    record(
      `pack ${manifest.name}@${manifest.version}`,
      list.ok && missing.length === 0 && !leftover,
      [
        missing.length > 0 ? `missing ${missing.join(", ")}` : "",
        leftover ? "workspace: specifier left" : "",
      ]
        .filter(Boolean)
        .join("; ") || file,
    );
    packed[manifest.name] = file;
    const optional = manifest.peerDependenciesMeta ?? {};
    for (const [peer, range] of Object.entries(manifest.peerDependencies ?? {})) {
      if (optional[peer]?.optional !== true) peers[peer] = range;
    }
  }

  // 2. README blocks and the README's own install lines.
  const readme = readFileSync(join(root, "README.md"), "utf8");
  const blocks = readmeBlocks(readme);
  const ts = blocks.filter((b) => b.lang === "ts");
  const find = (label, predicate) => {
    const block = ts.find(predicate);
    if (block === undefined) record(`README block: ${label}`, false, "not found");
    return block?.code;
  };
  const snippets = {
    router: find("router.ts", (b) => b.code.startsWith("// router.ts")),
    server: find("mcp-server.ts", (b) => b.code.startsWith("// mcp-server.ts")),
    http: find("HTTP handler", (b) => b.heading.startsWith("HTTP")),
    ai: find("AI SDK", (b) => b.heading === "Vercel AI SDK"),
    taskProcedure: find(
      "durable task procedure",
      (b) => b.heading === "Durable tasks" && /^\s*\w+: t\.procedure/.test(b.code),
    ),
    taskSetup: find(
      "durable task setup",
      (b) => b.heading === "Durable tasks" && b.code.includes("RedisTaskStore"),
    ),
  };
  if (Object.values(snippets).some((s) => s === undefined))
    throw new Error("README blocks missing");

  const installed = new Set();
  for (const b of blocks.filter((x) => x.lang === "bash" || x.lang === "sh")) {
    for (const line of b.code.split("\n")) {
      const m = /^\s*pnpm add\s+(.*)$/.exec(line.replace(/\s+#.*$/, ""));
      if (m) {
        for (const token of m[1].split(/\s+/)) {
          if (token !== "" && !token.startsWith("-")) installed.add(packageOf(token) ?? token);
        }
      }
    }
  }
  const imported = new Set(Object.values(snippets).flatMap((code) => [...importedPackages(code)]));
  const notInstalled = [...imported].filter((p) => !installed.has(p));
  record(
    "README install lines cover every package the README snippets import",
    notInstalled.length === 0,
    notInstalled.length === 0
      ? [...installed].join(" ")
      : `imported but never installed: ${notInstalled.join(", ")}`,
  );

  // 3. The clean project: tarballs, their peers, ioredis, harness tooling.
  const repoMcp = JSON.parse(readFileSync(join(root, "packages", "mcp", "package.json"), "utf8"));
  const repoQuickstart = JSON.parse(
    readFileSync(join(root, "examples", "quickstart", "package.json"), "utf8"),
  );
  const repoHono = JSON.parse(
    readFileSync(join(root, "examples", "http-hono", "package.json"), "utf8"),
  );
  const fileSpec = (name) => `file:../tarballs/${packed[name]}`;
  const dependencies = Object.fromEntries([
    ...Object.keys(packed).map((name) => [name, fileSpec(name)]),
    ...Object.entries(peers),
    ["ioredis", "^5.0.0"],
  ]);
  writeFileSync(
    join(project, "package.json"),
    `${JSON.stringify(
      {
        name: "trpc-mcp-smoke",
        private: true,
        type: "module",
        dependencies,
        devDependencies: {
          "@modelcontextprotocol/client": repoMcp.devDependencies["@modelcontextprotocol/client"],
          "@types/node": repoQuickstart.devDependencies["@types/node"],
          tsx: repoHono.devDependencies.tsx,
          typescript: repoQuickstart.devDependencies.typescript,
        },
      },
      null,
      2,
    )}\n`,
  );
  // The tarballs depend on "@trpc-mcp/core": "0.1.0", which is not on npm yet.
  writeFileSync(
    join(project, "pnpm-workspace.yaml"),
    [
      "overrides:",
      ...Object.keys(packed).map((name) => `  "${name}": "${fileSpec(name)}"`),
      "allowBuilds:",
      "  esbuild: true",
      "  msgpackr-extract: true",
      "",
    ].join("\n"),
  );
  writeFileSync(
    join(project, "tsconfig.json"),
    `${JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          noEmit: true,
          skipLibCheck: true,
          types: ["node"],
        },
        include: ["*.ts", "harness/*.ts"],
      },
      null,
      2,
    )}\n`,
  );

  // README files, verbatim or with a prelude for the names they leave open.
  writeFileSync(join(project, "router.ts"), `${snippets.router}\n`);
  writeFileSync(join(project, "mcp-server.ts"), `${snippets.server}\n`);
  writeFileSync(
    join(project, "http-snippet.ts"),
    `import { appRouter } from "./router";\n${snippets.http}\nexport { handler };\n`,
  );
  writeFileSync(
    join(project, "ai-snippet.ts"),
    `import { appRouter } from "./router";\nimport { model } from "./harness/mock-model";\nconst userId: string | null = "u1";\n${snippets.ai}\nexport { result };\n`,
  );
  writeFileSync(
    join(project, "task-procedure.ts"),
    [
      'import { initTRPC } from "@trpc/server";',
      'import { z } from "zod";',
      'import type { McpMeta } from "@trpc-mcp/core";',
      "export interface Ctx { user: { id: string } | null }",
      "const t = initTRPC.context<Ctx>().meta<McpMeta>().create();",
      "export const router = t.router({",
      snippets.taskProcedure,
      "});",
      "",
    ].join("\n"),
  );
  // Type-checked only: names the README leaves to the reader are declared.
  writeFileSync(
    join(project, "task-setup.ts"),
    [
      'import type { TransportInfo } from "@trpc-mcp/core";',
      'import { router, type Ctx } from "./task-procedure";',
      "declare const name: string;",
      "declare const version: string;",
      "declare function createContext(info: TransportInfo): Promise<Ctx>;",
      "declare function loadUserContext(id: string): Promise<Ctx>;",
      snippets.taskSetup,
      "",
    ].join("\n"),
  );
  writeHarness(project);

  // 4. Install.
  const install = pnpm(["install", "--no-frozen-lockfile"], { cwd: project });
  record(
    "install tarballs + peers in a clean project",
    install.ok,
    install.ok ? Object.keys(dependencies).join(" ") : tail(install.out),
  );
  if (!install.ok) throw new Error("install failed");
  const versions = pnpm(["list", "--depth", "0", "--json"], { cwd: project });
  try {
    const [entry] = JSON.parse(versions.out.slice(versions.out.indexOf("[")));
    const all = { ...entry.dependencies, ...entry.devDependencies };
    process.stdout.write(
      `resolved: ${Object.entries(all)
        .map(([n, v]) => `${n}@${v.version}`)
        .join(", ")}\n`,
    );
  } catch {
    // informational only
  }

  // 5. Type-check every README snippet and the harness against the tarballs.
  const tsc = run(
    process.execPath,
    [join(project, "node_modules", "typescript", "bin", "tsc"), "-p", "tsconfig.json"],
    { cwd: project },
  );
  record("README snippets type-check against the tarballs", tsc.ok, tsc.ok ? "" : tail(tsc.out));

  // 6. Run.
  const tsx = (file, env = {}) =>
    run(process.execPath, ["--import", "tsx", file], { cwd: project, env, timeout: 120_000 });
  const stdio = tsx("harness/check-stdio.ts");
  record(
    "quickstart over stdio (2025-era and 2026-07-28 clients)",
    stdio.ok,
    tail(stdio.out, stdio.ok ? 4 : 40),
  );
  const http = tsx("harness/check-http.ts");
  record(
    "HTTP handler snippet through the MCP SDK client",
    http.ok,
    tail(http.out, http.ok ? 4 : 40),
  );
  const otel = tsx("harness/check-otel.ts");
  record("otel withTracing around a tarball registry", otel.ok, tail(otel.out, otel.ok ? 2 : 40));
  if (nodeMajor >= 22) {
    const ai = tsx("harness/check-ai.ts");
    record("AI SDK snippet with a mock model", ai.ok, tail(ai.out, ai.ok ? 3 : 40));
  } else {
    record(
      "AI SDK snippet with a mock model",
      null,
      `ai 7 requires Node 22+ (running ${process.versions.node})`,
    );
  }
  if (await redisReachable(REDIS_URL)) {
    const tasks = tsx("harness/check-tasks.ts", {
      REDIS_URL,
      SMOKE_PREFIX: `smoke-${Date.now().toString(36)}`,
    });
    record(
      "durable task over stdio (RedisTaskStore + BullMqTaskExecutor)",
      tasks.ok,
      tail(tasks.out, tasks.ok ? 4 : 40),
    );
  } else {
    record(
      "durable task over stdio (RedisTaskStore + BullMqTaskExecutor)",
      false,
      `Redis not reachable at ${REDIS_URL}`,
    );
  }
} catch (error) {
  if (!results.some((r) => r.status === "FAIL")) record("smoke run", false, String(error));
} finally {
  if (values.keep) process.stdout.write(`kept: ${work}\n`);
  else rmSync(work, { recursive: true, force: true, maxRetries: 3 });
}

const failed = results.filter((r) => r.status === "FAIL");
process.stdout.write(
  `\n## smoke:tarballs summary (node ${process.versions.node})\n\n| Check | Result |\n|---|---|\n${results
    .map((r) => `| ${r.name} | ${r.status} |`)
    .join("\n")}\n`,
);
process.exitCode = failed.length === 0 ? 0 : 1;

/** Drivers and fixtures. They import only what the clean project installed. */
function writeHarness(dir) {
  const h = (name, lines) => writeFileSync(join(dir, "harness", name), `${lines.join("\n")}\n`);
  h("assert.ts", [
    "export function check(condition: unknown, message: string): asserts condition {",
    "  if (!condition) throw new Error(message);",
    "}",
    "export function textOf(result: unknown): string {",
    "  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];",
    '  return content.find((c) => c.type === "text")?.text ?? "";',
    "}",
  ]);
  h("check-stdio.ts", [
    'import { Client } from "@modelcontextprotocol/client";',
    'import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";',
    'import { check, textOf } from "./assert";',
    'for (const pin of [undefined, "2026-07-28"] as const) {',
    '  const client = new Client({ name: "smoke", version: "0" }, pin ? { versionNegotiation: { mode: { pin } } } : {});',
    "  await client.connect(",
    "    new StdioClientTransport({",
    "      command: process.execPath,",
    '      args: ["--import", "tsx", "mcp-server.ts"],',
    '      env: { ...process.env, USER_ID: "u1" } as Record<string, string>,',
    "    }),",
    "  );",
    "  try {",
    "    const { tools } = await client.listTools();",
    '    check(tools.some((t) => t.name === "searchNotes"), `searchNotes not listed: ${tools.map((t) => t.name)}`);',
    '    const result = await client.callTool({ name: "searchNotes", arguments: { query: "pricing" } });',
    '    check(textOf(result) === JSON.stringify([{ id: "1", title: "Result for pricing" }]), `unexpected result ${textOf(result)}`);',
    '    const bad = await client.callTool({ name: "searchNotes", arguments: { query: "" } });',
    '    check(bad.isError === true && JSON.parse(textOf(bad)).code === "BAD_REQUEST", "empty query must be BAD_REQUEST");',
    '    console.log(`stdio ${pin ?? "default"} client: era=${client.getProtocolEra()}, ${tools.length} tool(s), call ok, validation ok`);',
    "  } finally {",
    "    await client.close();",
    "  }",
    "}",
  ]);
  h("check-http.ts", [
    'import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";',
    'import { handler } from "../http-snippet";',
    'import { check, textOf } from "./assert";',
    'for (const pin of [undefined, "2026-07-28"] as const) {',
    '  const client = new Client({ name: "smoke", version: "0" }, pin ? { versionNegotiation: { mode: { pin } } } : {});',
    "  await client.connect(",
    '    new StreamableHTTPClientTransport(new URL("http://smoke.test/mcp"), {',
    "      fetch: (url, init) => handler(new Request(url, init)),",
    '      requestInit: { headers: { authorization: "Bearer ok" } },',
    "    }),",
    "  );",
    "  try {",
    '    const result = await client.callTool({ name: "searchNotes", arguments: { query: "http" } });',
    '    check(textOf(result) === JSON.stringify([{ id: "1", title: "Result for http" }]), `unexpected result ${textOf(result)}`);',
    '    console.log(`http ${pin ?? "default"} client: era=${client.getProtocolEra()}, call ok`);',
    "  } finally {",
    "    await client.close();",
    "  }",
    "}",
    'const get = await handler(new Request("http://smoke.test/mcp", { method: "GET" }));',
    "check(get.status === 405, `GET must be 405, got ${get.status}`);",
    'console.log("http GET: 405 as documented");',
  ]);
  h("mock-model.ts", [
    'import { simulateReadableStream } from "ai";',
    'import { MockLanguageModelV4 } from "ai/test";',
    "/** Calls searchNotes once, then stops: enough to run the README's streamText. */",
    "export const model = new MockLanguageModelV4({",
    "  doStream: async () => ({",
    "    stream: simulateReadableStream({",
    "      chunks: [",
    '        { type: "stream-start" as const, warnings: [] },',
    '        { type: "tool-call" as const, toolCallId: "call-1", toolName: "searchNotes", input: JSON.stringify({ query: "pricing" }) },',
    "        {",
    '          type: "finish" as const,',
    '          finishReason: { unified: "tool-calls" as const, raw: "tool-calls" },',
    "          usage: {",
    "            inputTokens: { total: 5, noCache: 5, cacheRead: 0, cacheWrite: 0 },",
    "            outputTokens: { total: 2, text: 2, reasoning: 0 },",
    "          },",
    "        },",
    "      ],",
    "    }),",
    "  }),",
    "});",
  ]);
  h("check-ai.ts", [
    'import { result } from "../ai-snippet";',
    'import { check } from "./assert";',
    "await result.consumeStream();",
    "const toolResults = await result.toolResults;",
    "const first = toolResults[0] as { toolName?: string; output?: unknown } | undefined;",
    'check(first?.toolName === "searchNotes", `tool not called: ${JSON.stringify(toolResults)}`);',
    'check(JSON.stringify(first.output) === JSON.stringify([{ id: "1", title: "Result for pricing" }]), `unexpected output ${JSON.stringify(first.output)}`);',
    'console.log("ai sdk: streamText ran searchNotes through the tarball toolset");',
  ]);
  h("check-otel.ts", [
    'import { createToolRegistry } from "@trpc-mcp/core";',
    'import { withTracing } from "@trpc-mcp/otel";',
    'import { appRouter } from "../router";',
    'import { check } from "./assert";',
    "// No SDK registered: @opentelemetry/api is a no-op, the call must still work.",
    "const registry = withTracing(createToolRegistry({ router: appRouter, createContext: () => ({ userId: null }) }));",
    'const result = await registry.call("searchNotes", { query: "otel" }, { userId: null });',
    'check(result.ok && JSON.stringify(result.data) === JSON.stringify([{ id: "1", title: "Result for otel" }]), "traced call failed");',
    'console.log("otel: withTracing(registry) call ok without an SDK");',
  ]);
  h("tasks-server.ts", [
    "// A durable-task MCP server over stdio, wired the way the README shows.",
    'import IORedis from "ioredis";',
    'import { initTRPC, TRPCError } from "@trpc/server";',
    'import { z } from "zod";',
    'import { createTaskRunner, createToolRegistry, startTaskReconciler, type McpMeta } from "@trpc-mcp/core";',
    'import { serveStdio } from "@trpc-mcp/mcp";',
    'import { BullMqTaskExecutor, RedisTaskStore } from "@trpc-mcp/tasks-bullmq";',
    "interface Ctx { user: { id: string } | null }",
    "const t = initTRPC.context<Ctx>().meta<McpMeta>().create();",
    "const router = t.router({",
    "  generate: t.procedure",
    '    .meta({ mcp: { expose: true, description: "Generate a report", task: "optional" } })',
    "    .input(z.object({ from: z.string(), to: z.string() }))",
    "    .mutation(async ({ input, ctx }) => {",
    '      if (ctx.user === null) throw new TRPCError({ code: "UNAUTHORIZED" });',
    "      await new Promise((r) => setTimeout(r, 300));",
    "      return { report: `${input.from}..${input.to}`, by: ctx.user.id };",
    "    }),",
    "});",
    "const prefix = process.env.SMOKE_PREFIX as string;",
    "const redis = new IORedis(process.env.REDIS_URL as string, { maxRetriesPerRequest: null });",
    "const store = new RedisTaskStore({ redis, prefix: `${prefix}:tasks:` });",
    "const executor = new BullMqTaskExecutor({ connection: redis, queueName: `${prefix}-queue` });",
    "const createContext = async (): Promise<Ctx> => ({ user: process.env.MCP_USER ? { id: process.env.MCP_USER } : null });",
    "startTaskReconciler({ store, executor });",
    "await executor.start(",
    "  createTaskRunner({",
    "    store,",
    "    registry: createToolRegistry({ router, createContext }),",
    "    createTaskContext: (principal) => ({ user: { id: principal.id } }),",
    "  }),",
    ");",
    "await serveStdio({",
    '  router, name: "smoke-tasks", version: "1.0.0", createContext,',
    "  tasks: { store, executor, principal: (ctx) => (ctx.user ? { id: ctx.user.id } : undefined), pollIntervalMs: 100 },",
    "});",
  ]);
  h("check-tasks.ts", [
    'import IORedis from "ioredis";',
    'import { Client } from "@modelcontextprotocol/client";',
    'import { TasksClientExtension } from "@modelcontextprotocol/client/ext/tasks";',
    'import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";',
    'import { check, textOf } from "./assert";',
    "const prefix = process.env.SMOKE_PREFIX as string;",
    "async function connect(user: string, withTasks = true) {",
    "  const tasks = new TasksClientExtension();",
    "  const client = new Client(",
    '    { name: "smoke", version: "0" },',
    '    withTasks ? { versionNegotiation: { mode: { pin: "2026-07-28" } }, extensions: [tasks] } : {},',
    "  );",
    "  await client.connect(",
    "    new StdioClientTransport({",
    "      command: process.execPath,",
    '      args: ["--import", "tsx", "harness/tasks-server.ts"],',
    "      env: { ...process.env, MCP_USER: user } as Record<string, string>,",
    "    }),",
    "  );",
    "  return { client, tasks };",
    "}",
    'const alice = await connect("alice");',
    'const bob = await connect("bob");',
    'const legacy = await connect("carol", false);',
    "try {",
    '  const outcome = await alice.tasks.callTool({ name: "generate", arguments: { from: "2026-01-01", to: "2026-01-31" } });',
    '  check(outcome.kind === "task", `expected a task, got ${outcome.kind}`);',
    "  const taskId = outcome.task.taskId;",
    "  const foreign = await bob.tasks.get(taskId).then(() => undefined, (error: { code?: number }) => error.code);",
    "  check(foreign === -32602, `another user must get -32602 for the task, got ${foreign}`);",
    "  const done = await alice.tasks.waitFor(taskId, { pollIntervalMs: 100 });",
    '  check(done.status === "completed", `task ended ${done.status}`);',
    "  const data = JSON.parse(textOf((done as unknown as { result: unknown }).result));",
    '  check(data.report === "2026-01-01..2026-01-31" && data.by === "alice", `unexpected task result ${JSON.stringify(data)}`);',
    '  const direct = await legacy.client.callTool({ name: "generate", arguments: { from: "a", to: "b" } });',
    '  check(JSON.parse(textOf(direct)).by === "carol", "a client without the extension must get a normal result");',
    "  console.log(`durable task ${taskId}: completed via BullMQ worker; foreign user got -32602; 2025-era client got a direct result`);",
    "} finally {",
    "  await Promise.all([alice.client.close(), bob.client.close(), legacy.client.close()]);",
    "  const redis = new IORedis(process.env.REDIS_URL as string);",
    "  for (const match of [`${prefix}:*`, `bull:${prefix}-queue:*`]) {",
    "    for await (const keys of redis.scanStream({ match, count: 500 })) {",
    "      if ((keys as string[]).length > 0) await redis.unlink(...(keys as string[]));",
    "    }",
    "  }",
    "  await redis.quit();",
    "}",
  ]);
}
