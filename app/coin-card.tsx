import Link from "next/link";
import type { DevCoin } from "@/lib/coins";
import type { Social } from "@/lib/enrich";
import { fmtPrice, fmtUsd, short, timeAgo } from "@/lib/format";
import CopyButton from "./copy-button";
import CoinLogo from "./coin-logo";
import { IconChart, IconChat, IconCode, IconGlobe, IconLink } from "./icons";
import { PumpLogo, XMark } from "./brands";

const SOCIAL: Record<Social["kind"], { label: string; Icon: (p: { size?: number }) => React.ReactNode }> = {
  x: { label: "X", Icon: ({ size }) => <XMark size={size} /> },
  telegram: { label: "Telegram", Icon: IconChat },
  discord: { label: "Discord", Icon: IconChat },
  website: { label: "Website", Icon: IconGlobe },
  github: { label: "Repo", Icon: IconCode },
  other: { label: "Link", Icon: IconLink },
};

function Pct({ n }: { n: number | null }) {
  if (n === null || n === undefined) return <span className="muted">—</span>;
  return <span className={n < 0 ? "neg" : "pos"}>{`${n > 0 ? "+" : ""}${n.toFixed(Math.abs(n) < 10 ? 1 : 0)}%`}</span>;
}

/**
 * A coin's summary. Its name and Chart button open our own coin page (with the dev, when known);
 * on that page itself (onPage) the chart is already showing, so the button opens DexScreener instead.
 */
export function CoinCard({ coin, compact = false, devId, onPage = false }: { coin: DevCoin; compact?: boolean; devId?: string; onPage?: boolean }) {
  const m = coin.m;
  const symbol = m?.symbol ?? coin.meta?.symbol ?? null;
  const name = m?.name ?? coin.meta?.name ?? null;
  const buys = m?.buys24h ?? 0;
  const sells = m?.sells24h ?? 0;
  const buyPct = buys + sells > 0 ? (buys / (buys + sells)) * 100 : 50;
  const pump = `https://pump.fun/coin/${coin.mint}`;
  const page = `/coin/${coin.mint}${devId ? `?dev=${devId}` : ""}`;
  const dex = m?.url ?? `https://dexscreener.com/solana/${coin.mint}`;

  return (
    <div className={compact ? "coin compact" : "coin"}>
      {!compact && m?.header && (
        // eslint-disable-next-line @next/next/no-img-element
        <img className="coin-banner" src={m.header} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" />
      )}
      <div className="coin-head">
        <CoinLogo srcs={[`/logo/${coin.mint}`, m?.image, coin.meta?.image]} letter={symbol ?? "?"} />
        <div className="coin-id">
          <div className="coin-sym">
            {onPage ? <span>{symbol ? `${symbol}` : short(coin.mint)}</span> : <Link href={page}>{symbol ? `${symbol}` : short(coin.mint)}</Link>}
            <CopyButton text={coin.mint} icon tip={`Copy contract address ${short(coin.mint)}`} />
            {coin.shareBps > 0 && <span className="label" data-tip="How much of this coin's trading fees go to the dev's vault">{(coin.shareBps / 100).toFixed(0)}% fees to dev</span>}
          </div>
          <div className="coin-name">{name ?? "Unnamed coin"}{m?.priceUsd ? ` · ${fmtPrice(m.priceUsd)}` : m ? "" : " · not trading yet"}</div>
        </div>
        <div className="coin-mc">
          <div className="mcv">{fmtUsd(m?.marketCap)}</div>
          <div className="mcl">{m ? <><Pct n={m.change24h} /> 24h</> : "mcap"}</div>
        </div>
      </div>

      {/* Same rows for every coin, so cards side by side line up; a coin with no trading shows dashes. */}
      <div className="kv">
        <div>
          <span>Liquidity{m?.dex === "pumpfun" && m.liquidity !== null && <em data-tip="SOL in pump.fun's bonding curve"> · curve</em>}</span>
          <b>{!m ? <span className="muted">—</span> : m.liquidity === null && m.dex === "pumpfun" ? "On curve" : fmtUsd(m.liquidity)}</b>
        </div>
        <div><span>Vol 24h</span><b>{m?.volume24h != null ? `${fmtUsd(m.volume24h)}${m.volumeFloor ? "+" : ""}` : <span className="muted">—</span>}</b></div>
        <div>
          <span>Vol 1h{m?.change1h != null && <> · <Pct n={m.change1h} /></>}</span>
          <b data-tip="Dollars traded in the last hour">{m?.volume1h != null ? fmtUsd(m.volume1h) : <span className="muted">—</span>}</b>
        </div>
        <div><span>Token age</span><b data-tip="How long ago the coin was made">{m?.pairCreatedAt ? timeAgo(m.pairCreatedAt / 1000).replace(" ago", "") : <span className="muted">—</span>}</b></div>
      </div>

      {m?.lastTradeAt !== undefined && !(m.volume24h && m.volume24h > 0) && (
        <p className="coin-quiet">
          {m.lastTradeAt
            ? <>No trades in the last 24h · last trade <b>{timeAgo(m.lastTradeAt / 1000)}</b>. A fee claim now pays out fees earned earlier.</>
            : <>No recent trades found on its pump.fun curve.</>}
        </p>
      )}

      {!compact && (
        <div className={buys + sells > 0 ? "txbar" : "txbar empty"}>
          <div className="txlbl">
            {buys + sells > 0 ? (
              <><span className="pos">{buys} buys</span><span className="muted">24h txns</span><span className="neg">{sells} sells</span></>
            ) : (
              <span className="muted">No trades in the last 24h</span>
            )}
          </div>
          <div className="bar"><i style={{ width: `${buys + sells > 0 ? buyPct : 0}%` }} /></div>
        </div>
      )}

      <div className="coin-actions">
        {m?.socials.map((s) => {
          const { label, Icon } = SOCIAL[s.kind];
          return (
            <a key={s.url} href={s.url} target="_blank" rel="noreferrer nofollow" className={`btn sm ${s.kind}`} aria-label={label} data-tip={s.kind === "x" ? "The coin's X account" : undefined}>
              <Icon size={14} />{s.kind !== "x" && <> {label}</>}
            </a>
          );
        })}
        {onPage ? (
          <a href={dex} target="_blank" rel="noreferrer" className="btn sm" data-tip="Open this coin on DexScreener"><IconChart size={14} /> DexScreener</a>
        ) : (
          <Link href={page} className="btn sm" data-tip="Chart, dev and repo for this coin"><IconChart size={14} /> Chart</Link>
        )}
        <a href={pump} target="_blank" rel="noreferrer" className="btn sm"><PumpLogo size={15} /> pump.fun</a>
        {!compact && <CopyButton text={coin.mint} />}
      </div>
      {!compact && <div className="ca">{coin.mint}</div>}
    </div>
  );
}
