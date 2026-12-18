import type { GithubUser } from "@/lib/enrich";
import { fmtCount } from "@/lib/format";
import { XMark } from "./brands";
import { IconBuilding, IconCalendar, IconLink, IconPin, IconRepo } from "./icons";

const site = (url: string) => (/^https?:\/\//i.test(url) ? url : `https://${url}`);
const host = (url: string) => url.replace(/^https?:\/\//i, "").replace(/^www\./, "").replace(/\/$/, "");

/** What the dev says about themselves on GitHub: bio, links, company, place, and how long they've been there. */
export default function DevAbout({ u }: { u: GithubUser }) {
  const since = new Date(u.created_at).getFullYear();
  const company = u.company?.replace(/^@/, "").trim();
  const hasAny = u.bio || u.blog || u.twitter_username || company || u.location;
  return (
    <div className="dev-about">
      {u.bio ? <p className="dev-bio">{u.bio.trim()}</p> : !hasAny && <p className="dev-bio muted">No bio or links on their GitHub.</p>}
      <div className="dev-facts">
        {u.blog && (
          <a href={site(u.blog)} target="_blank" rel="noreferrer nofollow" data-tip="Their website, from their GitHub profile">
            <IconLink size={12} /> <span>{host(u.blog)}</span>
          </a>
        )}
        {u.twitter_username && (
          <a href={`https://x.com/${u.twitter_username}`} target="_blank" rel="noreferrer nofollow" data-tip="Their X account, from their GitHub profile">
            <XMark size={12} /> <span>@{u.twitter_username}</span>
          </a>
        )}
        {company && <span><IconBuilding size={12} /> <span>{company}</span></span>}
        {u.location && <span><IconPin size={12} /> <span>{u.location}</span></span>}
        <span data-tip="Public repos on their GitHub"><IconRepo size={12} /> {fmtCount(u.public_repos)} repos</span>
        <span data-tip={`GitHub account created in ${since}. Older accounts are harder to fake.`}><IconCalendar size={12} /> Since {since}</span>
      </div>
    </div>
  );
}
