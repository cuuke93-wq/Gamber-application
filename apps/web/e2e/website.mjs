/**
 * Browser test of the public GAMBER website: every public page on desktop and phone (no errors, no horizontal
 * overflow, no dead links), the enquiry form end to end into the admin queue, Explore filters, the hospital/hotel
 * registration hand-off into the real business application, live VIP progress and login redirect safety.
 * Prerequisites: API on :4000 with fresh demo data (`npm run db:reset -w apps/api`), web on :3000.
 * Run: node apps/web/e2e/website.mjs [--shots <dir>]
 */
import { createRequire } from 'node:module';
const { chromium, devices } = createRequire(import.meta.url)('playwright');
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const shotsDir = process.argv.includes('--shots') ? process.argv[process.argv.indexOf('--shots') + 1] : null;
if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
const DEMO = 'Demo#Gamber2026';

export const PUBLIC_PAGES = [
  '/', '/about', '/how-it-works', '/membership', '/membership/standard', '/membership/vip', '/businesses', '/market',
  '/hotels', '/hospitals', '/business-registration', '/hospital-registration', '/hotel-registration', '/partners',
  '/contact', '/faq', '/login', '/register', '/privacy', '/terms',
];

const problems = [];
const step = async (name, fn) => {
  const t = Date.now();
  try { await fn(); console.log(`✓ ${name} (${Date.now() - t} ms)`); }
  catch (e) { console.log(`✗ ${name}: ${e.message.split('\n')[0]}`); problems.push(`${name}: ${e.message.split('\n')[0]}`); }
};

const browser = await chromium.launch();
async function session(opts = { viewport: { width: 1280, height: 860 } }) {
  const ctx = await browser.newContext(opts);
  const page = await ctx.newPage();
  page.on('pageerror', (e) => problems.push(`pageerror ${page.url()}: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() !== 'error') return;
    const t = m.text();
    if (/401|Unauthorized|status of 40[0349]/.test(t)) return; // expected auth/validation responses
    problems.push(`console ${page.url()}: ${t.slice(0, 160)}`);
  });
  return { ctx, page };
}
const settle = (page) => page.waitForLoadState('networkidle').catch(() => {});
async function login(page, identifier, password = DEMO, next = '') {
  await page.goto(`${BASE}/login${next ? `?next=${encodeURIComponent(next)}` : ''}`);
  await page.getByLabel(/email or phone/i).fill(identifier);
  await page.getByLabel(/^password/i).fill(password);
  await page.getByRole('button', { name: /sign in/i }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'));
}

const desktop = await session();
const phone = await session({ ...devices['iPhone 13'] });
const linksSeen = new Set();

for (const [label, s] of [['desktop', desktop], ['phone', phone]]) {
  for (const p of PUBLIC_PAGES) {
    await step(`${label} ${p} renders`, async () => {
      const res = await s.page.goto(BASE + p);
      assert.equal(res.status(), 200);
      await settle(s.page);
      assert.ok(await s.page.locator('h1').first().isVisible(), 'page has a visible h1');
      const overflow = await s.page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(overflow <= 1, `horizontal overflow of ${overflow}px`);
      for (const h of await s.page.$$eval('a[href^="/"]', (as) => as.map((a) => a.getAttribute('href')))) linksSeen.add(h.split('#')[0].split('?')[0]);
      if (shotsDir) await s.page.screenshot({ path: path.join(shotsDir, `${label}${p === '/' ? '-home' : p.replace(/\//g, '-')}.png`), fullPage: label === 'desktop' && ['/', '/membership/vip', '/hospital-registration'].includes(p) });
    });
  }
}

await step('every internal link on public pages resolves', async () => {
  const dead = [];
  for (const h of linksSeen) {
    if (/\[|^\/api\//.test(h)) continue;
    const r = await fetch(BASE + h, { redirect: 'manual' });
    if (r.status >= 400) dead.push(`${h} → ${r.status}`);
  }
  assert.deepEqual(dead, []);
});

const { page } = desktop;
let reference = '';
await step('contact form validates, then submits to the backend', async () => {
  await page.goto(`${BASE}/contact`);
  await settle(page);
  await page.getByRole('button', { name: 'Send message' }).click();
  await page.getByText(/valid email/i).waitFor();
  await page.getByLabel('Full name').fill('Website Visitor');
  await page.getByLabel('Email').fill('visitor@example.org');
  await page.getByLabel('City').selectOption({ label: 'Garowe' });
  await page.getByLabel('Topic').selectOption('Membership');
  await page.getByLabel('Message').fill('How long does membership verification usually take?');
  await page.getByRole('button', { name: 'Send message' }).click();
  reference = (await page.getByText(/INQ-/).textContent()).match(/INQ-\w+/)[0];
  assert.ok(reference);
});

await step('Explore businesses filters by country on the server', async () => {
  await page.goto(`${BASE}/businesses`);
  await settle(page);
  await page.getByLabel('Country').selectOption({ label: 'Kenya' });
  await page.waitForResponse((r) => r.url().includes('/market/businesses') && r.url().includes('countryId='));
  await settle(page);
  const cards = await page.locator('a.card').allTextContents();
  assert.ok(cards.length > 0, 'Kenyan businesses listed');
  assert.ok(cards.every((t) => t.includes('Nairobi')), 'only Nairobi businesses when Kenya is selected');
  const cityOptions = await page.getByLabel('City').locator('option').allTextContents();
  assert.deepEqual(cityOptions.filter((o) => o !== 'All cities'), ['Nairobi']);
});

await step('hospital registration CTA sends visitors to owner sign-up with the hospital kind', async () => {
  await page.goto(`${BASE}/hospital-registration`);
  await page.getByRole('link', { name: 'Register your hospital' }).first().click();
  await page.waitForURL(/\/register\?type=business&kind=hospital/);
  assert.ok(await page.getByRole('button', { name: /business/i }).first().isVisible());
});

await step('login ignores off-site ?next= targets (open-redirect protection)', async () => {
  const { ctx, page: p } = await session();
  await login(p, 'amina@demo.gamber.app', DEMO, 'https://example.com/phish');
  assert.equal(new URL(p.url()).origin, BASE);
  await ctx.close();
});

await step('VIP page shows live progress for a signed-in member', async () => {
  const { ctx, page: p } = await session();
  await login(p, 'amina@demo.gamber.app');
  await p.goto(`${BASE}/membership/vip`);
  await p.getByText(/Your progress/).waitFor();
  assert.ok(await p.getByRole('link', { name: 'Open VIP tracker' }).isVisible());
  await ctx.close();
});

await step('hotel owner lands on a hotel-only application form', async () => {
  const { ctx, page: p } = await session();
  await login(p, 'hotel@demo.gamber.app');
  await p.goto(`${BASE}/business/register?kind=hotel`);
  await p.getByRole('heading', { name: 'Register a hotel' }).waitFor();
  const opts = await p.getByLabel('Category').locator('option').allTextContents();
  assert.ok(opts.filter((o) => o !== 'Select').every((o) => /hotel/i.test(o)), `categories: ${opts.join(', ')}`);
  assert.notEqual(await p.getByLabel('Category').inputValue(), '', 'single hotel category is preselected');
  await ctx.close();
});

await step('support staff see and close the enquiry in Admin → Website enquiries', async () => {
  const { ctx, page: p } = await session();
  await login(p, 'support@demo.gamber.app');
  await p.getByRole('link', { name: 'Website enquiries' }).click();
  await p.getByText(reference).click();
  await p.getByLabel('Internal note').fill('Replied by email.');
  await p.getByRole('button', { name: 'Close enquiry' }).click();
  await p.getByText('Enquiry updated').waitFor();
  await p.getByLabel('Status').selectOption('closed');
  await p.getByText(reference).waitFor();
  if (shotsDir) await p.screenshot({ path: path.join(shotsDir, 'admin-inquiries.png') });
  await ctx.close();
});

await browser.close();
if (problems.length) {
  console.log(`\n${problems.length} problem(s):\n- ${[...new Set(problems)].join('\n- ')}`);
  process.exit(1);
}
console.log('\nAll website checks passed.');
