import { unstable_cache } from "next/cache";
import bs58 from "bs58";
import { rpc } from "./rpc";
import { PUMP_FEES_PROGRAM, PLATFORM_GITHUB, socialFeePdaFor } from "./pump";
import { cachedLinkedMints, enrichMints, worthPricing, type DevCoin } from "./coins";
import { githubById, githubStats, solPriceUsd, tokenMarkets, type TokenMarket } from "./enrich";
import { bullScore, repoForCoin } from "./signal";
import { isRelay } from "./relays";
import { unpaidFees } from "./unpaid";
import { tokenMeta } from "./meta";

// The Hunt page: every GitHub account with a pump.fun fee vault, narrowed down to the ones worth watching.

const ACC_SOCIAL_FEE_PDA = [139, 96, 53, 17, 42, 169, 206, 150];

export type VaultRow = { userId: string; vault: string; sol: number; claimedSol: number; lastClaimed: number | null };
/** Every vault's balance: user id -> [unclaimed SOL, SOL claimed so far, last claim time or 0]. */
type Snap = Record<string, [number, number, number]>;
export type VaultCensus = { total: number; neverClaimed: number; unclaimedSol: number; rows: VaultRow[]; snap: Snap; at: number };

type GpaAccount = { pubkey: string; account: { lamports: number; data: [string, string] } };

/**
 * All GitHub fee vaults. One scan is too big for the RPC, so it's sliced by the length of the GitHub user id
 * (and by first digit if a slice is still too big). Only the balances and claim totals are read.
 */
async function loadCensus(): Promise<VaultCensus> {
  const rows: VaultRow[] = [];
  const snap: Snap = {};
  let total = 0;
  let neverClaimed = 0;
  let unclaimedSol = 0;

  async function scan(len: number, first?: string) {
    // disc(8) bump(1) version(1) | user_id: u32 len + bytes | platform u8 | total_claimed u64 | last_claimed u64
    const prefix = Buffer.alloc(4);
    prefix.writeUInt32LE(len);
    const head = first ? Buffer.concat([prefix, Buffer.from(first)]) : prefix;
    const list = await rpc<GpaAccount[]>("getProgramAccounts", [
      PUMP_FEES_PROGRAM.toBase58(),
      {
        encoding: "base64",
        dataSlice: { offset: 14, length: len + 1 + 16 },
        filters: [
          { memcmp: { offset: 0, bytes: bs58.encode(Buffer.from(ACC_SOCIAL_FEE_PDA)) } },
          { memcmp: { offset: 10, bytes: bs58.encode(head) } },
          { memcmp: { offset: 14 + len, bytes: bs58.encode(Buffer.from([PLATFORM_GITHUB])) } },
        ],
      },
    ]);
    // What the account must keep to stay open; the rest is the dev's to claim.
    const rent = await rentFor(39 + len);
    for (const a of list) {
      const d = Buffer.from(a.account.data[0], "base64");
      const userId = d.subarray(0, len).toString();
      const claimed = Number(d.readBigUInt64LE(len + 1)) / 1e9;
      const last = Number(d.readBigUInt64LE(len + 9));
      const sol = Math.max(0, a.account.lamports - rent) / 1e9;
      total++;
      unclaimedSol += sol;
      snap[userId] = [Math.round(sol * 1000) / 1000, Math.round(claimed * 1000) / 1000, last > 0 ? last : 0];
      if (claimed === 0) neverClaimed++;
      // Dust isn't worth listing; the totals above still count it.
      if (sol >= 0.1) rows.push({ userId, vault: a.pubkey, sol, claimedSol: claimed, lastClaimed: last > 0 ? last : null });
    }
  }

  // A whole scan per id length works (tested: under 0.4 s each, ~6,000 vaults at most). The RPC sometimes
  // aborts one with "scan results exceeded the limit" anyway, and scans split by the id's first digit get that
  // abort every time, so the old split fallback could never succeed and took the whole board down. Retry the
  // whole scan instead, with short pauses.
  async function scanRetry(len: number): Promise<void> {
    for (let attempt = 0; ; attempt++) {
      try {
        return await scan(len);
      } catch (e) {
        if (attempt >= 3) throw e;
        await new Promise((r) => setTimeout(r, 800 * 2 ** attempt));
      }
    }
  }
  for (let len = 1; len <= 10; len++) await scanRetry(len);
  rows.sort((a, b) => b.sol - a.sol);
  // Keep only the biggest pots, so the cached list stays small (the cache takes 2 MB at most).
  const never = rows.filter((r) => r.claimedSol === 0).slice(0, 300);
  const repeat = rows.filter((r) => r.claimedSol > 0).slice(0, 100);
  return { total, neverClaimed, unclaimedSol, rows: [...never, ...repeat].sort((a, b) => b.sol - a.sol), snap, at: Date.now() };
}

const rents = new Map<number, number>();
async function rentFor(size: number) {
  if (!rents.has(size)) rents.set(size, await rpc<number>("getMinimumBalanceForRentExemption", [size]));
  return rents.get(size)!;
}

/**
 * Snapshots in 10-minute slots, kept for 2 hours. Comparing the current slot with an earlier one shows
 * which vaults are brand new (a coin was just linked to a GitHub account) and whose pot is growing right now.
 * A past slot is only read, never built: if nobody visited then, it comes back empty.
 */
const SLOT = 600_000;
const censusSlot = (slot: number, build: boolean) =>
  unstable_cache(async () => (build ? loadCensus() : null), ["hunt-snap-v1", String(slot)], { revalidate: 7200 })();

async function censusPair() {
  const now = Math.floor(Date.now() / SLOT);
  const current = (await censusSlot(now, true))!;
  // The most recent earlier snapshot, up to an hour back.
  for (let back = 1; back <= 6; back++) {
    const prev = await censusSlot(now - back, false).catch(() => null);
    if (prev) return { current, prev };
  }
  return { current, prev: null };
}

export type HuntCoin = {
  mint: string; symbol: string; name: string; image: string | null; url: string;
  mcap: number | null; vol24: number | null; change24h: number | null; liquidity: number | null; dex: string | null;
};
export type HuntRow = VaultRow & {
  login: string | null; name: string | null; followers: number; devStars: number; lastPush: string | null;
  coins: number; vol24: number; mcap: number; top: HuntCoin | null;
  repo: { full: string; url: string; stars: number; forks: number } | null;
  bull: number; odds: number;
  /** When the main coin (the one shown, biggest market cap) launched, in ms. */
  launchedAt: number | null;
  /** When the dev's newest coin launched, in ms. Copycats get launched in big devs' names all the time. */
  newestAt: number | null;
  /** SOL added to the pot per hour, measured between snapshots. */
  perHour: number | null;
  /** The vault didn't exist in the previous snapshot. */
  isNew: boolean;
  /** Part of the pot still in the coins' own fee accounts, not yet paid out to the dev's vault. */
  pendingSol?: number;
  /** Old coin, never claimed: the dev may simply not care. */
  stale: boolean;
  /** The pot is big next to what the coin is worth now: it used to be much bigger. */
  faded: boolean;
};

const part = (n: number, full: number) => Math.min(1, Math.log10(Math.max(0, n) + 1) / Math.log10(full + 1));

/**
 * How likely the dev is to come and claim, 0 to 100. Big pots and busy coins are worth the effort;
 * a big audience and an active GitHub mean they'll hear about it; having claimed before means they know how.
 */
function claimOdds(r: Omit<HuntRow, "odds">) {
  const DAY = 86_400_000;
  const pushDays = r.lastPush ? (Date.now() - Date.parse(r.lastPush)) / DAY : Infinity;
  const active = pushDays <= 14 ? 1 : pushDays <= 60 ? 0.6 : pushDays <= 365 ? 0.25 : 0;
  const ageDays = r.launchedAt ? (Date.now() - r.launchedAt) / DAY : null;
  const fresh = r.isNew ? 1 : ageDays === null ? 0.3 : ageDays <= 3 ? 1 : ageDays <= 14 ? 0.7 : ageDays <= 30 ? 0.4 : 0;
  // Fees flowing in right now, from either the 24h volume or the pot growing between snapshots.
  const momentum = Math.max(part(r.vol24, 2_000_000), part(r.perHour ?? 0, 5));
  let score =
    24 * part(r.sol, 300) +
    20 * momentum +
    14 * part(r.followers, 5000) +
    12 * (r.bull / 100) +
    12 * fresh +
    8 * active +
    (r.claimedSol > 0 ? 10 : 0);
  // A pot that has sat there for weeks says the dev doesn't care, however big it is.
  if (r.stale) score *= ageDays !== null && ageDays > 90 ? 0.4 : 0.55;
  if (r.faded) score *= 0.75;
  // Claimed before, but not for months: they've drifted off.
  if (r.lastClaimed && Date.now() / 1000 - r.lastClaimed > 60 * 86_400) score *= 0.7;
  return Math.round(Math.min(100, score));
}

function coinOf(c: DevCoin | undefined): HuntCoin | null {
  if (!c) return null;
  return {
    mint: c.mint,
    symbol: c.m?.symbol ?? c.meta?.symbol ?? "",
    name: c.m?.name ?? c.meta?.name ?? "",
    image: c.m?.image ?? c.meta?.image ?? null,
    url: c.m?.url ?? `https://pump.fun/coin/${c.mint}`,
    mcap: c.m?.marketCap ?? null,
    vol24: c.m?.volume24h ?? null,
    change24h: c.m?.change24h ?? null,
    liquidity: c.m?.liquidity ?? null,
    dex: c.m?.dex ?? null,
  };
}

const withDeadline = <T,>(p: Promise<T>, ms: number, fallback: T) =>
  Promise.race([p.catch(() => fallback), new Promise<T>((res) => setTimeout(() => res(fallback), ms))]);

/**
 * Coins for each candidate. Market data only (DexScreener, 30 coins per call): reading on-chain logos for
 * every coin is far too slow when some devs have hundreds. A coin with no market is dead anyway.
 */
async function huntCoins(vaults: string[], budgetMs = 150_000): Promise<{ coins: Map<string, DevCoin[]>; totals: Map<string, number> }> {
  // Past the budget, stop asking and use what's in: a few coins without prices beat every card losing its coin.
  const stopAt = Date.now() + budgetMs;
  const linked = new Map<string, { mint: string; shareBps: number }[]>();
  const totals = new Map<string, number>();
  for (let i = 0; i < vaults.length && Date.now() < stopAt; i += 6) {
    const batch = vaults.slice(i, i + 6);
    const res = await Promise.all(batch.map((v) => cachedLinkedMints(v).catch(() => [])));
    // Big devs get hundreds of copycat coins launched in their name; the real one is in there somewhere.
    batch.forEach((v, j) => {
      totals.set(v, res[j].length);
      linked.set(v, res[j].slice(0, 250));
    });
  }
  // Which coins are worth a price lookup: read every coin's pump.fun curve from the chain first (100 per
  // call, cheap). Graduated coins and curves with real SOL in them are the ones that trade; the rest are
  // dead copycats. Asking DexScreener about all ~6,000 coins (200 calls a build) got us rate-limited, and
  // then cards lost their market cap and volume. Now it's ~10 coins a dev.
  const all = [...new Set([...linked.values()].flat().map((l) => l.mint))].slice(0, 6000);
  const ask = await worthPricing([...linked.values()], 10, stopAt);
  const markets = new Map<string, TokenMarket>();
  const toAsk = [...ask];
  const WAVE = 180;
  for (let i = 0; i < toAsk.length && Date.now() < stopAt; i += WAVE) {
    for (const [k, m] of await tokenMarkets(toAsk.slice(i, i + WAVE))) markets.set(k, m);
  }
  const out = new Map<string, DevCoin[]>();
  for (const [vault, list] of linked) {
    out.set(
      vault,
      list
        .map((l) => ({ ...l, m: markets.get(l.mint) ?? null, meta: null }))
        .sort((a, b) => (b.m?.marketCap ?? -1) - (a.m?.marketCap ?? -1)),
    );
  }
  return { coins: out, totals };
}

const norm = (x: string) => x.toLowerCase().replace(/[^a-z0-9]/g, "");

/**
 * The coin that matters. Big devs get copycats launched in their name all the time, often with the same
 * name, so the biggest coin today is not always theirs. A coin named after one of the dev's repos wins,
 * and among those the first one launched is the original.
 */
function mainCoin(list: DevCoin[], repos: { name: string }[]): DevCoin | undefined {
  const names = new Set(repos.map((r) => norm(r.name)).filter((n) => n.length >= 3));
  const named = list.filter((c) => {
    const sym = norm(c.m?.symbol ?? ""), nm = norm(c.m?.name ?? "");
    return c.m && ((sym.length >= 3 && names.has(sym)) || (nm.length >= 3 && names.has(nm)));
  });
  if (named.length) return [...named].sort((a, b) => (a.m!.pairCreatedAt ?? Infinity) - (b.m!.pairCreatedAt ?? Infinity))[0];
  return list[0];
}

/** The candidates, enriched with coins and GitHub. The biggest pots, plus the biggest pots of devs who've claimed before. */
type Census = { total: number; neverClaimed: number; unclaimedSol: number };
export type HuntBoard = { census: Census; rows: HuntRow[]; windowMins: number | null };


/** One Hunt card's data: the dev's GitHub, their main coin (from the given list), repo, bullish meter and claim chance. */
export async function huntRow(
  r: VaultRow,
  list: DevCoin[],
  total: number | undefined,
  ctx: { isNew: boolean; perHour: number | null; solUsd: number | null },
): Promise<HuntRow> {
        const user = await githubById(r.userId);
        const stats = user ? await githubStats(user.login) : null;
        const top = mainCoin(list, stats?.repos ?? []);
        const repo = top && stats ? await repoForCoin(top, stats.repos) : null;
        const vol24 = list.reduce((s, c) => s + (c.m?.volume24h ?? 0), 0);
        const mcap = list.reduce((s, c) => s + (c.m?.marketCap ?? 0), 0);
        const launches = list.map((c) => c.m?.pairCreatedAt ?? 0).filter((t) => t > 0);
        const newestAt = launches.length ? Math.max(...launches) : null;
        const launchedAt = top?.m?.pairCreatedAt ?? null;
        const ageDays = launchedAt ? (Date.now() - launchedAt) / 86_400_000 : null;
        const { perHour, isNew: fresh, solUsd } = ctx;
        // Old and never claimed, with nothing coming in lately.
        const stale = !fresh && r.claimedSol === 0 && ageDays !== null && ageDays > 30 && (perHour ?? 0) < 0.5;
        const potUsd = solUsd ? r.sol * solUsd : 0;
        const faded = !fresh && ageDays !== null && ageDays > 7 && mcap > 0 && potUsd > mcap * 0.25;
        const bull = stats
          ? bullScore(
              repo
                ? { stars: repo.stargazers_count, forks: repo.forks_count, followers: user?.followers ?? 0, lastPush: repo.pushed_at, matched: true }
                : { stars: stats.stars, forks: stats.forks, followers: user?.followers ?? 0, lastPush: stats.lastPush, matched: false },
            )
          : 0;
        const row: Omit<HuntRow, "odds"> = {
          ...r,
          login: user?.login ?? null,
          name: user?.name ?? null,
          followers: user?.followers ?? 0,
          devStars: stats?.stars ?? 0,
          lastPush: stats?.lastPush ?? null,
          coins: total ?? list.length,
          vol24,
          mcap,
          top: coinOf(top),
          repo: repo
            ? {
                full: repo.name.includes("/") ? repo.name : `${user?.login}/${repo.name}`,
                url: repo.html_url,
                stars: repo.stargazers_count,
                forks: repo.forks_count,
              }
            : null,
          bull,
          launchedAt,
          newestAt,
          perHour,
          isNew: fresh,
          stale,
          faded,
        };
        return { ...row, odds: claimOdds(row) };
}

async function loadBoard(): Promise<HuntBoard> {
  const { current: census, prev } = await censusPair();
  const windowMins = prev ? Math.round((census.at - prev.at) / 60_000) : null;
  const hours = windowMins ? windowMins / 60 : 0;

  // Growth since the earlier snapshot. A drop means the dev claimed, so it isn't growth.
  const grew = new Map<string, number>();
  const fresh: string[] = [];
  if (prev) {
    for (const [id, [sol]] of Object.entries(census.snap)) {
      const before = prev.snap[id];
      if (!before) fresh.push(id);
      else if (sol > before[0]) grew.set(id, (sol - before[0]) / hours);
    }
  }
  const rowFor = (id: string): VaultRow => {
    const [sol, claimedSol, last] = census.snap[id];
    return { userId: id, vault: socialFeePdaFor(id).toBase58(), sol, claimedSol, lastClaimed: last || null };
  };

  const never = census.rows.filter((r) => r.claimedSol === 0).slice(0, 45);
  const repeat = census.rows.filter((r) => r.claimedSol > 0).slice(0, 20);
  const rising = [...grew].filter(([, h]) => h >= 0.05).sort((a, b) => b[1] - a[1]).slice(0, 20).map(([id]) => rowFor(id));
  const born = fresh.sort((a, b) => census.snap[b][0] - census.snap[a][0]).slice(0, 15).map(rowFor);
  const seen = new Set<string>();
  const pool = [...born, ...rising, ...never, ...repeat].filter((r) => !isRelay(r.userId) && !seen.has(r.userId) && seen.add(r.userId));
  const isNew = new Set(fresh);
  const solUsd = await solPriceUsd().catch(() => null);

  const { coins, totals } = await withDeadline(huntCoins(pool.map((r) => r.vault)), 170_000, { coins: new Map<string, DevCoin[]>(), totals: new Map<string, number>() });

  // Fees the dev's coins earned that haven't been paid out to their vault yet. Read for each dev's 30 biggest
  // coins (by market cap): the rest are copycats and dead coins with nothing worth counting.
  const TOP = 30;
  const unpaid = await withDeadline(
    unpaidFees(pool.flatMap((r) => (coins.get(r.vault) ?? []).slice(0, TOP).map((c) => c.mint))),
    20_000,
    new Map<string, number>(),
  );
  const pendingFor = (r: VaultRow) =>
    (coins.get(r.vault) ?? []).slice(0, TOP).reduce((s, c) => s + (unpaid.get(c.mint) ?? 0) * (c.shareBps / 10_000), 0);

  const rows: HuntRow[] = [];
  for (let i = 0; i < pool.length; i += 20) {
    const batch = await Promise.all(
      pool.slice(i, i + 20).map(async (r) => {
        const pendingSol = pendingFor(r);
        const row = await huntRow({ ...r, sol: r.sol + pendingSol }, coins.get(r.vault) ?? [], totals.get(r.vault), {
          isNew: isNew.has(r.userId), perHour: grew.get(r.userId) ?? (prev ? 0 : null), solUsd,
        });
        return { ...row, pendingSol };
      }),
    );
    rows.push(...batch);
  }
  // The coin each card shows must have its market cap and volume: ask again just for those (DexScreener
  // retried, then GeckoTerminal, then the pump.fun curve) and fill in whatever the big build missed.
  const bare = rows.map((r) => r.top).filter((c): c is HuntCoin => !!c && (c.mcap === null || c.vol24 === null));
  if (bare.length) {
    const { markets: fix } = await withDeadline(enrichMints(bare.map((c) => c.mint)), 20_000, { markets: new Map<string, TokenMarket>(), metas: new Map() });
    for (const c of bare) {
      const m = fix.get(c.mint);
      if (!m) continue;
      c.mcap ??= m.marketCap;
      c.vol24 ??= m.volume24h;
      c.change24h ??= m.change24h;
      c.liquidity ??= m.liquidity;
      c.dex ??= m.dex;
      c.image ||= m.image;
      c.symbol ||= m.symbol;
      c.name ||= m.name;
    }
  }
  // Logos and names from the chain, only for the one coin each card shows (DexScreener lacks many).
  const shown = rows.map((r) => r.top).filter((c): c is HuntCoin => !!c && (!c.image || !c.symbol));
  const metas = await withDeadline(tokenMeta(shown.map((c) => c.mint)), 20_000, new Map());
  for (const c of shown) {
    const m = metas.get(c.mint);
    if (!m) continue;
    c.image ||= m.image ?? null;
    c.symbol ||= m.symbol ?? "";
    c.name ||= m.name ?? "";
  }
  // GitHub refused most lookups (down, or no token / allowance used up): keep the list anyway, with
  // "GitHub #id" for the missing names. Throwing here meant nothing was cached and every visit rebuilt it.
  if (rows.length > 0 && rows.filter((r) => r.login).length < rows.length / 2) console.warn("hunt: most GitHub lookups failed; names will be missing");
  const { total, neverClaimed, unclaimedSol } = census;
  return { census: { total, neverClaimed, unclaimedSol }, rows, windowMins };
}

/** Cached 10 minutes: the first build takes a while (dozens of coin and GitHub lookups), after that it's instant. */
export const huntBoard = unstable_cache(loadBoard, ["hunt-board-v11"], { revalidate: 300 });

export const HUNT_VIEWS = {
  likely: {
    label: "Most likely to claim",
    blurb: "Big pots, busy coins and devs people know. The ones we'd bet claim next.",
    pick: (rows: HuntRow[]) => [...rows].sort((a, b) => b.odds - a.odds),
  },
  fresh: {
    label: "New & rising",
    blurb: "Coins just linked to a GitHub account, and pots filling up right now. Catch them early.",
    pick: (rows: HuntRow[]) =>
      rows
        .filter((r) => r.isNew || (r.perHour ?? 0) > 0 || (r.launchedAt !== null && Date.now() - r.launchedAt < 3 * 86_400_000))
        .sort((a, b) => Number(b.isNew) - Number(a.isNew) || (b.perHour ?? 0) - (a.perHour ?? 0) || (b.launchedAt ?? 0) - (a.launchedAt ?? 0)),
  },
  pots: {
    label: "Biggest pots",
    blurb: "The most SOL sitting unclaimed, from devs who have never claimed.",
    pick: (rows: HuntRow[]) => rows.filter((r) => r.claimedSol === 0).sort((a, b) => b.sol - a.sol),
  },
  hot: {
    label: "Hot coins",
    blurb: "Coins trading the most right now. Every trade adds to the dev's pot.",
    pick: (rows: HuntRow[]) => rows.filter((r) => r.vol24 > 0).sort((a, b) => b.vol24 - a.vol24),
  },
  github: {
    label: "Strong GitHub",
    blurb: "Real code behind the coin: starred repos, forks and recent pushes.",
    pick: (rows: HuntRow[]) => rows.filter((r) => r.bull >= 40).sort((a, b) => b.bull - a.bull),
  },
  repeat: {
    label: "Repeat claimers",
    blurb: "Devs who already know how to claim, with a fresh pot waiting.",
    pick: (rows: HuntRow[]) => rows.filter((r) => r.claimedSol > 0).sort((a, b) => b.sol - a.sol),
  },
} as const;
export type HuntView = keyof typeof HUNT_VIEWS;

