import { after } from "next/server";
import AutoRefresh from "../auto-refresh";
import { freshBoard } from "@/lib/fresh";
import { HuntCard } from "./hunt-card";

/** The "Just launched" tab of Hunt: coins whose fees were just pointed at a GitHub dev, newest first. */
export default async function Launches({ hidden, solUsd }: { hidden: string[]; solUsd: number | null }) {
  // Never make the page wait long: past 8 seconds it says "reading" and reloads itself.
  const building = freshBoard();
  building.catch((e) => console.error("hunt launches: could not load", e));
  const result = await Promise.race([
    building.then((b) => b, () => "err" as const),
    new Promise<null>((r) => setTimeout(() => r(null), 8000)),
  ]);
  if (result === null) after(() => building.catch(() => {}));
  const hide = new Set(hidden);
  const rows = result && result !== "err" ? result.rows.filter((r) => !hide.has(r.userId)) : [];
  return (
    <>
      <ul className="feed-list hunt-list">
        {rows.map((r, i) => <HuntCard key={`${r.top?.mint}:${r.userId}`} r={r} rank={i + 1} solUsd={solUsd} />)}
        {rows.length === 0 && (
          <li className="card blank">
            {result === null
              ? "Reading the newest launches… this fills in by itself in a few seconds."
              : result === "err"
                ? "Couldn't read the newest launches right now (Solana is busy). Trying again shortly."
                : "No GitHub coins launched in the last few hours."}
          </li>
        )}
      </ul>
      <AutoRefresh seconds={rows.length ? 15 : 5} />
    </>
  );
}
