import { topHolders } from "@/lib/holders";
import { isMint } from "@/lib/logo";

// GET ?mint=<address>: the coin's biggest holders.
export async function GET(req: Request) {
  const mint = new URL(req.url).searchParams.get("mint") ?? "";
  if (!isMint(mint)) return Response.json({ error: "Bad coin address" }, { status: 400 });
  try {
    const holders = await topHolders(mint);
    return Response.json({ holders }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=120" } });
  } catch {
    return Response.json({ error: "Holders couldn't load" }, { status: 502 });
  }
}
