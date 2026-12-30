/**
 * OpenTelemetry for the demo: when OTEL_EXPORTER_OTLP_ENDPOINT is set, spans
 * from `@trpc-mcp/otel` (one per tool call) are exported over OTLP/HTTP.
 * Import this module first in each entry point.
 *
 * Verified against @opentelemetry/sdk-trace 3.2.0 (`TracerProvider({
 * resource, spanProcessors })`, `BatchSpanProcessor`), exporter-trace-otlp-http
 * 0.303.0 (`OTLPTraceExporter({ url })`), resources 3.2.0
 * (`resourceFromAttributes`), context-async-hooks 3.2.0, api 1.10.0
 * (`trace.setGlobalTracerProvider`, `context.setGlobalContextManager`).
 */

import { context, trace } from "@opentelemetry/api";
import { AsyncLocalStorageContextManager } from "@opentelemetry/context-async-hooks";
import { OTLPTraceExporter } from "@opentelemetry/exporter-trace-otlp-http";
import { resourceFromAttributes } from "@opentelemetry/resources";
import { BatchSpanProcessor, TracerProvider } from "@opentelemetry/sdk-trace";

const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT;

export const telemetry: { shutdown(): Promise<void> } = { shutdown: async () => undefined };

if (endpoint !== undefined && endpoint !== "") {
  context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
  const provider = new TracerProvider({
    resource: resourceFromAttributes({
      "service.name": process.env.OTEL_SERVICE_NAME ?? "trpc-mcp-demo-backend",
      "service.instance.id": `${process.pid}`,
    }),
    spanProcessors: [
      new BatchSpanProcessor({
        exporter: new OTLPTraceExporter({ url: `${endpoint.replace(/\/$/, "")}/v1/traces` }),
        scheduledDelayMillis: 1000,
      }),
    ],
  });
  trace.setGlobalTracerProvider(provider);
  telemetry.shutdown = () => provider.shutdown();
  console.warn(`[telemetry] exporting spans to ${endpoint}`);
}
