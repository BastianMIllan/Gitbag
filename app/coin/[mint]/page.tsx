import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import type { Metadata } from "next";
import { enrichMints } from "@/lib/coins";
import { avatarUrl, githubById, githubReadme, githubStats, tokenMarkets, type TokenMarket } from "@/lib/enrich";
import { tokenMeta, type TokenMeta } from "@/lib/meta";
import { repoForCoin } from "@/lib/signal";
import { isMint } from "@/lib/logo";
import { fmtCount, fmtPrice, fmtUsd, short, timeAgo } from "@/lib/format";
import type { DevCoin } from "@/lib/coins";
import CoinLogo from "../../coin-logo";
import CopyButton from "../../copy-button";
import RepoSignal from "../../repo-signal";
import DevAbout from "../../dev-about";
import Readme from "../../readme";
import LiveClaims from "../../live-claims";
import Watchers from "../../watchers";
import TradeBox from "../../trade/trade-box";
import StickyRail from "./sticky-rail";
import { DevDock, MobileTradeBar, OpenDev, TradeDock } from "./trade-dock";
import CoinTerminal from "../../chart/coin-terminal";
import { cachedClaims } from "@/lib/claims";
import { holderStats, poolFlow, type HolderStats } from "@/lib/gecko";
import FlowCard from "../../chart/flow-card";
import { WithRail } from "../../side-rail";
import { GithubMark, PumpLogo, XMark } from "../../brands";
import { IconChart, IconChevron, IconExternal, IconPeople } from "../../icons";

type Props = { params: Promise<{ mint: string }>; searchParams: Promise<{ dev?: string }> };

async function loadCoin(mint: string): Promise<DevCoin> {
  // enrichMints fills in coins DexScreener doesn't list from their pump.fun bonding curve.
  const { markets, metas } = await enrichMints([mint]).catch(async () => ({
    markets: await tokenMarkets([mint]).catch(() => new Map<string, TokenMarket>()),
    metas: await tokenMeta([mint]).catch(() => new Map<string, TokenMeta>()),
  }));
  return { mint, shareBps: 0, m: markets.get(mint) ?? null, meta: metas.get(mint) ?? null };
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { mint } = await params;
  if (!isMint(mint)) return { title: "Coin · GitBag" };
  const c = await loadCoin(mint);
  const sym = c.m?.symbol ?? c.meta?.symbol;
  return { title: sym ? `$${sym} · GitBag` : "Coin · GitBag" };
}

function Pct({ n }: { n: number | null | undefined }) {
  if (n === null || n === undefined) return <span className="muted">—</span>;
  return <span className={n < 0 ? "neg" : "pos"}>{`${n > 0 ? "+" : ""}${n.toFixed(Math.abs(n) < 10 ? 1 : 0)}%`}</span>;
}

/** Terminal-style top bar: who the coin is on the left, market cap big and the key numbers on the right. */
function CoinHeader({ coin, holders }: { coin: DevCoin; holders: HolderStats | null }) {
  const m = coin.m;
  const symbol = m?.symbol ?? coin.meta?.symbol ?? null;
  const name = m?.name ?? coin.meta?.name ?? null;
  const x = m?.socials.find((s) => s.kind === "x");
  const stats: [string, React.ReactNode][] = [
    ["Price", m?.priceUsd ? fmtPrice(m.priceUsd) : "—"],
    ["24h change", <Pct key="24h" n={m?.change24h} />],
    ["24h volume", m ? fmtUsd(m.volume24h) : "—"],
    ["Liquidity", !m ? "—" : m.liquidity === null && m.dex === "pumpfun" ? "On curve" : fmtUsd(m.liquidity)],
    ["Holders", holders ? fmtCount(holders.count) : "—"],
    ["Top 10", holders?.top10 != null ? <span key="t10" className={holders.top10 > 50 ? "neg" : undefined}>{holders.top10.toFixed(1)}%</span> : "—"],
  ];
  return (
    <div className="ct-bar">
      <div className="ct-id">
        <CoinLogo srcs={[`/logo/${coin.mint}`, m?.image, coin.meta?.image]} letter={symbol ?? "?"} size={38} className="coin-logo ct-logo" />
        <div className="ct-names">
          {/* Like GMGN/Axiom: ticker with its link icons on top, name, address and age underneath. */}
          <div className="ct-line1">
            <span className="ct-sym">{symbol ?? short(coin.mint)}</span>
            <a href={`https://pump.fun/coin/${coin.mint}`} target="_blank" rel="noreferrer" className="ct-ic" aria-label="Open on pump.fun" data-tip="pump.fun"><PumpLogo size={15} /></a>
            <a href={m?.url ?? `https://dexscreener.com/solana/${coin.mint}`} target="_blank" rel="noreferrer" className="ct-ic" aria-label="Open on DexScreener" data-tip="DexScreener"><IconChart size={14} /></a>
            {x && <a href={x.url} target="_blank" rel="noreferrer nofollow" className="ct-ic" aria-label="The coin's X account" data-tip="The coin's X account"><XMark size={13} /></a>}
          </div>
          <div className="ct-line2">
            <span className="ct-name">{name ?? "Unnamed coin"}</span>
            <CopyButton text={coin.mint} label={short(coin.mint)} inline />
            {m?.pairCreatedAt ? <span className="ct-age" data-tip="Time since the coin started trading">{timeAgo(m.pairCreatedAt / 1000).replace(" ago", "")}</span> : null}
            <Watchers mint={coin.mint} />
          </div>
        </div>
      </div>
      <div className="ct-right">
        <div className="ct-mc"><span>Market cap</span><b>{fmtUsd(m?.marketCap)} <em className="ct-mc-ch"><Pct n={m?.change24h} /></em></b></div>
        <dl className="ct-stats">
          {stats.map(([k, v]) => (
            <div key={k}><dt>{k}</dt><dd>{v}</dd></div>
          ))}
        </dl>
      </div>
    </div>
  );
}

/** The coin's live chart with its latest trades under it: DexScreener's embed, dark and stripped down, inside our own page. */
// Which chart coin pages show: "ours" (GeckoTerminal data drawn by us) or "dexscreener" (their embed).
const CHART_SOURCE: "ours" | "dexscreener" = "ours";

/** Our chart and trades list, with the dev's fee claims pinned on the candles. */
async function OurChart({ coin, devId, holderCount }: { coin: DevCoin; devId: string | null; holderCount: number | null }) {
  const m = coin.m;
  // The pool DexScreener reports is the same one GeckoTerminal charts.
  const pool = m?.pairAddress ?? null;
  const supply = m?.marketCap && m.priceUsd ? m.marketCap / m.priceUsd : 1_000_000_000;
  const [claims, user] = devId ? await Promise.all([cachedClaims().catch(() => []), githubById(devId)]) : [[], null];
  const mine = claims.filter((c) => c.userId === devId && c.quote === "SOL");
  return (
    <CoinTerminal
      mint={coin.mint}
      pool={pool}
      supply={supply}
      priceUsd={m?.priceUsd ?? null}
      holderCount={holderCount}
      symbol={m?.symbol ?? coin.meta?.symbol ?? "coin"}
      claims={mine.map((c) => ({ t: c.timestamp, sol: c.amount }))}
      dev={devId ? { id: devId, login: user?.login ?? `GitHub #${devId}` } : null}
      devWallets={[...new Set(mine.map((c) => c.recipient))]}
    />
  );
}

/** DexScreener's embedded chart (kept for switching back: set CHART_SOURCE to "dexscreener"). */
function Chart({ coin }: { coin: DevCoin }) {
  const pair = coin.m?.url;
  if (!pair) {
    return (
      <div className="chart-box empty">
        <p className="muted">No chart yet: this coin hasn&apos;t traded.</p>
      </div>
    );
  }
  const src = `${pair}?embed=1&loadChartSettings=0&trades=1&tabs=0&info=0&chartLeftToolbar=0&chartTheme=dark&theme=dark&chartStyle=1&chartType=marketCap&interval=15`;
  return (
    <div className="chart-box">
      <iframe src={src} title="Price chart" referrerPolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups" />
    </div>
  );
}

/** The right-hand panel: who the dev is, the repo this coin is about, and what that repo does. */
async function DevPanel({ devId, coin }: { devId: string; coin: DevCoin }) {
  const user = await githubById(devId);
  if (!user) {
    return (
      <div className="card">
        <p className="muted sm">Couldn&apos;t load this dev&apos;s GitHub right now. <Link href={`/dev/${devId}`}>Open their profile</Link></p>
      </div>
    );
  }
  const stats = await githubStats(user.login);
  const repo = stats ? await repoForCoin(coin, stats.repos) : null;
  const full = repo ? (repo.name.includes("/") ? repo.name : `${user.login}/${repo.name}`) : null;
  const readme = full ? await githubReadme(full) : null;

  return (
    <div className="dev-panel">
      <div className="card dp-who">
        <div className="dp-head">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="avatar" src={avatarUrl(devId, 112)} alt="" width={48} height={48} />
          <div className="dp-id">
            <Link href={`/dev/${devId}`} className="dp-login">{user.login}</Link>
            {user.name && <div className="muted sm">{user.name}</div>}
            <div className="muted sm"><IconPeople size={12} /> {fmtCount(user.followers)} followers · {fmtCount(user.public_repos)} repos</div>
          </div>
        </div>
        <DevAbout u={user} />
        <div className="dp-actions">
          <Link href={`/dev/${devId}`} className="btn sm">View profile <IconChevron size={12} /></Link>
          <a href={user.html_url} target="_blank" rel="noreferrer" className="btn sm"><GithubMark size={14} /> GitHub</a>
        </div>
      </div>

      <RepoSignal devId={devId} coin={coin} />

      {repo && full && (
        <div className="card dp-readme">
          <div className="dp-h">What {full.split("/")[1]} is about</div>
          {repo.description && <p className="dp-desc">{repo.description}</p>}
          {readme && <Readme md={readme} skip={repo.description} />}
          {!repo.description && !readme && <p className="muted sm">This repo has no description or README.</p>}
          <a href={`${repo.html_url}#readme`} target="_blank" rel="noreferrer" className="dp-more">
            Read more on GitHub <IconExternal size={11} />
          </a>
        </div>
      )}
    </div>
  );
}

/** Phones: who the dev is, right under the coin. A tap slides up their card, repo and README. */
async function DevStrip({ devId }: { devId: string }) {
  const user = await githubById(devId);
  return (
    <OpenDev className="dev-strip">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img className="avatar" src={avatarUrl(devId, 72)} alt="" width={34} height={34} />
      <span className="ds-txt">
        <b>{user?.login ?? `GitHub #${devId}`}</b>
        <span>{user ? `Fees go to this dev · ${fmtCount(user.followers)} followers` : "Fees go to this dev"}</span>
      </span>
      <span className="ds-go">Dev & repo <IconChevron size={12} /></span>
    </OpenDev>
  );
}

/** Buys vs sells and price change per window, under the Buy/Sell box. */
async function Flow({ pool }: { pool: string }) {
  const flow = await poolFlow(pool);
  return flow ? <FlowCard flow={flow} /> : null;
}

export default async function CoinPage({ params, searchParams }: Props) {
  const [{ mint }, { dev }] = await Promise.all([params, searchParams]);
  if (!isMint(mint)) notFound();
  const devId = dev && /^\d{1,20}$/.test(dev) ? dev : null;
  const [coin, holders] = await Promise.all([loadCoin(mint), holderStats(mint)]);

  const sym = coin.m?.symbol ?? coin.meta?.symbol ?? "coin";
  const rail = (
    <>
      {/* The dev's card sits on top, then Buy/Sell, then the repo (order is set in globals.css). */}
      <StickyRail />
      <TradeDock>
        <TradeBox mint={coin.mint} symbol={sym} />
      </TradeDock>
      {coin.m?.pairAddress && (
        <Suspense fallback={null}>
          <Flow pool={coin.m.pairAddress} />
        </Suspense>
      )}
      <DevDock>
        {devId ? (
          <Suspense fallback={<div className="card skel-lines dp-who"><i /><i /><i /></div>}>
            <DevPanel devId={devId} coin={coin} />
          </Suspense>
        ) : (
          <div className="card"><p className="muted sm">Open this coin from a claim, Hunt or a dev&apos;s profile to see the dev it pays.</p></div>
        )}
      </DevDock>
    </>
  );

  return (
    <WithRail rail={rail} left={<Suspense fallback={null}><LiveClaims /></Suspense>}>
      <div className="coin-page">
        {/* One panel like a trading terminal: the coin's bar on top, the chart right under it. */}
        <div className="card flush coin-term">
          <CoinHeader coin={coin} holders={holders} />
          {coin.m?.pairAddress && (
            <div className="ct-flow">
              <Suspense fallback={null}>
                <Flow pool={coin.m.pairAddress} />
              </Suspense>
            </div>
          )}
          {devId && (
            <Suspense fallback={null}>
              <DevStrip devId={devId} />
            </Suspense>
          )}
          {CHART_SOURCE === "ours" ? <OurChart coin={coin} devId={devId} holderCount={holders?.count ?? null} /> : <Chart coin={coin} />}
        </div>
      </div>
      <MobileTradeBar symbol={sym} price={coin.m?.marketCap ? fmtUsd(coin.m.marketCap) : null} change={coin.m?.change24h ?? null} />
    </WithRail>
  );
}
