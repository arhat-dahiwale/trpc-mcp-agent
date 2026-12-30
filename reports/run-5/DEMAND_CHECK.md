# Demand check (run 5, task 3)

Done unattended on 2026-12-29. Nothing was posted anywhere; the two drafts at the end are for the owner to send or not.

> **Competitors exist for durable MCP tasks, not for the tRPC combination.** Two TypeScript libraries already make MCP Tasks durable:
> - [`@upstash/mcp-toolkit`](https://upstash.com/docs/redis/sdks/agentkit/mcp-tasks): 0.3.1, 701 downloads in the last month, Upstash Redis with QStash or Workflow;
> - [`mcp-durable-tasks`](https://www.npmjs.com/package/mcp-durable-tasks): 0.6.1, 1,008 downloads, task state in a write-ahead log or SQLite.
>
> Python's FastMCP is building the same ([fastmcp-tasks on Docket/Redis](https://gofastmcp.com/development/v4-notes/background-tasks)). None of them is tied to tRPC. The dominant tRPC package, `trpc-to-mcp` (16,622 downloads in the last month), has no task support. **Durable tasks are therefore not unique to this project; durable tasks for tRPC procedures, with tRPC middleware, policy and a BullMQ worker, are.**

## Verdict

- **The general problem is real and well documented.** MCP clients time out long tool calls, typically after 60 seconds, and lose the result. Microsoft, Upstash, the MCP SDK and Anthropic have all shipped or documented a fix. Anthropic made MCP Tasks generally available in Claude and Claude Code on 2026-11-24, so there are now clients that use a task handle.
- **Demand from tRPC users specifically is unproven.** I found no public request from a tRPC user for durable tasks, long-running tool calls or job results over MCP:
  - not in `trpc/trpc` issues;
  - not in the TypeScript SDK's issues that mention tRPC;
  - not in `trpc-to-mcp`, whose 25 issues and PRs are all the maintainer's PRs, and which has never had an issue filed although issues are enabled.
- **The closest evidence is indirect.** Apps that already put their tRPC routers behind MCP build their own workarounds. [Nixploy](https://github.com/bablilayoub/nixploy/blob/main/docs/mcp.md) hand-wrote a `deploy_and_wait` tool that waits at most 55 seconds and tells the agent to call it again with the same deployment id instead of deploying again.
- **The base adapter has demand.** `trpc-to-mcp` has 16,622 downloads in the last month, and several products expose tRPC procedures over MCP: Homarr, Kilo, ZeroPath, EasyPanel, UseHourly and Nixploy.
- **Recommendation:** release 0.1.0 as a tRPC-to-MCP adapter whose extras are policy, error sanitization and typed tool names, with durable tasks labelled experimental, as the README already does. Do not market durable tasks as new. Use the two drafts below to find out whether tRPC users hit the disconnect problem before investing more in `@trpc-mcp/tasks-bullmq`. A weak answer would argue for a thin integration with an existing task store instead.

## Package names

Checked on 2026-12-29 with `npm view <name>`:

| Name | Result |
|---|---|
| `@trpc-mcp/core` | E404 (unclaimed) |
| `@trpc-mcp/mcp` | E404 (unclaimed) |
| `@trpc-mcp/ai-sdk` | E404 (unclaimed) |
| `@trpc-mcp/otel` | E404 (unclaimed) |
| `@trpc-mcp/tasks-bullmq` | E404 (unclaimed) |
| `https://registry.npmjs.org/-/org/trpc-mcp/package` | HTTP 404; the control, `-/org/trpc/package`, answers 200, so the `@trpc-mcp` scope looks unclaimed |

The npm website pages for the user `~trpc-mcp` and the org answered 403 to a script, so a user named `trpc-mcp`, which would also hold the scope, could not be ruled out from here. Creating the organisation settles it (step 1 of the runbook).

## Evidence

All counts are from 2026-12-29. GitHub was read through its public REST API without a token, because the brief allows the stored credential for this repository only. GitHub Discussions can only be searched signed in (GraphQL), so web searches stood in for them. npm download counts are for 2026-11-29 to 2026-12-28 (`api.npmjs.org/downloads/point/last-month`).

### tRPC-to-MCP packages

| Package | Latest | Downloads, last month | Tasks? | Notes |
|---|---|---|---|---|
| [`trpc-to-mcp`](https://github.com/iboughtbed/trpc-to-mcp) | 2.1.0, 2026-12-25 | 16,622 | **no** | 36 stars, 2 forks. MCP SDK v2, stdio and HTTP, an `mcp-handler` adapter, output transforms, structured output. Its 2.1.0 code (`dist/tools.mjs`) registers plain tools through `callTRPCProcedure` and passes the abort signal; it has no progress, task, policy or error-sanitization code. Listed in tRPC's awesome list ([trpc/trpc#6886](https://github.com/trpc/trpc/pull/6886)) |
| [`@juliusmarminge/trpc-mcp`](https://www.npmjs.com/package/@juliusmarminge/trpc-mcp) | 0.2.0, 2025-02-25 | 764 | no | MCP SDK 1.x, no README |
| [`trpc-mcp`](https://github.com/Jacse/trpc-mcp) | 0.0.1, 2025-02-07 | 48 | no | The unscoped name this project could not take (Phase 0) |
| `@wearzdk/trpc-mcp` | 0.0.3, 2025-05-06 | about 59 | no | A fork of the above |
| [UseHourly's `packages/trpc-mcp`](https://github.com/zontak-ai/usehourly/issues/125) | private | - | no | A "safe tRPC to MCP server" library extracted inside the product in October 2026; publishing it was parked as "someday" on 2026-12-11 |

`@trpc/mcp`, `trpc-mcp-server`, `mcp-trpc`, `@trpc/mcp-server` and `trpc-mcp-adapter` are all unpublished (E404). tRPC itself ships no MCP adapter.

### Durable MCP tasks in other packages (the competition)

- **[`@upstash/mcp-toolkit`](https://upstash.com/docs/redis/sdks/agentkit/mcp-tasks)**, 0.3.1, published 2026-12-15, 701 downloads.
  - It runs slow tools as tasks on the official MCP TypeScript SDK, in memory, or durably with Upstash Redis plus QStash or Workflow.
  - Clients with the Tasks extension get native tasks. Every other client gets a task id and the extra tools `task_status` and `task_cancel`. This project has no such fallback: `task: "optional"` makes those clients wait, and `"required"` refuses them.
  - It is not tied to tRPC; you register each tool by hand.
- **[`mcp-durable-tasks`](https://www.npmjs.com/package/mcp-durable-tasks)**, 0.6.1, 2026-12-25, 1,008 downloads.
  - It implements the server side of the extension, with task state persisted to a write-ahead log (`process-wal`) or `node:sqlite`, so `tasks/get` still answers after a restart.
  - The work itself runs in the process: there is no queue, worker or lease.
  - Transport and auth are left to the user, and it is not tied to tRPC.
- **[FastMCP](https://gofastmcp.com/development/v4-notes/background-tasks)** (Python) plans `fastmcp-tasks` on its Docket/Redis engine.
- **Microsoft** has guides for durable long-running MCP tools: [Azure App Service](https://techcommunity.microsoft.com/blog/AppsonAzureBlog/build-durable-long-running-mcp-tasks-on-azure-app-service/4545170) and [Azure Functions](https://devblogs.microsoft.com/azure-sdk/long-running-mcp-tools-azure-functions/).
- **The SDK's own `TasksExtension`** comes with an in-memory reference store only. [Its guide](https://ts.sdk.modelcontextprotocol.io/v2/servers/tasks) says a persistent store implements the same four methods, which is what `@trpc-mcp/tasks-bullmq` does.

### People hitting long-running tool calls (general MCP)

- [typescript-sdk#245](https://github.com/modelcontextprotocol/typescript-sdk/issues/245) (2025-03, 15 comments, 17 reactions): the TypeScript client timed out after 60 seconds even when the server sent progress.
- [typescript-sdk#2250](https://github.com/modelcontextprotocol/typescript-sdk/issues/2250) (2026-06): a chatbot's tool calls that legitimately take over a minute time out; the user asks for a per-tool timeout.
- [typescript-sdk#876](https://github.com/modelcontextprotocol/typescript-sdk/issues/876) and [#812](https://github.com/modelcontextprotocol/typescript-sdk/issues/812) (7 reactions): SSE streams and sessions closing after fixed idle times.
- [claude-code#52137](https://github.com/anthropics/claude-code/issues/52137): a request for Tasks support, because the Desktop and Cowork path enforces a hard 60-second tool timeout and has no background calls. [#102347](https://github.com/anthropics/claude-code/issues/102347) asks for the 2026-07-28 extension.
- [claude-code#58480](https://github.com/anthropics/claude-code/issues/58480): synchronous tool calls over 10 to 12 minutes trigger a watchdog and leave orphaned server processes.
- [claude-agent-sdk-python#676](https://github.com/anthropics/claude-agent-sdk-python/issues/676): MCP tool calls fail with "Stream closed" after 60 to 70 seconds.
- [A guide on Claude Code auto-backgrounding](https://startdebugging.net/2026/07/fix-long-mcp-tool-call-auto-backgrounded-after-two-minutes/) long MCP calls after two minutes, and [a .NET write-up](https://dev.to/topuzas/longrunning-mcp-tools-net-what-actually-happens-when-your-toolcall-outlives-the-clients-patience-2jnc): the client reports failure while the server finishes the work after nobody is listening.
- [Azure's long-running tools sample](https://github.com/Azure-Samples/mcp-functions-long-running-tools-python/blob/main/README.md) notes that client timeouts are not standardised and often fall around 30 to 60 seconds.

### What clients support now

- **The extension:** the MCP Tasks extension (`io.modelcontextprotocol/tasks`, [SEP-2663](https://modelcontextprotocol.io/seps/2663-tasks-extension)) is part of the 2026-07-28 release, with [an overview](https://modelcontextprotocol.io/extensions/tasks/overview).
- **Claude:** Anthropic's [2026-11-24 announcement](https://claude.com/resources/articles/skills-over-mcp-tasks-and-more) made Tasks and Elicitation generally available in Claude and Claude Code for Pro, Max and Ultra, rolling out to Team and Enterprise. It names ZoomInfo as a server using Tasks for long research jobs.
- **The SDK:** its Tasks extension is still marked experimental in 2.6.0. New bugs are being filed against it ([#3452](https://github.com/modelcontextprotocol/typescript-sdk/issues/3452) and [#3453](https://github.com/modelcontextprotocol/typescript-sdk/issues/3453), both today), and [#2020](https://github.com/modelcontextprotocol/typescript-sdk/issues/2020) asks for the store interface to receive auth info and a signal. The API this project builds on may still move.

### tRPC backends behind MCP

These are mostly hand-written integrations through `createCaller`, which is the audience for this project:
- [Homarr #5882](https://github.com/homarr-labs/homarr/pull/5882): 50+ tRPC procedures as MCP tools with OAuth 2.1.
- [Nixploy](https://github.com/bablilayoub/nixploy/blob/main/docs/mcp.md): 42 tools through `appRouter.createCaller`, with the 55-second `deploy_and_wait` workaround described above.
- [ZeroPath's MCP server](https://github.com/ZeroPathAI/zeropath-mcp-server) and [easypanel-mcp](https://github.com/dray-supadev/easypanel-mcp): call tRPC procedures directly.
- Kilo's cloud repository: many December 2026 PRs titled "expose ... via tRPC and Kilo MCP".
- [UseHourly #125](https://github.com/zontak-ai/usehourly/issues/125): the internal library mentioned above.

### Two findings that matter for this release

- [typescript-sdk#3300](https://github.com/modelcontextprotocol/typescript-sdk/issues/3300) (open, 2026-12-09) reports that a tool result `JSON.stringify` cannot serialize gets no response at all from the SDK. This run's B1 ([CODE_REVIEW.md](./CODE_REVIEW.md)) is the same class of bug one layer up, and is now fixed here.
- [typescript-sdk#1429](https://github.com/modelcontextprotocol/typescript-sdk/issues/1429) (open) asks the SDK to stop returning internal error messages to clients. This project's sanitized errors address exactly that.

*Content from the linked pages was rephrased for compliance with licensing restrictions.*

## Draft 1: GitHub Discussions post

Suggested place: [trpc/trpc Discussions](https://github.com/trpc/trpc/discussions), category "General" (a question, not an announcement). This repository has Discussions turned off.

> **Title:** What happens today when an AI agent disconnects in the middle of a tRPC mutation?
>
> I'm trying to find out whether a problem I keep running into is common, before I build more around it.
>
> More of us now expose tRPC procedures to agents over MCP (`trpc-to-mcp`, hand-written `createCaller` wrappers). Most procedures answer in milliseconds. Some don't: a report, an import, a deploy, a long LLM call. MCP clients often give up after about 60 seconds, and an agent can also simply go away. Claude Code moves long calls into the background, a laptop sleeps, a session ends.
>
> If you have done this, what happens in your app when the client is gone before the procedure finishes?
>
> 1. Does the procedure keep running, get aborted, or do you not know?
> 2. How does the agent, or the user, get the result later? Is there a polling procedure, a job id, an email, or nothing?
> 3. Has an agent ever retried a slow mutation and done it twice?
> 4. Do you already push slow work to a queue (BullMQ, Inngest, Trigger.dev, and so on)? How does the agent find out it's done?
> 5. The 2026-07-28 MCP spec added a Tasks extension (the call returns a task id at once and the client polls), and Claude now supports it. Would you mark a procedure as a task if it took one line of `meta`, or is that a solution looking for a problem in your apps?
>
> Disclosure: I've written an open-source tRPC-to-MCP adapter with experimental durable tasks (Redis and BullMQ). I'm not linking it here, because I want to hear how people handle this today, including "we don't, and it's fine".

## Draft 2: short message

For the tRPC Discord, a direct message, or a post on X. About 270 characters:

> Quick question for anyone exposing tRPC procedures to AI agents over MCP: when a slow mutation outlives the agent's connection (timeouts, Claude Code backgrounding, a closed laptop), what happens to the result today? Re-run, poll, lost? Trying to learn whether this hurts anyone.

## Method and limits

- **GitHub:**
  - REST, unauthenticated: the `iboughtbed/trpc-to-mcp` repository, its issues and PRs, and its commits;
  - issue searches in `trpc/trpc` and `modelcontextprotocol/typescript-sdk` for MCP, "long-running", timeout, tasks, disconnect, progress and resumability;
  - searches across GitHub for tRPC with MCP, and repository searches.
  - Saved results and the scripts are in the temp folder only.
- **npm:** registry search for tRPC with MCP, `npm view` for every package named here, a look at the `trpc-to-mcp` 2.1.0 tarball's code, and the downloads API.
- **Web:** search for tRPC with MCP and long-running work, the MCP Tasks extension, durable MCP task libraries and Anthropic's announcement; pages fetched where a claim depends on them.
- **Not covered:** GitHub Discussions in full (sign-in required), Discord, Reddit and X (not searchable from here), and anything private. The absence of tRPC-specific complaints may mean they happen somewhere this search cannot see.
