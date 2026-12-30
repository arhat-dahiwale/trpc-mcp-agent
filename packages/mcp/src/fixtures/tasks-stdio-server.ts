/**
 * Test fixture: stdio server with in-memory durable tasks. MCP_USER sets the
 * caller (stdio has one context per connection).
 */

import {
  createTaskRunner,
  createToolRegistry,
  InMemoryTaskStore,
  InProcessTaskExecutor,
} from "@trpc-mcp/core";
import { serveStdio } from "../stdio.js";
import {
  taskContextFromPrincipal,
  taskPolicy,
  taskPrincipal,
  taskRouter,
  type TaskRouter,
  type TaskTestContext,
} from "./task-router.js";

const store = new InMemoryTaskStore();
const executor = new InProcessTaskExecutor();
const registry = createToolRegistry<TaskRouter, TaskTestContext>({
  router: taskRouter,
  createContext: () => ({ user: null }),
  policy: taskPolicy,
});
await executor.start(
  createTaskRunner<TaskTestContext>({
    store,
    registry,
    createTaskContext: taskContextFromPrincipal,
  }),
);

await serveStdio<TaskRouter, TaskTestContext>({
  router: taskRouter,
  name: "tasks-stdio-fixture",
  version: "0.0.1",
  policy: taskPolicy,
  createContext: async () => ({ user: process.env.MCP_USER || null }),
  tasks: { store, executor, principal: taskPrincipal, pollIntervalMs: 20 },
});
