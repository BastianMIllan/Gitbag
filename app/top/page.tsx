export const metadata = { title: "Top devs · GitBag" };

import Link from "next/link";
import { PLATFORM_GITHUB, type Claim } from "@/lib/pump";
import { cachedClaims } from "@/lib/claims";
import { avatarUrl, githubById, solPriceUsd } from "@/lib/enrich";
import { hiddenDevIds } from "@/lib/hidden";
import { isRelay } from "@/lib/relays";
import { WithRail } from "../side-rail";
import { fmtCount, fmtNum, fmtUsd, timeAgo } from "@/lib/format";
import { IconChevron, IconPeople } from "../icons";

export const dynamic = "force-dynamic";

type Row = { userId: string; lifetime: number; recent: number; claims: number; last: number };

export default async function Top({ searchParams }: { searchParams: Promise<{ by?: string }> }) {
  const { by } = await searchParams;
  const sort = by === "recent" ? "recent" : "lifetime";

  let claims: Claim[] = [];
  let failed = false;
  try {
    claims = await cachedClaims();
  } catch (e) {
    console.error("top: could not load claims", e);
    failed = true;
  }
  const hidden = new Set(await hiddenDevIds());
  const rows = new Map<string, Row>();
  for (const c of claims) {
    if (c.platform !== PLATFORM_GITHUB || c.quote !== "SOL" || hidden.has(c.userId) || isRelay(c.userId)) continue;
    const r = rows.get(c.userId) ?? { userId: c.userId, lifetime: 0, recent: 0, claims: 0, last: 0 };
    r.lifetime = Math.max(r.lifetime, c.lifetimeSol ?? 0);
    r.recent += c.amount;
    r.claims += 1;
    r.last = Math.max(r.last, c.timestamp);
    rows.set(c.userId, r);
  }
  const ranked = [...rows.values()].sort((a, b) => (sort === "recent" ? b.recent - a.recent : b.lifetime - a.lifetime));
  const [users, solUsd] = await Promise.all([Promise.all(ranked.map((r) => githubById(r.userId))), solPriceUsd()]);

  return (
    <WithRail>
      <div className="toolbar">
        <div className="seg" role="tablist">
          <Link href="/top" className={sort === "lifetime" ? "on" : ""}>All-time earned</Link>
          <Link href="/top?by=recent" className={sort === "recent" ? "on" : ""}>Claimed lately</Link>
        </div>
      </div>
      <p className="muted sm pad">Devs who claimed recently, ranked by {sort === "recent" ? "SOL claimed in the latest batch" : "total SOL ever claimed"}.</p>

      <ul className="card rank">
        {ranked.map((r, i) => {
          const u = users[i];
          const v = sort === "recent" ? r.recent : r.lifetime;
          return (
            <li key={r.userId}>
              <Link href={`/dev/${r.userId}`} className="rank-row">
                <span className={`pos-n n${i + 1}`}>{i + 1}</span>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="avatar" src={avatarUrl(r.userId, 80)} alt="" width={36} height={36} loading={i < 12 ? "eager" : "lazy"} decoding="async" />
                <div className="rank-txt">
                  <b>{u?.login ?? `GitHub #${r.userId}`}</b>
                  <span className="muted sm">
                    {u ? <><IconPeople size={12} /> {fmtCount(u.followers)} · </> : null}
                    {r.claims} claim{r.claims === 1 ? "" : "s"} · {timeAgo(r.last)}
                  </span>
                </div>
                <div className="rank-v">
                  <b>{fmtNum(v)} SOL</b>
                  {solUsd && <span className="muted sm">{fmtUsd(v * solUsd)}</span>}
                </div>
                <IconChevron size={16} className="muted" />
              </Link>
            </li>
          );
        })}
        {ranked.length === 0 && <li className="blank">{failed ? "Solana is busy right now. Refresh in a moment to see the leaderboard." : "No GitHub claims in the latest batch yet."}</li>}
      </ul>
    </WithRail>
  );
}
