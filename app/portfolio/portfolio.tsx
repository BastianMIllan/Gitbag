"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import CoinLogo from "../coin-logo";
import CopyButton from "../copy-button";
import { useAppWallets, type AppWallet } from "../wallet/wallets";
import { fromBase64, getHoldings, runTrade, toBase64 } from "../trade/pump";
import type { Position, Trade, WalletPortfolio, Window } from "@/lib/portfolio";
import {
  IArchive, IBars, IBridge, IBuy, ICalendar, ICard, ICopy, IDeposit, IDown, IEye, IEyeOff, IFolder, IGrip, IHelp, IMerge, IMore,
  IOut, IPen, IPlus, IRight, ISearch, IShare, ISol, ISort, ISplit, IStar, ITransfer, IWallet, IWithdraw, IZap,
} from "./icons";

type WP = WalletPortfolio & { error?: string; name?: string };
type Data = { solUsd: number | null; historyTxs: number; wallets: WP[] };
type Span = "1d" | "7d" | "30d" | "all";
type Held = Position & { wallets: string[] };
type SendMode = "withdraw" | "transfer" | "consolidate" | "distribute";
type ModalState =
  | { k: "deposit" }
  | { k: "send"; mode: SendMode; from?: string }
  | { k: "rename"; address: string }
  | { k: "calendar"; wallet?: string }
  | { k: "card" };
type Listed = { address: string; name: string; wallet?: AppWallet };

const SPANS: [Span, string][] = [["1d", "1D"], ["7d", "7D"], ["30d", "30D"], ["all", "All"]];
const REFRESH_MS = 20_000;
const BRIDGE_URL = "https://portalbridge.com/";

const short = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const num = (n: number, max = 2) =>
  Math.abs(n) >= 1e4 ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(n) : n.toLocaleString("en", { maximumFractionDigits: max });
const usd = (n: number | null | undefined) => (n === null || n === undefined || !Number.isFinite(n) ? "—" : `${n < 0 ? "-" : ""}$${num(Math.abs(n), Math.abs(n) < 1 ? 4 : 2)}`);
/** Short dollars, GMGN-style: $1.4K, $16.9K. */
const cmp = (n: number | null | undefined) =>
  n === null || n === undefined || !Number.isFinite(n) ? "—" : `${n < 0 ? "-" : ""}$${Math.abs(n) >= 1000 ? new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 }).format(Math.abs(n)) : num(Math.abs(n))}`;
const signed = (n: number) => `${n >= 0 ? "+" : "-"}$${num(Math.abs(n))}`;
const pct = (n: number | null) => (n === null || !Number.isFinite(n) ? "" : `${n >= 0 ? "+" : ""}${num(n, 1)}%`);
const pnlClass = (n: number | null | undefined) => (n === null || n === undefined ? "" : n > 0 ? "up" : n < 0 ? "down" : "");
function ago(ms: number | null) {
  if (!ms) return "—";
  const s = Math.max(0, (Date.now() - ms) / 1000);
  return s < 60 ? `${Math.floor(s)}s` : s < 3600 ? `${Math.floor(s / 60)}m` : s < 86400 ? `${Math.floor(s / 3600)}h` : `${Math.floor(s / 86400)}d`;
}
const hue = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 360;

/** A list kept in this browser (favorites, hidden coins, wallet order…). Read after the first render. */
function useStored<T>(key: string, init: T): [T, (v: T) => void] {
  const [v, setV] = useState<T>(init);
  useEffect(() => {
    try {
      const raw = localStorage.getItem(key);
      if (raw) setV(JSON.parse(raw));
    } catch {
      /* ignore */
    }
  }, [key]);
  const set = useCallback((next: T) => {
    setV(next);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }, [key]);
  return [v, set];
}
const flip = (list: string[], x: string) => (list.includes(x) ? list.filter((y) => y !== x) : [...list, x]);

/** Positions of several wallets added up per coin. */
function merge(list: WP[]): { held: Held[]; closed: Position[]; trades: (Trade & { wallet: string })[]; daily: Record<string, number> } {
  const held = new Map<string, Held>();
  const closed = new Map<string, Position>();
  const daily: Record<string, number> = {};
  const add = (a: number | null, b: number | null) => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  for (const w of list) {
    if (w.error) continue;
    for (const [d, v] of Object.entries(w.daily ?? {})) daily[d] = (daily[d] ?? 0) + v;
    for (const p of w.positions) {
      const cur = held.get(p.mint);
      if (!cur) {
        held.set(p.mint, { ...p, wallets: [w.address] });
        continue;
      }
      held.set(p.mint, {
        ...cur,
        amount: cur.amount + p.amount,
        valueUsd: add(cur.valueUsd, p.valueUsd),
        valueSol: add(cur.valueSol, p.valueSol),
        boughtSol: cur.boughtSol + p.boughtSol,
        boughtTokens: cur.boughtTokens + p.boughtTokens,
        soldSol: cur.soldSol + p.soldSol,
        soldTokens: cur.soldTokens + p.soldTokens,
        realizedSol: cur.realizedSol + p.realizedSol,
        costSol: (cur.costSol ?? 0) + (p.costSol ?? 0),
        unrealizedSol: add(cur.unrealizedSol, p.unrealizedSol),
        pnlSol: add(cur.pnlSol, p.pnlSol),
        firstAt: Math.min(cur.firstAt ?? Infinity, p.firstAt ?? Infinity) === Infinity ? null : Math.min(cur.firstAt ?? Infinity, p.firstAt ?? Infinity),
        lastAt: Math.max(cur.lastAt ?? 0, p.lastAt ?? 0) || null,
        wallets: [...cur.wallets, w.address],
      });
    }
    for (const p of w.closed) {
      const cur = closed.get(p.mint);
      if (!cur) closed.set(p.mint, { ...p });
      else {
        cur.boughtSol += p.boughtSol;
        cur.soldSol += p.soldSol;
        cur.realizedSol += p.realizedSol;
        cur.pnlSol = add(cur.pnlSol, p.pnlSol);
        cur.lastAt = Math.max(cur.lastAt ?? 0, p.lastAt ?? 0) || null;
      }
    }
  }
  for (const p of [...held.values(), ...closed.values()]) p.pnlPct = p.pnlSol !== null && p.boughtSol > 0 ? (p.pnlSol / p.boughtSol) * 100 : null;
  const trades = list.flatMap((w) => (w.error ? [] : w.trades.map((t) => ({ ...t, wallet: w.address })))).sort((a, b) => b.at - a.at);
  return { held: [...held.values()], closed: [...closed.values()].sort((a, b) => (b.lastAt ?? 0) - (a.lastAt ?? 0)), trades, daily };
}

/** Market cap the coin had at an average price, from today's price and market cap. */
function mcAt(p: Position, sol: number, tokens: number, solUsd: number | null) {
  if (!p.marketCap || !p.priceUsd || !tokens || !solUsd) return null;
  return ((sol * solUsd) / tokens) * (p.marketCap / p.priceUsd);
}

export default function Portfolio({ watch }: { watch: string[] | null }) {
  const w = useAppWallets();
  const router = useRouter();
  const mode: "own" | "watch" = watch ? "watch" : "own";
  const own = mode === "own";
  const canManage = mode === "own";

  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [span, setSpan] = useState<Span>("7d");
  const [tab, setTab] = useState<"holdings" | "history" | "closed">("holdings");
  const [filter, setFilter] = useState("");
  const [modal, setModal] = useState<ModalState | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [lookup, setLookup] = useState("");
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [showHidden, setShowHidden] = useState(false);
  const [wSort, setWSort] = useState<null | "vol" | "tokens" | "stable" | "sol">(null);
  const [hSort, setHSort] = useState<"value" | "bought" | "sold" | "unreal" | "pnl" | "held">("value");
  const [dragging, setDragging] = useState<string | null>(null);
  const [showSol, setShowSol] = useState(true);
  const [showStable, setShowStable] = useState(true);
  const [pick, setPick] = useState<string[] | null>(null); // watch selection (null = all)

  const [order, setOrder] = useStored<string[]>("cr-pf-order", []);
  const [archived, setArchived] = useStored<string[]>("cr-pf-archived", []);
  const [favs, setFavs] = useStored<string[]>("cr-pf-favs", []);
  const [hidden, setHidden] = useStored<string[]>("cr-pf-hidden", []);
  const [quick, setQuick] = useStored<number>("cr-pf-quick", 100);

  const flash = useCallback((m: string) => {
    setToast(m);
    setTimeout(() => setToast(null), 4000);
  }, []);

  // Every wallet we know about, before archive and ordering.
  const all: Listed[] = useMemo(() => {
    if (mode === "own") return w.wallets.map((x) => ({ address: x.address, name: x.name, wallet: x }));
    return watch!.map((a, i) => ({ address: a, name: watch!.length > 1 ? `Wallet ${i + 1}` : "Viewing" }));
  }, [mode, w.wallets, watch]);
  const addrKey = all.map((x) => x.address).join(",");

  const load = useCallback(async () => {
    if (!addrKey) return setData(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/portfolio?wallets=${addrKey}`, { cache: "no-store" });
      if (res.ok) {
        const j: Data = await res.json();
        // A missed SOL price lookup keeps the last one rather than blanking every dollar figure.
        setData((prev) => ({ ...j, solUsd: j.solUsd ?? prev?.solUsd ?? null }));
        setFailed(false);
      } else setFailed(true);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [addrKey]);
  useEffect(() => {
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && load(), REFRESH_MS);
    return () => clearInterval(t);
  }, [load]);
  // Pull to refresh on a phone reloads the wallets too (they're fetched here, not by the page).
  useEffect(() => {
    const on = () => void load();
    window.addEventListener("cr-refresh", on);
    return () => window.removeEventListener("cr-refresh", on);
  }, [load]);
  // Nothing loaded yet (a cold server): try again every few seconds rather than wait for the slow refresh.
  useEffect(() => {
    if (!failed || data) return;
    const t = setTimeout(() => void load(), 4000);
    return () => clearTimeout(t);
  }, [failed, data, load]);
  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    window.addEventListener("click", close);
    return () => window.removeEventListener("click", close);
  }, [menuFor]);

  const byAddr = useMemo(() => new Map((data?.wallets ?? []).map((x) => [x.address, x])), [data]);
  const solUsd = data?.solUsd ?? null;
  const toUsd = (sol: number | null | undefined) => (sol === null || sol === undefined || solUsd === null ? null : sol * solUsd);

  const archivedCount = all.filter((x) => archived.includes(x.address)).length;
  const listed = useMemo(() => {
    const vis = all.filter((x) => showArchived || !archived.includes(x.address));
    const rank = (a: string) => {
      const i = order.indexOf(a);
      return i < 0 ? 1e6 + all.findIndex((x) => x.address === a) : i;
    };
    const val = (x: Listed) => {
      const d = byAddr.get(x.address);
      if (!d || d.error) return -1;
      return wSort === "vol" ? d.windows[span].volumeSol : wSort === "tokens" ? d.positions.length : wSort === "stable" ? d.stableUsd ?? 0 : d.sol;
    };
    return [...vis].sort((a, b) => (wSort ? val(b) - val(a) : rank(a.address) - rank(b.address)));
  }, [all, archived, showArchived, order, wSort, byAddr, span]);

  const selectedSet = useMemo(() => {
    const base = own ? w.selected.map((x) => x.address) : pick ?? all.map((x) => x.address);
    return new Set(base.filter((a) => !archived.includes(a)));
  }, [own, w.selected, pick, all, archived]);
  const toggle = (a: string) => (own ? w.toggle(a) : setPick(flip(pick ?? all.map((x) => x.address), a)));
  const selectAll = (on: boolean) => (own ? w.selectAll(on) : setPick(on ? null : []));
  const allOn = listed.length > 0 && listed.every((x) => selectedSet.has(x.address));

  const chosen = useMemo(() => (data?.wallets ?? []).filter((x) => selectedSet.has(x.address)), [data, selectedSet]);
  const merged = useMemo(() => merge(chosen), [chosen]);

  const totals = useMemo(() => {
    let sol = 0, tokens = 0, stable = 0, unreal = 0, pnlAll = 0, boughtAll = 0;
    const win: Window = { volumeSol: 0, realizedSol: 0, trades: 0, wins: 0 };
    for (const x of chosen) {
      if (x.error) continue;
      sol += x.sol;
      tokens += x.tokensValueSol;
      stable += x.stableUsd ?? 0;
      for (const p of [...x.positions, ...x.closed]) {
        unreal += p.unrealizedSol ?? 0;
        pnlAll += p.pnlSol ?? 0;
        boughtAll += p.boughtSol;
      }
      const s = x.windows[span];
      win.volumeSol += s.volumeSol;
      win.realizedSol += s.realizedSol;
      win.trades += s.trades;
      win.wins += s.wins;
    }
    return { sol, tokens, stable, unreal, win, pnlAll, pnlPct: boughtAll > 0 ? (pnlAll / boughtAll) * 100 : null };
  }, [chosen, span]);

  // Sell part (the quick-sell %) of one coin from every picked wallet that holds it.
  const [selling, setSelling] = useState<string | null>(null);
  async function quickSell(p: Held) {
    if (!own) return;
    setSelling(p.mint);
    let ok = 0;
    const fails: string[] = [];
    for (const addr of p.wallets) {
      const aw = w.wallets.find((x) => x.address === addr);
      if (!aw) continue;
      try {
        const held = BigInt((await getHoldings([addr], p.mint))[addr]?.amount ?? "0");
        const amount = Math.round(quick) >= 100 ? held : (held * BigInt(Math.round(quick))) / BigInt(100);
        if (amount <= BigInt(0)) continue;
        await runTrade(aw, p.mint, "sell", amount);
        ok++;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (/reject|denied|cancel/i.test(msg)) break;
        fails.push(`${aw.name}: ${msg}`);
      }
    }
    setSelling(null);
    flash(ok ? `Sold ${quick}% of ${p.symbol} from ${ok} wallet${ok > 1 ? "s" : ""}${fails.length ? ` · ${fails.join(" · ")}` : ""}` : fails[0] ?? "Nothing was sold");
    setTimeout(load, 1500);
  }

  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      flash(done);
    } catch {
      flash("Copying is blocked in this browser.");
    }
  };
  const viewLink = (addrs: string[]) => `${location.origin}/portfolio?wallet=${addrs.slice(0, 10).join(",")}`;

  function drop(target: string) {
    if (!dragging || dragging === target) return;
    const ids = listed.map((x) => x.address).filter((a) => a !== dragging);
    ids.splice(ids.indexOf(target), 0, dragging);
    setOrder(ids);
    setWSort(null);
    setDragging(null);
  }

  // ---- Not logged in, no wallets set up ----
  if (own && (!w.enabled || !w.authed)) {
    return (
      <div className="pf">
        <div className="card pf-gate">
          <h1>Portfolio</h1>
          <p className="muted">
            {w.enabled
              ? "Log in to see your wallets, what they hold and how your trades did. You can make several wallets and trade with all of them at once."
              : "Wallets aren't switched on for this site yet. Meanwhile, you can look at any Solana wallet."}
          </p>
          {w.enabled && <button className="tp-go buy" onClick={w.login} disabled={!w.ready}>{w.ready ? "Log in" : "Loading…"}</button>}
          <form className="pf-lookup" onSubmit={(e) => { e.preventDefault(); if (lookup.trim()) router.push(`/portfolio?wallet=${lookup.trim().replace(/\s+/g, "")}`); }}>
            <input value={lookup} onChange={(e) => setLookup(e.target.value)} placeholder="Any wallet address (several: separate with commas)" spellCheck={false} aria-label="Wallet address" />
            <button className="btn" type="submit">View</button>
          </form>
        </div>
      </div>
    );
  }

  const q = filter.trim().toLowerCase();
  const match = (p: Position) => !q || p.mint.toLowerCase().includes(q) || p.symbol.toLowerCase().includes(q) || p.name.toLowerCase().includes(q);
  const hiddenHere = merged.held.filter((p) => hidden.includes(p.mint)).length;
  const hVal = (p: Held) =>
    hSort === "bought" ? p.boughtSol : hSort === "sold" ? p.soldSol : hSort === "unreal" ? p.unrealizedSol ?? -1e9 : hSort === "pnl" ? p.pnlSol ?? -1e9 : hSort === "held" ? -(p.firstAt ?? 0) : p.valueUsd ?? -1;
  const shown = merged.held
    .filter((p) => match(p) && (showHidden ? hidden.includes(p.mint) : !hidden.includes(p.mint)))
    .sort((a, b) => Number(favs.includes(b.mint)) - Number(favs.includes(a.mint)) || hVal(b) - hVal(a));
  const spanLabel = SPANS.find((s) => s[0] === span)?.[1];
  const sortHead = (k: typeof hSort, label: React.ReactNode) => (
    <button className={`pf-sort${hSort === k ? " on" : ""}`} onClick={() => setHSort(k)}>{label}<ISort size={11} /></button>
  );
  const wHead = (k: NonNullable<typeof wSort>, label: React.ReactNode) => (
    <button className={`pf-sort${wSort === k ? " on" : ""}`} onClick={() => setWSort(wSort === k ? null : k)}>{label}<ISort size={11} /></button>
  );
  const run = (fn: () => void) => () => fn();
  const ownWallets = own ? w.wallets : [];
  const plain = (n: string) => /^Wallet \d+$/.test(n);
  const wCols = `pf-wtable${showSol ? "" : " no-sol"}${showStable ? "" : " no-stable"}`;

  return (
    <div className="pf">
      {failed && !data && <div className="pf-banner bad">Couldn&apos;t load the wallets right now. Trying again shortly.</div>}

      <div className="pf-top">
        {/* Wallets */}
        <section className="pf-wallets">
          <header className="pf-h">
            <div className="pf-title">
              <h2>{mode === "watch" && listed.length === 1 ? "Wallet" : "Wallets"} ({listed.length})</h2>
              <button className="pf-textbtn" onClick={() => { setTab("history"); document.getElementById("pf-hold")?.scrollIntoView({ behavior: "smooth" }); }}>
                Trade log <IRight size={14} />
              </button>
            </div>
            <div className="pf-acts">
              <button onClick={() => void copy(viewLink([...selectedSet]), "Link copied: anyone with it can view these wallets (read-only).")}><IShare size={15} />Share</button>
              {archivedCount > 0 && (
                <button className={showArchived ? "on" : undefined} onClick={() => setShowArchived(!showArchived)}><IArchive size={15} />Archive ({archivedCount})</button>
              )}
              {canManage && <button onClick={run(w.connect)} data-tip="Add a wallet you already have (Phantom and others) to trade with"><IWallet size={15} />Import</button>}
              {canManage && (
                <button className="go" onClick={run(() => void w.createWallet().catch((e) => flash(e instanceof Error ? e.message : "Couldn't make a wallet")))}>
                  <IPlus size={15} />Create Wallet
                </button>
              )}
              {mode === "watch" && <Link className="pf-acts-link" href="/portfolio"><IWallet size={15} />My wallets</Link>}
            </div>
          </header>
          <div className="pf-chips">
            <button className={showSol ? "on" : undefined} onClick={() => setShowSol(!showSol)}>SOL Bal</button>
            <button className={showStable ? "on" : undefined} onClick={() => setShowStable(!showStable)}>USDC Bal</button>
          </div>
          <div className={`pf-table ${wCols}`} role="table">
            <div className="pf-tr pf-th" role="row">
              <span>
                <label className="pf-check">
                  <input type="checkbox" checked={allOn} onChange={(e) => selectAll(e.target.checked)} /> Select All
                </label>
                <i className="pf-help" data-tip="Ticked wallets are the ones you trade with and that the totals add up"><IHelp size={14} /></i>
              </span>
              <span>{wHead("vol", "Vol")}</span>
              <span>{wHead("tokens", "Tokens")}</span>
              <span className="c-stable">{wHead("stable", "Stablecoin")}<i className="pf-help" data-tip="USDC, USDT and USD1 held"><IHelp size={14} /></i></span>
              <span className="c-sol">{wHead("sol", "SOL")}</span>
              <span />
            </div>
            <div className="pf-scroll">
              {listed.map((x) => {
                const d = byAddr.get(x.address);
                const on = selectedSet.has(x.address);
                const isArch = archived.includes(x.address);
                const ok = d && !d.error;
                return (
                  <div
                    className={`pf-tr${isArch ? " arch" : ""}${dragging === x.address ? " drag" : ""}`}
                    role="row"
                    key={x.address}
                    onDragOver={(e) => dragging && e.preventDefault()}
                    onDrop={() => drop(x.address)}
                  >
                    <span className="pf-wname">
                      <input type="checkbox" checked={on} disabled={isArch} onChange={() => toggle(x.address)} aria-label={`Use ${x.name}`} />
                      <i className="pf-grip" draggable onDragStart={() => setDragging(x.address)} onDragEnd={() => setDragging(null)} aria-label="Drag to reorder"><IGrip size={14} /></i>
                      <IWallet size={15} className="pf-dim" />
                      <i className="pf-av" style={{ background: `hsl(${hue(x.address)} 60% 62%)` }}>{x.name[0]?.toUpperCase()}</i>
                      <b className={plain(x.name) ? undefined : "named"}>{x.name}</b>
                      {canManage && <button className="pf-ico sm" onClick={run(() => setModal({ k: "rename", address: x.address }))} aria-label="Rename"><IPen size={13} /></button>}
                      {x.wallet && !x.wallet.embedded && <em className="pf-tag">Imported</em>}
                      {isArch && <em className="pf-tag">Archived</em>}
                      <button className="pf-addr" onClick={() => void copy(x.address, "Address copied")} aria-label="Copy address">
                        {short(x.address)} <ICopy size={13} />
                      </button>
                    </span>
                    <span>{ok ? cmp(toUsd(d.windows[span].volumeSol)) : "…"}</span>
                    <span>{ok ? d.positions.length : "…"}</span>
                    <span className="c-stable">{ok ? cmp(d.stableUsd ?? 0) : "…"}</span>
                    <span className="c-sol pf-solv"><ISol />{ok ? num(d.sol, 4) : d?.error ? "!" : "…"}</span>
                    <span className="pf-racts">
                      <button className="pf-ico" onClick={() => setModal({ k: "calendar", wallet: x.address })} data-tip="PnL calendar" aria-label="PnL calendar"><IBars size={16} /></button>
                      {canManage && <button className="pf-ico" onClick={run(() => setModal({ k: "send", mode: "withdraw", from: x.address }))} data-tip="Withdraw" aria-label="Withdraw"><IOut size={16} /></button>}
                      <span className="pf-menu-wrap">
                        <button className="pf-ico" onClick={(e) => { e.stopPropagation(); setMenuFor(menuFor === x.address ? null : x.address); }} aria-label="More"><IMore size={16} /></button>
                        {menuFor === x.address && (
                          <div className="pf-menu" onClick={(e) => e.stopPropagation()}>
                            <button onClick={() => { setMenuFor(null); void copy(viewLink([x.address]), "Read-only link copied"); }}>Copy view link</button>
                            {canManage && <button onClick={() => { setMenuFor(null); run(() => setModal({ k: "send", mode: "transfer", from: x.address }))(); }}>Transfer to my wallet</button>}
                            {canManage && x.wallet?.embedded && (
                              <button onClick={() => { setMenuFor(null); run(() => void w.exportWallet(x.address).catch(() => {}))(); }}>Export private key</button>
                            )}
                            <button onClick={() => { setMenuFor(null); setArchived(flip(archived, x.address)); if (!isArch && own && on) w.toggle(x.address); }}>{isArch ? "Unarchive" : "Archive"}</button>
                            {mode === "own" && x.wallet && !x.wallet.embedded && (
                              <button onClick={() => { setMenuFor(null); w.forget(x.address); }}>Remove from GitBag</button>
                            )}
                            <a href={`https://solscan.io/account/${x.address}`} target="_blank" rel="noreferrer">Open on Solscan</a>
                          </div>
                        )}
                      </span>
                    </span>
                  </div>
                );
              })}
              {!listed.length && <p className="muted pf-empty">{own ? "Setting up your wallet…" : data ? "No wallets." : "Loading…"}</p>}
            </div>
          </div>
        </section>

        {/* Summary */}
        <section className="pf-sum">
          <header className="pf-h">
            <div className="pf-title">
              <h2>SOL Wallets ({chosen.length})</h2>
              <div className="pf-spans">
                {SPANS.map(([k, label]) => (
                  <button key={k} className={span === k ? "on" : undefined} onClick={() => setSpan(k)}>{label}</button>
                ))}
              </div>
            </div>
            <button className="pf-textbtn strong" onClick={() => setModal({ k: "calendar" })}><ICalendar size={15} />PnL Calendar</button>
          </header>
          <div className="pf-bal">
            <span>Total Balance</span>
            <b>{usd((toUsd(totals.sol + totals.tokens) ?? 0) + totals.stable)}</b>
          </div>
          <div className="pf-stats">
            <div><span>{spanLabel} Total Volume</span><b>{cmp(toUsd(totals.win.volumeSol))}</b></div>
            <div><span>{spanLabel} Realized Profit</span><b className={pnlClass(totals.win.realizedSol)}>{toUsd(totals.win.realizedSol) === null ? "—" : signed(toUsd(totals.win.realizedSol)!)}</b></div>
            <div><span>Total PnL <em>USD</em></span><b className={pnlClass(totals.pnlAll)}>{toUsd(totals.pnlAll) === null ? "—" : `${signed(toUsd(totals.pnlAll)!)} (${pct(totals.pnlPct)})`}</b></div>
            <div><span>Unrealized Profit</span><b className={pnlClass(totals.unreal)}>{toUsd(totals.unreal) === null ? "—" : signed(toUsd(totals.unreal)!)}</b></div>
          </div>
          {canManage ? (
            <div className="pf-bigacts">
              <button onClick={run(() => setModal({ k: "deposit" }))}><i><IDeposit size={26} /></i>Deposit</button>
              <button onClick={run(() => w.active && void w.fund(w.active.address).catch(() => flash("Buying SOL with a card isn't switched on for this site yet.")))}><i><IBuy size={26} /></i>Buy</button>
              <button onClick={run(() => setModal({ k: "send", mode: "withdraw" }))}><i><IWithdraw size={26} /></i>Withdraw</button>
              <button onClick={run(() => setModal({ k: "send", mode: "consolidate" }))} disabled={listed.length < 2}><i><IMerge size={26} /></i>Consolidate</button>
              <button onClick={run(() => setModal({ k: "send", mode: "distribute" }))} disabled={listed.length < 2}><i><ISplit size={26} /></i>Distribute</button>
              <button onClick={run(() => setModal({ k: "send", mode: "transfer" }))} disabled={listed.length < 2}><i><ITransfer size={26} /></i>Transfer</button>
              <a href={BRIDGE_URL} target="_blank" rel="noreferrer"><i><IBridge size={26} /></i>Bridge</a>
              <button onClick={() => setModal({ k: "card" })}><i><ICard size={26} /></i>PnL Card</button>
            </div>
          ) : (
            <div className="pf-bigacts">
              <button onClick={() => setModal({ k: "calendar" })}><i><ICalendar size={26} /></i>PnL Calendar</button>
              <button onClick={() => setModal({ k: "card" })}><i><ICard size={26} /></i>PnL Card</button>
            </div>
          )}
          {data && <p className="pf-fine">Profit is worked out from each wallet&apos;s last {data.historyTxs} transactions.</p>}
        </section>
      </div>

      {/* Holdings / history */}
      <section className="pf-hold" id="pf-hold">
        <header className="pf-h pf-hold-h">
          <div className="pf-tabs">
            <button className={tab === "holdings" ? "on" : undefined} onClick={() => setTab("holdings")}>Holdings</button>
            <button className={tab === "history" ? "on" : undefined} onClick={() => setTab("history")}>History</button>
            <button className={tab === "closed" ? "on" : undefined} onClick={() => setTab("closed")}>Closed</button>
          </div>
          <div className="pf-acts">
            {loading && <span className="pf-live">updating…</span>}
            <label className="pf-search">
              <ISearch size={15} />
              <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Please enter token CA" aria-label="Filter coins" />
            </label>
            {tab === "holdings" && hiddenHere > 0 && (
              <button className={`pf-box${showHidden ? " on" : ""}`} onClick={() => setShowHidden(!showHidden)}>
                {showHidden ? <IEye size={15} /> : <IEyeOff size={15} />}{showHidden ? "Back" : hiddenHere}
              </button>
            )}
            <span className="pf-box" data-tip="Wallets picked above"><IFolder size={15} />{chosen.length}<IDown size={13} /></span>
            {canManage && (
              <label className="pf-box pf-quick" data-tip="How much the sell button sells">
                <IZap size={15} />
                <input inputMode="numeric" value={quick} onChange={(e) => setQuick(Math.min(100, Math.max(1, Number(e.target.value.replace(/\D/g, "")) || 1)))} aria-label="Quick sell percent" />
                <span>%</span>
              </label>
            )}
          </div>
        </header>

        {tab === "holdings" && (
          <div className="pf-table pf-htable" role="table">
            <div className="pf-tr pf-th" role="row">
              <span>Token / <b>Last Active</b></span>
              <span>{sortHead("bought", "Bought")}<em>/ MC</em></span>
              <span>{sortHead("sold", "Sold")}<em>/ MC</em></span>
              <span>{sortHead("value", "Balance")}</span>
              <span>{sortHead("unreal", "U.PnL")}</span>
              <span>{sortHead("pnl", "Total Profit")}</span>
              <span>{sortHead("held", "Hold Time")}</span>
              <span className="r">Action</span>
            </div>
            {shown.map((p) => {
              const fav = favs.includes(p.mint);
              const supply = p.marketCap && p.priceUsd ? p.marketCap / p.priceUsd : null;
              const unrealPct = p.unrealizedSol !== null && p.costSol > 0 ? (p.unrealizedSol / p.costSol) * 100 : null;
              return (
                <div className="pf-tr" role="row" key={p.mint}>
                  <span className="pf-coin">
                    <button className={`pf-star${fav ? " on" : ""}`} onClick={() => setFavs(flip(favs, p.mint))} aria-label={fav ? "Unfavorite" : "Favorite"}>
                      <IStar size={17} fill={fav ? "currentColor" : "none"} />
                    </button>
                    <CoinLogo srcs={[p.image, `/logo/${p.mint}`]} letter={p.symbol[0] ?? "?"} size={38} />
                    <span>
                      <span className="pf-sym">
                        <Link href={`/coin/${p.mint}`}>{p.symbol}</Link>
                        <button className="pf-ico xs" onClick={() => void copy(p.mint, `${p.symbol} contract address copied`)} aria-label="Copy contract address"><ICopy size={13} /></button>
                        <Link className="pf-ico xs" href={`/coin/${p.mint}`} aria-label={`Open ${p.symbol}`}><ISearch size={13} /></Link>
                      </span>
                      <small>{ago(p.lastAt)} <IFolder size={12} /> {p.wallets.length}</small>
                    </span>
                  </span>
                  <span>{usd(toUsd(p.boughtSol))}<small>{p.boughtSol ? cmp(mcAt(p, p.boughtSol, p.boughtTokens, solUsd)) : "$0"}</small></span>
                  <span>{usd(toUsd(p.soldSol))}<small>{p.soldSol ? cmp(mcAt(p, p.soldSol, p.soldTokens, solUsd)) : "$0"}</small></span>
                  <span>{usd(p.valueUsd)}<small>{num(p.amount)}{supply ? `(${num((p.amount / supply) * 100, 2)}%)` : ""}</small></span>
                  <span className={pnlClass(p.unrealizedSol)}>{p.unrealizedSol === null ? "—" : `${signed(toUsd(p.unrealizedSol) ?? 0)}(${pct(unrealPct) || "0%"})`}</span>
                  <span className={pnlClass(p.pnlSol)}>{p.pnlSol === null ? "—" : `${signed(toUsd(p.pnlSol) ?? 0)}(${pct(p.pnlPct) || "0%"})`}</span>
                  <span className="pf-dim">{ago(p.firstAt)}</span>
                  <span className="pf-racts">
                    <button className="pf-ico" onClick={() => setHidden(flip(hidden, p.mint))} data-tip={hidden.includes(p.mint) ? "Show again" : "Hide this coin"} aria-label="Hide">
                      {hidden.includes(p.mint) ? <IEyeOff size={17} /> : <IEye size={17} />}
                    </button>
                    <button className="pf-ico" onClick={() => void copy(`${location.origin}/coin/${p.mint}`, `${p.symbol} link copied`)} data-tip="Share" aria-label={`Share ${p.symbol}`}><IShare size={17} /></button>
                    {canManage && (
                      <button className="pf-sell" onClick={() => void quickSell(p)} disabled={selling !== null} data-tip={`Sell ${quick}% from the picked wallets`}>
                        {selling === p.mint ? "…" : <><IZap size={15} />{quick}%</>}
                      </button>
                    )}
                  </span>
                </div>
              );
            })}
            {!shown.length && <p className="muted pf-empty">{data ? (showHidden ? "No hidden coins." : "No coins here yet.") : "Loading…"}</p>}
            {chosen.some((x) => !x.error && x.hiddenCount > 0) && (
              <p className="pf-fine">{chosen.reduce((t, x) => t + (x.error ? 0 : x.hiddenCount), 0)} small or unpriced coins left out (dust and airdrops).</p>
            )}
          </div>
        )}

        {tab === "history" && (
          <div className="pf-table pf-ttable" role="table">
            <div className="pf-tr pf-th" role="row"><span>Time</span><span>Type</span><span>Token</span><span>Total</span><span>Amount</span><span>Wallet</span><span /></div>
            {merged.trades
              .filter((t) => {
                const p = merged.held.find((x) => x.mint === t.mint) ?? merged.closed.find((x) => x.mint === t.mint);
                return !q || t.mint.toLowerCase().includes(q) || (p?.symbol.toLowerCase().includes(q) ?? false);
              })
              .slice(0, 200)
              .map((t) => {
                const p = merged.held.find((x) => x.mint === t.mint) ?? merged.closed.find((x) => x.mint === t.mint);
                return (
                  <div className="pf-tr" role="row" key={t.sig + t.wallet}>
                    <span>{ago(t.at)}</span>
                    <span className={t.side === "buy" ? "up" : "down"}>{t.side === "buy" ? "Buy" : "Sell"}</span>
                    <span className="pf-coin">
                      <CoinLogo srcs={[p?.image ?? null, `/logo/${t.mint}`]} letter={p?.symbol[0] ?? "?"} size={26} />
                      <Link href={`/coin/${t.mint}`}>{p?.symbol ?? short(t.mint)}</Link>
                    </span>
                    <span>{usd(toUsd(t.sol))}<small>{num(t.sol, 4)} SOL</small></span>
                    <span>{num(t.tokens)}</span>
                    <span className="pf-dim">{all.find((x) => x.address === t.wallet)?.name ?? short(t.wallet)}</span>
                    <span className="pf-racts"><a className="pf-ico" href={`https://solscan.io/tx/${t.sig}`} target="_blank" rel="noreferrer" aria-label="Open on Solscan"><IOut size={15} /></a></span>
                  </div>
                );
              })}
            {!merged.trades.length && <p className="muted pf-empty">{data ? "No trades found in the recent history." : "Loading…"}</p>}
          </div>
        )}

        {tab === "closed" && (
          <div className="pf-table pf-ctable" role="table">
            <div className="pf-tr pf-th" role="row"><span>Token / <b>Last Active</b></span><span>Bought</span><span>Sold</span><span>Total Profit</span><span>First Buy</span></div>
            {merged.closed.filter(match).map((p) => (
              <div className="pf-tr" role="row" key={p.mint}>
                <span className="pf-coin">
                  <CoinLogo srcs={[p.image, `/logo/${p.mint}`]} letter={p.symbol[0] ?? "?"} size={38} />
                  <span><span className="pf-sym"><Link href={`/coin/${p.mint}`}>{p.symbol}</Link></span><small>{ago(p.lastAt)}</small></span>
                </span>
                <span>{usd(toUsd(p.boughtSol))}<small>{num(p.boughtSol, 3)} SOL</small></span>
                <span>{usd(toUsd(p.soldSol))}<small>{num(p.soldSol, 3)} SOL</small></span>
                <span className={pnlClass(p.pnlSol)}>{p.pnlSol === null ? "—" : `${signed(toUsd(p.pnlSol) ?? 0)}(${pct(p.pnlPct) || "0%"})`}</span>
                <span>{ago(p.firstAt)}</span>
              </div>
            ))}
            {!merged.closed.length && <p className="muted pf-empty">No closed positions in the recent history.</p>}
          </div>
        )}
      </section>

      {toast && <div className="pf-toast" role="status">{toast}</div>}
      {modal && (
        <Modal onClose={() => setModal(null)} wide={modal.k === "calendar"}>
          {modal.k === "deposit" && <Deposit wallets={ownWallets} />}
          {modal.k === "rename" && (
            <Rename address={modal.address} name={all.find((x) => x.address === modal.address)?.name ?? ""} onSave={(n) => { w.rename(modal.address, n); setModal(null); }} />
          )}
          {modal.k === "send" && own && (
            <Send
              mode={modal.mode}
              wallets={ownWallets}
              balances={byAddr}
              from={modal.from ?? w.active?.address}
              onDone={(m) => { setModal(null); flash(m); setTimeout(load, 2000); }}
            />
          )}
          {modal.k === "calendar" && (
            <Calendar
              title={modal.wallet ? all.find((x) => x.address === modal.wallet)?.name ?? short(modal.wallet) : `${chosen.length} wallet${chosen.length === 1 ? "" : "s"}`}
              daily={modal.wallet ? byAddr.get(modal.wallet)?.daily ?? {} : merged.daily}
              solUsd={solUsd}
            />
          )}
          {modal.k === "card" && (
            <PnlCard
              span={spanLabel ?? ""}
              volume={toUsd(totals.win.volumeSol)}
              realized={toUsd(totals.win.realizedSol)}
              total={toUsd(totals.pnlAll)}
              totalPct={totals.pnlPct}
              trades={totals.win.trades}
              wins={totals.win.wins}
              wallets={chosen.length}
              onCopy={() => void copy(viewLink([...selectedSet]), "Link copied")}
            />
          )}
        </Modal>
      )}
    </div>
  );
}

function Modal({ children, onClose, wide }: { children: React.ReactNode; onClose: () => void; wide?: boolean }) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onClose]);
  return (
    <div className="pf-modal" onClick={onClose} role="dialog" aria-modal>
      <div className={`card pf-mbox${wide ? " wide" : ""}`} onClick={(e) => e.stopPropagation()}>
        <button className="pf-x" onClick={onClose} aria-label="Close">×</button>
        {children}
      </div>
    </div>
  );
}

/** Realized profit per day for one month. */
function Calendar({ title, daily, solUsd }: { title: string; daily: Record<string, number>; solUsd: number | null }) {
  const [back, setBack] = useState(0);
  const now = new Date();
  const first = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, 1));
  const days = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  const cells: ({ day: number; key: string } | null)[] = [...Array(first.getUTCDay()).fill(null)];
  for (let d = 1; d <= days; d++) {
    const key = `${first.getUTCFullYear()}-${String(first.getUTCMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ day: d, key });
  }
  const inMonth = cells.filter((c): c is { day: number; key: string } => c !== null && daily[c.key] !== undefined);
  const total = inMonth.reduce((s, c) => s + daily[c.key], 0);
  const up = inMonth.filter((c) => daily[c.key] > 0).length;
  const down = inMonth.filter((c) => daily[c.key] < 0).length;
  const v = (sol: number) => (solUsd ? sol * solUsd : null);
  return (
    <div className="pf-form">
      <h3>PnL calendar · {title}</h3>
      <div className="pf-cal-h">
        <button className="pf-max" onClick={() => setBack(back + 1)} aria-label="Previous month">‹</button>
        <b>{first.toLocaleString("en", { month: "long", year: "numeric", timeZone: "UTC" })}</b>
        <button className="pf-max" onClick={() => setBack(Math.max(0, back - 1))} disabled={back === 0} aria-label="Next month">›</button>
        <span className={pnlClass(total)}>{v(total) === null ? "—" : signed(v(total)!)}</span>
        <span className="muted">{up} up · {down} down days</span>
      </div>
      <div className="pf-cal">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <i key={d}>{d}</i>)}
        {cells.map((c, i) =>
          c ? (
            <div key={c.key} className={`pf-day ${daily[c.key] === undefined ? "" : pnlClass(daily[c.key])}`}>
              <small>{c.day}</small>
              {daily[c.key] !== undefined && <b>{v(daily[c.key]) === null ? "—" : signed(v(daily[c.key])!)}</b>}
            </div>
          ) : (
            <div key={`e${i}`} />
          ),
        )}
      </div>
      <p className="pf-fine muted" style={{ padding: 0 }}>Profit from sells on each day (UTC), from the recent history read.</p>
    </div>
  );
}

/** A card to screenshot and share. */
function PnlCard(p: { span: string; volume: number | null; realized: number | null; total: number | null; totalPct: number | null; trades: number; wins: number; wallets: number; onCopy: () => void }) {
  return (
    <div className="pf-form">
      <div className="pf-card">
        <div className="pf-card-top"><b>GitBag</b><span>{p.wallets} wallet{p.wallets === 1 ? "" : "s"}</span></div>
        <span className="muted">Total PnL</span>
        <strong className={pnlClass(p.total)}>{p.total === null ? "—" : signed(p.total)}</strong>
        <em className={pnlClass(p.total)}>{pct(p.totalPct)}</em>
        <div className="pf-card-grid">
          <div><span>{p.span} realized</span><b className={pnlClass(p.realized)}>{p.realized === null ? "—" : signed(p.realized)}</b></div>
          <div><span>{p.span} volume</span><b>{usd(p.volume)}</b></div>
          <div><span>{p.span} trades · wins</span><b>{p.trades} · {p.wins}</b></div>
        </div>
      </div>
      <p className="muted">Take a screenshot to share it, or copy a read-only link to these wallets.</p>
      <button className="tp-go buy" onClick={p.onCopy}>Copy link</button>
    </div>
  );
}

function Deposit({ wallets }: { wallets: AppWallet[] }) {
  return (
    <div className="pf-form">
      <h3>Deposit SOL</h3>
      <p className="muted">Send SOL on the Solana network to any of your wallets.</p>
      {wallets.map((x) => (
        <div className="pf-dep" key={x.address}>
          <b>{x.name}</b>
          <code>{x.address}</code>
          <CopyButton text={x.address} label="Copy" inline />
        </div>
      ))}
    </div>
  );
}

function Rename({ address, name, onSave }: { address: string; name: string; onSave: (n: string) => void }) {
  const [v, setV] = useState(name);
  return (
    <form className="pf-form" onSubmit={(e) => { e.preventDefault(); onSave(v); }}>
      <h3>Rename wallet</h3>
      <p className="muted">{short(address)} · only saved in this browser</p>
      <input value={v} onChange={(e) => setV(e.target.value)} maxLength={24} autoFocus aria-label="Wallet name" />
      <button className="tp-go buy" type="submit">Save</button>
    </form>
  );
}

const SEND_TITLE: Record<SendMode, string> = { withdraw: "Withdraw SOL", transfer: "Transfer SOL", consolidate: "Consolidate SOL", distribute: "Distribute SOL" };
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Withdraw to any address, transfer between your wallets, consolidate into one, or split one wallet's SOL across others. */
function Send({ mode, wallets, balances, from: initialFrom, onDone }: {
  mode: SendMode; wallets: AppWallet[]; balances: Map<string, WP>; from?: string; onDone: (msg: string) => void;
}) {
  const [from, setFrom] = useState(initialFrom ?? wallets[0]?.address ?? "");
  const firstOther = wallets.find((x) => x.address !== (initialFrom ?? wallets[0]?.address))?.address ?? "";
  const [to, setTo] = useState(mode === "consolidate" ? wallets[0]?.address ?? "" : mode === "transfer" ? firstOther : "");
  const [targets, setTargets] = useState<string[]>(wallets.map((x) => x.address).filter((a) => a !== from));
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bal = balances.get(from);

  async function sendOne(src: AppWallet, dest: string, amt: number | "max"): Promise<string> {
    const r1 = await fetch("/api/wallet/withdraw", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ from: src.address, to: dest, amount: amt }) });
    const j1 = await r1.json();
    if (!r1.ok) throw new Error(j1.error || "The transfer couldn't be made.");
    const signedTx = await src.sign(fromBase64(j1.wire), { confirm: true });
    const r2 = await fetch("/api/wallet/withdraw", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wire: toBase64(signedTx) }) });
    const j2 = await r2.json();
    if (!r2.ok) throw new Error(j2.error || "The transfer wasn't sent.");
    return j2.signature as string;
  }

  async function go(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "consolidate") {
        let n = 0;
        for (const src of wallets) {
          if (src.address === to || (balances.get(src.address)?.sol ?? 0) < 0.001) continue;
          try {
            await sendOne(src, to, "max");
            n++;
          } catch (err) {
            if (/reject|denied|cancel/i.test(err instanceof Error ? err.message : "")) break;
          }
          await wait(3200); // the server allows one transfer every 3 seconds
        }
        onDone(n ? `Moved SOL from ${n} wallet${n > 1 ? "s" : ""}` : "Nothing to move");
        return;
      }
      const src = wallets.find((x) => x.address === from);
      if (!src) throw new Error("Pick a wallet to send from.");
      if (mode === "distribute") {
        const list = targets.filter((a) => a !== from);
        const total = Number(amount);
        if (!list.length) throw new Error("Pick at least one wallet to send to.");
        if (!(total > 0)) throw new Error("Enter how much SOL to split.");
        const each = Math.floor((total / list.length) * 1e9) / 1e9;
        let n = 0;
        for (const dest of list) {
          try {
            await sendOne(src, dest, each);
            n++;
          } catch (err) {
            const msg = err instanceof Error ? err.message : "";
            if (/reject|denied|cancel/i.test(msg) || n === 0) throw err;
          }
          await wait(3200);
        }
        onDone(`Sent ${num(each, 4)} SOL to ${n} wallet${n > 1 ? "s" : ""}`);
        return;
      }
      const dest = to.trim();
      if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(dest)) throw new Error("Enter a Solana address to send to.");
      if (dest === from) throw new Error("Pick a different wallet to send to.");
      const amt = amount.trim().toLowerCase() === "max" ? "max" : Number(amount);
      if (amt !== "max" && !(amt > 0)) throw new Error("Enter an amount of SOL.");
      const sig = await sendOne(src, dest, amt);
      onDone(`Sent · ${sig.slice(0, 8)}…`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "The transfer failed.";
      setError(/reject|denied|cancel/i.test(msg) ? "You cancelled it. Nothing was sent." : msg);
    } finally {
      setBusy(false);
    }
  }

  const walletOptions = (skip?: string) =>
    wallets.filter((x) => x.address !== skip).map((x) => <option key={x.address} value={x.address}>{x.name} · {short(x.address)} · {num(balances.get(x.address)?.sol ?? 0, 4)} SOL</option>);

  return (
    <form className="pf-form" onSubmit={go}>
      <h3>{SEND_TITLE[mode]}</h3>
      {mode === "consolidate" && <p className="muted">Moves all the SOL from your other wallets into one.</p>}
      {mode === "distribute" && <p className="muted">Splits SOL from one wallet evenly across the others you pick.</p>}
      {mode !== "consolidate" && (
        <label>
          <span>From</span>
          <select value={from} onChange={(e) => setFrom(e.target.value)}>{walletOptions()}</select>
        </label>
      )}
      {mode === "distribute" ? (
        <div className="pf-targets">
          {wallets.filter((x) => x.address !== from).map((x) => (
            <label key={x.address} className="pf-check">
              <input type="checkbox" checked={targets.includes(x.address)} onChange={() => setTargets(flip(targets, x.address))} />
              {x.name} · {short(x.address)}
            </label>
          ))}
        </div>
      ) : (
        <label>
          <span>To</span>
          {mode === "withdraw" ? (
            <input value={to} onChange={(e) => setTo(e.target.value)} placeholder="Solana address" spellCheck={false} />
          ) : (
            <select value={to} onChange={(e) => setTo(e.target.value)}>{walletOptions(mode === "transfer" ? from : undefined)}</select>
          )}
        </label>
      )}
      {mode !== "consolidate" && (
        <label>
          <span>{mode === "distribute" ? "Total to split" : "Amount"} {bal && !bal.error && <em className="muted">· {num(bal.sol, 6)} SOL available</em>}</span>
          <div className="tp-amt">
            <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value.replace(",", "."))} placeholder="0.0" />
            {mode !== "distribute" && <button type="button" className="pf-max" onClick={() => setAmount("max")}>Max</button>}
            <span>SOL</span>
          </div>
        </label>
      )}
      {mode === "withdraw" && <p className="pf-fine muted" style={{ padding: 0 }}>Double-check the address: transfers on Solana can&apos;t be undone.</p>}
      {error && <p className="tp-err">{error}</p>}
      <button className="tp-go buy" type="submit" disabled={busy}>
        {busy ? "Confirm in your wallet…" : mode === "consolidate" ? "Move all SOL" : mode === "distribute" ? "Split it" : "Send"}
      </button>
    </form>
  );
}
