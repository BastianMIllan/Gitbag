"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useAppWallets, type AppWallet } from "../wallet/wallets";

// The launch form. The server stores the logo and metadata, builds the launch and test-runs it on
// Solana; the wallet signs it here; the server checks it's the same launch and sends it once.
// The launch is signed by the first wallet picked in Portfolio.

const BUY_PRESETS = ["0", "0.1", "0.5", "1"];

type Props = { initialDev: string; feePct: number; maxBuy: number };

export default function LaunchForm(props: Props) {
  const w = useAppWallets();
  return <LaunchUI {...props} enabled={w.enabled} ready={w.ready} authed={w.authed} wallet={w.active} onLogin={w.login} />;
}

type Prepared = {
  wire: string; mint: string; lastValid: number; stamp: string | null; dryOnly: boolean; dryReason: "storage" | "site" | null;
  dev: { id: number; login: string; name: string | null }; image: string;
  summary: { buyLamports: number; costLamports: number; tokens: string; createsDevVault: boolean };
};
type Stage =
  | { k: "form" }
  | { k: "preparing" }
  | { k: "review"; p: Prepared }
  | { k: "signing"; p: Prepared }
  | { k: "sending"; p: Prepared; sig: string }
  | { k: "done"; p: Prepared; sig: string }
  | { k: "unknown"; p: Prepared; sig: string; why: string };

const b64 = (b: Uint8Array) => btoa(Array.from(b, (c) => String.fromCharCode(c)).join(""));
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const sol = (lamports: number) => (lamports / 1e9).toLocaleString("en", { maximumFractionDigits: 4 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function LaunchUI({ initialDev, feePct, maxBuy, enabled, ready, authed, wallet, onLogin }: Props & { enabled: boolean; ready: boolean; authed: boolean; wallet: AppWallet | null; onLogin: () => void }) {
  const APP_ID = enabled;
  const [dev, setDev] = useState(initialDev);
  const [testAddr, setTestAddr] = useState("");
  const [more, setMore] = useState(false); // phones: description and links fold away
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [description, setDescription] = useState("");
  const [twitter, setTwitter] = useState("");
  const [telegram, setTelegram] = useState("");
  const [website, setWebsite] = useState("");
  const [buy, setBuy] = useState("0");
  const [logo, setLogo] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [logoNote, setLogoNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [stage, setStage] = useState<Stage>({ k: "form" });
  // Picking a repo fills the coin's fields, but only ones that are empty or were filled by an earlier pick.
  const auto = useRef({ name: "", symbol: "", description: "", website: "" });
  const pickRepo = (r: Repo | null) => {
    const a = auto.current;
    const next = r
      ? { name: r.name.slice(0, 32), symbol: r.name.replace(/[^A-Za-z0-9]/g, "").toUpperCase().slice(0, 10), description: (r.description ?? "").slice(0, 500), website: r.url }
      : { name: "", symbol: "", description: "", website: "" };
    if (!name || name === a.name) setName(next.name);
    if (!symbol || symbol === a.symbol) setSymbol(next.symbol);
    if (!description || description === a.description) setDescription(next.description);
    if (!website || website === a.website) setWebsite(next.website);
    auto.current = next;
    // The logo too: the repo's own logo, else the dev's profile picture. Never replaces one you uploaded.
    const ask = ++logoAsk.current;
    if (logo && logo !== autoLogo.current) return;
    if (!r) { if (logo) setLogo(null); autoLogo.current = null; setLogoFrom(null); return; }
    const full = r.url.replace(/^https:\/\/github\.com\//i, "");
    setLogoFrom("loading");
    fetch(`/api/github-logo?repo=${encodeURIComponent(full)}`)
      .then(async (res) => {
        if (ask !== logoAsk.current) return;
        if (!res.ok) { setLogoFrom(null); return; }
        const blob = await res.blob();
        if (ask !== logoAsk.current) return;
        const ext = (blob.type.split("/")[1] ?? "png").replace("jpeg", "jpg");
        const file = new File([blob], `${r.name}-logo.${ext}`, { type: blob.type });
        autoLogo.current = file;
        setLogo(file);
        setLogoFrom(res.headers.get("x-logo-source") === "avatar" ? "avatar" : "repo");
      })
      .catch(() => { if (ask === logoAsk.current) setLogoFrom(null); });
  };
  const logoAsk = useRef(0);
  const autoLogo = useRef<File | null>(null);
  const [logoFrom, setLogoFrom] = useState<null | "loading" | "repo" | "avatar">(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!logo) return setPreview(null);
    const url = URL.createObjectURL(logo);
    setPreview(url);
    const img = new Image();
    img.onload = () => {
      const { naturalWidth: w, naturalHeight: h } = img;
      setLogoNote(w !== h ? `This picture is ${w}×${h}. pump.fun shows logos square, so it will be cropped.` : w < 1000 ? `This picture is ${w}×${h}. pump.fun recommends 1000×1000 or bigger.` : null);
    };
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [logo]);

  const nameBytes = new TextEncoder().encode(name.trim()).length;
  const busy = stage.k === "preparing" || stage.k === "signing" || stage.k === "sending";
  const locked = stage.k !== "form";
  // Without wallets set up, a test run can still be made for any wallet address (nothing gets signed).
  const launcher = wallet?.address ?? (APP_ID ? "" : testAddr.trim());

  async function prepare(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!launcher) return enabled ? onLogin() : setError("Enter a wallet address to test the launch with.");
    if (!logo) return setError("Add a logo.");
    const fd = new FormData();
    Object.entries({ launcher, github: dev, name, symbol, description, twitter, telegram, website, buySol: buy || "0" }).forEach(([k, v]) => fd.append(k, v));
    fd.append("logo", logo);
    setStage({ k: "preparing" });
    try {
      const res = await fetch("/api/launch/prepare", { method: "POST", body: fd });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error || "The launch couldn't be prepared.");
      setStage({ k: "review", p: j as Prepared });
    } catch (err) {
      setError(err instanceof Error ? err.message : "The launch couldn't be prepared.");
      setStage({ k: "form" });
    }
  }

  async function launch(p: Prepared) {
    if (!wallet || !p.stamp) return;
    setError(null);
    setStage({ k: "signing", p });
    let signed: Uint8Array;
    try {
      signed = await wallet.sign(unb64(p.wire), { confirm: true });
    } catch {
      setError("Your wallet didn't sign. Nothing was sent. Some wallets can't sign this newer kind of transaction yet; a Privy wallet (log in with email) can.");
      return setStage({ k: "review", p });
    }
    let sig = "";
    try {
      const res = await fetch("/api/launch/send", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wire: b64(signed), launcher: wallet.address, mint: p.mint, stamp: p.stamp }) });
      const j = await res.json();
      if (j.status === "rejected" || (!res.ok && !j.signature)) {
        setError(j.error || "The launch wasn't sent.");
        return setStage({ k: "form" });
      }
      sig = j.signature;
    } catch {
      // The request may or may not have reached the server: never send again, only look.
      return setStage({ k: "unknown", p, sig: "", why: "The connection dropped while sending. The coin may still have launched: check your wallet before trying again." });
    }
    setStage({ k: "sending", p, sig });
    for (let i = 0; i < 60; i++) {
      await sleep(2000);
      try {
        const s = await (await fetch(`/api/launch/status?sig=${sig}&lastValid=${p.lastValid}`)).json();
        if (s.status === "confirmed") return setStage({ k: "done", p, sig });
        if (s.status === "failed") {
          setError("Solana ran the launch and it failed, so no coin was made. Only the network fee was spent.");
          return setStage({ k: "form" });
        }
        if (s.status === "expired") {
          setError("The launch didn't land in time, so nothing happened. You can try again.");
          return setStage({ k: "form" });
        }
      } catch {
        /* keep looking */
      }
    }
    setStage({ k: "unknown", p, sig, why: "Solana hasn't confirmed it yet. Check the transaction before trying again." });
  }

  if (stage.k === "done" || stage.k === "unknown") {
    const { p, sig } = stage;
    return (
      <div className="card launch-card launch-done">
        {stage.k === "done" ? <h2>${symbol.trim().toUpperCase()} is live</h2> : <h2>Not sure yet</h2>}
        {stage.k === "unknown" && <p className="muted">{stage.why}</p>}
        <p className="muted">Creator fees: {100 - feePct}% to <b>@{p.dev.login}</b>, {feePct}% to GitBag, forever.</p>
        <div className="launch-links">
          <Link className="btn primary" href={`/coin/${p.mint}?dev=${p.dev.id}`}>Open the coin</Link>
          <a className="btn" href={`https://pump.fun/coin/${p.mint}`} target="_blank" rel="noreferrer">pump.fun</a>
          {sig && <a className="btn" href={`https://solscan.io/tx/${sig}`} target="_blank" rel="noreferrer">Transaction</a>}
        </div>
      </div>
    );
  }

  return (
    <form className="card launch-card" onSubmit={prepare}>
      <div className="lf-col">
      <DevPicker value={dev} onChange={setDev} disabled={locked} onRepo={pickRepo} />
      <div className="lf-row">
        <label className="lf lf-logo">
          <span>Logo</span>
          <button type="button" className="lf-drop" onClick={() => fileRef.current?.click()} disabled={locked} aria-label="Choose a logo">
            {preview ? <img src={preview} alt="" /> : <b>+</b>}
          </button>
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/gif,image/webp" hidden onChange={(e) => { logoAsk.current++; setLogoFrom(null); setLogo(e.target.files?.[0] ?? null); }} />
          {logoFrom && logo === autoLogo.current && <small className="lf-logo-from">{logoFrom === "loading" ? "Loading the repo's logo…" : logoFrom === "repo" ? "From the repo · click to change" : "Dev's profile picture · click to change"}</small>}
        </label>
        <div className="lf-grow">
          <label className="lf">
            <span>Name <em className={nameBytes > 32 ? "bad" : ""}>{nameBytes}/32</em></span>
            <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Coin name" disabled={locked} required />
          </label>
          <label className="lf">
            <span>Ticker</span>
            <input value={symbol} onChange={(e) => setSymbol(e.target.value.replace(/[^A-Za-z0-9$]/g, "").toUpperCase().slice(0, 11))} placeholder="TICKER" disabled={locked} required />
          </label>
        </div>
      </div>
      {logoNote && <p className="lf-note">{logoNote}</p>}
      <button type="button" className="lf-more-btn" onClick={() => setMore((m) => !m)} aria-expanded={more}>
        {more ? "Hide description & links" : "+ Add description & links"} <em>optional</em>
      </button>
      <div className={more ? "lf-extra show" : "lf-extra"}>
      <label className="lf">
        <span>Description <em>optional</em></span>
        <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={3} maxLength={500} disabled={locked} />
      </label>
      <div className="lf-3">
        <label className="lf"><span>X</span><input value={twitter} onChange={(e) => setTwitter(e.target.value)} placeholder="@handle" disabled={locked} /></label>
        <label className="lf"><span>Telegram</span><input value={telegram} onChange={(e) => setTelegram(e.target.value)} placeholder="t.me/…" disabled={locked} /></label>
        <label className="lf"><span>Website</span><input value={website} onChange={(e) => setWebsite(e.target.value)} placeholder="https://…" disabled={locked} /></label>
      </div>
      </div>
      </div>

      <div className="lf-col lf-col-buy">
      <label className="lf">
        <span>Your first buy <em>optional, up to {maxBuy} SOL</em></span>
        <div className="tp-amt">
          <input inputMode="decimal" value={buy} onChange={(e) => setBuy(e.target.value.replace(/[^0-9.]/g, ""))} disabled={locked} />
          <span>SOL</span>
        </div>
      </label>
      <div className="tp-presets">
        {BUY_PRESETS.map((v) => (
          <button key={v} type="button" onClick={() => setBuy(v)} disabled={locked}>{v === "0" ? "None" : `${v} SOL`}</button>
        ))}
      </div>

      <div className="launch-split">
        <div><b>{100 - feePct}%</b> of creator fees to {dev.trim() ? <b>@{dev.trim().replace(/^@/, "").replace(/^.*github\.com\//i, "").split("/")[0]}</b> : "the dev"}</div>
        <div><b>{feePct}%</b> to GitBag</div>
        <small className="muted">Set when the coin is made and can never be changed.</small>
      </div>

      {error && <div className="flash err">{error}</div>}

      {(stage.k === "review" || stage.k === "signing") && (
        <div className="launch-review">
          <div><span>Coin address</span><code>{stage.p.mint.slice(0, 6)}…{stage.p.mint.slice(-6)}</code></div>
          <div><span>Fees go to</span><b>@{stage.p.dev.login}{stage.p.dev.name ? ` (${stage.p.dev.name})` : ""}</b></div>
          {stage.p.summary.buyLamports > 0 && <div><span>You get about</span><b>{(Number(stage.p.summary.tokens) / 1e6).toLocaleString("en", { maximumFractionDigits: 0 })} {symbol.toUpperCase()}</b></div>}
          <div><span>Total cost</span><b>{sol(stage.p.summary.costLamports)} SOL</b></div>
          {stage.p.summary.createsDevVault && <small className="muted">This also opens @{stage.p.dev.login}&apos;s fee account on pump.fun (a small one-time deposit).</small>}
          <small className="ok">Test run on Solana passed.</small>
          {stage.p.dryOnly && (
            <div className="flash err">
              {stage.p.dryReason === "storage"
                ? "Logo storage isn't set up on this site yet, so this was a test run only. Nothing can be launched until it is."
                : "This site has no permanent https address set, so this was a test run only."}
            </div>
          )}
        </div>
      )}

      {stage.k === "form" || stage.k === "preparing" ? (
        <button type="submit" className="tp-go buy" disabled={busy || !ready}>
          {stage.k === "preparing" ? "Checking the launch…" : !APP_ID ? "Test the launch" : !authed || !wallet ? "Log in to launch" : "Review launch"}
        </button>
      ) : (
        <div className="launch-actions">
          <button type="button" className="tp-go" onClick={() => { setStage({ k: "form" }); setError(null); }} disabled={busy}>Edit</button>
          <button type="button" className="tp-go buy" onClick={() => launch(stage.p)} disabled={busy || stage.p.dryOnly || !stage.p.stamp}>
            {stage.k === "signing" ? "Sign in your wallet…" : stage.k === "sending" ? "Launching…" : "Launch"}
          </button>
        </div>
      )}
      {!APP_ID && (
        <>
          <p className="lf-note">Wallets aren&apos;t set up on this site yet (Privy app id missing), so launches can&apos;t be signed. You can still test one for any wallet that holds SOL:</p>
          <input className="lf-input" value={testAddr} onChange={(e) => setTestAddr(e.target.value)} placeholder="Wallet address for the test run" disabled={locked} spellCheck={false} aria-label="Wallet address for the test run" />
        </>
      )}
      </div>
    </form>
  );
}

type GhUser = { login: string; id: number; avatar: string };

/** The dev field: type a name and pick from GitHub's matches, each with its profile picture. */
function DevPicker({ value, onChange, disabled, onRepo }: { value: string; onChange: (v: string) => void; disabled: boolean; onRepo: (r: Repo | null) => void }) {
  const [users, setUsers] = useState<GhUser[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const [picked, setPicked] = useState<GhUser | null>(null);
  // "name", "@name", or a pasted github.com/name or github.com/name/repo link.
  const link = value.trim().match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([A-Za-z0-9-]{1,39})(?:\/([A-Za-z0-9._-]{1,100}))?/i);
  const term = link ? link[1] : value.trim().replace(/^@/, "");
  const linkRepo = link?.[2]?.replace(/\.git$/i, "") ?? null;

  useEffect(() => {
    if (picked && picked.login.toLowerCase() === term.toLowerCase()) return;
    if (link) {
      // A pasted link names the dev already: take it as picked, no search needed. (Wait for typing to pause.)
      const t = setTimeout(() => {
        setPicked({ login: term, id: 0, avatar: `https://github.com/${term}.png?size=64` });
        setUsers([]);
        setOpen(false);
      }, 400);
      return () => clearTimeout(t);
    }
    setPicked(null);
    if (!/^[A-Za-z0-9-]{2,39}$/.test(term)) { setUsers([]); setLoading(false); return; }
    const ctl = new AbortController();
    setLoading(true);
    const t = setTimeout(() => {
      fetch(`/api/github-search?q=${encodeURIComponent(term)}`, { signal: ctl.signal })
        .then((r) => r.json())
        .then((d: { users: GhUser[] | null }) => { setUsers(d.users ?? []); setActive(0); setLoading(false); })
        .catch(() => {});
    }, 300);
    return () => { clearTimeout(t); ctl.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [term]);

  const choose = (u: GhUser) => { setPicked(u); onChange(u.login); setOpen(false); setUsers([]); };
  const show = open && term.length >= 2 && (users.length > 0 || loading);

  return (
    <div className="lf dev-pick">
      <span>GitHub dev who gets the fees</span>
      <div className={`dev-pick-box${picked ? " has" : ""}`}>
        {picked && <img src={picked.avatar} alt="" />}
        <input
          value={value}
          onChange={(e) => { onChange(e.target.value); setOpen(true); }}
          onFocus={() => setOpen(true)}
          onBlur={() => { setTimeout(() => setOpen(false), 150); if (link && picked) onChange(picked.login); }}
          onKeyDown={(e) => {
            if (!show || !users.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % users.length); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + users.length) % users.length); }
            else if (e.key === "Enter") { e.preventDefault(); choose(users[active]); }
            else if (e.key === "Escape") setOpen(false);
          }}
          placeholder="Search a GitHub username"
          disabled={disabled}
          autoCapitalize="none"
          autoCorrect="off"
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={show}
          aria-controls="dev-pick-list"
          aria-label="GitHub dev who gets the fees"
          required
        />
        {picked && <a className="dev-pick-link" href={`https://github.com/${picked.login}`} target="_blank" rel="noreferrer">github.com/{picked.login} ↗</a>}
      </div>
      {show && (
        <ul className="dev-pick-list" id="dev-pick-list" role="listbox">
          {users.length === 0 && <li className="dev-pick-empty">Searching GitHub…</li>}
          {users.map((u, i) => (
            <li key={u.id} role="option" aria-selected={i === active} className={i === active ? "on" : ""}
              onMouseDown={(e) => { e.preventDefault(); choose(u); }} onMouseEnter={() => setActive(i)}>
              <img src={u.avatar} alt="" loading="lazy" />
              <b>{u.login}</b>
              <small>github.com/{u.login}</small>
            </li>
          ))}
        </ul>
      )}
      {picked && <RepoPicker login={picked.login} want={linkRepo} disabled={disabled} onRepo={onRepo} />}
    </div>
  );
}

type Repo = { name: string; url: string; description: string | null; language: string | null; stars: number; pushed: string; fork: boolean };

/** The picked dev's repos: choose the one the coin is for (fills name, ticker, description and website). */
function RepoPicker({ login, want, disabled, onRepo }: { login: string; want: string | null; disabled: boolean; onRepo: (r: Repo | null) => void }) {
  const [repos, setRepos] = useState<Repo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<Repo | null>(null);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);

  useEffect(() => {
    setRepos(null); setFailed(false); setChosen(null); setQ("");
    const ctl = new AbortController();
    fetch(`/api/github-repos?login=${encodeURIComponent(login)}`, { signal: ctl.signal })
      .then((r) => r.json())
      .then((d: { repos: Repo[] | null }) => {
        if (!d.repos) { setFailed(true); return; }
        setRepos(d.repos);
      })
      .catch(() => {});
    return () => ctl.abort();
  }, [login]);

  useEffect(() => {
    const hit = want && repos ? repos.find((r) => r.name.toLowerCase() === want.toLowerCase()) : null;
    if (hit && hit !== chosen) { setChosen(hit); onRepo(hit); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [repos, want]);

  const list = (repos ?? []).filter((r) => !q || r.name.toLowerCase().includes(q.toLowerCase())).slice(0, 50);
  const choose = (r: Repo) => { setChosen(r); setQ(""); setOpen(false); onRepo(r); };

  return (
    <div className="lf dev-pick repo-pick">
      <span>Repository <em>{repos ? `${repos.length}${repos.length >= 100 ? "+" : ""} public` : failed ? "couldn't load" : "loading…"}</em></span>
      <div className="dev-pick-box">
        <input
          value={open ? q : chosen ? chosen.name : q}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setActive(0); }}
          onFocus={() => { setOpen(true); setQ(""); }}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (!open || !list.length) return;
            if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (a + 1) % list.length); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => (a - 1 + list.length) % list.length); }
            else if (e.key === "Enter") { e.preventDefault(); choose(list[active]); }
            else if (e.key === "Escape") setOpen(false);
          }}
          placeholder={repos?.length === 0 ? "No public repos" : "Pick the repo this coin is for (optional)"}
          disabled={disabled || !repos?.length}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded={open}
          aria-controls="repo-pick-list"
          aria-label="Repository"
        />
        {chosen && !open && (
          <button type="button" className="repo-pick-clear" onClick={() => { setChosen(null); onRepo(null); }} disabled={disabled} aria-label="Clear the repo">×</button>
        )}
      </div>
      {open && list.length > 0 && (
        <ul className="dev-pick-list repo-pick-list" id="repo-pick-list" role="listbox">
          {list.map((r, i) => (
            <li key={r.name} role="option" aria-selected={i === active} className={i === active ? "on" : ""}
              onMouseDown={(e) => { e.preventDefault(); choose(r); }} onMouseEnter={() => setActive(i)}>
              <b>{r.name}{r.fork && <i> fork</i>}</b>
              <span className="repo-pick-meta">{r.language && <>{r.language} · </>}★ {r.stars.toLocaleString("en")}</span>
              {r.description && <small>{r.description}</small>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
