// The launch: one transaction that makes a pump.fun coin whose creator fees go to a GitHub dev.
// Built from TwoDegens' tested launch (see PUMPFUN-FACTORY-GUIDE.txt). No program of our own: every
// instruction is a plain call to pump.fun's programs (via its official SDK) or the token programs.
//
// In order, all or nothing:
//   1. create_v2 makes the coin; the launcher's wallet is the creator and pays.
//   2. The dev's GitHub fee vault on pump.fun (a "social fee PDA"), if it doesn't exist yet.
//   3. Fee sharing, set inside the same transaction so nobody can get there first and keep the fees
//      (pump.fun lets it be set only once): 99% to the dev's GitHub vault, 1% to GitBag, forever.
//   4. The launcher's first buy, if any.
// About 30 accounts: too many for a legacy or v0 transaction, so it's v1 (SIMD-0385).
import { sdk, spl, BN, pk, plain, type PlainIx } from "./sdk";
import {
  buildTx, signTx, serializeTx, decodeTx, computeUnitLimit, computeUnitPrice, loadedAccountsLimit,
  keypairFromSeed, maxSizeFor, verifySignature,
} from "./tx";
import { encode as b58 } from "./base58";
import { rpc } from "@/lib/rpc";
import { socialFeePdaFor } from "@/lib/pump";
import { LAUNCH_FEE_BPS, LAUNCH_FEE_WALLET, PLATFORM_GITHUB } from "./config";
import { randomBytes } from "node:crypto";

const TX_VERSION = 1;
// The test run gets plenty of compute; the real launch asks for what it used plus 25%.
const PROBE_UNITS = 1_400_000;
const unitsFor = (used: number) => Math.min(PROBE_UNITS, Math.ceil(used * 1.25));
// A v1 transaction must say how much account data it may load; mainnet's own launches ask 64 MiB.
const LOADED_BYTES = 64 * 1024 * 1024;
const MICRO_LAMPORTS = 100_000;

type PumpState = { global: ReturnType<typeof sdk.PUMP_SDK.decodeGlobal>; feeConfig: ReturnType<typeof sdk.PUMP_SDK.decodeFeeConfig> };
let state: { at: number; v: PumpState } | null = null;

/** pump.fun's Global and FeeConfig accounts, read fresh at most a minute old. */
async function pumpState(): Promise<PumpState> {
  if (state && Date.now() - state.at < 60_000) return state.v;
  const addrs = [sdk.GLOBAL_PDA.toBase58(), sdk.PUMP_FEE_CONFIG_PDA.toBase58()];
  const { value } = await rpc<{ value: ({ data: [string, string]; owner: string; lamports: number } | null)[] }>(
    "getMultipleAccounts", [addrs, { encoding: "base64" }],
  );
  if (!value[0] || !value[1]) throw new Error("pump.fun's settings couldn't be read. Try again.");
  const info = (a: { data: [string, string]; owner: string; lamports: number }) => ({
    data: Buffer.from(a.data[0], "base64"), owner: pk(a.owner), lamports: a.lamports, executable: false,
  });
  const v = { global: sdk.PUMP_SDK.decodeGlobal(info(value[0])), feeConfig: sdk.PUMP_SDK.decodeFeeConfig(info(value[1])) };
  if (!(v.global as { createV2Enabled?: boolean }).createV2Enabled) throw new Error("pump.fun has coin creation switched off right now.");
  state = { at: Date.now(), v };
  return v;
}

export type LaunchInput = {
  launcher: string; // wallet address that signs, pays and is the coin's creator
  devId: string; // numeric GitHub user id that gets the fees
  name: string;
  symbol: string;
  uri: string;
  buyLamports: number; // the launcher's first buy (0 for none)
};

async function instructions(a: LaunchInput, mint: string, s: PumpState, vaultExists: boolean): Promise<{ list: PlainIx[]; tokens: bigint }> {
  const A = pk(a.launcher);
  const M = pk(mint);
  const out: PlainIx[] = [];
  out.push(plain(await sdk.PUMP_SDK.createV2Instruction({
    mint: M, name: a.name, symbol: a.symbol, uri: a.uri, creator: A, user: A, mayhemMode: false,
  })));
  if (!vaultExists) {
    out.push(plain(await sdk.PUMP_SDK.createSocialFeePda({ payer: A, userId: a.devId, platform: PLATFORM_GITHUB })));
  }
  const devVault = socialFeePdaFor(a.devId, PLATFORM_GITHUB);
  out.push(
    plain(await sdk.PUMP_SDK.createFeeSharingConfig({ creator: A, mint: M, pool: null })),
    plain(await sdk.PUMP_SDK.updateFeeShares({
      authority: A, mint: M, currentShareholders: [A], bondingCurveComplete: false,
      newShareholders: [
        { address: devVault, shareBps: 10_000 - LAUNCH_FEE_BPS },
        { address: pk(LAUNCH_FEE_WALLET), shareBps: LAUNCH_FEE_BPS },
      ],
    })),
  );

  let tokens = 0n;
  if (a.buyLamports > 0) {
    const amount = sdk.getBuyTokenAmountFromSolAmount({
      global: s.global, feeConfig: s.feeConfig, mintSupply: null, bondingCurve: null,
      amount: new BN(a.buyLamports), quoteMint: spl.NATIVE_MINT,
    } as Parameters<typeof sdk.getBuyTokenAmountFromSolAmount>[0]);
    tokens = BigInt(amount.toString());
    const tokenProgram = spl.TOKEN_2022_PROGRAM_ID; // create_v2 coins are Token-2022
    const ata = spl.getAssociatedTokenAddressSync(M, A, true, tokenProgram);
    out.push(
      plain(spl.createAssociatedTokenAccountIdempotentInstruction(A, ata, A, M, tokenProgram)),
      plain(await sdk.PUMP_SDK.getBuyInstructionRaw({
        user: A,
        mint: M,
        creator: sdk.feeSharingConfigPda(M), // after fee sharing, the curve pays this, not the wallet
        amount,
        // A brand-new curve can't move before this buy; 1% covers rounding in the estimate.
        solAmount: new BN(a.buyLamports).muln(101).divn(100),
        feeRecipient: sdk.getFeeRecipient(s.global, false),
        tokenProgram,
      } as Parameters<typeof sdk.PUMP_SDK.getBuyInstructionRaw>[0])),
    );
  }
  return { list: out, tokens };
}

export type Prepared = {
  wire: string; // base64 v1 transaction, signed by the mint, waiting for the launcher
  mint: string;
  lastValid: number;
  summary: { buyLamports: number; costLamports: number; tokens: string; units: number; createsDevVault: boolean };
};

/**
 * Builds and dry-runs the launch, then signs it with a brand-new mint key (dropped right after).
 * Throws an Error with a message for the launcher when it can't work.
 */
export async function prepareLaunch(a: LaunchInput): Promise<Prepared> {
  const s = await pumpState();
  const devVault = socialFeePdaFor(a.devId, PLATFORM_GITHUB).toBase58();
  const vault = await rpc<{ value: unknown | null }>("getAccountInfo", [devVault, { encoding: "base64" }]);
  const vaultExists = Boolean(vault.value);

  const seed = randomBytes(32);
  const mintKey = keypairFromSeed(seed);
  const mint: string = mintKey.address;
  const compile = async (blockhash: string, units: number) => {
    const { list, tokens } = await instructions(a, mint, s, vaultExists);
    const budget = [computeUnitLimit(units), computeUnitPrice(MICRO_LAMPORTS), loadedAccountsLimit(LOADED_BYTES)];
    return { tx: buildTx({ payer: a.launcher, instructions: [...budget, ...list], blockhash, version: TX_VERSION as never }), tokens };
  };

  const latest = (await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }])).value;
  const probe = await compile(latest.blockhash, PROBE_UNITS);
  const sim = (await rpc<{ value: SimResult }>("simulateTransaction", [serializeTx(probe.tx).toString("base64"), {
    encoding: "base64", commitment: "confirmed", sigVerify: false, replaceRecentBlockhash: false,
  }])).value;
  if (sim.err) throw new Error(launchError(sim));
  const units = unitsFor(sim.unitsConsumed || PROBE_UNITS);

  const { tx, tokens } = await compile(latest.blockhash, units);
  const size = serializeTx(tx).length;
  if (size > maxSizeFor(TX_VERSION)) throw new Error(`The launch came out too big (${size} bytes).`);
  signTx(tx, mintKey); // the mint only ever signs this one message
  const pre = sim.preBalances?.[0], post = sim.postBalances?.[0];
  return {
    wire: serializeTx(tx).toString("base64"),
    mint,
    lastValid: latest.lastValidBlockHeight,
    summary: {
      buyLamports: a.buyLamports,
      costLamports: Number.isSafeInteger(pre) && Number.isSafeInteger(post) ? pre! - post! : 0,
      tokens: tokens.toString(),
      units,
      createsDevVault: !vaultExists,
    },
  };
}

type SimResult = { err: unknown; logs?: string[]; unitsConsumed?: number; preBalances?: number[]; postBalances?: number[] };

/**
 * Checks what the wallet handed back: the very message we built (the mint's signature proves it, since
 * that key is gone), signed by the launcher. Returns the full signed wire, ready to send.
 */
export function checkSigned(wireBase64: string, launcher: string, mint: string): { wire: string; signature: string } {
  const d = decodeTx(Buffer.from(wireBase64, "base64"));
  if (d.version !== TX_VERSION) throw new Error("This isn't the launch that was prepared. Start again.");
  const signers: string[] = d.signers;
  const iL = signers.indexOf(launcher), iM = signers.indexOf(mint);
  if (iL !== 0 || iM < 0) throw new Error("This isn't the launch that was prepared. Start again.");
  if (!verifySignature(mint, d.message, d.signatures[iM])) throw new Error("Your wallet changed the launch. Start again.");
  if (!verifySignature(launcher, d.message, d.signatures[iL])) throw new Error("Your wallet's signature didn't check out. Try again.");
  return { wire: wireBase64, signature: b58(d.signatures[0]) };
}

/** Why a dry run failed, in words the launcher can act on. */
export function launchError(sim: SimResult): string {
  const err = sim.err as { InstructionError?: [number, { Custom?: number } | string]; InsufficientFundsForRent?: unknown } | string;
  const text = `${JSON.stringify(err)} ${(sim.logs ?? []).join("\n")}`;
  const code = typeof err === "object" && Array.isArray(err?.InstructionError) && typeof err.InstructionError[1] === "object" ? err.InstructionError[1].Custom : undefined;
  if (typeof err === "object" && err?.InsufficientFundsForRent) return "Your wallet doesn't have enough SOL for the launch (a wallet must keep a little SOL after it pays).";
  if (/AccountNotFound/.test(text)) return "Your wallet is empty. Add some SOL to launch.";
  if (/InsufficientFundsForFee|InvalidAccountForFee/.test(text)) return "Your wallet can't pay the network fee.";
  if (/insufficient lamports|insufficient funds|Custom":1\}|ResultWithNegativeLamports/i.test(text)) return "Your wallet doesn't have enough SOL for this launch.";
  if (code === 6043) return "The name is too long for pump.fun.";
  if (code === 6044) return "The ticker is too long for pump.fun.";
  if (code === 6045) return "The coin's link is too long for pump.fun.";
  if (code === 6046) return "pump.fun has coin creation switched off right now.";
  if (code === 6002) return "The first buy's price moved. Try again.";
  if (/already in use/i.test(text)) return "That coin address is taken. Try again.";
  if (/ComputationalBudgetExceeded|exceeded CUs/i.test(text)) return "The launch needs more compute than a transaction can have.";
  if (/MaxLoadedAccountsDataSizeExceeded/.test(text)) return "The launch loads more data than a transaction can.";
  const step = typeof err === "object" && Array.isArray(err?.InstructionError) ? ` (step ${err.InstructionError[0] + 1})` : "";
  return `pump.fun refused the launch in a test run${step}. Nothing was sent.`;
}
