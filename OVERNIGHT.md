# OVERNIGHT.md

Unattended run on branch `overnight/durable-tasks-demo` (from `t1/sdk-v2`). Nothing was pushed, merged, tagged or published.

## Summary

_(written at the end of the run)_

## Tasks

| Task | Status | Commit | Verified | Human still needs to |
|---|---|---|---|---|
| T2 Tasks in memory | done | 74b9538 | core 102 tests (27 task tests), mcp 58 tests (17 task contract tests: HTTP both eras + stdio child process), ai-sdk 10; typecheck + lint clean | Review the adoption of the experimental SDK `TasksExtension` (2.6.0, published hours before this run) |
| T3 Redis and BullMQ | done | (next commit) | `@trpc-mcp/tasks-bullmq`: 6 Redis store tests + restart test with real processes (SIGKILL server and worker, Redis container restarted with AOF): queued task completes with the same id; running query and mutation settle failed "Task interrupted"; run counters stay at 1. Ran 3 times, stable. | CI now has a Redis service (written, not run on a remote). Review the Lua scripts. |
