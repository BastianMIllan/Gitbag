export const metadata = { title: "How it works · GitBag" };

export default function About() {
  return (
    <div className="about">
      <h1 className="h1">How it works</h1>
      <div className="about-grid">
        <section className="card">
          <h3><span className="step-n">1</span>Someone launches a coin for a repo</h3>
          <p>On pump.fun, a launcher can send a coin&apos;s creator fees to any GitHub account. Every trade adds to that dev&apos;s fee vault on Solana, even if the dev has never heard of the coin.</p>
        </section>
        <section className="card">
          <h3><span className="step-n">2</span>The fees wait for the dev</h3>
          <p>The dev signs in with GitHub on pump.fun to claim. Until then the SOL sits in the vault. The <b>SOL waiting</b> number on a profile is exactly that balance.</p>
        </section>
        <section className="card">
          <h3><span className="step-n">3</span>Claims show up here live</h3>
          <p>GitBag reads pump.fun&apos;s fee program directly, so every claim appears in the Live tab within about a minute, with a sound if you leave it on.</p>
        </section>
        <section className="card first-explain">
          <h3>Violet means a first claim</h3>
          <p>A violet-edged card is a dev claiming for the very first time: their all-time total equals this one claim. Devs who have claimed before get a plain card marked <b>Claimed before</b>.</p>
        </section>
        <section className="card">
          <h3>Where the data comes from</h3>
          <p>Claims and fee vaults: Solana, read from pump.fun&apos;s fee program. Coin prices, logos and socials: DexScreener. Profiles, stars and repos: GitHub.</p>
        </section>
        <section className="card">
          <h3>Heads up</h3>
          <p>A dev claiming fees isn&apos;t an endorsement unless they say so. Coins named after real projects are often launched without the dev&apos;s involvement. Not financial advice.</p>
        </section>
      </div>
      <p className="muted sm center">Tip: add this page to your Home Screen to use it like an app.</p>
    </div>
  );
}
