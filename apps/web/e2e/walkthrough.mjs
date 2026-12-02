/**
 * Browser walkthrough of the main GAMBER acceptance criteria, driving the real UI end to end.
 * Prerequisites: API on :4000 with fresh demo data (`npm run db:reset -w apps/api`), web on :3000.
 * Run: node apps/web/e2e/walkthrough.mjs [--shots <dir>]
 */
import { createRequire } from 'node:module';
const { chromium } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
const DEMO = 'Demo#Gamber2026';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c6360f80f000001010000ffff0300', 'hex');
const tmp = fs.mkdtempSync('/tmp/gamber-e2e-');
const pngPath = path.join(tmp, 'doc.png');
fs.writeFileSync(pngPath, PNG);

const problems = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); console.log(`✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) {
    console.log(`✗ ${name}: ${e.message.split('\n')[0]}`); problems.push(`${name}: ${e.message.split('\n')[0]}`);
    if (shotsDir) { let n = 0; for (const c of browser.contexts()) for (const pg of c.pages()) await pg.screenshot({ path: path.join(shotsDir, `fail-${name.slice(0, 20).replace(/\W+/g, '_')}-${n++}.png`) }).catch(() => {}); }
  }
};

const browser = await chromium.launch();
async function session(scale = 1) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 }, deviceScaleFactor: scale });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror ${page.url()}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/401|Unauthorized|status of 40[034]/.test(t)) return; // expected auth/validation responses
    problems.push(`console ${page.url()}: ${t.slice(0, 160)}`);
  });
  return page;
}
const shot = async (page, name) => { if (shotsDir) await page.screenshot({ path: path.join(shotsDir, `${name}.png`) }); };
async function login(page, email, password = DEMO) {
  await page.goto(`${BASE}/login`);
  await page.fill('input[autocomplete=username]', email);
  await page.fill('input[type=password]', password);
  await page.click('button:has-text("Sign in")');
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 15000 });
}
const toast = (page, text) => page.waitForSelector(`[role=status]:has-text("${text}")`, { timeout: 10000 });
const field = (page, label) => page.locator(`label:has(span:text-is("${label}"))`).locator('input, select, textarea').first();

const email = `walk${Date.now()}@example.com`;
const phone = `+2526${String(Date.now()).slice(-7)}`;
const member = await session(2);

await step('Member registers and verifies phone', async () => {
  await member.goto(`${BASE}/register`);
  await field(member, 'Full legal name').fill('Faduma Walkthrough');
  await field(member, 'Email address').fill(email);
  await field(member, 'Mobile number').fill(phone);
  await field(member, 'Password').fill('Walk1234pass');
  await field(member, 'Confirm password').fill('Walk1234pass');
  await member.check('input[type=checkbox]');
  await member.click('button:has-text("Create account")');
  await member.waitForSelector('text=Development mode');
  const code = (await member.locator('b').first().innerText()).trim();
  await field(member, 'SMS code').fill(code);
  await member.click('button:has-text("Verify & continue")');
  await member.waitForURL('**/member/application');
});

await step('Member completes the 6-step application with document uploads', async () => {
  await member.waitForSelector('text=Personal information');
  await member.locator('input[type=file]').first().setInputFiles(pngPath);
  await toast(member, 'Uploaded');
  await member.click('button:has-text("Save & continue")');
  await member.waitForSelector('text=Residential address');
  await field(member, 'Country').selectOption({ label: 'Somalia' });
  await field(member, 'City').selectOption({ label: 'Garowe' });
  await field(member, 'District').selectOption({ label: 'Hodan' });
  await field(member, 'Neighborhood').fill('Central');
  await field(member, 'Residential address').fill('15 Walkthrough Road');
  await member.click('button:has-text("Save & continue")');
  await member.waitForSelector('text=Document number');
  await field(member, 'Document number').fill(`SO${Date.now().toString().slice(-7)}`);
  await member.locator('input[type=file]').first().setInputFiles(pngPath);
  await toast(member, 'Uploaded');
  await member.click('button:has-text("Save & continue")');
  await member.waitForSelector('text=Employment information');
  await field(member, 'Employer name').fill('Garowe Telecom');
  await field(member, 'Position').fill('Accountant');
  await field(member, 'Employer address').fill('Main Road');
  await field(member, 'Employer phone').fill('+252611112233');
  await field(member, 'Monthly salary').fill('750');
  await member.click('button:has-text("Save & continue")');
  await member.waitForSelector('text=Financial guarantor');
  await field(member, 'Guarantor full name').fill('Ali Guarantor');
  await field(member, 'Relationship to you').fill('Uncle');
  await field(member, 'Guarantor phone').fill('+252611112244');
  await field(member, 'Guarantor address').fill('Garowe');
  await member.check('input[type=checkbox]');
  await member.click('button:has-text("Save & continue")');
  await member.waitForSelector('text=Everything is complete');
  await shot(member, '10-application-review');
  await member.click('button:has-text("Submit application")');
  await toast(member, 'Application submitted');
});

const officer = await session();
await step('Verification officer reviews decrypted data and approves', async () => {
  await login(officer, 'verify@demo.gamber.app');
  await officer.goto(`${BASE}/admin/members?status=pending_review`);
  await officer.click('text=Faduma Walkthrough');
  await officer.waitForSelector('text=Decrypted sensitive data');
  await officer.waitForSelector('text=750 USD');
  await officer.click('button:has-text("Approve")');
  await toast(officer, 'Decision recorded');
  await officer.waitForSelector('text=Member ID GGAR-');
});

await step('Approved member sees card, sets PIN', async () => {
  await member.goto(`${BASE}/member`);
  await member.waitForSelector('text=Member ID');
  await shot(member, '11-member-dashboard');
  await member.goto(`${BASE}/settings`);
  await field(member, 'Account password').fill('Walk1234pass');
  await field(member, 'PIN').fill('4826');
  await member.click('button:has-text("Set PIN")');
  await toast(member, 'PIN saved');
});

let orderPaid = false;
await step('Member shops: add to cart, checkout, pay in sandbox, receipt', async () => {
  await member.goto(`${BASE}/market?q=Basmati`);
  await member.locator('button:has-text("Add")').first().click();
  await toast(member, 'Added to cart');
  await member.goto(`${BASE}/member/cart`);
  await member.waitForSelector('text=STANDARD discount');
  await member.click('button:has-text("Checkout & pay")');
  await member.waitForURL('**/member/pay/**');
  await member.click('label:has-text("Sandbox")');
  await field(member, 'Payment PIN').fill('4826');
  await shot(member, '12-payment-confirmation');
  await member.click('button:has-text("Pay ")');
  await member.waitForSelector('button:has-text("Approve")');
  await member.click('button:has-text("Approve")');
  await member.waitForSelector('text=Payment confirmed', { timeout: 15000 });
  await member.click('text=View receipt');
  await member.waitForSelector('text=Amount paid');
  await shot(member, '13-receipt');
  orderPaid = true;
});
assert.ok(orderPaid || problems.length);

const cashier = await session(2);
await step('Cashier creates a dynamic QR; member pays it by code', async () => {
  await login(cashier, 'cashier@demo.gamber.app');
  await cashier.click('a:has-text("QR code & POS")');
  await field(cashier, 'Amount (USD)').fill('40');
  await cashier.click('button:has-text("Generate QR")');
  await cashier.click('summary:has-text("Show code")');
  const code = (await cashier.locator('[data-testid=pay-code]').innerText()).trim();
  await shot(cashier, '14-cashier-qr');
  await member.goto(`${BASE}/member/scan`);
  await member.fill('textarea', code);
  await member.click('button:has-text("Continue")');
  await member.waitForURL('**/member/pay/**');
  await member.waitForSelector('text=$38.00');
  await member.click('label:has-text("Sandbox")');
  await field(member, 'Payment PIN').fill('4826');
  await member.click('button:has-text("Pay ")');
  await member.click('button:has-text("Approve")');
  await member.waitForSelector('text=Payment confirmed', { timeout: 15000 });
  await cashier.waitForSelector('text=Paid $38.00', { timeout: 15000 });
});

await step('Member books a hospital appointment and gets a queue ticket', async () => {
  await member.goto(`${BASE}/hospitals`);
  await member.click('text=Garowe General Hospital');
  await member.click('button:has-text("Dr. Fatima Hassan")');
  const d = new Date(Date.now() + 86400000);
  while (d.getUTCDay() === 5) d.setUTCDate(d.getUTCDate() + 1);
  await member.fill('input[type=date]', d.toISOString().slice(0, 10));
  await member.locator('button:has-text("09:30")').click();
  await member.click('button:has-text("Confirm appointment")');
  await member.waitForURL('**/member/appointments/**');
  await member.waitForSelector('text=Queue number');
  await member.waitForSelector('text=HSP-');
  await shot(member, '15-appointment-ticket');
});

const reception = await session(2);
await step('Reception registers walk-ins, calls next; TV display updates', async () => {
  await login(reception, 'reception@demo.gamber.app');
  await reception.click('a:has-text("Reception & queue")');
  await reception.waitForSelector('text=Dr. Ahmed Ali');
  await reception.click('button:has-text("+ Walk-in patient")');
  await field(reception, 'Patient name').fill('Walk In One');
  await reception.click('button:has-text("Issue queue number")');
  await toast(reception, 'Queue ticket issued');
  await reception.locator('button:has-text("Call next")').first().click();
  await reception.waitForSelector('text=A001');
  await shot(reception, '16-reception');
  const href = await reception.locator('a:has-text("Open TV display")').getAttribute('href');
  const tv = await session(1);
  await tv.setViewportSize({ width: 1600, height: 900 });
  await tv.goto(`${BASE}${href}`);
  await tv.waitForSelector('text=GAROWE GENERAL HOSPITAL');
  await tv.waitForSelector('span:text-is("A001")');
  assert.equal(await tv.locator('text=Walk In One').count(), 0, 'no patient names on public display');
  if (shotsDir) await tv.screenshot({ path: path.join(shotsDir, '17-tv-display.png') });
});

await step('Member reserves a hotel room (pay at hotel); hotel confirms', async () => {
  await member.goto(`${BASE}/hotels`);
  await member.click('text=Nugaal Grand Hotel');
  await member.locator('button:has-text("Reserve")').first().click();
  await member.locator('input[type=radio]').nth(1).check();
  await member.click('button:has-text("Request reservation")');
  await member.waitForURL('**/member/reservations/**');
  await member.waitForSelector('text=Booking confirmation');
  const hotel = await session();
  await login(hotel, 'hotel@demo.gamber.app');
  await hotel.click('a:has-text("Reservations")');
  await hotel.locator('button:has-text("Confirm")').first().click();
  await hotel.waitForSelector('text=Check in');
});

const routes = {
  admin: ['/admin', '/admin/members', '/admin/vip', '/admin/businesses', '/admin/discounts', '/admin/products', '/admin/categories', '/admin/advertising', '/admin/payments', '/admin/payments?tab=refunds', '/admin/payments?tab=reconciliation', '/admin/payments?tab=suspicious', '/admin/payments?tab=providers', '/admin/bnpl', '/admin/revenue', '/admin/commissions', '/admin/settlements', '/admin/subscriptions', '/admin/hospitals', '/admin/hotels', '/admin/support', '/admin/notifications', '/admin/reports', '/admin/geo', '/admin/fx', '/admin/roles', '/admin/audit', '/admin/settings'],
};
await step('Every Super Admin page renders without errors', async () => {
  const admin = await session();
  await login(admin, process.env.ADMIN_EMAIL ?? 'admin@gamber.app', process.env.ADMIN_PASSWORD ?? 'Admin#Gamber2026');
  for (const r of routes.admin) {
    await admin.goto(`${BASE}${r}`, { waitUntil: 'networkidle' });
    const err = await admin.locator('text=Something went wrong').count() + await admin.locator('div.bg-danger\\/10.ring-1').count();
    if (err) problems.push(`error box on ${r}`);
  }
  await admin.goto(`${BASE}/admin`);
  await admin.waitForSelector('text=Platform overview');
  await shot(admin, '18-admin-dashboard');
});

for (const [who, email] of [['retail owner', 'owner.garowe@demo.gamber.app'], ['hospital owner', 'hospital@demo.gamber.app'], ['hotel owner', 'hotel@demo.gamber.app']]) {
  await step(`Every ${who} page renders without errors`, async () => {
    const p = await session();
    await login(p, email);
    await p.waitForSelector('aside nav a');
    const links = await p.locator('aside nav a').evaluateAll((as) => as.map((a) => a.getAttribute('href')));
    if (links.length < 5) problems.push(`only ${links.length} menu links for ${who}`);
    for (const href of links) {
      if (!href || href === '/support') continue;
      await p.goto(`${BASE}${href}`, { waitUntil: 'networkidle' });
      if (await p.locator('text=Something went wrong').count()) problems.push(`error on ${href} (${who})`);
    }
  });
}

await step('Member pages render without errors', async () => {
  for (const r of ['/member/card', '/member/vip', '/member/orders', '/member/transactions', '/member/receipts', '/member/appointments', '/member/reservations', '/member/support', '/notifications', '/settings']) {
    await member.goto(`${BASE}${r}`, { waitUntil: 'networkidle' });
    if (await member.locator('text=Something went wrong').count()) problems.push(`error on ${r}`);
  }
  await member.goto(`${BASE}/member/card`);
  await shot(member, '19-membership-card');
});

await browser.close();
console.log(problems.length ? `\n${problems.length} problem(s):\n- ${problems.join('\n- ')}` : '\nAll walkthrough steps passed with no browser errors.');
process.exit(problems.length ? 1 : 0);
