import Link from "next/link";
import type { ReactNode } from "react";

// The placeholder for a part of GitBag that isn't open yet: what it will do, and where to go meanwhile.
export default function ComingSoon({ icon, title, text, points }: { icon: ReactNode; title: string; text: string; points: string[] }) {
  return (
    <div className="narrow soon-page">
      <div className="card soon">
        <span className="soon-pill">Coming soon</span>
        <div className="soon-ico">{icon}</div>
        <h1>{title}</h1>
        <p className="muted">{text}</p>
        <ul className="soon-points">
          {points.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <div className="empty-actions">
          <Link href="/" className="btn primary">Watch live claims</Link>
          <Link href="/hunt" className="btn">Open Hunt</Link>
        </div>
      </div>
    </div>
  );
}
