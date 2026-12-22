/**
 * Test fixture: a router whose tools make cancellation observable from the
 * outside. `hang` blocks until `ctx.mcp.signal` aborts and counts the abort;
 * `stats` reports the counters. Shared by the HTTP and stdio era tests (the
 * stdio test runs it in a child process, where `stats` is the only window
 * into server-side state).
 */

import { initTRPC, TRPCError } from "@trpc/server";
import type { McpMeta, McpToolContext } from "@trpc-mcp/core";

export interface CancelContext {
  mcp?: McpToolContext;
}

export const cancelState = { started: 0, aborted: 0 };

const t = initTRPC.context<CancelContext>().meta<McpMeta>().create();

export const cancelRouter = t.router({
  hang: t.procedure
    .meta({ mcp: { expose: true, description: "Blocks until the call is cancelled" } })
    .mutation(
      ({ ctx }) =>
        new Promise((_resolve, reject) => {
          cancelState.started += 1;
          const signal = ctx.mcp?.signal;
          const onAbort = (): void => {
            cancelState.aborted += 1;
            reject(new TRPCError({ code: "CLIENT_CLOSED_REQUEST", message: "cancelled" }));
          };
          if (signal?.aborted === true) onAbort();
          else signal?.addEventListener("abort", onAbort, { once: true });
        }),
    ),

  count: t.procedure
    .meta({ mcp: { expose: true, description: "Reports three progress steps, then finishes" } })
    .mutation(async ({ ctx }) => {
      for (let step = 1; step <= 3; step++) {
        ctx.mcp?.progress(step, 3, `step ${step}`);
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      return { done: 3 };
    }),

  stats: t.procedure
    .meta({ mcp: { expose: true, description: "Cancellation counters" } })
    .query(() => ({ ...cancelState })),
});
