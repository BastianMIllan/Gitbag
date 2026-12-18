// Launchpad settings. Everything here is public.

/** GitBag's wallet: it gets LAUNCH_FEE_BPS of every launched coin's creator fees, forever. */
export const LAUNCH_FEE_WALLET = process.env.LAUNCH_FEE_WALLET || "9iCnpLVmwMBTP4yKDgbPAA6fQKFBi4oBrDjgpQkePooA";
/** 1% of the creator fees to GitBag; the GitHub dev gets the rest (99%). */
export const LAUNCH_FEE_BPS = 100;
/** pump.fun's id for GitHub in its social fee accounts (0 pump, 1 X, 2 GitHub). */
export const PLATFORM_GITHUB = 2;
/** The most a launcher may put into the first buy, in SOL. */
export const MAX_DEV_BUY_SOL = 10;
/** Logos: what pump.fun's create page accepts (never SVG). Vercel caps a request body at 4.5 MB. */
export const LOGO_MAX_BYTES = 4 * 1024 * 1024;

/**
 * The site's public address. A coin's metadata link is written on-chain forever, so it must be a real
 * https domain (never localhost). Set NEXT_PUBLIC_SITE_URL to your permanent domain before launching.
 */
export function siteUrl(): string | null {
  const raw = process.env.NEXT_PUBLIC_SITE_URL || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "");
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:" || /^(localhost|127\.|0\.0\.0\.0|\[::1\])/.test(u.hostname)) return null;
    return u.origin;
  } catch {
    return null;
  }
}
