import Link from "next/link";
import { Suspense } from "react";
import { feedHref } from "@/lib/feed-query";
import { feedView, isFirstClaim, type FeedView } from "@/lib/feed-view";
import { avatarUrl } from "@/lib/enrich";
import { usingPublicRpc } from "@/lib/rpc";
import { fmtNum, fmtUsd } from "@/lib/format";
import AutoRefresh from "./auto-refresh";
import { ClaimSound } from "./claim-sound";
import FeedFilters from "./feed-filters";
import HiddenDevsPanel from "./hidden-panel";
import { GithubMark } from "./brands";
import { IconChevron, IconTrophy } from "./icons";

/** The right-hand column every page but How it works shares: feed switch, filters, stats, hidden devs, top earners. */
export function SideRail({ view }: { view: FeedView }) {
  const { q, filtering, failed, list, solUsd, totalSol, biggest, firstClaims, earners, users, hiddenIds } = view;
  const newest = list.reduce<number | null>((m, c) => (m === null || c.timestamp > m ? c.timestamp : m), null);
  const newestFirst = list.filter(isFirstClaim).reduce<number | null>((m, c) => (m === null || c.timestamp > m ? c.timestamp : m), null);
  return (
    <>
      <p className="intro">
        GitHub developers collecting creator fees from pump.fun coins launched in their name, as it happens.{" "}
        <Link href="/about">How it works</Link>
      </p>

      <div className="toolbar">
        <div className="seg" role="tablist">
          <Link href={feedHref(q, { all: undefined })} className={!q.all ? "on" : ""} role="tab" aria-selected={!q.all}><GithubMark size={14} /> GitHub devs</Link>
          <Link href={feedHref(q, { all: "1" })} className={q.all ? "on" : ""} role="tab" aria-selected={Boolean(q.all)}>All platforms</Link>
        </div>
      </div>
      {/* No visible controls: these keep the page fresh and ring on new claims. */}
      <AutoRefresh seconds={30} />
      <ClaimSound newest={newest} newestFirst={newestFirst} />

      <FeedFilters q={q} />

      {usingPublicRpc() && <div className="flash">Live data may run a little behind right now.</div>}
      {failed && (
        <div className="flash err">
          <b>Solana is busy right now.</b> The newest claims didn&apos;t load. This tries again by itself every 30 seconds.
        </div>
      )}

      {!failed && (
        <div className="stats">
          <div className="stat"><b>{list.length}</b><span>{filtering ? "matching claims" : "recent claims"}</span></div>
          <div className="stat"><b>{fmtNum(totalSol)} <small>SOL</small></b><span>claimed{solUsd ? ` · ${fmtUsd(totalSol * solUsd)}` : ""}</span></div>
          <div className="stat gold" data-tip="Devs claiming for the very first time. These show up gold in the feed."><b>{firstClaims}</b><span>first-time claims</span></div>
          <div className="stat" data-tip="The single largest claim in this batch"><b>{biggest ? fmtNum(biggest.amount) : "—"} <small>SOL</small></b><span>biggest claim</span></div>
        </div>
      )}

      <Suspense fallback={null}>
        <HiddenDevsPanel ids={hiddenIds} />
      </Suspense>

      {earners.length > 0 && (
        <section className="card side-top desk-only">
          <div className="side-h"><IconTrophy size={14} /> Top earners {filtering ? "in this view" : "in this batch"}</div>
          <ol>
            {earners.map(([id, sol], i) => (
              <li key={id}>
                <Link href={`/dev/${id}`}>
                  <span className={`pos-n n${i + 1}`}>{i + 1}</span>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img className="avatar" src={avatarUrl(id, 56)} alt="" width={28} height={28} decoding="async" />
                  <span className="side-name">{users.get(id)?.login ?? `GitHub #${id}`}</span>
                  <b>{fmtNum(sol)} SOL</b>
                </Link>
              </li>
            ))}
          </ol>
          <Link href="/top" className="side-more">Full leaderboard <IconChevron size={14} /></Link>
        </section>
      )}
    </>
  );
}

/** The rail for pages other than the feed: the unfiltered feed's numbers. */
async function DefaultRail() {
  return <SideRail view={await feedView({})} />;
}

export function RailSkeleton() {
  return (
    <>
      <div className="skel-lines"><i style={{ width: "92%" }} /><i style={{ width: "60%" }} /></div>
      <div className="stats">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="stat skel-stat" aria-hidden><i /><i /></div>
        ))}
      </div>
    </>
  );
}

/**
 * The shared two-column page: content on the left, the rail on the right, the same widths on every page.
 * On phones the feed shows the rail above its claims; other pages put it below their content.
 */
export function WithRail({ children, rail, railFirst = false, left }: { children: React.ReactNode; rail?: React.ReactNode; railFirst?: boolean; left?: React.ReactNode }) {
  return (
    <div className={`${railFirst ? "feed" : "feed rail-after"}${left ? " has-left" : ""}`}>
      {/* An optional narrow column on the left (wide screens only), e.g. live claims beside a chart. */}
      {left && <aside className="feed-left">{left}</aside>}
      <aside className={rail ? "feed-side" : "feed-side default-rail"}>
        {rail ?? (
          <Suspense fallback={<RailSkeleton />}>
            <DefaultRail />
          </Suspense>
        )}
      </aside>
      <div className="feed-main">{children}</div>
    </div>
  );
}
