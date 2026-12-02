'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type ReactNode } from 'react';
import { Logo, LogoMark } from './brand';
import { Loading } from './ui';
import { api } from '@/lib/api';
import { homeFor, useAuth, useTheme, type Me } from '@/lib/hooks';

export function ThemeToggle() {
  const { dark, toggle } = useTheme();
  return <button onClick={toggle} className="rounded-full p-2 text-lg hover:bg-black/5 dark:hover:bg-white/10" aria-label="Toggle dark mode" title="Light / dark">{dark ? '☀' : '☾'}</button>;
}

export function Bell() {
  const [n, setN] = useState(0);
  useEffect(() => {
    const load = () => api('/notifications?unread=true&pageSize=1').then((r) => setN(r.unread)).catch(() => {});
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  return (
    <Link href="/notifications" className="relative rounded-full p-2 text-lg hover:bg-black/5 dark:hover:bg-white/10" aria-label={`Notifications (${n} unread)`}>
      🔔{n > 0 && <span className="absolute -right-0.5 -top-0.5 min-w-5 rounded-full bg-danger px-1 text-center text-[11px] font-bold text-white">{n > 99 ? '99+' : n}</span>}
    </Link>
  );
}

export function PublicHeader() {
  const { me } = useAuth();
  const [open, setOpen] = useState(false);
  const links = [['Marketplace', '/market'], ['Hospitals', '/hospitals'], ['Hotels', '/hotels'], ['Membership', '/membership'], ['How it works', '/how-it-works'], ['For business', '/business-registration']];
  return (
    <header className="sticky top-0 z-40 border-b border-chalk-200 bg-chalk/90 backdrop-blur dark:border-white/10 dark:bg-[#17120f]/90">
      <div className="mx-auto flex max-w-7xl items-center gap-4 px-4 py-3">
        <Link href="/" aria-label="GAMBER home"><Logo size={34} /></Link>
        <nav className="ml-6 hidden gap-1 lg:flex">
          {links.map(([l, h]) => <Link key={h} href={h} className="rounded-lg px-3 py-2 text-sm font-medium text-ink/75 hover:bg-hide/10 hover:text-hide dark:text-chalk/75">{l}</Link>)}
        </nav>
        <div className="ml-auto flex items-center gap-1">
          <ThemeToggle />
          {me ? <Link href={homeFor(me)} className="btn-primary py-2">My GAMBER</Link> : (
            <>
              <Link href="/login" className="btn-ghost hidden py-2 sm:inline-flex">Sign in</Link>
              <Link href="/register" className="btn-primary py-2">Join GAMBER</Link>
            </>
          )}
          <button className="rounded-lg p-2 text-2xl lg:hidden" onClick={() => setOpen(!open)} aria-label="Menu">☰</button>
        </div>
      </div>
      {open && <nav className="flex flex-col border-t border-chalk-200 px-4 py-2 lg:hidden dark:border-white/10">{links.map(([l, h]) => <Link key={h} href={h} onClick={() => setOpen(false)} className="py-2.5 font-medium">{l}</Link>)}</nav>}
    </header>
  );
}

export function Footer() {
  return (
    <footer className="mt-20 bg-ink text-chalk">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 md:grid-cols-4">
        <div>
          <Logo size={34} reversed />
          <p className="mt-3 text-sm text-chalk/70">Membership Shopping &amp; Services Marketplace.<br />SHOP • SAVE • ENJOY</p>
          <p className="mt-3 text-sm text-acacia">Garowe · Mogadishu · Nairobi</p>
        </div>
        {[
          ['Members', [['Join GAMBER', '/register'], ['Membership benefits', '/membership'], ['Marketplace', '/market'], ['Hospitals', '/hospitals'], ['Hotels', '/hotels']]],
          ['Businesses', [['Register your business', '/business-registration'], ['How QR payments work', '/how-it-works'], ['Sign in', '/login']]],
          ['GAMBER', [['About', '/about'], ['Contact', '/contact'], ['FAQ', '/faq'], ['Privacy policy', '/privacy'], ['Terms & conditions', '/terms']]],
        ].map(([title, items]) => (
          <div key={title as string}>
            <div className="label !text-acacia">{title as string}</div>
            <ul className="mt-3 space-y-2 text-sm">{(items as string[][]).map(([l, h]) => <li key={h}><Link href={h} className="text-chalk/80 hover:text-white">{l}</Link></li>)}</ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10 py-4 text-center text-xs text-chalk/50">© {new Date().getFullYear()} GAMBER. Built to stand.</div>
    </footer>
  );
}

export function PublicShell({ children }: { children: ReactNode }) {
  return <><PublicHeader /><main className="animate-fade-in">{children}</main><Footer /></>;
}

/* ───────── Authenticated app shell ───────── */
export type NavItem = { label: string; href: string; icon: string; show?: boolean; section?: string };

export function AppShell({ nav, children, title, mobileNav, context }: { nav: NavItem[]; children: ReactNode; title: string; mobileNav?: NavItem[]; context?: ReactNode }) {
  const path = usePathname();
  const { me, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const items = nav.filter((n) => n.show !== false);
  const active = (href: string) => path === href || (href.split('/').length > 2 && path.startsWith(href + '/'));
  let lastSection: string | undefined;
  const sidebar = (
    <nav className="flex flex-col gap-0.5 px-3 pb-6">
      {items.map((n) => {
        const header = n.section && n.section !== lastSection ? n.section : null;
        lastSection = n.section ?? lastSection;
        return (
          <div key={n.href}>
            {header && <div className="mt-4 mb-1 px-3 text-[11px] font-bold uppercase tracking-widest text-chalk/40">{header}</div>}
            <Link href={n.href} onClick={() => setOpen(false)} className={`flex items-center gap-3 rounded-xl px-3 py-2 text-[14.5px] font-medium transition ${active(n.href) ? 'bg-chalk text-hide' : 'text-chalk/80 hover:bg-white/10 hover:text-white'}`}>
              <span className="w-5 text-center">{n.icon}</span>{n.label}
            </Link>
          </div>
        );
      })}
    </nav>
  );
  return (
    <div className="min-h-screen md:flex">
      <aside className={`no-print fixed inset-y-0 left-0 z-50 w-72 transform overflow-y-auto bg-hide-700 transition md:sticky md:top-0 md:h-screen md:translate-x-0 ${open ? 'translate-x-0' : '-translate-x-full'}`} style={{ background: 'linear-gradient(180deg,#4a2714 0%,#2a1d15 100%)' }}>
        <div className="flex items-center gap-2 px-5 py-5">
          <Link href="/" className="flex items-center gap-2.5"><LogoMark size={36} variant="reversed" /><span className="wordmark text-xl text-chalk">GAMBER</span></Link>
        </div>
        {context && <div className="px-4 pb-3">{context}</div>}
        <div className="px-5 pb-2 text-[11px] font-bold uppercase tracking-widest text-acacia">{title}</div>
        {sidebar}
      </aside>
      {open && <div className="fixed inset-0 z-40 bg-ink/50 md:hidden" onClick={() => setOpen(false)} />}
      <div className="min-w-0 flex-1">
        <header className="no-print sticky top-0 z-30 flex items-center gap-2 border-b border-chalk-200 bg-chalk/90 px-4 py-2.5 backdrop-blur dark:border-white/10 dark:bg-[#17120f]/90">
          <button className="rounded-lg p-1.5 text-2xl md:hidden" onClick={() => setOpen(true)} aria-label="Open menu">☰</button>
          <span className="md:hidden"><LogoMark size={28} /></span>
          <div className="ml-auto flex items-center gap-1">
            <ThemeToggle />
            <Bell />
            <Link href="/settings" className="hidden items-center gap-2 rounded-full py-1 pl-1 pr-3 text-sm font-medium hover:bg-black/5 sm:flex dark:hover:bg-white/10">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-hide font-bold text-chalk">{me?.fullName?.[0] ?? '?'}</span>{me?.fullName?.split(' ')[0]}
            </Link>
            <button onClick={logout} className="btn-ghost px-3 py-1.5 text-sm">Sign out</button>
          </div>
        </header>
        <main className="animate-fade-in mx-auto max-w-7xl px-4 py-6 pb-28 sm:px-6 md:pb-10">{children}</main>
      </div>
      {mobileNav && (
        <nav className="no-print fixed inset-x-0 bottom-0 z-40 flex justify-around border-t border-chalk-200 bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden dark:border-white/10 dark:bg-ink-800/95">
          {mobileNav.map((n, i) => (
            <Link key={n.href} href={n.href} className={`flex flex-1 flex-col items-center py-2 text-[11px] font-semibold ${active(n.href) ? 'text-hide dark:text-acacia' : 'text-ink/60 dark:text-chalk/60'}`}>
              <span className={i === 2 ? '-mt-6 flex h-14 w-14 items-center justify-center rounded-full bg-hide text-2xl text-chalk shadow-lg ring-4 ring-chalk dark:ring-[#17120f]' : 'text-xl'}>{n.icon}</span>{n.label}
            </Link>
          ))}
        </nav>
      )}
    </div>
  );
}

export const memberNav = (me: Me | null): NavItem[] => [
  { label: 'Dashboard', href: '/member', icon: '⌂' },
  { label: 'Membership card', href: '/member/card', icon: '▭' },
  { label: 'VIP progress', href: '/member/vip', icon: '★' },
  { label: 'Marketplace', href: '/market', icon: '🛍', section: 'Shop' },
  { label: 'Scan & pay', href: '/member/scan', icon: '⌗' },
  { label: 'Cart', href: '/member/cart', icon: '🛒' },
  { label: 'Orders', href: '/member/orders', icon: '📦' },
  { label: 'Transactions', href: '/member/transactions', icon: '⇄', section: 'Money' },
  { label: 'Receipts', href: '/member/receipts', icon: '🧾' },
  { label: 'VIP Credit (BNPL)', href: '/member/bnpl', icon: '💳', show: me?.member?.level === 'vip' },
  { label: 'Hospitals', href: '/hospitals', icon: '✚', section: 'Health & travel' },
  { label: 'Appointments', href: '/member/appointments', icon: '🗓' },
  { label: 'Hotels', href: '/hotels', icon: '🛏' },
  { label: 'Reservations', href: '/member/reservations', icon: '🔑' },
  { label: 'Notifications', href: '/notifications', icon: '🔔', section: 'Account' },
  { label: 'Support', href: '/member/support', icon: '?' },
  { label: 'Profile & settings', href: '/settings', icon: '⚙' },
];
export const memberMobileNav: NavItem[] = [
  { label: 'Home', href: '/member', icon: '⌂' }, { label: 'Shop', href: '/market', icon: '🛍' }, { label: 'Pay', href: '/member/scan', icon: '⌗' },
  { label: 'Card', href: '/member/card', icon: '▭' }, { label: 'Orders', href: '/member/orders', icon: '📦' },
];

export function MemberShell({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading) return <Loading />;
  return <AppShell nav={memberNav(me)} title={me?.member?.level === 'vip' ? 'VIP member' : 'Member'} mobileNav={memberMobileNav}>{children}</AppShell>;
}
