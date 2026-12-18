import Link from "next/link";
import { Suspense } from "react";
import { PLATFORM_NAMES } from "@/lib/pump";
import { avatarUrl } from "@/lib/enrich";
import { cleanQuery, feedHref } from "@/lib/feed-query";
import { feedView, isFirstClaim, isGh } from "@/lib/feed-view";
import { fmtCount, fmtNum, fmtUsd, short, timeAgo } from "@/lib/format";
import { coinsForVaults, type DevCoin } from "@/lib/coins";
import ClaimSource, { ClaimSourceLoading, DevTopCoin, ProfileLink, ProfileLinkStatic } from "../claim-source";
import { SideRail, WithRail } from "../side-rail";
import { HideableItem, HideDevButton } from "../hidden-devs";
import { GithubMark } from "../brands";
import DevAbout from "../dev-about";
import { IconCoin, IconExternal, IconPeople, IconRepeat, IconStar } from "../icons";

export const dynamic = "force-dynamic";

// Claims traced to their source coin on each feed render (results are cached per claim).
const TRACE_LIMIT = 12;
// Cards rendered up front; the rest sit behind "Show older claims".
const PAGE_SIZE = 30;

type Search = Record<string, string | string[] | undefined>;

export default async function Feed({ searchParams }: { searchParams: Promise<Search> }) {
  const q = cleanQuery(await searchParams);
  const view = await feedView(q);
  const { filtering, failed, claims, hidden, base, users, solUsd, list } = view;

  const visible = q.more ? list : list.slice(0, PAGE_SIZE);
  const ghVisible = visible.filter(isGh);

  // Coin lookups are the slow part on a cold cache, so the cards render first and coins stream in.
  const coins = coinsForVaults(ghVisible.map((c) => c.socialFeePda)).catch(() => new Map<string, DevCoin[]>());

  return (
    <WithRail railFirst rail={<SideRail view={view} />}>
      <ul className="list feed-list">
        {visible.map((c, idx) => {
          const u = users.get(c.userId) ?? null;
          const first = isFirstClaim(c);
          // Claimed before: their all-time total is more than this one claim.
          const before = c.quote === "SOL" && c.lifetimeSol !== null && !first ? c.lifetimeSol - c.amount : null;
          const gh = isGh(c);
          const name = gh ? (u ? u.login : `GitHub #${c.userId}`) : `${PLATFORM_NAMES[c.platform] ?? "Platform"} #${c.userId}`;
          return (
            <HideableItem key={c.signature + c.userId} devId={gh ? c.userId : null} ts={c.timestamp} className={first ? "card claim first" : "card claim"}>
              {first && (
                <div className="first-banner">
                  <IconStar size={14} /> <b>First claim ever</b>
                  <span>{gh ? "This dev had never claimed before" : "Never claimed before"}</span>
                </div>
              )}
              <div className="claim-head">
                {gh ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img className="avatar" src={avatarUrl(c.userId, 96)} alt="" width={40} height={40} loading={idx < 6 ? "eager" : "lazy"} decoding="async" />
                ) : (
                  <div className="avatar ph" aria-hidden />
                )}
                <div className="claim-txt">
                  <div className="claim-who">
                    {gh ? (
                      <Link href={`/dev/${c.userId}`} className="who" data-tip={name.length > 16 ? name : undefined}>
                        <GithubMark size={14} /> <span className="who-name">{name}</span>
                      </Link>
                    ) : (
                      <span className="who"><span className="who-name">{name}</span></span>
                    )}{" "}
                    <span className="muted">claimed</span>
                  </div>
                  <div className="claim-meta">
                    <span>{timeAgo(c.timestamp)}</span>
                    {u && <span><IconPeople size={12} /> {fmtCount(u.followers)} followers</span>}
                    {c.lifetimeSol !== null && <span><IconCoin size={12} /> {fmtNum(c.lifetimeSol)} SOL all-time</span>}
                  </div>
                </div>
                <div className="claim-amt">
                  <b>{c.amount ? `+${fmtNum(c.amount)}` : "?"}</b> <span>{c.quote}</span>
                  {c.quote === "SOL" && solUsd && c.amount ? <div className="usd">{fmtUsd(c.amount * solUsd)}</div> : null}
                </div>
              </div>

              <div className="claim-tags">
                {before !== null && before > 0 && (
                  <span className="label repeat" data-tip={`This dev has claimed before: ${fmtNum(before)} SOL before this one`}>
                    <IconRepeat size={11} /> Claimed before
                  </span>
                )}
                <a className="label" href={`https://solscan.io/tx/${c.signature}`} target="_blank" rel="noreferrer" data-tip={`Open this claim on Solscan (tx ${short(c.signature)})`}>
                  View transaction <IconExternal size={11} />
                </a>
                {gh && <HideDevButton id={c.userId} name={name} compact />}
              </div>

              {gh &&
                (idx < TRACE_LIMIT ? (
                  <Suspense fallback={<ClaimSourceLoading />}>
                    <ClaimSource vault={c.socialFeePda} signature={c.signature} devId={c.userId} coins={coins} />
                  </Suspense>
                ) : (
                  <Suspense fallback={<ClaimSourceLoading label="Loading their coins…" />}>
                    <DevTopCoin vault={c.socialFeePda} devId={c.userId} coins={coins} />
                  </Suspense>
                ))}

              {gh && (
                <Suspense fallback={<ProfileLinkStatic devId={c.userId} />}>
                  <ProfileLink devId={c.userId} vault={c.socialFeePda} coins={coins} />
                </Suspense>
              )}

              {gh && u && <DevAbout u={u} />}
            </HideableItem>
          );
        })}
        {!q.more && list.length > PAGE_SIZE && (
          <li className="more">
            <Link href={feedHref(q, { more: "1" })} scroll={false} className="btn">
              Show {list.length - PAGE_SIZE} older claims
            </Link>
          </li>
        )}
        {!failed && list.length === 0 && (
          <li className="blank">
            {filtering ? (
              <>
                No claims match these filters right now.{" "}
                <Link href={feedHref(q, { min: undefined, fans: undefined, mc: undefined, first: undefined, sort: undefined })}>Clear filters</Link>
              </>
            ) : hidden.size > 0 && base.length === 0 && claims.length > 0 ? (
              "Every recent claim is from a dev you hid. Open “hidden devs” above to bring them back."
            ) : (
              "No claims in the latest batch yet. New ones appear here automatically."
            )}
          </li>
        )}
      </ul>
    </WithRail>
  );
}
