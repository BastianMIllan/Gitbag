"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import CopyButton from "../copy-button";
import { useAppWallets, type AppWallet } from "../wallet/wallets";
import { getHoldings, getQuote, LAMPORTS, runTrade, toUnits, TRADE_FEE_PCT, type Holding, type Quote } from "./pump";

// The Buy/Sell box on a coin's page. Wallets come from the app-wide wallet layer (Privy); trades are
// built by our server straight on pump.fun (bonding curve) or PumpSwap (graduated coins), with
// GitBag's 1% inside the same transaction. With several wallets picked in Portfolio, a buy spends the amount from EACH of them and a
// sell sells the same percentage from each.

const BUY_PRESETS = ["0.1", "0.5", "1", "2"];
const SELL_PRESETS = [25, 50, 75, 100];
const FEE_RESERVE = 0.01; // SOL kept back for network fees and the token account rent

type Props = { mint: string; symbol: string };

export default function TradePanel(props: Props) {
  const w = useAppWallets();
  return (
    <TradeUI
      {...props}
      setup={!w.enabled}
      loading={!w.ready}
      authed={w.authed}
      wallets={w.selected}
      onLogin={w.login}
      onLogout={w.logout}
    />
  );
}

const fmt = (n: number, max = 4) =>
  n >= 1e6 ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(n) : n.toLocaleString("en", { maximumFractionDigits: max });

function TradeUI({
  mint,
  symbol,
  setup,
  loading,
  authed,
  wallets = [],
  onLogin,
  onLogout,
}: Props & { setup?: boolean; loading?: boolean; authed?: boolean; wallets?: AppWallet[]; onLogin?: () => void; onLogout?: () => void }) {
  const [side, setSide] = useState<"buy" | "sell">("buy");
  const [amount, setAmount] = useState("");
  const [decimals, setDecimals] = useState(6);
  const [quote, setQuote] = useState<Quote | null>(null);
  const [quoting, setQuoting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<{ sig: string; text: string } | null>(null);
  const [holdings, setHoldings] = useState<Record<string, Holding> | null>(null);
  const wallet = wallets[0] ?? null;
  const many = wallets.length > 1;
  const addrKey = wallets.map((x) => x.address).join(",");


  const refresh = useCallback(async () => {
    if (!addrKey) return setHoldings(null);
    try {
      setHoldings(await getHoldings(addrKey.split(","), mint));
    } catch {
      /* keep the last balances */
    }
  }, [addrKey, mint]);
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 20_000);
    return () => clearInterval(t);
  }, [refresh]);

  // Per picked wallet: its SOL and its raw balance of this coin.
  const per = wallets.map((x) => {
    const h = holdings?.[x.address];
    return { w: x, sol: h?.sol ?? 0, acc: h && BigInt(h.amount) > BigInt(0) ? { amount: h.amount, uiAmount: h.uiAmount } : undefined };
  });
  const sol = Math.min(...(per.length ? per.map((p) => p.sol) : [0])); // a buy needs the amount in every wallet
  const tokenAcc = per[0]?.acc;
  const tokenBal = per.reduce((t, p) => t + (p.acc?.uiAmount ?? 0), 0);
  const [sellPct, setSellPct] = useState<number | null>(null);

  const units = useMemo(() => toUnits(amount, side === "buy" ? 9 : decimals), [amount, side, decimals]);

  // Live price preview while they type (no wallet needed).
  const ctrl = useRef<AbortController | null>(null);
  useEffect(() => {
    setQuote(null);
    setError(null);
    if (!units) return;
    const t = setTimeout(async () => {
      ctrl.current?.abort();
      const c = (ctrl.current = new AbortController());
      setQuoting(true);
      try {
        const o = await getQuote(mint, side, units, c.signal);
        if (!c.signal.aborted) {
          setQuote(o);
          setDecimals(o.decimals);
        }
      } catch (e) {
        if (!c.signal.aborted) setError(e instanceof Error ? e.message : "No price right now");
      } finally {
        if (!c.signal.aborted) setQuoting(false);
      }
    }, 600);
    return () => clearTimeout(t);
  }, [units, side, mint]);

  const out = quote ? Number(quote.amountOut) / (side === "buy" ? 10 ** quote.decimals : LAMPORTS) : null;
  const amtNum = Number(amount) || 0;
  const short =
    holdings && units
      ? side === "buy"
        ? amtNum + FEE_RESERVE > sol && "Not enough SOL (keep about 0.01 for fees)"
        : many
          ? sellPct === null && "With several wallets, pick a percentage to sell"
          : amtNum > tokenBal + 1e-9 && `You only have ${fmt(tokenBal)} ${symbol}`
      : false;

  async function trade() {
    if (!wallets.length || !units) return;
    setBusy(true);
    setError(null);
    setDone(null);
    let ok = 0, got = 0, lastSig = "";
    const fails: string[] = [];
    for (const p of per) {
      // A sell by percentage works out each wallet's own share of the coin.
      let amt: bigint | null = units;
      if (side === "sell" && many) {
        if (!p.acc || sellPct === null) continue;
        amt = sellPct === 100 ? BigInt(p.acc.amount) : (BigInt(p.acc.amount) * BigInt(sellPct)) / BigInt(100);
        if (amt <= BigInt(0)) continue;
      }
      try {
        const r = await runTrade(p.w, mint, side, amt);
        ok++;
        lastSig = r.signature;
        got += Number(r.quote.amountOut) / (side === "buy" ? 10 ** r.quote.decimals : LAMPORTS);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        fails.push(`${many ? `${p.w.name}: ` : ""}${/reject|denied|cancel/i.test(msg) ? "cancelled" : msg}`);
        if (/reject|denied|cancel/i.test(msg)) break; // they said no: don't ask the next wallet
      }
    }
    if (ok) {
      const what = side === "buy" ? `Bought ${fmt(got)} ${symbol}` : `Sold for ${fmt(got)} SOL`;
      setDone({ sig: lastSig, text: many ? `${what} across ${ok} wallet${ok > 1 ? "s" : ""}` : what });
      setAmount("");
      setSellPct(null);
      setTimeout(refresh, 1500);
    }
    if (fails.length) setError(fails.length === 1 && !many && fails[0] === "cancelled" ? "You cancelled the trade" : fails.join(" · "));
    setBusy(false);
  }

  // The phone Buy/Sell bar opens this box on the side that was tapped.
  useEffect(() => {
    const on = (e: Event) => {
      const s = (e as CustomEvent<"buy" | "sell">).detail;
      if (s === "buy" || s === "sell") {
        setSide(s);
        setAmount("");
        setSellPct(null);
        setDone(null);
      }
    };
    window.addEventListener("cr-trade-side", on);
    return () => window.removeEventListener("cr-trade-side", on);
  }, []);

  const pick = (v: string) => {
    setAmount(v);
    setSellPct(null);
    setDone(null);
  };
  const pickPct = (p: number) => {
    if (many) {
      // Each wallet sells its own share; the box shows the total.
      const total = per.reduce((t, x) => t + (x.acc?.uiAmount ?? 0), 0) * (p / 100);
      setAmount(total ? String(Number(total.toFixed(decimals))) : "");
      setSellPct(p);
      setDone(null);
      return;
    }
    if (!tokenAcc) return;
    // Use the exact raw balance for 100% so no dust is left behind.
    const raw = p === 100 ? BigInt(tokenAcc.amount) : (BigInt(tokenAcc.amount) * BigInt(p)) / BigInt(100);
    const s = raw.toString().padStart(decimals + 1, "0");
    pick(`${s.slice(0, -decimals) || "0"}.${s.slice(-decimals)}`.replace(/\.?0+$/, ""));
  };

  const buy = side === "buy";
  let action: React.ReactNode;
  if (setup) action = <button className="tp-go" disabled>Trading isn&apos;t switched on yet</button>;
  else if (loading) action = <button className="tp-go" disabled>Loading…</button>;
  else if (!authed) action = <button className={`tp-go ${side}`} onClick={onLogin}>Log in to trade</button>;
  else if (!wallet) action = <button className="tp-go" disabled>Setting up your wallet…</button>;
  else
    action = (
      <button className={`tp-go ${side}`} onClick={trade} disabled={busy || !units || !quote || Boolean(short)}>
        {busy ? "Confirming…" : `${buy ? "Buy" : "Sell"} ${symbol}${many ? ` · ${wallets.length} wallets` : ""}`}
      </button>
    );

  return (
    <div className="card trade-panel">
      <div className="tp-tabs" role="tablist">
        <button role="tab" aria-selected={buy} className={buy ? "on buy" : ""} onClick={() => (setSide("buy"), pick(""))}>Buy</button>
        <button role="tab" aria-selected={!buy} className={!buy ? "on sell" : ""} onClick={() => (setSide("sell"), pick(""))}>Sell</button>
      </div>

      <label className="tp-amt">
        <input
          inputMode="decimal"
          placeholder="0.0"
          value={amount}
          onChange={(e) => pick(e.target.value.replace(",", "."))}
          aria-label={buy ? "Amount of SOL to spend" : `Amount of ${symbol} to sell`}
        />
        <span>{buy ? "SOL" : symbol}</span>
      </label>
      <div className="tp-presets">
        {buy
          ? BUY_PRESETS.map((v) => <button key={v} onClick={() => pick(v)}>{v} SOL</button>)
          : SELL_PRESETS.map((p) => <button key={p} onClick={() => pickPct(p)} disabled={!tokenBal} className={sellPct === p ? "on" : undefined}>{p}%</button>)}
      </div>

      <div className="tp-quote">
        <span className="muted">You get</span>
        <b>{quoting ? "…" : out !== null ? `≈ ${fmt(out)} ${buy ? symbol : "SOL"}` : "—"}</b>
      </div>
      {quote && (
        <div className="tp-quote tp-fee">
          <span className="muted">Fee</span>
          <span>{TRADE_FEE_PCT}%</span>
        </div>
      )}

      {action}
      {(short || error) && <p className="tp-err">{short || error}</p>}
      {done && (
        <p className="tp-ok">
          {done.text} ·{" "}
          <a href={`https://solscan.io/tx/${done.sig}`} target="_blank" rel="noreferrer">View on Solscan</a>
        </p>
      )}

      {authed && wallet && (
        <div className="tp-wallet">
          <div className="tp-bal">
            <span>{fmt(many ? per.reduce((t, x) => t + x.sol, 0) : sol)} SOL</span>
            <span>{fmt(tokenBal)} {symbol}</span>
          </div>
          <div className="tp-addr">
            {many ? (
              <span className="muted">Trading with {wallets.length} wallets</span>
            ) : (
              <>
                <span className="muted">{wallet.name}</span>
                <CopyButton text={wallet.address} label={`${wallet.address.slice(0, 4)}…${wallet.address.slice(-4)}`} inline />
              </>
            )}
            <Link className="tp-out" href="/portfolio">Wallets</Link>
            <button className="tp-out" onClick={onLogout}>Log out</button>
          </div>
        </div>
      )}
      <p className="tp-fine muted">{quote?.venue === "pool" ? "Trades on PumpSwap" : "Trades on pump.fun"} · max slippage 10%</p>
    </div>
  );
}
