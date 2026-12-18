"use client";

import { useRouter } from "next/navigation";
import { useEffect, startTransition } from "react";
import { soundOn } from "./claim-sound";

/**
 * Quietly reloads the page's data every few seconds, so new claims appear by themselves.
 * In a background tab it only keeps going when the claim sound is on.
 */
export default function AutoRefresh({ seconds }: { seconds: number }) {
  const router = useRouter();
  useEffect(() => {
    const t = setInterval(() => {
      if (document.visibilityState === "visible" || soundOn()) startTransition(() => router.refresh());
    }, seconds * 1000);
    return () => clearInterval(t);
  }, [router, seconds]);
  return null;
}
