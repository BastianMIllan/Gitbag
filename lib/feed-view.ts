import { PLATFORM_GITHUB, type Claim } from "@/lib/pump";
import { cachedClaims } from "@/lib/claims";
import { githubById, solPriceUsd, type GithubUser } from "@/lib/enrich";
import { hiddenDevIds } from "@/lib/hidden";
import { activeFilters, type FeedQuery } from "@/lib/feed-query";
import { isRelay } from "@/lib/relays";
import { coinsForVaults } from "@/lib/coins";

export const isGh = (c: Claim) => c.platform === PLATFORM_GITHUB;

export function isFirstClaim(c: Claim) {
  return c.quote === "SOL" && c.lifetimeSol !== null && c.amount > 0 && Math.abs(c.lifetimeSol - c.amount) < 1e-6;
}

export type FeedView = Awaited<ReturnType<typeof feedView>>;

/** The latest claims with this visitor's hidden devs and the given filters applied, plus the sidebar numbers. */
export async function feedView(q: FeedQuery) {
  let claims: Claim[] = [];
  let failed = false;
  const [hiddenIds] = await Promise.all([
    hiddenDevIds(),
    cachedClaims().then(
      (c) => (claims = c),
      (e) => {
        console.error("feed: could not load claims", e);
        failed = true;
      },
    ),
  ]);
  const hidden = new Set(hiddenIds);

  // Everything in the batch except devs this visitor hid.
  // Relay services (UsePaid) aren't devs, so their claims never show.
  const base = (q.all ? claims : claims.filter(isGh)).filter((c) => !(isGh(c) && (hidden.has(c.userId) || isRelay(c.userId))));

  // Profiles for every dev in the batch (cached a day): the followers filter needs them.
  const ids = [...new Set(base.filter(isGh).map((c) => c.userId))];
  const [users, solUsd] = await Promise.all([
    Promise.all(ids.map((id) => githubById(id))).then(
      (us) => new Map(ids.map((id, i) => [id, us[i]] as [string, GithubUser | null])),
    ),
    solPriceUsd(),
  ]);
  const solValue = (c: Claim) => (c.quote === "SOL" ? c.amount : solUsd ? c.amount / solUsd : 0);

  let list = base;
  if (q.min) list = list.filter((c) => solValue(c) >= Number(q.min));
  if (q.fans) list = list.filter((c) => isGh(c) && (users.get(c.userId)?.followers ?? -1) >= Number(q.fans));
  if (q.first) list = list.filter(isFirstClaim);
  if (q.mc) {
    // Keep claims whose dev has at least one coin at this market cap or above. Only looked up when the
    // filter is on: it needs every dev's coins, not just the 30 cards on screen (cached 10 minutes).
    const min = Number(q.mc);
    const coins = await coinsForVaults(list.map((c) => c.socialFeePda)).catch(() => null);
    if (coins) list = list.filter((c) => (coins.get(c.socialFeePda) ?? []).some((d) => (d.m?.marketCap ?? 0) >= min));
  }
  if (q.sort === "big") list = [...list].sort((a, b) => solValue(b) - solValue(a));

  const solClaims = list.filter((c) => c.quote === "SOL");
  const totalSol = solClaims.reduce((s, c) => s + c.amount, 0);
  const biggest = solClaims.reduce<Claim | null>((b, c) => (!b || c.amount > b.amount ? c : b), null);
  const firstClaims = list.filter(isFirstClaim).length;

  // The devs in this view with the most SOL ever claimed.
  const lifetimeById = new Map<string, number>();
  for (const c of list) {
    if (isGh(c) && c.quote === "SOL" && c.lifetimeSol) lifetimeById.set(c.userId, Math.max(lifetimeById.get(c.userId) ?? 0, c.lifetimeSol));
  }
  const earners = [...lifetimeById].sort((a, b) => b[1] - a[1]).slice(0, 15); // the rail shows as many as fit the screen

  return {
    q, filtering: activeFilters(q) > 0, failed, claims, hiddenIds, hidden, base, users, solUsd, list,
    totalSol, biggest, firstClaims, earners,
  };
}
