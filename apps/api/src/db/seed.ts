/**
 * Seed script.
 *   npm run db:seed            → reference data only (safe for production)
 *   npm run db:seed -- --demo  → reference data + DEMO accounts/businesses for development & testing
 *
 * Demo records are tagged: all demo emails end with "@demo.gamber.app" and business descriptions start with "[DEMO]".
 * Exchange rates seeded here are SAMPLE values and must be replaced by the finance team before launch.
 */
import 'dotenv/config';
import { eq } from 'drizzle-orm';
import { db, pool, schema } from './db';
import { encrypt, hashSecret, hmac, randomCode, randomToken } from '../common/crypto';
import { PLATFORM_PERMISSIONS, PLATFORM_ROLES, STAFF_ROLE_DEFAULTS } from '../common/permissions';

const DEMO = process.argv.includes('--demo');
const isProd = (process.env.NODE_ENV ?? 'production') === 'production';
const publicDemo = process.env.PUBLIC_DEMO === 'true';

async function upsertRef() {
  await db.insert(schema.currencies).values([
    { code: 'USD', name: 'US Dollar', symbol: '$', minorUnits: 2 },
    { code: 'SOS', name: 'Somali Shilling', symbol: 'Sh.So.', minorUnits: 2 },
    { code: 'KES', name: 'Kenyan Shilling', symbol: 'KSh', minorUnits: 2 },
  ]).onConflictDoNothing();

  const existingRates = await db.select().from(schema.exchangeRates).limit(1);
  if (!existingRates.length) {
    await db.insert(schema.exchangeRates).values([
      { currency: 'SOS', usdPerUnit: (1 / 571).toFixed(12), source: 'seed-sample' },
      { currency: 'KES', usdPerUnit: (1 / 129.2).toFixed(12), source: 'seed-sample' },
    ]);
  }

  await db.insert(schema.countries).values([
    { code: 'SO', name: 'Somalia', defaultCurrency: 'USD', phonePrefix: '+252', bnplMode: DEMO ? 'sandbox' : 'disabled', paymentsMode: 'sandbox' },
    { code: 'KE', name: 'Kenya', defaultCurrency: 'KES', phonePrefix: '+254', bnplMode: DEMO ? 'sandbox' : 'disabled', paymentsMode: 'sandbox' },
  ]).onConflictDoNothing();
  const countries = await db.select().from(schema.countries);
  const so = countries.find((c) => c.code === 'SO')!;
  const ke = countries.find((c) => c.code === 'KE')!;

  await db.insert(schema.cities).values([
    { countryId: so.id, code: 'GAR', name: 'Garowe', lat: 8.4064, lng: 48.4845 },
    { countryId: so.id, code: 'MOG', name: 'Mogadishu', lat: 2.0469, lng: 45.3182 },
    { countryId: ke.id, code: 'NBO', name: 'Nairobi', lat: -1.2921, lng: 36.8219 },
  ]).onConflictDoNothing();
  const cities = await db.select().from(schema.cities);
  const districts: Record<string, string[]> = {
    GAR: ['Hodan', 'Waberi', 'Wadajir', 'Israac', 'Garsoor'],
    MOG: ['Hodan', 'Wadajir', 'Hamar Weyne', 'Waberi', 'Karan', 'Dharkenley'],
    NBO: ['Westlands', 'Kilimani', 'Eastleigh', 'Karen', 'CBD', 'Kasarani'],
  };
  for (const c of cities) for (const name of districts[c.code] ?? []) await db.insert(schema.districts).values({ cityId: c.id, name }).onConflictDoNothing();

  const cats: [string, string, 'retail' | 'food' | 'hospital' | 'hotel' | 'service', string][] = [
    ['groceries', 'Groceries', 'retail', 'basket'], ['supermarkets', 'Supermarkets', 'retail', 'cart'], ['cosmetics', 'Cosmetics', 'retail', 'sparkles'],
    ['pharmacies', 'Pharmacies', 'retail', 'pill'], ['electronics', 'Electronics', 'retail', 'phone'], ['clothing', 'Clothing', 'retail', 'shirt'],
    ['restaurants', 'Restaurants', 'food', 'utensils'], ['coffee-shops', 'Coffee shops', 'food', 'coffee'], ['hotels', 'Hotels', 'hotel', 'bed'],
    ['hospitals', 'Hospitals', 'hospital', 'hospital'], ['clinics', 'Clinics', 'hospital', 'stethoscope'], ['gyms', 'Gyms & fitness', 'service', 'dumbbell'],
    ['professional-services', 'Professional services', 'service', 'briefcase'],
  ];
  for (const [i, [slug, name, kind, icon]] of cats.entries()) await db.insert(schema.categories).values({ slug, name, kind, icon, sort: i }).onConflictDoNothing();
  const categories = await db.select().from(schema.categories);
  const cat = (slug: string) => categories.find((c) => c.slug === slug)!;

  // Permissions & roles
  for (const [code, description] of Object.entries(PLATFORM_PERMISSIONS)) await db.insert(schema.permissions).values({ code, description }).onConflictDoNothing();
  for (const r of PLATFORM_ROLES) {
    await db.insert(schema.roles).values({ code: r.code, name: r.name, description: r.description, system: true }).onConflictDoNothing();
    const [role] = await db.select().from(schema.roles).where(eq(schema.roles.code, r.code));
    const perms = r.permissions === '*' ? Object.keys(PLATFORM_PERMISSIONS) : r.permissions;
    for (const p of perms) await db.insert(schema.rolePermissions).values({ roleId: role.id, permissionCode: p }).onConflictDoNothing();
  }

  // Payment providers: every real provider starts DISABLED until merchant agreements and credentials exist.
  await db.insert(schema.paymentProviders).values([
    { code: 'sandbox', name: 'GAMBER Sandbox (simulated – no real money)', countryCode: null, enabled: !isProd || publicDemo, mode: 'sandbox', feeBps: 0, notes: 'Development/testing only' },
    { code: 'evc_plus', name: 'EVC Plus (Hormuud, via WaafiPay)', countryCode: 'SO', enabled: false, mode: 'live', feeBps: 100, notes: 'Requires WaafiPay merchant account' },
    { code: 'edahab', name: 'eDahab (Dahabshiil)', countryCode: 'SO', enabled: false, mode: 'live', feeBps: 100, notes: 'Requires eDahab merchant API access' },
    { code: 'sahal', name: 'Sahal (Golis)', countryCode: 'SO', enabled: false, mode: 'live', feeBps: 100, notes: 'Requires Golis merchant agreement' },
    { code: 'zaad', name: 'ZAAD (Telesom)', countryCode: 'SO', enabled: false, mode: 'live', feeBps: 100, notes: 'Requires Telesom authorisation' },
    { code: 'mpesa', name: 'M-Pesa (Safaricom Daraja)', countryCode: 'KE', enabled: false, mode: 'live', feeBps: 150, notes: 'Requires Daraja production app + paybill/till' },
    { code: 'airtel_money', name: 'Airtel Money Kenya', countryCode: 'KE', enabled: false, mode: 'live', feeBps: 150, notes: 'Requires Airtel Africa merchant API' },
    { code: 'card', name: 'Visa / Mastercard (PSP)', countryCode: null, enabled: false, mode: 'live', feeBps: 290, notes: 'Requires PCI-DSS compliant card processor' },
    { code: 'bank_transfer', name: 'Bank transfer', countryCode: null, enabled: false, mode: 'live', feeBps: 0, notes: 'Requires bank partnership & reconciliation feed' },
  ]).onConflictDoNothing();

  // Default discount structure (Part 8.1) – all editable by the Super Admin.
  const existingRules = await db.select().from(schema.discountRules).limit(1);
  if (!existingRules.length) {
    const table: [string, number, number][] = [
      ['groceries', 500, 1000], ['supermarkets', 500, 1000], ['coffee-shops', 500, 1000], ['cosmetics', 500, 1000], ['pharmacies', 500, 1000],
      ['restaurants', 500, 1000], ['electronics', 500, 500], ['clothing', 500, 500], ['hotels', 500, 500], ['hospitals', 500, 500], ['clinics', 500, 500],
      ['gyms', 500, 1000], ['professional-services', 500, 500],
    ];
    for (const [slug, std, vip] of table) {
      await db.insert(schema.discountRules).values([
        { name: `${cat(slug).name} – Standard`, kind: 'membership', membershipLevel: 'standard', percentBps: std, categoryId: cat(slug).id },
        { name: `${cat(slug).name} – VIP`, kind: 'membership', membershipLevel: 'vip', percentBps: vip, categoryId: cat(slug).id, description: ['hotels', 'hospitals', 'clinics'].includes(slug) ? 'Plus agreed VIP privileges published by the business' : null },
      ]);
    }
  }
  const existingCommission = await db.select().from(schema.commissionRules).limit(1);
  if (!existingCommission.length) await db.insert(schema.commissionRules).values({ name: 'Global default', rateBps: 300 });

  await db.insert(schema.subscriptionPlans).values([
    { code: 'BASIC', name: 'Basic', description: 'Listing, up to 25 products, basic dashboard and reports', prices: { USD: 0, SOS: 0, KES: 0 }, maxProducts: 25, maxStaff: 2, features: ['Business listing', 'Up to 25 products', 'Basic dashboard', 'Basic transaction reports'], sort: 1 },
    { code: 'PREMIUM', name: 'Premium', description: 'More products, analytics, promotions and staff', prices: { USD: 2_500, SOS: 1_427_500, KES: 323_000 }, maxProducts: 250, maxStaff: 10, features: ['Up to 250 products', 'Advanced analytics', 'Promotional tools', 'Up to 10 staff accounts', 'Priority support'], sort: 2 },
    { code: 'ENTERPRISE', name: 'Enterprise', description: 'Unlimited products, advanced reporting and premium support', prices: { USD: 9_900, SOS: 5_652_900, KES: 1_279_000 }, maxProducts: null, maxStaff: 100, features: ['Unlimited products', 'Advanced reporting', 'Up to 100 staff accounts', 'Premium support', 'Advanced business management'], sort: 3 },
  ]).onConflictDoNothing();

  await db.insert(schema.adPackages).values([
    { code: 'HOME_7', name: 'Homepage featured – 7 days', placement: 'homepage_featured', durationDays: 7, prices: { USD: 3_000, SOS: 1_713_000, KES: 388_000 } },
    { code: 'PRODUCT_7', name: 'Featured product – 7 days', placement: 'featured_product', durationDays: 7, prices: { USD: 1_500, SOS: 856_500, KES: 194_000 } },
    { code: 'CATEGORY_30', name: 'Sponsored category – 30 days', placement: 'sponsored_category', durationDays: 30, prices: { USD: 6_000, SOS: 3_426_000, KES: 775_000 } },
    { code: 'CITY_7', name: 'City promotion – weekly', placement: 'city_promotion', durationDays: 7, prices: { USD: 2_000, SOS: 1_142_000, KES: 258_000 } },
    { code: 'CITY_30', name: 'City promotion – monthly', placement: 'city_promotion', durationDays: 30, prices: { USD: 7_000, SOS: 3_997_000, KES: 904_000 } },
    { code: 'VIP_OFFER_30', name: 'VIP offer – 30 days', placement: 'vip_offer', durationDays: 30, prices: { USD: 4_000, SOS: 2_284_000, KES: 517_000 } },
    { code: 'SEASONAL_60', name: 'Seasonal campaign – 60 days', placement: 'seasonal_campaign', durationDays: 60, prices: { USD: 12_000, SOS: 6_852_000, KES: 1_550_000 } },
    { code: 'HOTEL_30', name: 'Featured hotel offer – 30 days', placement: 'featured_hotel', durationDays: 30, prices: { USD: 5_000, SOS: 2_855_000, KES: 646_000 } },
    { code: 'HOSPITAL_30', name: 'Featured hospital service – 30 days', placement: 'featured_hospital', durationDays: 30, prices: { USD: 5_000, SOS: 2_855_000, KES: 646_000 } },
  ]).onConflictDoNothing();

  return { so, ke, cities, cat };
}

async function ensureSuperAdmin() {
  const email = process.env.SEED_ADMIN_EMAIL ?? 'admin@gamber.app';
  const password = process.env.SEED_ADMIN_PASSWORD ?? (isProd ? null : 'Admin#Gamber2026');
  if (!password) { console.log('SEED_ADMIN_PASSWORD not set – skipping super admin creation'); return; }
  let [u] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (!u) {
    [u] = await db.insert(schema.users).values({ email, phone: '+252000000001', fullName: 'GAMBER Super Admin', passwordHash: await hashSecret(password), accountType: 'admin', emailVerifiedAt: new Date() }).returning();
    console.log(`Super admin: ${email} / ${isProd ? '(from SEED_ADMIN_PASSWORD)' : password}`);
  }
  const [role] = await db.select().from(schema.roles).where(eq(schema.roles.code, 'super_admin'));
  await db.insert(schema.userRoles).values({ userId: u.id, roleId: role.id }).onConflictDoNothing();
}

/* ─────────────────────────── DEMO DATA ─────────────────────────── */
const DEMO_PASSWORD = 'Demo#Gamber2026';

async function demoUser(email: string, fullName: string, phone: string, accountType: 'member' | 'business_owner' | 'staff' | 'admin') {
  const [existing] = await db.select().from(schema.users).where(eq(schema.users.email, email));
  if (existing) return existing;
  const [u] = await db.insert(schema.users).values({ email, phone, fullName, accountType, passwordHash: await hashSecret(DEMO_PASSWORD), emailVerifiedAt: new Date(), phoneVerifiedAt: new Date(), pinHash: await hashSecret('2580') }).returning();
  return u;
}

async function demoMember(email: string, name: string, phone: string, city: typeof schema.cities.$inferSelect, level: 'standard' | 'vip', n: number) {
  const u = await demoUser(email, name, phone, 'member');
  const memberNumber = `G${city.code}-${String(9000 + n).padStart(4, '0')}`;
  await db.insert(schema.memberProfiles).values({
    userId: u.id, memberNumber, applicationStatus: 'approved', countryId: city.countryId, cityId: city.id, district: 'Hodan', neighborhood: 'Central',
    address: `${10 + n} Demo Street`, gender: 'prefer_not_to_say', termsAcceptedAt: new Date(), privacyAcceptedAt: new Date(), submittedAt: new Date(), reviewedAt: new Date(),
  }).onConflictDoNothing();
  const idNo = `DEMO${100000 + n}`;
  await db.insert(schema.memberSensitive).values({
    userId: u.id, idType: 'national_id', idNumberEnc: encrypt(idNo), idNumberHash: hmac(`id|national_id|${idNo}`),
    employerNameEnc: encrypt('Demo Employer Ltd'), employerAddressEnc: encrypt('Demo Avenue'), employerPhoneEnc: encrypt('+252610000000'),
    positionEnc: encrypt('Officer'), monthlySalaryEnc: encrypt('800'), salaryCurrency: 'USD',
  }).onConflictDoNothing();
  await db.insert(schema.guarantors).values({ userId: u.id, fullNameEnc: encrypt('Demo Guarantor')!, phoneEnc: encrypt('+252610000001')!, relationship: 'Sibling', addressEnc: encrypt('Demo Road')!, consentGivenAt: new Date(), verifiedAt: new Date() }).onConflictDoNothing();
  const expires = new Date(); expires.setUTCFullYear(expires.getUTCFullYear() + 1);
  await db.insert(schema.memberships).values({ userId: u.id, level, status: 'active', vipSince: level === 'vip' ? new Date() : null, expiresAt: level === 'vip' ? expires : null }).onConflictDoNothing();
  await db.insert(schema.membershipHistory).values({ userId: u.id, toLevel: level, reason: 'Demo seed' });
  return u;
}

async function demoBusiness(owner: typeof schema.users.$inferSelect, o: {
  name: string; slug: string; catSlug: string; city: typeof schema.cities.$inferSelect; currency: string; address: string; lat: number; lng: number; description: string; vip?: string;
}, cat: (s: string) => typeof schema.categories.$inferSelect) {
  const [existing] = await db.select().from(schema.businesses).where(eq(schema.businesses.slug, o.slug));
  if (existing) return existing;
  const c = cat(o.catSlug);
  const [b] = await db.insert(schema.businesses).values({
    ownerId: owner.id, code: `GB-${randomCode(6)}`, name: o.name, slug: o.slug, kind: c.kind, categoryId: c.id, description: `[DEMO] ${o.description}`,
    countryId: o.city.countryId, cityId: o.city.id, district: 'Central', address: o.address, lat: o.lat, lng: o.lng, phone: owner.phone, email: owner.email,
    currency: o.currency, status: 'approved', registrationNumber: `DEMO-${randomCode(5)}`, displayToken: randomToken(18), vipPrivileges: o.vip ?? null,
    checkInTime: c.kind === 'hotel' ? '14:00' : null, checkOutTime: c.kind === 'hotel' ? '11:00' : null,
    facilities: c.kind === 'hotel' ? ['Free Wi-Fi', 'Restaurant', 'Airport shuttle', 'Parking', '24h reception'] : [],
  }).returning();
  await db.insert(schema.businessSensitive).values({ businessId: b.id, ownerLegalNameEnc: encrypt(owner.fullName), bankNameEnc: encrypt('Demo Bank'), accountHolderEnc: encrypt(o.name), accountNumberEnc: encrypt('0000123456'), financialStatus: 'verified', financialVerifiedAt: new Date() });
  await db.insert(schema.qrCodes).values({ businessId: b.id, type: 'static', version: 1 });
  const [basic] = await db.select().from(schema.subscriptionPlans).where(eq(schema.subscriptionPlans.code, 'PREMIUM'));
  const end = new Date(); end.setUTCMonth(end.getUTCMonth() + 1);
  await db.insert(schema.businessSubscriptions).values({ businessId: b.id, planId: basic.id, status: 'active', priceMinor: 0, currency: o.currency, periodStart: new Date(), periodEnd: end });
  return b;
}

async function seedDemo(ref: Awaited<ReturnType<typeof upsertRef>>) {
  const { cities, cat } = ref;
  const [already] = await db.select({ id: schema.users.id }).from(schema.users).where(eq(schema.users.email, 'amina@demo.gamber.app'));
  if (already) { console.log('Demo data already present'); return; } // idempotent: safe to run on every start
  const GAR = cities.find((c) => c.code === 'GAR')!, MOG = cities.find((c) => c.code === 'MOG')!, NBO = cities.find((c) => c.code === 'NBO')!;

  // Other admin roles
  for (const [email, name, role] of [['finance@demo.gamber.app', 'Faadumo Finance', 'financial_admin'], ['verify@demo.gamber.app', 'Abdi Verification', 'verification_officer'], ['support@demo.gamber.app', 'Sahra Support', 'support_agent']] as const) {
    const u = await demoUser(email, name, `+2526100${Math.floor(Math.random() * 90000 + 10000)}`, 'admin');
    const [r] = await db.select().from(schema.roles).where(eq(schema.roles.code, role));
    await db.insert(schema.userRoles).values({ userId: u.id, roleId: r.id }).onConflictDoNothing();
  }

  await demoMember('amina@demo.gamber.app', 'Amina Yusuf', '+252611000001', GAR, 'standard', 1);
  await demoMember('hassan@demo.gamber.app', 'Hassan Abdi', '+252611000002', MOG, 'vip', 2);
  await demoMember('wanjiru@demo.gamber.app', 'Wanjiru Kamau', '+254711000003', NBO, 'standard', 3);
  // A member with a pending application, for verification workflow demos.
  const pending = await demoUser('pending@demo.gamber.app', 'Ifrah Pending', '+252611000004', 'member');
  await db.insert(schema.memberProfiles).values({ userId: pending.id, applicationStatus: 'pending_review', countryId: GAR.countryId, cityId: GAR.id, district: 'Waberi', neighborhood: 'North', address: '4 Demo Lane', submittedAt: new Date(), termsAcceptedAt: new Date(), privacyAcceptedAt: new Date() }).onConflictDoNothing();

  const owner1 = await demoUser('owner.garowe@demo.gamber.app', 'Mohamed Farah', '+252612000001', 'business_owner');
  const owner2 = await demoUser('owner.mogadishu@demo.gamber.app', 'Khadija Ali', '+252612000002', 'business_owner');
  const owner3 = await demoUser('owner.nairobi@demo.gamber.app', 'Peter Otieno', '+254712000003', 'business_owner');
  const hospOwner = await demoUser('hospital@demo.gamber.app', 'Dr. Ahmed Ali', '+252612000004', 'business_owner');
  const hotelOwner = await demoUser('hotel@demo.gamber.app', 'Nimco Warsame', '+252612000005', 'business_owner');

  const grocery = await demoBusiness(owner1, { name: 'Nugaal Fresh Market', slug: 'nugaal-fresh-market', catSlug: 'groceries', city: GAR, currency: 'USD', address: 'Main Road, Garowe', lat: 8.4071, lng: 48.4831, description: 'Fresh produce, staples and household goods.' }, cat);
  const coffee = await demoBusiness(owner1, { name: 'Garowe Coffee House', slug: 'garowe-coffee-house', catSlug: 'coffee-shops', city: GAR, currency: 'USD', address: 'Airport Road, Garowe', lat: 8.4102, lng: 48.4867, description: 'Somali coffee, shaah and pastries.' }, cat);
  const pharmacy = await demoBusiness(owner2, { name: 'Hamar Pharmacy', slug: 'hamar-pharmacy', catSlug: 'pharmacies', city: MOG, currency: 'USD', address: 'Maka Al Mukarama Rd, Mogadishu', lat: 2.0379, lng: 45.3341, description: 'Licensed pharmacy with essential medicines.' }, cat);
  const cosmetics = await demoBusiness(owner2, { name: 'Banadir Beauty', slug: 'banadir-beauty', catSlug: 'cosmetics', city: MOG, currency: 'SOS', address: 'Hodan, Mogadishu', lat: 2.0411, lng: 45.3089, description: 'Cosmetics, fragrance and skincare.' }, cat);
  const supermarket = await demoBusiness(owner3, { name: 'Westlands Supermarket', slug: 'westlands-supermarket', catSlug: 'supermarkets', city: NBO, currency: 'KES', address: 'Waiyaki Way, Westlands, Nairobi', lat: -1.2648, lng: 36.8040, description: 'Groceries, electronics and household items.' }, cat);
  const hospital = await demoBusiness(hospOwner, { name: 'Garowe General Hospital', slug: 'garowe-general-hospital', catSlug: 'hospitals', city: GAR, currency: 'USD', address: 'Hospital Road, Garowe', lat: 8.4011, lng: 48.4790, description: 'General hospital with outpatient departments.', vip: 'VIP members: dedicated VIP reception desk and priority booking windows for non-emergency outpatient consultations.' }, cat);
  const hotel = await demoBusiness(hotelOwner, { name: 'Nugaal Grand Hotel', slug: 'nugaal-grand-hotel', catSlug: 'hotels', city: GAR, currency: 'USD', address: 'Hotel Street, Garowe', lat: 8.4050, lng: 48.4900, description: 'Comfortable business hotel in central Garowe.', vip: 'VIP members: complimentary breakfast, late checkout until 14:00 (subject to availability) and lounge access.' }, cat);

  const existingProducts = await db.select().from(schema.products).limit(1);
  if (!existingProducts.length) {
    const p = (b: typeof grocery, name: string, price: number, stock: number, description: string) => ({ businessId: b.id, categoryId: b.categoryId, name, priceMinor: price, currency: b.currency, stock, description });
    await db.insert(schema.products).values([
      p(grocery, 'Basmati rice 5kg', 1_250, 80, 'Premium long-grain basmati rice.'), p(grocery, 'Fresh camel milk 1L', 300, 120, 'Locally sourced, chilled daily.'),
      p(grocery, 'Sugar 2kg', 380, 150, 'Refined white sugar.'), p(grocery, 'Cooking oil 3L', 950, 60, 'Vegetable cooking oil.'),
      p(coffee, 'Somali spiced tea (shaah)', 150, 500, 'Cardamom & cinnamon tea.'), p(coffee, 'Cappuccino', 350, 500, 'Double shot espresso with milk.'), p(coffee, 'Sambusa (3 pcs)', 200, 300, 'Freshly fried.'),
      p(pharmacy, 'Paracetamol 500mg (20 tabs)', 250, 200, 'Pain & fever relief.'), p(pharmacy, 'Vitamin C 1000mg (30 tabs)', 900, 80, 'Immune support.'), p(pharmacy, 'Digital thermometer', 1_200, 40, 'Fast 10-second reading.'),
      p(cosmetics, 'Oud perfume 50ml', 2_850_000, 25, 'Long-lasting oriental fragrance.'), p(cosmetics, 'Shea butter cream', 570_000, 60, 'Moisturising body cream.'),
      p(supermarket, 'Maize flour 2kg', 21_500, 300, 'Unga for ugali.'), p(supermarket, 'Fresh milk 500ml', 6_500, 400, 'Pasteurised milk.'), p(supermarket, 'Bluetooth earphones', 249_900, 30, 'Wireless earphones with charging case.'),
    ]);
  }

  // Hospital: departments, doctors, schedules
  const existingDepts = await db.select().from(schema.departments).where(eq(schema.departments.businessId, hospital.id));
  if (!existingDepts.length) {
    const [gm, ped, dental] = await db.insert(schema.departments).values([
      { businessId: hospital.id, name: 'General Medicine' }, { businessId: hospital.id, name: 'Pediatrics' }, { businessId: hospital.id, name: 'Dental' },
    ]).returning();
    const docs = await db.insert(schema.doctors).values([
      { businessId: hospital.id, departmentId: gm.id, fullName: 'Dr. Ahmed Ali', specialty: 'General Medicine', qualifications: 'MBChB', experienceYears: 12, consultationFeeMinor: 1_500, currency: 'USD', queuePrefix: 'A' },
      { businessId: hospital.id, departmentId: ped.id, fullName: 'Dr. Fatima Hassan', specialty: 'Pediatrics', qualifications: 'MBChB, MMed (Paeds)', experienceYears: 9, consultationFeeMinor: 2_000, currency: 'USD', queuePrefix: 'B' },
      { businessId: hospital.id, departmentId: dental.id, fullName: 'Dr. Hassan Omar', specialty: 'Dentistry', qualifications: 'BDS', experienceYears: 7, consultationFeeMinor: 2_500, currency: 'USD', queuePrefix: 'C' },
    ]).returning();
    for (const d of docs) for (const wd of [0, 1, 2, 3, 4, 6]) await db.insert(schema.doctorSchedules).values({ doctorId: d.id, weekday: wd, startTime: '08:30', endTime: '13:00', slotMinutes: 15 });
    const receptionist = await demoUser('reception@demo.gamber.app', 'Hodan Reception', '+252613000001', 'staff');
    await db.insert(schema.businessStaff).values({ businessId: hospital.id, userId: receptionist.id, staffRole: 'receptionist', permissions: STAFF_ROLE_DEFAULTS.receptionist }).onConflictDoNothing();
  }

  // Hotel: room types & rooms
  const existingRooms = await db.select().from(schema.roomTypes).where(eq(schema.roomTypes.businessId, hotel.id));
  if (!existingRooms.length) {
    const [std, dlx, ste] = await db.insert(schema.roomTypes).values([
      { businessId: hotel.id, name: 'Standard Room', description: 'Queen bed, air conditioning, en-suite bathroom.', priceMinor: 5_000, currency: 'USD', capacity: 2, facilities: ['Air conditioning', 'Wi-Fi', 'TV'] },
      { businessId: hotel.id, name: 'Deluxe Room', description: 'King bed, work desk and city view.', priceMinor: 8_000, currency: 'USD', capacity: 2, facilities: ['Air conditioning', 'Wi-Fi', 'TV', 'Mini fridge', 'Desk'] },
      { businessId: hotel.id, name: 'Family Suite', description: 'Two bedrooms and lounge for families.', priceMinor: 13_000, currency: 'USD', capacity: 5, facilities: ['Air conditioning', 'Wi-Fi', 'Lounge', 'Kitchenette'] },
    ]).returning();
    const rooms: { businessId: string; roomTypeId: string; number: string }[] = [];
    for (let i = 1; i <= 5; i++) rooms.push({ businessId: hotel.id, roomTypeId: std.id, number: `10${i}` });
    for (let i = 1; i <= 3; i++) rooms.push({ businessId: hotel.id, roomTypeId: dlx.id, number: `20${i}` });
    rooms.push({ businessId: hotel.id, roomTypeId: ste.id, number: '301' });
    await db.insert(schema.rooms).values(rooms);
  }

  const cashier = await demoUser('cashier@demo.gamber.app', 'Ayaan Cashier', '+252613000002', 'staff');
  await db.insert(schema.businessStaff).values({ businessId: grocery.id, userId: cashier.id, staffRole: 'cashier', permissions: STAFF_ROLE_DEFAULTS.cashier }).onConflictDoNothing();

  console.log(`Demo data ready. All demo accounts use password "${DEMO_PASSWORD}" and payment PIN 2580.`);
  console.log('  members: amina@ (Standard, Garowe), hassan@ (VIP, Mogadishu), wanjiru@ (Standard, Nairobi), pending@ (awaiting review)');
  console.log('  owners:  owner.garowe@, owner.mogadishu@, owner.nairobi@, hospital@, hotel@   staff: cashier@, reception@');
  console.log('  admins:  finance@, verify@, support@   (all @demo.gamber.app)');
  void [coffee, pharmacy, cosmetics, supermarket];
}

async function main() {
  if (DEMO && isProd && !publicDemo) throw new Error('Refusing to load demo data in production (set PUBLIC_DEMO=true for a public demo site)');
  const ref = await upsertRef();
  await ensureSuperAdmin();
  if (DEMO) await seedDemo(ref);
  await pool.end();
  console.log('Seed complete');
}
main().catch(async (e) => { console.error(e); await pool.end(); process.exit(1); });
