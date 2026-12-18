import { unstable_cache } from "next/cache";
import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";
import { rpc, rpcMany } from "./rpc";
import { EVENT_IX_TAG, PUMP_PROGRAM, Reader, USDC_MINT, parseClaimTx, type RpcTx } from "./pump";

// pump program: DistributeCreatorFeesEvent (from idl/pump.json)
const EV_DISTRIBUTE = Buffer.from([165, 55, 129, 112, 4, 179, 202, 40]);
const MAX_LOOKBACK = 30; // vault transactions scanned back from a claim

/** One coin's fees inside a claim. bps is the share of that coin's creator fees routed to this dev. */
export type Source = { mint: string; sol: number; usdc: number; count: number; lastAt: number; bps: number };
export type Breakdown = {
  sources: Source[];
  totalSol: number;
  complete: boolean;
  scanned: number;
  /** When the dev's previous claim happened (unix seconds), if the walk reached it. */
  prevClaimAt: number | null;
};

function decodeDistribute(data: Buffer) {
  if (!data.subarray(0, 8).equals(EV_DISTRIBUTE)) return null;
  try {
    const r = new Reader(data.subarray(8));
    const timestamp = Number(r.i64());
    const mint = r.pk();
    r.pk(); r.pk(); r.pk(); // bonding_curve, sharing_config, admin
    const n = r.u32();
    const shareholders: { address: string; bps: number }[] = [];
    for (let i = 0; i < n; i++) shareholders.push({ address: r.pk(), bps: r.u16() });
    const distributed = r.u64();
    const quoteMint = r.left() >= 32 ? r.pk() : null;
    return { timestamp, mint, shareholders, distributed, quoteMint };
  } catch {
    return null;
  }
}

/** All DistributeCreatorFeesEvents in a transaction (emit_cpi inner instructions, or log lines). */
function distributeEvents(tx: RpcTx) {
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta?.loadedAddresses?.writable ?? []),
    ...(tx.meta?.loadedAddresses?.readonly ?? []),
  ];
  const out: NonNullable<ReturnType<typeof decodeDistribute>>[] = [];
  for (const group of tx.meta?.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      if (keys[ix.programIdIndex] !== PUMP_PROGRAM) continue;
      const data = Buffer.from(bs58.decode(ix.data));
      if (!data.subarray(0, 8).equals(EVENT_IX_TAG)) continue;
      const ev = decodeDistribute(data.subarray(8));
      if (ev) out.push(ev);
    }
  }
  if (out.length === 0) {
    for (const line of tx.meta?.logMessages ?? []) {
      if (!line.startsWith("Program data: ")) continue;
      const ev = decodeDistribute(Buffer.from(line.slice(14), "base64"));
      if (ev) out.push(ev);
    }
  }
  return out;
}

/**
 * Which coins the SOL in a claim came from. A claim empties the dev's whole fee vault, so we walk
 * the vault's transactions backwards from the claim until the previous claim, adding up every
 * coin's fee distribution into the vault on the way.
 */
async function computeBreakdown(vault: string, claimSig: string): Promise<Breakdown> {
  const sigs = await rpc<{ signature: string; err: unknown }[]>("getSignaturesForAddress", [
    vault,
    { before: claimSig, limit: MAX_LOOKBACK },
  ]);
  const ok = sigs.filter((s) => !s.err);
  const acc = new Map<string, Source>();
  let complete = sigs.length < MAX_LOOKBACK; // reached the vault's first transaction
  let scanned = 0;
  let missed = 0;
  let prevClaimAt: number | null = null;

  const add = (tx: RpcTx) => {
    for (const ev of distributeEvents(tx)) {
      const share = ev.shareholders.find((s) => s.address === vault);
      if (!share) continue;
      const amount = (Number(ev.distributed) * share.bps) / 10_000;
      if (amount <= 0) continue;
      const s = acc.get(ev.mint) ?? { mint: ev.mint, sol: 0, usdc: 0, count: 0, lastAt: 0, bps: share.bps };
      if (ev.quoteMint === USDC_MINT) s.usdc += amount / 1e6;
      else s.sol += amount / 1e9;
      s.count += 1;
      s.lastAt = Math.max(s.lastAt, ev.timestamp || tx.blockTime || 0);
      acc.set(ev.mint, s);
    }
  };

  // pump.fun often pushes a coin's fees and claims them in the same transaction.
  const claimTx = await rpc<RpcTx | null>("getTransaction", [claimSig, { encoding: "json", maxSupportedTransactionVersion: 1 }]);
  if (!claimTx) throw new Error("claim transaction not found");
  add(claimTx);

  outer: for (let i = 0; i < ok.length; i += 6) {
    const batch = ok.slice(i, i + 6);
    const fetchTxs = (sigs: string[]) =>
      rpcMany<RpcTx | null>(sigs.map((sig) => ["getTransaction", [sig, { encoding: "json", maxSupportedTransactionVersion: 1 }]]), 6);
    const txs = await fetchTxs(batch.map((s) => s.signature));
    // Long histories (first-time claimers) mean many calls; give the ones that slipped one more go.
    const gaps = txs.flatMap((t, j) => (t ? [] : [j]));
    if (gaps.length > 0) {
      const again = await fetchTxs(gaps.map((j) => batch[j].signature));
      gaps.forEach((j, k) => (txs[j] = again[k]));
    }
    for (let j = 0; j < batch.length; j++) {
      const tx = txs[j];
      if (!tx) {
        missed++;
        continue;
      }
      scanned++;
      if (parseClaimTx(batch[j].signature, tx).length > 0) {
        complete = true; // previous claim: everything older was already claimed
        prevClaimAt = tx.blockTime ?? null;
        break outer;
      }
      add(tx);
    }
  }
  // Too many gaps and the answer would mislead; failing means it isn't cached and gets retried.
  if (missed > 0 && (acc.size === 0 || missed > scanned / 4)) throw new Error(`${missed} transactions couldn't be fetched`);
  if (missed > 0) complete = false;
  const sources = [...acc.values()].sort((a, b) => b.sol + b.usdc / 100 - (a.sol + a.usdc / 100));
  return { sources, totalSol: sources.reduce((t, s) => t + s.sol, 0), complete, scanned, prevClaimAt };
}

/** Claims never change, so a finished breakdown is cached for 30 days. Failures aren't cached. */
export function getBreakdown(vault: string, claimSig: string) {
  new PublicKey(vault); // validate
  return unstable_cache(() => computeBreakdown(vault, claimSig), ["breakdown-v3", claimSig], {
    revalidate: 60 * 60 * 24 * 30,
  })();
}
