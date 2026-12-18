"use client";

import { useEffect, useState } from "react";
import { IconEye } from "./icons";

const EVERY_MS = 15_000;

// One id per browser tab, so a reload doesn't count the same person twice.
function tabId() {
  try {
    let id = sessionStorage.getItem("watch_id");
    if (!id) sessionStorage.setItem("watch_id", (id = crypto.randomUUID().replace(/-/g, "")));
    return id;
  } catch {
    return crypto.randomUUID().replace(/-/g, "");
  }
}

/** "👁 12": how many people have this coin's page open right now (you included). */
export default function Watchers({ mint }: { mint: string }) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const id = tabId();
    let stop = false;
    const ping = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/watch", { method: "POST", body: JSON.stringify({ mint, id }), cache: "no-store" });
        if (r.ok && !stop) setCount(((await r.json()) as { count: number }).count);
      } catch {
        /* offline for a moment: keep the last number */
      }
    };
    const bye = () => navigator.sendBeacon?.("/api/watch", JSON.stringify({ mint, id, leave: true }));
    const onVis = () => (document.visibilityState === "visible" ? void ping() : bye());
    void ping();
    const t = setInterval(ping, EVERY_MS);
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("pagehide", bye);
    return () => {
      stop = true;
      clearInterval(t);
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("pagehide", bye);
      bye();
    };
  }, [mint]);

  if (count === null) return null;
  return (
    <span className="ct-watch" data-tip={`${count} ${count === 1 ? "person is" : "people are"} watching this chart on GitBag right now`}>
      <IconEye size={13} /> {count}
    </span>
  );
}
