// Minimal Solana JSON-RPC client. Set SOLANA_RPC_URL (e.g. your Alchemy Solana mainnet URL)
// in Vercel. Without it we fall back to the public endpoint, which is heavily rate-limited.
const PUBLIC_RPC = "https://api.mainnet-beta.solana.com";

export function rpcUrl() {
  return process.env.SOLANA_RPC_URL || PUBLIC_RPC;
}

export function usingPublicRpc() {
  return !process.env.SOLANA_RPC_URL;
}

let nextId = 1;

// At most this many RPC requests in flight per server instance, so parallel page sections
// (feed cards, profile lookups) queue up instead of bursting into rate limits.
const MAX_IN_FLIGHT = Number(process.env.RPC_CONCURRENCY || (process.env.SOLANA_RPC_URL ? 8 : 3));
let inFlight = 0;
const waiting: (() => void)[] = [];
async function slot() {
  if (inFlight < MAX_IN_FLIGHT) {
    inFlight++;
    return;
  }
  await new Promise<void>((r) => waiting.push(r));
  inFlight++;
}
function release() {
  inFlight--;
  waiting.shift()?.();
}

// A stuck RPC request must never hold a page open: without a limit, Vercel kills the whole
// render after 300s. Each attempt gets this long; retries cover brief hiccups.
const RPC_TIMEOUT_MS = 12_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function rpc<T>(method: string, params: unknown[] | Record<string, unknown>, attempt = 0): Promise<T> {
  await slot();
  let res: Response | null = null;
  let failure: unknown = null;
  try {
    res = await fetch(rpcUrl(), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: nextId++, method, params }),
      cache: "no-store",
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
  } catch (e) {
    failure = e;
  } finally {
    release();
  }
  if (!res) {
    if (attempt < 2) {
      await sleep(500 * 2 ** attempt);
      return rpc<T>(method, params, attempt + 1);
    }
    // Never include the URL: it carries the RPC provider's API key.
    const timedOut = failure instanceof Error && (failure.name === "TimeoutError" || failure.name === "AbortError");
    throw new Error(`RPC ${method} ${timedOut ? "timed out" : "unreachable"}`);
  }
  if ((res.status === 429 && attempt < 4) || (res.status >= 500 && attempt < 2)) {
    await sleep(500 * 2 ** attempt);
    return rpc<T>(method, params, attempt + 1);
  }
  if (!res.ok) throw new Error(`RPC ${method} failed: HTTP ${res.status}`);
  let body: { result?: T; error?: { message: string } };
  try {
    body = (await res.json()) as typeof body;
  } catch {
    throw new Error(`RPC ${method} sent an unreadable reply`);
  }
  if (body.error) throw new Error(`RPC ${method}: ${body.error.message}`);
  return body.result as T;
}

// Background lookups (coin ages, trading read from the chain) run at low priority: at most 2 at a
// time, only when no page request is waiting, and never in the last 2 slots, so pages stay fast.
const LOW_MAX = 2;
let lowIn = 0;
export async function rpcLow<T>(method: string, params: unknown[] | Record<string, unknown>): Promise<T> {
  while (lowIn >= LOW_MAX || waiting.length > 0 || inFlight >= MAX_IN_FLIGHT - 2) await sleep(150);
  lowIn++;
  try {
    return await rpc<T>(method, params);
  } finally {
    lowIn--;
  }
}

/** Run many calls with limited concurrency. A failed call yields null instead of failing the batch. */
export async function rpcMany<T>(calls: [string, unknown[]][], concurrency = 6, low = false): Promise<(T | null)[]> {
  const out: (T | null)[] = new Array(calls.length).fill(null);
  let i = 0;
  async function worker() {
    while (i < calls.length) {
      const idx = i++;
      try {
        out[idx] = await (low ? rpcLow<T>(calls[idx][0], calls[idx][1]) : rpc<T>(calls[idx][0], calls[idx][1]));
      } catch {
        out[idx] = null;
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, calls.length) }, worker));
  return out;
}
