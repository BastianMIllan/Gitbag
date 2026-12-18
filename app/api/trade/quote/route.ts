import { isAddress } from "@/lib/withdraw";
import { quoteTrade } from "@/lib/trade/pump-trade";
import { allowTrade, publicError } from "@/lib/trade/limit";

// GET ?mint=&side=buy|sell&amount= (buy: lamports to spend, fee included; sell: token units): a price.
export const runtime = "nodejs";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const mint = q.get("mint"), side = q.get("side"), amount = q.get("amount") ?? "";
  if (!isAddress(mint) || (side !== "buy" && side !== "sell") || !/^\d{1,20}$/.test(amount) || BigInt(amount) <= 0n) {
    return Response.json({ error: "Bad request" }, { status: 400 });
  }
  if (!allowTrade(req, "quote", 120)) return Response.json({ error: "Slow down a little." }, { status: 429 });
  try {
    return Response.json(await quoteTrade(mint, side, BigInt(amount)), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return Response.json({ error: publicError(e, "No price right now.") }, { status: 400 });
  }
}
