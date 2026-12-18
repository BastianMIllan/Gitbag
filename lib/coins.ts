import { unstable_cache } from "next/cache";
import { getLinkedMints } from "./pump";
import { solPriceUsd, tokenMarkets, type TokenMarket } from "./enrich";
import { coinCreatedAt, curveActivity, curves, type Curve } from "./curve";
import { tokenMeta, type TokenMeta } from "./meta";

export type DevCoin = { mint: string; shareBps: number; m: TokenMarket | null; meta: TokenMeta | null };

/**
 * Which coins pay fees into a dev's vault. This is 3 getProgramAccounts calls, the heaviest
 * RPC call we make, and a dev's coin list rarely changes, so it's cached for 10 minutes.
 */
export const cachedLinkedMints = (vault: string) =>
  unstable_cache(
    // A few spam launchers link tens of thousands of coins; 1,000 is plenty and keeps the cached entry small.
    async () => (await getLinkedMints(vault)).slice(0, 1000),
    ["linked-mints-v2", vault],
    { revalidate: 600 },
  )();

/**
 * Waits for a slow on-chain lookup at most `ms`; past that the page goes on without it and the lookup
 * keeps running, so its result (cached) shows on the next refresh.
 */
const inflight = new Map<string, Promise<unknown>>();
function quick<T>(key: string, start: () => Promise<T>, ms = 1200): Promise<T | null> {
  let p = inflight.get(key) as Promise<T> | undefined;
  if (!p) {
    p = start().finally(() => inflight.delete(key));
    p.catch(() => {});
    inflight.set(key, p);
  }
  return Promise.race([p.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);
}

/** How many coin ages one call looks up on-chain (one RPC call each, then cached for good). */
const AGE_LOOKUPS = Number(process.env.CR_AGE_LOOKUPS ?? 60);
/** How many unlisted coins get their trading read from the chain per call (cached 3 minutes each). */
const ACTIVITY_LOOKUPS = Number(process.env.CR_ACTIVITY_LOOKUPS ?? 30);

/**
 * Market data from DexScreener, plus on-chain name/logo for any coin DexScreener has no logo for.
 * Coins still on pump.fun's bonding curve get their price, market cap, liquidity and age from the
 * curve itself when DexScreener doesn't list them or has no liquidity for them.
 */
export async function enrichMints(mints: string[]) {
  const markets = await tokenMarkets(mints);
  const needCurve = [...new Set(mints)].filter((m) => {
    const x = markets.get(m);
    return !x || (x.liquidity === null && x.dex === "pumpfun");
  });
  if (needCurve.length) {
    const [cs, solUsd] = await Promise.all([curves(needCurve), solPriceUsd()]);
    const noAge = needCurve.filter((m) => cs.has(m) && !markets.get(m)?.pairCreatedAt).slice(0, AGE_LOOKUPS);
    const noVol = needCurve.filter((m) => cs.has(m) && !cs.get(m)!.complete && markets.get(m)?.volume24h == null).slice(0, ACTIVITY_LOOKUPS);
    const [ages, acts] = await Promise.all([
      Promise.all(noAge.map(async (m) => [m, await quick(`age:${m}`, () => coinCreatedAt(m))] as const)).then((l) => new Map(l)),
      Promise.all(noVol.map(async (m) => [m, await quick(`act:${m}`, () => curveActivity(m))] as const)).then((l) => new Map(l)),
    ]);
    for (const [mint, c] of cs) {
      if (!solUsd || c.complete) continue;
      const cur = markets.get(mint);
      const priceUsd = c.priceSol * solUsd;
      markets.set(mint, {
        ...(cur ?? {
          mint, name: "", symbol: "", volume24h: null, volume1h: null, change1h: null, change24h: null, buys24h: null, sells24h: null,
          pairAddress: null, url: `https://pump.fun/coin/${mint}`, image: null, header: null, socials: [],
        }),
        priceUsd: cur?.priceUsd ?? priceUsd,
        marketCap: cur?.marketCap ?? priceUsd * c.supply,
        liquidity: c.realSol * solUsd,
        dex: "pumpfun",
        pairCreatedAt: cur?.pairCreatedAt ?? ages.get(mint) ?? null,
        // DexScreener lists a curve coin from its first trade; one it has never seen hasn't traded, so its
        // volume is a real $0, not unknown (a dash read as missing data).
        ...(!cur && !acts.get(mint) ? { volume24h: 0, volume1h: 0 } : {}),
        ...(acts.get(mint)
          ? (() => {
              const a = acts.get(mint)!;
              return {
                volume24h: a.vol24Sol * solUsd,
                volume1h: a.vol1Sol * solUsd,
                buys24h: a.buys24,
                sells24h: a.sells24,
                lastTradeAt: a.lastTradeAt,
                volumeFloor: a.partial,
              };
            })()
          : {}),
      });
    }
  }
  const missing = mints.filter((m) => !markets.get(m)?.image);
  const metas = await tokenMeta(missing);
  // Coins known only from their curve take their name and ticker from the on-chain metadata.
  for (const [mint, x] of markets) {
    const meta = metas.get(mint);
    if (meta && !x.symbol) markets.set(mint, { ...x, name: meta.name, symbol: meta.symbol, image: meta.image });
  }
  return { markets, metas };
}

/**
 * Which of each dev's linked coins are worth a market lookup. Every coin's pump.fun curve is read from the
 * chain first (100 per call, cheap): graduated coins and curves with real SOL in them are the ones that
 * trade, the rest are dead copycats. Asking DexScreener about every linked coin (thousands) got us
 * rate-limited, and then cards lost their market cap and volume.
 */
export async function worthPricing(lists: { mint: string }[][], perDev: number, stopAt = Date.now() + 30_000): Promise<Set<string>> {
  const all = [...new Set(lists.flat().map((l) => l.mint))].slice(0, 6000);
  const ask = new Set<string>();
  // Small lists need no sorting: price them all.
  if (lists.every((l) => l.length <= perDev)) return new Set(all);
  const curveOf = new Map<string, Curve>();
  const groups: string[][] = [];
  for (let i = 0; i < all.length; i += 500) groups.push(all.slice(i, i + 500));
  for (let i = 0; i < groups.length && Date.now() < stopAt; i += 4) {
    const got = await Promise.all(groups.slice(i, i + 4).map((g) => curves(g).catch(() => new Map<string, Curve>())));
    for (const m of got) for (const [k, v] of m) curveOf.set(k, v);
  }
  // No curve account: not a pump.fun coin (or the read failed), so it can't be ruled out.
  const score = (mint: string) => {
    const cv = curveOf.get(mint);
    return !cv ? 5e5 : cv.complete ? 1e6 + cv.realSol : cv.realSol;
  };
  for (const list of lists) [...list].sort((x, y) => score(y.mint) - score(x.mint)).slice(0, perDev).forEach((l) => ask.add(l.mint));
  return ask;
}

/** Coins for many devs at once: linked mints (cached, 3 devs at a time), then batched market + logo lookups. */
export async function coinsForVaults(vaults: string[]): Promise<Map<string, DevCoin[]>> {
  const unique = [...new Set(vaults)];
  const linked = new Map<string, { mint: string; shareBps: number }[]>();
  for (let i = 0; i < unique.length; i += 3) {
    const batch = unique.slice(i, i + 3);
    const res = await Promise.all(batch.map((v) => cachedLinkedMints(v).catch(() => [])));
    batch.forEach((v, j) => linked.set(v, res[j]));
  }
  const { markets, metas } = await enrichMints([...(await worthPricing([...linked.values()], 12))]);
  const out = new Map<string, DevCoin[]>();
  for (const [vault, list] of linked) {
    out.set(
      vault,
      list
        .map((l) => ({ ...l, m: markets.get(l.mint) ?? null, meta: metas.get(l.mint) ?? null }))
        .sort((a, b) => (b.m?.marketCap ?? -1) - (a.m?.marketCap ?? -1)),
    );
  }
  return out;
}
