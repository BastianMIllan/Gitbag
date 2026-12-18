// Server-side GeckoTerminal lookups for the coin page (holder counts, buy/sell stats), cached for a
// minute so many visitors share one call. Any failure just means the numbers show as "—".

const API = "https://api.geckoterminal.com/api/v2/networks/solana";

async function get<T>(path: string): Promise<T | null> {
  try {
    const r = await fetch(`${API}${path}`, {
      headers: { Accept: "application/json" },
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(3000),
    });
    return r.ok ? ((await r.json()) as T) : null;
  } catch {
    return null;
  }
}

export type HolderStats = { count: number; top10: number | null };

/** How many wallets hold the coin, and what share the 10 biggest hold. */
export async function holderStats(mint: string): Promise<HolderStats | null> {
  const j = await get<{ data?: { attributes?: { holders?: { count?: number; distribution_percentage?: { top_10?: string } } } } }>(`/tokens/${mint}/info`);
  const h = j?.data?.attributes?.holders;
  if (!h?.count) return null;
  const top = Number(h.distribution_percentage?.top_10);
  return { count: h.count, top10: Number.isFinite(top) ? top : null };
}

export type WindowKey = "m5" | "h1" | "h6" | "h24";
export type FlowWindow = { buys: number; sells: number; buyers: number; sellers: number; volume: number; change: number | null };
export type PoolFlow = Record<WindowKey, FlowWindow>;

/** Buys, sells, buyers, sellers, volume and price change for the last 5 minutes, hour, 6 hours and day. */
export async function poolFlow(pool: string): Promise<PoolFlow | null> {
  type W = { buys?: number; sells?: number; buyers?: number; sellers?: number };
  const j = await get<{ data?: { attributes?: { transactions?: Record<string, W>; volume_usd?: Record<string, string>; price_change_percentage?: Record<string, string> } } }>(`/pools/${pool}`);
  const a = j?.data?.attributes;
  if (!a?.transactions) return null;
  const out = {} as PoolFlow;
  for (const k of ["m5", "h1", "h6", "h24"] as WindowKey[]) {
    const t = a.transactions[k] ?? {};
    const ch = Number(a.price_change_percentage?.[k]);
    out[k] = {
      buys: t.buys ?? 0,
      sells: t.sells ?? 0,
      buyers: t.buyers ?? 0,
      sellers: t.sellers ?? 0,
      volume: Number(a.volume_usd?.[k]) || 0,
      change: Number.isFinite(ch) ? ch : null,
    };
  }
  return out;
}
