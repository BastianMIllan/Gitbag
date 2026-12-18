"use client";

import { useEffect, useRef, useState } from "react";
import { useAppWallets } from "./wallets";
import { comingSoon } from "../tab-bar";
import CopyButton from "../copy-button";

/** Top bar: "Log in" when signed out; signed in, the total SOL across your wallets and a menu. */
export default function AccountButton() {
  const w = useAppWallets();
  const [open, setOpen] = useState(false);
  const [sol, setSol] = useState<Record<string, number> | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const addrs = w.wallets.map((x) => x.address).join(",");

  useEffect(() => {
    if (!w.authed || !addrs) return;
    let stop = false;
    const load = () =>
      fetch(`/api/wallet/balance?a=${addrs}`)
        .then((r) => r.json())
        .then((d: { sol: Record<string, number> | null }) => { if (!stop && d.sol) setSol(d.sol); })
        .catch(() => {});
    load();
    const t = setInterval(load, 20_000);
    return () => { stop = true; clearInterval(t); };
  }, [w.authed, addrs]);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", esc); };
  }, [open]);

  if (!w.enabled) return null;
  if (!w.ready) return <button className="acct-login" disabled>…</button>;
  if (!w.authed) return <button className="acct-login" onClick={w.login}>Log in</button>;

  const total = sol ? w.wallets.reduce((s, x) => s + (sol[x.address] ?? 0), 0) : null;
  const main = w.active ?? w.wallets[0] ?? null;
  const fmt = (n: number) => n.toLocaleString("en", { maximumFractionDigits: n < 1 ? 4 : 2 });

  return (
    <div className="acct" ref={box}>
      <button className="acct-chip" onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="menu">
        <SolMark />
        <b>{total === null ? "—" : fmt(total)}</b>
        <span className="acct-addr">{main ? `${main.address.slice(0, 4)}…${main.address.slice(-4)}` : "No wallet"}</span>
        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="m6 9 6 6 6-6" /></svg>
      </button>
      {open && (
        <div className="acct-menu" role="menu">
          <div className="acct-head">Wallets ({w.wallets.length})</div>
          {w.wallets.length === 0 && <p className="acct-empty">No wallet yet.</p>}
          {w.wallets.map((x) => (
            <div key={x.address} className="acct-row">
              <div className="acct-id">
                <b>{x.name}</b>
                <span>{x.address.slice(0, 6)}…{x.address.slice(-6)}{!x.embedded && " · imported"}</span>
              </div>
              <span className="acct-bal">{sol?.[x.address] !== undefined ? `${fmt(sol[x.address])} SOL` : "—"}</span>
              <CopyButton text={x.address} icon tip="Copy wallet address" />
            </div>
          ))}
          <div className="acct-actions">
            {main && <button onClick={() => { setOpen(false); void w.fund(main.address); }}>Deposit</button>}
            <button onClick={() => { setOpen(false); void w.createWallet(); }}>New wallet</button>
            <button onClick={() => { setOpen(false); w.connect(); }}>Import wallet</button>
          </div>
          <button type="button" className="acct-link" onClick={() => { setOpen(false); comingSoon("Portfolio"); }}>Portfolio →</button>
          <button className="acct-out" onClick={() => { setOpen(false); w.logout(); }}>Log out</button>
        </div>
      )}
    </div>
  );
}

function SolMark() {
  return (
    <svg width="14" height="14" viewBox="0 0 397 311" aria-hidden>
      <defs><linearGradient id="acct-sol" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#9945ff" /><stop offset="1" stopColor="#14f195" /></linearGradient></defs>
      <path fill="url(#acct-sol)" d="M64 237a13 13 0 0 1 9-4h317c6 0 9 7 5 11l-63 63a13 13 0 0 1-9 4H6c-6 0-9-7-5-11zM64 4a13 13 0 0 1 9-4h317c6 0 9 7 5 11l-63 63a13 13 0 0 1-9 4H6c-6 0-9-7-5-11zm268 116a13 13 0 0 0-9-4H6c-6 0-9 7-5 11l63 63a13 13 0 0 0 9 4h317c6 0 9-7 5-11z" />
    </svg>
  );
}
