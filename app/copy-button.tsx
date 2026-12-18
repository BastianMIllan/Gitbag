"use client";

import { useState } from "react";

/** Copies text (a contract address). `inline` is the small text-and-icon version used in the coin page's top bar. */
export default function CopyButton({ text, label = "Copy CA", inline = false, icon = false, tip = "Copy contract address" }: { text: string; label?: string; inline?: boolean; icon?: boolean; tip?: string }) {
  const [done, setDone] = useState(false);
  const copy = async (e?: React.MouseEvent) => {
    e?.preventDefault();
    e?.stopPropagation();
    let ok = false;
    try {
      await navigator.clipboard.writeText(text);
      ok = true;
    } catch {
      // Clipboard API blocked (some in-app browsers, non-https): the older way still works there.
      const t = document.createElement("textarea");
      t.value = text;
      t.setAttribute("readonly", "");
      t.style.cssText = "position:fixed;opacity:0;top:0;left:0";
      document.body.appendChild(t);
      t.select();
      try { ok = document.execCommand("copy"); } catch { ok = false; }
      t.remove();
    }
    if (ok) {
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    }
  };
  if (icon) {
    return (
      <button type="button" className={`copy-ic${done ? " done" : ""}`} onClick={copy} data-tip={done ? "Copied" : tip} aria-label={tip}>
        {done ? (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="M20 6 9 17l-5-5" /></svg>
        ) : (
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
        )}
      </button>
    );
  }
  if (inline) {
    return (
      <button type="button" className="copy-inline" onClick={copy} data-tip={done ? "Copied" : "Copy contract address"} aria-label="Copy contract address">
        <span>{label}</span>
        {done ? (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden><path d="M20 6 9 17l-5-5" /></svg>
        ) : (
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
        )}
      </button>
    );
  }
  return (
    <button type="button" className="btn sm" onClick={copy}>
      {done ? "Copied ✓" : label}
    </button>
  );
}
