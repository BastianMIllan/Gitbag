"use client";

import { useEffect, useId, useRef, useState } from "react";
import { IconCheck } from "./icons";

type Option = { value: string; label: string; hint?: string };

/** A pill that opens a small dark menu: the app's own dropdown, instead of the browser's. */
export default function MenuSelect({
  label, value, options, onChange,
}: { label: string; value: string; options: Option[]; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false);
  const [hover, setHover] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  const current = options.find((o) => o.value === value) ?? options[0];

  // Close on a click outside or Escape.
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, [open]);

  const pick = (v: string) => {
    setOpen(false);
    if (v !== value) onChange(v);
  };
  const openMenu = () => {
    setHover(Math.max(0, options.indexOf(current)));
    setOpen(true);
  };

  return (
    <div
      ref={root}
      className={`msel${value ? " on" : ""}${open ? " open" : ""}`}
      onKeyDown={(e) => {
        if (e.key === "Escape") return setOpen(false);
        if (!open && (e.key === "ArrowDown" || e.key === "Enter" || e.key === " ")) {
          e.preventDefault();
          return openMenu();
        }
        if (!open) return;
        if (e.key === "ArrowDown") { e.preventDefault(); setHover((h) => (h + 1) % options.length); }
        if (e.key === "ArrowUp") { e.preventDefault(); setHover((h) => (h - 1 + options.length) % options.length); }
        if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(options[hover].value); }
        if (e.key === "Tab") setOpen(false);
      }}
    >
      <button
        type="button"
        className="msel-btn"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => (open ? setOpen(false) : openMenu())}
      >
        <span className="msel-lbl">{label}</span> {current.label}
        <svg className="msel-caret" width="10" height="10" viewBox="0 0 10 10" aria-hidden><path d="M2 3.5 5 6.5 8 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (
        <ul className="msel-menu" role="listbox" id={id} aria-label={label}>
          {options.map((o, i) => (
            <li
              key={o.value}
              role="option"
              aria-selected={o.value === value}
              className={`${i === hover ? "hl" : ""}${o.value === value ? " sel" : ""}`}
              onPointerEnter={() => setHover(i)}
              onClick={() => pick(o.value)}
            >
              <span className="msel-check">{o.value === value && <IconCheck size={14} />}</span>
              <span>{o.label}</span>
              {o.hint && <span className="msel-hint">{o.hint}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
