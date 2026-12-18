"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { PrivyProvider, useConnectWallet, usePrivy } from "@privy-io/react-auth";
import {
  toSolanaWalletConnectors, useCreateWallet, useExportWallet, useFundWallet, useSignTransaction, useWallets,
} from "@privy-io/react-auth/solana";

// Everyone's wallets, shared by the whole app (Portfolio, the trade box, the launchpad). Wallets are made
// and kept by Privy: log in with email, Google or X and get wallets whose keys Privy holds for the user,
// or connect one you already have (Phantom and others). GitBag never sees a private key: exporting
// one happens inside Privy's own window.
// Which wallets to trade with, and their names, are remembered in this browser.

const APP_ID = process.env.NEXT_PUBLIC_PRIVY_APP_ID;
const SELECTED_KEY = "cr-trade-wallets";
const NAMES_KEY = "cr-wallet-names";

export type AppWallet = {
  address: string;
  name: string;
  embedded: boolean; // made by Privy (can be exported), not a connected outside wallet
  /**
   * Signs a transaction. Trades sign instantly with no pop-up (like GMGN and Axiom) for wallets Privy
   * made; pass { confirm: true } for money leaving the wallet (withdraw, transfer, launch) to show
   * Privy's confirmation first. Imported wallets (Phantom...) always ask in their own app.
   */
  sign: (tx: Uint8Array, opts?: { confirm?: boolean }) => Promise<Uint8Array>;
};

export type WalletsState = {
  enabled: boolean; // Privy is set up on this site
  ready: boolean;
  authed: boolean;
  login: () => void;
  logout: () => void;
  /** Import an outside wallet (Phantom and others) to trade with. */
  connect: () => void;
  /** Stop trading with an imported wallet (it stays in the user's own wallet app). */
  forget: (address: string) => void;
  wallets: AppWallet[];
  /** Wallets picked for trading, in the order shown. Never empty when there are wallets. */
  selected: AppWallet[];
  /** The first picked wallet: the one used where only one wallet makes sense. */
  active: AppWallet | null;
  toggle: (address: string) => void;
  selectOnly: (address: string) => void;
  selectAll: (on: boolean) => void;
  rename: (address: string, name: string) => void;
  createWallet: () => Promise<void>;
  exportWallet: (address: string) => Promise<void>;
  fund: (address: string) => Promise<void>;
};

const noop = () => {};
const off: WalletsState = {
  enabled: false, ready: true, authed: false, login: noop, logout: noop, connect: noop, forget: noop, wallets: [], selected: [], active: null,
  toggle: noop, selectOnly: noop, selectAll: noop, rename: noop,
  createWallet: async () => {}, exportWallet: async () => {}, fund: async () => {},
};
const Ctx = createContext<WalletsState>(off);

export const useAppWallets = () => useContext(Ctx);

function readJson<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}

export default function WalletProvider({ children }: { children: React.ReactNode }) {
  const connectors = useMemo(() => toSolanaWalletConnectors(), []);
  if (!APP_ID) return <Ctx.Provider value={off}>{children}</Ctx.Provider>;
  return (
    <PrivyProvider
      appId={APP_ID}
      config={{
        appearance: { theme: "dark", accentColor: "#3fb950", walletChainType: "solana-only" },
        loginMethods: ["github", "email", "google", "twitter", "wallet"],
        // Like GMGN and Fomo: whatever you log in with (Phantom, email, Google, X), you trade from a
        // fresh wallet made for you. The wallet you logged in with only proves who you are.
        embeddedWallets: { solana: { createOnLogin: "all-users" }, ethereum: { createOnLogin: "off" }, showWalletUIs: false },
        externalWallets: { solana: { connectors } },
      }}
    >
      <PrivyWallets>{children}</PrivyWallets>
    </PrivyProvider>
  );
}

function PrivyWallets({ children }: { children: React.ReactNode }) {
  const { ready, authenticated, login, logout, user } = usePrivy();
  const { wallets: raw } = useWallets();
  const { signTransaction } = useSignTransaction();
  const { createWallet: create } = useCreateWallet();
  const { exportWallet: exp } = useExportWallet();
  const { fundWallet } = useFundWallet();
  const [picked, setPicked] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});

  useEffect(() => {
    setPicked(readJson<string[]>(SELECTED_KEY, []));
    setNames(readJson<Record<string, string>>(NAMES_KEY, {}));
  }, []);
  const savePicked = useCallback((next: string[]) => {
    setPicked(next);
    try { localStorage.setItem(SELECTED_KEY, JSON.stringify(next)); } catch { /* private mode */ }
  }, []);

  // Trading wallets are the ones Privy made for this account, plus outside wallets the user imported
  // on purpose with "Import wallet" (remembered in this browser, per account). The wallet used to log in
  // and any installed extension (MetaMask's Solana account, say) stay out unless imported.
  const importKey = user?.id ? `cr-imported:${user.id}` : null;
  const [imported, setImported] = useState<string[]>([]);
  useEffect(() => { setImported(importKey ? readJson<string[]>(importKey, []) : []); }, [importKey]);
  const saveImported = useCallback((next: string[]) => {
    setImported(next);
    if (importKey) try { localStorage.setItem(importKey, JSON.stringify(next)); } catch { /* private mode */ }
  }, [importKey]);
  const { connectWallet } = useConnectWallet({
    onSuccess: ({ wallet }) => {
      if (/^0x/i.test(wallet.address)) return; // Solana only
      saveImported([...new Set([...imported, wallet.address])]);
    },
  });

  const wallets = useMemo<AppWallet[]>(() => {
    // Privy's own wallets first, in the order they were made; connected wallets after.
    const mine = raw.filter((w) => w.standardWallet.name === "Privy" || imported.includes(w.address));
    const sorted = [...mine].sort((a, b) => Number(b.standardWallet.name === "Privy") - Number(a.standardWallet.name === "Privy"));
    let n = 0;
    return sorted.map((w) => {
      const embedded = w.standardWallet.name === "Privy";
      const fallback = embedded ? (n++ === 0 ? "Main wallet" : `Wallet ${n}`) : w.standardWallet.name;
      return {
        address: w.address,
        name: names[w.address] || fallback,
        embedded,
        sign: async (transaction: Uint8Array, opts?: { confirm?: boolean }) =>
          (await signTransaction({ transaction, wallet: w, chain: "solana:mainnet", options: { uiOptions: { showWalletUIs: !!opts?.confirm } } })).signedTransaction,
      };
    });
  }, [raw, imported, names, signTransaction]);

  const made = useRef(false);
  useEffect(() => {
    if (!ready || !authenticated || made.current) return;
    if (raw.some((w) => w.standardWallet.name === "Privy")) return;
    // Wait a moment: Privy may still be making it from the login itself.
    const t = setTimeout(() => {
      made.current = true;
      void create().catch(() => { made.current = false; });
    }, 3000);
    return () => clearTimeout(t);
  }, [ready, authenticated, raw, create]);

  const selected = useMemo(() => {
    const s = wallets.filter((w) => picked.includes(w.address));
    return s.length ? s : wallets.slice(0, 1);
  }, [wallets, picked]);

  const value = useMemo<WalletsState>(() => ({
    enabled: true,
    ready,
    authed: authenticated,
    login: () => login(),
    logout: () => void logout(),
    connect: () => connectWallet({ walletChainType: "solana-only" }),
    forget: (a) => saveImported(imported.filter((x) => x !== a)),
    wallets,
    selected,
    active: selected[0] ?? null,
    toggle: (a) => {
      const cur = selected.map((w) => w.address);
      const next = cur.includes(a) ? cur.filter((x) => x !== a) : [...cur, a];
      savePicked(next.length ? next : cur); // always keep at least one
    },
    selectOnly: (a) => savePicked([a]),
    selectAll: (on) => savePicked(on ? wallets.map((w) => w.address) : wallets.slice(0, 1).map((w) => w.address)),
    rename: (a, name) => {
      setNames((prev) => {
        const next = { ...prev, [a]: name.trim().slice(0, 24) };
        if (!next[a]) delete next[a];
        try { localStorage.setItem(NAMES_KEY, JSON.stringify(next)); } catch { /* private mode */ }
        return next;
      });
    },
    createWallet: async () => {
      const hasEmbedded = wallets.some((w) => w.embedded);
      await create(hasEmbedded ? { createAdditional: true } : undefined);
    },
    exportWallet: async (address) => exp({ address }),
    fund: async (address) => fundWallet({ address }),
  }), [ready, authenticated, login, logout, connectWallet, imported, saveImported, wallets, selected, savePicked, create, exp, fundWallet]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
