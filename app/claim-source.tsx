import Link from "next/link";
import { Suspense } from "react";
import RepoSignal from "./repo-signal";
import { getBreakdown, type Breakdown } from "@/lib/breakdown";
import { enrichMints, type DevCoin } from "@/lib/coins";
import { fmtDate, fmtNum, fmtUsd, short, timeAgo } from "@/lib/format";
import { CoinCard } from "./coin-card";
import { PumpLogo } from "./brands";
import CoinLogo from "./coin-logo";
import { IconChevron, IconClock, IconCoin, IconInfo } from "./icons";

/** Every dev's linked coins, keyed by fee vault. Loaded once per feed render and shared by all cards. */
export type CoinsByVault = Promise<Map<string, DevCoin[]>>;

type Props = { vault: string; signature: string; devId: string; coins: CoinsByVault };

// A card waits at most this long for its trace. The work keeps going and the answer shows on a later refresh.
const TRACE_DEADLINE_MS = 20_000;

async function traceWithin(vault: string, signature: string): Promise<Breakdown | "slow" | "failed"> {
  const work = getBreakdown(vault, signature).catch(() => "failed" as const);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const slow = new Promise<"slow">((r) => {
    timer = setTimeout(() => r("slow"), TRACE_DEADLINE_MS);
  });
  try {
    return await Promise.race([work, slow]);
  } finally {
    clearTimeout(timer);
  }
}

function sym(c: DevCoin) {
  const x = c.m?.symbol ?? c.meta?.symbol;
  return x ? `$${x}` : short(c.mint);
}

/** "Claimed from": the coin(s) whose fees made up this claim, biggest first. */
export default async function ClaimSource({ vault, signature, devId, coins }: Props) {
  const bd = await traceWithin(vault, signature);

  if (typeof bd === "string" || bd.sources.length === 0) {
    const top = ((await coins).get(vault) ?? [])[0];
    return (
      <div className="source">
        <SourceNote bd={bd} />
        {top && (
          <>
            <div className="sub-lbl">Their biggest coin</div>
            <CoinCard coin={top} compact devId={devId} />
            <Suspense fallback={null}><RepoSignal devId={devId} coin={top} /></Suspense>
          </>
        )}
      </div>
    );
  }

  const { markets, metas } = await enrichMints(bd.sources.map((s) => s.mint));
  const list = bd.sources.map((s) => ({
    s,
    coin: { mint: s.mint, shareBps: s.bps, m: markets.get(s.mint) ?? null, meta: metas.get(s.mint) ?? null } as DevCoin,
  }));
  const total = bd.totalSol || 1;
  const pct = (sol: number) => Math.round((sol / total) * 100);
  const [main, ...rest] = list;

  return (
    <div className="source">
      <div className="source-head claimed-head">
        <IconCoin size={14} />
        <span className="source-title">
          Claimed from <b>{sym(main.coin)}</b>
          {rest.length > 0 && <span className="muted"> and {rest.length} more coin{rest.length === 1 ? "" : "s"}</span>}
        </span>
        {main.s.lastAt > 0 && <span className="source-when" data-tip="When this coin last paid a trading fee into the dev's vault" data-tip-pos="end">last fee {timeAgo(main.s.lastAt)}</span>}
      </div>

      {rest.length > 0 && (
        <>
          <div className="source-bar" aria-hidden>
            {list.slice(0, 6).map(({ s }, i) => (
              <i key={s.mint} className={`c${i}`} style={{ width: `${Math.max(2, (s.sol / total) * 100)}%` }} />
            ))}
          </div>
          <div className="sub-lbl">
            <i className="dot-c c0" /> {pct(main.s.sol)}% of this claim · {fmtNum(main.s.sol)} SOL
          </div>
        </>
      )}

      <div className="claimed-coin"><CoinCard coin={main.coin} compact devId={devId} /></div>
      <Suspense fallback={null}><RepoSignal devId={devId} coin={main.coin} /></Suspense>

      {rest.length > 0 && (
        <ul className="src-list">
          {rest.slice(0, 5).map(({ s, coin }, i) => {
            return (
              <li key={s.mint}>
                <i className={`dot-c c${i + 1}`} />
                <CoinLogo srcs={[`/logo/${coin.mint}`, coin.m?.image, coin.meta?.image]} letter={coin.m?.symbol ?? coin.meta?.symbol ?? "?"} size={24} className="src-logo" />
                <Link href={`/coin/${s.mint}?dev=${devId}`} className="src-sym">{sym(coin)}</Link>
                <span className="src-amt">{fmtNum(s.sol)} SOL · {pct(s.sol)}%</span>
                <span className="src-mc muted">{fmtUsd(coin.m?.marketCap)}</span>
                <a href={`https://pump.fun/coin/${s.mint}`} target="_blank" rel="noreferrer" className="src-pump" aria-label={`Open ${sym(coin)} on pump.fun`}><PumpLogo size={18} /></a>
              </li>
            );
          })}
          {rest.length > 5 && (
            <li className="src-more">
              <Link href={`/dev/${devId}`}>+{rest.length - 5} more on their profile <IconChevron size={12} /></Link>
            </li>
          )}
        </ul>
      )}
      {!bd.complete && <div className="sub-lbl">Based on the last {bd.scanned} fee payments before this claim.</div>}
    </div>
  );
}

/** Plain-language reason when a claim has no coin to show. */
function SourceNote({ bd }: { bd: Breakdown | "slow" | "failed" }) {
  if (bd === "slow") {
    return <p className="source-note"><IconClock size={14} /> Still working out which coin paid this. It&apos;ll appear on the next update.</p>;
  }
  if (bd === "failed") {
    return <p className="source-note"><IconClock size={14} /> Couldn&apos;t reach Solana to check which coin paid this. Trying again on the next update.</p>;
  }
  if (bd.prevClaimAt) {
    return (
      <p className="source-note">
        <IconInfo size={14} /> No coin paid new fees since their last claim on {fmtDate(bd.prevClaimAt)}, so this was SOL left over in their fee vault.
      </p>
    );
  }
  if (!bd.complete) {
    return <p className="source-note"><IconInfo size={14} /> The coin fees behind this claim are older than the {bd.scanned} payments we check.</p>;
  }
  return <p className="source-note"><IconInfo size={14} /> No coin fees were paid into this vault before the claim.</p>;
}

/** For cards further down the feed, which aren't traced: the dev's biggest coin, clearly labelled. */
export async function DevTopCoin({ vault, devId, coins }: { vault: string; devId: string; coins: CoinsByVault }) {
  const top = ((await coins).get(vault) ?? [])[0];
  if (!top) return null;
  return (
    <div className="source">
      <div className="source-head muted"><IconCoin size={14} /> Their biggest coin</div>
      <CoinCard coin={top} compact devId={devId} />
      <Suspense fallback={null}><RepoSignal devId={devId} coin={top} /></Suspense>
    </div>
  );
}

/** Profile button; adds the coin count once the dev's coins have loaded. */
export async function ProfileLink({ devId, vault, coins }: { devId: string; vault: string; coins: CoinsByVault }) {
  const n = ((await coins).get(vault) ?? []).length;
  return <ProfileLinkStatic devId={devId} label={n > 1 ? `View profile · ${n} coins` : "View profile"} />;
}

export function ProfileLinkStatic({ devId, label = "View profile" }: { devId: string; label?: string }) {
  return (
    <Link href={`/dev/${devId}`} className="btn block profile-btn">
      {label}
      <IconChevron size={16} />
    </Link>
  );
}

export function ClaimSourceLoading({ label = "Finding which coin paid this…" }: { label?: string }) {
  return (
    <div className="source loading">
      <div className="source-head muted"><IconCoin size={14} /> {label}</div>
      <div className="skel" />
    </div>
  );
}
