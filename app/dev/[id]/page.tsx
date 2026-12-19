import Link from "next/link";
import { notFound } from "next/navigation";
import { getFeeVault, PLATFORM_GITHUB } from "@/lib/pump";
import { avatarUrl, githubLookup, githubStats, solPriceUsd } from "@/lib/enrich";
import { coinsForVaults, enrichMints, type DevCoin } from "@/lib/coins";
import { lastClaimCoins, type LastClaim } from "@/lib/last-claim";
import { fmtCount, fmtNum, fmtUsd, short, timeAgo } from "@/lib/format";
import { Suspense } from "react";
import { CoinCard } from "../../coin-card";
import RepoSignal from "../../repo-signal";
import { HideToggle } from "../../hidden-devs";
import { hiddenDevIds } from "@/lib/hidden";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const login = (await githubLookup(id).catch(() => null))?.user?.login;
  return { title: login ? `${login} · GitBag` : "Dev · GitBag" };
}
import { GithubMark, XMark } from "../../brands";
import { WithRail } from "../../side-rail";
import {
  IconBack, IconBuilding, IconCalendar, IconClock, IconFork, IconLink, IconPeople, IconPin, IconRepo, IconStar,
} from "../../icons";

export const dynamic = "force-dynamic";

const LANG_COLORS: Record<string, string> = {
  TypeScript: "#3178c6", JavaScript: "#f1e05a", Python: "#3572A5", Rust: "#dea584", Go: "#00ADD8", Java: "#b07219",
  "C++": "#f34b7d", C: "#555555", "C#": "#178600", Ruby: "#701516", PHP: "#4F5D95", Swift: "#F05138", Kotlin: "#A97BFF",
  Shell: "#89e051", HTML: "#e34c26", CSS: "#563d7c", Solidity: "#AA6746", Zig: "#ec915c", Lua: "#000080", Dart: "#00B4AB",
  Vue: "#41b883", Svelte: "#ff3e00", "Jupyter Notebook": "#DA5B0B", Nix: "#7e7eff", Elixir: "#6e4a7e", Haskell: "#5e5086",
};

export default async function Dev({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^\d{1,20}$/.test(id)) notFound();

  const [gh, vault, solUsd, hiddenIds] = await Promise.all([
    githubLookup(id),
    getFeeVault(id, PLATFORM_GITHUB).catch(() => null),
    solPriceUsd(),
    hiddenDevIds(),
  ]);
  const user = gh.user;
  // No GitHub account and nothing on chain either: there's no such dev to show.
  if (gh.missing && vault && !vault.exists) notFound();
  // Which coins the latest claim came from. Waited for a few seconds at most; the trace keeps going and is
  // cached, so a slow one shows on the next visit.
  const lastClaimWork: Promise<LastClaim | null> =
    vault?.exists && vault.lastClaimed ? lastClaimCoins(id, vault.address, vault.lastClaimed).catch(() => null) : Promise.resolve(null);
  const [stats, coinMap, lastClaim] = await Promise.all([
    user ? githubStats(user.login) : Promise.resolve(null),
    vault?.exists ? coinsForVaults([vault.address]).catch(() => null) : Promise.resolve(new Map<string, DevCoin[]>()),
    Promise.race([lastClaimWork, new Promise<null>((r) => setTimeout(() => r(null), 6000))]),
  ]);
  const listed = (vault && coinMap?.get(vault.address)) ?? [];
  // The claimed coins go first, biggest share first. One the list didn't price (or doesn't hold) is looked up.
  const claimedSol = new Map((lastClaim?.coins ?? []).map((c) => [c.mint, c.sol]));
  const needPrice = [...claimedSol.keys()].filter((m) => !listed.find((c) => c.mint === m)?.m);
  const extra = needPrice.length ? await enrichMints(needPrice).catch(() => null) : null;
  const claimedCoins: DevCoin[] = (lastClaim?.coins ?? []).map((cc) => {
    const have = listed.find((c) => c.mint === cc.mint);
    const m = have?.m ?? extra?.markets.get(cc.mint) ?? null;
    const meta = have?.meta ?? extra?.metas.get(cc.mint) ?? null;
    return { mint: cc.mint, shareBps: have?.shareBps ?? 10_000, m, meta };
  });
  const coins = [...claimedCoins, ...listed.filter((c) => !claimedSol.has(c.mint))];
  const totalMcap = coins.reduce((s, c) => s + (c.m?.marketCap ?? 0), 0);

  const claimedEver = (vault?.totalClaimedSol ?? 0) > 0 || (vault?.totalClaimedStable ?? 0) > 0;
  const verdict = !vault
    ? null
    : !vault.exists
      ? { cls: "", title: "No coins pay this dev yet", text: "Nobody has launched a pump.fun coin that sends its fees to this GitHub account." }
      : claimedEver
        ? { cls: "ok", title: "Claims their fees", text: `Last claim ${vault.lastClaimed ? timeAgo(vault.lastClaimed) : "date unknown"}.` }
        : { cls: "hl", title: "Never claimed", text: "The fees from every coin are still waiting for this dev's first claim." };

  const blog = user?.blog ? (user.blog.startsWith("http") ? user.blog : `https://${user.blog}`) : null;

  return (
    <WithRail>
      <div className="toolbar">
        <Link href="/" className="btn sm ghost"><IconBack size={16} /> Feed</Link>
        <div className="toolbar-r">
          <HideToggle id={id} name={user?.login ?? `GitHub #${id}`} hiddenNow={hiddenIds.includes(id)} />
          {user && (
            <a href={user.html_url} target="_blank" rel="noreferrer" className="btn sm">
              <GithubMark size={15} /> <span className="wide-only">Open on </span>GitHub
            </a>
          )}
        </div>
      </div>

      <div className="dev">
        <aside className="dev-side">
          <section className="profile">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="avatar xl" src={avatarUrl(id, 460)} alt="" width={88} height={88} />
            <div className="profile-names">
              {user?.name && <h1>{user.name}</h1>}
              <div className="login"><GithubMark size={16} /> {user ? user.login : gh.missing ? "Deleted GitHub account" : `GitHub #${id}`}</div>
            </div>
          </section>
          {user?.bio && <p className="bio">{user.bio}</p>}

          {user && (
            <div className="follow">
              <IconPeople size={16} />
              <span><b>{fmtCount(user.followers)}</b> followers</span> ·
              <span><b>{fmtCount(user.following)}</b> following</span>
            </div>
          )}

          {user && (
            <ul className="vcard">
              {user.company && <li><IconBuilding size={16} /> {user.company}</li>}
              {user.location && <li><IconPin size={16} /> {user.location}</li>}
              {blog && <li><IconLink size={16} /> <a href={blog} target="_blank" rel="noreferrer nofollow">{user.blog}</a></li>}
              {user.twitter_username && (
                <li><XMark size={14} /> <a href={`https://x.com/${user.twitter_username}`} target="_blank" rel="noreferrer">@{user.twitter_username}</a></li>
              )}
              <li><IconCalendar size={16} /> Joined {new Date(user.created_at).toLocaleDateString("en-US", { month: "short", year: "numeric" })}</li>
              {stats?.lastPush && <li><IconClock size={16} /> Last push {timeAgo(Date.parse(stats.lastPush) / 1000)}</li>}
            </ul>
          )}

          {user && (
            <div className="stats">
              <div className="stat"><b><IconStar size={15} /> {stats ? fmtCount(stats.stars) : "—"}</b><span>stars</span></div>
              <div className="stat"><b><IconFork size={15} /> {stats ? fmtCount(stats.forks) : "—"}</b><span>forks</span></div>
              <div className="stat"><b><IconRepo size={15} /> {fmtCount(user.public_repos)}</b><span>repos</span></div>
              <div className="stat"><b><IconPeople size={15} /> {fmtCount(user.followers)}</b><span>followers</span></div>
            </div>
          )}
          {user && !stats && <div className="flash">Repo stats are taking a short break. GitHub limits how often we can ask; they&apos;ll be back soon.</div>}

          {stats && stats.languages.length > 0 && (
            <div className="langs">
              {stats.languages.map((l) => (
                <span key={l.name}><i style={{ background: LANG_COLORS[l.name] ?? "#8b949e" }} /> {l.name}</span>
              ))}
            </div>
          )}
        </aside>

        <div className="dev-main">
          <h2 className="h2">Creator fees</h2>
          {verdict && (
            <div className={`flash ${verdict.cls}`}>
              <b>{verdict.title}.</b> {verdict.text}
            </div>
          )}
          {!vault && <div className="flash err"><b>Solana didn&apos;t answer in time.</b> This dev&apos;s fees couldn&apos;t load. Refresh the page in a moment.</div>}
          {vault?.exists && (
            <div className="stats">
              <div className="stat hot"><b>{fmtNum(vault.claimableSol)}</b><span>SOL waiting{solUsd ? ` · ${fmtUsd(vault.claimableSol * solUsd)}` : ""}</span></div>
              <div className="stat"><b>{fmtNum(vault.totalClaimedSol)}</b><span>SOL claimed{solUsd ? ` · ${fmtUsd(vault.totalClaimedSol * solUsd)}` : ""}</span></div>
              <div className="stat"><b>{coins.length}</b><span>linked coins</span></div>
              <div className="stat"><b>{fmtUsd(totalMcap)}</b><span>combined mcap</span></div>
            </div>
          )}

          {vault?.exists && (
            <>
              <h2 className="h2">Coins paying this dev</h2>
              <ul className="list coin-grid">
                {coins.map((c) => (
                  <li key={c.mint} className={claimedSol.has(c.mint) ? "card flush coin-cell claimed-from" : "card flush coin-cell"}>
                    {claimedSol.has(c.mint) && lastClaim && (
                      <div className="claimed-tag">
                        <b>Claimed from</b>
                        <span>
                          {claimedSol.get(c.mint)! > 0 ? `${fmtNum(claimedSol.get(c.mint)!)} SOL · ` : ""}
                          {timeAgo(lastClaim.at)}
                        </span>
                      </div>
                    )}
                    <CoinCard coin={c} devId={id} />
                    {/* Which repo this coin is about: the whole point of the app. */}
                    <Suspense fallback={null}>
                      <div className="coin-repo"><RepoSignal devId={id} coin={c} /></div>
                    </Suspense>
                  </li>
                ))}
                {coinMap === null && <li className="blank">Their coins couldn&apos;t load right now. Refresh in a moment.</li>}
                {coinMap !== null && coins.length === 0 && <li className="blank">No coins found that pay this dev.</li>}
              </ul>
            </>
          )}

          {stats && stats.topRepos.length > 0 && (
            <>
              <h2 className="h2">Top repositories</h2>
              <ul className="repos">
                {stats.topRepos.map((r) => (
                  <li key={r.name} className="card repo">
                    <a href={r.html_url} target="_blank" rel="noreferrer" className="repo-name"><IconRepo size={15} /> {r.name}</a>
                    {r.description && <p>{r.description}</p>}
                    <div className="repo-meta">
                      {r.language && <span><i style={{ background: LANG_COLORS[r.language] ?? "#8b949e" }} /> {r.language}</span>}
                      <span><IconStar size={13} /> {fmtCount(r.stargazers_count)}</span>
                      <span><IconFork size={13} /> {fmtCount(r.forks_count)}</span>
                      <span className="muted">updated {timeAgo(Date.parse(r.pushed_at) / 1000)}</span>
                    </div>
                  </li>
                ))}
              </ul>
              {stats.sampled >= 100 && <p className="muted sm center">Totals count the 100 most recently pushed repos.</p>}
            </>
          )}

          {vault && (
            <p className="muted sm center">
              Fee vault{" "}
              <a href={`https://solscan.io/account/${vault.address}`} target="_blank" rel="noreferrer" className="mono">{short(vault.address)}</a>
            </p>
          )}
        </div>
      </div>
    </WithRail>
  );
}
