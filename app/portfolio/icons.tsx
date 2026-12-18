// Line icons for the Portfolio page. 24-unit grid, inherit currentColor.
type P = { size?: number; className?: string; fill?: string };

function S({ size = 16, className, children, fill = "none" }: P & { children: React.ReactNode }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill={fill} stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden>
      {children}
    </svg>
  );
}

export const IWallet = (p: P) => <S {...p}><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 9h18M16 14h2" /></S>;
export const ISettings = (p: P) => (
  <S {...p}>
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
  </S>
);
export const IShare = (p: P) => <S {...p}><path d="M12 15V3M7 8l5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6" /></S>;
export const IArchive = (p: P) => <S {...p}><path d="M12 3 3 8l9 5 9-5-9-5z" /><path d="m3 13 9 5 9-5" /></S>;
export const IPlus = (p: P) => <S {...p}><path d="M12 5v14M5 12h14" /></S>;
export const IRight = (p: P) => <S {...p}><path d="m9 6 6 6-6 6" /></S>;
export const IDown = (p: P) => <S {...p}><path d="m6 9 6 6 6-6" /></S>;
export const IPen = (p: P) => <S {...p}><path d="M12 20h9M16.5 3.5a2.1 2.1 0 1 1 3 3L7 19l-4 1 1-4z" /></S>;
export const ICopy = (p: P) => <S {...p}><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></S>;
export const IBars = (p: P) => <S {...p}><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M8 16v-4M12 16V8M16 16v-6" /></S>;
export const IOut = (p: P) => <S {...p}><path d="M7 17 17 7M8 7h9v9" /></S>;
export const IMore = (p: P) => <S {...p}><circle cx="5" cy="12" r="1" fill="currentColor" /><circle cx="12" cy="12" r="1" fill="currentColor" /><circle cx="19" cy="12" r="1" fill="currentColor" /></S>;
export const IGrip = (p: P) => (
  <S {...p}>
    {[9, 15].map((x) => [6, 12, 18].map((y) => <circle key={`${x}${y}`} cx={x} cy={y} r=".9" fill="currentColor" />))}
  </S>
);
export const ICalendar = (p: P) => <S {...p}><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 10h18M8 14h2M8 17h2" /></S>;
export const IDeposit = (p: P) => <S {...p}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /><path d="M12 8v8M8.5 12.5 12 16l3.5-3.5" /></S>;
export const IBuy = (p: P) => <S {...p}><path d="M21 12a9 9 0 1 1-3-6.7L21 8" /><path d="M21 3v5h-5" /><path d="M14 9.5c-.5-.9-1.3-1.2-2.2-1.2-1.2 0-2.1.7-2.1 1.7 0 2.4 4.6 1.3 4.6 3.8 0 1.1-1 1.8-2.3 1.8-1 0-1.9-.4-2.4-1.3M12 7v1.3M12 15.6V17" /></S>;
export const IWithdraw = (p: P) => <S {...p}><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /><path d="M12 16V8M8.5 11.5 12 8l3.5 3.5" /></S>;
export const IMerge = (p: P) => <S {...p}><circle cx="6" cy="5" r="2.5" /><circle cx="18" cy="5" r="2.5" /><circle cx="12" cy="19" r="2.5" /><path d="M6 7.5c0 4 6 4 6 9M18 7.5c0 4-6 4-6 9" /></S>;
export const ISplit = (p: P) => <S {...p}><circle cx="12" cy="5" r="2.5" /><circle cx="6" cy="19" r="2.5" /><circle cx="18" cy="19" r="2.5" /><path d="M12 7.5v4M12 11.5c-6 0-6 2-6 5M12 11.5c6 0 6 2 6 5" /></S>;
export const ITransfer = (p: P) => <S {...p}><path d="M4 9h16l-4-4M20 15H4l4 4" /></S>;
export const IBridge = (p: P) => <S {...p}><path d="M12 12c-2-2.7-3.6-4-5.5-4a4 4 0 0 0 0 8c1.9 0 3.5-1.3 5.5-4zm0 0c2 2.7 3.6 4 5.5 4a4 4 0 0 0 0-8c-1.9 0-3.5 1.3-5.5 4z" /></S>;
export const ICard = (p: P) => <S {...p}><rect x="3" y="4" width="18" height="16" rx="2.5" /><path d="M3 9h18M7 14h4" /></S>;
export const ISearch = (p: P) => <S {...p}><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></S>;
export const IEye = (p: P) => <S {...p}><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></S>;
export const IEyeOff = (p: P) => <S {...p}><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.4 0 10 7 10 7a17 17 0 0 1-3.2 4M6.6 6.6A17 17 0 0 0 2 12s3.6 7 10 7a9.7 9.7 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2" /></S>;
export const IZap = (p: P) => <S {...p} fill="currentColor"><path d="M13 2 4 14h7l-1 8 9-12h-7z" strokeWidth={1.2} /></S>;
export const IStar = (p: P) => <S {...p}><path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z" /></S>;
export const IFolder = (p: P) => <S {...p}><rect x="3" y="5" width="18" height="15" rx="2" /><path d="M3 10h18M8 5V3h8v2" /></S>;
export const IHelp = (p: P) => <S {...p}><circle cx="12" cy="12" r="9" /><path d="M9.5 9.5a2.5 2.5 0 0 1 4.9.8c0 1.7-2.4 2.2-2.4 3.7M12 17h.01" /></S>;
export const ISort = (p: P) => <S {...p}><path d="m8 10 4-4 4 4M8 14l4 4 4-4" /></S>;
export const ISwap = (p: P) => <S {...p}><path d="M7 7h11l-3-3M17 17H6l3 3" /></S>;

/** Solana's mark: three slanted bars in its gradient. */
export function ISol({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden>
      <defs>
        <linearGradient id="pf-sol" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stopColor="#9945ff" />
          <stop offset="1" stopColor="#14f195" />
        </linearGradient>
      </defs>
      <path fill="url(#pf-sol)" d="M6 4h15l-3 3.5H3zM3 10.25h15l3 3.5H6zM6 16.5h15l-3 3.5H3z" />
    </svg>
  );
}
