// The browser side of trading: prices and ready-to-sign trades come from our own server, which builds
// them straight on pump.fun (bonding curve) or PumpSwap (graduated coins), with GitBag's 1% inside the
// same transaction. The visitor's wallet signs; the server checks and sends; we wait for Solana.

export const LAMPORTS = 1_000_000_000;
export const TRADE_FEE_PCT = 1;

export type Quote = {
  venue: "curve" | "pool";
  side: "buy" | "sell";
  amountIn: string;
  amountOut: string; // buy: coin units; sell: lamports after our fee
  feeLamports: string;
  decimals: number;
};

export type Holding = { sol: number; amount: string; uiAmount: number };

async function json<T>(r: Response): Promise<T> {
  const body = (await r.json().catch(() => ({}))) as T & { error?: string };
  if (!r.ok || body.error) throw new Error(body.error || `The server answered ${r.status}`);
  return body;
}

/** A price: `amount` is lamports to spend for a buy (fee included), coin units for a sell. */
export async function getQuote(mint: string, side: "buy" | "sell", amount: bigint, signal?: AbortSignal): Promise<Quote> {
  return json<Quote>(await fetch(`/api/trade/quote?mint=${mint}&side=${side}&amount=${amount}`, { signal, cache: "no-store" }));
}

/** SOL and this coin's balance, per wallet. */
export async function getHoldings(addresses: string[], mint: string): Promise<Record<string, Holding>> {
  return json<Record<string, Holding>>(await fetch(`/api/trade/holdings?a=${addresses.join(",")}&mint=${mint}`, { cache: "no-store" }));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * One trade for one wallet: prepare, sign, send, then wait until Solana confirms it (or says no).
 * Resolves with the signature and the quote it was built from; throws with a sentence on failure.
 */
export async function runTrade(
  wallet: { address: string; sign: (tx: Uint8Array) => Promise<Uint8Array> },
  mint: string,
  side: "buy" | "sell",
  amount: bigint,
): Promise<{ signature: string; quote: Quote }> {
  const p = await json<{ quote: Quote; wire: string; stamp: string }>(await fetch("/api/trade/prepare", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ mint, side, amount: amount.toString(), wallet: wallet.address }),
  }));
  const signed = await wallet.sign(fromBase64(p.wire));
  const s = await json<{ status: string; signature: string }>(await fetch("/api/trade/send", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ wire: toBase64(signed), stamp: p.stamp, mint, wallet: wallet.address }),
  }));
  // A blockhash lives about a minute; check every second for up to 75 s.
  for (let i = 0; i < 75; i++) {
    await sleep(i < 5 ? 600 : 1000);
    const st = await fetch(`/api/trade/status?sig=${s.signature}`, { cache: "no-store" }).then((r) => r.json()).catch(() => ({ state: "pending" }));
    if (st.state === "ok") return { signature: s.signature, quote: p.quote };
    if (st.state === "failed") throw new Error(st.error || "The trade failed on Solana.");
  }
  throw new Error("Solana hasn't confirmed the trade yet. Check your balance in a minute before trying again.");
}

export const toBase64 = (b: Uint8Array) => {
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
export const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** "1.5" → 1500000 for 6 decimals, without floating-point surprises. */
export function toUnits(text: string, decimals: number): bigint | null {
  const m = text.trim().match(/^(\d*)(?:\.(\d*))?$/);
  if (!m || (!m[1] && !m[2])) return null;
  const frac = (m[2] ?? "").slice(0, decimals).padEnd(decimals, "0");
  const v = BigInt((m[1] || "0") + frac);
  return v > BigInt(0) ? v : null;
}
