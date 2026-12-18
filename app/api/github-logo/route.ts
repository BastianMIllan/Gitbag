import { githubRepoLogo, GITHUB_IMAGE_HOST } from "@/lib/enrich";

// The Launch form's logo for a picked repo: GET ?repo=owner/name → the image itself (PNG, JPG, GIF or
// WebP, 4 MB at most), with X-Logo-Source: readme | avatar. Only GitHub's own image hosts
// are ever fetched, redirects included.
const TYPES = /^image\/(png|jpeg|gif|webp)$/i;
const MAX = 4 * 1024 * 1024;

async function fetchImage(url: string): Promise<Response | null> {
  let u = url;
  for (let hop = 0; hop < 4; hop++) {
    const host = new URL(u).hostname;
    if (!GITHUB_IMAGE_HOST.test(host)) return null;
    const res = await fetch(u, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(8000) });
    if (res.status >= 300 && res.status < 400 && res.headers.get("location")) {
      u = new URL(res.headers.get("location")!, u).toString();
      continue;
    }
    return res.ok ? res : null;
  }
  return null;
}

export async function GET(req: Request) {
  const m = (new URL(req.url).searchParams.get("repo") ?? "").match(/^([A-Za-z0-9-]{1,39})\/([\w.-]{1,100})$/);
  if (!m) return new Response("bad repo", { status: 400 });
  const tries = await githubRepoLogo(m[1], m[2]);
  for (const t of tries) {
    const res = await fetchImage(t.url).catch(() => null);
    const type = res?.headers.get("content-type")?.split(";")[0] ?? "";
    if (!res || !TYPES.test(type)) continue;
    const buf = await res.arrayBuffer();
    if (buf.byteLength === 0 || buf.byteLength > MAX) continue;
    // A README picture only counts as a logo if it's roughly square (banners and screenshots aren't).
    if (t.source === "readme") {
      const d = imageSize(new Uint8Array(buf));
      if (!d || d.w / d.h < 0.75 || d.w / d.h > 1.33) continue;
    }
    return new Response(buf, { headers: { "content-type": type, "x-logo-source": t.source, "cache-control": "public, max-age=3600" } });
  }
  return new Response("no logo", { status: 404 });
}

/** Width and height from a PNG, GIF, JPEG or WebP header, or null. */
function imageSize(b: Uint8Array): { w: number; h: number } | null {
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u16le = (i: number) => b[i] | (b[i + 1] << 8);
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  if (b[0] === 0x89 && b[1] === 0x50) return { w: u32(16), h: u32(20) };
  if (b[0] === 0x47 && b[1] === 0x49) return { w: u16le(6), h: u16le(8) };
  if (b[0] === 0x52 && b[1] === 0x49 && b[8] === 0x57) {
    const kind = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (kind === "VP8X") return { w: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), h: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (kind === "VP8 ") return { w: u16le(26) & 0x3fff, h: u16le(28) & 0x3fff };
    if (kind === "VP8L") { const v = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24); return { w: (v & 0x3fff) + 1, h: ((v >> 14) & 0x3fff) + 1 }; }
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const mk = b[i + 1];
      if (mk >= 0xc0 && mk <= 0xcf && mk !== 0xc4 && mk !== 0xc8 && mk !== 0xcc) return { h: u16(i + 5), w: u16(i + 7) };
      i += 2 + u16(i + 2);
    }
  }
  return null;
}
