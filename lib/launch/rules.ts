// What a launch form may hold, checked before anything is stored or built. pump.fun's own limits
// (from TwoDegens' on-chain tests): name at most 32 BYTES of UTF-8, ticker 1-10 of A-Z/0-9.
import { MAX_DEV_BUY_SOL } from "./config";

export type LaunchForm = {
  name: string;
  symbol: string;
  description: string;
  github: string; // the dev's GitHub username (or a github.com link to them or a repo of theirs)
  twitter?: string;
  telegram?: string;
  website?: string;
  buySol: number;
};

const CONTROL = /[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g;
const clean = (s: unknown) => String(s ?? "").replace(CONTROL, " ").replace(/\s+/g, " ").trim();

/** A GitHub username out of "name", "@name", "github.com/name" or "github.com/name/repo". */
export function githubLogin(raw: string): string | null {
  let s = clean(raw).replace(/^@/, "");
  const m = s.match(/^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/?#\s]+)/i);
  if (m) s = m[1];
  return /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/.test(s) ? s : null;
}

function link(raw: string, kind: "twitter" | "telegram" | "website"): string | undefined {
  let s = clean(raw);
  if (!s) return undefined;
  if (kind === "twitter") {
    const h = s.replace(/^@/, "").match(/^(?:https?:\/\/)?(?:www\.)?(?:x|twitter)\.com\/([A-Za-z0-9_]{1,15})/i)?.[1] ?? (/^[A-Za-z0-9_]{1,15}$/.test(s.replace(/^@/, "")) ? s.replace(/^@/, "") : null);
    if (h) return `https://x.com/${h}`;
    // A post or community link: keep it if it's on x.com.
    if (/^https:\/\/(?:www\.)?(?:x|twitter)\.com\//i.test(s)) return s;
    throw new Error("The X link should be an @handle or an x.com link.");
  }
  if (kind === "telegram") {
    const h = s.replace(/^@/, "").match(/^(?:https?:\/\/)?(?:www\.)?t\.me\/([A-Za-z0-9_+/-]{2,64})/i)?.[1] ?? (/^[A-Za-z0-9_]{4,32}$/.test(s.replace(/^@/, "")) ? s.replace(/^@/, "") : null);
    if (h) return `https://t.me/${h}`;
    throw new Error("The Telegram link should be a t.me link or a @group name.");
  }
  if (!/^https?:\/\//i.test(s)) s = `https://${s}`;
  try {
    const u = new URL(s);
    if (u.protocol !== "https:" || !u.hostname.includes(".")) throw new Error();
    return u.toString();
  } catch {
    throw new Error("The website should be an https link.");
  }
}

/** Checks and tidies a launch form. Throws an Error naming what to fix. */
export function checkForm(raw: Record<string, unknown>): LaunchForm {
  const name = clean(raw.name);
  if (!name) throw new Error("Give the coin a name.");
  if (Buffer.byteLength(name, "utf8") > 32) throw new Error("The name is too long for pump.fun (32 bytes at most; emoji and accents count extra).");
  const symbol = clean(raw.symbol).replace(/^\$/, "").toUpperCase();
  if (!/^[A-Z0-9]{1,10}$/.test(symbol)) throw new Error("The ticker should be 1 to 10 letters or numbers.");
  const description = clean(raw.description).slice(0, 500);
  const login = githubLogin(String(raw.github ?? ""));
  if (!login) throw new Error("Enter the GitHub username of the dev who gets the fees.");
  const buySol = Number(raw.buySol ?? 0);
  if (!Number.isFinite(buySol) || buySol < 0) throw new Error("The first buy should be a number of SOL (0 for none).");
  if (buySol > MAX_DEV_BUY_SOL) throw new Error(`The first buy can be ${MAX_DEV_BUY_SOL} SOL at most.`);
  return {
    name, symbol, description, github: login, buySol,
    twitter: link(String(raw.twitter ?? ""), "twitter"),
    telegram: link(String(raw.telegram ?? ""), "telegram"),
    website: link(String(raw.website ?? ""), "website"),
  };
}
