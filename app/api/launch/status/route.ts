import { rpc } from "@/lib/rpc";

// GET ?sig=&lastValid=: where a sent launch stands. "pending" until it's confirmed, failed, or its
// blockhash has surely expired (checked against the finalized block height, then once more).
export const runtime = "nodejs";

type Status = { confirmationStatus?: string; err: unknown } | null;

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const sig = q.get("sig") ?? "";
  const lastValid = Number(q.get("lastValid"));
  if (!/^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(sig) || !Number.isFinite(lastValid)) return Response.json({ error: "Bad request" }, { status: 400 });
  const headers = { "Cache-Control": "no-store" };
  try {
    const look = async () => (await rpc<{ value: Status[] }>("getSignatureStatuses", [[sig], { searchTransactionHistory: true }])).value[0];
    let s = await look();
    if (!s) {
      const height = await rpc<number>("getBlockHeight", [{ commitment: "finalized" }]);
      if (height <= lastValid) return Response.json({ status: "pending" }, { headers });
      s = await look();
      if (!s) return Response.json({ status: "expired" }, { headers });
    }
    if (!["confirmed", "finalized"].includes(s.confirmationStatus ?? "")) return Response.json({ status: "pending" }, { headers });
    return Response.json(s.err ? { status: "failed" } : { status: "confirmed" }, { headers });
  } catch {
    return Response.json({ status: "pending" }, { headers });
  }
}
