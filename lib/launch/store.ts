// Where a launched coin's logo and metadata JSON live. Both are linked from the coin on-chain forever,
// and pump.fun copies the logo the moment the coin exists, so they're stored BEFORE the launch is built.
// Storage is Vercel Blob (public, permanent URLs). Add a Blob store to the Vercel project (Storage tab):
// it sets BLOB_READ_WRITE_TOKEN. Without it, launches can only be dry-run.
import { put } from "@vercel/blob";
import { randomBytes } from "node:crypto";

export const hasStorage = Boolean(process.env.BLOB_READ_WRITE_TOKEN);

export type CoinMeta = {
  name: string;
  symbol: string;
  description: string;
  image: string;
  showName: true;
  createdOn: string;
  twitter?: string;
  telegram?: string;
  website?: string;
};

/** What kind of picture these bytes are, from their first bytes (never trust the browser's label). */
export function imageType(b: Buffer): { ext: string; mime: string } | null {
  if (b.length > 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { ext: "png", mime: "image/png" };
  if (b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { ext: "jpg", mime: "image/jpeg" };
  if (b.length > 6 && /^GIF8[79]a$/.test(b.subarray(0, 6).toString("latin1"))) return { ext: "gif", mime: "image/gif" };
  if (b.length > 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return { ext: "webp", mime: "image/webp" };
  return null;
}

/** A short random id for one launch's files. */
export const newLaunchId = () => randomBytes(6).toString("base64url");

/**
 * Stores the logo, then the metadata JSON pointing at it. Returns the metadata URL (the coin's `uri`).
 * With no storage configured, returns a placeholder for dry runs only.
 */
export async function storeCoin(
  id: string,
  logo: Buffer,
  meta: Omit<CoinMeta, "image">,
): Promise<{ uri: string; image: string; dryOnly: boolean }> {
  const kind = imageType(logo);
  if (!kind) throw new Error("The logo must be a PNG, JPG, GIF or WebP picture.");
  if (!hasStorage) {
    const image = `https://example.invalid/c/${id}.${kind.ext}`;
    return { uri: `https://example.invalid/c/${id}.json`, image, dryOnly: true };
  }
  const img = await put(`c/${id}.${kind.ext}`, logo, {
    access: "public", contentType: kind.mime, addRandomSuffix: false, cacheControlMaxAge: 31536000,
  });
  const json: CoinMeta = { ...meta, image: img.url };
  const doc = await put(`c/${id}.json`, JSON.stringify(json), {
    access: "public", contentType: "application/json", addRandomSuffix: false, cacheControlMaxAge: 300,
  });
  return { uri: doc.url, image: img.url, dryOnly: false };
}
