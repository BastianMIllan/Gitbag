import { githubRepo, type GithubRepo } from "@/lib/enrich";
import type { DevCoin } from "@/lib/coins";
import { timeAgo } from "@/lib/format";

// How much real GitHub weight is behind a coin: the repo it's named after, or else the dev's whole account.

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");

/** The repo a coin is about: a GitHub link in its socials first, else the dev's repo with the coin's name. */
export async function repoForCoin(coin: DevCoin, repos: GithubRepo[]): Promise<GithubRepo | null> {
  for (const s of coin.m?.socials ?? []) {
    const m = s.url.match(/github\.com\/([A-Za-z0-9-]{1,39})\/([\w.-]{1,100})/i);
    if (m) {
      const r = await githubRepo(m[1], m[2].replace(/\.git$/, ""));
      if (r) return r;
    }
  }
  const keys = [coin.m?.symbol, coin.meta?.symbol, coin.m?.name, coin.meta?.name].filter(Boolean).map((k) => norm(k!)).filter((k) => k.length >= 2);
  if (keys.length === 0) return null;
  const byStars = [...repos].sort((a, b) => b.stargazers_count - a.stargazers_count);
  const exact = byStars.find((r) => keys.includes(norm(r.name)));
  if (exact) return exact;
  // Close enough: one name contains the other (only for names long enough not to match by accident).
  return (
    byStars.find((r) => {
      const n = norm(r.name);
      return n.length >= 4 && keys.some((k) => k.length >= 4 && (n.includes(k) || k.includes(n)));
    }) ?? null
  );
}

/** "pushed 3d ago", or months/years once it's been a while. */
export function pushed(iso: string) {
  const days = (Date.now() - Date.parse(iso)) / 86_400_000;
  if (days >= 365) return `pushed ${Math.floor(days / 365)}y ago`;
  if (days >= 60) return `pushed ${Math.floor(days / 30)}mo ago`;
  return `pushed ${timeAgo(Date.parse(iso) / 1000)}`;
}

// How bullish the GitHub side looks, 0 to 100. Logarithmic, so 10 stars and 10,000 stars both land somewhere sensible.
const part = (n: number, full: number) => Math.min(1, Math.log10(n + 1) / Math.log10(full + 1));
export function bullScore(o: { stars: number; forks: number; followers: number; lastPush: string | null; matched: boolean }) {
  const days = o.lastPush ? (Date.now() - Date.parse(o.lastPush)) / 86_400_000 : Infinity;
  const fresh = days <= 7 ? 1 : days <= 30 ? 0.7 : days <= 180 ? 0.35 : 0;
  const raw = 50 * part(o.stars, 3000) + 20 * part(o.forks, 500) + 15 * part(o.followers, 2000) + 15 * fresh;
  // A repo the coin is actually about counts for more than the dev's account in general.
  return Math.round(Math.max(3, Math.min(100, o.matched ? raw : raw * 0.8)));
}

export function verdict(score: number) {
  if (score >= 80) return "Very bullish";
  if (score >= 60) return "Bullish";
  if (score >= 40) return "Decent";
  if (score >= 20) return "Weak";
  return "Ass";
}
