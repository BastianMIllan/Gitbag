"use client";

import { useState } from "react";
import type { PoolFlow, WindowKey } from "@/lib/gecko";
import { fmtUsd } from "./fmt";

// Right-panel stats like Fomo's: price change per window, then buys vs sells and buyers vs sellers.

const WINDOWS: [WindowKey, string][] = [["m5", "5M"], ["h1", "1H"], ["h6", "6H"], ["h24", "24H"]];

function Split({ left, right, l, r, money }: { left: string; right: string; l: number; r: number; money?: boolean }) {
  const total = l + r;
  const pct = total ? (l / total) * 100 : 50;
  const show = (n: number) => (money ? fmtUsd(n) : n.toLocaleString("en"));
  return (
    <div className="fc-split">
      <div className="fc-split-l"><b>{show(l)}</b> {left}</div>
      <div className="fc-split-r"><b>{show(r)}</b> {right}</div>
      <div className="fc-bars">
        <i className="up" style={{ flexBasis: `${pct}%` }} />
        <i className="down" style={{ flexBasis: `${100 - pct}%` }} />
      </div>
    </div>
  );
}

export default function FlowCard({ flow }: { flow: PoolFlow }) {
  const [w, setW] = useState<WindowKey>("h24");
  const f = flow[w];
  return (
    <div className="card flow-card">
      <div className="fc-wins" role="tablist" aria-label="Time window">
        {WINDOWS.map(([k, label]) => {
          const ch = flow[k].change;
          return (
            <button key={k} role="tab" aria-selected={w === k} className={w === k ? "on" : ""} onClick={() => setW(k)}>
              <span>{label}</span>
              <b className={ch === null ? "muted" : ch < 0 ? "neg" : "pos"}>{ch === null ? "—" : `${ch > 0 ? "+" : ""}${ch.toFixed(2)}%`}</b>
            </button>
          );
        })}
      </div>
      <Split left="buys" right="sells" l={f.buys} r={f.sells} />
      <Split left="buyers" right="sellers" l={f.buyers} r={f.sellers} />
      <div className="fc-vol"><span className="muted">Volume</span><b>{fmtUsd(f.volume)}</b></div>
    </div>
  );
}
