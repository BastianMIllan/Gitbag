import { isAddress } from "@/lib/withdraw";
import { rpc } from "@/lib/rpc";
import { checkSignedTrade } from "@/lib/trade/pump-trade";
import { allowTrade } from "@/lib/trade/limit";

// POST { wire, stamp, mint, wallet }: the trade as the wallet signed it. Sent only if it's exactly a
// trade this server prepared (so our RPC can't be used to relay anything else).
export const runtime = "nodejs";

export async function POST(req: Request) {
  let b: { wire?: unknown; stamp?: unknown; mint?: unknown; wallet?: unknown };
  try {
    b = JSON.parse((await req.text()).slice(0, 8000));
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const { wire, stamp, mint, wallet } = b;
  if (typeof wire !== "string" || typeof stamp !== "string" || !isAddress(mint) || !isAddress(wallet)) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  if (!allowTrade(req, "send")) return Response.json({ error: "Slow down a little." }, { status: 429 });
  let signature: string;
  try {
    signature = checkSignedTrade(wire, stamp, mint, wallet);
  } catch (e) {
    return Response.json({ error: e instanceof Error ? e.message : "The trade didn't check out." }, { status: 400 });
  }
  try {
    await rpc<string>("sendTransaction", [wire, { encoding: "base64", skipPreflight: true, maxRetries: 5 }]);
    return Response.json({ status: "sent", signature });
  } catch {
    return Response.json({ status: "uncertain", signature });
  }
}
