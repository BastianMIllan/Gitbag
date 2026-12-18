import { rpc } from "@/lib/rpc";
import { checkSigned } from "@/lib/launch/build";
import { decodeTx } from "@/lib/launch/tx";
import { sealOk } from "@/lib/launch/seal";
import { hasRedis, redisPipeline } from "@/lib/redis";

// POST { wire, launcher, mint, stamp }: the launch as the launcher's wallet signed it. Checks it is the
// very launch this server prepared, records it, then sends it exactly once (never resent: a rebuilt
// launch would be a second coin). The answer says whether it was sent, refused, or may have landed.
export const runtime = "nodejs";

export async function POST(req: Request) {
  let body: { wire?: unknown; launcher?: unknown; mint?: unknown; stamp?: unknown };
  try {
    body = JSON.parse((await req.text()).slice(0, 12_000));
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const { wire, launcher, mint, stamp } = body;
  if (typeof wire !== "string" || typeof launcher !== "string" || typeof mint !== "string" || typeof stamp !== "string") {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  let signature: string;
  try {
    const d = decodeTx(Buffer.from(wire, "base64"));
    if (!sealOk(stamp, d.message, mint, launcher)) throw new Error("This isn't a launch prepared here. Start again.");
    signature = checkSigned(wire, launcher, mint).signature;
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "The launch didn't check out." }, { status: 400 });
  }

  // Record it before sending, so a launch that lands is never lost track of.
  if (hasRedis) {
    try {
      await redisPipeline([["LPUSH", "launches:v1", JSON.stringify({ signature, mint, launcher, at: Date.now() })], ["LTRIM", "launches:v1", 0, 4999]]);
    } catch {
      return Response.json({ error: "The launch couldn't be recorded, so it wasn't sent. Try again." }, { status: 503 });
    }
  }

  try {
    await rpc<string>("sendTransaction", [wire, { encoding: "base64", preflightCommitment: "confirmed", maxRetries: 5 }]);
    return Response.json({ status: "sent", signature, mint });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "";
    // A preflight refusal means nothing happened; anything else may still land.
    if (/simulation failed|Transaction simulation|insufficient|custom program error|AccountNotFound/i.test(msg)) {
      return Response.json({ status: "rejected", error: "Solana refused the launch, so nothing happened and nothing was spent. Check your SOL and try again." }, { status: 400 });
    }
    return Response.json({ status: "uncertain", signature, mint });
  }
}
