# Durable tasks

A tool call normally lives as long as the request. Durable tasks let a client start a slow procedure, disconnect, and fetch the status or result later, even after the server and the worker restart. The protocol is the official MCP Tasks extension, `io.modelcontextprotocol/tasks` (spec 2026-07-28).

> **Experimental.** The durable-task APIs and `@trpc-mcp/tasks-bullmq` follow the MCP SDK's Tasks extension, which is experimental in SDK 2.6.0. They may change in a minor release.

![Durable task flow](/diagrams/durable-task.svg)

## Mark a procedure

```ts
generate: t.procedure
  .meta({ mcp: { expose: true, task: "optional" } })
  .input(z.object({ from: z.string(), to: z.string() }))
  .mutation(async ({ input, ctx }) => {
    ctx.mcp?.progress(1, 3, "rendering page 1/3"); // becomes the task's statusMessage
    return { url: await render(input) };
  }),
```

- `"optional"`: clients that declare the extension get a task id; others wait for the result as before.
- `"required"`: clients without the extension get JSON-RPC `-32021` instead of a request held open.

## Run it

```bash
pnpm add @trpc-mcp/tasks-bullmq bullmq ioredis
```

```ts
import IORedis from "ioredis";
import { createTaskRunner, createToolRegistry, startTaskReconciler } from "@trpc-mcp/core";
import { createHttpHandler } from "@trpc-mcp/mcp";
import { BullMqTaskExecutor, RedisTaskStore } from "@trpc-mcp/tasks-bullmq";

// BullMQ workers need maxRetriesPerRequest: null on the connection.
const redis = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
const store = new RedisTaskStore({ redis });
const executor = new BullMqTaskExecutor({ connection: redis });

// MCP server
createHttpHandler({
  router, name, version, createContext, auth: "custom",
  tasks: { store, executor, principal: (ctx) => (ctx.user ? { id: ctx.user.id, tenantId: ctx.orgId } : undefined) },
});
startTaskReconciler({ store, executor });

// Worker process: give its registry the same options as the server's (policy included),
// so policy runs again at execution time, not only middleware.
await executor.start(createTaskRunner({
  store,
  registry: createToolRegistry({ router, createContext }),
  createTaskContext: (principal) => loadUserContext(principal.id, principal.tenantId),
}));
```

For tests and local use, `InMemoryTaskStore` and `InProcessTaskExecutor` from core need no infrastructure (not restart-safe).

## Rules

1. **Ownership.** A task belongs to the principal that created it. Anyone else, and any unknown or expired id, gets the same `-32602`.
2. **No tokens in storage.** The principal is plain JSON (id, tenant, small claims), at most 4096 bytes. The worker rebuilds a context from it with `createTaskContext` and runs middleware again (and the policy, when the worker's registry has the same `policy` as the server: give it the same registry options).
3. **Results.** Tool errors are `completed` with `isError: true`. `failed` means infrastructure: today, a worker that died holding its lease (`Task interrupted`).
4. **Cancellation.** A queued task or a running query is cancelled at once. A running mutation receives the abort signal and stays `working` until the procedure really ends; then the real outcome is recorded.
5. **No automatic retries.** A task is claimed once, ever. BullMQ jobs use `attempts: 1`; a stalled job is never re-run.
6. **Quota.** A caller may own at most 10 working tasks at a time (`maxActiveTasksPerPrincipal` on the store; `Infinity` turns it off). The next call gets the tool error `TOO_MANY_REQUESTS` ("Task quota reached: ...") and nothing is stored. Finished, cancelled and expired tasks do not count. `RedisTaskStore` checks it inside the create script, so it holds across server instances.
7. **TTL.** Every task expires (default 1 hour from creation). Its input is deleted as soon as it ends; its result is kept for at least the store's `retentionMs` (default 1 hour) after it ends, which can be longer than the TTL. Set `retentionMs` as well if the TTL is a data-retention limit.
8. **Progress** in task mode is the task's `statusMessage`; the spec carries no numeric progress for tasks.

## Repairing failures

`startTaskReconciler` handles the two gaps a crash can leave:

- a task created but never queued (crash between `store.create` and `executor.submit`) is re-submitted after `unclaimedAfterMs`. So is a task whose BullMQ job failed before any worker claimed it (the claim was refused, or the worker died first): `BullMqTaskExecutor.submit` replaces the failed job. The procedure never started, so this is its first run;
- a task whose worker died is settled `failed` "Task interrupted" once its lease expires, and the dead worker's late `settle` loses.

`RedisTaskStore.reconcile` walks the working tasks in ZSCAN batches of about 100 (`reconcileBatchSize`), one short Lua script per batch, so a large backlog never blocks Redis for long.

## Clients

With the SDK client, add `new TasksClientExtension()` to `ClientOptions.extensions`, use `versionNegotiation` to reach 2026-07-28, then `tasks.callTool(...)`, `tasks.get(id)`, `tasks.waitFor(id)`, `tasks.cancel(id)`.
