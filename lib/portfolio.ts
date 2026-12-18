// A wallet's portfolio: SOL, every coin it holds (with price and value), and its trades read from its
// recent transactions, so each coin gets what was bought, what was sold and the profit or loss.
// Trades are worked out from balance changes: a transaction where the wallet's SOL went down and one
// coin went up is a buy of that coin, and the other way round is a sell. That covers pump.fun, Jupiter,
// Raydium, Meteora and the rest without knowing each program.
import { rpc, rpcMany } from "./rpc";
import { solPriceUsd, tokenMarkets } from "./enrich";

const WSOL = "So11111111111111111111111111111111111111112";
const TOKEN = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
const TOKEN_2022 = "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb";
/** How many of the wallet's latest transactions are read for trades. */
export const HISTORY_TXS = 150;
const DUST_SOL = 0.000_01;
const MAX_PRICED = 150;
/** Dollar stablecoins, counted as cash rather than as coins. */
const STABLES = new Set([
  "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", // USDC
  "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB", // USDT
  "USD1ttGY1N17NEEHLmELoaybftRBUSErhqYiQzvEmuB", // USD1
]);

export type Trade = { sig: string; at: number; mint: string; side: "buy" | "sell"; sol: number; tokens: number };

export type Position = {
  mint: string;
  symbol: string;
  name: string;
  image: string | null;
  amount: number; // held now
  priceUsd: number | null;
  valueUsd: number | null;
  valueSol: number | null;
  marketCap: number | null;
  boughtSol: number;
  boughtTokens: number;
  soldSol: number;
  soldTokens: number;
  realizedSol: number; // from sells, against the average buy price
  costSol: number; // what the coins still held cost, as far as the history shows
  unrealizedSol: number | null; // what's held now, against what it cost
  pnlSol: number | null; // realized + unrealized
  pnlPct: number | null;
  firstAt: number | null; // first buy seen (ms)
  lastAt: number | null; // latest trade seen (ms)
};

export type Window = { volumeSol: number; realizedSol: number; trades: number; wins: number };

export type WalletPortfolio = {
  address: string;
  sol: number;
  tokensValueSol: number;
  stableUsd: number; // USDC, USDT and USD1 held
  daily: Record<string, number>; // realized SOL per day (UTC, "YYYY-MM-DD")
  positions: Position[]; // coins held now, most valuable first
  hiddenCount: number; // coins held but not listed (dust, spam or unpriced)
  closed: Position[]; // coins traded in the history read but no longer held
  trades: Trade[]; // newest first
  windows: { "1d": Window; "7d": Window; "30d": Window; all: Window };
  historyFrom: number | null; // oldest transaction read (ms)
};

type ParsedTx = {
  blockTime: number | null;
  meta: {
    err: unknown;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: TokBal[];
    postTokenBalances?: TokBal[];
  } | null;
  transaction: { message: { accountKeys: ({ pubkey: string } | string)[] } };
};
type TokBal = { accountIndex: number; mint: string; owner?: string; uiTokenAmount: { uiAmount: number | null; decimals: number; amount: string } };

// Transactions never change once confirmed, so each one is read once per server instance.
const txMemo = new Map<string, Trade | null>();
const MEMO_MAX = 20_000;

function tradeOf(sig: string, tx: ParsedTx | null, owner: string): Trade | null {
  if (!tx?.meta || tx.meta.err) return null;
  const keys = tx.transaction.message.accountKeys.map((k) => (typeof k === "string" ? k : k.pubkey));
  const i = keys.indexOf(owner);
  let solDelta = i >= 0 ? (tx.meta.postBalances[i] - tx.meta.preBalances[i]) / 1e9 : 0;
  const deltas = new Map<string, number>();
  const add = (b: TokBal, sign: 1 | -1) => {
    if (b.owner !== owner) return;
    deltas.set(b.mint, (deltas.get(b.mint) ?? 0) + sign * (b.uiTokenAmount.uiAmount ?? 0));
  };
  tx.meta.preTokenBalances?.forEach((b) => add(b, -1));
  tx.meta.postTokenBalances?.forEach((b) => add(b, 1));
  // Wrapped SOL counts as SOL.
  solDelta += deltas.get(WSOL) ?? 0;
  deltas.delete(WSOL);
  const moved = [...deltas].filter(([, d]) => Math.abs(d) > 0);
  if (moved.length !== 1 || Math.abs(solDelta) < DUST_SOL) return null;
  const [mint, tokens] = moved[0];
  if (tokens > 0 && solDelta < 0) return { sig, at: (tx.blockTime ?? 0) * 1000, mint, side: "buy", sol: -solDelta, tokens };
  if (tokens < 0 && solDelta > 0) return { sig, at: (tx.blockTime ?? 0) * 1000, mint, side: "sell", sol: solDelta, tokens: -tokens };
  return null;
}

async function tradesOf(owner: string): Promise<{ trades: Trade[]; from: number | null }> {
  const sigs = await rpc<{ signature: string; blockTime: number | null; err: unknown }[]>("getSignaturesForAddress", [owner, { limit: HISTORY_TXS }]);
  const ok = sigs.filter((s) => !s.err);
  const todo = ok.filter((s) => !txMemo.has(s.signature));
  const got = await rpcMany<ParsedTx>(
    todo.map((s) => ["getTransaction", [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 1, commitment: "confirmed" }]]),
    6,
  );
  todo.forEach((s, k) => {
    // A failed read (null) is retried next time rather than remembered.
    if (got[k] === null) return;
    if (txMemo.size > MEMO_MAX) txMemo.clear();
    txMemo.set(s.signature, tradeOf(s.signature, got[k], owner));
  });
  const trades = ok.map((s) => txMemo.get(s.signature)).filter((t): t is Trade => Boolean(t));
  const last = sigs[sigs.length - 1];
  return { trades, from: last?.blockTime ? last.blockTime * 1000 : null };
}

async function balancesOf(owner: string): Promise<{ sol: number; tokens: Map<string, number> }> {
  type Acc = { account: { data: { parsed: { info: { mint: string; tokenAmount: { uiAmount: number | null } } } } } };
  const [bal, a, b] = await Promise.all([
    rpc<{ value: number }>("getBalance", [owner, { commitment: "confirmed" }]),
    rpc<{ value: Acc[] }>("getTokenAccountsByOwner", [owner, { programId: TOKEN }, { encoding: "jsonParsed", commitment: "confirmed" }]),
    rpc<{ value: Acc[] }>("getTokenAccountsByOwner", [owner, { programId: TOKEN_2022 }, { encoding: "jsonParsed", commitment: "confirmed" }]),
  ]);
  const tokens = new Map<string, number>();
  for (const acc of [...a.value, ...b.value]) {
    const { mint, tokenAmount } = acc.account.data.parsed.info;
    const n = tokenAmount.uiAmount ?? 0;
    if (n > 0 && mint !== WSOL) tokens.set(mint, (tokens.get(mint) ?? 0) + n);
  }
  return { sol: bal.value / 1e9, tokens };
}

const emptyWindow = (): Window => ({ volumeSol: 0, realizedSol: 0, trades: 0, wins: 0 });

export async function walletPortfolio(owner: string): Promise<WalletPortfolio> {
  const [{ sol, tokens }, { trades, from }] = await Promise.all([balancesOf(owner), tradesOf(owner)]);
  return buildPortfolio(owner, sol, tokens, trades, from);
}

/** Works out positions, profit and windows from balances and trades (newest first). */
export async function buildPortfolio(owner: string, sol: number, held: Map<string, number>, trades: Trade[], from: number | null): Promise<WalletPortfolio> {
  const solUsd = await solPriceUsd();
  const tokens = new Map(held);
  let stableUsd = 0;
  for (const m of STABLES) {
    stableUsd += tokens.get(m) ?? 0;
    tokens.delete(m);
  }
  const daily: Record<string, number> = {};

  // Walk the trades oldest first, keeping an average cost per coin, so each sell's profit is known.
  type Book = { boughtSol: number; boughtTokens: number; soldSol: number; soldTokens: number; realized: number; held: number; cost: number; firstAt: number | null; lastAt: number | null };
  const books = new Map<string, Book>();
  const now = Date.now();
  const windows = { "1d": emptyWindow(), "7d": emptyWindow(), "30d": emptyWindow(), all: emptyWindow() };
  const spans: [keyof typeof windows, number][] = [["1d", 864e5], ["7d", 7 * 864e5], ["30d", 30 * 864e5], ["all", Infinity]];
  for (const t of [...trades].reverse()) {
    if (STABLES.has(t.mint)) continue;
    const b = books.get(t.mint) ?? { boughtSol: 0, boughtTokens: 0, soldSol: 0, soldTokens: 0, realized: 0, held: 0, cost: 0, firstAt: null, lastAt: null };
    let realized = 0;
    if (t.side === "buy") {
      b.boughtSol += t.sol;
      b.boughtTokens += t.tokens;
      b.held += t.tokens;
      b.cost += t.sol;
      b.firstAt ??= t.at;
    } else {
      b.soldSol += t.sol;
      b.soldTokens += t.tokens;
      // Coins bought before the history we read have no known cost: count their sale as pure profit.
      const known = Math.min(t.tokens, b.held);
      const costOut = b.held > 0 ? (b.cost * known) / b.held : 0;
      realized = t.sol - costOut;
      b.realized += realized;
      b.cost -= costOut;
      b.held -= known;
      const day = new Date(t.at).toISOString().slice(0, 10);
      daily[day] = (daily[day] ?? 0) + realized;
    }
    b.lastAt = t.at;
    books.set(t.mint, b);
    for (const [k, span] of spans) {
      if (now - t.at > span) continue;
      const w = windows[k];
      w.volumeSol += t.sol;
      w.trades++;
      if (t.side === "sell") {
        w.realizedSol += realized;
        if (realized > 0) w.wins++;
      }
    }
  }

  // Price coins traded in the history first, then the biggest holdings, so airdropped spam doesn't
  // crowd out what matters. Coins past the limit are counted but not listed.
  const byAmount = [...tokens.keys()].filter((m) => !books.has(m)).sort((x, y) => (tokens.get(y) ?? 0) - (tokens.get(x) ?? 0));
  const mints = [...books.keys(), ...byAmount].slice(0, MAX_PRICED);
  const markets = mints.length ? await tokenMarkets(mints) : new Map();
  const position = (mint: string): Position => {
    const m = markets.get(mint);
    const b = books.get(mint);
    const amount = tokens.get(mint) ?? 0;
    const priceUsd = m?.priceUsd ?? null;
    const valueUsd = priceUsd !== null ? priceUsd * amount : null;
    const valueSol = valueUsd !== null && solUsd ? valueUsd / solUsd : null;
    // What the coins still held cost, as far as the history shows (none if they came from elsewhere).
    const heldKnown = b ? Math.min(b.held, amount) : 0;
    const costHeld = b && b.held > 0 ? (b.cost * heldKnown) / b.held : 0;
    const unrealizedSol = valueSol !== null && heldKnown > 0 ? (valueSol * heldKnown) / Math.max(amount, 1e-12) - costHeld : null;
    const realizedSol = b?.realized ?? 0;
    const pnlSol = b ? realizedSol + (unrealizedSol ?? 0) : null;
    return {
      mint,
      symbol: m?.symbol ?? mint.slice(0, 4),
      name: m?.name ?? "",
      image: m?.image ?? null,
      amount,
      priceUsd,
      valueUsd,
      valueSol,
      marketCap: m?.marketCap ?? null,
      boughtSol: b?.boughtSol ?? 0,
      boughtTokens: b?.boughtTokens ?? 0,
      soldSol: b?.soldSol ?? 0,
      soldTokens: b?.soldTokens ?? 0,
      realizedSol,
      costSol: costHeld,
      unrealizedSol,
      pnlSol,
      pnlPct: pnlSol !== null && b && b.boughtSol > 0 ? (pnlSol / b.boughtSol) * 100 : null,
      firstAt: b?.firstAt ?? null,
      lastAt: b?.lastAt ?? null,
    };
  };

  const all = [...tokens.keys()].filter((m) => mints.includes(m)).map(position);
  // Listed: anything traded here, or worth at least $1. The rest is dust or unpriced spam.
  const listed = all.filter((p) => books.has(p.mint) || (p.valueUsd ?? 0) >= 1);
  const positions = listed.sort((x, y) => (y.valueUsd ?? -1) - (x.valueUsd ?? -1) || (y.lastAt ?? 0) - (x.lastAt ?? 0));
  const closed = [...books.keys()].filter((m) => !tokens.has(m) && mints.includes(m)).map(position).sort((x, y) => (y.lastAt ?? 0) - (x.lastAt ?? 0));
  const tokensValueSol = positions.reduce((s, p) => s + (p.valueSol ?? 0), 0);
  return { address: owner, sol, tokensValueSol, stableUsd, daily, hiddenCount: tokens.size - positions.length, positions, closed, trades: trades.filter((t) => !STABLES.has(t.mint)), windows, historyFrom: from };
}
