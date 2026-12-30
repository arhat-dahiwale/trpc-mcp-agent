"use client";

import { useCallback, useEffect, useRef, useState, type RefObject } from "react";
import { api } from "../lib/api";
import { getSocket } from "../lib/socket";
import { ErrorState } from "./common";
import { Icon } from "./icons";

type Load = "loading" | "ready" | "error";
type EChart = {
  setOption(option: unknown, notMerge?: boolean): void;
  resize(): void;
  dispose(): void;
};

/** The palette from apps/theme/theme.css, read from the page so it is defined once. */
function palette() {
  const css = getComputedStyle(document.documentElement);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    ink: v("--color-ink", "#0a0a0a"),
    ink3: v("--color-ink-3", "#2a1e1a"),
    cream: v("--color-cream", "#fff8ee"),
    creamDim: v("--color-cream-dim", "#f1e6d2"),
    brand: v("--color-brand", "#c8102e"),
    deep: v("--color-brand-deep", "#8e0b20"),
    bright: v("--color-brand-bright", "#e4314b"),
    font: getComputedStyle(document.body).fontFamily,
  };
}

/** "#rrggbb" plus an alpha, as rgba(): ECharts parses colours itself and has no color-mix(). */
function alpha(hex: string, a: number): string {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (m === null) return hex;
  return `rgba(${parseInt(m[1]!, 16)}, ${parseInt(m[2]!, 16)}, ${parseInt(m[3]!, 16)}, ${a})`;
}

function base(p: ReturnType<typeof palette>) {
  const muted = alpha(p.ink, 0.68);
  return {
    textStyle: { fontFamily: p.font, color: p.ink },
    // Titles live in the card header (HTML), so the legend never meets them.
    legend: {
      top: 0,
      right: 0,
      icon: "roundRect",
      itemWidth: 12,
      itemHeight: 8,
      textStyle: { color: muted, fontSize: 12 },
    },
    tooltip: {
      backgroundColor: p.ink,
      borderWidth: 0,
      textStyle: { color: p.cream, fontSize: 12, fontFamily: p.font },
      extraCssText: "border-radius:12px;box-shadow:0 12px 30px -12px rgba(10,10,10,.5);",
    },
    grid: { top: 40, left: 8, right: 12, bottom: 8, containLabel: true },
    axisCommon: {
      axisLine: { lineStyle: { color: alpha(p.ink, 0.25) } },
      axisTick: { show: false },
      axisLabel: { color: muted, fontSize: 11 },
      splitLine: { lineStyle: { color: alpha(p.ink, 0.08) } },
      nameTextStyle: { color: muted, fontSize: 11 },
    },
  };
}

function ChartCard({
  title,
  subtitle,
  testId,
  state,
  empty,
  emptyText,
  onRetry,
  chartRef,
}: {
  title: string;
  subtitle: string;
  testId: string;
  state: Load;
  empty: boolean;
  emptyText: string;
  onRetry: () => void;
  chartRef: RefObject<HTMLDivElement | null>;
}) {
  return (
    <section className="ui-card min-w-0 p-5" aria-label={title}>
      <header className="mb-3">
        <h2 className="font-display text-base font-semibold">{title}</h2>
        <p className="text-xs text-ink/70">{subtitle}</p>
      </header>
      <div className="relative h-72">
        {/* The chart always renders (axes included), so its canvas exists even without data. */}
        <div ref={chartRef} className="absolute inset-0" data-testid={testId} />
        {state === "loading" ? (
          <div
            className="absolute inset-0 flex items-end gap-3 bg-cream px-2 pb-6"
            aria-hidden="true"
          >
            {[40, 70, 55, 85, 35, 60].map((h, i) => (
              <span key={i} className="ui-skeleton flex-1 rounded-md" style={{ height: `${h}%` }} />
            ))}
          </div>
        ) : null}
        {state === "error" ? (
          <div className="absolute inset-0 bg-cream">
            <ErrorState title="Could not load the stats" onRetry={onRetry} />
          </div>
        ) : null}
        {state === "ready" && empty ? (
          <div className="pointer-events-none absolute inset-0 grid place-items-center">
            <p className="flex items-center gap-2 rounded-full border border-ink/10 bg-cream px-4 py-2 text-sm text-ink/75 shadow-sm">
              <Icon name="charts" className="h-4 w-4 text-brand" />
              {emptyText}
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/**
 * ECharts: per-tool latency (avg and p95) and calls per minute by status
 * over the last 24 hours. Refreshes when a new call arrives over Socket.IO.
 * echarts loads on the client only (it touches the DOM).
 */
export function Charts() {
  const latencyRef = useRef<HTMLDivElement>(null);
  const usageRef = useRef<HTMLDivElement>(null);
  const charts = useRef<{ latency?: EChart; usage?: EChart }>({});
  const [state, setState] = useState<Load>("loading");
  const [empty, setEmpty] = useState({ latency: false, usage: false });

  const render = useCallback(async (quiet: boolean) => {
    if (!quiet) setState("loading");
    try {
      const echarts = await import("echarts");
      const [latency, usage] = await Promise.all([api.latency(), api.usage()]);
      if (latencyRef.current === null || usageRef.current === null) return;
      const p = palette();
      const b = base(p);
      const ms = (value: number) => `${Math.round(value)} ms`;
      // Tilt the tool names only when they would not fit side by side (about 7 px per character).
      const longest = Math.max(0, ...latency.tools.map((t) => t.tool.length)) * 7;
      const perTool = latencyRef.current.clientWidth / Math.max(1, latency.tools.length);
      const tilt = longest > perTool - 16 ? 25 : 0;

      charts.current.latency ??= echarts.init(latencyRef.current) as unknown as EChart;
      charts.current.latency.setOption(
        {
          textStyle: b.textStyle,
          color: [p.brand, p.ink],
          legend: { ...b.legend, data: ["avg", "p95"] },
          tooltip: {
            ...b.tooltip,
            trigger: "axis",
            axisPointer: { type: "shadow" },
            valueFormatter: (v: number) => ms(v),
          },
          grid: { ...b.grid, bottom: 4 },
          xAxis: {
            type: "category",
            data: latency.tools.map((t) => t.tool),
            ...b.axisCommon,
            axisLabel: { ...b.axisCommon.axisLabel, rotate: tilt, interval: 0 },
            splitLine: { show: false },
          },
          yAxis: {
            type: "value",
            name: "ms",
            nameGap: 12,
            ...b.axisCommon,
            nameTextStyle: { ...b.axisCommon.nameTextStyle, align: "left" },
            axisLine: { show: false },
          },
          series: [
            {
              name: "avg",
              type: "bar",
              barMaxWidth: 22,
              itemStyle: { borderRadius: [6, 6, 0, 0] },
              data: latency.tools.map((t) => t.avgMs),
            },
            {
              name: "p95",
              type: "bar",
              barMaxWidth: 22,
              itemStyle: { borderRadius: [6, 6, 0, 0] },
              data: latency.tools.map((t) => t.p95Ms),
            },
          ],
        },
        true,
      );

      const buckets = [...new Set(usage.buckets.map((x) => x.bucket))];
      const statuses = ["ok", "error", "denied"] as const;
      const colors = { ok: p.ink, error: p.brand, denied: p.deep };
      charts.current.usage ??= echarts.init(usageRef.current) as unknown as EChart;
      charts.current.usage.setOption(
        {
          textStyle: b.textStyle,
          color: statuses.map((s) => colors[s]),
          legend: { ...b.legend, data: [...statuses] },
          tooltip: {
            ...b.tooltip,
            trigger: "axis",
            valueFormatter: (v: number) => `${v} ${v === 1 ? "call" : "calls"}`,
          },
          grid: b.grid,
          // Stacked bars per minute with calls: a status with no calls draws nothing.
          xAxis: {
            type: "category",
            data: buckets.map((x) => x.slice(11)),
            ...b.axisCommon,
            axisLabel: { ...b.axisCommon.axisLabel, hideOverlap: true },
            splitLine: { show: false },
          },
          yAxis: {
            type: "value",
            name: "calls",
            nameGap: 12,
            minInterval: 1,
            ...b.axisCommon,
            nameTextStyle: { ...b.axisCommon.nameTextStyle, align: "left" },
            axisLine: { show: false },
          },
          series: statuses.map((s) => ({
            name: s,
            type: "bar",
            stack: "calls",
            barMaxWidth: 26,
            // A cream seam between the stacked segments.
            itemStyle: { borderRadius: 3, borderColor: p.cream, borderWidth: 1 },
            emphasis: { focus: "series" },
            data: buckets.map(
              (x) => usage.buckets.find((y) => y.bucket === x && y.status === s)?.calls ?? 0,
            ),
          })),
        },
        true,
      );
      setEmpty({ latency: latency.tools.length === 0, usage: buckets.length === 0 });
      setState("ready");
    } catch {
      if (!quiet) setState("error");
    }
  }, []);

  useEffect(() => {
    void render(false);
    const resize = () => {
      charts.current.latency?.resize();
      charts.current.usage?.resize();
    };
    const observer = new ResizeObserver(resize);
    if (latencyRef.current) observer.observe(latencyRef.current);
    if (usageRef.current) observer.observe(usageRef.current);

    // A new call changes both charts: refresh quietly, at most every 2 s.
    let pending = 0;
    const socket = getSocket();
    const onCall = () => {
      window.clearTimeout(pending);
      pending = window.setTimeout(() => void render(true), 2000);
    };
    socket.on("toolcall:new", onCall);
    const all = charts.current;
    return () => {
      observer.disconnect();
      socket.off("toolcall:new", onCall);
      window.clearTimeout(pending);
      all.latency?.dispose();
      all.usage?.dispose();
      delete all.latency;
      delete all.usage;
    };
  }, [render]);

  return (
    <div className="grid gap-5 lg:grid-cols-2" data-testid="charts">
      <ChartCard
        title="Latency per tool"
        subtitle="Average and 95th percentile, in milliseconds"
        testId="chart-latency"
        state={state}
        empty={empty.latency}
        emptyText="No calls yet: run a tool to see its latency"
        onRetry={() => void render(false)}
        chartRef={latencyRef}
      />
      <ChartCard
        title="Calls per minute"
        subtitle="Minutes with calls in the last 24 hours (UTC), stacked by status"
        testId="chart-usage"
        state={state}
        empty={empty.usage}
        emptyText="No calls in the last 24 hours"
        onRetry={() => void render(false)}
        chartRef={usageRef}
      />
    </div>
  );
}
