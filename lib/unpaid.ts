import { PublicKey } from "@solana/web3.js";
import { rpc } from "./rpc";
import { PUMP_FEES_PROGRAM, PUMP_PROGRAM, WSOL_MINT } from "./pump";

/*
 * Fees a coin has earned but not yet paid out to its shareholders' vaults. They wait in the coin's own
 * creator vault: a SOL account while on the bonding curve, a wrapped-SOL token account on pump.fun's AMM
 * once the coin graduates. A dev's real pot is their vault plus their share of these.
 */
const PUMP = new PublicKey(PUMP_PROGRAM);
const PUMP_AMM = new PublicKey("pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA");
const TOKEN_PROGRAM = new PublicKey("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA");
const ATA_PROGRAM = new PublicKey("ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL");
const WSOL = new PublicKey(WSOL_MINT);
const RENT_EMPTY = 890_880; // what an empty SOL account must keep

function vaultsFor(mint: string) {
  const cfg = PublicKey.findProgramAddressSync([Buffer.from("sharing-config"), new PublicKey(mint).toBuffer()], PUMP_FEES_PROGRAM)[0];
  const curve = PublicKey.findProgramAddressSync([Buffer.from("creator-vault"), cfg.toBuffer()], PUMP)[0].toBase58();
  const auth = PublicKey.findProgramAddressSync([Buffer.from("creator_vault"), cfg.toBuffer()], PUMP_AMM)[0];
  const amm = PublicKey.findProgramAddressSync([auth.toBuffer(), TOKEN_PROGRAM.toBuffer(), WSOL.toBuffer()], ATA_PROGRAM)[0].toBase58();
  return { curve, amm };
}

/** Each coin's unpaid fees in SOL (the whole amount, before splitting among shareholders). Missing = couldn't read. */
export async function unpaidFees(mints: string[]): Promise<Map<string, number>> {
  const list = [...new Set(mints)];
  const v = list.map(vaultsFor);
  const out = new Map<string, number>();
  const CHUNK = 100; // getMultipleAccounts takes at most 100 addresses
  const jobs: Promise<void>[] = [];
  for (let i = 0; i < list.length; i += CHUNK) {
    const part = list.slice(i, i + CHUNK);
    const vs = v.slice(i, i + CHUNK);
    jobs.push(
      Promise.all([
        rpc<{ value: ({ lamports: number } | null)[] }>("getMultipleAccounts", [vs.map((x) => x.curve), { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]),
        // A token account's amount is the 8 bytes at offset 64.
        rpc<{ value: ({ data: [string, string] } | null)[] }>("getMultipleAccounts", [vs.map((x) => x.amm), { encoding: "base64", dataSlice: { offset: 64, length: 8 } }]),
      ])
        .then(([curve, amm]) => {
          part.forEach((mint, j) => {
            const held = Math.max(0, (curve.value[j]?.lamports ?? 0) - RENT_EMPTY);
            const a = amm.value[j];
            const pooled = a ? Number(Buffer.from(a.data[0], "base64").readBigUInt64LE(0)) : 0;
            out.set(mint, (held + pooled) / 1e9);
          });
        })
        .catch(() => {}),
    );
  }
  await Promise.all(jobs);
  return out;
}
