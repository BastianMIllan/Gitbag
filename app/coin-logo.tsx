"use client";

import { useEffect, useRef, useState } from "react";

/**
 * A coin's picture. Some image hosts refuse to serve pictures to other websites, and some links
 * simply die, so the image is loaded without a referrer and, if it still fails, falls back to the
 * next source and finally to the ticker's first letter.
 */
export default function CoinLogo({
  srcs,
  letter,
  size = 40,
  className = "coin-logo",
}: {
  srcs: (string | null | undefined)[];
  letter: string;
  size?: number;
  className?: string;
}) {
  const list = srcs.filter((s): s is string => Boolean(s));
  const [i, setI] = useState(0);
  const ref = useRef<HTMLImageElement>(null);

  // An image can fail before React is listening (during page load); catch that case too.
  useEffect(() => {
    const el = ref.current;
    if (el && el.complete && el.naturalWidth === 0) setI((n) => n + 1);
  }, [i]);

  if (i >= list.length) {
    return <div className={`${className} ph`} aria-hidden>{letter.slice(0, 1).toUpperCase()}</div>;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      key={list[i]}
      ref={ref}
      className={className}
      src={list[i]}
      alt=""
      width={size}
      height={size}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setI((n) => n + 1)}
    />
  );
}
