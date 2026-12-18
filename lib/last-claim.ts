import { unstable_cache } from "next/cache";
import { rpc } from "./rpc";
import { cachedClaims } from "./claims";
import { getBreakdown } from "./breakdown";

export type ClaimedCoin = { mint: string; sol: number; usdc: number };
export type LastClaim = { at: number; signature: string; coins: ClaimedCoin[]; complete: boolean };

/**
 * The transaction of a dev's latest claim. A recent one is in the live feed already; an older one is found
 * in the vault's own history by its time (the vault stores when it was last claimed, to the second).
 */
async function findClaimSig(userId: string, vault: string, lastClaimed: number): Promise<string | null> {
  const recent = await cachedClaims().catch(() => []);
  const hit = recent.find((c) => c.userId === userId && Math.abs(c.timestamp - lastClaimed) <= 2);
  if (hit) return hit.signature;
  const sigs = await rpc<{ signature: string; err: unknown; blockTime: number | null }[]>("getSignaturesForAddress", [
    vault,
    { limit: 1000 },
  ]);
  const match = sigs.find((s) => !s.err && s.blockTime !== null && Math.abs(s.blockTime - lastClaimed) <= 2);
  return match?.signature ?? null;
}

async function load(userId: string, vault: string, lastClaimed: number): Promise<LastClaim | null> {
  const signature = await findClaimSig(userId, vault, lastClaimed);
  if (!signature) return null;
  const bd = await getBreakdown(vault, signature);
  return {
    at: lastClaimed,
    signature,
    coins: bd.sources.map((s) => ({ mint: s.mint, sol: s.sol, usdc: s.usdc })),
    complete: bd.complete,
  };
}

/**
 * Which coins the dev's latest claim came from, biggest first. A claim never changes, so the answer is cached
 * by the claim's time (a new claim gets a new entry). Failures aren't cached and get retried on the next visit.
 */
export function lastClaimCoins(userId: string, vault: string, lastClaimed: number) {
  return unstable_cache(() => load(userId, vault, lastClaimed), ["last-claim-v1", vault, String(lastClaimed)], {
    revalidate: 60 * 60 * 24 * 30,
  })();
}
