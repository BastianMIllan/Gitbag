"use client";

import { useCallback, useEffect, useState } from "react";
import { ago } from "./fmt";

// Thesis: short posts about why someone is in (or out of) this coin. Uses the same name as the live chat.

type Post = { id: string; at: number; name: string; text: string };

const MAX = 600;
const NAME_KEY = "chat_name";
const NAME_RE = /^[A-Za-z0-9_][A-Za-z0-9_ .-]{1,19}$/;

export default function Thesis({ mint, onCount }: { mint: string; onCount?: (n: number) => void }) {
  const [posts, setPosts] = useState<Post[] | null>(null);
  const [name, setName] = useState("");
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);

  useEffect(() => {
    try {
      setName(localStorage.getItem(NAME_KEY) ?? "");
    } catch {}
  }, []);

  const load = useCallback(async () => {
    try {
      const r = await fetch(`/api/chat?room=${mint}`, { cache: "no-store" });
      if (!r.ok) return;
      const { messages } = (await r.json()) as { messages: Post[] };
      setPosts(messages.slice().reverse());
    } catch {
      setPosts((p) => p ?? []);
    }
  }, [mint]);

  useEffect(() => {
    void load();
    const t = setInterval(() => document.visibilityState === "visible" && void load(), 20_000);
    return () => clearInterval(t);
  }, [load]);

  useEffect(() => {
    if (posts) onCount?.(posts.length);
  }, [posts, onCount]);

  const post = async (e: React.FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!NAME_RE.test(n)) return setErr("Pick a name: 2–20 letters, numbers, spaces or _ . -");
    if (!text.trim() || sending) return;
    setSending(true);
    setErr(null);
    try {
      const r = await fetch("/api/chat", { method: "POST", body: JSON.stringify({ room: mint, name: n, text }) });
      const body = (await r.json()) as { message?: Post; error?: string };
      if (!r.ok || !body.message) throw new Error(body.error || "Couldn't post");
      try {
        localStorage.setItem(NAME_KEY, n);
      } catch {}
      setText("");
      setPosts((p) => [body.message!, ...(p ?? [])]);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Couldn't post");
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="th">
      <form className="th-form" onSubmit={post}>
        <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={MAX} rows={2} placeholder="What's your thesis on this coin?" aria-label="Your thesis" />
        <div className="th-row">
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={20} placeholder="Your name" aria-label="Your name" />
          <span className="muted">{text.length}/{MAX}</span>
          <button disabled={sending || !text.trim()}>Post</button>
        </div>
        {err && <p className="chat-err">{err}</p>}
      </form>
      {!posts && <p className="muted sm tl-msg">Loading…</p>}
      {posts && posts.length === 0 && <p className="muted sm tl-msg">No thesis yet. Be the first to say why you&apos;re in.</p>}
      {posts?.map((p) => (
        <div key={p.id} className="th-post">
          <span className="chat-meta"><b>{p.name}</b> {ago(Math.floor(p.at / 1000))} ago</span>
          <p>{p.text}</p>
        </div>
      ))}
    </div>
  );
}
