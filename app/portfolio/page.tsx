import type { Metadata } from "next";
import ComingSoon from "../coming-soon";
import { IconWallet } from "../icons";

export const metadata: Metadata = { title: "Portfolio · Coming soon" };

// The portfolio is built (./portfolio.tsx) and switched off until release.
export default function PortfolioPage() {
  return (
    <ComingSoon
      icon={<IconWallet size={26} />}
      title="Your portfolio"
      text="Every wallet you trade with, what it holds and how your trades did, in one place."
      points={["Balances and holdings across wallets", "Realized and unrealized PnL", "One-tap sell from any wallet"]}
    />
  );
}
