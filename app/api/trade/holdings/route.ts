import { isAddress } from "@/lib/withdraw";
import { rpc } from "@/lib/rpc";
import { allowTrade } from "@/lib/trade/limit";

// GET ?a=addr1,addr2&mint= → { [address]: { sol, amount (raw coin units, string), uiAmount } }
export const runtime = "nodejs";

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const mint = q.get("mint");
  const list = [...new Set((q.get("a") ?? "").split(",").map((s) => s.trim()).filter(isAddress))].slice(0, 10);
  if (!isAddress(mint) || !list.length) return Response.json({ error: "Bad request" }, { status: 400 });
  if (!allowTrade(req, "holdings", 120)) return Response.json({ error: "Slow down a little." }, { status: 429 });
  try {
    const sols = await rpc<{ value: ({ lamports: number } | null)[] }>("getMultipleAccounts", [list, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
    const out: Record<string, { sol: number; amount: string; uiAmount: number }> = {};
    await Promise.all(list.map(async (a, i) => {
      let amount = 0n, ui = 0;
      const r = await rpc<{ value: { account: { data: { parsed: { info: { tokenAmount: { amount: string; uiAmount: number | null } } } } } }[] }>(
        "getTokenAccountsByOwner", [a, { mint }, { encoding: "jsonParsed", commitment: "confirmed" }],
      ).catch(() => null);
      for (const t of r?.value ?? []) {
        amount += BigInt(t.account.data.parsed.info.tokenAmount.amount);
        ui += t.account.data.parsed.info.tokenAmount.uiAmount ?? 0;
      }
      out[a] = { sol: (sols.value[i]?.lamports ?? 0) / 1e9, amount: amount.toString(), uiAmount: ui };
    }));
    return Response.json(out, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ error: "Solana is busy right now." }, { status: 503 });
  }
}
