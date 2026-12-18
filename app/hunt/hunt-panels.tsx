"use client";

import { useEffect, useState } from "react";

export const HUNT_VIEW_EVENT = "cr-hunt-view";

/**
 * Every Hunt tab arrives with the page, so switching tabs is instant: no trip to the server. A tab's
 * list is only put on the page the first time it's opened, and stays there (hidden) after that.
 */
export default function HuntPanels({ active, panels }: { active: string; panels: { key: string; node: React.ReactNode }[] }) {
  const [current, setCurrent] = useState(active);
  const [seen, setSeen] = useState(() => new Set([active]));
  useEffect(() => {
    setCurrent(active);
    setSeen((s) => (s.has(active) ? s : new Set(s).add(active)));
  }, [active]);
  useEffect(() => {
    const on = (e: Event) => {
      const key = (e as CustomEvent<string>).detail;
      setCurrent(key);
      setSeen((s) => (s.has(key) ? s : new Set(s).add(key)));
    };
    window.addEventListener(HUNT_VIEW_EVENT, on);
    return () => window.removeEventListener(HUNT_VIEW_EVENT, on);
  }, []);
  return (
    <>
      {panels.map((p) =>
        seen.has(p.key) ? (
          <div key={p.key} hidden={p.key !== current} role="tabpanel">
            {p.node}
          </div>
        ) : null,
      )}
    </>
  );
}
