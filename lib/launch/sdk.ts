// pump.fun's official SDK and the Solana libraries it takes inputs in. Only its instruction builders,
// account decoders and price math are used; transactions are laid out and signed by ./tx (TwoDegens'
// encoder), because web3.js 1.x can't build the v1 transactions a launch needs.
// The SDK, web3.js, spl-token and bn.js are server-external packages (next.config), so they load as the
// single deduped copies in node_modules and the SDK's instanceof checks pass.
// CommonJS builds on purpose: the SDK's ESM build imports `BN` from @coral-xyz/anchor's CommonJS entry,
// which Node's ESM loader can't see, so `import` fails at load time.
/* eslint-disable @typescript-eslint/no-require-imports */
const sdk = require("@pump-fun/pump-sdk") as typeof import("@pump-fun/pump-sdk");
const web3 = require("@solana/web3.js") as typeof import("@solana/web3.js");
const spl = require("@solana/spl-token") as typeof import("@solana/spl-token");
const BN = require("bn.js") as typeof import("bn.js");
type PublicKey = import("@solana/web3.js").PublicKey;
type TransactionInstruction = import("@solana/web3.js").TransactionInstruction;

export { sdk, web3, spl, BN };

export const pk = (a: string | PublicKey) => (typeof a === "string" ? new web3.PublicKey(a) : a);
const str = (k: string | PublicKey) => (typeof k === "string" ? k : k.toBase58());

export type PlainIx = { programId: string; keys: { pubkey: string; isSigner: boolean; isWritable: boolean }[]; data: Buffer };

/** An SDK instruction in the shape ./tx builds transactions from. */
export const plain = (ix: TransactionInstruction): PlainIx => ({
  programId: str(ix.programId),
  keys: ix.keys.map((k) => ({ pubkey: str(k.pubkey), isSigner: k.isSigner, isWritable: k.isWritable })),
  data: Buffer.from(ix.data),
});
