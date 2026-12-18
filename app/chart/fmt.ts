// Number formats for the chart and trades list.

const SUB = "₀₁₂₃₄₅₆₇₈₉";

/** $0.0₅156 style: long runs of zeros after the point are written as a small count, like trading terminals do. */
export function fmtPrice(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (n >= 1) return `$${n.toLocaleString("en", { maximumFractionDigits: n >= 100 ? 2 : 4 })}`;
  if (n === 0) return "$0";
  const s = n.toFixed(20);
  const m = s.match(/^0\.(0*)(\d{1,4})/);
  if (!m) return `$${n}`;
  const zeros = m[1].length;
  const digits = m[2].replace(/0+$/, "") || "0";
  if (zeros < 4) return `$0.${m[1]}${digits}`;
  return `$0.0${String(zeros).split("").map((d) => SUB[Number(d)]).join("")}${digits}`;
}

/** $1.6K, $12.4M. */
export function fmtUsd(n: number): string {
  if (!Number.isFinite(n)) return "—";
  if (Math.abs(n) < 1) return `$${n.toFixed(2)}`;
  return `$${new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: n < 1000 ? 0 : n < 10_000 ? 2 : 1 }).format(n)}`;
}

/** 12.4M, 830K. */
export function fmtAmount(n: number): string {
  return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 2 }).format(n);
}

export function ago(secs: number): string {
  const d = Math.max(0, Math.floor(Date.now() / 1000) - secs);
  if (d < 60) return `${d}s`;
  if (d < 3600) return `${Math.floor(d / 60)}m`;
  if (d < 86400) return `${Math.floor(d / 3600)}h`;
  return `${Math.floor(d / 86400)}d`;
}
