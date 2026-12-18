import { allowPost } from "@/lib/chat";
import { buildTransfer, checkTransfer, isAddress } from "@/lib/withdraw";
import { rpc } from "@/lib/rpc";

// POST { from, to, amount } (amount in SOL, or "max"): a SOL transfer for the user's wallet to sign.
// POST { wire } : the signed transfer, checked and sent once.
export const runtime = "nodejs";

export async function POST(req: Request) {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  let body: { from?: unknown; to?: unknown; amount?: unknown; wire?: unknown };
  try {
    body = JSON.parse((await req.text()).slice(0, 4000));
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  if (!allowPost(`withdraw:${typeof body.wire === "string" ? "send" : "build"}:${ip}`)) {
    return Response.json({ error: "Slow down a little and try again." }, { status: 429 });
  }
  try {
    if (typeof body.wire === "string") {
      const t = checkTransfer(body.wire);
      try {
        await rpc<string>("sendTransaction", [body.wire, { encoding: "base64", preflightCommitment: "confirmed", maxRetries: 5 }]);
      } catch (e) {
        const msg = e instanceof Error ? e.message : "";
        if (/simulation failed|insufficient|AccountNotFound|blockhash not found/i.test(msg)) {
          return Response.json({ error: "Solana refused the transfer, so nothing was sent. Try again." }, { status: 400 });
        }
        return Response.json({ status: "uncertain", signature: t.signature });
      }
      return Response.json({ status: "sent", signature: t.signature });
    }
    const { from, to, amount } = body;
    if (!isAddress(from)) throw new Error("Pick a wallet to send from.");
    if (!isAddress(to)) throw new Error("That isn't a Solana address.");
    const amt = amount === "max" ? "max" : Number(amount);
    if (amt !== "max" && (!Number.isFinite(amt) || amt <= 0)) throw new Error("Enter an amount of SOL.");
    return Response.json(await buildTransfer(from, to, amt), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    const msg = e instanceof Error ? e.message : "The transfer couldn't be made.";
    return Response.json({ error: /^RPC /.test(msg) ? "Solana is busy right now. Try again in a moment." : msg }, { status: 400 });
  }
}
