import { allowPost } from "@/lib/chat";
import { githubByLogin } from "@/lib/enrich";
import { checkForm } from "@/lib/launch/rules";
import { LOGO_MAX_BYTES, siteUrl } from "@/lib/launch/config";
import { hasStorage, newLaunchId, storeCoin } from "@/lib/launch/store";
import { prepareLaunch } from "@/lib/launch/build";
import { decodeTx } from "@/lib/launch/tx";
import { seal } from "@/lib/launch/seal";

// POST multipart form: launcher (wallet address), github, name, symbol, description, twitter, telegram,
// website, buySol, logo (file). Stores the logo and metadata, builds and dry-runs the launch, and hands
// back the transaction (signed by the coin's new mint key) for the launcher's wallet to sign.
export const runtime = "nodejs";
export const maxDuration = 60;

const ADDRESS = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;

export async function POST(req: Request) {
  // The launchpad opens with LAUNCH_OPEN=1; until then the page says "Coming soon" and this refuses.
  if (process.env.LAUNCH_OPEN !== "1") return Response.json({ error: "Launching opens soon." }, { status: 503 });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (!allowPost(`launch:${ip}`)) return Response.json({ error: "Slow down a little and try again." }, { status: 429 });
  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ error: "The form didn't come through. Try again." }, { status: 400 });
  }
  try {
    const launcher = String(form.get("launcher") ?? "");
    if (!ADDRESS.test(launcher)) throw new Error("Connect a wallet first.");
    const f = checkForm(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
    const file = form.get("logo");
    if (!(file instanceof File) || file.size === 0) throw new Error("Add a logo (PNG, JPG, GIF or WebP, square, 1000×1000 or bigger).");
    if (file.size > LOGO_MAX_BYTES) throw new Error("The logo is too big (4 MB at most).");

    const dev = await githubByLogin(f.github);
    if (!dev) throw new Error(`No GitHub account called "${f.github}" was found (or GitHub is busy; try again).`);

    // Real launches need a permanent https home for the metadata; without it this is a dry run only.
    const site = siteUrl();
    const id = newLaunchId();
    const stored = await storeCoin(id, Buffer.from(await file.arrayBuffer()), {
      name: f.name, symbol: f.symbol, description: f.description, showName: true,
      createdOn: site ?? "https://claim-radar",
      ...(f.twitter && { twitter: f.twitter }), ...(f.telegram && { telegram: f.telegram }), ...(f.website && { website: f.website }),
    });

    const p = await prepareLaunch({
      launcher, devId: String(dev.id), name: f.name, symbol: f.symbol, uri: stored.uri,
      buyLamports: Math.round(f.buySol * 1e9),
    });
    const message: Buffer = decodeTx(Buffer.from(p.wire, "base64")).message;
    const dryOnly = stored.dryOnly || !site;
    return Response.json({
      ...p,
      stamp: dryOnly ? null : seal(message, p.mint, launcher),
      dryOnly,
      dryReason: !hasStorage ? "storage" : !site ? "site" : null,
      dev: { id: dev.id, login: dev.login, name: dev.name ?? null },
      image: stored.image,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (process.env.NODE_ENV !== "production") console.error("launch prepare:", e);
    const msg = e instanceof Error ? e.message : "The launch couldn't be prepared.";
    // Never echo RPC internals (the RPC URL carries an API key).
    return Response.json({ error: /RPC /.test(msg) ? "Solana is busy right now. Try again in a moment." : msg }, { status: 400 });
  }
}
