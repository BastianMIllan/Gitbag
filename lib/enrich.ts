import { unstable_cache } from "next/cache";
// GitHub profiles and token market data. Both are cached by Next's fetch cache.

// Third-party APIs get a few seconds each; a slow one leaves its section blank instead of stalling the page.
const API_TIMEOUT_MS = 8_000;

export type GithubUser = {
  id: number;
  login: string;
  avatar_url: string;
  html_url: string;
  name: string | null;
  followers: number;
  following: number;
  public_repos: number;
  bio: string | null;
  company: string | null;
  location: string | null;
  blog: string | null;
  twitter_username: string | null;
  created_at: string;
};

export type GithubRepo = {
  name: string;
  html_url: string;
  description: string | null;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  fork: boolean;
  pushed_at: string;
};

export type GithubStats = {
  stars: number;
  forks: number;
  topRepos: GithubRepo[];
  languages: { name: string; count: number }[];
  lastPush: string | null;
  sampled: number; // repos counted (first 100 owned repos)
  /** Every repo fetched, trimmed: used to find the repo a coin is named after. */
  repos: GithubRepo[];
};

/**
 * Totals across a user's own public repos (first 100). One GitHub call, cached for an hour.
 * Unauthenticated GitHub allows 60 calls/hour per server IP, so set GITHUB_TOKEN (5,000/hour).
 */
export async function githubStats(login: string): Promise<GithubStats | null> {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) return null;
  try {
    const res = await ghGet(`https://api.github.com/users/${login}/repos?per_page=100&type=owner&sort=pushed`, 6 * 3600_000, 6 * 3600);
    if (res.status !== 200) return null;
    const all = res.body as GithubRepo[];
    const own = all.filter((r) => !r.fork);
    const langs = new Map<string, number>();
    for (const r of own) if (r.language) langs.set(r.language, (langs.get(r.language) ?? 0) + 1);
    return {
      stars: own.reduce((s, r) => s + r.stargazers_count, 0),
      forks: own.reduce((s, r) => s + r.forks_count, 0),
      topRepos: [...own].sort((a, b) => b.stargazers_count - a.stargazers_count).slice(0, 6).map((r) => ({
        name: r.name,
        html_url: r.html_url,
        description: r.description,
        language: r.language,
        stargazers_count: r.stargazers_count,
        forks_count: r.forks_count,
        fork: r.fork,
        pushed_at: r.pushed_at,
      })),
      languages: [...langs].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 5),
      lastPush: all[0]?.pushed_at ?? null,
      sampled: all.length,
      repos: all.map((r) => ({
        name: r.name, html_url: r.html_url, description: r.description, language: r.language,
        stargazers_count: r.stargazers_count, forks_count: r.forks_count, fork: r.fork, pushed_at: r.pushed_at,
      })),
    };
  } catch {
    return null;
  }
}

/**
 * GitHub calls go through here. Answers are remembered in this server's memory (good ones for hours,
 * failures for 5 minutes), so the feed refreshing every 30 seconds doesn't ask GitHub again each time.
 * When GitHub says the hourly allowance is used up, we stop asking until it resets.
 */
const ghMemo = new Map<string, { at: number; ttl: number; res: { status: number; body: unknown } }>();
const inflight = new Map<string, Promise<{ status: number; body: unknown }>>();
let ghBlockedUntil = 0;
// Never spend the whole hourly allowance: below this many calls left, stop and use what's cached.
// Testing on a PC keeps a big reserve so the token is never locked out for the rest of the hour.
const DEV = process.env.NODE_ENV !== "production";
const GH_RESERVE = DEV ? 1000 : 200;
// And on a PC, a hard cap per hour no matter what.
const GH_DEV_BUDGET = 1500;
let ghHour = 0;
let ghCalls = 0;
function ghSpend(): boolean {
  const hour = Math.floor(Date.now() / 3_600_000);
  if (hour !== ghHour) { ghHour = hour; ghCalls = 0; }
  if (DEV && ghCalls >= GH_DEV_BUDGET) return false;
  ghCalls++;
  return true;
}
let loggedGhError = false;
async function ghGet(url: string, okTtlMs: number, revalidate: number): Promise<{ status: number; body: unknown }> {
  const hit = ghMemo.get(url);
  if (hit && Date.now() - hit.at < hit.ttl) return hit.res;
  if (Date.now() < ghBlockedUntil) return { status: 429, body: null };
  const running = inflight.get(url);
  if (running) return running;
  const p = (async () => {
    try {
      // Only good answers and real "not found" are cached (shared across servers). Errors such as
      // "allowance used up" must never be cached, or they'd keep being served long after GitHub recovers.
      // The cache key includes this wrapper's code, which never changes, so edits to ghFetch keep the cache.
      const out = await unstable_cache(
        () => ghFetch(url),
        ["gh-v1", url],
        { revalidate },
      )().catch((e) => {
        if (!loggedGhError) { loggedGhError = true; console.warn("github lookup failed:", e instanceof Error ? e.message : e); }
        return { status: 0, body: null };
      });
      const good = out.status === 200 || out.status === 404;
      if (ghMemo.size > 4000) ghMemo.clear();
      ghMemo.set(url, { at: Date.now(), ttl: good ? okTtlMs : 5 * 60_000, res: out });
      return out;
    } catch {
      return { status: 0, body: null };
    } finally {
      inflight.delete(url);
    }
  })();
  inflight.set(url, p);
  return p;
}

/** One real call to GitHub. Throws on anything that shouldn't be cached. */
async function ghFetch(url: string): Promise<{ status: number; body: unknown }> {
          if (Date.now() < ghBlockedUntil) throw new Error("github paused");
          if (!ghSpend()) throw new Error("github: testing budget for this hour used");
          const res = await fetch(url, { headers: ghHeaders(), cache: "no-store", signal: AbortSignal.timeout(API_TIMEOUT_MS) });
          const left = Number(res.headers.get("x-ratelimit-remaining") ?? NaN);
          if (Number.isFinite(left) && left < GH_RESERVE) {
            const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
            ghBlockedUntil = reset > Date.now() ? reset : Date.now() + 5 * 60_000;
            console.warn(`github: ${left} calls left this hour, keeping them in reserve. Pausing GitHub calls for ${Math.round((ghBlockedUntil - Date.now()) / 60000)} min`);
          }
          if (res.status === 404) return { status: 404, body: null };
          if (!res.ok) throw new Error(`github ${res.status}`);
          return { status: 200, body: (await res.json()) as unknown };
        }

function ghHeaders(): HeadersInit {
  const h: Record<string, string> = { accept: "application/vnd.github+json", "user-agent": "claim-radar" };
  if (process.env.GITHUB_TOKEN) h.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
  return h;
}

export async function githubById(id: string): Promise<GithubUser | null> {
  return (await githubLookup(id)).user;
}

/** Like githubById, but also says whether GitHub answered "no such account" (vs. being unreachable). */
export async function githubLookup(id: string): Promise<{ user: GithubUser | null; missing: boolean }> {
  if (!/^\d+$/.test(id)) return { user: null, missing: true };
  try {
    const res = await ghGet(`https://api.github.com/user/${id}`, 12 * 3600_000, 86400);
    if (res.status === 404) return { user: null, missing: true };
    return { user: res.status === 200 ? (res.body as GithubUser) : null, missing: false };
  } catch {
    return { user: null, missing: false };
  }
}

/** GitHub serves avatars by numeric id without the API, so pictures show even when the API is rate-limited. */
export function avatarUrl(id: string | number, size: number) {
  return `https://avatars.githubusercontent.com/u/${id}?v=4&s=${size}`;
}

export async function githubByLogin(login: string): Promise<GithubUser | null> {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) return null;
  try {
    const res = await ghGet(`https://api.github.com/users/${login}`, 3600_000, 3600);
    return res.status === 200 ? (res.body as GithubUser) : null;
  } catch {
    return null;
  }
}

export type Social = { kind: "x" | "telegram" | "discord" | "website" | "github" | "other"; url: string };

export type TokenMarket = {
  mint: string;
  name: string;
  symbol: string;
  priceUsd: number | null;
  marketCap: number | null;
  liquidity: number | null;
  volume24h: number | null;
  volume1h: number | null;
  change1h: number | null;
  change24h: number | null;
  buys24h: number | null;
  sells24h: number | null;
  pairCreatedAt: number | null; // ms
  lastTradeAt?: number | null; // ms, known only for coins read from their pump.fun curve
  volumeFloor?: boolean; // the volume counts only the latest trades, so the real figure is higher
  dex: string | null;
  pairAddress: string | null; // the pool, with its real letter case (DexScreener's url lowercases it)
  url: string;
  image: string | null;
  header: string | null;
  socials: Social[];
};

/** DexScreener hands out 800px logos for a 40px slot; its CDN also serves 128px (only some sizes are allowed). */
function sizedImage(url: string, px: number) {
  try {
    const u = new URL(url);
    if (u.hostname !== "cdn.dexscreener.com" || !u.searchParams.has("width")) return url;
    u.searchParams.set("width", String(px));
    u.searchParams.set("height", String(px));
    u.searchParams.set("quality", "90");
    return u.toString();
  } catch {
    return url;
  }
}

function firstFinite(n: number) {
  return Number.isFinite(n) && n > 0 ? n : null;
}

function socialKind(type: string, url: string): Social["kind"] {
  const t = (type || "").toLowerCase();
  if (t === "twitter" || t === "x" || /(^|\.)(x|twitter)\.com\//i.test(url)) return "x";
  if (t === "telegram" || /t\.me\//i.test(url)) return "telegram";
  if (t === "discord" || /discord\.(gg|com)\//i.test(url)) return "discord";
  if (/github\.com\//i.test(url)) return "github";
  return "other";
}

/**
 * DexScreener public API (tokens/v1, 300 requests/min). One request per 30 mints,
 * cached 60s in Next's data cache, so a page view rarely costs more than a call or two.
 * Picks each token's most liquid pair for price data and sums 24h volume across pairs.
 */
export async function tokenMarkets(mints: string[]): Promise<Map<string, TokenMarket>> {
  const out = new Map<string, TokenMarket>();
  const unique = [...new Set(mints)].sort();
  // Remembered per coin for a minute, so a list that changes by one coin only asks about that coin.
  const now = Date.now();
  const missing: string[] = [];
  for (const mint of unique) {
    const hit = marketMemo.get(mint);
    if (hit && now - hit.at < MARKET_TTL_MS) {
      if (hit.m) out.set(mint, hit.m);
    } else missing.push(mint);
  }
  const chunks: string[][] = [];
  for (let i = 0; i < missing.length; i += 30) chunks.push(missing.slice(i, i + 30));
  // A few at a time: firing every chunk at once (a Hunt build asks about hundreds of coins) got many
  // refused by DexScreener, and those coins showed no market cap or volume.
  for (let i = 0; i < chunks.length; i += 6) await Promise.all(chunks.slice(i, i + 6).map((chunk) => fetchMarkets(chunk, out)));
  // Anything DexScreener still has nothing for: GeckoTerminal, so cards aren't left with dashes.
  // Only for small lookups (cards on screen): a Hunt build asks about thousands of dead copycat coins.
  const gaps = missing.filter((m) => !out.has(m));
  if (gaps.length && gaps.length <= 90) await geckoMarkets(gaps, out);
  return out;
}

const MARKET_TTL_MS = 60_000;
const marketMemo = new Map<string, { at: number; m: TokenMarket | null }>();

function remember<V>(memo: Map<string, V>, key: string, value: V) {
  if (memo.size > 5000) memo.clear(); // a crude cap; the data is cheap to fetch again
  memo.set(key, value);
}

/** fetch with one retry on rate limits, server errors and timeouts (short backoff). */
async function fetchRetry(url: string, init: RequestInit & { next?: { revalidate?: number } }): Promise<Response | null> {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(API_TIMEOUT_MS) });
      if (res.ok) return res;
      if (res.status !== 429 && res.status < 500) return null;
    } catch {
      /* timeout or network: try again */
    }
    await new Promise((r) => setTimeout(r, 400 * 2 ** attempt + Math.random() * 300));
  }
  return null;
}

/** GeckoTerminal's token lookup (30 per call): market cap, price, volume and its top pool. */
async function geckoMarkets(mints: string[], out: Map<string, TokenMarket>) {
  for (let i = 0; i < mints.length; i += 30) {
    const chunk = mints.slice(i, i + 30);
    const res = await fetchRetry(`https://api.geckoterminal.com/api/v2/networks/solana/tokens/multi/${chunk.join(",")}`, {
      headers: { accept: "application/json" },
      next: { revalidate: 60 },
    });
    if (!res) continue;
    try {
      const j = (await res.json()) as { data?: { attributes?: Record<string, any>; relationships?: any }[] };
      for (const d of j.data ?? []) {
        const a = d.attributes ?? {};
        const mint: string | undefined = a.address;
        if (!mint || !chunk.includes(mint)) continue;
        const num = (v: unknown) => (v === null || v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
        const mc = num(a.market_cap_usd) ?? num(a.fdv_usd);
        if (mc === null && num(a.price_usd) === null) continue;
        const pool: string | null = d.relationships?.top_pools?.data?.[0]?.id?.replace(/^solana_/, "") ?? null;
        const market: TokenMarket = {
          mint,
          name: a.name ?? "",
          symbol: a.symbol ?? "",
          priceUsd: num(a.price_usd),
          marketCap: mc,
          liquidity: num(a.total_reserve_in_usd),
          volume24h: num(a.volume_usd?.h24),
          volume1h: null,
          change1h: null,
          change24h: null,
          buys24h: null,
          sells24h: null,
          pairCreatedAt: null,
          dex: null,
          pairAddress: pool,
          url: pool ? `https://www.geckoterminal.com/solana/pools/${pool}` : `https://pump.fun/coin/${mint}`,
          image: a.image_url && !String(a.image_url).includes("missing") ? a.image_url : null,
          header: null,
          socials: [],
        };
        out.set(mint, market);
        remember(marketMemo, mint, { at: Date.now(), m: market });
      }
    } catch {
      /* optional */
    }
  }
}

async function fetchMarkets(chunk: string[], out: Map<string, TokenMarket>) {
  try {
    const res = await fetchRetry(`https://api.dexscreener.com/tokens/v1/solana/${chunk.join(",")}`, {
      next: { revalidate: 60 },
    });
    if (!res) return;
    const pairs = (await res.json()) as any[];
    const byMint = new Map<string, any[]>();
    for (const p of pairs) {
      const mint = p.baseToken?.address;
      if (!mint || !chunk.includes(mint)) continue;
      byMint.set(mint, [...(byMint.get(mint) ?? []), p]);
    }
    for (const [mint, ps] of byMint) {
      const best = ps.reduce((a, b) => ((b.liquidity?.usd ?? 0) > (a.liquidity?.usd ?? 0) ? b : a));
      const info = ps.find((p) => p.info)?.info ?? {};
      const socials: Social[] = [];
      for (const w of info.websites ?? []) if (w?.url) socials.push({ kind: socialKind("", w.url) === "github" ? "github" : "website", url: w.url });
      for (const s of info.socials ?? []) if (s?.url) socials.push({ kind: socialKind(s.type, s.url), url: s.url });
      const market: TokenMarket = {
        mint,
        name: best.baseToken.name,
        symbol: best.baseToken.symbol,
        priceUsd: best.priceUsd ? Number(best.priceUsd) : null,
        marketCap: best.marketCap ?? best.fdv ?? null,
        liquidity: best.liquidity?.usd ?? null,
        volume24h: ps.reduce((s, p) => s + (p.volume?.h24 ?? 0), 0),
        volume1h: ps.reduce((s, p) => s + (p.volume?.h1 ?? 0), 0),
        change1h: best.priceChange?.h1 ?? null,
        change24h: best.priceChange?.h24 ?? null,
        buys24h: best.txns?.h24?.buys ?? null,
        sells24h: best.txns?.h24?.sells ?? null,
        pairCreatedAt: firstFinite(Math.min(...ps.map((p) => p.pairCreatedAt ?? Infinity))),
        dex: best.dexId ?? null,
        pairAddress: best.pairAddress ?? null,
        url: best.url,
        image: info.imageUrl ? sizedImage(info.imageUrl, 128) : null,
        header: info.header ?? null,
        socials: socials.filter((s, j) => socials.findIndex((x) => x.url === s.url) === j),
      };
      out.set(mint, market);
    }
    // Coins DexScreener doesn't list are remembered too, so they aren't asked about again right away.
    const at = Date.now();
    for (const mint of chunk) remember(marketMemo, mint, { at, m: out.get(mint) ?? null });
  } catch {
    /* market data is optional */
  }
}

export async function solPriceUsd(): Promise<number | null> {
  const m = await tokenMarkets(["So11111111111111111111111111111111111111112"]);
  return m.get("So11111111111111111111111111111111111111112")?.priceUsd ?? null;
}

/** One public repo by owner/name, cached 6 hours. */
export async function githubRepo(owner: string, name: string): Promise<GithubRepo | null> {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(owner) || !/^[\w.-]{1,100}$/.test(name)) return null;
  try {
    const res = await ghGet(`https://api.github.com/repos/${owner}/${name}`, 6 * 3600_000, 6 * 3600);
    if (res.status !== 200) return null;
    const r = res.body as GithubRepo & { full_name?: string };
    return {
      name: r.full_name ?? r.name, html_url: r.html_url, description: r.description, language: r.language,
      stargazers_count: r.stargazers_count, forks_count: r.forks_count, fork: r.fork, pushed_at: r.pushed_at,
    };
  } catch {
    return null;
  }
}

/** A repo's README as plain markdown text (first 20,000 characters), or null. Cached like other GitHub answers. */
export async function githubReadme(full: string): Promise<string | null> {
  if (!/^[A-Za-z0-9-]{1,39}\/[\w.-]{1,100}$/.test(full)) return null;
  try {
    const res = await ghGet(`https://api.github.com/repos/${full}/readme`, 6 * 3600_000, 6 * 3600);
    if (res.status !== 200) return null;
    const b = res.body as { content?: string; encoding?: string };
    if (!b.content || b.encoding !== "base64") return null;
    return Buffer.from(b.content, "base64").toString("utf8").slice(0, 20_000);
  } catch {
    return null;
  }
}

export type GithubHit = { login: string; id: number; avatar: string };

/*
 * GitHub user search, for the Launch form's dev picker. Search has its own small allowance
 * (30 a minute with a token, 10 without), separate from the hourly one above, so it is tracked on
 * its own: its "remaining" header must never pause the other lookups. Every answer is cached, and
 * this server never makes more than SEARCH_PER_MIN searches a minute, whoever is typing.
 */
const searchMemo = new Map<string, { at: number; v: GithubHit[] }>();
const SEARCH_TTL_MS = 30 * 60_000;
const SEARCH_PER_MIN = process.env.GITHUB_TOKEN ? 20 : 6;
let searchMin = 0;
let searchCalls = 0;
let searchBlockedUntil = 0;
export async function githubUserSearch(term: string): Promise<GithubHit[] | null> {
  const q = term.trim().toLowerCase();
  if (!/^[a-z0-9-]{2,39}$/.test(q)) return [];
  const hit = searchMemo.get(q);
  if (hit && Date.now() - hit.at < SEARCH_TTL_MS) return hit.v;
  if (Date.now() < searchBlockedUntil || Date.now() < ghBlockedUntil) return null;
  const min = Math.floor(Date.now() / 60_000);
  if (min !== searchMin) { searchMin = min; searchCalls = 0; }
  if (searchCalls >= SEARCH_PER_MIN || !ghSpend()) return null;
  searchCalls++;
  try {
    const res = await fetch(`https://api.github.com/search/users?q=${encodeURIComponent(`${q} in:login type:user`)}&per_page=8`, {
      headers: ghHeaders(),
      cache: "no-store",
      signal: AbortSignal.timeout(API_TIMEOUT_MS),
    });
    const left = Number(res.headers.get("x-ratelimit-remaining") ?? NaN);
    if (res.status === 403 || res.status === 429 || (Number.isFinite(left) && left < 2)) {
      const reset = Number(res.headers.get("x-ratelimit-reset")) * 1000;
      searchBlockedUntil = reset > Date.now() ? reset : Date.now() + 60_000;
    }
    if (!res.ok) return null;
    const body = (await res.json()) as { items?: { login: string; id: number }[] };
    const v = (body.items ?? []).map((u) => ({ login: u.login, id: u.id, avatar: avatarUrl(u.id, 64) }));
    if (searchMemo.size > 3000) searchMemo.clear();
    searchMemo.set(q, { at: Date.now(), v });
    return v;
  } catch {
    return null;
  }
}

export type RepoChoice = { name: string; url: string; description: string | null; language: string | null; stars: number; pushed: string; fork: boolean };
/** A dev's own repos for the Launch form's repo picker: the same single cached call as githubStats. */
export async function githubRepoChoices(login: string): Promise<RepoChoice[] | null> {
  const s = await githubStats(login);
  if (!s) return null;
  return s.repos
    .map((r) => ({ name: r.name, url: r.html_url, description: r.description, language: r.language, stars: r.stargazers_count, pushed: r.pushed_at, fork: r.fork }))
    .sort((a, b) => Number(a.fork) - Number(b.fork) || b.stars - a.stars || b.pushed.localeCompare(a.pushed));
}

/*
 * A repo's logo for the Launch form: the image its README shows as a logo (or its first real
 * picture), else the owner's profile picture (for an org's repo, that's the org's logo).
 * Returns an image URL on a GitHub host; the route fetches and serves it.
 */
const LOGO_WORDS = /logo|icon|avatar|mark|brand|emblem/i;
const NOT_LOGO = /shields\.io|badge|badgen|\/workflows\/|codecov|travis-ci|circleci|star-history|contrib\.rocks|readme-stats|vercel\.com\/button|deploy|sponsor|buymeacoffee|ko-fi|screenshot|demo|preview|banner|\.svg(\?|$)/i;
export async function githubRepoLogo(owner: string, repo: string): Promise<{ url: string; source: "readme" | "avatar" }[]> {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(owner) || !/^[\w.-]{1,100}$/.test(repo)) return [];
  const out: { url: string; source: "readme" | "avatar" }[] = [];
  const full = `${owner}/${repo}`;
  const md = await githubReadme(full);
  if (md) {
    const found: { src: string; alt: string }[] = [];
    for (const m of md.matchAll(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) found.push({ alt: m[1], src: m[2] });
    for (const m of md.matchAll(/<img\b[^>]*>/gi)) {
      const src = m[0].match(/\bsrc\s*=\s*["']([^"']+)["']/i)?.[1];
      if (src) found.push({ src, alt: m[0].match(/\balt\s*=\s*["']([^"']*)["']/i)?.[1] ?? "" });
    }
    const usable = found
      .map((f) => ({ ...f, url: resolveReadmeImage(full, f.src) }))
      .filter((f): f is { src: string; alt: string; url: string } => !!f.url && !NOT_LOGO.test(f.url) && !NOT_LOGO.test(f.alt));
    // Logo-looking ones first, then the rest; the route keeps the first that is roughly square.
    const ranked = [...usable.filter((f) => LOGO_WORDS.test(f.url) || LOGO_WORDS.test(f.alt)), ...usable.filter((f) => !LOGO_WORDS.test(f.url) && !LOGO_WORDS.test(f.alt))];
    for (const f of [...new Map(ranked.map((x) => [x.url, x])).values()].slice(0, 4)) out.push({ url: f.url, source: "readme" });
  }
  // (Social previews are skipped: they are wide banners with text, not logos.)
  out.push({ url: `https://avatars.githubusercontent.com/${owner}?s=1000`, source: "avatar" });
  return out;
}

/** A README image path as an absolute URL, only on GitHub's own image hosts. */
function resolveReadmeImage(full: string, src: string): string | null {
  let s = src.trim();
  if (!/^https?:\/\//i.test(s)) {
    if (s.startsWith("//") || s.startsWith("data:")) return null;
    s = `https://raw.githubusercontent.com/${full}/HEAD/${s.replace(/^\.?\//, "")}`;
  }
  // github.com/owner/repo/blob/branch/path → the raw file.
  s = s.replace(/^https?:\/\/github\.com\/([^/]+\/[^/]+)\/(?:blob|raw)\/(.+)$/i, "https://raw.githubusercontent.com/$1/$2");
  try {
    const u = new URL(s);
    return u.protocol === "https:" && GITHUB_IMAGE_HOST.test(u.hostname) ? u.toString() : null;
  } catch {
    return null;
  }
}
export const GITHUB_IMAGE_HOST = /^(raw\.githubusercontent\.com|avatars\.githubusercontent\.com|user-images\.githubusercontent\.com|private-user-images\.githubusercontent\.com|repository-images\.githubusercontent\.com|opengraph\.githubassets\.com|github\.com|objects\.githubusercontent\.com|camo\.githubusercontent\.com)$/i;
