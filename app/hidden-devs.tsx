"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore, useTransition, type ReactNode } from "react";
import { HIDDEN_COOKIE, MAX_HIDDEN, parseHidden } from "@/lib/hidden-ids";
import { IconEye, IconEyeOff } from "./icons";
import { useNewGlow } from "./new-glow";

// The list of hidden devs lives in a cookie, so the server already leaves them out of the page.
// This store only tracks what changed since the page loaded: cards vanish (or come back) the
// moment you click, before the server catches up, and the first render always matches the HTML.
type Change = { id: string; name: string };
type State = { hidden: string[]; shown: string[]; last: Change | null };
const INITIAL: State = { hidden: [], shown: [], last: null };
let state = INITIAL;
const listeners = new Set<() => void>();

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}
function update(next: State) {
  state = next;
  listeners.forEach((l) => l());
}
function useChanges() {
  return useSyncExternalStore(subscribe, () => state, () => INITIAL);
}

function readCookie() {
  const m = document.cookie.match(new RegExp(`(?:^|; )${HIDDEN_COOKIE}=([^;]*)`));
  return parseHidden(m?.[1]);
}
function writeCookie(ids: string[]) {
  const keep = ids.slice(-MAX_HIDDEN);
  document.cookie = `${HIDDEN_COOKIE}=${keep.join(".")}; path=/; max-age=${keep.length ? 60 * 60 * 24 * 365 : 0}; samesite=lax`;
}

function hideDev(id: string, name: string) {
  writeCookie([...readCookie().filter((x) => x !== id), id]);
  update({ hidden: [...state.hidden.filter((x) => x !== id), id], shown: state.shown.filter((x) => x !== id), last: { id, name } });
}
function showDev(id: string) {
  writeCookie(readCookie().filter((x) => x !== id));
  update({
    hidden: state.hidden.filter((x) => x !== id),
    shown: [...state.shown.filter((x) => x !== id), id],
    last: state.last?.id === id ? null : state.last,
  });
}
function showAll() {
  const ids = readCookie();
  writeCookie([]);
  update({ hidden: [], shown: [...new Set([...state.shown, ...state.hidden, ...ids])], last: null });
}

/** Runs a hide/show change, then asks the server for the updated page (counts, sidebar). */
function useAct() {
  const router = useRouter();
  const [, startTransition] = useTransition();
  return (change: () => void) => {
    change();
    startTransition(() => router.refresh());
  };
}

/** A feed card that disappears as soon as its dev is hidden. */
export function HideableItem({ devId, ts, className, children }: { devId: string | null; ts?: number; className?: string; children: ReactNode }) {
  const { hidden } = useChanges();
  const ref = useNewGlow<HTMLLIElement>(ts);
  if (devId && hidden.includes(devId)) return null;
  return <li ref={ref} className={className}>{children}</li>;
}

/** Hides a dev. `compact` shows just the eye icon, to sit in a row of small tags. */
export function HideDevButton({ id, name, compact }: { id: string; name: string; compact?: boolean }) {
  const act = useAct();
  return (
    <button
      type="button"
      className={compact ? "label hide-btn icon-only" : "label hide-btn"}
      data-tip={`Hide ${name}: their claims disappear from your feed. Bring them back any time under "Hidden devs".`}
      data-tip-pos="end"
      aria-label={`Hide ${name}`}
      onClick={() => act(() => hideDev(id, name))}
    >
      <IconEyeOff size={12} />{!compact && " Hide dev"}
    </button>
  );
}

/** Hide / show toggle on a dev's profile page. */
export function HideToggle({ id, name, hiddenNow }: { id: string; name: string; hiddenNow: boolean }) {
  const { hidden, shown } = useChanges();
  const act = useAct();
  const isHidden = hidden.includes(id) || (hiddenNow && !shown.includes(id));
  return isHidden ? (
    <button type="button" className="btn sm" onClick={() => act(() => showDev(id))}>
      <IconEye size={15} /> Show in feed
    </button>
  ) : (
    <button type="button" className="btn sm" onClick={() => act(() => hideDev(id, name))}>
      <IconEyeOff size={15} /> Hide<span className="wide-only"> from feed</span>
    </button>
  );
}

/** One row in the "hidden devs" list; it drops out once that dev is shown again. */
export function HiddenRow({ id, children }: { id: string; children: ReactNode }) {
  const { shown } = useChanges();
  if (shown.includes(id)) return null;
  return <li>{children}</li>;
}

export function ShowDevButton({ id }: { id: string }) {
  const act = useAct();
  return (
    <button type="button" className="btn sm" onClick={() => act(() => showDev(id))}>
      <IconEye size={14} /> Show
    </button>
  );
}

export function ShowAllButton() {
  const act = useAct();
  return (
    <button type="button" className="btn sm" onClick={() => act(showAll)}>
      <IconEye size={14} /> Show all again
    </button>
  );
}

/** "Hid X from your feed · Undo", shown for a few seconds after hiding someone. */
export function HideToast() {
  const { last } = useChanges();
  const act = useAct();
  const [dismissed, setDismissed] = useState<Change | null>(null);
  useEffect(() => {
    if (!last) return;
    const t = setTimeout(() => setDismissed(last), 7000);
    return () => clearTimeout(t);
  }, [last]);
  if (!last || dismissed === last) return null;
  return (
    <div className="toast" role="status">
      <IconEyeOff size={15} />
      <span>Hid <b>{last.name}</b> from your feed.</span>
      <button type="button" className="toast-undo" onClick={() => act(() => showDev(last.id))}>Undo</button>
      <button type="button" className="toast-x" aria-label="Dismiss" onClick={() => setDismissed(last)}>×</button>
    </div>
  );
}
