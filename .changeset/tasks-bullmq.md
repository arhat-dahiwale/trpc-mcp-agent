---
"@trpc-mcp/tasks-bullmq": minor
---

New package: restart-safe durable tasks. `RedisTaskStore` (atomic Lua scripts, Redis clock, native expiry) and `BullMqTaskExecutor` (job data `{ taskId }` only, `jobId = taskId`, `attempts: 1`, no stalled-job recovery). Tasks survive a hard kill of the MCP server and worker; tasks that were running settle `failed` "Task interrupted" and are never re-run.
