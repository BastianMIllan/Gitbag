// Trading pump.fun coins straight on pump.fun's own programs, with no aggregator in between:
//   - a coin still on its bonding curve trades on the pump program,
//   - a graduated coin trades on its PumpSwap pool.
// Every trade carries GitBag's 1% as a plain SOL transfer to the fee wallet inside the same
// transaction, so the fee and the trade land together or not at all. Nothing needs an API key.
//
// The server builds and dry-runs the transaction (the RPC URL is secret), the visitor's wallet signs it
// in the browser, and the server sends it after checking it is the very transaction it built.
import { sdk, web3, BN, pk } from "@/lib/launch/sdk";
import { rpc, rpcUrl } from "@/lib/rpc";
import { LAUNCH_FEE_WALLET } from "@/lib/launch/config";
import { seal, sealOk } from "@/lib/launch/seal";
import { createPublicKey, verify } from "node:crypto";
import bs58 from "bs58";
/* eslint-disable @typescript-eslint/no-require-imports */
const amm = require("@pump-fun/pump-sdk/swap") as typeof import("@pump-fun/pump-sdk/swap");

type PublicKey = import("@solana/web3.js").PublicKey;
type TransactionInstruction = import("@solana/web3.js").TransactionInstruction;
type BNt = import("bn.js");

/** GitBag's cut of every trade, in basis points (1%). */
export const TRADE_FEE_BPS = 100;
export const TRADE_FEE_WALLET = LAUNCH_FEE_WALLET;
const SLIPPAGE_PCT = 10; // memecoins move fast; the quote shown is what's expected, this is the worst case
const MICRO_LAMPORTS = 300_000; // priority fee, so trades land in busy blocks
const PROBE_UNITS = 400_000;

let conn: import("@solana/web3.js").Connection | null = null;
const connection = () => (conn ??= new web3.Connection(rpcUrl(), "confirmed"));
let curveSdk: InstanceType<typeof sdk.OnlinePumpSdk> | null = null;
let poolSdk: InstanceType<typeof amm.OnlinePumpAmmSdk> | null = null;
const online = () => (curveSdk ??= new sdk.OnlinePumpSdk(connection()));
const onlineAmm = () => (poolSdk ??= new amm.OnlinePumpAmmSdk(connection()));

// pump's Global and FeeConfig change rarely: read them at most once a minute.
let pumpCfg: { at: number; global: Awaited<ReturnType<InstanceType<typeof sdk.OnlinePumpSdk>["fetchGlobal"]>>; feeConfig: Awaited<ReturnType<InstanceType<typeof sdk.OnlinePumpSdk>["fetchFeeConfig"]>> } | null = null;
async function pumpConfig() {
  if (pumpCfg && Date.now() - pumpCfg.at < 60_000) return pumpCfg;
  const [global, feeConfig] = await Promise.all([online().fetchGlobal(), online().fetchFeeConfig()]);
  return (pumpCfg = { at: Date.now(), global, feeConfig });
}

export type Side = "buy" | "sell";
export type Venue = "curve" | "pool";

export type Quote = {
  venue: Venue;
  side: Side;
  /** buy: lamports the wallet spends in all (fee included); sell: token units sold. */
  amountIn: string;
  /** buy: token units expected; sell: lamports the wallet gets after our fee. */
  amountOut: string;
  /** Our 1%, in lamports. */
  feeLamports: string;
  decimals: number;
};

const RENT_EXEMPT_MINIMUM = 890_880;

// Solana refuses a transfer that leaves a brand-new (empty) account below rent: until the fee wallet
// holds some SOL, a fee smaller than that is skipped rather than failing the trade.
let feeWalletAt = 0, feeWalletLamports = 0;
async function feeWalletFunded(): Promise<boolean> {
  if (feeWalletLamports >= RENT_EXEMPT_MINIMUM) return true;
  if (Date.now() - feeWalletAt > 30_000) {
    feeWalletAt = Date.now();
    feeWalletLamports = (await rpc<{ value: number }>("getBalance", [TRADE_FEE_WALLET, { commitment: "confirmed" }]).catch(() => ({ value: 0 }))).value;
  }
  return feeWalletLamports >= RENT_EXEMPT_MINIMUM;
}

const fee = (lamports: BNt) => lamports.muln(TRADE_FEE_BPS).divn(10_000);
const feeTransfer = (user: PublicKey, lamports: BNt) =>
  web3.SystemProgram.transfer({ fromPubkey: user, toPubkey: pk(TRADE_FEE_WALLET), lamports: BigInt(lamports.toString()) });

/** Where a coin trades right now, its token program and decimals. */
async function locate(mint: PublicKey) {
  const curveKey = sdk.bondingCurvePda(mint);
  const res = await rpc<{ value: ({ owner: string; data: [string, string] } | null)[] }>("getMultipleAccounts", [
    [mint.toBase58(), curveKey.toBase58()], { encoding: "base64" },
  ]);
  const [mintAcc, curveAcc] = res.value;
  if (!mintAcc) throw new Error("This coin doesn't exist on Solana.");
  const tokenProgram = pk(mintAcc.owner);
  const decimals = Buffer.from(mintAcc.data[0], "base64")[44] ?? 6;
  let venue: Venue = "pool";
  if (curveAcc) {
    const curve = sdk.PUMP_SDK.decodeBondingCurveNullable({ data: Buffer.from(curveAcc.data[0], "base64"), owner: pk(curveAcc.owner), lamports: 0, executable: false } as never);
    if (curve && !curve.complete) {
      const q = (curve as { quoteMint?: PublicKey }).quoteMint;
      if (q && !q.equals(web3.PublicKey.default) && !sdk.isSolLikeQuoteMint(q)) {
        throw new Error("This coin is priced in another token, which GitBag can't trade yet.");
      }
      venue = "curve";
    }
  }
  return { venue, tokenProgram, decimals };
}

type Built = { quote: Quote; instructions: TransactionInstruction[] };

async function build(mintStr: string, side: Side, amount: bigint, userStr: string | null): Promise<Built> {
  const mint = pk(mintStr);
  // Quotes without a wallet are priced as some address that holds nothing.
  const user = userStr ? pk(userStr) : pk(TRADE_FEE_WALLET);
  const { venue, tokenProgram, decimals } = await locate(mint);
  const amt = new BN(amount.toString());
  const funded = await feeWalletFunded();
  // The 1%, or nothing when it's too small for an unfunded fee wallet to receive.
  const cut = (lamports: BNt) => { const f = fee(lamports); return f.isZero() || (!funded && f.ltn(RENT_EXEMPT_MINIMUM)) ? new BN(0) : f; };
  const ixs: TransactionInstruction[] = [];
  let out: BNt, feeLamports: BNt;

  if (venue === "curve") {
    const { global, feeConfig } = await pumpConfig();
    if (side === "buy") {
      feeLamports = cut(amt);
      const spend = amt.sub(feeLamports);
      const st = await online().fetchBuyState(mint, user, tokenProgram);
      out = sdk.getBuyTokenAmountFromSolAmount({
        global, feeConfig, mintSupply: st.bondingCurve.tokenTotalSupply, bondingCurve: st.bondingCurve, amount: spend,
      } as Parameters<typeof sdk.getBuyTokenAmountFromSolAmount>[0]);
      if (out.isZero()) throw new Error("That buy is too small.");
      // The curve may take up to SLIPPAGE more than `spend`; that's the price-moved-against-you case.
      ixs.push(...await sdk.PUMP_SDK.buyInstructions({
        global, bondingCurveAccountInfo: st.bondingCurveAccountInfo, bondingCurve: st.bondingCurve,
        associatedUserAccountInfo: st.associatedUserAccountInfo, mint, user,
        amount: out, solAmount: spend, slippage: SLIPPAGE_PCT, tokenProgram,
      }));
      if (!feeLamports.isZero()) ixs.unshift(feeTransfer(user, feeLamports));
    } else {
      const st = await online().fetchSellState(mint, user, tokenProgram);
      const gross = sdk.getSellSolAmountFromTokenAmount({
        global, feeConfig, mintSupply: st.bondingCurve.tokenTotalSupply, bondingCurve: st.bondingCurve, amount: amt,
      } as Parameters<typeof sdk.getSellSolAmountFromTokenAmount>[0]);
      feeLamports = cut(gross);
      out = gross.sub(feeLamports);
      ixs.push(...await sdk.PUMP_SDK.sellInstructions({
        global, bondingCurveAccountInfo: st.bondingCurveAccountInfo, bondingCurve: st.bondingCurve,
        mint, user, amount: amt, solAmount: gross, slippage: SLIPPAGE_PCT, tokenProgram,
        mayhemMode: Boolean((st.bondingCurve as { isMayhemMode?: boolean }).isMayhemMode),
      }));
      if (!feeLamports.isZero()) ixs.push(feeTransfer(user, feeLamports));
    }
  } else {
    const poolKey = amm.canonicalPumpPoolPda(mint);
    let st;
    try {
      st = await onlineAmm().swapSolanaState(poolKey, user);
    } catch {
      throw new Error("This coin has no PumpSwap pool to trade on right now.");
    }
    if (!sdk.isSolLikeQuoteMint(st.pool.quoteMint)) throw new Error("This coin is priced in another token, which GitBag can't trade yet.");
    const common = {
      slippage: SLIPPAGE_PCT, baseReserve: st.poolBaseAmount, quoteReserve: st.poolQuoteAmount,
      globalConfig: st.globalConfig, baseMintAccount: st.baseMintAccount, baseMint: st.baseMint,
      coinCreator: st.pool.coinCreator, creator: st.pool.creator, feeConfig: st.feeConfig,
      quoteMint: st.pool.quoteMint, isMayhemMode: st.pool.isMayhemMode,
      creatorFeeBps: (st.pool as { creatorFeeBps?: InstanceType<typeof BN> }).creatorFeeBps,
      quoteTransferFee: st.quoteTransferFee,
    };
    if (side === "buy") {
      feeLamports = cut(amt);
      const spend = amt.sub(feeLamports);
      out = amm.buyQuoteInput({ ...common, quote: spend }).base;
      if (out.isZero()) throw new Error("That buy is too small.");
      if (!feeLamports.isZero()) ixs.push(feeTransfer(user, feeLamports));
      ixs.push(...await amm.PUMP_AMM_SDK.buyQuoteInput(st, spend, SLIPPAGE_PCT));
    } else {
      const gross = amm.sellBaseInput({ ...common, base: amt }).uiQuote;
      feeLamports = cut(gross);
      out = gross.sub(feeLamports);
      ixs.push(...await amm.PUMP_AMM_SDK.sellBaseInput(st, amt, SLIPPAGE_PCT));
      if (!feeLamports.isZero()) ixs.push(feeTransfer(user, feeLamports));
    }
  }

  return {
    quote: { venue, side, amountIn: amount.toString(), amountOut: out.toString(), feeLamports: feeLamports.toString(), decimals },
    instructions: ixs,
  };
}

/** A price for the trade, without a wallet. */
export async function quoteTrade(mint: string, side: Side, amount: bigint): Promise<Quote> {
  return (await build(mint, side, amount, null)).quote;
}

export type PreparedTrade = { quote: Quote; wire: string; stamp: string; lastValid: number };

/** The trade as an unsigned transaction for `wallet` to sign, after a dry run on the current chain. */
export async function prepareTrade(mint: string, side: Side, amount: bigint, wallet: string): Promise<PreparedTrade> {
  const { quote, instructions } = await build(mint, side, amount, wallet);
  const latest = (await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }])).value;
  const compile = (units: number) => {
    const msg = new web3.TransactionMessage({
      payerKey: pk(wallet),
      recentBlockhash: latest.blockhash,
      instructions: [
        web3.ComputeBudgetProgram.setComputeUnitLimit({ units }),
        web3.ComputeBudgetProgram.setComputeUnitPrice({ microLamports: MICRO_LAMPORTS }),
        ...instructions,
      ],
    }).compileToV0Message();
    return new web3.VersionedTransaction(msg);
  };
  const probe = compile(PROBE_UNITS);
  const sim = (await rpc<{ value: { err: unknown; logs?: string[]; unitsConsumed?: number } }>("simulateTransaction", [
    Buffer.from(probe.serialize()).toString("base64"),
    { encoding: "base64", commitment: "confirmed", sigVerify: false, replaceRecentBlockhash: false },
  ])).value;
  if (sim.err) throw new Error(tradeError(sim, side));
  const tx = compile(Math.min(PROBE_UNITS, Math.ceil((sim.unitsConsumed || PROBE_UNITS) * 1.2) + 5_000));
  const bytes = tx.serialize();
  if (bytes.length > 1232) throw new Error("This trade came out too big for one transaction.");
  const stamp = seal(Buffer.from(tx.message.serialize()), `trade:${mint}`, wallet);
  return { quote, wire: Buffer.from(bytes).toString("base64"), stamp, lastValid: latest.lastValidBlockHeight };
}

/** Why a dry run failed, in words a trader can act on. */
function tradeError(sim: { err: unknown; logs?: string[] }, side: Side): string {
  const text = `${JSON.stringify(sim.err)} ${(sim.logs ?? []).join("\n")}`;
  if (/AccountNotFound/.test(text)) return "Your wallet is empty. Add some SOL to trade.";
  if (/InsufficientFundsForFee|InvalidAccountForFee/.test(text)) return "Your wallet can't pay the network fee.";
  if (/InsufficientFundsForRent/.test(text)) return "Your wallet must keep a little SOL after the trade. Try a bit less.";
  if (/insufficient lamports|insufficient funds|ResultWithNegativeLamports/i.test(text)) {
    return side === "buy" ? "Not enough SOL for this buy (keep about 0.01 SOL for fees)." : "Not enough SOL to pay the network fee.";
  }
  if (/slippage|TooMuchSolRequired|TooLittleSolReceived|ExceededSlippage|6002|6003|6004|6040/i.test(text)) return "The price moved too much. Try again.";
  if (/BondingCurveComplete|6005/.test(text)) return "This coin just graduated. Try again in a moment.";
  if (/insufficient funds|0x1\b/.test(text)) return side === "sell" ? "You don't have that many coins." : "Not enough SOL for this trade.";
  return "pump.fun refused the trade in a test run, so nothing was sent.";
}

/**
 * Checks a signed trade is exactly a transaction this server built for this wallet and coin (the
 * stamp is a server-keyed HMAC over its message, so the fee transfer can't have been taken out) and
 * that the wallet's signature is valid. Returns the trade's signature.
 */
export function checkSignedTrade(signedWire: string, stamp: string, mint: string, wallet: string): string {
  let signed;
  try {
    signed = web3.VersionedTransaction.deserialize(Buffer.from(signedWire, "base64"));
  } catch {
    throw new Error("That isn't a trade. Try again.");
  }
  const message = Buffer.from(signed.message.serialize());
  if (!sealOk(stamp, message, `trade:${mint}`, wallet)) throw new Error("This isn't a trade prepared here. Try again.");
  if (!signed.message.staticAccountKeys[0]?.equals(pk(wallet))) throw new Error("This trade is for another wallet.");
  const sig = signed.signatures[0];
  if (!sig || sig.every((x) => x === 0)) throw new Error("Your wallet didn't sign the trade.");
  const spki = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), pk(wallet).toBuffer()]);
  if (!verify(null, message, createPublicKey({ key: spki, format: "der", type: "spki" }), Buffer.from(sig))) {
    throw new Error("Your wallet's signature didn't check out. Try again.");
  }
  return bs58.encode(sig);
}
