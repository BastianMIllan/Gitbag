<div align="center">

<img src="docs/logo.svg" width="88" alt="GitBag logo" />

# GitBag

**See the moment a GitHub developer claims the creator fees from coins launched in their name, live, and trade it on the spot.**

[![Live app](https://img.shields.io/badge/Live-claim--radar--ten.vercel.app-3fd88a?style=for-the-badge&logo=vercel&logoColor=white)](https://claim-radar-ten.vercel.app)

![Next.js](https://img.shields.io/badge/Next.js-16-000000?style=flat-square&logo=nextdotjs)
![React](https://img.shields.io/badge/React-19-149eca?style=flat-square&logo=react&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-strict-3178c6?style=flat-square&logo=typescript&logoColor=white)
![Solana](https://img.shields.io/badge/Solana-mainnet-9945ff?style=flat-square&logo=solana&logoColor=white)
![pump.fun](https://img.shields.io/badge/pump.fun-%2B%20PumpSwap-3fd88a?style=flat-square)
![License](https://img.shields.io/badge/license-Apache%202.0-blue?style=flat-square)

<br />

<img src="docs/screenshots/live.png" alt="GitBag live feed" width="100%" />

</div>

---

## Why GitBag

On pump.fun, people launch coins named after real GitHub projects. Every trade of those coins sends creator fees to a vault that belongs to the project's developer, tied to their GitHub account.

When that developer **claims** the money, it's a signal: the dev knows the coin exists and is engaging with it. Until now that moment was buried on-chain. GitBag puts it on one screen, the second it happens, with everything you need to decide and to trade.

## Features

| Feature | What it does |
| --- | --- |
| **Live claims** | Every GitHub fee claim as it lands: who claimed, how much, from which coins, and the repo behind it. |
| **Claimed from** | Each claim broken down by coin, so you see exactly which coin paid the dev, highlighted in gold. |
| **Hunt** | Every GitHub fee vault on Solana, scored by how likely the dev is to claim next. Tabs for just launched, rising, biggest pots, hot coins, strong GitHubs and repeat claimers. |
| **Repo signal** | Stars, forks, followers and code activity condensed into one bull bar per coin. |
| **Top devs** | Leaderboards of all-time earners and recent claimers. |
| **Coin pages** | Live candlestick chart, market cap, volume, holders, swaps, and the dev the coin pays. |
| **Built-in trading** | Buy and sell straight on pump.fun's bonding curve or on PumpSwap after graduation. Wallets by Privy; no extension needed. |
| **Mobile first** | Designed for the phone: bottom tab bar, pull to refresh, one-thumb Buy/Sell, installable to the home screen. |

## Screenshots

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/hunt.png" alt="Hunt" /><br /><sub><b>Hunt</b>: devs ranked by how likely they are to claim next</sub></td>
    <td width="50%"><img src="docs/screenshots/coin.png" alt="Coin page" /><br /><sub><b>Coin page</b>: chart, market data and the trade box</sub></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/dev.png" alt="Developer profile" /><br /><sub><b>Developer profile</b>: fees, coins, and which coin the last claim came from</sub></td>
    <td width="50%"><img src="docs/screenshots/top.png" alt="Top devs" /><br /><sub><b>Top devs</b>: who has earned the most</sub></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/mobile-live.png" width="24%" alt="Live on mobile" />
  <img src="docs/screenshots/mobile-hunt.png" width="24%" alt="Hunt on mobile" />
  <img src="docs/screenshots/mobile-coin.png" width="24%" alt="Coin page on mobile" />
  <img src="docs/screenshots/mobile-dev.png" width="24%" alt="Developer profile on mobile" />
</p>

## How it works

```mermaid
flowchart LR
    A[pump.fun Fees program<br/>GitHub fee vaults] -->|claims, vault balances| B(GitBag server)
    C[pump.fun & PumpSwap<br/>curves and pools] -->|prices, trades| B
    D[GitHub API] -->|profiles, repos, activity| B
    E[DexScreener & GeckoTerminal] -->|market data, charts| B
    B --> F[Live feed · Hunt · Top devs · Coin pages]
    F -->|signed in the browser| G[Trade]
    G --> C
```

- **Claims.** pump.fun keeps one fee vault per GitHub account (a PDA seeded with the GitHub user id). GitBag watches the Fees program for `claim_social_fee_pda`, decodes each `SocialFeePdaClaimed` event, and links it to the developer's GitHub profile.
- **Claimed from.** For every claim, GitBag walks the vault's history back to the previous claim and sums the `DistributeCreatorFees` events per coin, so each claim shows the coins that funded it.
- **Hunt.** A census of every GitHub fee vault on Solana. Each vault is priced from its bonding curves and pools, then scored on pot size, coin activity, the dev's GitHub reach and their claim history.
- **Trading.** The server builds each trade directly on pump.fun (bonding curve) or PumpSwap (graduated coins) with pump.fun's official SDK, and dry-runs it on mainnet. The user's wallet signs it in the browser, and the server only relays transactions it built itself, verified with a server-keyed stamp. Keys never leave the user's wallet.

## Tech stack

- **[Next.js 16](https://nextjs.org)** App Router with React Server Components, streaming and `after()` background refresh
- **TypeScript** in strict mode
- **Solana JSON-RPC** with a small concurrency-limited client, plus **[@pump-fun/pump-sdk](https://www.npmjs.com/package/@pump-fun/pump-sdk)** for curve and PumpSwap instructions
- **[Privy](https://privy.io)** embedded Solana wallets
- **[lightweight-charts](https://github.com/tradingview/lightweight-charts)** for candlesticks
- **Vercel** hosting, Vercel Blob for coin images, optional Upstash Redis for shared state

## Getting started

**Requirements:** Node.js 20 or newer, and a Solana mainnet RPC URL (any provider).

```bash
git clone https://github.com/BastianMIllan/Gitbag.git
cd Gitbag
npm install
cp .env.example .env.local   # fill in the values below
npm run dev                  # http://localhost:3000
```

Production build:

```bash
npm run build && npm start
```

### Environment variables

| Name | Required | Purpose |
| --- | --- | --- |
| `SOLANA_RPC_URL` | **Yes** | Solana mainnet RPC. The public endpoint works but rate-limits heavily. |
| `GITHUB_TOKEN` | Recommended | Any GitHub token. Raises GitHub's limit from 60 to 5,000 requests an hour. |
| `NEXT_PUBLIC_PRIVY_APP_ID` | For trading | Privy app id for embedded wallets. |
| `PRIVY_APP_SECRET` | For trading | Privy app secret (server only). |
| `UPSTASH_REDIS_REST_URL` / `UPSTASH_REDIS_REST_TOKEN` | Optional | Shared chat and state across server instances. |
| `BLOB_READ_WRITE_TOKEN` | For launches | Vercel Blob storage for coin images. |
| `LAUNCH_OPEN` | For launches | Set to `1` to open the launchpad. |
| `LAUNCH_SECRET` | Optional | Key for the server's launch and trade stamps. |
| `NEXT_PUBLIC_SITE_URL` | Optional | Public https address of the site. Defaults to the Vercel production URL. |
| `RPC_CONCURRENCY` | Optional | Max parallel RPC requests per server instance (default 8). |

Secrets stay on the server. Only the `NEXT_PUBLIC_` values reach the browser.

## Project structure

```
app/                  Pages, components and API routes (App Router)
  (feed)/             Live feed
  hunt/               Hunt: devs most likely to claim
  top/                Leaderboards
  dev/[id]/           Developer profiles
  coin/[mint]/        Coin pages: chart, holders, swaps
  trade/              Buy/Sell box and client trade flow
  api/trade/          Quote, prepare, send and status endpoints
lib/
  pump.ts             pump.fun Fees program: claims, vaults, events
  breakdown.ts        "Claimed from": per-coin split of each claim
  hunt.ts             Vault census and claim-likelihood scoring
  trade/              pump.fun and PumpSwap trade builder
  enrich.ts           GitHub and market data, with rate-limit safeguards
docs/                 Logo and screenshots
```

## Roadmap

- [x] Live GitHub fee claims, with "claimed from" per coin
- [x] Hunt: claim-likelihood scoring across every fee vault
- [x] Coin pages with live charts
- [x] Direct trading on pump.fun and PumpSwap
- [ ] **Launch**: launch a coin for any GitHub dev, with 99% of creator fees to them, locked at launch *(built; coming soon)*
- [ ] **Portfolio**: balances, holdings and PnL across wallets *(built; coming soon)*

## Disclaimer

GitBag shows public on-chain and GitHub data. Nothing here is financial advice. Memecoins are extremely volatile; trade only what you can afford to lose. GitBag is not affiliated with pump.fun, GitHub or any developer shown.

## License

Licensed under the [Apache License 2.0](LICENSE). Copyright 2026 GitBag.
