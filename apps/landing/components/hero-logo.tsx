"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { LogoMark } from "./logo-mark";
import { prefersStaticMotion } from "./motion-env";

function StaticLogo() {
  return (
    <LogoMark className="logo-fallback-glow h-full w-full motion-safe:animate-[logo-float_7s_ease-in-out_infinite]" />
  );
}

// three.js loads in its own chunk, only when the 3D logo is actually shown.
const Logo3D = dynamic(() => import("./logo-3d").then((m) => m.Logo3D), {
  ssr: false,
  loading: StaticLogo,
});

function canUseWebGL(): boolean {
  try {
    const probe = document.createElement("canvas");
    const gl = probe.getContext("webgl2") ?? probe.getContext("webgl");
    gl?.getExtension("WEBGL_lose_context")?.loseContext();
    return gl !== null;
  } catch {
    return false;
  }
}

/**
 * The hero's logo: the static SVG mark first; the 3D mark once the browser is
 * idle and the logo is near the viewport. It stays static when the user
 * prefers reduced motion, with `?motion=static`, without WebGL, or when the
 * WebGL context is lost.
 */
export function HeroLogo({ className }: { className?: string }) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [mode, setMode] = useState<"static" | "3d">("static");

  useEffect(() => {
    const host = hostRef.current;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!host || motion.matches || prefersStaticMotion() || !canUseWebGL()) return;

    let cancel = () => {};
    const show = () => {
      // Safari has no requestIdleCallback; a short timeout does the same job there.
      if (typeof window.requestIdleCallback === "function") {
        const id = window.requestIdleCallback(() => setMode("3d"), { timeout: 1500 });
        cancel = () => window.cancelIdleCallback(id);
      } else {
        const id = window.setTimeout(() => setMode("3d"), 300);
        cancel = () => window.clearTimeout(id);
      }
    };
    const intersection = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          intersection.disconnect();
          show();
        }
      },
      { rootMargin: "200px" },
    );
    intersection.observe(host);

    // Turning reduced motion on later goes back to the static mark.
    const onMotion = () => {
      if (motion.matches) setMode("static");
    };
    motion.addEventListener("change", onMotion);
    return () => {
      intersection.disconnect();
      cancel();
      motion.removeEventListener("change", onMotion);
    };
  }, []);

  return (
    <div ref={hostRef} className={className} data-logo-mode={mode}>
      {mode === "3d" ? (
        <Logo3D className="h-full w-full" onFail={() => setMode("static")} />
      ) : (
        <StaticLogo />
      )}
    </div>
  );
}
