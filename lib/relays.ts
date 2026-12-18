// GitHub accounts that aren't devs: services that have fees from many coins sent to their GitHub
// vault and then pay them out elsewhere. Their totals aren't one dev's earnings, so they're left out
// of the feed, stats, rankings and Hunt.
export const RELAYS: Record<string, { name: string; url: string; what: string }> = {
  // UsePaid: people point a coin's fees at UsePaid's GitHub, and UsePaid forwards them to X accounts.
  "322216527": { name: "UsePaid", url: "https://usepaid.app", what: "forwards fees to X accounts" },
};

export const isRelay = (userId: string) => userId in RELAYS;
