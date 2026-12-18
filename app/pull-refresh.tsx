"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";

/*
 * Pull to refresh, like a phone app: at the top of the page, drag down and let go to reload what's on screen.
 * Touch screens only. It stays out of the way of the chart, the trade sheet, the chat and sideways strips.
 */
const TRIGGER = 72; // px of pull (after resistance) that refreshes
const MAX = 110;
const SKIP = ".cc, .chart-box, .sheet, .chat-win, .msel-menu, .acct-menu, .hunt-tabs-drag, input, textarea, select, [data-no-ptr]";

export default function PullRefresh() {
  const router = useRouter();
  const [pull, setPull] = useState(0);
  const [busy, setBusy] = useState(false);
  const st = useRef({ y0: 0, x0: 0, on: false, locked: false, dist: 0, busy: false });

  useEffect(() => {
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    const s = st.current;
    const blocked = (t: EventTarget | null) =>
      Boolean(document.body.dataset.sheet) || (t instanceof Element && Boolean(t.closest(SKIP)));

    const start = (e: TouchEvent) => {
      if (s.busy || e.touches.length !== 1 || window.scrollY > 0 || blocked(e.target)) return;
      s.y0 = e.touches[0].clientY;
      s.x0 = e.touches[0].clientX;
      s.on = true;
      s.locked = false;
      s.dist = 0;
    };
    const move = (e: TouchEvent) => {
      if (!s.on) return;
      const dy = e.touches[0].clientY - s.y0;
      const dx = e.touches[0].clientX - s.x0;
      if (!s.locked) {
        if (Math.abs(dx) > Math.abs(dy) || dy <= 0 || window.scrollY > 0) {
          if (Math.abs(dx) > 6 || dy < -6) s.on = false; // a sideways swipe or a normal scroll
          return;
        }
        if (dy > 6) s.locked = true;
        else return;
      }
      e.preventDefault(); // we own this gesture now: no page bounce underneath
      s.dist = Math.min(MAX, (dy - 6) * 0.5);
      setPull(s.dist);
    };
    const end = () => {
      if (!s.on) return;
      s.on = false;
      if (s.locked && s.dist >= TRIGGER) {
        s.busy = true;
        setBusy(true);
        setPull(56);
        navigator.vibrate?.(10);
        router.refresh();
        // The page streams in fresh data; give the spinner a moment so it reads as a refresh.
        setTimeout(() => {
          s.busy = false;
          setBusy(false);
          setPull(0);
          window.dispatchEvent(new Event("cr-refresh"));
        }, 900);
      } else setPull(0);
      s.locked = false;
    };

    window.addEventListener("touchstart", start, { passive: true });
    window.addEventListener("touchmove", move, { passive: false });
    window.addEventListener("touchend", end);
    window.addEventListener("touchcancel", end);
    return () => {
      window.removeEventListener("touchstart", start);
      window.removeEventListener("touchmove", move);
      window.removeEventListener("touchend", end);
      window.removeEventListener("touchcancel", end);
    };
  }, [router]);

  const ready = pull >= TRIGGER || busy;
  return (
    <div
      className={`ptr${busy ? " busy" : ""}${pull ? " shown" : ""}`}
      style={{ transform: `translate(-50%, ${pull - 48}px)`, opacity: Math.min(1, pull / 40) }}
      aria-hidden={!busy}
      role="status"
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"
        style={{ transform: busy || ready ? undefined : `rotate(${(pull / TRIGGER) * 180}deg)` }}>
        {busy ? <path d="M21 12a9 9 0 1 1-6.2-8.56" /> : <path d={ready ? "M5 12l5 5 9-10" : "M12 5v14M6 13l6 6 6-6"} />}
      </svg>
      {busy && <span className="sr-only">Refreshing</span>}
    </div>
  );
}
