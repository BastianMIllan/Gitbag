// A server-side stamp on each prepared launch, so /api/launch/send only relays launches this server
// built (not any transaction someone wants pushed through our RPC). Keyed by a server secret that never
// leaves the server.
import { createHmac, createHash, timingSafeEqual } from "node:crypto";

function key(): Buffer {
  const secret = process.env.LAUNCH_SECRET || process.env.GITHUB_TOKEN || process.env.SOLANA_RPC_URL || "claim-radar-dev";
  return createHash("sha256").update(`claim-radar:launch:${secret}`).digest();
}

/** Stamp over the launch's message bytes and what it's for. */
export function seal(message: Buffer, mint: string, launcher: string): string {
  return createHmac("sha256", key()).update(message).update(`|${mint}|${launcher}`).digest("base64url");
}

export function sealOk(stamp: string, message: Buffer, mint: string, launcher: string): boolean {
  const want = Buffer.from(seal(message, mint, launcher));
  const got = Buffer.from(String(stamp));
  return got.length === want.length && timingSafeEqual(got, want);
}
