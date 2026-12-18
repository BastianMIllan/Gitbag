"use client";

import { useEffect } from "react";

/*
 * Phones: bottom sheets that slide up over the coin page, like a trading app. One is Buy/Sell (opened from
 * the bar pinned above the tab bar), one is the dev and their repo (opened from the strip under the coin).
 * On wider screens a sheet is just its normal content in the right column.
 */
type SheetName = "trade" | "dev";
export const openSheet = (name: SheetName) => {
  document.body.dataset.sheet = name;
};
export const closeSheets = () => {
  delete document.body.dataset.sheet;
};

function useSheetKeys() {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && closeSheets();
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("keydown", esc);
      closeSheets();
    };
  }, []);
}

function Sheet({ name, title, children }: { name: SheetName; title?: string; children: React.ReactNode }) {
  return (
    <div className={`sheet sheet-${name}`} id={name}>
      <div className="sheet-grip">
        <i aria-hidden />
        {title && <b>{title}</b>}
        <button type="button" onClick={closeSheets} aria-label="Close">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden>
            <path d="M6 6l12 12M18 6L6 18" />
          </svg>
        </button>
      </div>
      {children}
    </div>
  );
}

/** Wraps the Buy/Sell box. */
export function TradeDock({ children }: { children: React.ReactNode }) {
  useSheetKeys();
  return <Sheet name="trade">{children}</Sheet>;
}

/** Wraps the dev's card, repo and README. */
export function DevDock({ children }: { children: React.ReactNode }) {
  return <Sheet name="dev" title="Dev & repo">{children}</Sheet>;
}

/** A tap target that opens the dev sheet (the strip under the coin's header, on phones). */
export function OpenDev({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <button type="button" className={className} onClick={() => openSheet("dev")}>
      {children}
    </button>
  );
}

/** The bar pinned at the bottom of a coin page on phones: market cap, then Buy and Sell. */
export function MobileTradeBar({ symbol, price, change }: { symbol: string; price: string | null; change: number | null }) {
  const open = (side: "buy" | "sell") => {
    window.dispatchEvent(new CustomEvent("cr-trade-side", { detail: side }));
    openSheet("trade");
  };
  return (
    <>
      <div className="sheet-backdrop" onClick={closeSheets} aria-hidden />
      <div className="mtb" role="region" aria-label={`Trade ${symbol}`}>
        <div className="mtb-px">
          <span className="mtb-l">MC</span>
          <b>{price ?? "—"}</b>
          {change !== null && <span className={change >= 0 ? "pos" : "neg"}>{`${change > 0 ? "+" : ""}${change.toFixed(Math.abs(change) < 10 ? 1 : 0)}%`}</span>}
        </div>
        <button type="button" className="mtb-buy" onClick={() => open("buy")}>Buy</button>
        <button type="button" className="mtb-sell" onClick={() => open("sell")}>Sell</button>
      </div>
    </>
  );
}
