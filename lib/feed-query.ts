// The feed's filters live in the URL, so a filtered view can be refreshed, bookmarked or shared.
export type FeedQuery = { all?: string; min?: string; fans?: string; first?: string; sort?: string; more?: string; mc?: string };

const KEYS = ["all", "min", "fans", "mc", "first", "sort", "more"] as const;
const ALLOWED: Record<(typeof KEYS)[number], string[]> = {
  all: ["1"],
  min: ["0.1", "1", "10"],
  fans: ["100", "1000", "10000"],
  mc: ["10000", "100000", "1000000"],
  first: ["1"],
  sort: ["big"],
  more: ["1"],
};

/** Keeps only known filter values; anything else in the URL is ignored. */
export function cleanQuery(raw: Record<string, string | string[] | undefined>): FeedQuery {
  const q: FeedQuery = {};
  for (const k of KEYS) {
    const v = raw[k];
    if (typeof v === "string" && ALLOWED[k].includes(v)) q[k] = v;
  }
  return q;
}

/** Link to the feed with some filters changed. Changing filters starts the list from the top again. */
export function feedHref(q: FeedQuery, change: FeedQuery = {}) {
  const next: FeedQuery = { ...q, more: undefined, ...change };
  const p = new URLSearchParams();
  for (const k of KEYS) if (next[k]) p.set(k, next[k]!);
  const s = p.toString();
  return s ? `/?${s}` : "/";
}

export function activeFilters(q: FeedQuery) {
  return [q.min, q.fans, q.mc, q.first, q.sort].filter(Boolean).length;
}
