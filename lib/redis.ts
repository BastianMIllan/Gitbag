// A tiny client for Upstash Redis over its REST API (what Vercel's Marketplace "Upstash Redis" adds).
// Used for things every server must share: the live chat and the "watching now" counts. Without the
// store's env vars, callers fall back to keeping data in this server's memory.

const URL_ = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
const TOKEN = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;

export const hasRedis = Boolean(URL_ && TOKEN);

/** Runs several commands in one round trip and returns each one's result. */
export async function redisPipeline(cmds: (string | number)[][]): Promise<unknown[]> {
  const r = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { Authorization: `Bearer ${TOKEN}`, "Content-Type": "application/json" },
    body: JSON.stringify(cmds.map((c) => c.map(String))),
    cache: "no-store",
    signal: AbortSignal.timeout(3000),
  });
  if (!r.ok) throw new Error(`store answered ${r.status}`);
  const out = (await r.json()) as { result?: unknown; error?: string }[];
  return out.map((x) => {
    if (x.error) throw new Error("store command failed");
    return x.result;
  });
}
