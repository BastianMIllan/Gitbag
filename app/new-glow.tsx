"use client";

import { useEffect, useRef } from "react";

// Claims that arrive while the page is open flash green, then fade back to normal.
// If the tab is in the background, the green waits until the visitor comes back.

// Newest claim time this tab has already shown. Kept across page changes, so moving around doesn't light anything up.
let baseline: number | null = null;
let batchMax = 0;
let batchTimer: ReturnType<typeof setTimeout> | null = null;

function noteShown(ts: number) {
  batchMax = Math.max(batchMax, ts);
  // Every card of one render mounts together; move the line once they all have.
  if (!batchTimer) {
    batchTimer = setTimeout(() => {
      baseline = Math.max(baseline ?? 0, batchMax);
      batchTimer = null;
    }, 0);
  }
}

/** Ref for a claim card: adds the green flash if this claim is new since the tab last looked. */
export function useNewGlow<T extends HTMLElement>(ts: number | undefined) {
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!ts) return;
    const isNew = baseline !== null && ts > baseline;
    noteShown(ts);
    const el = ref.current;
    if (!isNew || !el) return;

    el.classList.add("is-new");
    const done = () => el.classList.remove("is-new", "fading");
    let started = false;
    const start = () => {
      if (started || document.visibilityState !== "visible") return;
      started = true;
      document.removeEventListener("visibilitychange", start);
      el.classList.add("fading"); // CSS fades the green out over a few seconds
      // With reduced motion there's no animation to end, so clear it after the same time.
      clear = setTimeout(done, 6500);
    };
    let clear: ReturnType<typeof setTimeout> | undefined;
    document.addEventListener("visibilitychange", start);
    // A beat of full green first, so it's noticed.
    const t = setTimeout(start, 1200);
    el.addEventListener("animationend", done, { once: true });
    return () => {
      clearTimeout(t);
      clearTimeout(clear);
      document.removeEventListener("visibilitychange", start);
      el.removeEventListener("animationend", done);
    };
  }, [ts]);
  return ref;
}
