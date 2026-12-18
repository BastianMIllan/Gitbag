// Counts how many people have a coin's page open right now.
// Each open tab sends a small "still here" ping every 15 seconds; a tab counts while its last ping is
// under 40 seconds old. With a Redis store (Upstash, e.g. added from the Vercel Marketplace) the count
// is shared by every server; without one it's kept in this server's memory, which is exact locally but
// only approximate on Vercel, where visitors can land on different servers.

import { hasRedis, redisPipeline } from "./redis";

const WINDOW_MS = 40_000;

const mem = new Map<string, Map<string, number>>();

function memCount(mint: string, id: string, leaving: boolean): number {
  const now = Date.now();
  let tabs = mem.get(mint);
  if (!tabs) mem.set(mint, (tabs = new Map()));
  if (leaving) tabs.delete(id);
  else tabs.set(id, now);
  for (const [k, t] of tabs) if (now - t > WINDOW_MS) tabs.delete(k);
  if (tabs.size === 0) mem.delete(mint);
  return tabs.size;
}

async function redisCount(mint: string, id: string, leaving: boolean): Promise<number> {
  const now = Date.now();
  const key = `watch:${mint}`;
  const out = await redisPipeline([
    leaving ? ["ZREM", key, id] : ["ZADD", key, now, id],
    ["ZREMRANGEBYSCORE", key, 0, now - WINDOW_MS],
    ["ZCARD", key],
    ["PEXPIRE", key, WINDOW_MS * 3],
  ]);
  return Number(out[2] ?? 0);
}

/** Records a ping (or a goodbye) from one tab and returns how many tabs are watching this coin. */
export async function watchPing(mint: string, id: string, leaving = false): Promise<number> {
  if (hasRedis) {
    try {
      return await redisCount(mint, id, leaving);
    } catch {
      /* store unreachable: fall back to this server's own count */
    }
  }
  return memCount(mint, id, leaving);
}
