"use client";

import dynamic from "next/dynamic";

// The trading box pulls in Privy's wallet code, which is large, so it loads on its own after the page
// shows, and only on coin pages.
const TradePanel = dynamic(() => import("./trade-panel"), {
  ssr: false,
  loading: () => <div className="card trade-panel tp-skel" aria-hidden />,
});

export default function TradeBox({ mint, symbol }: { mint: string; symbol: string }) {
  return <TradePanel mint={mint} symbol={symbol} />;
}
