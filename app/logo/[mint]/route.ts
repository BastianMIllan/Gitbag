import { unstable_cache } from "next/cache";
import { isMint, logoSources, noteMiss } from "@/lib/logo";

// Every coin logo is served from our own address, /logo/<mint>. The first request finds and fetches
// the image; the response is then kept by the CDN for a month, so every later visitor gets it instantly
// without anyone asking DexScreener, IPFS or our RPC again.

const KEEP = "public, max-age=86400, s-maxage=2592000, stale-while-revalidate=604800";
// Browsers never keep a "no logo" answer (it may come back soon); the CDN keeps it 10 minutes.
const MISS = "public, max-age=0, s-maxage=600";
const MAX_BYTES = 8 * 1024 * 1024;
const SIZE = 96; // cards show logos at 24 to 40 px; 96 stays sharp on high-DPI screens

/**
 * Shrink to a small square WebP (a few KB instead of up to megabytes from IPFS). Animated GIFs keep
 * their animation. If the image library isn't available, the original is passed through unchanged.
 */
async function shrink(raw: Buffer, type: string): Promise<{ body: Buffer; contentType: string }> {
  try {
    const sharp = (await import("sharp")).default;
    const body = await sharp(raw, { animated: type === "image/gif", limitInputPixels: 40_000_000 })
      .resize(SIZE, SIZE, { fit: "cover" })
      .webp({ quality: 82 })
      .toBuffer();
    return { body, contentType: "image/webp" };
  } catch {
    return { body: raw, contentType: type };
  }
}

/** Try each known source until one gives back a real picture; the small result is stored for a month. */
async function renderLogo(mint: string): Promise<{ b64: string; contentType: string }> {
  for (const src of await logoSources(mint)) {
    try {
      const res = await fetch(src, { cache: "no-store", redirect: "follow", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(8000) });
      const type = res.headers.get("content-type") ?? "";
      if (!res.ok || !type.startsWith("image/")) continue;
      const raw = Buffer.from(await res.arrayBuffer());
      if (raw.byteLength > MAX_BYTES) continue;
      const { body, contentType } = await shrink(raw, type);
      // Anything still big (the image library missing, or a long animation) isn't stored, only served.
      if (body.byteLength > 1_000_000) continue;
      return { b64: body.toString("base64"), contentType };
    } catch {
      /* next source */
    }
  }
  throw new Error("no working logo source"); // not cached: tried again after the short miss memo
}

export async function GET(_req: Request, { params }: { params: Promise<{ mint: string }> }) {
  const { mint } = await params;
  if (!isMint(mint)) return new Response(null, { status: 404, headers: { "cache-control": MISS } });

  try {
    const { b64, contentType } = await unstable_cache(() => renderLogo(mint), ["logo-img-v4", mint], { revalidate: 30 * 86400 })();
    return new Response(new Uint8Array(Buffer.from(b64, "base64")), {
      headers: {
        "content-type": contentType,
        "cache-control": KEEP,
        // An SVG logo can't run scripts when opened from our domain.
        "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; sandbox",
        "x-content-type-options": "nosniff",
      },
    });
  } catch {
    noteMiss(mint);
    return new Response(null, { status: 404, headers: { "cache-control": MISS } });
  }
}
