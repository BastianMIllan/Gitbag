import type { Metadata } from "next";
import { after } from "next/server";
import AutoRefresh from "../auto-refresh";
import Launches from "./launches";
import HuntTabs from "./hunt-tabs";
import HuntPanels from "./hunt-panels";
import { Suspense } from "react";
import { HUNT_TABS_COOKIE } from "@/lib/hunt-tabs";
import { cookies } from "next/headers";
import { HuntCard } from "./hunt-card";
import Link from "next/link";
import { avatarUrl, solPriceUsd } from "@/lib/enrich";
import { hiddenDevIds } from "@/lib/hidden";
import { HUNT_VIEWS, huntBoard, type HuntBoard, type HuntRow, type HuntView } from "@/lib/hunt";
import { fmtCount, fmtNum, fmtUsd, timeAgo } from "@/lib/format";
import { WithRail } from "../side-rail";
import CoinLogo from "../coin-logo";
import { BullMeter } from "../repo-signal";
import { HideableItem, HideDevButton } from "../hidden-devs";
import { IconChart, IconChevron, IconFork, IconPeople, IconRepeat, IconStar, IconTarget } from "../icons";

export const dynamic = "force-dynamic";
// Lets the first build of the board finish in the background after the page is sent (see below).
export const maxDuration = 300;
export const metadata: Metadata = { title: "Hunt · GitBag", description: "GitHub devs with pump.fun fees waiting, ranked by how likely they are to claim." };

export default async function Hunt({ searchParams }: { searchParams: Promise<{ view?: string }> }) {
  const [{ view: asked }, jar, hidden, solUsd] = await Promise.all([searchParams, cookies(), hiddenDevIds(), solPriceUsd()]);
  // The tabs in the order this visitor dragged them into; the first opens by default.
  const ALL = ["likely", "launches", ...(Object.keys(HUNT_VIEWS) as HuntView[]).filter((k) => k !== "likely")];
  const saved = (jar.get(HUNT_TABS_COOKIE)?.value ?? "").split(".").filter((k) => ALL.includes(k));
  const order = [...new Set([...saved, ...ALL])];
  const v = asked && ALL.includes(asked) ? asked : order[0];
  // "launches" is the Just launched tab: newest GitHub coins, read live rather than from the board.
  const launches = v === "launches";

  // The board is cached and refreshed in the background, so this is normally instant. Only the very
  // first build (after a deploy or restart) takes a minute or so: the page never waits for that. It
  // shows "building" and reloads itself, while the build carries on after the response.
  let board: HuntBoard | null = null;
  let failed = false;
  const building = huntBoard();
  building.catch((e) => console.error("hunt: could not build the board", e));
  const result: { b: HuntBoard } | { b: null; err: true } | null = await Promise.race([
    building.then((b) => ({ b }), () => ({ b: null, err: true as const })),
    new Promise<null>((r) => setTimeout(() => r(null), launches ? 300 : 2500)),
  ]);
  // On Just launched the board only fills the counts at the top, so it isn't waited for.
  if (result === null) after(() => building.catch(() => {}));
  else if ("err" in result) failed = true;
  else board = result.b;
  const warming = result === null;
  const hide = new Set(hidden);
  const mine = board ? board.rows.filter((r) => !hide.has(r.userId)) : [];

  // Every tab's list is rendered now and sent with the page, so switching tabs never waits on the server.
  const boardPanel = (k: HuntView) => {
    const rows = board ? HUNT_VIEWS[k].pick(mine).slice(0, 30) : [];
    return (
      <>
        <p className="muted sm pad">
          <IconChart size={12} /> {HUNT_VIEWS[k].blurb}
          {k === "fresh" && board?.windowMins ? ` Compared with ${board.windowMins} minutes ago.` : ""}
        </p>
        <ul className="feed-list hunt-list">
          {rows.map((r, i) => <HuntCard key={r.userId} r={r} rank={i + 1} solUsd={solUsd} />)}
          {rows.length === 0 && (
            <li className="card blank">
              {warming
                ? "Building the hunt list: scanning every GitHub dev's fee vault. The page fills in by itself in a few seconds."
                : !board
                ? "Couldn't load the hunt list right now (Solana or GitHub is busy). Trying again shortly."
                : k === "fresh" && board.windowMins === null
                  ? "Watching for new coins. This fills in after about 10 minutes, once there's an earlier snapshot to compare with."
                  : "Nothing fits this view right now."}
            </li>
          )}
        </ul>
      </>
    );
  };
  const panels = order.map((k) => ({
    key: k,
    node:
      k === "launches" ? (
        <>
          <p className="muted sm pad">
            <IconChart size={12} /> Coins whose creator fees were just pointed at a GitHub dev, newest first. They show up here within a minute of launch.
          </p>
          <Suspense fallback={<ul className="feed-list hunt-list"><li className="card blank">Reading the newest launches…</li></ul>}>
            <Launches hidden={hidden} solUsd={solUsd} />
          </Suspense>
        </>
      ) : (
        boardPanel(k as HuntView)
      ),
  }));

  return (
    <WithRail>
      <div className="hunt-intro">
        <h1><IconTarget size={20} /> Hunt</h1>
        <p className="muted">
          Every GitHub dev with pump.fun fees sitting in their vault, scored by how likely they are to come and claim.
          Watch these before they show up on the live feed.
        </p>
        {board && (
          <div className="hunt-census">
            <span><b>{fmtCount(board.census.total)}</b> GitHub devs with a fee vault</span>
            <span><b>{fmtCount(board.census.neverClaimed)}</b> never claimed</span>
            <span><b>{fmtNum(board.census.unclaimedSol, 0)} SOL</b> waiting{solUsd ? ` (${fmtUsd(board.census.unclaimedSol * solUsd)})` : ""}</span>
          </div>
        )}
      </div>

      <div className="toolbar hunt-tabs">
        <HuntTabs
          active={v}
          tabs={order.map((k) => ({ key: k, label: k === "launches" ? "Just launched" : HUNT_VIEWS[k as HuntView].label }))}
        />
      </div>
      <HuntPanels active={v} panels={panels} />
      {(warming || failed) && <AutoRefresh seconds={warming ? 4 : 30} />}
    </WithRail>
  );
}
