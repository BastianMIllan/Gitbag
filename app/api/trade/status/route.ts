import { rpc } from "@/lib/rpc";

// GET ?sig=: whether a trade landed. → { state: "pending" | "ok" | "failed", error? }
export const runtime = "nodejs";

export async function GET(req: Request) {
  const sig = new URL(req.url).searchParams.get("sig") ?? "";
  if (!/^[1-9A-HJ-NP-Za-km-z]{64,90}$/.test(sig)) return Response.json({ error: "Bad request" }, { status: 400 });
  try {
    const r = await rpc<{ value: ({ err: unknown; confirmationStatus?: string } | null)[] }>("getSignatureStatuses", [[sig]]);
    const s = r.value[0];
    if (!s || s.confirmationStatus === "processed") return Response.json({ state: "pending" }, { headers: { "Cache-Control": "no-store" } });
    if (s.err) {
      const t = JSON.stringify(s.err);
      const why = /6002|6003|6004|6040|Custom":60(0[2-4]|40)/.test(t) ? "The price moved too much, so the trade was refused. Nothing was bought or sold." : "The trade failed on Solana. Only the network fee was spent.";
      return Response.json({ state: "failed", error: why });
    }
    return Response.json({ state: "ok" });
  } catch {
    return Response.json({ state: "pending" });
  }
}
