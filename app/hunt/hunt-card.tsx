import Link from "next/link";
import { avatarUrl } from "@/lib/enrich";
import type { HuntRow } from "@/lib/hunt";
import { fmtCount, fmtNum, fmtUsd, timeAgo } from "@/lib/format";
import CoinLogo from "../coin-logo";
import { BullMeter } from "../repo-signal";
import { HideableItem, HideDevButton } from "../hidden-devs";
import { IconChevron, IconFork, IconPeople, IconRepeat, IconStar } from "../icons";

const pct = (n: number | null) => (n === null ? null : `${n > 0 ? "+" : ""}${n.toFixed(0)}%`);

function oddsLabel(odds: number) {
  if (odds >= 70) return { text: "Very likely", cls: "odds hi" };
  if (odds >= 50) return { text: "Likely", cls: "odds mid" };
  if (odds >= 30) return { text: "Maybe", cls: "odds lo" };
  return { text: "Long shot", cls: "odds none" };
}

export function HuntCard({ r, rank, solUsd }: { r: HuntRow; rank: number; solUsd: number | null }) {
  const who = r.login ?? `GitHub #${r.userId}`;
  const o = oddsLabel(r.odds);
  const c = r.top;
  return (
    <HideableItem devId={r.userId} className="card hunt">
      <div className="hunt-head">
        <span className="hunt-rank">{rank}</span>
        <Link href={`/dev/${r.userId}`} className="hunt-dev">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="avatar" src={avatarUrl(r.userId, 80)} alt="" width={40} height={40} loading={rank <= 8 ? "eager" : "lazy"} decoding="async" />
          <span className="hunt-who">
            <b>{who}</b>
            <span className="muted sm">
              <IconPeople size={12} /> {fmtCount(r.followers)} followers
              {r.lastPush && <> · code {timeAgo(Date.parse(r.lastPush) / 1000)}</>}
            </span>
          </span>
        </Link>
        <span className={o.cls} data-tip="Claim chance, 0 to 100: our guess at how likely this dev is to claim soon. Bigger pot, busier coin, more followers and an active GitHub all push it up." data-tip-pos="end" tabIndex={0}>
          <span className="odds-txt">
            <b>{o.text}</b>
            <span>claim chance</span>
          </span>
          <span className="odds-ring" style={{ "--p": r.odds } as React.CSSProperties}>
            <svg viewBox="0 0 36 36" aria-hidden>
              <circle cx="18" cy="18" r="15.5" className="odds-bg" />
              <circle cx="18" cy="18" r="15.5" className="odds-fg" pathLength={100} />
            </svg>
            <b>{r.odds}</b>
          </span>
        </span>
      </div>

      <div className="hunt-pot">
        <div>
          <span className="muted sm" data-tip="SOL sitting in this dev's pump.fun fee vault right now. Only they can claim it, by signing in with GitHub.">Waiting to be claimed</span>
          <b className="sol">{fmtNum(r.sol)} SOL</b>
          {solUsd && <span className="muted sm">{fmtUsd(r.sol * solUsd)}</span>}
          {(r.pendingSol ?? 0) >= 0.001 && (
            <span className="muted sm" data-tip="Fees this coin has earned that are still in its own fee account. They move to the dev's vault on the next payout, and the dev can claim them then.">
              incl. {fmtNum(r.pendingSol!)} not paid out yet
            </span>
          )}
        </div>
        {r.claimedSol > 0 ? (
          <span className="label repeat" data-tip={`Has claimed ${fmtNum(r.claimedSol)} SOL before${r.lastClaimed ? `, last time ${timeAgo(r.lastClaimed)}` : ""}, so they know how. Likely to come back.`} data-tip-pos="end">
            <IconRepeat size={12} /> Claimed {fmtNum(r.claimedSol)} SOL before
          </span>
        ) : (
          <span className="label never" data-tip="This dev has never claimed. Their first claim would show up gold on the live feed." data-tip-pos="end"><IconStar size={12} /> Never claimed</span>
        )}
      </div>

      {(r.isNew || (r.perHour ?? 0) >= 0.05 || r.stale || r.faded) && (
        <div className="hunt-tags">
          {r.isNew && <span className="tag new" data-tip="This GitHub account got its fee vault in the last few minutes: a coin was just launched in their name.">New</span>}
          {(r.perHour ?? 0) >= 0.05 && (
            <span className="tag rising" data-tip="How fast the pot is filling right now, measured over the last few minutes of trading.">
              Rising +{fmtNum(r.perHour!)} SOL/h
            </span>
          )}
          {r.stale && (
            <span className="tag stale" data-tip="The coin is weeks old and the dev has never claimed, even with this much waiting. They may not know or care, so the score is cut.">
              Old &amp; unclaimed
            </span>
          )}
          {r.faded && (
            <span className="tag faded" data-tip="The pot is big next to what the coin is worth now, so the coin was much bigger before. Interest has faded.">
              Faded
            </span>
          )}
        </div>
      )}

      {c && (
        <Link className="hunt-coin" href={`/coin/${c.mint}?dev=${r.userId}`} data-mint={c.mint}>
          <CoinLogo srcs={[`/logo/${c.mint}`, c.image]} letter={(c.symbol || "?")[0]} size={32} />
          <span className="hunt-coin-name">
            <b>${c.symbol || "?"}</b>
            <span className="muted sm">
              {c.name}
              {r.launchedAt ? ` · launched ${timeAgo(Math.floor(r.launchedAt / 1000))}` : ""}
              {r.coins > 1 ? ` · +${r.coins - 1} more coin${r.coins > 2 ? "s" : ""}` : ""}
            </span>
          </span>
          <span className="hunt-coin-nums">
            <span><span className="muted">MC</span> {c.mcap != null ? fmtUsd(c.mcap) : "–"}</span>
            <span><span className="muted">Vol</span> {c.vol24 != null ? fmtUsd(c.vol24) : "–"}</span>
            {c.change24h !== null && <span className={c.change24h >= 0 ? "up" : "down"}>{pct(c.change24h)}</span>}
          </span>
        </Link>
      )}

      <div className="hunt-gh">
        <span className="hunt-gh-txt">
          {r.repo ? (
            <a href={r.repo.url} target="_blank" rel="noreferrer" className="mono">{r.repo.full}</a>
          ) : (
            r.login ? (
              <a href={`https://github.com/${r.login}`} target="_blank" rel="noreferrer" className="mono" data-tip="This coin's fees go to the dev's GitHub account as a whole, not one repo">github.com/{r.login}</a>
            ) : (
              <span className="muted">Linked to the dev&apos;s profile</span>
            )
          )}
          <span className="muted sm">
            <IconStar size={12} /> {fmtCount(r.repo?.stars ?? r.devStars)}
            {r.repo && <> · <IconFork size={12} /> {fmtCount(r.repo.forks)}</>}
          </span>
        </span>
        <BullMeter score={Math.max(3, r.bull)} />
      </div>

      <div className="hunt-foot">
        <Link href={`/dev/${r.userId}`} className="btn sm">View profile <IconChevron size={14} /></Link>
        <HideDevButton id={r.userId} name={who} />
      </div>
    </HideableItem>
  );
}

