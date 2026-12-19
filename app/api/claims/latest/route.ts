import { cachedClaims } from "@/lib/claims";
import { githubById } from "@/lib/enrich";
import { hiddenDevIds } from "@/lib/hidden";
import { isRelay } from "@/lib/relays";
import { isFirstClaim, isGh } from "@/lib/feed-view";

const SHOW = 5;

// The newest GitHub dev claims, for the claim popup on pages that don't show the live list.
// Uses the same cached claim list as the feed, and looks up GitHub names only for these few
// (cached), so polling it costs no extra GitHub calls for claims already seen.
export async function GET() {
  const [claims, hidden] = await Promise.all([cachedClaims().catch(() => null), hiddenDevIds()]);
  if (!claims) return Response.json({ claims: [] }, { headers: { "Cache-Control": "no-store" } });
  const hiddenSet = new Set(hidden);
  const list = claims
    .filter((c) => isGh(c) && c.quote === "SOL" && !isRelay(c.userId) && !hiddenSet.has(c.userId))
    .sort((a, b) => b.timestamp - a.timestamp)
    .slice(0, SHOW);
  const users = await Promise.all(list.map((c) => githubById(c.userId).catch(() => null)));
  return Response.json(
    {
      claims: list.map((c, i) => ({
        sig: c.signature,
        id: c.userId,
        login: users[i]?.login ?? `GitHub #${c.userId}`,
        amount: c.amount,
        ts: c.timestamp,
        first: isFirstClaim(c),
      })),
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
