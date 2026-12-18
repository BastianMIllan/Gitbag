// GeckoTerminal's free API, called from the visitor's browser (each person has their own allowance,
// about 30 calls a minute, and it refuses quick bursts). All calls go through one queue spaced a
// couple of seconds apart, with a retry when it still says "slow down".

const API = "https://api.geckoterminal.com/api/v2/networks/solana";
const GAP_MS = 2100;

let last = 0;
let chain: Promise<unknown> = Promise.resolve();

function queued<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(async () => {
    const wait = last + GAP_MS - Date.now();
    if (wait > 0) await new Promise((ok) => setTimeout(ok, wait));
    last = Date.now();
    return fn();
  });
  chain = run.catch(() => undefined);
  return run;
}

// Same request twice at once (two parts of the page asking) shares one call.
const inflight = new Map<string, Promise<unknown>>();

async function get<T>(path: string): Promise<T> {
  const live = inflight.get(path);
  if (live) return live as Promise<T>;
  const p = fetchWithRetry<T>(path).finally(() => inflight.delete(path));
  inflight.set(path, p);
  return p;
}

async function fetchWithRetry<T>(path: string, tries = 4): Promise<T> {
  for (let i = 0; ; i++) {
    let r: Response | null = null;
    try {
      r = await queued(() => fetch(`${API}${path}`));
    } catch {
      // A "slow down" answer comes without the header browsers need, so it shows up as a failed request.
    }
    if (r?.ok) return (await r.json()) as T;
    if (r && r.status !== 429 && r.status < 500) throw new Error(`GeckoTerminal answered ${r.status}`);
    if (i >= tries - 1) throw new Error("GeckoTerminal is busy");
    await new Promise((ok) => setTimeout(ok, 4000 * (i + 1)));
  }
}

export type Candle = { time: number; open: number; high: number; low: number; close: number; volume: number };

export const TIMEFRAMES = {
  "1m": { path: "minute", aggregate: 1, secs: 60 },
  "5m": { path: "minute", aggregate: 5, secs: 300 },
  "15m": { path: "minute", aggregate: 15, secs: 900 },
  "1h": { path: "hour", aggregate: 1, secs: 3600 },
  "4h": { path: "hour", aggregate: 4, secs: 14400 },
  "1D": { path: "day", aggregate: 1, secs: 86400 },
} as const;
export type Timeframe = keyof typeof TIMEFRAMES;

/** The coin's busiest pool (the pump.fun curve before it graduates, PumpSwap after). */
export async function findPool(mint: string): Promise<string | null> {
  const d = await get<{ data: { attributes: { address: string } }[] }>(`/tokens/${mint}/pools?page=1`);
  return d.data[0]?.attributes.address ?? null;
}

/** Up to 1000 candles in USD, oldest first. */
export async function getCandles(pool: string, tf: Timeframe): Promise<Candle[]> {
  const t = TIMEFRAMES[tf];
  const d = await get<{ data: { attributes: { ohlcv_list: number[][] } } }>(
    `/pools/${pool}/ohlcv/${t.path}?aggregate=${t.aggregate}&limit=1000&currency=usd&token=base`,
  );
  return d.data.attributes.ohlcv_list
    .map(([time, open, high, low, close, volume]) => ({ time, open, high, low, close, volume }))
    .sort((a, b) => a.time - b.time);
}

export type Trade = {
  id: string;
  time: number; // unix seconds
  buy: boolean;
  usd: number;
  tokens: number;
  priceUsd: number;
  trader: string;
  tx: string;
};

type RawTrade = {
  id: string;
  attributes: {
    block_timestamp: string;
    kind: "buy" | "sell";
    volume_in_usd: string;
    from_token_amount: string;
    to_token_amount: string;
    price_from_in_usd: string;
    price_to_in_usd: string;
    tx_from_address: string;
    tx_hash: string;
  };
};

/** The latest trades in the pool (up to 300, last 24 hours), newest first. */
export async function getTrades(pool: string): Promise<Trade[]> {
  const d = await get<{ data: RawTrade[] }>(`/pools/${pool}/trades`);
  return d.data.map(({ id, attributes: a }) => {
    const buy = a.kind === "buy";
    return {
      id,
      time: Math.floor(Date.parse(a.block_timestamp) / 1000),
      buy,
      usd: Number(a.volume_in_usd),
      tokens: Number(buy ? a.to_token_amount : a.from_token_amount),
      priceUsd: Number(buy ? a.price_to_in_usd : a.price_from_in_usd),
      trader: a.tx_from_address,
      tx: a.tx_hash,
    };
  });
}
