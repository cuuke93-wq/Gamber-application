import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { ADMIN, Api, login, start, stop, baseUrl } from './harness';

before(start, { timeout: 120_000 });
after(stop);

const key = () => crypto.randomUUID();
async function paySandbox(api: Api, ref: string, outcome: 'approve' | 'decline' = 'approve') {
  const p = await api.post(`/payments/${ref}/pay`, { method: 'sandbox', pin: '2580', idempotencyKey: key() });
  assert.equal(p.intent.status, 'pending_provider');
  assert.match(p.instructions, /SANDBOX/);
  return (await api.post(`/payments/${ref}/sandbox`, { outcome })).intent;
}

let amina: Api, wanjiru: Api, hassan: Api, cashier: Api, ownerGar: Api, finance: Api, admin: Api;
let grocery: any, pharmacy: any;

describe('Phases 2–8', () => {
  before(async () => {
    [amina, wanjiru, hassan, cashier, ownerGar, finance] = await Promise.all([
      login('amina@demo.gamber.app'), login('wanjiru@demo.gamber.app'), login('hassan@demo.gamber.app'),
      login('cashier@demo.gamber.app'), login('owner.garowe@demo.gamber.app'), login('finance@demo.gamber.app'),
    ]);
    admin = await login(ADMIN.identifier, ADMIN.password);
    const list = await new Api().get('/market/businesses?pageSize=50');
    grocery = list.items.find((b: any) => b.slug === 'nugaal-fresh-market');
    pharmacy = list.items.find((b: any) => b.slug === 'hamar-pharmacy');
  });

  describe('Marketplace, discounts and online payments', () => {
    let orderRef = '';
    let orderId = '';

    test('catalogue shows original, Standard and VIP prices; member sees their own price', async () => {
      const r = await amina.get('/market/products?q=Basmati');
      const p = r.items[0];
      assert.equal(p.pricing.priceMinor, 1250);
      assert.equal(p.pricing.standardBps, 500);
      assert.equal(p.pricing.vipBps, 1000);
      assert.equal(p.pricing.memberPriceMinor, 1187); // 12.50 − 5% (0.625 rounds half-up to 0.63)
      const anon = await new Api().get('/market/products?q=Basmati');
      assert.equal(anon.items[0].pricing.memberPriceMinor, null);
    });

    test('cart → checkout computes discounts on the server and reserves stock', async () => {
      const rice = (await amina.get('/market/products?q=Basmati')).items[0];
      const oil = (await amina.get('/market/products?q=Cooking')).items[0];
      await amina.post('/cart', { productId: rice.id, quantity: 2 });
      await amina.post('/cart', { productId: oil.id, quantity: 1, discountMinor: 99_999, priceMinor: 1 }); // extra fields ignored
      const cart = await amina.get('/cart');
      assert.equal(cart.groups[0].originalMinor, 3450);
      assert.equal(cart.groups[0].discountMinor, 125 + 48);
      const co = await amina.post('/orders/checkout', { businessId: grocery.id, discountMinor: 3000 });
      orderRef = co.paymentReference; orderId = co.order.id;
      assert.equal(co.order.totalMinor, 3277);
      const after = (await amina.get(`/market/products/${rice.id}`)).stock;
      assert.equal(after, rice.stock - 2);
    });

    test('payment requires the member PIN; wrong PIN is rejected', async () => {
      await amina.post(`/payments/${orderRef}/pay`, { method: 'sandbox', pin: '1111', idempotencyKey: key() }, 400);
      const other = await wanjiru.post(`/payments/${orderRef}/pay`, { method: 'sandbox', pin: '2580', idempotencyKey: key() }, 403);
      assert.match(other.message, /not assigned to you/);
      await amina.post(`/payments/${orderRef}/pay`, { method: 'mpesa', pin: '2580', idempotencyKey: key() }, 400); // provider not activated
    });

    test('idempotent pay; success only after verified callback; receipt generated', async () => {
      const k = key();
      const first = await amina.post(`/payments/${orderRef}/pay`, { method: 'sandbox', pin: '2580', idempotencyKey: k });
      const again = await amina.post(`/payments/${orderRef}/pay`, { method: 'sandbox', pin: '2580', idempotencyKey: k });
      assert.equal(again.intent.providerRef ?? first.intent.providerRef, first.intent.providerRef);
      assert.equal((await amina.get(`/payments/${orderRef}`)).status, 'pending_provider', 'client response never marks success');
      const sim = await amina.post(`/payments/${orderRef}/sandbox`, { outcome: 'approve' });
      assert.equal(sim.intent.status, 'succeeded');
      // Replaying the same signed callback is ignored
      const replay = await fetch(`${baseUrl}/payments/callbacks/sandbox`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gamber-signature': sim._signature }, body: JSON.stringify(sim._payload) }).then((r) => r.json());
      assert.equal(replay.result, 'duplicate');
      // Forged callback is rejected
      const forged = await fetch(`${baseUrl}/payments/callbacks/sandbox`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-gamber-signature': 'deadbeef' }, body: JSON.stringify({ ...sim._payload, eventId: 'x1' }) });
      assert.equal(forged.status, 403);
      const order = await amina.get(`/orders/${orderId}`);
      assert.equal(order.status, 'paid');
      const receipt = await amina.get(`/receipts/${sim.intent.receiptNumber}`);
      assert.equal(receipt.data.originalMinor, 3450);
      assert.equal(receipt.data.discountMinor, 173);
      assert.equal(receipt.data.finalMinor, 3277);
      assert.equal(receipt.data.sandbox, true);
      const detail = await admin.get(`/admin/payments/${orderRef}`);
      const debit = detail.ledger.reduce((s: number, l: any) => s + l.debitMinor, 0);
      const credit = detail.ledger.reduce((s: number, l: any) => s + l.creditMinor, 0);
      assert.equal(debit, credit);
      assert.equal(detail.ledger.find((l: any) => l.account.startsWith('REV:COMMISSION')).creditMinor, 98); // 3% of 32.77
    });

    test('tampered provider amount fails the payment and is flagged', async () => {
      const soap = (await amina.get('/market/products?q=Sugar')).items[0];
      await amina.post('/cart', { productId: soap.id, quantity: 1 });
      const co = await amina.post('/orders/checkout', { businessId: grocery.id });
      await amina.post(`/payments/${co.paymentReference}/pay`, { method: 'sandbox', pin: '2580', idempotencyKey: key() });
      const r = await amina.post(`/payments/${co.paymentReference}/sandbox`, { outcome: 'approve', tamperAmount: true });
      assert.equal(r.callback.result, 'amount_mismatch');
      assert.equal(r.intent.status, 'failed');
      assert.equal((await amina.get(`/orders/${co.order.id}`)).status, 'cancelled');
      const sus = await admin.get('/admin/payments-suspicious');
      assert.ok(sus.callbacks.some((c: any) => c.result === 'amount_mismatch'));
    });

    test('businesses only see member numbers, never personal data', async () => {
      const tx = await cashier.get(`/businesses/${grocery.id}/transactions`);
      assert.ok(tx.items.length >= 1);
      assert.equal(tx.items[0].payerUserId, undefined);
      assert.match(tx.items[0].memberNumber, /^GGAR-/);
      await cashier.get(`/businesses/${pharmacy.id}/transactions`, 403);
    });
  });

  describe('QR payments and VIP qualification', () => {
    test('dynamic QR: cashier request → member scans → discount applied → paid', async () => {
      const req = await cashier.post(`/businesses/${grocery.id}/pos/requests`, { amount: '100.00' });
      const scanned = await amina.post('/qr/resolve', { payload: req.payload });
      assert.equal(scanned.intent.finalMinor, 9500);
      assert.equal(scanned.intent.discountMinor, 500);
      assert.ok(scanned.methods.find((m: any) => m.code === 'sandbox').available);
      await wanjiru.post('/qr/resolve', { payload: req.payload }, 409); // already claimed
      const done = await paySandbox(amina, scanned.intent.reference);
      assert.equal(done.commissionMinor, 285);
      await amina.post(`/payments/${scanned.intent.reference}/pay`, { method: 'sandbox', pin: '2580', idempotencyKey: key() }, 409); // single use
    });

    test('forged or replaced QR codes are rejected', async () => {
      await amina.post('/qr/resolve', { payload: 'GAMBER:B:GB-FAKE00:1:AAAAAAAAAAAAAAAAAAAAAA' }, 400);
      await amina.post('/qr/resolve', { payload: 'https://evil.example/pay' }, 400);
    });

    test('static QR requires business confirmation of the amount', async () => {
      const qr = await cashier.get(`/businesses/${grocery.id}/qr`);
      const biz = await amina.post('/qr/resolve', { payload: qr.payload });
      assert.equal(biz.business.name, 'Nugaal Fresh Market');
      assert.equal(biz.discountBps, 500);
      const intent = await amina.post('/qr/static/intents', { payload: qr.payload, amount: 50 });
      assert.equal(intent.status, 'awaiting_business');
      await amina.post(`/payments/${intent.reference}/pay`, { method: 'sandbox', pin: '2580', idempotencyKey: key() }, 409);
      const pending = await cashier.get(`/businesses/${grocery.id}/pos/pending`);
      assert.ok(pending.some((p: any) => p.reference === intent.reference));
      await cashier.post(`/businesses/${grocery.id}/pos/${intent.reference}/confirm`, { confirm: true });
      const done = await paySandbox(amina, intent.reference);
      assert.equal(done.finalMinor, 4750);
    });

    test('VIP progress, automatic upgrade at $300 and 10% discount afterwards', async () => {
      const before = await amina.get('/membership/vip-progress');
      assert.equal(before.level, 'standard');
      assert.equal(before.qualifyingUsdMinor, 3277 + 9500 + 4750);
      assert.equal(before.remainingUsdMinor, 30000 - 17527);
      const req = await cashier.post(`/businesses/${grocery.id}/pos/requests`, { amount: '150' });
      const s = await amina.post('/qr/resolve', { payload: req.payload });
      await paySandbox(amina, s.intent.reference);
      await new Promise((r) => setTimeout(r, 300)); // after-commit hooks
      const me = await amina.get('/auth/me');
      assert.equal(me.member.level, 'vip');
      const prog = await amina.get('/membership/vip-progress');
      assert.equal(prog.qualifications[0].status, 'auto_upgraded');
      const n = await amina.get('/notifications');
      assert.ok(n.items.some((x: any) => x.type === 'vip_upgrade'));
      const card = await amina.get('/members/card');
      assert.equal(card.level, 'vip');
      const req2 = await cashier.post(`/businesses/${grocery.id}/pos/requests`, { amount: '100' });
      const s2 = await amina.post('/qr/resolve', { payload: req2.payload });
      assert.equal(s2.intent.finalMinor, 9000, 'VIP pays $90 for $100');
      await amina.post(`/payments/${s2.intent.reference}/cancel`);
    });
  });

  describe('Refunds, settlements and revenue', () => {
    test('business requests a refund; finance approves; ledger reversed', async () => {
      const tx = await ownerGar.get(`/businesses/${grocery.id}/transactions?source=qr_static`);
      const ref = tx.items[0].reference;
      await ownerGar.post(`/payments/${ref}/refunds`, { reason: 'Customer returned goods' });
      const pending = await finance.get('/admin/refunds?status=requested');
      const rf = pending.find((r: any) => r.reference === ref);
      await cashier.post(`/admin/refunds/${rf.r.id}/decision`, { decision: 'approve' }, 403);
      await finance.post(`/admin/refunds/${rf.r.id}/decision`, { decision: 'approve' });
      const d = await finance.get(`/admin/payments/${ref}`);
      assert.equal(d.intent.status, 'refunded');
      const progress = await amina.get('/membership/vip-progress');
      assert.equal(progress.qualifyingUsdMinor, 3277 + 9500 + 14250, 'refunded purchases no longer qualify');
    });

    test('settlement net equals the ledger payable balance; four-eyes approval; payout', async () => {
      const bal = await ownerGar.get(`/businesses/${grocery.id}/settlements`);
      const gen = await finance.post('/admin/settlements/generate', { businessId: grocery.id });
      const s = gen.created[0];
      assert.equal(s.netMinor, bal.balance.payableMinor);
      assert.equal(s.grossMinor - s.commissionMinor - s.feeMinor - s.refundMinor, s.netMinor); // commission is already net of the refunded share
      await finance.post(`/admin/settlements/${s.id}/approve`, {}, 403);
      await admin.post(`/admin/settlements/${s.id}/approve`);
      await finance.post(`/admin/settlements/${s.id}/pay`, { payoutReference: 'BANK-TRX-0001', payoutMethod: 'Bank transfer' });
      const after = await ownerGar.get(`/businesses/${grocery.id}/settlements`);
      assert.equal(after.balance.payableMinor, 0);
      const csv = await finance.req('GET', `/settlements/${s.id}/statement.csv`);
      assert.match(String(csv), /Net payable/);
    });

    test('revenue dashboard counts only platform income', async () => {
      const r = await finance.get('/admin/revenue');
      const commission = r.byStream.find((x: any) => x.stream === 'COMMISSION');
      assert.ok(Number(commission.usd_minor) > 0);
      assert.ok(r.totalRevenueUsdMinor < Number(r.salesVolume.gross_sales_usd_minor));
      await amina.get('/admin/revenue', 403);
    });
  });

  describe('BNPL (VIP credit)', () => {
    let pharmOwner: Api;
    const charge = async (amount: string) => {
      const req = await pharmOwner.post(`/businesses/${pharmacy.id}/pos/requests`, { amount });
      return (await hassan.post('/qr/resolve', { payload: req.payload })).intent;
    };

    test('standard members cannot apply; VIP applies and is approved separately', async () => {
      pharmOwner = await login('owner.mogadishu@demo.gamber.app');
      const ov = await wanjiru.get('/bnpl');
      assert.equal(ov.eligibility.available, false);
      await wanjiru.post('/bnpl/apply', { requestedLimitUsd: 50, acceptAgreement: true, agreementVersion: ov.agreement.version }, 403);
      const h = await hassan.get('/bnpl');
      assert.equal(h.eligibility.available, true);
      assert.equal(h.account, null, 'VIP alone does not grant credit');
      const i = await charge('10');
      const methods = (await hassan.get(`/payments/${i.reference}`)).methods;
      assert.equal(methods.find((m: any) => m.code === 'bnpl').available, false);
      await hassan.post(`/payments/${i.reference}/cancel`);
      const app = await hassan.post('/bnpl/apply', { requestedLimitUsd: 50, acceptAgreement: true, agreementVersion: h.agreement.version });
      await hassan.post(`/admin/bnpl/applications/${app.id}/decision`, { decision: 'approve' }, 403);
      const dec = await finance.post(`/admin/bnpl/applications/${app.id}/decision`, { decision: 'approve', limitUsd: 50 });
      assert.equal(dec.limit, 5000);
    });

    test('$50 limit: $20 + $15 → $15 available; a $16 purchase is refused', async () => {
      const bnplPay = (ref: string, expect?: number) => hassan.post(`/payments/${ref}/pay`, { method: 'bnpl', pin: '2580', idempotencyKey: key() }, expect);
      const a = await charge('22.22'); // VIP 10% → $20.00
      assert.equal(a.finalMinor, 2000);
      assert.equal((await bnplPay(a.reference)).intent.status, 'succeeded');
      const b = await charge('16.67'); // → $15.00
      await bnplPay(b.reference);
      const ov = await hassan.get('/bnpl');
      assert.equal(ov.account.outstandingUsdMinor, 3500);
      assert.equal(ov.account.availableUsdMinor, 1500);
      const c = await charge('17.78'); // → $16.00
      const r = await bnplPay(c.reference, 400);
      assert.match(r.message, /Insufficient VIP Credit/);
      assert.equal((await hassan.get(`/payments/${c.reference}`)).status, 'awaiting_member');
    });

    test('concurrent BNPL draws cannot exceed the limit', async () => {
      const intents = await Promise.all([charge('16.67'), charge('16.67')]); // $15 each, $15 available
      const results = await Promise.all(intents.map((i) => hassan.req('POST', `/payments/${i.reference}/pay`, { method: 'bnpl', pin: '2580', idempotencyKey: key() }, { expect: undefined as any }).then(() => 'ok', () => 'fail')));
      assert.equal(results.filter((x) => x === 'ok').length, 1);
      assert.equal((await hassan.get('/bnpl')).account.availableUsdMinor, 0);
    });

    test('repaying the outstanding balance restores the full limit', async () => {
      const rp = await hassan.post('/bnpl/repay', { full: true });
      assert.equal(rp.usdMinor, 5000);
      await paySandbox(hassan, rp.paymentReference);
      const ov = await hassan.get('/bnpl');
      assert.equal(ov.account.outstandingUsdMinor, 0);
      assert.equal(ov.account.availableUsdMinor, 5000);
      const dash = await finance.get('/admin/bnpl');
      assert.equal(Number(dash.totals.total_repaid_usd_minor), 5000);
    });

    test('live BNPL cannot be switched on without licence and deployment flag', async () => {
      const g = await admin.get('/admin/geo');
      const so = g.countries.find((c: any) => c.code === 'SO');
      const r = await admin.patch(`/admin/countries/${so.id}`, { bnplMode: 'live', bnplLicenseRef: 'CBS-123' }, 400);
      assert.match(r.message, /ALLOW_LIVE_FINANCIAL_SERVICES/);
      await admin.patch(`/admin/payment-providers/evc_plus`, { enabled: true }, 400);
    });
  });

  describe('Hospitals', () => {
    let hospitalId = '';
    let reception: Api;
    let doctor: any;
    const nextDate = () => {
      const d = new Date(Date.now() + 86_400_000);
      while (d.getUTCDay() === 5) d.setUTCDate(d.getUTCDate() + 1);
      return d.toISOString().slice(0, 10);
    };

    test('directory → doctor availability → booking generates ticket and queue number', async () => {
      const h = await new Api().get('/market/businesses?kind=hospital');
      hospitalId = h.items[0].id;
      const hosp = await amina.get(`/hospitals/${hospitalId}`);
      doctor = hosp.doctors.find((d: any) => d.fullName === 'Dr. Ahmed Ali');
      assert.equal(doctor.fee.priceMinor, 1500);
      const date = nextDate();
      const av = await amina.get(`/doctors/${doctor.id}/availability?date=${date}`);
      assert.ok(av.slots.find((s: any) => s.slot === '09:00').available);
      const t = await amina.post('/appointments', { doctorId: doctor.id, date, slotTime: '09:00' });
      assert.match(t.bookingRef, /^HSP-\d{6}$/);
      assert.equal(t.queueNumber, 'A001');
      assert.equal(t.doctor, 'Dr. Ahmed Ali');
      assert.match(t.qr.svg, /<svg/);
      assert.ok(t.vipPrivileges, 'VIP privileges shown to VIP members');
      await wanjiru.post('/appointments', { doctorId: doctor.id, date, slotTime: '09:00' }, 409);
      await amina.post('/appointments', { doctorId: doctor.id, date, slotTime: '09:15' }, 409); // one per doctor per day
      await amina.post('/appointments', { doctorId: doctor.id, date, slotTime: '09:07' }, 400); // not a slot
    });

    test('concurrent bookings for one slot: exactly one succeeds', async () => {
      const date = nextDate();
      const members = await Promise.all(['wanjiru', 'hassan'].map((m) => login(`${m}@demo.gamber.app`)));
      const results = await Promise.all(members.map((m) => m.req('POST', '/appointments', { doctorId: doctor.id, date, slotTime: '10:00' }).then(() => 'ok', () => 'fail')));
      assert.deepEqual(results.sort(), ['fail', 'ok']);
    });

    test('reception: walk-ins get unique sequential numbers under concurrency; call next; live display', async () => {
      reception = await login('reception@demo.gamber.app');
      const docs = await reception.get(`/businesses/${hospitalId}/doctors`);
      const fatima = docs.find((d: any) => d.fullName === 'Dr. Fatima Hassan');
      const tickets = await Promise.all(Array.from({ length: 8 }, (_, i) => reception.post(`/businesses/${hospitalId}/queue/walk-in`, { doctorId: fatima.id, name: `Walk-in ${i}` })));
      const codes = tickets.map((t) => t.code).sort();
      assert.deepEqual(codes, ['B001', 'B002', 'B003', 'B004', 'B005', 'B006', 'B007', 'B008']);
      const called = await reception.post(`/businesses/${hospitalId}/queue/doctors/${fatima.id}/call-next`);
      assert.equal(called.code, 'B001');
      await reception.post(`/businesses/${hospitalId}/queue/tickets/${called.id}/action`, { action: 'start' });
      const q = await reception.get(`/businesses/${hospitalId}/queue`);
      const display = await new Api().get(`/public/queue/${q.displayToken}`);
      const row = display.rows.find((r: any) => r.doctor === 'Dr. Fatima Hassan');
      assert.equal(row.current, 'B001');
      assert.equal(row.next, 'B002');
      assert.equal(JSON.stringify(display).includes('Walk-in'), false, 'no patient names on public screens');
      const next = await reception.post(`/businesses/${hospitalId}/queue/doctors/${fatima.id}/call-next`);
      assert.equal(next.code, 'B002');
      await reception.post(`/businesses/${hospitalId}/queue/tickets/${next.id}/action`, { action: 'no_show' });
      await reception.post(`/businesses/${hospitalId}/queue/tickets/${next.id}/action`, { action: 'complete' }, 400); // invalid transition
    });

    test('future appointment cannot be checked in today; members cannot operate the queue', async () => {
      const mine = await amina.get('/appointments');
      const t = await amina.get(`/appointments/${mine[0].a.id}`);
      const r = await reception.post(`/businesses/${hospitalId}/queue/check-in`, { payload: t.qr.payload }, 400);
      assert.match(r.message, /This appointment is for/);
      await amina.get(`/businesses/${hospitalId}/queue`, 403);
    });
  });

  describe('Hotels', () => {
    let hotelId = '';
    const ci = new Date(Date.now() + 10 * 86_400_000).toISOString().slice(0, 10);
    const co = new Date(Date.now() + 12 * 86_400_000).toISOString().slice(0, 10);

    test('availability, member discount, pay-now reservation confirmed after payment', async () => {
      const h = await new Api().get('/market/businesses?kind=hotel');
      hotelId = h.items[0].id;
      const rooms = await amina.get(`/hotels/${hotelId}/rooms?checkIn=${ci}&checkOut=${co}&guests=2`);
      const std = rooms.roomTypes.find((t: any) => t.name === 'Standard Room');
      assert.equal(std.availableRooms, 5);
      assert.equal(std.stayTotalMinor, 10_000);
      const r = await amina.post('/reservations', { roomTypeId: std.id, checkIn: ci, checkOut: co, guests: 2, guestName: 'Amina Yusuf', payNow: true });
      assert.equal(r.reservation.status, 'pending');
      assert.equal(r.reservation.totalMinor, 9500); // hotels: VIP 5% (VIP privileges apply separately)
      assert.ok(r.reservation.vipPrivileges);
      await paySandbox(amina, r.paymentReference);
      assert.equal((await amina.get(`/reservations/${r.reservation.id}`)).r.status, 'confirmed');
    });

    test('no double booking: 5 rooms → 4 more succeed, the 6th is refused', async () => {
      const rooms = await amina.get(`/hotels/${hotelId}/rooms?checkIn=${ci}&checkOut=${co}`);
      const std = rooms.roomTypes.find((t: any) => t.name === 'Standard Room');
      const attempts = await Promise.all(Array.from({ length: 5 }, () => wanjiru.req('POST', '/reservations', { roomTypeId: std.id, checkIn: ci, checkOut: co, guests: 1, guestName: 'Wanjiru', payNow: false }).then(() => 'ok', () => 'fail')));
      assert.equal(attempts.filter((a) => a === 'ok').length, 4);
      const later = await amina.get(`/hotels/${hotelId}/rooms?checkIn=${co}&checkOut=${new Date(Date.now() + 13 * 86_400_000).toISOString().slice(0, 10)}`);
      assert.equal(later.roomTypes.find((t: any) => t.name === 'Standard Room').availableRooms, 5, 'checkout day is free again');
    });

    test('hotel manages reservations, guests and availability', async () => {
      const hotel = await login('hotel@demo.gamber.app');
      const list = await hotel.get(`/businesses/${hotelId}/reservations`);
      const pending = list.find((x: any) => x.r.status === 'pending');
      await hotel.patch(`/businesses/${hotelId}/reservations/${pending.r.id}`, { status: 'confirmed' });
      await hotel.patch(`/businesses/${hotelId}/reservations/${pending.r.id}`, { status: 'checked_out' }, 400);
      const cal = await hotel.get(`/businesses/${hotelId}/hotel/availability?from=${ci}&days=3`);
      const cell = cal.cells.find((c: any) => c.name === 'Standard Room' && String(c.night).startsWith(ci));
      assert.equal(cell.booked, 5);
      const guests = await hotel.get(`/businesses/${hotelId}/guests`);
      assert.ok(guests.length >= 2);
    });

    test('guest cancels a paid reservation and is refunded', async () => {
      const mine = await amina.get('/reservations');
      const r = await amina.post(`/reservations/${mine[0].r.id}/cancel`);
      assert.equal(r.refunded, true);
    });
  });

  describe('Subscriptions and advertising', () => {
    test('business upgrades plan via payment; ad goes live only after approval', async () => {
      const sub = await ownerGar.post(`/businesses/${grocery.id}/subscription`, { planCode: 'ENTERPRISE' });
      await paySandbox(ownerGar, sub.paymentReference);
      const s = await ownerGar.get(`/businesses/${grocery.id}/subscription`);
      assert.equal(s.current.plan.code, 'ENTERPRISE');
      const pkgs = await ownerGar.get('/ad-packages');
      const home = pkgs.find((p: any) => p.code === 'HOME_7');
      const ad = await ownerGar.post(`/businesses/${grocery.id}/campaigns`, { packageId: home.id, title: 'Fresh camel milk daily', startsAt: new Date().toISOString() });
      await paySandbox(ownerGar, ad.paymentReference);
      let homePage = await new Api().get('/market/home');
      assert.equal(homePage.sponsored.length, 0, 'unapproved ads are never published');
      await admin.post(`/admin/advertising/${ad.campaign.id}/decision`, { decision: 'approve' });
      homePage = await new Api().get('/market/home');
      assert.equal(homePage.sponsored[0].title, 'Fresh camel milk daily');
      const rev = await finance.get('/admin/revenue');
      assert.ok(rev.byStream.some((x: any) => x.stream === 'SUBSCRIPTIONS'));
      assert.ok(rev.byStream.some((x: any) => x.stream === 'ADVERTISING'));
    });
  });

  describe('Administration & support', () => {
    test('dashboard, discounts management, audit trail and support tickets', async () => {
      const d = await admin.get('/admin/dashboard');
      assert.ok(d.vip_members >= 2);
      assert.ok(Number(d.platform_revenue_usd_minor) > 0);
      const rules = await admin.get('/admin/discounts');
      const gStd = rules.find((r: any) => r.name === 'Groceries – Standard');
      assert.ok(gStd.uses >= 1);
      await admin.patch(`/admin/discounts/${gStd.id}`, { percent: 7 });
      const price = (await wanjiru.get('/market/products?q=Basmati')).items[0].pricing;
      assert.equal(price.standardBps, 700);
      await ownerGar.patch(`/admin/discounts/${gStd.id}`, { percent: 50 }, 403);
      const t = await wanjiru.post('/support/tickets', { subject: 'Payment question', category: 'payment', message: 'How do I get a receipt?' });
      const support = await login('support@demo.gamber.app');
      await support.post(`/support/tickets/${t.id}/messages`, { body: 'Receipts are under Digital Receipts.' });
      const mine = await wanjiru.get(`/support/tickets/${t.id}`);
      assert.equal(mine.status, 'waiting_customer');
      assert.equal(mine.messages.length, 2);
      const logs = await admin.get('/admin/audit-logs?action=discount.updated');
      assert.ok(logs.total >= 1);
    });

    test('public website enquiries: anonymous submit, validation, honeypot, staff-only triage', async () => {
      const visitor = new Api();
      const geo = await visitor.get('/geo');
      const nairobi = geo.cities.find((c: any) => c.name === 'Nairobi');
      const r = await visitor.post('/public/inquiries', { kind: 'hospital', name: 'Dr. Achieng', email: 'Clinic@Example.org', organisation: 'Westlands Clinic', cityId: nairobi.id, topic: 'List our clinic', message: 'We would like to offer GAMBER bookings to our patients.' });
      assert.match(r.reference, /^INQ-/);
      await visitor.post('/public/inquiries', { name: 'x', email: 'not-an-email', topic: 'Hi', message: 'short' }, 400);
      const bot = await visitor.post('/public/inquiries', { name: 'Bot Name', email: 'bot@example.org', topic: 'Spam', message: 'Buy cheap things now please', website: 'http://spam.example' });
      assert.match(bot.reference, /^INQ-/);
      await visitor.get('/admin/inquiries', 401);
      await wanjiru.get('/admin/inquiries', 403);
      const support = await login('support@demo.gamber.app');
      const list = await support.get('/admin/inquiries?kind=hospital');
      const mine = list.items.find((i: any) => i.reference === r.reference);
      assert.equal(mine.email, 'clinic@example.org');
      assert.equal(mine.city, 'Nairobi');
      assert.ok(!(await support.get('/admin/inquiries?pageSize=100')).items.some((i: any) => i.reference === bot.reference), 'honeypot submissions are not stored');
      const upd = await support.patch(`/admin/inquiries/${mine.id}`, { status: 'in_progress', staffNote: 'Called back' });
      assert.equal(upd.status, 'in_progress');
    });

    test('expiry job closes abandoned payment intents and releases stock', async () => {
      const r = await admin.post('/admin/jobs/expire-payment-intents/run');
      assert.ok(typeof r.expired === 'number');
    });
  });
});
