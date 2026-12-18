import { unstable_cache } from "next/cache";
import { PublicKey } from "@solana/web3.js";
import { createHash } from "node:crypto";
import { rpc } from "./rpc";

// Token name/symbol/logo straight from the coin's on-chain metadata, which is what pump.fun itself
// shows. Older pump.fun coins use a Metaplex metadata account; newer ones keep it in the Token-2022
// mint's metadata extension. Used when DexScreener has no logo (or no market at all).
const METAPLEX = new PublicKey("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
const TOKEN_METADATA_EXT = 19;

export type TokenMeta = { mint: string; name: string; symbol: string; image: string | null };

function clean(s: string) {
  return s.replace(/\0/g, "").trim();
}

function readStr(b: Buffer, o: number): [string, number] {
  const n = b.readUInt32LE(o);
  return [clean(b.subarray(o + 4, o + 4 + n).toString("utf8")), o + 4 + n];
}

function parseMetaplex(b: Buffer) {
  // key u8, update_authority, mint, name, symbol, uri
  let o = 1 + 32 + 32;
  const [name, o1] = readStr(b, o);
  const [symbol, o2] = readStr(b, o1);
  const [uri] = readStr(b, o2);
  return { name, symbol, uri };
}

function parseToken2022(b: Buffer) {
  if (b.length <= 166) return null;
  let o = 166; // 82-byte mint, padding to 165, account type byte
  while (o + 4 <= b.length) {
    const type = b.readUInt16LE(o);
    const len = b.readUInt16LE(o + 2);
    if (type === TOKEN_METADATA_EXT) {
      let p = o + 4 + 64; // update_authority, mint
      const [name, p1] = readStr(b, p);
      const [symbol, p2] = readStr(b, p1);
      const [uri] = readStr(b, p2);
      return { name, symbol, uri };
    }
    if (type === 0 && len === 0) break;
    o += 4 + len;
  }
  return null;
}

// ipfs.io, dweb.link, nftstorage.link and Pinata answer 429 to servers and 4everland often times out;
// filebase and ipfs-lens serve directly (tested Dec 2026).
const IPFS_GATEWAYS = ["https://ipfs.filebase.io/ipfs/", "https://gw.ipfs-lens.dev/ipfs/", "https://4everland.io/ipfs/"];

export function cidPath(u: string): string | null {
  if (u.startsWith("ipfs://")) return u.slice(7).replace(/^ipfs\//, "");
  const m = u.match(/\/ipfs\/(.+)$/);
  return m ? m[1] : null;
}

/** Rewrite any IPFS link to the first working gateway; other URLs pass through. */
export function ipfsToHttp(u: string, gateway = 0) {
  const p = cidPath(u);
  return p ? IPFS_GATEWAYS[gateway] + p : u;
}

async function imageFromUri(uri: string): Promise<string | null> {
  if (!/^(https?|ipfs):\/\//.test(uri)) return null;
  const tries = cidPath(uri) ? IPFS_GATEWAYS.map((_, i) => ipfsToHttp(uri, i)) : [uri];
  for (const url of tries) {
    try {
      const res = await fetch(url, { next: { revalidate: 86400 }, signal: AbortSignal.timeout(5000) });
      if (!res.ok) continue;
      const j = (await res.json()) as { image?: string };
      return j.image ? ipfsToHttp(j.image) : null;
    } catch {
      /* try next gateway */
    }
  }
  return null;
}

export async function loadMeta(mints: string[]): Promise<TokenMeta[]> {
  const out: TokenMeta[] = [];
  for (let i = 0; i < mints.length; i += 50) {
    const chunk = mints.slice(i, i + 50);
    const metaPdas = chunk.map(
      (m) => PublicKey.findProgramAddressSync([Buffer.from("metadata"), METAPLEX.toBuffer(), new PublicKey(m).toBuffer()], METAPLEX)[0].toBase58(),
    );
    const res = await rpc<{ value: ({ data: [string, string] } | null)[] }>("getMultipleAccounts", [
      [...metaPdas, ...chunk],
      { encoding: "base64" },
    ]);
    const found = await Promise.all(
      chunk.map(async (mint, j) => {
        const mp = res.value[j];
        const mintAcc = res.value[chunk.length + j];
        let parsed: { name: string; symbol: string; uri: string } | null = null;
        try {
          if (mp) parsed = parseMetaplex(Buffer.from(mp.data[0], "base64"));
          else if (mintAcc) parsed = parseToken2022(Buffer.from(mintAcc.data[0], "base64"));
        } catch {
          parsed = null;
        }
        if (!parsed) return null;
        return { mint, name: parsed.name, symbol: parsed.symbol, image: await imageFromUri(parsed.uri) };
      }),
    );
    for (const f of found) if (f) out.push(f);
  }
  return out;
}

// Remembered per coin on this server: names and logos almost never change, so only new coins are looked up.
const META_TTL_MS = 6 * 60 * 60 * 1000;
const NO_LOGO_TTL_MS = 10 * 60 * 1000; // a logo host may just have been slow; try again sooner
const metaMemo = new Map<string, { at: number; meta: TokenMeta | null }>();

/** One RPC call per 50 new mints plus one metadata JSON fetch each; the set is also cached a day. */
export async function tokenMeta(mints: string[]): Promise<Map<string, TokenMeta>> {
  const out = new Map<string, TokenMeta>();
  const now = Date.now();
  const missing: string[] = [];
  for (const mint of [...new Set(mints)].sort()) {
    const hit = metaMemo.get(mint);
    const ttl = hit?.meta && !hit.meta.image ? NO_LOGO_TTL_MS : META_TTL_MS;
    if (hit && now - hit.at < ttl) {
      if (hit.meta) out.set(mint, hit.meta);
    } else missing.push(mint);
  }
  if (missing.length === 0) return out;
  const key = createHash("sha1").update(missing.join(",")).digest("hex");
  try {
    const list = await unstable_cache(() => loadMeta(missing), ["token-meta-v3", key], { revalidate: 86400 })();
    const found = new Map(list.map((m) => [m.mint, m]));
    if (metaMemo.size > 5000) metaMemo.clear();
    for (const mint of missing) {
      const meta = found.get(mint) ?? null;
      metaMemo.set(mint, { at: Date.now(), meta });
      if (meta) out.set(mint, meta);
    }
  } catch {
    /* names and logos are optional */
  }
  return out;
}
