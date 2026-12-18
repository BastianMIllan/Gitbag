"use client";

import { useState } from "react";
import HoldersList from "./holders-list";
import TradesList from "./trades-list";
import Thesis from "./thesis";

// Under the chart, like Fomo: Holders, Swaps and Thesis tabs.

type Tab = "holders" | "swaps" | "thesis";

type Props = { mint: string; pool: string; supply: number; priceUsd: number | null; symbol: string; devWallets: string[]; holderCount: number | null };

export default function CoinTabs({ mint, pool, supply, priceUsd, symbol, devWallets, holderCount }: Props) {
  const [tab, setTab] = useState<Tab>("holders");
  const [thesisN, setThesisN] = useState<number | null>(null);
  const tabs: [Tab, string, number | null][] = [
    ["holders", "Holders", holderCount],
    ["swaps", "Swaps", null],
    ["thesis", "Thesis", thesisN],
  ];
  return (
    <div className="tl">
      <div className="ctab-bar" role="tablist" aria-label="Coin activity">
        {tabs.map(([k, label, n]) => (
          <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => setTab(k)}>
            {label}
            {n !== null && <span>({n.toLocaleString("en")})</span>}
          </button>
        ))}
      </div>
      {tab === "holders" && <HoldersList mint={mint} priceUsd={priceUsd} pool={pool} devWallets={devWallets} />}
      {tab === "swaps" && <TradesList pool={pool} supply={supply} symbol={symbol} devWallets={devWallets} />}
      {/* Kept mounted so the tab can show its post count. */}
      <div hidden={tab !== "thesis"}>
        <Thesis mint={mint} onCount={setThesisN} />
      </div>
    </div>
  );
}
