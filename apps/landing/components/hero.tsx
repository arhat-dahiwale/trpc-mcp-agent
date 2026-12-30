"use client";

import { motion, useReducedMotion } from "framer-motion";
import { GITHUB_URL, HERO_HEADLINE, HERO_TAGLINE, INSTALL_COMMAND } from "../content";
import { DOCS_PAGES, docsLink, linkProps } from "../site-links";
import { CopyButton } from "./copy-button";
import { HeroLogo } from "./hero-logo";
import { GithubIcon } from "./icons";
import { EASE_OUT } from "./reveal";
import { ShaderBackground } from "./shader-background";

const container = {
  hidden: {},
  show: { transition: { staggerChildren: 0.1, delayChildren: 0.12 } },
};

const item = {
  hidden: { opacity: 0, y: 24 },
  show: { opacity: 1, y: 0, transition: { duration: 0.7, ease: EASE_OUT } },
};

const DOCS_QUICKSTART = docsLink(DOCS_PAGES.find((page) => page.slug === "quickstart")!);

export function Hero() {
  const reduced = useReducedMotion();
  const step = reduced ? undefined : item;
  return (
    <section id="top" className="relative isolate overflow-hidden">
      <ShaderBackground className="absolute inset-0 -z-10 h-full w-full" />
      {/* Scrims keep the copy readable over the shader. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-b from-ink/60 via-ink/15 to-ink"
      />
      {/* Darker behind the copy on the left, so the shader shows mostly behind the logo. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10 bg-gradient-to-r from-ink/70 via-ink/30 to-transparent"
      />

      <div className="mx-auto grid max-w-6xl items-center gap-10 px-6 pb-12 pt-28 sm:gap-14 sm:pb-24 sm:pt-36 lg:grid-cols-[1.12fr_0.88fr] lg:gap-6 lg:pb-32 lg:pt-40">
        <motion.div
          variants={reduced ? undefined : container}
          initial={reduced ? undefined : "hidden"}
          animate={reduced ? undefined : "show"}
          className="min-w-0 max-w-2xl"
        >
          <motion.p variants={step} className="chip">
            tRPC → MCP · AI SDK · pre-alpha
          </motion.p>
          <motion.h1
            variants={step}
            className="mt-7 text-balance font-display text-[clamp(2.25rem,4.4vw,3.6rem)] font-bold leading-[1.05] tracking-[-0.025em] text-cream"
          >
            {HERO_HEADLINE}
          </motion.h1>
          <motion.p
            variants={step}
            className="mt-6 max-w-xl text-pretty text-lg leading-relaxed text-cream/75"
          >
            {HERO_TAGLINE}
          </motion.p>
          <motion.div variants={step} className="mt-9 flex flex-wrap items-center gap-3">
            <a href="#quickstart" className="cta-primary">
              Get started
              <span aria-hidden="true">↓</span>
            </a>
            <a {...linkProps(DOCS_QUICKSTART)} className="cta-ghost">
              Read the docs
            </a>
            <a href={GITHUB_URL} target="_blank" rel="noreferrer" className="cta-ghost">
              <GithubIcon className="h-4 w-4" />
              GitHub
            </a>
          </motion.div>
          <motion.figure
            variants={step}
            className="glass-dark mt-9 min-w-0 overflow-hidden rounded-2xl"
          >
            <figcaption className="flex items-center justify-between gap-4 border-b border-cream/10 px-4 py-2.5">
              <span className="font-mono text-[11px] uppercase tracking-[0.18em] text-cream/60">
                Install
              </span>
              <CopyButton text={INSTALL_COMMAND} label="install command" />
            </figcaption>
            <pre className="px-4 py-3.5 font-mono text-[13px] leading-relaxed text-cream/90">
              <code>
                {/* Long commands wrap with a hanging indent; copying uses the original text. */}
                {INSTALL_COMMAND.split("\n").map((line) => (
                  <span
                    key={line}
                    className="block whitespace-pre-wrap break-words pl-[2ch] -indent-[2ch]"
                  >
                    <span className="tok-prompt" aria-hidden="true">
                      ${" "}
                    </span>
                    {line}
                  </span>
                ))}
              </code>
            </pre>
          </motion.figure>
        </motion.div>

        <div className="relative mx-auto aspect-square w-full max-w-[240px] sm:max-w-[360px] lg:max-w-[460px]">
          <div
            aria-hidden="true"
            className="absolute inset-x-[12%] bottom-[2%] h-[16%] rounded-[50%] bg-brand/35 blur-3xl"
          />
          <HeroLogo className="relative h-full w-full" />
        </div>
      </div>
    </section>
  );
}
