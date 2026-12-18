import { unstable_cache } from "next/cache";
import { PublicKey } from "@solana/web3.js";
import { rpc } from "./rpc";
import { isRelay } from "./relays";
import { unpaidFees } from "./unpaid";
import { enrichMints, type DevCoin } from "./coins";
import { solPriceUsd } from "./enrich";
import { huntRow, type HuntRow, type VaultRow } from "./hunt";
import { ACC_SHARING_CONFIG, ACC_SOCIAL_FEE_PDA, PLATFORM_GITHUB, PUMP_FEES_PROGRAM, type RpcTx } from "./pump";

/*
 * Fresh: coins whose creator fees were just pointed at a GitHub account, found within a minute.
 *
 * Every fee-sharing setup on pump.fun (a new coin launched with shared fees, or an existing coin's
 * fees handed to someone) goes through this one fee-program account. It sees about 2-3 transactions
 * a minute, so reading its newest ones is cheap, unlike the fee program itself (about 150 a second).
 * Found by tracing EDGENET's setup on 2026-12-18; if pump.fun ever moves it, this list goes quiet.
 */
const SETUP_WATCH = "CHqnuTkj6sXDFknM652aEFPECZh9qVsBXWkhPohmV9dA";
const FEES = PUMP_FEES_PROGRAM.toBase58();

export type FreshLink = {
  mint: string;
  userId: string; // GitHub user id
  vault: string; // the dev's social fee PDA
  shareBps: number; // that dev's share of the coin's creator fees
  at: number; // unix seconds of the setup
  signature: string;
  newVault: boolean; // the dev's fee vault was created by this setup (first coin linked to them)
};

type Acc = { owner: string; data: [string, string] } | null;

/** One transaction: the GitHub fee links it set up (none for anything else). Cached for good: it never changes. */
const parseSetup = (sig: string) =>
  unstable_cache(() => readSetup(sig), ["fresh-setup-v2", sig], { revalidate: false })();

async function readSetup(sig: string): Promise<FreshLink[]> {
  const tx = await rpc<RpcTx | null>("getTransaction", [sig, { encoding: "json", maxSupportedTransactionVersion: 1 }]);
  if (!tx) throw new Error("tx not found yet"); // not cached: retried next time
  if (!tx.meta || tx.meta.err) return [];
  const logs = tx.meta.logMessages ?? [];
  if (!logs.some((l) => /Instruction: (CreateFeeSharingConfig|UpdateFeeShares)/.test(l))) return [];
  const keys = [...new Set([
    ...tx.transaction.message.accountKeys,
    ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? []),
  ])];
  // The coin's sharing config, read as it is now: mint and shareholders.
  const accs = (await rpc<{ value: Acc[] }>("getMultipleAccounts", [keys.slice(0, 100), { encoding: "base64" }])).value;
  const configs: { mint: string; holders: { addr: string; bps: number }[] }[] = [];
  accs.forEach((a) => {
    if (!a || a.owner !== FEES) return;
    const d = Buffer.from(a.data[0], "base64");
    if (d.length < 80 || !d.subarray(0, 8).equals(ACC_SHARING_CONFIG)) return;
    const n = Math.min(d.readUInt32LE(76), 10);
    const holders = [];
    for (let i = 0; i < n && 80 + i * 34 + 34 <= d.length; i++) {
      holders.push({ addr: new PublicKey(d.subarray(80 + i * 34, 112 + i * 34)).toBase58(), bps: d.readUInt16LE(112 + i * 34) });
    }
    configs.push({ mint: new PublicKey(d.subarray(11, 43)).toBase58(), holders });
  });
  if (!configs.length) return [];
  // Which shareholders are GitHub fee vaults (and whose).
  const addrs = [...new Set(configs.flatMap((c) => c.holders.map((h) => h.addr)))];
  const hold = (await rpc<{ value: Acc[] }>("getMultipleAccounts", [addrs, { encoding: "base64" }])).value;
  const github = new Map<string, string>();
  hold.forEach((a, i) => {
    if (!a || a.owner !== FEES) return;
    const d = Buffer.from(a.data[0], "base64");
    if (!d.subarray(0, 8).equals(ACC_SOCIAL_FEE_PDA)) return;
    const len = d.readUInt32LE(10);
    if (len < 1 || len > 20 || 14 + len >= d.length) return;
    if (d[14 + len] !== PLATFORM_GITHUB) return;
    github.set(addrs[i], d.subarray(14, 14 + len).toString());
  });
  // The dev's vault was made by this very transaction (it held nothing before): their first coin.
  const pre = tx.meta.preBalances ?? [];
  const createdNow = (vault: string) => {
    // Balances line up with the message's keys followed by the lookup-table ones, in that order.
    const all = [...tx.transaction.message.accountKeys, ...(tx.meta!.loadedAddresses?.writable ?? []), ...(tx.meta!.loadedAddresses?.readonly ?? [])];
    const i = all.indexOf(vault);
    return i >= 0 && pre[i] === 0;
  };
  return configs.flatMap((c) =>
    c.holders.filter((h) => github.has(h.addr)).map((h) => ({
      mint: c.mint, userId: github.get(h.addr)!, vault: h.addr, shareBps: h.bps,
      at: tx.blockTime ?? Math.floor(Date.now() / 1000), signature: sig, newVault: createdNow(h.addr),
    })),
  );
}

/** The newest GitHub fee links, newest first, one per coin. About the last few hours. */
async function loadFresh(): Promise<FreshLink[]> {
  const sigs = (await rpc<{ signature: string; err: unknown }[]>("getSignaturesForAddress", [SETUP_WATCH, { limit: 500 }])).filter((s) => !s.err);
  // Each transaction is read once and kept, so after the first load this only reads the new ones.
  // Past 25 seconds (only the very first load), show what's read so far; the rest keeps going and is kept.
  const out: FreshLink[][] = sigs.map(() => []);
  await Promise.race([parseAll(sigs.map((s) => s.signature), out), new Promise((r) => setTimeout(r, 25_000))]);
  const links = out.flat();
  const byMint = new Map<string, FreshLink>();
  // Relays (like UsePaid) aren't devs: they're left out here as everywhere else.
  for (const l of links.sort((a, b) => b.at - a.at)) if (!isRelay(l.userId) && !byMint.has(l.mint)) byMint.set(l.mint, l);
  return [...byMint.values()];
}

async function parseAll(sigs: string[], out: FreshLink[][]): Promise<void> {
  let i = 0;
  const worker = async () => {
    while (i < sigs.length) {
      const k = i++;
      out[k] = await parseSetup(sigs[k]).catch(() => []);
    }
  };
  await Promise.all(Array.from({ length: 4 }, worker));
}

/** Cached 20 seconds, shared by everyone looking. */
export const freshLinks = unstable_cache(loadFresh, ["fresh-links-v2"], { revalidate: 20 });

/** Fresh links as Hunt cards (same data as the other Hunt tabs), newest first, at most 30. */
export async function freshBoard(): Promise<{ rows: HuntRow[]; at: number }> {
  const links = (await freshLinks()).slice(0, 30);
  const vaults = [...new Set(links.map((l) => l.vault))];
  const [{ markets, metas }, accs, unpaid, solUsd] = await Promise.all([
    enrichMints(links.map((l) => l.mint)),
    rpc<{ value: ({ lamports: number; data: [string, string] } | null)[] }>("getMultipleAccounts", [vaults, { encoding: "base64" }]),
    unpaidFees(links.map((l) => l.mint)),
    solPriceUsd().catch(() => null),
  ]);
  // Each vault's pot (above rent) and what the dev has claimed before.
  const pots = new Map<string, Omit<VaultRow, "userId" | "vault">>();
  await Promise.all(accs.value.map(async (a, i) => {
    if (!a) return;
    const d = Buffer.from(a.data[0], "base64");
    const rent = await rpc<number>("getMinimumBalanceForRentExemption", [d.length]).catch(() => 0);
    const len = d.readUInt32LE(10);
    const claimed = d.length >= 14 + len + 17 ? Number(d.readBigUInt64LE(15 + len)) / 1e9 : 0;
    const last = d.length >= 14 + len + 17 ? Number(d.readBigUInt64LE(23 + len)) : 0;
    pots.set(vaults[i], { sol: Math.max(0, a.lamports - rent) / 1e9, claimedSol: claimed, lastClaimed: last > 0 ? last : null });
  }));
  const rows = await Promise.all(links.map(async (l, i) => {
    const pot = pots.get(l.vault) ?? { sol: 0, claimedSol: 0, lastClaimed: null };
    // Fees the coin earned that haven't been paid out to the dev's vault yet (their share of them).
    const pendingSol = (unpaid.get(l.mint) ?? 0) * (l.shareBps / 10_000);
    const coin: DevCoin = { mint: l.mint, shareBps: l.shareBps, m: markets.get(l.mint) ?? null, meta: metas.get(l.mint) ?? null };
    const row = await huntRow({ userId: l.userId, vault: l.vault, ...pot, sol: pot.sol + pendingSol }, [coin], undefined, { isNew: l.newVault, perHour: null, solUsd });
    return { ...row, pendingSol };
  }));
  return { rows, at: Date.now() };
}
