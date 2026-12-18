import { isAddress } from "@/lib/withdraw";
import { rpc } from "@/lib/rpc";

// The top bar's wallet chip: GET ?a=addr1,addr2 (up to 10) → { sol: { [address]: SOL } }.
export async function GET(req: Request) {
  const list = [...new Set((new URL(req.url).searchParams.get("a") ?? "").split(",").map((s) => s.trim()).filter(isAddress))].slice(0, 10);
  if (!list.length) return Response.json({ sol: {} });
  try {
    const r = await rpc<{ value: ({ lamports: number } | null)[] }>("getMultipleAccounts", [list, { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]);
    const sol: Record<string, number> = {};
    list.forEach((a, i) => { sol[a] = (r.value[i]?.lamports ?? 0) / 1e9; });
    return Response.json({ sol }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return Response.json({ sol: null }, { status: 503 });
  }
}
