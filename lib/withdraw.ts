// Moving SOL out of (or between) a user's own wallets. The server builds a plain SOL transfer, the
// user's wallet signs it in their browser, and the server sends it, but only after checking it is
// still exactly a plain transfer signed by the sender (so this can't be used to relay anything else
// through our RPC). The server never holds or sees a key.
import { ComputeBudgetProgram, PublicKey, SystemInstruction, SystemProgram, Transaction } from "@solana/web3.js";
import bs58 from "bs58";
import { rpc } from "./rpc";

const FEE_LAMPORTS = 5_000; // one signature
const PRIORITY_MICRO_LAMPORTS = 20_000;
const UNITS = 1_000;
const PRIORITY_LAMPORTS = Math.ceil((PRIORITY_MICRO_LAMPORTS * UNITS) / 1e6);

export const isAddress = (a: unknown): a is string => {
  if (typeof a !== "string" || !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(a)) return false;
  try {
    new PublicKey(a);
    return true;
  } catch {
    return false;
  }
};

/** Builds the transfer. `amount` "max" sends everything except the network fee. */
export async function buildTransfer(from: string, to: string, amount: number | "max") {
  if (from === to) throw new Error("That's the same wallet.");
  const balance = (await rpc<{ value: number }>("getBalance", [from, { commitment: "confirmed" }])).value;
  const fee = FEE_LAMPORTS + PRIORITY_LAMPORTS;
  const lamports = amount === "max" ? balance - fee : Math.round(amount * 1e9);
  if (!(lamports > 0)) throw new Error("There's no SOL to send.");
  if (lamports + fee > balance) throw new Error(`Not enough SOL: this wallet has ${(balance / 1e9).toLocaleString("en", { maximumFractionDigits: 6 })} SOL.`);
  // A wallet left with a little SOL must keep enough to stay open on Solana (rent); empty is fine.
  const left = balance - lamports - fee;
  if (left > 0 && left < 890_880) throw new Error("That would leave too little SOL behind for the wallet to stay open. Send a bit less, or send everything.");
  const toInfo = await rpc<{ value: { lamports: number } | null }>("getAccountInfo", [to, { encoding: "base64" }]);
  if (!toInfo.value && lamports < 890_880) throw new Error("A brand-new address needs at least 0.00089 SOL sent to it.");

  const { value } = await rpc<{ value: { blockhash: string; lastValidBlockHeight: number } }>("getLatestBlockhash", [{ commitment: "confirmed" }]);
  const tx = new Transaction({ feePayer: new PublicKey(from), blockhash: value.blockhash, lastValidBlockHeight: value.lastValidBlockHeight }).add(
    ComputeBudgetProgram.setComputeUnitLimit({ units: UNITS }),
    ComputeBudgetProgram.setComputeUnitPrice({ microLamports: PRIORITY_MICRO_LAMPORTS }),
    SystemProgram.transfer({ fromPubkey: new PublicKey(from), toPubkey: new PublicKey(to), lamports }),
  );
  return {
    wire: tx.serialize({ requireAllSignatures: false, verifySignatures: false }).toString("base64"),
    lamports,
    fee,
    lastValid: value.lastValidBlockHeight,
  };
}

/** Checks a signed transfer and returns its signature, or throws. */
export function checkTransfer(wireBase64: string): { signature: string; from: string; to: string; lamports: number } {
  let tx: Transaction;
  try {
    tx = Transaction.from(Buffer.from(wireBase64, "base64"));
  } catch {
    throw new Error("That isn't a transfer made here.");
  }
  const transfers = tx.instructions.filter((ix) => ix.programId.equals(SystemProgram.programId));
  const others = tx.instructions.filter((ix) => !ix.programId.equals(SystemProgram.programId) && !ix.programId.equals(ComputeBudgetProgram.programId));
  if (transfers.length !== 1 || others.length || tx.instructions.length > 3) throw new Error("That isn't a plain SOL transfer.");
  let t: ReturnType<typeof SystemInstruction.decodeTransfer>;
  try {
    if (SystemInstruction.decodeInstructionType(transfers[0]) !== "Transfer") throw new Error();
    t = SystemInstruction.decodeTransfer(transfers[0]);
  } catch {
    throw new Error("That isn't a plain SOL transfer.");
  }
  if (!tx.feePayer?.equals(t.fromPubkey) || tx.signatures.length !== 1 || !tx.verifySignatures()) throw new Error("The transfer isn't signed by the sending wallet.");
  return { signature: bs58.encode(tx.signature!), from: t.fromPubkey.toBase58(), to: t.toPubkey.toBase58(), lamports: Number(t.lamports) };
}
