import type { Metadata, Viewport } from "next";
import Link from "next/link";
import WalletProvider from "./wallet/wallets";
import AccountButton from "./wallet/account-button";
import "./globals.css";
import TabBar, { SoonToast, TopNav } from "./tab-bar";
import ClaimPopup from "./claim-popup";
import { HideToast } from "./hidden-devs";
import { IconSearch } from "./icons";
import { AppLogo, GithubMark, XMark } from "./brands";
import { SoundToggle } from "./claim-sound";
import PullRefresh from "./pull-refresh";
import { REPO_URL, X_URL } from "@/lib/site";

export const metadata: Metadata = {
  title: "GitBag · Track GitHub Developer Fees on Solana",
  description: "Real-time tracking of GitHub developers claiming pump.fun creator fees on Solana. Find the devs most likely to claim next and trade their coins in one place.",
  applicationName: "GitBag",
  appleWebApp: { capable: true, title: "GitBag", statusBarStyle: "black-translucent" },
  formatDetection: { telephone: false },
};

export const viewport: Viewport = {
  themeColor: "#010409",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <WalletProvider>
        <header className="appbar">
          <div className="appbar-l">
            <Link href="/" className="brand">
              <AppLogo />
              <span className="brand-txt">GitBag</span>
            </Link>
            <TopNav />
          </div>
          <div className="appbar-r">
            <form action="/search" className="hsearch" role="search">
              <IconSearch size={14} />
              <input name="q" placeholder="Look up a GitHub dev" aria-label="GitHub username" autoComplete="off" spellCheck={false} />
            </form>
            {/* Phones hide the search box, so they get a search button instead. */}
            <Link href="/find" className="gh-link phone-only" aria-label="Look up a GitHub dev">
              <IconSearch size={16} />
            </Link>
            <SoundToggle />
            <a href={REPO_URL} target="_blank" rel="noreferrer" className="gh-link desk-link" aria-label="GitBag on GitHub (open source)" data-tip="GitBag is open source. See the code on GitHub." data-tip-pos="below-end">
              <GithubMark size={18} />
            </a>
            <a href={X_URL} target="_blank" rel="noreferrer" className="gh-link desk-link" aria-label="GitBag on X" data-tip="Follow GitBag on X" data-tip-pos="below-end">
              <XMark size={15} />
            </a>
            <AccountButton />
          </div>
        </header>
        <main className="screen">{children}</main>
        <TabBar />
        <SoonToast />
        <ClaimPopup />
        <HideToast />
        <PullRefresh />
        </WalletProvider>
      </body>
    </html>
  );
}
