import { githubById, githubStats } from "@/lib/enrich";
import type { DevCoin } from "@/lib/coins";
import { fmtCount } from "@/lib/format";
import { bullScore, pushed, repoForCoin, verdict } from "@/lib/signal";
import { GithubMark } from "./brands";
import { IconFork, IconStar } from "./icons";
import CopyButton from "./copy-button";

/** The liquid bar: fills to the score, green at the low end turning gold at the top. */
export function BullMeter({ score }: { score: number }) {
  return (
    <span className="bull" data-tip={`GitHub score ${score}/100: how much real work is behind this coin. Counts stars, forks, followers and how recently code was pushed.`}>
      <span className="bull-track">
        <span className="bull-fill" style={{ "--p": score } as React.CSSProperties}>
          <span className="bull-liquid" />
          <span className="bull-wave" />
          <span className="bull-bubbles" />
          <span className="bull-edge" />
        </span>
        <span className="bull-glass" />
      </span>
      <span className={score >= 60 ? "bull-label gold" : score < 20 ? "bull-label low" : "bull-label"}><b>{verdict(score)}</b> {score}</span>
    </span>
  );
}

/** A highlighted strip under the coin: the GitHub weight behind it, and a bullish meter. */
export default async function RepoSignal({ devId, coin }: { devId: string; coin: DevCoin }) {
  const user = await githubById(devId);
  const stats = user ? await githubStats(user.login) : null;
  if (!user || !stats) return null;
  const repo = await repoForCoin(coin, stats.repos);

  if (repo) {
    const full = repo.name.includes("/") ? repo.name : `${user.login}/${repo.name}`;
    // The coin links a repo the dev doesn't own: still worth showing, but say so.
    const theirs = full.toLowerCase().startsWith(`${user.login.toLowerCase()}/`);
    const score = bullScore({ stars: repo.stargazers_count, forks: repo.forks_count, followers: user.followers, lastPush: repo.pushed_at, matched: true });
    return (
      <div className="rs-wrap">
      <CopyButton text={repo.html_url} icon tip="Copy repo link" />
      <a className="repo-signal" href={repo.html_url} target="_blank" rel="noreferrer" data-tip={repo.description ? `${full}: ${repo.description}` : `Open ${full} on GitHub`}>
        <span className="rs-top">
          <span className="rs-label"><GithubMark size={13} /> {theirs ? "This coin's repo" : "Repo linked by this coin"}</span>
          <span className="rs-name">{full}</span>
        </span>
        <span className="rs-nums">
          <span><IconStar size={13} /> <b>{fmtCount(repo.stargazers_count)}</b> stars</span>
          <span><IconFork size={13} /> <b>{fmtCount(repo.forks_count)}</b> forks</span>
          <span className="rs-push">last code {pushed(repo.pushed_at).replace("pushed ", "")}</span>
        </span>
        <BullMeter score={score} />
      </a>
      </div>
    );
  }

  const score = bullScore({ stars: stats.stars, forks: stats.forks, followers: user.followers, lastPush: stats.lastPush, matched: false });
  return (
    <div className="rs-wrap">
    <CopyButton text={user.html_url} icon tip="Copy GitHub profile link" />
    <a className="repo-signal" href={user.html_url} target="_blank" rel="noreferrer" data-tip="This coin's fees go to the dev's GitHub account as a whole, not one repo, so these numbers cover all their projects.">
      <span className="rs-top">
        <span className="rs-label"><GithubMark size={13} /> Linked to the dev&apos;s profile</span>
        <span className="rs-name">github.com/{user.login}</span>
      </span>
      <span className="rs-nums">
        <span><IconStar size={13} /> <b>{fmtCount(stats.stars)}</b> stars</span>
        <span><IconFork size={13} /> <b>{fmtCount(stats.forks)}</b> forks</span>
        <span><b>{fmtCount(user.followers)}</b> followers</span>
        {stats.lastPush && <span className="rs-push">last code {pushed(stats.lastPush).replace("pushed ", "")}</span>}
      </span>
      <BullMeter score={score} />
    </a>
    </div>
  );
}
