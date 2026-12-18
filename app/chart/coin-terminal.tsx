"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { findPool } from "./gecko";
import type { ClaimMark } from "./coin-chart";
import CoinTabs from "./coin-tabs";

// The chart library only runs in the browser, so it loads after the page shows.
const CoinChart = dynamic(() => import("./coin-chart"), { ssr: false, loading: () => <div className="cc cc-skel" /> });

type Props = {
  mint: string;
  pool: string | null; // from our market data when we have it; otherwise looked up here
  supply: number;
  priceUsd: number | null;
  holderCount: number | null;
  symbol: string;
  claims: ClaimMark[];
  dev: { id: string; login: string } | null;
  devWallets: string[];
};

/** Our chart with the Holders / Swaps / Thesis tabs under it. */
export default function CoinTerminal({ mint, pool: known, supply, priceUsd, holderCount, symbol, claims, dev, devWallets }: Props) {
  const [pool, setPool] = useState<string | null | undefined>(known ?? undefined);
  useEffect(() => {
    if (known) return;
    findPool(mint).then(setPool, () => setPool(null));
  }, [mint, known]);

  if (pool === null) return <div className="chart-box empty"><p className="muted">No chart yet: this coin hasn&apos;t traded on a pool we can read.</p></div>;
  if (pool === undefined) return <div className="cc cc-skel" />;
  return (
    <>
      <CoinChart pool={pool} supply={supply} claims={claims} dev={dev} />
      <CoinTabs mint={mint} pool={pool} supply={supply} priceUsd={priceUsd} symbol={symbol} devWallets={devWallets} holderCount={holderCount} />
    </>
  );
}
