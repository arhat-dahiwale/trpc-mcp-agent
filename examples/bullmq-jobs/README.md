# bullmq-jobs

Durable report generation: `reports.generate` is a plain tRPC mutation with `meta.mcp.task: "optional"`. Clients that support the MCP Tasks extension get a task id at once and poll for the result; a BullMQ worker runs the procedure. Tasks survive server and worker restarts (Redis store).

## Run

```bash
docker run -d --name trpc-mcp-redis -p 6399:6379 redis:8-alpine redis-server --appendonly yes
REDIS_URL=redis://127.0.0.1:6399 MCP_USER_ID=u1 npx @modelcontextprotocol/inspector tsx server.ts
# Separate worker process instead of the in-process one:
WORKER=separate REDIS_URL=... MCP_USER_ID=u1 tsx server.ts   # terminal 1
REDIS_URL=... pnpm work                                     # terminal 2
```

## How it works

```
tools/call (2026-07-28 + tasks extension)
  -> RedisTaskStore.create -> BullMQ job { taskId } -> CreateTaskResult (task id)
worker: claim (once) -> rebuild context from { id } -> run the mutation (middleware again) -> settle
client: tasks/get <id> ... until completed
```

- Clients without the extension, and 2025-era clients, still wait for the result and get `notifications/progress` (unchanged behaviour).
- The stored principal is `{ id: userId }` only; the worker rebuilds the context from it (`taskContext` in router.ts).
- A worker that dies mid-task: the reconciler (in server.ts) settles the task `failed` "Task interrupted"; it is not re-run (no automatic retries).
- Without Redis the tests are reported as skipped.

Earlier versions of this example enqueued a BullMQ job and polled it inside the open request; a disconnect lost the result. That pattern is gone.
