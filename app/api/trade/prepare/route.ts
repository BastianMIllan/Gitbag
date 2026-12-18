import { isAddress } from "@/lib/withdraw";
import { prepareTrade } from "@/lib/trade/pump-trade";
import { allowTrade, publicError } from "@/lib/trade/limit";

// POST { mint, side, amount, wallet }: the trade as a transaction for the wallet to sign, dry-run first.
export const runtime = "nodejs";

export async function POST(req: Request) {
  let b: { mint?: unknown; side?: unknown; amount?: unknown; wallet?: unknown };
  try {
    b = JSON.parse((await req.text()).slice(0, 2000));
  } catch {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  const { mint, side, amount, wallet } = b;
  if (!isAddress(mint) || !isAddress(wallet) || (side !== "buy" && side !== "sell") || typeof amount !== "string" || !/^\d{1,20}$/.test(amount) || BigInt(amount) <= 0n) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  if (!allowTrade(req, "prepare")) return Response.json({ error: "Slow down a little." }, { status: 429 });
  try {
    return Response.json(await prepareTrade(mint, side, BigInt(amount), wallet), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: publicError(e, "The trade couldn't be prepared. Try again.") }, { status: 400 });
  }
}
