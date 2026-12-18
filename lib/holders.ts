// The coin's 20 biggest holders, read straight from Solana through our RPC.
// getTokenLargestAccounts gives the biggest token accounts; one more call turns each into the wallet
// that owns it.

import { unstable_cache } from "next/cache";
import { rpc } from "./rpc";

export type Holder = { wallet: string; amount: number; pct: number };

type Largest = { value: { address: string; uiAmount: number | null }[] };
type Parsed = { value: ({ data?: { parsed?: { info?: { owner?: string } } } } | null)[] };
type Supply = { value: { uiAmount: number | null } };

async function load(mint: string): Promise<Holder[]> {
  const [largest, supply] = await Promise.all([
    rpc<Largest>("getTokenLargestAccounts", [mint, { commitment: "confirmed" }]),
    rpc<Supply>("getTokenSupply", [mint, { commitment: "confirmed" }]),
  ]);
  const accts = largest.value.filter((a) => (a.uiAmount ?? 0) > 0);
  if (!accts.length) return [];
  const owners = await rpc<Parsed>("getMultipleAccounts", [accts.map((a) => a.address), { encoding: "jsonParsed", commitment: "confirmed" }]);
  const total = supply.value.uiAmount || 1;
  // One wallet can own several token accounts: add them up.
  const byWallet = new Map<string, number>();
  accts.forEach((a, i) => {
    const w = owners.value[i]?.data?.parsed?.info?.owner ?? a.address;
    byWallet.set(w, (byWallet.get(w) ?? 0) + (a.uiAmount ?? 0));
  });
  return [...byWallet]
    .map(([wallet, amount]) => ({ wallet, amount, pct: (amount / total) * 100 }))
    .sort((a, b) => b.amount - a.amount);
}

/** Top holders, cached for a minute per coin. */
export const topHolders = (mint: string) => unstable_cache(() => load(mint), ["top-holders-v1", mint], { revalidate: 60 })();
