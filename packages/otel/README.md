# @trpc-mcp/otel

Tracing for trpc-mcp, which exposes your existing tRPC router to agents with the same auth and middleware. `withTracing(registry)` adds one OpenTelemetry span per tool call (`trpc-mcp.tool.call`). Inputs and outputs are not recorded unless `recordIo: true`.

Peer: `@opentelemetry/api` ^1.9.

## First release: 0.1.0

- `withTracing(registry)`: one `trpc-mcp.tool.call` span per call. Pass the traced registry to an adapter's `registry` option to trace its MCP or AI SDK calls.
- Durable tasks (experimental in `@trpc-mcp/core`) are traced when a worker's registry is wrapped too.

Docs: see the repository README and API.md.
