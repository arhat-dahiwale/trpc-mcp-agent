---
"@trpc-mcp/core": minor
"@trpc-mcp/mcp": minor
"@trpc-mcp/tasks-bullmq": minor
---

Per-principal task quota and a non-blocking Redis reconcile (security review S6).

- core: `ToolErrorCode` gains `"TOO_MANY_REQUESTS"` (exhaustive `switch`es over the codes need a new case), and `sanitizeError` keeps the message of a `TRPCError` with code `TOO_MANY_REQUESTS` instead of turning it into `INTERNAL`. New `TaskQuotaExceededError` (with `limit`), `DEFAULT_MAX_ACTIVE_TASKS_PER_PRINCIPAL` (10), `taskQuotaMessage`, `assertValidTaskQuota`, all tagged `@experimental` like the other durable-task exports. `InMemoryTaskStore` takes `maxActiveTasksPerPrincipal` (default 10, `Infinity` turns it off); `create` throws `TaskQuotaExceededError` beyond it. Behaviour change: the store used to accept any number of tasks.
- mcp: a reached quota answers the tool error `{ code: "TOO_MANY_REQUESTS", message: "Task quota reached: ..." }` and creates nothing; other store errors are still reported as before.
- tasks-bullmq: `RedisTaskStore` takes `maxActiveTasksPerPrincipal` (default 10), checked atomically in the create script against a new per-principal index `{prefix}owner:{sha1(ownerKey)}`, and `reconcileBatchSize` (default 100): `reconcile` now runs one short script per ZSCAN batch instead of one script over the whole working set. Tasks created by an earlier version are not in the index and do not count toward the quota.
