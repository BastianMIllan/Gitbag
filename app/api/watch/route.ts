import { isMint } from "@/lib/logo";
import { watchPing } from "@/lib/watchers";

// A coin page's "still watching" ping. Body: { mint, id, leave? }. Answers { count }.
export async function POST(req: Request) {
  let body: { mint?: unknown; id?: unknown; leave?: unknown };
  try {
    body = JSON.parse((await req.text()).slice(0, 500));
  } catch {
    return Response.json({ error: "bad body" }, { status: 400 });
  }
  const { mint, id } = body;
  if (typeof mint !== "string" || !isMint(mint) || typeof id !== "string" || !/^[a-z0-9]{8,40}$/i.test(id)) {
    return Response.json({ error: "bad input" }, { status: 400 });
  }
  const count = await watchPing(mint, id, body.leave === true);
  return Response.json({ count }, { headers: { "Cache-Control": "no-store" } });
}
