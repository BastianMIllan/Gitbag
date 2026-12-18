"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect, useRef, useState } from "react";
import { HUNT_TABS_COOKIE } from "@/lib/hunt-tabs";
import { HUNT_VIEW_EVENT } from "./hunt-panels";

type Tab = { key: string; label: string };

/**
 * Hunt's tabs. Drag one to move it (with a mouse, or press and hold on a phone, then slide); the order
 * is kept in a cookie, so it sticks across visits and the first tab is what opens on Hunt.
 */
export default function HuntTabs({ tabs, active }: { tabs: Tab[]; active: string }) {
  const router = useRouter();
  const [order, setOrder] = useState(tabs);
  const [dragging, setDragging] = useState<string | null>(null);
  const [current, setCurrent] = useState(active);
  useEffect(() => setCurrent(active), [active]);
  const box = useRef<HTMLDivElement>(null);
  const drag = useRef<string | null>(null); // the tab being moved, readable from the touch listeners
  const orderRef = useRef(order);
  const moved = useRef(false);
  const noClick = useRef(false);
  useEffect(() => setOrder(tabs), [tabs]);
  useEffect(() => { orderRef.current = order; }, [order]);

  const start = (key: string) => {
    drag.current = key;
    moved.current = false;
    setDragging(key);
  };
  const moveTo = (over: string | null | undefined) => {
    const from0 = drag.current;
    if (!from0 || !over || from0 === over) return;
    setOrder((list) => {
      const from = list.findIndex((t) => t.key === from0);
      const to = list.findIndex((t) => t.key === over);
      if (from < 0 || to < 0) return list;
      const next = [...list];
      next.splice(to, 0, next.splice(from, 1)[0]);
      moved.current = true;
      return next;
    });
  };
  const finish = () => {
    drag.current = null;
    setDragging(null);
    if (!moved.current) return;
    document.cookie = `${HUNT_TABS_COOKIE}=${orderRef.current.map((t) => t.key).join(".")}; path=/; max-age=31536000; samesite=lax`;
    startTransition(() => router.refresh());
  };

  // Touch: hold a tab for a moment to pick it up, then slide. A quick swipe still scrolls the tab row.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let x0 = 0, y0 = 0;
    const keyAt = (x: number, y: number) => (document.elementFromPoint(x, y)?.closest("a[data-key]") as HTMLElement | null)?.dataset.key;
    const onStart = (e: TouchEvent) => {
      const t = e.touches[0];
      const key = (e.target as HTMLElement).closest<HTMLElement>("a[data-key]")?.dataset.key;
      if (!t || !key || e.touches.length > 1) return;
      x0 = t.clientX; y0 = t.clientY;
      timer = setTimeout(() => {
        start(key);
        navigator.vibrate?.(15);
      }, 280);
    };
    const onMove = (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t) return;
      if (!drag.current) {
        if (Math.hypot(t.clientX - x0, t.clientY - y0) > 8) clearTimeout(timer); // it's a scroll
        return;
      }
      e.preventDefault(); // holding a tab: don't scroll the page or the row
      moveTo(keyAt(t.clientX, t.clientY));
      // Near either edge of the row, scroll it so tabs further along can be reached.
      const r = el.getBoundingClientRect();
      if (t.clientX < r.left + 24) el.scrollLeft -= 8;
      else if (t.clientX > r.right - 24) el.scrollLeft += 8;
    };
    const onEnd = () => {
      clearTimeout(timer);
      if (!drag.current) return;
      noClick.current = true; // the tap that ends a drag isn't a click on the tab
      setTimeout(() => (noClick.current = false), 400);
      finish();
    };
    el.addEventListener("touchstart", onStart, { passive: true });
    el.addEventListener("touchmove", onMove, { passive: false });
    el.addEventListener("touchend", onEnd);
    el.addEventListener("touchcancel", onEnd);
    return () => {
      clearTimeout(timer);
      el.removeEventListener("touchstart", onStart);
      el.removeEventListener("touchmove", onMove);
      el.removeEventListener("touchend", onEnd);
      el.removeEventListener("touchcancel", onEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={box} className="seg seg-scroll hunt-tabs-drag" role="tablist" title="Drag the tabs to put them in your own order (on a phone, press and hold)">
      {order.map((t) => (
        <Link
          key={t.key}
          data-key={t.key}
          href={`/hunt?view=${t.key}`}
          scroll={false}
          draggable
          aria-selected={t.key === current}
          className={[t.key === current ? "on" : "", dragging === t.key ? "dragging" : ""].join(" ").trim() || undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey) return; // open in a new tab as usual
            e.preventDefault();
            if (noClick.current) return;
            // Instant: every tab's list is already on the page. The address follows so a reload keeps the tab.
            setCurrent(t.key);
            window.history.replaceState(null, "", `/hunt?view=${t.key}`);
            window.dispatchEvent(new CustomEvent(HUNT_VIEW_EVENT, { detail: t.key }));
          }}
          onContextMenu={(e) => { if (drag.current) e.preventDefault(); }}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setData("text/plain", t.key);
            start(t.key);
          }}
          onDragEnter={() => moveTo(t.key)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => e.preventDefault()}
          onDragEnd={finish}
        >
          {t.label}
        </Link>
      ))}
    </div>
  );
}
