/**
 * GAMBER database schema (PostgreSQL, Drizzle ORM).
 *
 * Conventions
 *  - All money is stored as integer minor units (`*_minor`, bigint) together with an ISO currency code.
 *  - USD equivalents are stored at transaction time (`amount_usd_minor`, `fx_rate`) and never recalculated.
 *  - Percentages are stored as basis points (`*_bps`, 500 = 5%).
 *  - Sensitive personal / financial fields are AES-256-GCM encrypted at the application layer (`*_enc`).
 *  - Statuses are text columns constrained by TypeScript unions (kept flexible for migrations).
 */
import { sql } from 'drizzle-orm';
import {
  pgTable, uuid, text, integer, bigint, boolean, timestamp, date, jsonb, numeric, doublePrecision,
  primaryKey, uniqueIndex, index, check, serial,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => bigint(name, { mode: 'number' });

/* ───────────────────────────── Geography & currency ───────────────────────────── */

export const currencies = pgTable('currencies', {
  code: text('code').primaryKey(), // USD, SOS, KES
  name: text('name').notNull(),
  symbol: text('symbol').notNull(),
  minorUnits: integer('minor_units').notNull().default(2),
  active: boolean('active').notNull().default(true),
});

export const countries = pgTable('countries', {
  id: id(),
  code: text('code').notNull().unique(), // ISO-3166 alpha-2
  name: text('name').notNull(),
  defaultCurrency: text('default_currency').notNull().references(() => currencies.code),
  phonePrefix: text('phone_prefix').notNull(),
  /** Regulated financial services are disabled until licences exist. */
  bnplMode: text('bnpl_mode', { enum: ['disabled', 'sandbox', 'live'] }).notNull().default('disabled'),
  bnplLicenseRef: text('bnpl_license_ref'),
  paymentsMode: text('payments_mode', { enum: ['sandbox', 'live'] }).notNull().default('sandbox'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const cities = pgTable('cities', {
  id: id(),
  countryId: uuid('country_id').notNull().references(() => countries.id),
  code: text('code').notNull().unique(), // GAR, MOG, NBO
  name: text('name').notNull(),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const districts = pgTable('districts', {
  id: id(),
  cityId: uuid('city_id').notNull().references(() => cities.id),
  name: text('name').notNull(),
}, (t) => [uniqueIndex('districts_city_name').on(t.cityId, t.name)]);

export const exchangeRates = pgTable('exchange_rates', {
  id: id(),
  currency: text('currency').notNull().references(() => currencies.code),
  /** How many USD one unit of `currency` buys. */
  usdPerUnit: numeric('usd_per_unit', { precision: 24, scale: 12 }).notNull(),
  effectiveAt: timestamp('effective_at', { withTimezone: true }).notNull().defaultNow(),
  source: text('source').notNull().default('manual'),
  createdBy: uuid('created_by'),
  createdAt: createdAt(),
}, (t) => [index('exchange_rates_currency_effective').on(t.currency, t.effectiveAt)]);

/* ───────────────────────────── Identity, auth & RBAC ───────────────────────────── */

export const users = pgTable('users', {
  id: id(),
  email: text('email').unique(),
  phone: text('phone').unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  accountType: text('account_type', { enum: ['member', 'business_owner', 'staff', 'admin'] }).notNull(),
  status: text('status', { enum: ['active', 'suspended', 'locked'] }).notNull().default('active'),
  emailVerifiedAt: timestamp('email_verified_at', { withTimezone: true }),
  phoneVerifiedAt: timestamp('phone_verified_at', { withTimezone: true }),
  totpSecretEnc: text('totp_secret_enc'),
  totpEnabled: boolean('totp_enabled').notNull().default(false),
  pinHash: text('pin_hash'),
  failedLogins: integer('failed_logins').notNull().default(0),
  lockedUntil: timestamp('locked_until', { withTimezone: true }),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  preferredCurrency: text('preferred_currency'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const roles = pgTable('roles', {
  id: id(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  system: boolean('system').notNull().default(false),
  createdAt: createdAt(),
});

export const permissions = pgTable('permissions', {
  code: text('code').primaryKey(),
  description: text('description').notNull(),
});

export const rolePermissions = pgTable('role_permissions', {
  roleId: uuid('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
  permissionCode: text('permission_code').notNull().references(() => permissions.code, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.roleId, t.permissionCode] })]);

export const userRoles = pgTable('user_roles', {
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  roleId: uuid('role_id').notNull().references(() => roles.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.userId, t.roleId] })]);

export const sessions = pgTable('sessions', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  tokenHash: text('token_hash').notNull().unique(),
  ip: text('ip'),
  userAgent: text('user_agent'),
  mfaPending: boolean('mfa_pending').notNull().default(false),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('sessions_user').on(t.userId)]);

export const verificationCodes = pgTable('verification_codes', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose', { enum: ['email', 'phone', 'password_reset'] }).notNull(),
  codeHash: text('code_hash').notNull(),
  attempts: integer('attempts').notNull().default(0),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/* ───────────────────────────── Files (private & public storage) ───────────────────────────── */

export const files = pgTable('files', {
  id: id(),
  ownerUserId: uuid('owner_user_id').references(() => users.id),
  visibility: text('visibility', { enum: ['private', 'public'] }).notNull(),
  purpose: text('purpose').notNull(),
  mime: text('mime').notNull(),
  size: integer('size').notNull(),
  storageKey: text('storage_key').notNull(),
  sha256: text('sha256').notNull(),
  encrypted: boolean('encrypted').notNull().default(false),
  originalName: text('original_name'),
  createdAt: createdAt(),
});

export const fileAccessLogs = pgTable('file_access_logs', {
  id: id(),
  fileId: uuid('file_id').notNull().references(() => files.id),
  userId: uuid('user_id').references(() => users.id),
  action: text('action').notNull(),
  ip: text('ip'),
  createdAt: createdAt(),
});

/* ───────────────────────────── Members ───────────────────────────── */

export const memberProfiles = pgTable('member_profiles', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  memberNumber: text('member_number').unique(),
  applicationStatus: text('application_status', {
    enum: ['draft', 'submitted', 'pending_review', 'info_required', 'approved', 'rejected', 'suspended'],
  }).notNull().default('draft'),
  countryId: uuid('country_id').references(() => countries.id),
  cityId: uuid('city_id').references(() => cities.id),
  district: text('district'),
  neighborhood: text('neighborhood'),
  address: text('address'),
  gender: text('gender'),
  dateOfBirth: date('date_of_birth'),
  photoFileId: uuid('photo_file_id').references(() => files.id),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  privacyAcceptedAt: timestamp('privacy_accepted_at', { withTimezone: true }),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  reviewedBy: uuid('reviewed_by').references(() => users.id),
  reviewNote: text('review_note'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('member_profiles_status').on(t.applicationStatus), index('member_profiles_city').on(t.cityId)]);

/** Encrypted identity & employment data. Only verification officers may decrypt. */
export const memberSensitive = pgTable('member_sensitive', {
  userId: uuid('user_id').primaryKey().references(() => users.id, { onDelete: 'cascade' }),
  idType: text('id_type', { enum: ['passport', 'national_id'] }),
  idNumberEnc: text('id_number_enc'),
  idNumberHash: text('id_number_hash').unique(),
  idExpiry: date('id_expiry'),
  employerNameEnc: text('employer_name_enc'),
  employerAddressEnc: text('employer_address_enc'),
  employerPhoneEnc: text('employer_phone_enc'),
  positionEnc: text('position_enc'),
  monthlySalaryEnc: text('monthly_salary_enc'),
  salaryCurrency: text('salary_currency'),
  updatedAt: updatedAt(),
});

export const guarantors = pgTable('guarantors', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  fullNameEnc: text('full_name_enc').notNull(),
  phoneEnc: text('phone_enc').notNull(),
  relationship: text('relationship').notNull(),
  addressEnc: text('address_enc').notNull(),
  consentGivenAt: timestamp('consent_given_at', { withTimezone: true }),
  verifiedAt: timestamp('verified_at', { withTimezone: true }),
  createdAt: createdAt(),
});

export const memberDocuments = pgTable('member_documents', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  docType: text('doc_type', { enum: ['id_front', 'id_back', 'passport', 'other'] }).notNull(),
  fileId: uuid('file_id').notNull().references(() => files.id),
  createdAt: createdAt(),
});

export const memberships = pgTable('memberships', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id, { onDelete: 'cascade' }),
  level: text('level', { enum: ['standard', 'vip'] }).notNull().default('standard'),
  status: text('status', { enum: ['active', 'suspended', 'expired'] }).notNull().default('active'),
  issuedAt: timestamp('issued_at', { withTimezone: true }).notNull().defaultNow(),
  vipSince: timestamp('vip_since', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  cardSerial: integer('card_serial').notNull().default(1),
  updatedAt: updatedAt(),
});

export const membershipHistory = pgTable('membership_history', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  fromLevel: text('from_level'),
  toLevel: text('to_level').notNull(),
  reason: text('reason').notNull(),
  actorId: uuid('actor_id').references(() => users.id),
  createdAt: createdAt(),
});

export const vipQualifications = pgTable('vip_qualifications', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  period: text('period').notNull(), // YYYY-MM
  qualifyingUsdMinor: money('qualifying_usd_minor').notNull(),
  thresholdUsdMinor: money('threshold_usd_minor').notNull(),
  status: text('status', { enum: ['eligible', 'approved', 'rejected', 'auto_upgraded'] }).notNull(),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  note: text('note'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('vip_qual_user_period').on(t.userId, t.period)]);

/* ───────────────────────────── Businesses ───────────────────────────── */

export const categories = pgTable('categories', {
  id: id(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  kind: text('kind', { enum: ['retail', 'food', 'hospital', 'hotel', 'service'] }).notNull(),
  icon: text('icon'),
  sort: integer('sort').notNull().default(0),
  active: boolean('active').notNull().default(true),
});

export const businesses = pgTable('businesses', {
  id: id(),
  ownerId: uuid('owner_id').notNull().references(() => users.id),
  code: text('code').notNull().unique(), // public merchant code used in QR (e.g. GB-7K3M9Q)
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  kind: text('kind', { enum: ['retail', 'food', 'hospital', 'hotel', 'service'] }).notNull(),
  categoryId: uuid('category_id').notNull().references(() => categories.id),
  description: text('description'),
  countryId: uuid('country_id').notNull().references(() => countries.id),
  cityId: uuid('city_id').notNull().references(() => cities.id),
  district: text('district'),
  address: text('address').notNull(),
  lat: doublePrecision('lat'),
  lng: doublePrecision('lng'),
  phone: text('phone'),
  email: text('email'),
  currency: text('currency').notNull().references(() => currencies.code),
  logoFileId: uuid('logo_file_id').references(() => files.id),
  coverFileId: uuid('cover_file_id').references(() => files.id),
  registrationNumber: text('registration_number'),
  status: text('status', {
    enum: ['pending', 'under_review', 'info_required', 'approved', 'rejected', 'suspended'],
  }).notNull().default('pending'),
  reviewNote: text('review_note'),
  reviewedBy: uuid('reviewed_by').references(() => users.id),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  vipPrivileges: text('vip_privileges'),
  ratingAvg: numeric('rating_avg', { precision: 3, scale: 2 }).notNull().default('0'),
  ratingCount: integer('rating_count').notNull().default(0),
  qrVersion: integer('qr_version').notNull().default(1),
  displayToken: text('display_token').notNull().unique(),
  // Hotel-specific profile
  checkInTime: text('check_in_time'),
  checkOutTime: text('check_out_time'),
  houseRules: text('house_rules'),
  facilities: jsonb('facilities').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('businesses_city_status').on(t.cityId, t.status),
  index('businesses_category').on(t.categoryId),
  index('businesses_owner').on(t.ownerId),
]);

export const businessSensitive = pgTable('business_sensitive', {
  businessId: uuid('business_id').primaryKey().references(() => businesses.id, { onDelete: 'cascade' }),
  ownerLegalNameEnc: text('owner_legal_name_enc'),
  ownerIdNumberEnc: text('owner_id_number_enc'),
  ownerPhoneEnc: text('owner_phone_enc'),
  bankNameEnc: text('bank_name_enc'),
  accountHolderEnc: text('account_holder_enc'),
  accountNumberEnc: text('account_number_enc'),
  paymentProviderDetailsEnc: text('payment_provider_details_enc'),
  financialStatus: text('financial_status', { enum: ['pending', 'verified', 'rejected'] }).notNull().default('pending'),
  financialVerifiedAt: timestamp('financial_verified_at', { withTimezone: true }),
  updatedAt: updatedAt(),
});

export const businessDocuments = pgTable('business_documents', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  docType: text('doc_type', {
    enum: ['registration_certificate', 'license', 'permit', 'owner_id', 'owner_photo', 'other'],
  }).notNull(),
  fileId: uuid('file_id').notNull().references(() => files.id),
  createdAt: createdAt(),
});

export const businessImages = pgTable('business_images', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  fileId: uuid('file_id').notNull().references(() => files.id),
  sort: integer('sort').notNull().default(0),
});

export const businessStaff = pgTable('business_staff', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  staffRole: text('staff_role', {
    enum: ['manager', 'cashier', 'sales', 'booking_manager', 'receptionist', 'hospital_manager', 'doctor', 'hotel_manager'],
  }).notNull(),
  permissions: jsonb('permissions').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('business_staff_unique').on(t.businessId, t.userId)]);

export const qrCodes = pgTable('qr_codes', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  type: text('type', { enum: ['static', 'dynamic'] }).notNull(),
  version: integer('version').notNull(),
  paymentIntentId: uuid('payment_intent_id'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
});

export const reviews = pgTable('reviews', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  rating: integer('rating').notNull(),
  comment: text('comment'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('reviews_unique').on(t.businessId, t.userId), check('reviews_rating', sql`${t.rating} between 1 and 5`)]);

/* ───────────────────────────── Catalogue ───────────────────────────── */

export const products = pgTable('products', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  categoryId: uuid('category_id').references(() => categories.id),
  name: text('name').notNull(),
  description: text('description'),
  sku: text('sku'),
  priceMinor: money('price_minor').notNull(),
  currency: text('currency').notNull().references(() => currencies.code),
  stock: integer('stock').notNull().default(0),
  status: text('status', { enum: ['active', 'draft', 'archived'] }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('products_business').on(t.businessId),
  check('products_price_nonneg', sql`${t.priceMinor} >= 0`),
  check('products_stock_nonneg', sql`${t.stock} >= 0`),
]);

export const productImages = pgTable('product_images', {
  id: id(),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  fileId: uuid('file_id').notNull().references(() => files.id),
  sort: integer('sort').notNull().default(0),
});

export const services = pgTable('services', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  priceMinor: money('price_minor').notNull(),
  currency: text('currency').notNull().references(() => currencies.code),
  durationMinutes: integer('duration_minutes').notNull().default(30),
  imageFileId: uuid('image_file_id').references(() => files.id),
  status: text('status', { enum: ['active', 'draft', 'archived'] }).notNull().default('active'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const serviceBookings = pgTable('service_bookings', {
  id: id(),
  bookingRef: text('booking_ref').notNull().unique(),
  serviceId: uuid('service_id').notNull().references(() => services.id),
  businessId: uuid('business_id').notNull().references(() => businesses.id),
  userId: uuid('user_id').notNull().references(() => users.id),
  scheduledAt: timestamp('scheduled_at', { withTimezone: true }).notNull(),
  status: text('status', { enum: ['pending', 'confirmed', 'completed', 'cancelled'] }).notNull().default('pending'),
  note: text('note'),
  createdAt: createdAt(),
});

/* ───────────────────────────── Discounts ───────────────────────────── */

export const discountRules = pgTable('discount_rules', {
  id: id(),
  name: text('name').notNull(),
  description: text('description'),
  kind: text('kind', { enum: ['membership', 'promotion'] }).notNull(),
  membershipLevel: text('membership_level', { enum: ['standard', 'vip', 'any'] }).notNull(),
  percentBps: integer('percent_bps').notNull(),
  countryId: uuid('country_id').references(() => countries.id),
  cityId: uuid('city_id').references(() => cities.id),
  categoryId: uuid('category_id').references(() => categories.id),
  businessId: uuid('business_id').references(() => businesses.id),
  productId: uuid('product_id').references(() => products.id),
  serviceId: uuid('service_id').references(() => services.id),
  minSpendUsdMinor: money('min_spend_usd_minor').notNull().default(0),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  status: text('status', { enum: ['active', 'suspended'] }).notNull().default('active'),
  stackable: boolean('stackable').notNull().default(false),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [check('discount_bps_range', sql`${t.percentBps} between 0 and 10000`)]);

export const discountExclusions = pgTable('discount_exclusions', {
  ruleId: uuid('rule_id').notNull().references(() => discountRules.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
}, (t) => [primaryKey({ columns: [t.ruleId, t.productId] })]);

export const discountUsages = pgTable('discount_usages', {
  id: id(),
  ruleId: uuid('rule_id').notNull().references(() => discountRules.id),
  paymentIntentId: uuid('payment_intent_id').notNull(),
  userId: uuid('user_id').notNull().references(() => users.id),
  savingsMinor: money('savings_minor').notNull(),
  currency: text('currency').notNull(),
  savingsUsdMinor: money('savings_usd_minor').notNull(),
  createdAt: createdAt(),
}, (t) => [index('discount_usages_rule').on(t.ruleId)]);

/* ───────────────────────────── Cart & orders ───────────────────────────── */

export const cartItems = pgTable('cart_items', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id, { onDelete: 'cascade' }),
  quantity: integer('quantity').notNull(),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('cart_user_product').on(t.userId, t.productId), check('cart_qty_pos', sql`${t.quantity} > 0`)]);

export const orders = pgTable('orders', {
  id: id(),
  orderNumber: text('order_number').notNull().unique(),
  userId: uuid('user_id').notNull().references(() => users.id),
  businessId: uuid('business_id').notNull().references(() => businesses.id),
  status: text('status', {
    enum: ['pending_payment', 'paid', 'processing', 'ready', 'completed', 'cancelled', 'refunded'],
  }).notNull().default('pending_payment'),
  currency: text('currency').notNull(),
  subtotalMinor: money('subtotal_minor').notNull(),
  discountMinor: money('discount_minor').notNull(),
  totalMinor: money('total_minor').notNull(),
  fulfillment: text('fulfillment', { enum: ['pickup', 'delivery'] }).notNull().default('pickup'),
  deliveryAddress: text('delivery_address'),
  note: text('note'),
  paymentIntentId: uuid('payment_intent_id'),
  cancelledAt: timestamp('cancelled_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('orders_user').on(t.userId), index('orders_business').on(t.businessId)]);

export const orderItems = pgTable('order_items', {
  id: id(),
  orderId: uuid('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
  productId: uuid('product_id').notNull().references(() => products.id),
  name: text('name').notNull(),
  unitPriceMinor: money('unit_price_minor').notNull(),
  quantity: integer('quantity').notNull(),
  discountMinor: money('discount_minor').notNull(),
  lineTotalMinor: money('line_total_minor').notNull(),
});

/* ───────────────────────────── Payments ───────────────────────────── */

export const paymentProviders = pgTable('payment_providers', {
  code: text('code').primaryKey(), // sandbox, evc_plus, edahab, sahal, zaad, mpesa, airtel_money, card, bank_transfer, bnpl
  name: text('name').notNull(),
  countryCode: text('country_code'), // null = all
  enabled: boolean('enabled').notNull().default(false),
  mode: text('mode', { enum: ['sandbox', 'live'] }).notNull().default('sandbox'),
  feeBps: integer('fee_bps').notNull().default(0),
  notes: text('notes'),
});

export type IntentKind = 'order' | 'qr' | 'hotel' | 'appointment' | 'service' | 'subscription' | 'advertising' | 'bnpl_repayment';
export type IntentStatus = 'awaiting_business' | 'awaiting_member' | 'pending_provider' | 'succeeded' | 'failed' | 'expired' | 'cancelled' | 'refunded' | 'partially_refunded';

export const paymentIntents = pgTable('payment_intents', {
  id: id(),
  reference: text('reference').notNull().unique(),
  kind: text('kind').$type<IntentKind>().notNull(),
  source: text('source', { enum: ['online', 'qr_static', 'qr_dynamic', 'internal'] }).notNull(),
  status: text('status').$type<IntentStatus>().notNull(),
  payerUserId: uuid('payer_user_id').references(() => users.id),
  businessId: uuid('business_id').references(() => businesses.id),
  currency: text('currency').notNull().references(() => currencies.code),
  originalMinor: money('original_minor').notNull(),
  discountMinor: money('discount_minor').notNull().default(0),
  finalMinor: money('final_minor').notNull(),
  discountBps: integer('discount_bps').notNull().default(0),
  discountRuleIds: jsonb('discount_rule_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  membershipLevel: text('membership_level'),
  fxRate: numeric('fx_rate', { precision: 24, scale: 12 }),
  amountUsdMinor: money('amount_usd_minor'),
  commissionBps: integer('commission_bps').notNull().default(0),
  commissionMinor: money('commission_minor').notNull().default(0),
  feeMinor: money('fee_minor').notNull().default(0),
  refundedMinor: money('refunded_minor').notNull().default(0),
  provider: text('provider'),
  method: text('method'),
  providerRef: text('provider_ref'),
  idempotencyKey: text('idempotency_key').unique(),
  orderId: uuid('order_id'),
  reservationId: uuid('reservation_id'),
  appointmentId: uuid('appointment_id'),
  subscriptionId: uuid('subscription_id'),
  campaignId: uuid('campaign_id'),
  bnplAccountId: uuid('bnpl_account_id'),
  settlementId: uuid('settlement_id'),
  description: text('description'),
  failureReason: text('failure_reason'),
  createdBy: uuid('created_by').references(() => users.id),
  businessConfirmedBy: uuid('business_confirmed_by').references(() => users.id),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  index('pi_payer').on(t.payerUserId, t.status),
  index('pi_business').on(t.businessId, t.status),
  index('pi_paid_at').on(t.paidAt),
  check('pi_amounts', sql`${t.finalMinor} >= 0 and ${t.discountMinor} >= 0 and ${t.originalMinor} = ${t.finalMinor} + ${t.discountMinor}`),
]);

export const paymentAttempts = pgTable('payment_attempts', {
  id: id(),
  intentId: uuid('intent_id').notNull().references(() => paymentIntents.id),
  provider: text('provider').notNull(),
  method: text('method').notNull(),
  status: text('status', { enum: ['initiated', 'pending', 'succeeded', 'failed'] }).notNull(),
  providerRef: text('provider_ref'),
  request: jsonb('request'),
  response: jsonb('response'),
  createdAt: createdAt(),
}, (t) => [index('payment_attempts_intent').on(t.intentId)]);

export const paymentCallbacks = pgTable('payment_callbacks', {
  id: id(),
  provider: text('provider').notNull(),
  providerEventId: text('provider_event_id').notNull(),
  intentId: uuid('intent_id'),
  signatureValid: boolean('signature_valid').notNull(),
  payload: jsonb('payload').notNull(),
  result: text('result'),
  receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
}, (t) => [uniqueIndex('payment_callbacks_event').on(t.provider, t.providerEventId)]);

export const receipts = pgTable('receipts', {
  id: id(),
  receiptNumber: text('receipt_number').notNull().unique(),
  intentId: uuid('intent_id').notNull().unique().references(() => paymentIntents.id),
  userId: uuid('user_id').references(() => users.id),
  businessId: uuid('business_id').references(() => businesses.id),
  data: jsonb('data').notNull(),
  createdAt: createdAt(),
});

export const refunds = pgTable('refunds', {
  id: id(),
  intentId: uuid('intent_id').notNull().references(() => paymentIntents.id),
  amountMinor: money('amount_minor').notNull(),
  reason: text('reason').notNull(),
  status: text('status', { enum: ['requested', 'processed', 'rejected'] }).notNull().default('requested'),
  requestedBy: uuid('requested_by').references(() => users.id),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  createdAt: createdAt(),
});

/* ───────────────────────────── Double-entry ledger ───────────────────────────── */

export const ledgerAccounts = pgTable('ledger_accounts', {
  id: id(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  type: text('type', { enum: ['asset', 'liability', 'revenue', 'expense', 'equity'] }).notNull(),
  currency: text('currency').notNull().references(() => currencies.code),
  businessId: uuid('business_id').references(() => businesses.id),
  createdAt: createdAt(),
});

export const journalEntries = pgTable('journal_entries', {
  id: id(),
  memo: text('memo').notNull(),
  refType: text('ref_type').notNull(),
  refId: uuid('ref_id'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: createdAt(),
}, (t) => [index('journal_ref').on(t.refType, t.refId)]);

export const ledgerLines = pgTable('ledger_lines', {
  id: id(),
  entryId: uuid('entry_id').notNull().references(() => journalEntries.id),
  accountId: uuid('account_id').notNull().references(() => ledgerAccounts.id),
  debitMinor: money('debit_minor').notNull().default(0),
  creditMinor: money('credit_minor').notNull().default(0),
  currency: text('currency').notNull(),
  usdMinor: money('usd_minor').notNull().default(0),
  createdAt: createdAt(),
}, (t) => [
  index('ledger_lines_account').on(t.accountId),
  check('ledger_line_sides', sql`${t.debitMinor} >= 0 and ${t.creditMinor} >= 0 and (${t.debitMinor} = 0 or ${t.creditMinor} = 0)`),
]);

/* ───────────────────────────── BNPL (VIP credit) ───────────────────────────── */

export const bnplApplications = pgTable('bnpl_applications', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id),
  status: text('status', { enum: ['submitted', 'approved', 'rejected'] }).notNull().default('submitted'),
  requestedLimitUsdMinor: money('requested_limit_usd_minor').notNull(),
  assessment: jsonb('assessment'),
  riskScore: integer('risk_score'),
  agreementVersion: text('agreement_version').notNull(),
  agreementAcceptedAt: timestamp('agreement_accepted_at', { withTimezone: true }).notNull(),
  decidedBy: uuid('decided_by').references(() => users.id),
  decidedAt: timestamp('decided_at', { withTimezone: true }),
  decisionNote: text('decision_note'),
  createdAt: createdAt(),
});

export const bnplAccounts = pgTable('bnpl_accounts', {
  id: id(),
  userId: uuid('user_id').notNull().unique().references(() => users.id),
  applicationId: uuid('application_id').references(() => bnplApplications.id),
  limitUsdMinor: money('limit_usd_minor').notNull(),
  status: text('status', { enum: ['active', 'suspended', 'defaulted', 'closed'] }).notNull().default('active'),
  agreementVersion: text('agreement_version').notNull(),
  statusReason: text('status_reason'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [check('bnpl_limit_nonneg', sql`${t.limitUsdMinor} >= 0`)]);

export const bnplTransactions = pgTable('bnpl_transactions', {
  id: id(),
  accountId: uuid('account_id').notNull().references(() => bnplAccounts.id),
  type: text('type', { enum: ['purchase', 'repayment', 'adjustment'] }).notNull(),
  amountUsdMinor: money('amount_usd_minor').notNull(),
  repaidUsdMinor: money('repaid_usd_minor').notNull().default(0),
  originalMinor: money('original_minor'),
  currency: text('currency'),
  paymentIntentId: uuid('payment_intent_id'),
  dueDate: date('due_date'),
  status: text('status', { enum: ['open', 'repaid', 'overdue', 'written_off', 'posted'] }).notNull(),
  reminderSentAt: timestamp('reminder_sent_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('bnpl_tx_account').on(t.accountId)]);

/* ───────────────────────────── Hospitals ───────────────────────────── */

export const departments = pgTable('departments', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  active: boolean('active').notNull().default(true),
}, (t) => [uniqueIndex('departments_unique').on(t.businessId, t.name)]);

export const doctors = pgTable('doctors', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  departmentId: uuid('department_id').notNull().references(() => departments.id),
  userId: uuid('user_id').references(() => users.id),
  fullName: text('full_name').notNull(),
  photoFileId: uuid('photo_file_id').references(() => files.id),
  specialty: text('specialty').notNull(),
  qualifications: text('qualifications'),
  experienceYears: integer('experience_years').notNull().default(0),
  consultationFeeMinor: money('consultation_fee_minor').notNull(),
  currency: text('currency').notNull(),
  queuePrefix: text('queue_prefix').notNull(),
  status: text('status', { enum: ['available', 'unavailable', 'on_leave'] }).notNull().default('available'),
  bio: text('bio'),
  createdAt: createdAt(),
}, (t) => [uniqueIndex('doctors_prefix').on(t.businessId, t.queuePrefix)]);

export const doctorSchedules = pgTable('doctor_schedules', {
  id: id(),
  doctorId: uuid('doctor_id').notNull().references(() => doctors.id, { onDelete: 'cascade' }),
  weekday: integer('weekday').notNull(), // 0 = Sunday
  startTime: text('start_time').notNull(), // HH:MM
  endTime: text('end_time').notNull(),
  slotMinutes: integer('slot_minutes').notNull().default(15),
}, (t) => [check('schedule_weekday', sql`${t.weekday} between 0 and 6`)]);

export const appointments = pgTable('appointments', {
  id: id(),
  bookingRef: text('booking_ref').notNull().unique(),
  userId: uuid('user_id').notNull().references(() => users.id),
  businessId: uuid('business_id').notNull().references(() => businesses.id),
  doctorId: uuid('doctor_id').notNull().references(() => doctors.id),
  departmentId: uuid('department_id').notNull().references(() => departments.id),
  appointmentDate: date('appointment_date').notNull(),
  slotTime: text('slot_time').notNull(),
  status: text('status', {
    enum: ['confirmed', 'arrived', 'in_consultation', 'completed', 'no_show', 'cancelled'],
  }).notNull().default('confirmed'),
  feeMinor: money('fee_minor').notNull(),
  discountMinor: money('discount_minor').notNull().default(0),
  currency: text('currency').notNull(),
  queueTicketId: uuid('queue_ticket_id'),
  notes: text('notes'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [
  uniqueIndex('appointments_slot_unique').on(t.doctorId, t.appointmentDate, t.slotTime).where(sql`status <> 'cancelled'`),
  index('appointments_user').on(t.userId),
]);

export const queueCounters = pgTable('queue_counters', {
  doctorId: uuid('doctor_id').notNull().references(() => doctors.id, { onDelete: 'cascade' }),
  sessionDate: date('session_date').notNull(),
  lastNumber: integer('last_number').notNull().default(0),
}, (t) => [primaryKey({ columns: [t.doctorId, t.sessionDate] })]);

export const queueTickets = pgTable('queue_tickets', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id),
  doctorId: uuid('doctor_id').notNull().references(() => doctors.id),
  sessionDate: date('session_date').notNull(),
  number: integer('number').notNull(),
  code: text('code').notNull(),
  appointmentId: uuid('appointment_id'),
  userId: uuid('user_id').references(() => users.id),
  walkInName: text('walk_in_name'),
  status: text('status', {
    enum: ['waiting', 'arrived', 'called', 'in_consultation', 'completed', 'no_show', 'cancelled'],
  }).notNull().default('waiting'),
  calledAt: timestamp('called_at', { withTimezone: true }),
  completedAt: timestamp('completed_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [
  uniqueIndex('queue_ticket_number').on(t.doctorId, t.sessionDate, t.number),
  index('queue_business_date').on(t.businessId, t.sessionDate),
]);

export const queueEvents = pgTable('queue_events', {
  id: id(),
  ticketId: uuid('ticket_id').notNull().references(() => queueTickets.id, { onDelete: 'cascade' }),
  event: text('event').notNull(),
  actorId: uuid('actor_id').references(() => users.id),
  createdAt: createdAt(),
});

/* ───────────────────────────── Hotels ───────────────────────────── */

export const roomTypes = pgTable('room_types', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  description: text('description'),
  priceMinor: money('price_minor').notNull(), // per night
  currency: text('currency').notNull(),
  capacity: integer('capacity').notNull().default(2),
  facilities: jsonb('facilities').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  imageFileIds: jsonb('image_file_ids').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  status: text('status', { enum: ['active', 'inactive'] }).notNull().default('active'),
  createdAt: createdAt(),
});

export const rooms = pgTable('rooms', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  roomTypeId: uuid('room_type_id').notNull().references(() => roomTypes.id, { onDelete: 'cascade' }),
  number: text('number').notNull(),
  status: text('status', { enum: ['available', 'maintenance'] }).notNull().default('available'),
}, (t) => [uniqueIndex('rooms_number').on(t.businessId, t.number)]);

export const reservations = pgTable('reservations', {
  id: id(),
  bookingRef: text('booking_ref').notNull().unique(),
  userId: uuid('user_id').notNull().references(() => users.id),
  businessId: uuid('business_id').notNull().references(() => businesses.id),
  roomTypeId: uuid('room_type_id').notNull().references(() => roomTypes.id),
  roomId: uuid('room_id').notNull().references(() => rooms.id),
  checkIn: date('check_in').notNull(),
  checkOut: date('check_out').notNull(),
  nights: integer('nights').notNull(),
  guests: integer('guests').notNull().default(1),
  status: text('status', { enum: ['pending', 'confirmed', 'checked_in', 'checked_out', 'cancelled'] }).notNull().default('pending'),
  priceMinor: money('price_minor').notNull(),
  discountMinor: money('discount_minor').notNull().default(0),
  totalMinor: money('total_minor').notNull(),
  currency: text('currency').notNull(),
  vipPrivileges: text('vip_privileges'),
  paymentIntentId: uuid('payment_intent_id'),
  guestName: text('guest_name').notNull(),
  guestPhone: text('guest_phone'),
  specialRequests: text('special_requests'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [check('reservation_dates', sql`${t.checkOut} > ${t.checkIn}`), index('reservations_business').on(t.businessId)]);

/* ───────────────────────────── Revenue: commissions, subscriptions, advertising, settlements ───────────────────────────── */

export const commissionRules = pgTable('commission_rules', {
  id: id(),
  name: text('name').notNull(),
  countryId: uuid('country_id').references(() => countries.id),
  cityId: uuid('city_id').references(() => cities.id),
  categoryId: uuid('category_id').references(() => categories.id),
  businessId: uuid('business_id').references(() => businesses.id),
  transactionKind: text('transaction_kind'),
  rateBps: integer('rate_bps').notNull(),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
}, (t) => [check('commission_bps_range', sql`${t.rateBps} between 0 and 5000`)]);

export const subscriptionPlans = pgTable('subscription_plans', {
  id: id(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  prices: jsonb('prices').$type<Record<string, number>>().notNull(), // currency -> minor per month
  maxProducts: integer('max_products'), // null = unlimited
  maxStaff: integer('max_staff').notNull(),
  features: jsonb('features').$type<string[]>().notNull().default(sql`'[]'::jsonb`),
  active: boolean('active').notNull().default(true),
  sort: integer('sort').notNull().default(0),
});

export const businessSubscriptions = pgTable('business_subscriptions', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  planId: uuid('plan_id').notNull().references(() => subscriptionPlans.id),
  status: text('status', { enum: ['pending_payment', 'active', 'expired', 'cancelled'] }).notNull(),
  priceMinor: money('price_minor').notNull(),
  currency: text('currency').notNull(),
  periodStart: timestamp('period_start', { withTimezone: true }),
  periodEnd: timestamp('period_end', { withTimezone: true }),
  paymentIntentId: uuid('payment_intent_id'),
  createdAt: createdAt(),
}, (t) => [index('business_subscriptions_business').on(t.businessId)]);

export const adPackages = pgTable('ad_packages', {
  id: id(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  placement: text('placement', {
    enum: ['homepage_featured', 'featured_product', 'sponsored_category', 'city_promotion', 'vip_offer', 'seasonal_campaign', 'featured_hotel', 'featured_hospital'],
  }).notNull(),
  durationDays: integer('duration_days').notNull(),
  prices: jsonb('prices').$type<Record<string, number>>().notNull(),
  description: text('description'),
  active: boolean('active').notNull().default(true),
});

export const adCampaigns = pgTable('ad_campaigns', {
  id: id(),
  businessId: uuid('business_id').notNull().references(() => businesses.id, { onDelete: 'cascade' }),
  packageId: uuid('package_id').notNull().references(() => adPackages.id),
  title: text('title').notNull(),
  body: text('body'),
  productId: uuid('product_id').references(() => products.id),
  cityId: uuid('city_id').references(() => cities.id),
  imageFileId: uuid('image_file_id').references(() => files.id),
  startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
  endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
  status: text('status', { enum: ['pending_payment', 'pending_approval', 'approved', 'rejected', 'ended'] }).notNull(),
  priceMinor: money('price_minor').notNull(),
  currency: text('currency').notNull(),
  paymentIntentId: uuid('payment_intent_id'),
  reviewedBy: uuid('reviewed_by').references(() => users.id),
  reviewNote: text('review_note'),
  createdAt: createdAt(),
});

export const settlements = pgTable('settlements', {
  id: id(),
  settlementNumber: text('settlement_number').notNull().unique(),
  businessId: uuid('business_id').notNull().references(() => businesses.id),
  currency: text('currency').notNull(),
  periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
  periodEnd: timestamp('period_end', { withTimezone: true }).notNull(),
  transactionCount: integer('transaction_count').notNull(),
  grossMinor: money('gross_minor').notNull(),
  commissionMinor: money('commission_minor').notNull(),
  feeMinor: money('fee_minor').notNull(),
  refundMinor: money('refund_minor').notNull(),
  netMinor: money('net_minor').notNull(),
  status: text('status', { enum: ['draft', 'approved', 'paid', 'cancelled'] }).notNull().default('draft'),
  approvedBy: uuid('approved_by').references(() => users.id),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  paidAt: timestamp('paid_at', { withTimezone: true }),
  payoutReference: text('payout_reference'),
  payoutMethod: text('payout_method'),
  createdBy: uuid('created_by').references(() => users.id),
  createdAt: createdAt(),
});

/* ───────────────────────────── Notifications, support, audit, settings ───────────────────────────── */

export const notifications = pgTable('notifications', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  type: text('type').notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  link: text('link'),
  data: jsonb('data'),
  readAt: timestamp('read_at', { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index('notifications_user').on(t.userId, t.createdAt)]);

export const notificationDeliveries = pgTable('notification_deliveries', {
  id: id(),
  notificationId: uuid('notification_id').references(() => notifications.id, { onDelete: 'cascade' }),
  channel: text('channel', { enum: ['email', 'sms'] }).notNull(),
  recipient: text('recipient').notNull(),
  status: text('status', { enum: ['sent', 'failed', 'skipped'] }).notNull(),
  provider: text('provider').notNull(),
  error: text('error'),
  createdAt: createdAt(),
});

export const supportTickets = pgTable('support_tickets', {
  id: id(),
  ticketNumber: text('ticket_number').notNull().unique(),
  userId: uuid('user_id').notNull().references(() => users.id),
  businessId: uuid('business_id').references(() => businesses.id),
  subject: text('subject').notNull(),
  category: text('category').notNull(),
  priority: text('priority', { enum: ['low', 'normal', 'high', 'urgent'] }).notNull().default('normal'),
  status: text('status', { enum: ['open', 'in_progress', 'waiting_customer', 'resolved', 'closed'] }).notNull().default('open'),
  assignedTo: uuid('assigned_to').references(() => users.id),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

export const supportMessages = pgTable('support_messages', {
  id: id(),
  ticketId: uuid('ticket_id').notNull().references(() => supportTickets.id, { onDelete: 'cascade' }),
  authorId: uuid('author_id').notNull().references(() => users.id),
  body: text('body').notNull(),
  internal: boolean('internal').notNull().default(false),
  fileId: uuid('file_id').references(() => files.id),
  createdAt: createdAt(),
});

export const systemSettings = pgTable('system_settings', {
  key: text('key').primaryKey(),
  value: jsonb('value').notNull(),
  updatedBy: uuid('updated_by').references(() => users.id),
  updatedAt: updatedAt(),
});

export const auditLogs = pgTable('audit_logs', {
  id: serial('id').primaryKey(),
  actorId: uuid('actor_id').references(() => users.id),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  ip: text('ip'),
  data: jsonb('data'),
  createdAt: createdAt(),
}, (t) => [index('audit_entity').on(t.entityType, t.entityId), index('audit_created').on(t.createdAt)]);

/** Enquiries submitted from the public website (contact form, partnership and business/hospital/hotel interest). */
export const publicInquiries = pgTable('public_inquiries', {
  id: id(),
  reference: text('reference').notNull().unique(),
  kind: text('kind', { enum: ['contact', 'partnership', 'business', 'hospital', 'hotel'] }).notNull(),
  name: text('name').notNull(),
  email: text('email').notNull(),
  phone: text('phone'),
  organisation: text('organisation'),
  cityId: uuid('city_id').references(() => cities.id),
  topic: text('topic').notNull(),
  message: text('message').notNull(),
  userId: uuid('user_id').references(() => users.id),
  status: text('status', { enum: ['new', 'in_progress', 'closed'] }).notNull().default('new'),
  assignedTo: uuid('assigned_to').references(() => users.id),
  staffNote: text('staff_note'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
}, (t) => [index('public_inquiries_status').on(t.status, t.createdAt)]);
