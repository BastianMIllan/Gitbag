"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { fmtNum } from "@/lib/format";
import { playBing, playGold, soundOn } from "./claim-sound";

type Pop = { sig: string; id: string; login: string; amount: number; ts: number; first: boolean };

const POLL_MS = 20_000;
const SHOW_MS = 7_000;

/**
 * On pages that don't list live claims (Hunt, Top devs, How it works, dev profiles…), a new claim
 * pops up at the top center: who claimed and how much. Live and coin pages already show claims.
 */
export default function ClaimPopup() {
  const path = usePathname() ?? "/";
  const off = path === "/" || path.startsWith("/coin/");
  const [pop, setPop] = useState<Pop | null>(null);
  const seen = useRef<number | null>(null);

  useEffect(() => {
    if (off) return;
    let stop = false;
    let hide: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/claims/latest", { cache: "no-store" });
        const { claims } = (await r.json()) as { claims: Pop[] };
        if (stop || !claims?.length) return;
        const newest = claims[0].ts;
        // The first answer only sets the baseline: no popup for claims that were already there.
        if (seen.current === null) { seen.current = newest; return; }
        const fresh = claims.filter((c) => c.ts > (seen.current ?? 0));
        seen.current = Math.max(seen.current, newest);
        if (!fresh.length) return;
        const top = fresh.find((c) => c.first) ?? fresh[0];
        setPop(top);
        if (soundOn()) (top.first ? playGold : playBing)();
        clearTimeout(hide);
        hide = setTimeout(() => setPop(null), SHOW_MS);
      } catch {
        /* offline or busy: try again next round */
      }
    };
    void tick();
    const t = setInterval(tick, POLL_MS);
    return () => { stop = true; clearInterval(t); clearTimeout(hide); };
  }, [off]);

  if (off || !pop) return null;
  return (
    <div className="claim-pop" role="status">
      <Link href={`/dev/${pop.id}`} className={`claim-pop-in${pop.first ? " first" : ""}`} onClick={() => setPop(null)}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={`https://avatars.githubusercontent.com/u/${pop.id}?s=64`} alt="" width={32} height={32} />
        <span>
          <b>{pop.login}</b> {pop.first ? "claimed for the first time" : "just claimed"}
        </span>
        <span className="claim-pop-amt">+{fmtNum(pop.amount)} SOL</span>
      </Link>
      <button type="button" className="claim-pop-x" aria-label="Dismiss" onClick={() => setPop(null)}>×</button>
    </div>
  );
}
