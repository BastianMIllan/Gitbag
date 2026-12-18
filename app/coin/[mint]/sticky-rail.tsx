"use client";

import { useEffect, useRef } from "react";

/**
 * Keeps the coin page's right column in view while the page scrolls: it moves with the page until its
 * last box reaches the bottom of the screen, then stays there, so the column never leaves an empty gap
 * beside the holders and swaps lists. Sets --rail-top on the column (sticky "bottom" for a tall column).
 */
export default function StickyRail() {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const rail = ref.current?.closest<HTMLElement>(".feed-side");
    if (!rail) return;
    const set = () => rail.style.setProperty("--rail-top", `${Math.min(82, window.innerHeight - rail.offsetHeight - 16)}px`);
    set();
    const ro = new ResizeObserver(set);
    ro.observe(rail);
    window.addEventListener("resize", set);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", set);
      rail.style.removeProperty("--rail-top");
    };
  }, []);
  return <span ref={ref} hidden />;
}
