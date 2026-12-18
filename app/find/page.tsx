import { IconSearch } from "../icons";
import { WithRail } from "../side-rail";

export default async function Find({ searchParams }: { searchParams: Promise<{ notfound?: string }> }) {
  const { notfound } = await searchParams;
  return (
    <WithRail>
      <h1 className="h1">Look up a dev</h1>
      <p className="muted pad">
        See how much SOL is waiting for any GitHub account, whether they&apos;ve ever claimed, and every coin paying them.
      </p>
      <form action="/search" className="searchbox">
        <IconSearch size={18} />
        <input
          name="q"
          placeholder="GitHub username or profile link"
          aria-label="GitHub username"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          autoFocus
        />
        <button type="submit" className="btn primary">Search</button>
      </form>
      {notfound && <div className="flash err">There&apos;s no GitHub account called &ldquo;{notfound}&rdquo;. Check the spelling and try again.</div>}
      <div className="card tips">
        <b>Works with</b>
        <ul>
          <li><code>torvalds</code></li>
          <li><code>@torvalds</code></li>
          <li><code>github.com/torvalds/linux</code></li>
        </ul>
      </div>
    </WithRail>
  );
}
