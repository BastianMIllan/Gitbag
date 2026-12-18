// Message rooms: the site-wide live chat ("global") and each coin's Thesis posts (room = the coin's
// address). The last 200 messages per room are kept in Redis when it's set up (shared by every server),
// otherwise in this server's memory (fine locally; on Vercel each server would see its own).

import { hasRedis, redisPipeline } from "./redis";

export type ChatMessage = { id: string; at: number; name: string; text: string };

const KEEP = 200;
const keyFor = (room: string) => (room === "global" ? "chat:v1" : `thesis:v1:${room}`);
const memRooms = new Map<string, ChatMessage[]>();
const memFor = (room: string) => {
  let m = memRooms.get(room);
  if (!m) memRooms.set(room, (m = []));
  return m;
};

export const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_ .-]{1,19}$/;
export const MAX_TEXT = 280;
export const MAX_THESIS = 600;
export const maxFor = (room: string) => (room === "global" ? MAX_TEXT : MAX_THESIS);

/** Strips control characters and squeezes whitespace; returns null if nothing usable is left. */
export function cleanText(raw: string, max = MAX_TEXT): string | null {
  // eslint-disable-next-line no-control-regex
  const t = raw.replace(/[\u0000-\u001f\u007f​-‏‪-‮⁦-⁩]/g, " ").replace(/\s+/g, " ").trim();
  return t && t.length <= max ? t : null;
}

export async function addMessage(room: string, name: string, text: string): Promise<ChatMessage> {
  const KEY = keyFor(room);
  const mem = memFor(room);
  const m: ChatMessage = { id: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`, at: Date.now(), name, text };
  if (hasRedis) {
    try {
      await redisPipeline([["LPUSH", KEY, JSON.stringify(m)], ["LTRIM", KEY, 0, KEEP - 1]]);
      return m;
    } catch {
      /* fall through to memory */
    }
  }
  mem.unshift(m);
  mem.length = Math.min(mem.length, KEEP);
  return m;
}

/** Messages newer than `after` (ms), oldest first; the latest 50 when `after` is 0. */
export async function recentMessages(room: string, after: number): Promise<ChatMessage[]> {
  const KEY = keyFor(room);
  let list: ChatMessage[] = memFor(room);
  if (hasRedis) {
    try {
      const [raw] = await redisPipeline([["LRANGE", KEY, 0, 49]]);
      list = (raw as string[]).map((s) => JSON.parse(s) as ChatMessage);
    } catch {
      /* use memory */
    }
  }
  return list.slice(0, 50).filter((m) => m.at > after).reverse();
}

// Anti-spam: one message every 3 seconds and 12 a minute per visitor (by IP), on this server.
const hits = new Map<string, number[]>();
export function allowPost(ip: string): boolean {
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  if (recent.length >= 12 || (recent.length && now - recent[recent.length - 1] < 3000)) return false;
  recent.push(now);
  if (hits.size > 10_000) hits.clear();
  hits.set(ip, recent);
  return true;
}
