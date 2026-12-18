import type { Metadata } from "next";
import ComingSoon from "../coming-soon";
import { IconRocket } from "../icons";

export const metadata: Metadata = {
  title: "Launch · Coming soon",
  description: "Launch a pump.fun coin whose creator fees go to a GitHub developer, forever. Coming soon to GitBag.",
};

// The launchpad is built (./launch-form.tsx, /api/launch/*) and switched off until release.
export default function Launch() {
  return (
    <ComingSoon
      icon={<IconRocket size={26} />}
      title="Launch a coin for any GitHub dev"
      text="Pick a developer, name the coin, and launch it on pump.fun in one step. Their creator fees are theirs to claim, forever."
      points={["99% of creator fees to the dev's GitHub", "Fee sharing locked at launch", "Your first buy in the same transaction"]}
    />
  );
}
