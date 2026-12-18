"use client";

import { useEffect, useState } from "react";
import { getTrades, type Trade } from "./gecko";
import { ago, fmtAmount, fmtUsd } from "./fmt";

// Our own recent-trades list (from GeckoTerminal), in the app's colors.

const SHOW = 50;
const REFRESH_MS = 30_000;

export default function TradesList({ pool, supply, symbol, devWallets = [] }: { pool: string; supply: number; symbol: string; devWallets?: string[] }) {
  const [trades, setTrades] = useState<Trade[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [, tick] = useState(0);

  useEffect(() => {
    let stop = false;
    const load = async () => {
      try {
        const t = await getTrades(pool);
        if (!stop) setTrades(t.slice(0, SHOW));
      } catch {
        if (!stop) setFailed(true);
      }
    };
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), REFRESH_MS);
    const clock = setInterval(() => tick((n) => n + 1), 5000); // keep the "12s" ages moving
    return () => {
      stop = true;
      clearInterval(t);
      clearInterval(clock);
    };
  }, [pool]);

  const dev = new Set(devWallets);
  return (
    <div>
      {!trades && !failed && <p className="muted sm tl-msg">Loading trades…</p>}
      {!trades && failed && <p className="muted sm tl-msg">Trades couldn&apos;t load right now.</p>}
      {trades && trades.length === 0 && <p className="muted sm tl-msg">No trades in the last 24 hours.</p>}
      {trades && trades.length > 0 && (
        <table className="tl-table">
          <thead>
            <tr>
              <th>Age</th>
              <th>Type</th>
              <th className="r">USD</th>
              <th className="r">{symbol}</th>
              <th className="r">MC</th>
              <th className="r">Trader</th>
            </tr>
          </thead>
          <tbody>
            {trades.map((t) => (
              <tr key={t.id} className={t.buy ? "buy" : "sell"}>
                <td className="muted">{ago(t.time)}</td>
                <td className="tl-kind">{t.buy ? "Buy" : "Sell"}</td>
                <td className="r tl-usd">{fmtUsd(t.usd)}</td>
                <td className="r">{fmtAmount(t.tokens)}</td>
                <td className="r muted">{fmtUsd(t.priceUsd * supply)}</td>
                <td className="r">
                  <a href={`https://solscan.io/tx/${t.tx}`} target="_blank" rel="noreferrer" className="tl-trader" data-tip="Open this trade on Solscan">
                    {dev.has(t.trader) && <span className="tl-devtag">DEV</span>}
                    {t.trader.slice(0, 4)}…{t.trader.slice(-4)}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
