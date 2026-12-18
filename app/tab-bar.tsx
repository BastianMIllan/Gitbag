"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { IconInfo, IconPulse, IconRocket, IconTarget, IconTrophy, IconWallet } from "./icons";

const TABS: { href: string; label: string; short?: string; Icon: typeof IconInfo; match: (p: string) => boolean }[] = [
  { href: "/", label: "Live", Icon: IconPulse, match: (p: string) => p === "/" },
  { href: "/hunt", label: "Hunt", Icon: IconTarget, match: (p: string) => p.startsWith("/hunt") },
  { href: "/top", label: "Top devs", Icon: IconTrophy, match: (p: string) => p.startsWith("/top") },
  { href: "/portfolio", label: "Portfolio", Icon: IconWallet, match: (p: string) => p.startsWith("/portfolio") },
  { href: "/launch", label: "Launch", Icon: IconRocket, match: (p: string) => p.startsWith("/launch") },
  { href: "/about", label: "How it works", short: "About", Icon: IconInfo, match: (p: string) => p.startsWith("/about") },
];

/** Bottom tab bar on phones and tablets: five tabs, like an app. How it works is linked from the Live page. */
export default function TabBar() {
  const path = usePathname() ?? "/";
  return (
    <nav className="tabbar" aria-label="Main">
      {TABS.filter((t) => t.href !== "/about").map(({ href, label, short, Icon, match }) => {
        const on = match(path);
        return (
          <Link
            key={href}
            href={href}
            className={on ? "tab on" : "tab"}
            aria-current={on ? "page" : undefined}
            // Like a phone app: tapping the tab you're already on takes you back to the top.
            onClick={(e) => {
              if (on && path === href) {
                e.preventDefault();
                window.scrollTo({ top: 0, behavior: "smooth" });
              }
            }}
          >
            <Icon size={22} />
            <span>{short ?? label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

/** The same links inline in the top bar, shown instead of the tab bar on desktop. */
export function TopNav() {
  const path = usePathname() ?? "/";
  return (
    <nav className="topnav" aria-label="Main">
      {TABS.map(({ href, label, Icon, match }) => {
        const on = match(path);
        return (
          <Link key={href} href={href} className={on ? "on" : undefined} aria-current={on ? "page" : undefined}>
            <Icon size={16} />
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
