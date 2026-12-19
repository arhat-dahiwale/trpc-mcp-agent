"use client";

import { useEffect, useRef } from "react";
import { api } from "../lib/api";

/**
 * ECharts: per-tool latency (avg and p95) and calls per minute by status.
 * echarts is loaded on the client only (it touches the DOM).
 */
export function Charts({ refreshKey }: { refreshKey: number }) {
  const latencyRef = useRef<HTMLDivElement>(null);
  const usageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let disposed = false;
    const charts: Array<{ dispose(): void }> = [];
    void (async () => {
      const echarts = await import("echarts");
      const [latency, usage] = await Promise.all([api.latency(), api.usage()]);
      if (disposed || latencyRef.current === null || usageRef.current === null) return;

      const l = echarts.init(latencyRef.current);
      l.setOption({
        title: { text: "Latency per tool (ms)", textStyle: { fontSize: 13 } },
        tooltip: {},
        legend: { top: 20, data: ["avg", "p95"] },
        grid: { top: 50, bottom: 60 },
        xAxis: {
          type: "category",
          data: latency.tools.map((t) => t.tool),
          axisLabel: { rotate: 30 },
        },
        yAxis: { type: "value" },
        series: [
          { name: "avg", type: "bar", data: latency.tools.map((t) => t.avgMs) },
          { name: "p95", type: "bar", data: latency.tools.map((t) => t.p95Ms) },
        ],
      });
      charts.push(l);

      const buckets = [...new Set(usage.buckets.map((b) => b.bucket))];
      const statuses = ["ok", "error", "denied"];
      const u = echarts.init(usageRef.current);
      u.setOption({
        title: { text: "Calls per minute (24 h)", textStyle: { fontSize: 13 } },
        tooltip: { trigger: "axis" },
        legend: { top: 20, data: statuses },
        grid: { top: 50, bottom: 40 },
        xAxis: { type: "category", data: buckets.map((b) => b.slice(11)) },
        yAxis: { type: "value", minInterval: 1 },
        series: statuses.map((s) => ({
          name: s,
          type: "line",
          stack: "calls",
          areaStyle: {},
          data: buckets.map(
            (b) => usage.buckets.find((x) => x.bucket === b && x.status === s)?.calls ?? 0,
          ),
        })),
      });
      charts.push(u);
    })().catch(() => undefined);
    return () => {
      disposed = true;
      for (const c of charts) c.dispose();
    };
  }, [refreshKey]);

  return (
    <div className="grid gap-4 md:grid-cols-2" data-testid="charts">
      <div ref={latencyRef} className="card h-72" data-testid="chart-latency" />
      <div ref={usageRef} className="card h-72" data-testid="chart-usage" />
    </div>
  );
}
