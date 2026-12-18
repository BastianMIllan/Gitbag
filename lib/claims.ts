import { unstable_cache } from "next/cache";
import { getRecentClaims, type Claim } from "./pump";

const fresh = unstable_cache(() => getRecentClaims(60), ["recent-claims-v2"], { revalidate: 30 });

// Last good feed held by this server instance, shown when the RPC is rate-limiting us.
let lastGood: Claim[] | null = null;

/** Latest claims, shared by every page and cached 30s so the RPC sees at most 2 refreshes a minute. */
export async function cachedClaims(): Promise<Claim[]> {
  try {
    const claims = await fresh();
    lastGood = claims;
    return claims;
  } catch (e) {
    if (lastGood) return lastGood;
    throw e;
  }
}
