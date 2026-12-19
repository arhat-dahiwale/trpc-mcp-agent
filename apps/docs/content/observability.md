# Observability

`@trpc-mcp/otel` depends on `@opentelemetry/api` only: you choose the SDK and exporter. `withTracing(registry)` adds one span per tool call:

| Attribute | Value |
|---|---|
| `trpc_mcp.tool.name` | tool name |
| `trpc_mcp.tool.path` | procedure path |
| `trpc_mcp.tool.type` | query or mutation |
| `trpc_mcp.transport` | stdio, http, ai-sdk, task, ... |
| `trpc_mcp.result` | ok, error, denied |
| `trpc_mcp.error.code` | on failure |

Give the wrapped registry to every adapter so MCP, AI SDK and task-worker calls produce the same spans:

```ts
const registry = withTracing(createToolRegistry({ router, createContext, policy }));
createHttpHandler({ registry, createContext, name, version, auth: "custom" });
const tools = await toAiSdkTools({ registry, createContext, context: ctx });
createTaskRunner({ store, registry, createTaskContext });
```

With `registry`, the router options (`router`, `policy`, `include`, ...) cannot be passed again: the registry already carries them. Inputs and outputs are not recorded unless `withTracing(registry, { recordIo: true })`.

## Demo dashboards

The demo stack has an observability profile:

```bash
docker compose --profile observability up --build
```

- The backend exports spans over OTLP/HTTP to an OpenTelemetry Collector.
- The collector's `spanmetrics` connector turns spans into request counts and latency histograms, exported to Prometheus.
- Grafana (http://localhost:3300, anonymous viewer) has a provisioned "trpc-mcp tool calls" dashboard: calls per tool, error rate, p95 latency.

Configuration lives in `docker/observability/`.
