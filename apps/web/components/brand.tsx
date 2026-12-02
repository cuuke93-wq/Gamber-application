/** GAMBER brand assets: the "four legs, hide seat, four petals" mark, wordmark and membership cards. */
import type { CSSProperties } from 'react';

export function LogoMark({ size = 40, variant = 'color', simplified }: { size?: number; variant?: 'color' | 'reversed' | 'mono-dark' | 'mono-light'; simplified?: boolean }) {
  const c = {
    color: { frame: '#6B3A1E', seat: '#F3EDE3', line: '#6B3A1E', petal: '#6B3A1E', leg: '#C98A4B', legStroke: '#8E5A2B' },
    reversed: { frame: '#F3EDE3', seat: '#6B3A1E', line: '#F3EDE3', petal: '#F3EDE3', leg: '#C98A4B', legStroke: '#8E5A2B' },
    'mono-dark': { frame: '#1F1A16', seat: '#FFFFFF', line: '#1F1A16', petal: '#1F1A16', leg: '#1F1A16', legStroke: '#1F1A16' },
    'mono-light': { frame: '#FFFFFF', seat: '#1F1A16', line: '#FFFFFF', petal: '#FFFFFF', leg: '#FFFFFF', legStroke: '#FFFFFF' },
  }[variant];
  const small = simplified ?? size < 36;
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" role="img" aria-label="GAMBER">
      <rect x="16" y="16" width="88" height="88" fill={c.frame} />
      <rect x="32" y="32" width="56" height="56" fill={c.seat} />
      {!small && <rect x="38" y="38" width="44" height="44" fill="none" stroke={c.line} strokeWidth="2.5" />}
      <g fill={c.petal} transform="translate(60 60)">
        {[0, 90, 180, 270].map((r) => <path key={r} transform={`rotate(${r})`} d="M0 -2 C -7 -8 -6 -17 0 -20 C 6 -17 7 -8 0 -2 Z" />)}
      </g>
      {[[16, 16], [104, 16], [16, 104], [104, 104]].map(([x, y]) => <circle key={`${x}${y}`} cx={x} cy={y} r="13" fill={c.leg} stroke={c.legStroke} strokeWidth="2.5" />)}
    </svg>
  );
}

export function Logo({ size = 36, reversed, className = '' }: { size?: number; reversed?: boolean; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 ${className}`}>
      <LogoMark size={size} variant={reversed ? 'reversed' : 'color'} />
      <span className={`wordmark ${reversed ? 'text-chalk' : 'text-ink dark:text-chalk'}`} style={{ fontSize: size * 0.62 }}>GAMBER</span>
    </span>
  );
}

export function AppIcon({ size = 64 }: { size?: number }) {
  return (
    <span className="inline-flex items-center justify-center rounded-[22%] bg-hide" style={{ width: size, height: size }}>
      <LogoMark size={size * 0.78} variant="reversed" simplified={size < 90} />
    </span>
  );
}

export interface CardData {
  fullName: string; memberNumber: string; level: 'standard' | 'vip'; status: string; issuedAt?: string; expiresAt?: string | null; city?: string | null;
  photoUrl?: string | null; qrSvg?: string;
}

/** Digital membership card. Standard: Chalk & Hide Brown. VIP: Ink→Hide gradient with Acacia gold, per the brand card design. */
export function MembershipCard({ card, showQr = true }: { card: CardData; showQr?: boolean }) {
  const vip = card.level === 'vip';
  const bg: CSSProperties = vip
    ? { background: 'linear-gradient(135deg, #1F1A16 0%, #2a1d15 45%, #5a3018 100%)' }
    : { background: 'linear-gradient(135deg, #F3EDE3 0%, #ffffff 55%, #e9e0d2 100%)' };
  const text = vip ? 'text-chalk' : 'text-ink';
  return (
    <div className={`relative aspect-[1.586] w-full max-w-[440px] overflow-hidden rounded-[22px] p-5 shadow-xl ${vip ? 'ring-1 ring-acacia/40' : 'ring-1 ring-hide/20'}`} style={bg}>
      <div className="pointer-events-none absolute -bottom-24 -right-16 h-64 w-64 rounded-full" style={{ border: `34px solid ${vip ? 'rgba(201,138,75,0.45)' : 'rgba(107,58,30,0.10)'}` }} />
      <div className="relative flex h-full flex-col">
        <div className="flex items-start justify-between">
          <span className={`wordmark text-lg ${text}`}>GAMBER</span>
          <span className={`rounded-full px-3 py-1 text-xs font-bold tracking-[0.15em] ${vip ? 'bg-ink text-acacia ring-1 ring-acacia/50' : 'bg-hide text-chalk'}`}>{vip ? 'VIP' : 'MEMBER'}</span>
        </div>
        <div className="mt-2 flex flex-1 items-center gap-4">
          {card.photoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={card.photoUrl} alt="" className={`h-16 w-16 rounded-xl object-cover ring-2 ${vip ? 'ring-acacia' : 'ring-hide/30'}`} />
          ) : <LogoMark size={64} variant={vip ? 'reversed' : 'color'} />}
          {showQr && card.qrSvg && <div className="ml-auto h-[74px] w-[74px] rounded-lg bg-white p-1" dangerouslySetInnerHTML={{ __html: card.qrSvg }} />}
        </div>
        <div className="mt-auto">
          <div className={`font-display text-xl font-bold leading-tight sm:text-2xl ${text}`}>{card.fullName}</div>
          <div className={`mt-1 flex items-end justify-between font-mono text-sm tracking-[0.18em] ${vip ? 'text-chalk/80' : 'text-ink/70'}`}>
            <span>{card.memberNumber}</span>
            <span className="text-[10px] tracking-normal">{card.status !== 'active' ? card.status.toUpperCase() : card.expiresAt ? `VALID TO ${new Date(card.expiresAt).toLocaleDateString('en-GB', { month: '2-digit', year: '2-digit' })}` : card.city ?? ''}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
