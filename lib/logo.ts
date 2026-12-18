import { unstable_cache } from "next/cache";
import { tokenMarkets } from "./enrich";
import { cidPath, ipfsToHttp, loadMeta } from "./meta";
import { rpc } from "./rpc";

// Where a coin's logo can be fetched from, looked up once per coin and kept for 30 days (logos
// almost never change). Several places, best first, because each one fails for some coins:
// DexScreener's copy (resized, fast) only exists for coins it has indexed; the RPC's asset index
// (DAS getAsset) has the image link for any coin; the coin's own metadata file is the last resort.
// pump.fun's own image copy is tried first.

export const isMint = (s: string) => /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s);

type Asset = { content?: { links?: { image?: string }; files?: { uri?: string; cdn_uri?: string }[] } };

async function findLogos(mint: string): Promise<string[]> {
  const out: string[] = [];
  const add = (u: string | null | undefined) => {
    if (!u || !/^(https?|ipfs):\/\//.test(u)) return;
    // An IPFS picture can come from any of the gateways that still serve it.
    const list = cidPath(u) ? [0, 1, 2].map((g) => ipfsToHttp(u, g)) : [u];
    for (const x of list) if (!out.includes(x)) out.push(x);
  };
  const [market, asset] = await Promise.all([
    tokenMarkets([mint]).then((m) => m.get(mint)).catch(() => null),
    rpc<Asset | null>("getAsset", { id: mint }).catch(() => null),
  ]);
  // pump.fun keeps its own resized copy of the coins it knows (most of ours), even when the original host is gone.
  out.push(`https://images.pump.fun/coin-image/${mint}?variant=86x86`);
  add(market?.image);
  add(asset?.content?.files?.[0]?.cdn_uri);
  add(asset?.content?.links?.image);
  if (out.length === 0) {
    const [meta] = await loadMeta([mint]).catch(() => []);
    add(meta?.image);
  }
  // Nothing found is not cached: the coin may just not be indexed yet (see the short memo below).
  if (out.length === 0) throw new Error("no logo found");
  return out;
}

// A coin with no logo (or every host down) is retried at most every 10 minutes, not on every visit.
const misses = new Map<string, number>();

export async function logoSources(mint: string): Promise<string[]> {
  const missed = misses.get(mint);
  if (missed && Date.now() - missed < 10 * 60_000) return [];
  try {
    return await unstable_cache(() => findLogos(mint), ["logo-src-v5", mint], { revalidate: 30 * 86400 })();
  } catch {
    if (misses.size > 5000) misses.clear();
    misses.set(mint, Date.now());
    return [];
  }
}

export function noteMiss(mint: string) {
  misses.set(mint, Date.now());
}
