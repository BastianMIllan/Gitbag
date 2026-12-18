import Link from "next/link";
import { IconSearch } from "./icons";

export const metadata = { title: "Not found · GitBag" };

export default function NotFound() {
  return (
    <div className="narrow empty-state">
      <div className="empty-ico"><IconSearch size={26} /></div>
      <h1 className="h1">We couldn&apos;t find that</h1>
      <p className="muted">The page or developer you&apos;re looking for doesn&apos;t exist. The link may have a typo.</p>
      <div className="empty-actions">
        <Link href="/" className="btn primary">Go to the live feed</Link>
        <Link href="/find" className="btn">Look up a dev</Link>
      </div>
    </div>
  );
}
