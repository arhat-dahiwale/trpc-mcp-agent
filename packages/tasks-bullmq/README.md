# @trpc-mcp/tasks-bullmq

Experimental durable tasks on the standard MCP Tasks extension for trpc-mcp, which exposes your existing tRPC router to agents with the same auth and middleware. This package is a Redis `TaskStore` and a BullMQ `TaskExecutor`, so tasks survive restarts of the server and the worker, and the worker runs each task through your tRPC middleware again.

Experimental: this package follows the MCP SDK's Tasks extension (experimental in SDK 2.6.0) and may change in a minor release. Durable MCP tasks are not new: other libraries keep them on Upstash Redis, or in a local write-ahead log or SQLite file. See [how this project differs](https://github.com/arhat-dahiwale/trpc-mcp-agent#how-this-differs).

```ts
import IORedis from "ioredis";
import { createHttpHandler } from "@trpc-mcp/mcp";
import { createTaskRunner, createToolRegistry, startTaskReconciler } from "@trpc-mcp/core";
import { BullMqTaskExecutor, RedisTaskStore } from "@trpc-mcp/tasks-bullmq";

const redis = new IORedis(process.env.REDIS_URL!, { maxRetriesPerRequest: null });
const store = new RedisTaskStore({ redis });
const executor = new BullMqTaskExecutor({ connection: redis });

// MCP server process: create tasks, repair missed submits and dead workers.
const handler = createHttpHandler({
  router, name: "app", version: "1.0.0", createContext, auth: "custom",
  tasks: { store, executor, principal: (ctx) => (ctx.user ? { id: ctx.user.id, tenantId: ctx.orgId } : undefined) },
});
startTaskReconciler({ store, executor });

// Worker process: run tasks with a context rebuilt from the stored principal.
const registry = createToolRegistry({ router, createContext });
await executor.start(
  createTaskRunner({ store, registry, createTaskContext: (p) => loadUserContext(p.id, p.tenantId) }),
);
```

- The queue carries only `{ taskId }`; `jobId = taskId`, `attempts: 1`, `maxStalledCount: 0`.
- `claim` is once-only: no task is ever run twice (D6). A worker that dies mid-task loses its lease and the reconciler settles the task `failed` ("Task interrupted").
- A job that fails before its task is claimed (the claim was refused, or the worker died first) does not strand the task: `submit` replaces the failed job, so the reconciler's next pass runs the task for the first time.
- State changes are Lua scripts using the Redis clock; expiry uses native key TTLs.
- Run Redis with persistence (AOF or RDB). Single Redis instance only (not Redis Cluster).
- Peer dependency: `bullmq` ^6. Any client with `eval` and `hgetall` (for example `ioredis`) works for the store.

## First release: 0.1.0 (experimental)

- `RedisTaskStore`: atomic Lua scripts, the Redis clock, native expiry, and at most 10 working tasks per caller by default (`maxActiveTasksPerPrincipal`).
- `BullMqTaskExecutor`: one attempt per task and no stalled-job recovery, so a claimed task never runs twice.
- Tasks survive a restart of the MCP server and the worker. A task that was running when its worker died settles `failed` ("Task interrupted").
- The whole package is experimental, like the MCP SDK's Tasks extension it builds on, and may change in a minor release.
