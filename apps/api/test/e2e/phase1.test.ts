import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { ADMIN, Api, DEMO_PASSWORD, PDF, PNG, baseUrl, geo, login, start, stop } from './harness';

before(start, { timeout: 120_000 });
after(stop);

describe('Phase 1 – member registration & verification', () => {
  const member = new Api();
  let memberId = '';
  let idDocFileId = '';

  test('member registers and verifies phone', async () => {
    const r = await member.post('/auth/register', {
      fullName: 'Test Applicant', email: 'applicant@example.com', phone: '+252615550001', password: 'Passw0rdGood',
      accountType: 'member', acceptTerms: true, acceptPrivacy: true,
    });
    memberId = r.id;
    assert.ok(r.verification.phone.devCode, 'dev builds expose the code for testing');
    await member.post('/auth/verify', { purpose: 'phone', code: '000000' }, 400);
    await member.post('/auth/verify', { purpose: 'phone', code: r.verification.phone.devCode });
    const me = await member.get('/auth/me');
    assert.equal(me.phoneVerified, true);
    assert.equal(me.member.applicationStatus, 'draft');
  });

  test('duplicate registration is rejected; weak passwords rejected', async () => {
    await new Api().post('/auth/register', { fullName: 'X Y Z', email: 'applicant@example.com', phone: '+252615550009', password: 'Passw0rdGood', accountType: 'member', acceptTerms: true, acceptPrivacy: true }, 409);
    await new Api().post('/auth/register', { fullName: 'X Y Z', email: 'new@example.com', phone: '+252615550010', password: 'short', accountType: 'member', acceptTerms: true, acceptPrivacy: true }, 400);
  });

  test('incomplete applications cannot be submitted', async () => {
    const r = await member.post('/members/application/submit', {}, 400);
    assert.match(r.message, /Profile photograph/);
  });

  test('member completes the application and submits', async () => {
    const g = await geo();
    const gar = g.city('GAR');
    await member.put('/members/application', {
      personal: { fullName: 'Test Applicant', gender: 'female', dateOfBirth: '1995-04-12' },
      location: { countryId: gar.countryId, cityId: gar.id, district: 'Hodan', neighborhood: 'Central', address: '12 Test Street' },
      identification: { idType: 'national_id', idNumber: 'SO1234567', idExpiry: '2030-01-01' },
      employment: { employerName: 'Puntland Telecom', employerAddress: 'Garowe', employerPhone: '+252615550002', position: 'Engineer', monthlySalary: 900, salaryCurrency: 'USD' },
      guarantor: { fullName: 'Guarantor Person', phone: '+252615550003', relationship: 'Brother', address: 'Garowe', consent: true },
    });
    await member.upload('/members/application/documents', { docType: 'photo' }, PNG);
    const doc = await member.upload('/members/application/documents', { docType: 'id_front' }, PDF, 'id.pdf');
    idDocFileId = doc.fileId;
    await member.upload('/members/application/documents', { docType: 'id_front' }, Buffer.from('not an image'), 'evil.png', 400);
    const app = await member.get('/members/application');
    assert.equal(app.identification.idNumber, '•••••4567', 'ID number is masked even for the owner');
    assert.deepEqual(app.missing, []);
    assert.equal((await member.post('/members/application/submit')).status, 'pending_review');
    await member.put('/members/application', { personal: { fullName: 'Changed' } }, 400);
  });

  test('members cannot access administration or other members\' documents', async () => {
    await member.get('/admin/members', 403);
    const other = await login('amina@demo.gamber.app');
    await other.get(`/files/${idDocFileId}`, 403);
    await new Api().get(`/files/${idDocFileId}`, 401);
  });

  test('CSRF header is required for cookie-authenticated writes', async () => {
    await member.req('POST', '/notifications/read', { all: true }, { csrf: false, expect: 403 });
  });

  test('verification officer reviews with decrypted data and approves', async () => {
    const officer = await login('verify@demo.gamber.app');
    const list = await officer.get('/admin/members?status=pending_review');
    assert.ok(list.items.some((m: any) => m.userId === memberId));
    const detail = await officer.get(`/admin/members/${memberId}`);
    assert.equal(detail.identification.idNumber, 'SO1234567');
    assert.equal(detail.employment.monthlySalary, '900');
    const file = await officer.req('GET', `/files/${idDocFileId}`);
    assert.match(String(file), /%PDF/);
    await officer.post(`/admin/members/${memberId}/decision`, { decision: 'reject' }, 400); // note required
    const res = await officer.post(`/admin/members/${memberId}/decision`, { decision: 'approve' });
    assert.match(res.memberNumber, /^GGAR-\d{4}$/);
    await officer.post(`/admin/members/${memberId}/decision`, { decision: 'approve' }, 400); // already decided
    const admin = await login(ADMIN.identifier, ADMIN.password);
    const logs = await admin.get(`/admin/audit-logs?entityId=${memberId}`);
    assert.ok(logs.items.some((l: any) => l.action === 'member.sensitive_viewed'));
    assert.ok(logs.items.some((l: any) => l.action === 'member.application_approved'));
  });

  test('approved member has Standard membership and a verifiable card', async () => {
    const me = await member.get('/auth/me');
    assert.equal(me.member.level, 'standard');
    const card = await member.get('/members/card');
    assert.equal(card.level, 'standard');
    assert.match(card.qr.svg, /<svg/);
    const cashier = await login('cashier@demo.gamber.app');
    const v = await cashier.post('/cards/verify', { payload: card.qr.payload });
    assert.equal(v.valid, true);
    assert.equal(v.fullName, 'Test Applicant');
    const forged = await cashier.post('/cards/verify', { payload: card.qr.payload.replace(/:[^:]+$/, ':AAAAAAAAAAAAAAAAAAAAAA') });
    assert.equal(forged.valid, false);
    const n = await member.get('/notifications');
    assert.ok(n.items.some((x: any) => x.type === 'verification_approved'));
  });

  test('login lockout after repeated failures', async () => {
    for (let i = 0; i < 5; i++) await new Api().post('/auth/login', { identifier: 'applicant@example.com', password: 'wrong' }, 401);
    const r = await new Api().post('/auth/login', { identifier: 'applicant@example.com', password: 'Passw0rdGood' }, 401);
    assert.match(r.message, /locked/);
  });
});

describe('Phase 1 – business registration & verification', () => {
  const owner = new Api();
  let businessId = '';

  test('owner registers a business', async () => {
    await owner.post('/auth/register', { fullName: 'Shop Owner', email: 'shop@example.com', phone: '+252615551001', password: 'Passw0rdGood', accountType: 'business_owner', acceptTerms: true, acceptPrivacy: true });
    const g = await geo();
    const mog = g.city('MOG');
    const b = await owner.post('/businesses', {
      info: { name: 'Test Electronics', categoryId: g.cat('electronics').id, countryId: mog.countryId, cityId: mog.id, address: 'KM4, Mogadishu', phone: '+252615551002', email: 'shop@example.com', registrationNumber: 'BRN-001', lat: 2.03, lng: 45.31, currency: 'USD' },
      owner: { legalName: 'Shop Owner', idNumber: 'P9876543', phone: '+252615551001' },
      finance: { bankName: 'Premier Bank', accountHolder: 'Test Electronics', accountNumber: '1234567890' },
    });
    businessId = b.id;
    assert.equal(b.status, 'pending');
    const m = await owner.get(`/businesses/${businessId}/manage`);
    assert.equal(m.finance.accountNumber, '••••7890', 'bank details are masked');
    await owner.get(`/businesses/${businessId}/qr`, 403); // not approved yet
  });

  test('approval requires the legal documents', async () => {
    const officer = await login('verify@demo.gamber.app');
    const r = await officer.post(`/admin/businesses/${businessId}/decision`, { decision: 'approve' }, 400);
    assert.match(r.message, /missing documents/);
    for (const docType of ['registration_certificate', 'license', 'owner_id']) await owner.upload(`/businesses/${businessId}/documents`, { docType }, PDF, 'd.pdf');
    await officer.post(`/admin/businesses/${businessId}/decision`, { decision: 'under_review' });
    const det = await officer.get(`/admin/businesses/${businessId}`);
    assert.equal(det.finance.accountNumber, '1234567890');
    assert.equal((await officer.post(`/admin/businesses/${businessId}/decision`, { decision: 'approve' })).status, 'approved');
  });

  test('approved business gets a signed QR code and can add restricted staff', async () => {
    const qr = await owner.get(`/businesses/${businessId}/qr`);
    assert.match(qr.payload, /^GAMBER:B:GB-/);
    await owner.post(`/businesses/${businessId}/staff`, { fullName: 'New Cashier', email: 'newcashier@example.com', phone: '+252615551003', temporaryPassword: 'TempPass123', staffRole: 'cashier' });
    const cashier = await login('newcashier@example.com', 'TempPass123');
    const me = await cashier.get('/auth/me');
    assert.deepEqual(me.businesses[0].permissions, ['pos.charge', 'orders.manage']);
    await cashier.get(`/businesses/${businessId}/staff`, 403);
    await cashier.patch(`/businesses/${businessId}`, { description: 'hijack' }, 403);
    const rotated = await owner.post(`/businesses/${businessId}/qr/rotate`);
    assert.equal(rotated.version, 2);
  });

  test('another owner cannot manage this business', async () => {
    const other = await login('owner.nairobi@demo.gamber.app');
    await other.get(`/businesses/${businessId}/manage`, 403);
  });
});

describe('Security regressions', () => {
  test('staff queue stream requires hospital queue access', async () => {
    const g = await new Api().get('/market/businesses?kind=hospital');
    const hosp = g.items[0].id;
    const member = await login('amina@demo.gamber.app');
    const ctrl = new AbortController();
    const res = await fetch(`${baseUrl}/businesses/${hosp}/queue/stream`, { headers: { cookie: member.cookie }, signal: ctrl.signal });
    assert.equal(res.status, 403);
    ctrl.abort();
  });

  test('changing the password signs out every other session', async () => {
    const a = await login('wanjiru@demo.gamber.app');
    const b = await login('wanjiru@demo.gamber.app');
    await a.post('/auth/password/change', { currentPassword: DEMO_PASSWORD, newPassword: 'NewPassw0rd9' });
    await a.get('/auth/me');
    await b.get('/auth/me', 401);
    await a.post('/auth/password/change', { currentPassword: 'NewPassw0rd9', newPassword: DEMO_PASSWORD });
  });

  test('private PDFs are downloaded, sandboxed, never rendered inline', async () => {
    const officer = await login('verify@demo.gamber.app');
    const list = await officer.get('/admin/members?status=approved');
    const id = list.items.find((m: any) => m.email === 'applicant@example.com').userId;
    const d = await officer.get(`/admin/members/${id}`);
    const pdf = d.documents.find((x: any) => x.mime === 'application/pdf');
    const res = await fetch(`${baseUrl}/files/${pdf.fileId}`, { headers: { cookie: officer.cookie } });
    assert.equal(res.headers.get('content-disposition'), 'attachment');
    assert.match(res.headers.get('content-security-policy') ?? '', /sandbox/);
  });

  test('invalid report dates are rejected, not a server error', async () => {
    const admin = await login(ADMIN.identifier, ADMIN.password);
    await admin.get('/admin/revenue?from=not-a-date', 400);
  });
});
