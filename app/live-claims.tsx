import Link from "next/link";
import { cachedClaims } from "@/lib/claims";
import { avatarUrl, githubById } from "@/lib/enrich";
import { hiddenDevIds } from "@/lib/hidden";
import { isRelay } from "@/lib/relays";
import { fmtNum, short, timeAgo } from "@/lib/format";
import { coinsForVaults, type DevCoin } from "@/lib/coins";
import { getBreakdown } from "@/lib/breakdown";
import { isFirstClaim, isGh } from "@/lib/feed-view";
import AutoRefresh from "./auto-refresh";
import { ClaimSound } from "./claim-sound";

const SHOW = 30;
const TRACE_WAIT_MS = 2500; // a row waits this long for its claim's trace; slower ones fill in on the next refresh

/**
 * The coin a claim actually came from. A dev with one coin needs no lookup. Otherwise this reads the
 * claim's trace (which coins' fees made up the payout, cached for 30 days and shared with the feed's
 * cards) and takes the coin that paid the most. While a trace is still running the row shows no coin
 * rather than a guess; the trace keeps going and the next refresh picks it up.
 */
async function claimedCoin(vault: string, signature: string, devCoins: DevCoin[]): Promise<{ coin: DevCoin | null; more: number }> {
  if (devCoins.length === 1) return { coin: devCoins[0], more: 0 };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = new Promise<null>((r) => (timer = setTimeout(() => r(null), TRACE_WAIT_MS)));
  try {
    const bd = await Promise.race([getBreakdown(vault, signature).catch(() => null), wait]);
    const top = bd?.sources[0];
    if (!top) return { coin: null, more: 0 };
    const coin = devCoins.find((d) => d.mint === top.mint) ?? { mint: top.mint, shareBps: top.bps, m: null, meta: null };
    return { coin, more: bd.sources.length - 1 };
  } finally {
    clearTimeout(timer);
  }
}
const NEW_SECS = 120; // claims younger than this get the green "just landed" glow

/**
 * A slim, always-on list of the latest GitHub dev claims, for pages where the feed isn't showing
 * (like a coin's chart page), modelled on the notification panel trading terminals keep on the side.
 * It refreshes itself and rings the claim sound, like the feed does.
 */
export default async function LiveClaims() {
  const [claims, hidden] = await Promise.all([cachedClaims().catch(() => null), hiddenDevIds()]);
  if (!claims) {
    return (
      <div className="live-claims">
        <div className="lc-h"><i className="lc-dot" /> Live claims</div>
        <p className="muted sm lc-empty">Claims couldn&apos;t load right now.</p>
      </div>
    );
  }
  const hiddenSet = new Set(hidden);
  const list = claims
    .filter((c) => isGh(c) && c.quote === "SOL" && !isRelay(c.userId) && !hiddenSet.has(c.userId))
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, SHOW);
  // Each row names the coin this claim came from and opens it.
  const [users, coins] = await Promise.all([
    Promise.all(list.map((c) => githubById(c.userId))),
    coinsForVaults(list.map((c) => c.socialFeePda)).catch(() => new Map<string, DevCoin[]>()),
  ]);
  const claimed = await Promise.all(list.map((c) => claimedCoin(c.socialFeePda, c.signature, coins.get(c.socialFeePda) ?? [])));
  const now = Math.floor(Date.now() / 1000);
  const newest = list[0]?.timestamp ?? null;
  const newestFirst = list.find(isFirstClaim)?.timestamp ?? null;

  return (
    <div className="live-claims">
      <AutoRefresh seconds={30} />
      <ClaimSound newest={newest} newestFirst={newestFirst} />
      <div className="lc-h"><i className="lc-dot" /> Live claims</div>
      <ul className="lc-list">
        {list.map((c, i) => {
          const u = users[i];
          const first = isFirstClaim(c);
          const fresh = now - c.timestamp < NEW_SECS;
          const { coin, more } = claimed[i];
          const sym = coin ? (coin.m?.symbol ?? coin.meta?.symbol ?? short(coin.mint)) : null;
          const login = u?.login ?? `GitHub #${c.userId}`;
          return (
            <li key={c.signature}>
              <Link
                href={coin ? `/coin/${coin.mint}?dev=${c.userId}` : `/dev/${c.userId}`}
                className={`lc-row${first ? " first" : ""}${fresh ? " fresh" : ""}`}
                data-tip={first ? "First time this dev ever claimed" : undefined}
                aria-label={sym ? `${login} claimed on ${sym}, open the coin` : `${login}, open their profile`}
              >
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img className="lc-av" src={avatarUrl(c.userId, 80)} alt="" width={40} height={40} loading="lazy" decoding="async" />
                <span className="lc-who">
                  <b>{login}</b>
                  <span className="muted">{sym && <span className="lc-sym">${sym}</span>}{more > 0 && <span className="lc-more-n"> +{more}</span>}{sym && " · "}{timeAgo(c.timestamp)}</span>
                </span>
                <span className="lc-amt">+{fmtNum(c.amount)} <small>SOL</small></span>
              </Link>
            </li>
          );
        })}
        {list.length === 0 && <li className="muted sm lc-empty">No claims yet.</li>}
      </ul>
      <Link href="/" className="lc-more">Open the live feed</Link>
    </div>
  );
}
