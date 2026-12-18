import { walletPortfolio, HISTORY_TXS, type WalletPortfolio } from "@/lib/portfolio";
import { solPriceUsd } from "@/lib/enrich";

// GET ?wallets=a,b,c (up to 10): each wallet's SOL, coins, trades and profit, plus the SOL price.
export const runtime = "nodejs";
export const maxDuration = 60;

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const cache = new Map<string, { at: number; v: WalletPortfolio }>();
const FRESH_MS = 15_000;

export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const list = (params.get("wallets") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const wallets = [...new Set(list)].slice(0, 10);
  if (!wallets.length || wallets.some((w) => !ADDRESS.test(w))) return Response.json({ error: "Bad wallets" }, { status: 400 });
  const out = await Promise.all(
    wallets.map(async (w) => {
      const hit = cache.get(w);
      if (hit && Date.now() - hit.at < FRESH_MS) return hit.v;
      try {
        const v = await walletPortfolio(w);
        cache.set(w, { at: Date.now(), v });
        return v;
      } catch (e) {
        if (process.env.NODE_ENV !== "production") console.error("portfolio:", e);
        return hit?.v ?? { address: w, error: "Couldn't read this wallet right now." };
      }
    }),
  );
  return Response.json({ solUsd: await solPriceUsd(), historyTxs: HISTORY_TXS, wallets: out }, { headers: { "Cache-Control": "no-store" } });
}
