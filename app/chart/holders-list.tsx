"use client";

import { useEffect, useState } from "react";
import { fmtAmount, fmtUsd } from "./fmt";

// The coin's biggest holders (read from Solana by our server), refreshed every minute.

type Holder = { wallet: string; amount: number; pct: number };

const REFRESH_MS = 60_000;

export default function HoldersList({ mint, priceUsd, pool, devWallets }: { mint: string; priceUsd: number | null; pool: string; devWallets: string[] }) {
  const [rows, setRows] = useState<Holder[] | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const r = await fetch(`/api/holders?mint=${mint}`);
        if (!r.ok) throw new Error();
        const { holders } = (await r.json()) as { holders: Holder[] };
        if (!stop) setRows(holders);
      } catch {
        if (!stop) setFailed(true);
      }
    };
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), REFRESH_MS);
    return () => {
      stop = true;
      clearInterval(t);
    };
  }, [mint]);

  if (!rows) return <p className="muted sm tl-msg">{failed ? "Holders couldn't load right now." : "Loading holders…"}</p>;
  if (!rows.length) return <p className="muted sm tl-msg">No holders found.</p>;
  const dev = new Set(devWallets);
  const top = rows[0].pct || 1;
  return (
    <table className="tl-table hl-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Wallet</th>
          <th className="r">Amount</th>
          <th className="r">Value</th>
          <th className="hl-share-h">Share</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((h, i) => (
          <tr key={h.wallet}>
            <td className="muted">{i + 1}</td>
            <td>
              <a href={`https://solscan.io/account/${h.wallet}`} target="_blank" rel="noreferrer" className="tl-trader" data-tip="Open this wallet on Solscan">
                {h.wallet === pool && <span className="tl-pooltag">POOL</span>}
                {dev.has(h.wallet) && <span className="tl-devtag">DEV</span>}
                {h.wallet.slice(0, 4)}…{h.wallet.slice(-4)}
              </a>
            </td>
            <td className="r">{fmtAmount(h.amount)}</td>
            <td className="r">{priceUsd ? fmtUsd(h.amount * priceUsd) : "—"}</td>
            <td className="hl-share">
              <span className="hl-bar"><i style={{ width: `${Math.max(2, (h.pct / top) * 100)}%` }} /></span>
              <b>{h.pct.toFixed(2)}%</b>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
