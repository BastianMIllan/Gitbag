import type { ReactNode } from "react";

// A short, safe summary of a README: its first real paragraphs, cut to a few sentences. Only plain
// text reaches the page; HTML, images, badges, headings, lists and code are dropped.

type Block = { kind: "h" | "p" | "li" | "code"; text: string };

function toBlocks(md: string): Block[] {
  const out: Block[] = [];
  const lines = md.replace(/\r/g, "").replace(/<!--[\s\S]*?-->/g, "").split("\n");
  let para: string[] = [];
  const flush = () => {
    const t = para.join(" ").trim();
    if (t) out.push({ kind: "p", text: t });
    para = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.replace(/<[^>]+>/g, "").trimEnd();
    if (/^\s*```/.test(raw)) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```/.test(lines[i]); i++) code.push(lines[i]);
      if (code.length) out.push({ kind: "code", text: code.slice(0, 12).join("\n") });
      continue;
    }
    if (!line.trim()) { flush(); continue; }
    const img = line.replace(/!\[[^\]]*\]\([^)]*\)/g, "").replace(/\[\s*\]\([^)]*\)/g, "").trim();
    if (!img) continue; // a line of only images or badges
    const h = img.match(/^#{1,6}\s+(.*)$/);
    if (h) { flush(); out.push({ kind: "h", text: h[1] }); continue; }
    if (/^(-{3,}|\*{3,}|_{3,}|={3,})$/.test(img.trim())) { flush(); continue; }
    const li = img.match(/^\s*(?:[-*+]|\d+[.)])\s+(.*)$/);
    if (li) { flush(); out.push({ kind: "li", text: li[1] }); continue; }
    if (/^\s*\|/.test(img)) continue; // tables don't fit the panel
    para.push(img.replace(/^>\s?/, ""));
  }
  flush();
  return out;
}

/** Inline markdown: links become their text, `code` stays code, emphasis marks are removed. */
function inline(text: string): ReactNode[] {
  const clean = text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/(\*\*|__)(.+?)\1/g, "$2")
    .replace(/(^|\W)[*_](\S.*?)[*_](?=\W|$)/g, "$1$2");
  return clean.split(/(`[^`]+`)/g).map((part, i) =>
    part.startsWith("`") && part.endsWith("`") && part.length > 2 ? <code key={i}>{part.slice(1, -1)}</code> : part,
  );
}

/** A few sentences from the top of the README (skipping one that just repeats `skip`, the repo description). */
export default function Readme({ md, skip, maxChars = 320 }: { md: string; skip?: string | null; maxChars?: number }) {
  const blocks = toBlocks(md).slice(0, 40);
  // Real sentences only: skip link rows ("Docs | Discord"), one-word lines and the repeated description.
  const paras = blocks
    .filter((b) => b.kind === "p")
    .map((b) => b.text.trim())
    .filter((t) => t.length >= 40 && (t.match(/\|/g)?.length ?? 0) < 2 && !(skip && norm(t) === norm(skip)));
  let text = "";
  for (const p of paras) {
    text = text ? `${text} ${p}` : p;
    if (text.length >= 220) break;
  }
  if (!text) return null;
  if (text.length > maxChars) {
    // End on a full sentence when one fits, otherwise on a word.
    const cut = text.slice(0, maxChars);
    const dot = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("! "), cut.lastIndexOf("? "));
    text = dot > maxChars * 0.5 ? cut.slice(0, dot + 1) : `${cut.slice(0, cut.lastIndexOf(" "))}…`;
  }
  return <p className="readme">{inline(text)}</p>;
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
