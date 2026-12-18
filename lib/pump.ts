import { PublicKey } from "@solana/web3.js";
import bs58 from "bs58";
import { rpc, rpcMany } from "./rpc";

// pump.fun Fees program (from pump-fun/pump-public-docs idl/pump_fees.json)
export const PUMP_FEES_PROGRAM = new PublicKey("pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ");
export const WSOL_MINT = "So11111111111111111111111111111111111111112";
export const USDC_MINT = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const DEFAULT_PUBKEY = "11111111111111111111111111111111";

// Platform enum from @pump-fun/pump-sdk: 0 = pump, 1 = X, 2 = GitHub
export const PLATFORM_GITHUB = 2;
export const PLATFORM_NAMES: Record<number, string> = { 0: "pump", 1: "X", 2: "GitHub" };

// Anchor discriminators (from the IDL)
const EV_SOCIAL_FEE_PDA_CLAIMED = Buffer.from([50, 18, 193, 65, 237, 210, 234, 236]);
const IX_CLAIM_V1 = Buffer.from([225, 21, 251, 133, 161, 30, 199, 226]);
const IX_CLAIM_V2 = Buffer.from([17, 77, 240, 134, 58, 188, 53, 149]);
export const ACC_SOCIAL_FEE_PDA = Buffer.from([139, 96, 53, 17, 42, 169, 206, 150]);
export const ACC_SHARING_CONFIG = Buffer.from([216, 74, 9, 0, 56, 140, 93, 75]);
// Anchor emit_cpi! prefix on self-invoked event instructions
export const EVENT_IX_TAG = Buffer.from("e445a52e51cb9a1d", "hex");
export const PUMP_PROGRAM = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";

export type Claim = {
  signature: string;
  slot: number;
  timestamp: number; // unix seconds
  userId: string;
  platform: number;
  socialFeePda: string;
  recipient: string;
  amount: number; // in quote units (SOL or USDC)
  quote: "SOL" | "USDC" | "TOKEN";
  lifetimeSol: number | null;
  lifetimeStable: number | null;
};

export class Reader {
  o = 0;
  constructor(public b: Buffer) {}
  left() { return this.b.length - this.o; }
  u8() { return this.b.readUInt8(this.o++); }
  u16() { const v = this.b.readUInt16LE(this.o); this.o += 2; return v; }
  u32() { const v = this.b.readUInt32LE(this.o); this.o += 4; return v; }
  u64() { const v = this.b.readBigUInt64LE(this.o); this.o += 8; return v; }
  i64() { const v = this.b.readBigInt64LE(this.o); this.o += 8; return v; }
  pk() { const v = new PublicKey(this.b.subarray(this.o, this.o + 32)).toBase58(); this.o += 32; return v; }
  str() { const n = this.u32(); const v = this.b.subarray(this.o, this.o + n).toString("utf8"); this.o += n; return v; }
}

function decodeClaimEvent(data: Buffer) {
  if (!data.subarray(0, 8).equals(EV_SOCIAL_FEE_PDA_CLAIMED)) return null;
  const r = new Reader(data.subarray(8));
  try {
    const timestamp = Number(r.i64());
    const userId = r.str();
    const platform = r.u8();
    const socialFeePda = r.pk();
    const recipient = r.pk();
    r.pk(); // social_claim_authority
    const amountClaimed = r.u64();
    r.u64(); // claimable_before
    const lifetimeClaimed = r.u64();
    r.u64(); r.u64(); // recipient balances
    let quoteMint = DEFAULT_PUBKEY;
    let lifetimeStable: bigint | null = null;
    if (r.left() >= 32) quoteMint = r.pk();
    if (r.left() >= 8) lifetimeStable = r.u64();
    return { timestamp, userId, platform, socialFeePda, recipient, amountClaimed, lifetimeClaimed, quoteMint, lifetimeStable };
  } catch {
    return null;
  }
}

function quoteOf(mint: string): { quote: Claim["quote"]; decimals: number } {
  if (mint === USDC_MINT) return { quote: "USDC", decimals: 6 };
  if (mint === WSOL_MINT || mint === DEFAULT_PUBKEY) return { quote: "SOL", decimals: 9 };
  return { quote: "TOKEN", decimals: 6 };
}

export function socialFeePdaFor(userId: string, platform = PLATFORM_GITHUB) {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("social-fee-pda"), Buffer.from(userId), Buffer.from([platform])],
    PUMP_FEES_PROGRAM,
  )[0];
}

/** The fee program's global config names the one signer that approves every social claim. */
export async function getSocialClaimAuthority(): Promise<string> {
  const [global] = PublicKey.findProgramAddressSync([Buffer.from("fee-program-global")], PUMP_FEES_PROGRAM);
  const info = await rpc<{ value: { data: [string, string] } | null }>("getAccountInfo", [
    global.toBase58(),
    { encoding: "base64" },
  ]);
  if (!info.value) throw new Error("pump.fun fee program global account not found");
  const r = new Reader(Buffer.from(info.value.data[0], "base64").subarray(8));
  r.u8(); // bump
  r.pk(); // authority
  r.u8(); // disable_flags
  return r.pk(); // social_claim_authority
}

export type RpcTx = {
  slot: number;
  blockTime: number | null;
  meta: {
    err: unknown;
    logMessages?: string[];
    preBalances?: number[];
    innerInstructions?: { instructions: { programIdIndex: number; data: string; accounts: number[] }[] }[];
    loadedAddresses?: { writable: string[]; readonly: string[] };
  } | null;
  transaction: {
    message: {
      accountKeys: string[];
      instructions: { programIdIndex: number; data: string; accounts: number[] }[];
    };
  };
};

export function parseClaimTx(signature: string, tx: RpcTx | null): Claim[] {
  if (!tx || !tx.meta || tx.meta.err) return [];
  const keys = [
    ...tx.transaction.message.accountKeys,
    ...(tx.meta.loadedAddresses?.writable ?? []),
    ...(tx.meta.loadedAddresses?.readonly ?? []),
  ];
  const feeProgram = PUMP_FEES_PROGRAM.toBase58();
  const events: NonNullable<ReturnType<typeof decodeClaimEvent>>[] = [];

  // 1) emit_cpi! events: self-invoked inner instructions on the fee program
  for (const group of tx.meta.innerInstructions ?? []) {
    for (const ix of group.instructions) {
      if (keys[ix.programIdIndex] !== feeProgram) continue;
      const data = Buffer.from(bs58.decode(ix.data));
      if (!data.subarray(0, 8).equals(EVENT_IX_TAG)) continue;
      const ev = decodeClaimEvent(data.subarray(8));
      if (ev) events.push(ev);
    }
  }
  // 2) emit! events in logs
  if (events.length === 0) {
    for (const line of tx.meta.logMessages ?? []) {
      if (!line.startsWith("Program data: ")) continue;
      const ev = decodeClaimEvent(Buffer.from(line.slice(14), "base64"));
      if (ev) events.push(ev);
    }
  }
  if (events.length > 0) {
    return events.map((ev) => {
      const { quote, decimals } = quoteOf(ev.quoteMint);
      const scale = 10 ** decimals;
      return {
        signature,
        slot: tx.slot,
        timestamp: ev.timestamp || tx.blockTime || 0,
        userId: ev.userId,
        platform: ev.platform,
        socialFeePda: ev.socialFeePda,
        recipient: ev.recipient,
        amount: Number(ev.amountClaimed) / scale,
        quote,
        lifetimeSol: Number(ev.lifetimeClaimed) / 1e9,
        lifetimeStable: ev.lifetimeStable === null ? null : Number(ev.lifetimeStable) / 1e6,
      };
    });
  }
  // 3) Fallback: read the claim instruction args (no amount available)
  const out: Claim[] = [];
  for (const ix of tx.transaction.message.instructions) {
    if (keys[ix.programIdIndex] !== feeProgram) continue;
    const data = Buffer.from(bs58.decode(ix.data));
    const disc = data.subarray(0, 8);
    if (!disc.equals(IX_CLAIM_V1) && !disc.equals(IX_CLAIM_V2)) continue;
    const r = new Reader(data.subarray(8));
    const userId = r.str();
    const platform = r.u8();
    out.push({
      signature,
      slot: tx.slot,
      timestamp: tx.blockTime ?? 0,
      userId,
      platform,
      socialFeePda: keys[ix.accounts[1]],
      recipient: keys[ix.accounts[0]],
      amount: 0,
      quote: "SOL",
      lifetimeSol: null,
      lifetimeStable: null,
    });
  }
  return out;
}

/** Most recent social-fee claims, newest first. */
export async function getRecentClaims(limit = 40): Promise<Claim[]> {
  const authority = await getSocialClaimAuthority();
  const sigs = await rpc<{ signature: string; err: unknown }[]>("getSignaturesForAddress", [
    authority,
    { limit },
  ]);
  const ok = sigs.filter((s) => !s.err);
  const txs = await rpcMany<RpcTx | null>(
    ok.map((s) => ["getTransaction", [s.signature, { encoding: "json", maxSupportedTransactionVersion: 1 }]]),
  );
  // A rate-limited RPC drops lookups; don't let that pass for "no claims" (it would get cached).
  const failed = txs.filter((t) => t === null).length;
  if (ok.length > 0 && failed > ok.length / 4) throw new Error(`RPC rate-limited (${failed}/${ok.length} lookups failed)`);
  return ok.flatMap((s, i) => parseClaimTx(s.signature, txs[i]));
}

export type FeeVault = {
  address: string;
  exists: boolean;
  claimableSol: number; // lamports above rent, waiting for the dev
  totalClaimedSol: number;
  totalClaimedStable: number;
  lastClaimed: number | null; // unix seconds
};

/** The dev's social fee PDA: what they've claimed and what's still waiting. */
export async function getFeeVault(userId: string, platform = PLATFORM_GITHUB): Promise<FeeVault> {
  const pda = socialFeePdaFor(userId, platform).toBase58();
  const info = await rpc<{ value: { lamports: number; data: [string, string] } | null }>("getAccountInfo", [
    pda,
    { encoding: "base64" },
  ]);
  if (!info.value) {
    return { address: pda, exists: false, claimableSol: 0, totalClaimedSol: 0, totalClaimedStable: 0, lastClaimed: null };
  }
  const data = Buffer.from(info.value.data[0], "base64");
  const rent = await rpc<number>("getMinimumBalanceForRentExemption", [data.length]);
  let totalClaimed = 0n, lastClaimed = 0n, totalStable = 0n;
  if (data.subarray(0, 8).equals(ACC_SOCIAL_FEE_PDA)) {
    const r = new Reader(data.subarray(8));
    r.u8(); r.u8(); // bump, version
    r.str(); r.u8(); // user_id, platform
    totalClaimed = r.u64();
    lastClaimed = r.u64();
    if (r.left() >= 8) totalStable = r.u64();
  }
  return {
    address: pda,
    exists: true,
    claimableSol: Math.max(0, info.value.lamports - rent) / 1e9,
    totalClaimedSol: Number(totalClaimed) / 1e9,
    totalClaimedStable: Number(totalStable) / 1e6,
    lastClaimed: lastClaimed > 0n ? Number(lastClaimed) : null,
  };
}

/**
 * Coins whose creator fees are shared with this vault. A sharing config holds up to 10
 * shareholders; we check the first three slots, which covers almost every launch.
 */
export async function getLinkedMints(vault: string): Promise<{ mint: string; shareBps: number }[]> {
  // 8 disc + 1 bump + 1 version + 1 status + 32 mint + 32 admin + 1 revoked + 4 vec len
  const FIRST = 80;
  const STRIDE = 34; // pubkey + u16
  const results = await rpcMany<{ pubkey: string; account: { data: [string, string] } }[] | null>(
    [0, 1, 2].map((slot) => [
      "getProgramAccounts",
      [
        PUMP_FEES_PROGRAM.toBase58(),
        {
          encoding: "base64",
          filters: [
            { memcmp: { offset: 0, bytes: bs58.encode(ACC_SHARING_CONFIG) } },
            { memcmp: { offset: FIRST + slot * STRIDE, bytes: vault } },
          ],
        },
      ],
    ]),
  );
  const seen = new Map<string, number>();
  results.forEach((list, slot) => {
    for (const acc of list ?? []) {
      const d = Buffer.from(acc.account.data[0], "base64");
      const mint = new PublicKey(d.subarray(11, 43)).toBase58();
      const bps = d.readUInt16LE(FIRST + slot * STRIDE + 32);
      seen.set(mint, bps);
    }
  });
  return [...seen].map(([mint, shareBps]) => ({ mint, shareBps }));
}
