'use client';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { AppShell, MemberShell, type NavItem } from './shell';
import { Badge, Loading } from './ui';
import { useAuth, type Me } from '@/lib/hooks';

export function useBusiness() {
  const { id } = useParams<{ id: string }>();
  const { me } = useAuth();
  const b = me?.businesses.find((x) => x.id === id) ?? null;
  const can = (p: string) => !!b?.permissions.includes(p);
  return { id, business: b, can };
}

export function businessNav(b: Me['businesses'][number]): NavItem[] {
  const base = `/business/${b.id}`;
  const can = (p: string) => b.permissions.includes(p);
  const approved = b.status === 'approved';
  const items: NavItem[] = [
    { label: 'Dashboard', href: base, icon: '⌂' },
    { label: 'Business profile', href: `${base}/profile`, icon: '🏪', show: can('settings.manage') },
    { label: 'QR code & POS', href: `${base}/qr`, icon: '⌗', show: approved && can('pos.charge'), section: 'Sales' },
    { label: 'Orders', href: `${base}/orders`, icon: '📦', show: approved && can('orders.manage') && ['retail', 'food', 'service'].includes(b.kind) },
    { label: 'Products', href: `${base}/products`, icon: '🏷', show: approved && can('products.manage') },
    { label: 'Services & bookings', href: `${base}/services`, icon: '🗓', show: approved && (can('services.manage') || can('bookings.manage')) },
    { label: 'Transactions', href: `${base}/transactions`, icon: '⇄', show: can('reports.view') || can('pos.charge') },
    { label: 'Discounts', href: `${base}/discounts`, icon: '%', show: can('reports.view') || can('settings.manage') },
  ];
  if (b.kind === 'hospital') items.push(
    { label: 'Reception & queue', href: `${base}/hospital/reception`, icon: '🩺', show: approved && can('queue.manage'), section: 'Hospital' },
    { label: 'Appointments', href: `${base}/hospital/appointments`, icon: '📋', show: approved && can('queue.manage') },
    { label: 'Departments & doctors', href: `${base}/hospital/doctors`, icon: '👩‍⚕', show: approved && can('doctors.manage') },
    { label: 'Live queue display', href: `${base}/hospital/display`, icon: '📺', show: approved && can('queue.manage') },
    { label: 'Hospital reports', href: `${base}/hospital/reports`, icon: '📈', show: approved && can('reports.view') },
  );
  if (b.kind === 'hotel') items.push(
    { label: 'Reservations', href: `${base}/hotel/reservations`, icon: '🔑', show: approved && can('reservations.manage'), section: 'Hotel' },
    { label: 'Rooms', href: `${base}/hotel/rooms`, icon: '🛏', show: approved && can('rooms.manage') },
    { label: 'Availability', href: `${base}/hotel/availability`, icon: '📅', show: approved && (can('reservations.manage') || can('rooms.manage')) },
    { label: 'Guests', href: `${base}/hotel/guests`, icon: '👥', show: approved && can('reservations.manage') },
    { label: 'Hotel analytics', href: `${base}/hotel/analytics`, icon: '📈', show: approved && can('reports.view') },
  );
  items.push(
    { label: 'Analytics', href: `${base}/analytics`, icon: '📊', show: can('reports.view'), section: 'Management' },
    { label: 'Settlements', href: `${base}/settlements`, icon: '🏦', show: can('finance.view') },
    { label: 'Subscription', href: `${base}/subscription`, icon: '★', show: can('finance.view') },
    { label: 'Advertising', href: `${base}/advertising`, icon: '📣', show: approved && can('finance.view') },
    { label: 'Staff', href: `${base}/staff`, icon: '👤', show: can('staff.manage') },
    { label: 'Settings', href: `${base}/settings`, icon: '⚙', show: can('settings.manage') },
    { label: 'Support', href: '/support', icon: '?', section: 'Help' },
  );
  return items;
}

function BusinessSwitcher({ current }: { current: Me['businesses'][number] }) {
  const { me } = useAuth();
  const router = useRouter();
  return (
    <div className="rounded-xl bg-white/10 p-3 text-chalk">
      <select value={current.id} onChange={(e) => (e.target.value === 'new' ? router.push('/business/register') : router.push(`/business/${e.target.value}`))} className="w-full bg-transparent font-display font-bold outline-none [&>option]:text-ink">
        {me?.businesses.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        {me?.accountType === 'business_owner' && <option value="new">+ Register another business</option>}
      </select>
      <div className="mt-1 flex items-center gap-2 text-xs text-chalk/70"><span className="font-mono">{current.code}</span><Badge status={current.status} /><span className="capitalize">{current.role.replace('_', ' ')}</span></div>
    </div>
  );
}

export function BusinessShell({ children }: { children: ReactNode }) {
  const { loading } = useAuth();
  const { business } = useBusiness();
  if (loading) return <Loading />;
  if (!business) return <AppShell nav={[{ label: 'My businesses', href: '/business', icon: '🏪' }]} title="Business"><p>You do not have access to this business. <Link className="link" href="/business">Choose a business</Link></p></AppShell>;
  const kindTitle = { hospital: 'Hospital', hotel: 'Hotel', retail: 'Business', food: 'Business', service: 'Business' }[business.kind] ?? 'Business';
  return <AppShell nav={businessNav(business)} title={`${kindTitle} dashboard`} context={<BusinessSwitcher current={business} />}>{children}</AppShell>;
}

export const adminNav = (me: Me | null): NavItem[] => {
  const can = (p: string) => !!me?.permissions.includes(p);
  return [
    { label: 'Dashboard', href: '/admin', icon: '⌂', show: can('reports.view') },
    { label: 'Member verification', href: '/admin/members', icon: '🪪', show: can('members.review'), section: 'People' },
    { label: 'VIP management', href: '/admin/vip', icon: '★', show: can('vip.manage') },
    { label: 'Business verification', href: '/admin/businesses', icon: '🏪', show: can('businesses.review') },
    { label: 'Discounts', href: '/admin/discounts', icon: '%', show: can('discounts.manage'), section: 'Marketplace' },
    { label: 'Products', href: '/admin/products', icon: '🏷', show: can('catalog.moderate') },
    { label: 'Categories', href: '/admin/categories', icon: '▦', show: can('categories.manage') },
    { label: 'Advertising', href: '/admin/advertising', icon: '📣', show: can('ads.manage') },
    { label: 'Payments & QR', href: '/admin/payments', icon: '⇄', show: can('payments.view'), section: 'Finance' },
    { label: 'BNPL', href: '/admin/bnpl', icon: '💳', show: can('bnpl.manage') },
    { label: 'Revenue', href: '/admin/revenue', icon: '📈', show: can('revenue.view') },
    { label: 'Commissions', href: '/admin/commissions', icon: '◔', show: can('commissions.manage') },
    { label: 'Settlements', href: '/admin/settlements', icon: '🏦', show: can('settlements.manage') },
    { label: 'Subscriptions', href: '/admin/subscriptions', icon: '★', show: can('subscriptions.manage') },
    { label: 'Hospitals & queues', href: '/admin/hospitals', icon: '✚', show: can('hospitals.monitor'), section: 'Services' },
    { label: 'Hotels', href: '/admin/hotels', icon: '🛏', show: can('hotels.monitor') },
    { label: 'Support', href: '/admin/support', icon: '?', show: can('support.handle') },
    { label: 'Website enquiries', href: '/admin/inquiries', icon: '✉', show: can('support.handle') },
    { label: 'Notifications', href: '/admin/notifications', icon: '🔔', show: can('notifications.manage') },
    { label: 'Reports', href: '/admin/reports', icon: '📊', show: can('reports.view') },
    { label: 'Countries & cities', href: '/admin/geo', icon: '🌍', show: can('geo.manage'), section: 'System' },
    { label: 'Currencies & FX', href: '/admin/fx', icon: '¤', show: can('fx.manage') },
    { label: 'Roles & admins', href: '/admin/roles', icon: '🔐', show: can('roles.manage') },
    { label: 'Audit logs', href: '/admin/audit', icon: '📜', show: can('audit.view') },
    { label: 'System settings', href: '/admin/settings', icon: '⚙', show: can('settings.manage') },
  ];
};

export function AdminShell({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  return <AppShell nav={adminNav(me)} title={me?.roles.map((r) => r.replace('_', ' ')).join(', ') || 'Administrator'}>{children}</AppShell>;
}

/** Picks the right shell for shared pages (notifications, settings, support). */
export function RoleShell({ children }: { children: ReactNode }) {
  const { me, loading } = useAuth();
  if (loading || !me) return <Loading />;
  if (me.accountType === 'member') return <MemberShell>{children}</MemberShell>;
  if (me.accountType === 'admin') return <AdminShell>{children}</AdminShell>;
  const nav: NavItem[] = [
    ...me.businesses.map((b) => ({ label: b.name, href: `/business/${b.id}`, icon: '🏪' })),
    { label: 'Notifications', href: '/notifications', icon: '🔔', section: 'Account' }, { label: 'Support', href: '/support', icon: '?' }, { label: 'Profile & settings', href: '/settings', icon: '⚙' },
  ];
  return <AppShell nav={nav} title="My businesses">{children}</AppShell>;
}
