"use client";

import { useCallback, useEffect, useRef, useState } from "react";

// The floating live chat: a bubble in the corner that opens a small, fixed-size chat window.
// It can be minimized back to the bubble. On phones the open chat fills the screen, like a messaging app.

type Msg = { id: string; at: number; name: string; text: string };

const OPEN_POLL_MS = 3000;
const CLOSED_POLL_MS = 15000;
const NAME_KEY = "chat_name";
const OPEN_KEY = "chat_open";
const SEEN_KEY = "chat_seen";

const hhmm = (t: number) => new Date(t).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

export default function ChatWidget() {
  const [open, setOpen] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [name, setName] = useState("");
  const [nameDraft, setNameDraft] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [seen, setSeen] = useState(0);
  const last = useRef(0);
  const list = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      setName(localStorage.getItem(NAME_KEY) ?? "");
      setOpen(localStorage.getItem(OPEN_KEY) === "1");
      setSeen(Number(localStorage.getItem(SEEN_KEY)) || 0);
    } catch {
      /* private mode */
    }
  }, []);

  const poll = useCallback(async () => {
    if (document.visibilityState !== "visible") return;
    try {
      const r = await fetch(`/api/chat?after=${last.current}`, { cache: "no-store" });
      if (!r.ok) return;
      const { messages } = (await r.json()) as { messages: Msg[] };
      if (messages.length) {
        last.current = messages[messages.length - 1].at;
        setMsgs((old) => {
          const ids = new Set(old.map((m) => m.id));
          return [...old, ...messages.filter((m) => !ids.has(m.id))].slice(-100);
        });
      }
    } catch {
      /* offline for a moment */
    }
  }, []);

  useEffect(() => {
    void poll();
    const t = setInterval(poll, open ? OPEN_POLL_MS : CLOSED_POLL_MS);
    return () => clearInterval(t);
  }, [open, poll]);

  // While open, everything is read; keep the view pinned to the newest message.
  const newest = msgs[msgs.length - 1]?.at ?? 0;
  useEffect(() => {
    if (!open) return;
    if (newest > seen) {
      setSeen(newest);
      try {
        localStorage.setItem(SEEN_KEY, String(newest));
      } catch {}
    }
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [open, newest, seen]);

  const unread = open ? 0 : msgs.filter((m) => m.at > seen).length;

  const toggle = (v: boolean) => {
    setOpen(v);
    try {
      localStorage.setItem(OPEN_KEY, v ? "1" : "0");
    } catch {}
  };

  const saveName = (e: React.FormEvent) => {
    e.preventDefault();
    const n = nameDraft.trim();
    if (!/^[A-Za-z0-9_][A-Za-z0-9_ .-]{1,19}$/.test(n)) return setErr("2–20 letters, numbers, spaces or _ . -");
    setErr(null);
    setName(n);
    try {
      localStorage.setItem(NAME_KEY, n);
    } catch {}
  };

  const send = async (e: React.FormEvent) => {
    e.preventDefault();
    const t = text.trim();
    if (!t || sending) return;
    setSending(true);
    setErr(null);
    try {
      const r = await fetch("/api/chat", { method: "POST", body: JSON.stringify({ name, text: t }) });
      const body = (await r.json()) as { message?: Msg; error?: string };
      if (!r.ok || !body.message) throw new Error(body.error || "Couldn't send");
      setText("");
      setMsgs((old) => (old.some((m) => m.id === body.message!.id) ? old : [...old, body.message!]));
      last.current = Math.max(last.current, body.message.at);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Couldn't send");
    } finally {
      setSending(false);
    }
  };

  if (!open) {
    return (
      <button className="chat-bubble" onClick={() => toggle(true)} aria-label={`Open live chat${unread ? `, ${unread} new` : ""}`}>
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z" />
        </svg>
        <span>Chat</span>
        {unread > 0 && <i>{unread > 99 ? "99+" : unread}</i>}
      </button>
    );
  }

  return (
    <section className="chat-win" aria-label="Live chat">
      <header className="chat-h">
        <span><i className="lc-dot" /> Live chat</span>
        <button onClick={() => toggle(false)} aria-label="Minimize chat" data-tip="Minimize">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M6 12h12" /></svg>
        </button>
      </header>
      <div className="chat-list" ref={list}>
        {msgs.length === 0 && <p className="chat-empty">No messages yet. Say hi 👋</p>}
        {msgs.map((m) => (
          <div key={m.id} className={`chat-msg${m.name === name ? " me" : ""}`}>
            <span className="chat-meta"><b>{m.name}</b> {hhmm(m.at)}</span>
            <p>{m.text}</p>
          </div>
        ))}
      </div>
      {name ? (
        <form className="chat-in" onSubmit={send}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={280} placeholder={`Message as ${name}`} aria-label="Message" />
          <button disabled={sending || !text.trim()}>Send</button>
        </form>
      ) : (
        <form className="chat-in" onSubmit={saveName}>
          <input value={nameDraft} onChange={(e) => setNameDraft(e.target.value)} maxLength={20} placeholder="Pick a name to chat" aria-label="Your chat name" />
          <button disabled={!nameDraft.trim()}>Join</button>
        </form>
      )}
      {err && <p className="chat-err">{err}</p>}
    </section>
  );
}
