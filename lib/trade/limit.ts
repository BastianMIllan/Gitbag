// A simple per-visitor limit for the trade routes (by IP, on this server): enough for fast traders and
// multi-wallet trades, not enough to hammer our RPC.
const hits = new Map<string, number[]>();
export function allowTrade(req: Request, kind: string, perMinute = 90): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  const key = `${kind}:${ip}`;
  const now = Date.now();
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= perMinute) return false;
  recent.push(now);
  if (hits.size > 20_000) hits.clear();
  hits.set(key, recent);
  return true;
}

/** Errors that are safe to show: ours are plain sentences; RPC internals never leave the server. */
export function publicError(e: unknown, fallback: string): string {
  const msg = e instanceof Error ? e.message : "";
  if (!msg || /^RPC |https?:\/\/|fetch failed|timeout|ECONN|429/i.test(msg)) return "Solana is busy right now. Try again in a moment.";
  if (msg.length > 160 || /Error:|at \w+ \(|undefined|null|NaN/.test(msg)) return fallback;
  return msg;
}
