"use client"; // Error boundaries must be Client Components

import Link from "next/link";
import { useEffect } from "react";
import { IconInfo } from "./icons";

export default function ErrorPage({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error(error);
  }, [error]);
  return (
    <div className="narrow empty-state">
      <div className="empty-ico"><IconInfo size={26} /></div>
      <h1 className="h1">This page hit a snag</h1>
      <p className="muted">Solana or one of our data sources was too slow to answer. It usually clears up within a few seconds.</p>
      <div className="empty-actions">
        <button type="button" className="btn primary" onClick={() => retry()}>Try again</button>
        <Link href="/" className="btn">Go to the live feed</Link>
      </div>
    </div>
  );
}
