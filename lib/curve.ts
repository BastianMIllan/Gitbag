// pump.fun bonding curves read straight from the chain. Used for coins DexScreener doesn't list
// (or lists with no liquidity while they're still on the curve), so their card isn't all dashes.
import { unstable_cache } from "next/cache";
import { PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { rpc, rpcLow, rpcMany } from "./rpc";

const PUMP = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");
const TOKEN_DECIMALS = 6;

export type Curve = {
  mint: string;
  priceSol: number; // per whole token
  supply: number; // whole tokens
  realSol: number; // SOL actually in the curve: its liquidity
  complete: boolean; // graduated off the curve
};

export function curveAddress(mint: string) {
  return PublicKey.findProgramAddressSync([Buffer.from("bonding-curve"), new PublicKey(mint).toBuffer()], PUMP)[0].toBase58();
}

/** Reads many curves at once (100 per call). Mints with no curve are left out. */
export async function curves(mints: string[]): Promise<Map<string, Curve>> {
  const out = new Map<string, Curve>();
  const list = [...new Set(mints)].filter((m) => {
    try {
      new PublicKey(m);
      return true;
    } catch {
      return false;
    }
  });
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    try {
      const res = await rpc<{ value: ({ data: [string, string] } | null)[] }>("getMultipleAccounts", [chunk.map(curveAddress), { encoding: "base64", commitment: "confirmed" }]);
      res.value.forEach((acc, k) => {
        if (!acc) return;
        const b = Buffer.from(acc.data[0], "base64");
        if (b.length < 49) return;
        const vTok = Number(b.readBigUInt64LE(8));
        const vSol = Number(b.readBigUInt64LE(16));
        const realSol = Number(b.readBigUInt64LE(32));
        const supply = Number(b.readBigUInt64LE(40));
        const complete = b[48] === 1;
        if (!vTok || !supply) return;
        out.set(chunk[k], {
          mint: chunk[k],
          priceSol: vSol / 1e9 / (vTok / 10 ** TOKEN_DECIMALS),
          supply: supply / 10 ** TOKEN_DECIMALS,
          realSol: realSol / 1e9,
          complete,
        });
      });
    } catch {
      /* curve data is optional */
    }
  }
  return out;
}

/**
 * When a coin was made: the oldest transaction on its bonding curve (ms). Pages back up to 10,000
 * transactions (launch snipes alone can pass 1,000). Cached for good once found.
 */
export const coinCreatedAt = (mint: string) =>
  unstable_cache(
    async () => {
      let before: string | undefined;
      let oldest: number | null = null;
      for (let page = 0; page < 10; page++) {
        const sigs = await rpcLow<{ signature: string; blockTime: number | null }[]>("getSignaturesForAddress", [curveAddress(mint), { limit: 1000, ...(before ? { before } : {}) }]);
        if (!sigs.length) break;
        const last = sigs[sigs.length - 1];
        oldest = last.blockTime ? last.blockTime * 1000 : oldest;
        if (sigs.length < 1000) return oldest;
        before = last.signature;
      }
      return null; // more than 10,000: too busy to page through, and DexScreener lists those anyway
    },
    ["coin-created-v2", mint],
    { revalidate: false },
  )();

const TRADE_EVENT = createHash("sha256").update("event:TradeEvent").digest().subarray(0, 8);

export type CurveActivity = { vol24Sol: number; vol1Sol: number; buys24: number; sells24: number; lastTradeAt: number | null; partial: boolean };
const MAX_TXS = 40;

/**
 * Trading on a coin's curve, from pump.fun's trade events in its recent transactions: SOL traded in the
 * last 24h and 1h, buys and sells, and when it last traded. Fee moves and failed snipes aren't trades.
 * Reads at most 40 transactions; past that, `partial` says the totals are a floor.
 */
export const curveActivity = (mint: string) =>
  // Next's data cache: shared across visits, and a stale result is served while it refreshes.
  unstable_cache(() => readActivity(mint), ["curve-activity-v1", mint], { revalidate: 180 })();

async function readActivity(mint: string): Promise<CurveActivity> {
  const now = Date.now();
  const sigs = (await rpcLow<{ signature: string; blockTime: number | null; err: unknown }[]>("getSignaturesForAddress", [curveAddress(mint), { limit: 200 }]))
    .filter((x) => !x.err && x.blockTime);
  const recent = sigs.filter((x) => now - x.blockTime! * 1000 < 864e5);
  // The 24h window, plus a few older ones to find the last trade when there's none today.
  // (A fee move today with no trades would otherwise hide when it last traded.)
  const todo = [...recent.slice(0, MAX_TXS), ...(recent.length > MAX_TXS ? [] : sigs.slice(recent.length, recent.length + 15))];
  const txs = await rpcMany<{ meta: { logMessages?: string[] } | null; blockTime: number | null }>(
    todo.map((x) => ["getTransaction", [x.signature, { encoding: "json", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]]),
    2,
    true,
  );
  const v: CurveActivity = { vol24Sol: 0, vol1Sol: 0, buys24: 0, sells24: 0, lastTradeAt: null, partial: recent.length > MAX_TXS };
  txs.forEach((tx, k) => {
    const at = (tx?.blockTime ?? todo[k].blockTime ?? 0) * 1000;
    for (const line of tx?.meta?.logMessages ?? []) {
      if (!line.startsWith("Program data: ")) continue;
      const b = Buffer.from(line.slice(14), "base64");
      if (b.length < 57 || !b.subarray(0, 8).equals(TRADE_EVENT)) continue;
      if (new PublicKey(b.subarray(8, 40)).toBase58() !== mint) continue;
      const sol = Number(b.readBigUInt64LE(40)) / 1e9;
      v.lastTradeAt = Math.max(v.lastTradeAt ?? 0, at);
      if (now - at < 864e5) {
        v.vol24Sol += sol;
        if (b[56] === 1) v.buys24++;
        else v.sells24++;
        if (now - at < 36e5) v.vol1Sol += sol;
      }
    }
  });
  return v;
}
