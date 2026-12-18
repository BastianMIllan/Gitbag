import { addMessage, allowPost, cleanText, maxFor, NAME_RE, recentMessages } from "@/lib/chat";
import { isMint } from "@/lib/logo";

// The live chat (room "global", the default) and each coin's Thesis posts (room = the coin's address).
// GET ?room=&after=<ms>: messages newer than that. POST { room, name, text }: send one.

const roomOf = (v: unknown) => (typeof v === "string" && isMint(v) ? v : typeof v !== "string" || v === "" || v === "global" ? "global" : null);

export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const room = roomOf(q.get("room") ?? "global");
  if (!room) return Response.json({ error: "Bad room" }, { status: 400 });
  const after = Number(q.get("after")) || 0;
  const messages = await recentMessages(room, after);
  return Response.json({ messages }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(req: Request) {
  let body: { room?: unknown; name?: unknown; text?: unknown };
  try {
    body = JSON.parse((await req.text()).slice(0, 4000));
  } catch {
    return Response.json({ error: "Bad message" }, { status: 400 });
  }
  const room = roomOf(body.room ?? "global");
  if (!room) return Response.json({ error: "Bad room" }, { status: 400 });
  const name = typeof body.name === "string" ? body.name.trim() : "";
  const max = maxFor(room);
  const text = typeof body.text === "string" ? cleanText(body.text, max) : null;
  if (!NAME_RE.test(name)) return Response.json({ error: "Pick a name of 2–20 letters or numbers" }, { status: 400 });
  if (!text) return Response.json({ error: `Messages can be up to ${max} characters` }, { status: 400 });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || req.headers.get("x-real-ip") || "local";
  if (!allowPost(ip)) return Response.json({ error: "Slow down a little" }, { status: 429 });
  const message = await addMessage(room, name, text);
  return Response.json({ message }, { headers: { "Cache-Control": "no-store" } });
}
