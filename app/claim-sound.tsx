"use client";

import { useEffect, useSyncExternalStore } from "react";
import { IconVolume, IconVolumeOff } from "./icons";

// The "bing" when a new claim lands. Made with the Web Audio API, so there's no sound file to load.
// On by default; the choice is kept in this browser.

const KEY = "claim_sound";
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => {
  listeners.add(fn);
  window.addEventListener("storage", fn);
  return () => {
    listeners.delete(fn);
    window.removeEventListener("storage", fn);
  };
};
const readOn = () => {
  try {
    return localStorage.getItem(KEY) !== "0";
  } catch {
    return true;
  }
};

/** Whether this browser wants the sound (true until turned off). */
export function soundOn() {
  return typeof window !== "undefined" && readOn();
}

function setOn(on: boolean) {
  try {
    localStorage.setItem(KEY, on ? "1" : "0");
  } catch {
    /* private mode: the choice just isn't remembered */
  }
  listeners.forEach((fn) => fn());
}

let ctx: AudioContext | null = null;
function audio() {
  if (!ctx) {
    const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
  }
  return ctx;
}

type Note = readonly [freq: number, start: number, level: number];

// A bright two-tone bell, "bi-ing": E6 then B6, with a little shimmer on top.
const BING: Note[] = [[1318.5, 0, 1], [1975.5, 0.09, 0.8], [3951, 0.09, 0.12]];
// A first claim ever gets a rising gold chime instead: C6, E6, G6, C7.
const GOLD: Note[] = [[1046.5, 0, 0.9], [1318.5, 0.11, 0.9], [1568, 0.22, 0.9], [2093, 0.33, 1], [4186, 0.33, 0.1]];

/** A new claim. */
export const playBing = () => ring(BING);
/** A dev's first claim ever. */
export const playGold = () => ring(GOLD);

function ring(notes: Note[]) {
  const ac = audio();
  if (!ac) return;
  if (ac.state === "suspended") void ac.resume();
  const t = ac.currentTime + 0.01;
  const out = ac.createGain();
  out.gain.value = 0.2;
  out.connect(ac.destination);
  for (const [freq, start, level] of notes) {
    const osc = ac.createOscillator();
    const g = ac.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t + start);
    g.gain.exponentialRampToValueAtTime(level, t + start + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + start + 1.3);
    osc.connect(g).connect(out);
    osc.start(t + start);
    osc.stop(t + start + 1.35);
  }
}

// Newest claim time this tab has already seen, kept across page changes so moving around doesn't ring.
let newestSeen: number | null = null;

/** Rings when a refresh brings a claim newer than any this tab has shown; a gold chime if one is a first claim. */
export function ClaimSound({ newest, newestFirst }: { newest: number | null; newestFirst: number | null }) {

  // Browsers only allow sound after the visitor has interacted with the page, so unlock it on the first tap.
  useEffect(() => {
    const unlock = () => {
      const ac = audio();
      if (ac?.state === "suspended") void ac.resume();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  useEffect(() => {
    if (newest === null) return;
    if (newestSeen !== null && newest > newestSeen && readOn()) {
      if (newestFirst !== null && newestFirst > newestSeen) playGold();
      else playBing();
    }
    newestSeen = Math.max(newestSeen ?? 0, newest);
  }, [newest, newestFirst]);

  return null;
}

/** The mute switch, in the top bar. */
export function SoundToggle() {
  const on = useSyncExternalStore(subscribe, readOn, () => true);
  return (
    <button
      type="button"
      className={on ? "sound-btn on" : "sound-btn"}
      onClick={() => {
        setOn(!on);
        if (!on) playBing(); // a preview, so it's clear what it sounds like
      }}
      aria-pressed={on}
      aria-label={on ? "Mute claim sound" : "Turn on claim sound"}
      data-tip={on ? "A sound plays when someone claims. Click to mute." : "Muted. Click to hear a sound when someone claims."}
      data-tip-pos="below-end"
    >
      {on ? <IconVolume size={16} /> : <IconVolumeOff size={16} />}
    </button>
  );
}
