# Architecture

```
Browser / future mobile apps
        │  HTTPS (same-origin /api via Next.js rewrites; mobile uses Bearer tokens)
        ▼
apps/web  (Next.js 15, React 19, Tailwind v4)  ──►  apps/api (NestJS 11, TypeScript)
                                                     │
                                                     ├─ PostgreSQL 16 (Drizzle ORM, SQL migrations)
                                                     ├─ Private file storage (AES-256-GCM encrypted)
                                                     ├─ Payment provider adapters (sandbox + inactive real providers)
                                                     ├─ Notification adapters (in-app, SMTP, SMS)
                                                     └─ In-process scheduler (advisory-locked jobs)
```

The API is the single source of truth for every business rule; the web app is a client of the same REST API a mobile app would use.

## API modules (`apps/api/src/modules`)

| Module | Responsibility |
|---|---|
| `auth` | Registration, login, lockout, sessions, OTP verification, password reset, TOTP 2FA, payment PIN |
| `access` | Business-scoped authorisation (owner/staff permissions) and membership gating |
| `geo` | Countries (with regulated-service switches), cities, districts, currencies, FX rates, categories |
| `members` | Member applications, encrypted identity/employment/guarantor data, verification, cards |
| `businesses` | Business registration, documents, verification, profile, staff, signed QR codes |
| `pricing` | Discount engine service, discount admin, VIP qualification, upgrades, expiry |
| `catalog` | Products, services, bookings, marketplace search/nearby, reviews, cart, orders |
| `payments` + `gateways` | Payment intents, QR flows, provider adapters, callbacks, receipts, refunds, reconciliation |
| `bnpl` | Credit applications, assessment, accounts, draws, repayments, overdue processing |
| `hospitals` | Departments, doctors, schedules, appointments, queue, reception, SSE display |
| `hotels` | Room types, rooms, availability, reservations, guests, analytics |
| `revenue` | Commissions, subscriptions, advertising, settlements, revenue & business analytics |
| `admin` | Dashboard, monitoring, moderation, support desk, reports, jobs |
| `system` | Files, notifications, settings, roles, audit logs, health |

Pure financial rules live in `src/domain/rules.ts` (no I/O) and are unit-tested: discount resolution, commission resolution and split, VIP progress, BNPL summary/limits/FIFO allocation/credit assessment, ledger postings, hotel nights, schedule slots.

## Key design decisions

- **Money** is stored as integer minor units with a currency code; percentages as basis points. No floating-point money.
- **Currency**: each business prices in its configured currency (USD/SOS/KES). Every payment intent stores the FX rate and USD equivalent at creation. Exchange rates are append-only (DB trigger), so history never changes.
- **Discounts are never trusted from clients.** The server recomputes them from the member's verified level and active rules at quote, checkout and QR-claim time.
- **Payment success comes only from a signature-verified provider callback** (or the internal BNPL ledger). Callbacks are de-duplicated by provider event id, matched to the intent's provider reference, and checked for amount/currency. Intents are single-use state machines guarded by row locks and idempotency keys.
- **Double-entry ledger**: every success, refund and payout posts a balanced journal; a deferred constraint trigger rejects unbalanced entries; ledger lines are append-only. Platform revenue is read only from revenue accounts — customer sales and BNPL receivables are never revenue.
- **Settlements** take their net amount from the business-payable ledger balance, so refunds after settlement automatically reduce the next payout. A second administrator must approve.
- **Concurrency**: hospital slots use a partial unique index; queue numbers use an atomic upsert counter; hotel rooms use a GiST exclusion constraint on date ranges; BNPL draws lock the credit account row; stock reservation uses conditional updates.
- **Privacy**: sensitive fields are encrypted at the application layer; ID numbers are also HMAC-hashed for duplicate detection; businesses only see member numbers; public queue screens show ticket codes only.

## Database (PostgreSQL)

Schema: `apps/api/src/db/schema.ts`; migrations: `apps/api/drizzle/`. Main entity groups:

| Group | Tables |
|---|---|
| Geography & currency | `currencies`, `countries`, `cities`, `districts`, `exchange_rates` |
| Identity & RBAC | `users`, `roles`, `permissions`, `role_permissions`, `user_roles`, `sessions`, `verification_codes` |
| Files | `files`, `file_access_logs` |
| Members | `member_profiles`, `member_sensitive` (encrypted), `guarantors` (encrypted), `member_documents`, `memberships`, `membership_history`, `vip_qualifications` |
| Businesses | `categories`, `businesses`, `business_sensitive` (encrypted), `business_documents`, `business_images`, `business_staff`, `qr_codes`, `reviews` |
| Catalogue | `products`, `product_images`, `services`, `service_bookings` |
| Discounts | `discount_rules`, `discount_exclusions`, `discount_usages` |
| Orders | `cart_items`, `orders`, `order_items` |
| Payments | `payment_providers`, `payment_intents`, `payment_attempts`, `payment_callbacks`, `receipts`, `refunds` |
| Ledger | `ledger_accounts`, `journal_entries`, `ledger_lines` |
| BNPL | `bnpl_applications`, `bnpl_accounts`, `bnpl_transactions` |
| Hospitals | `departments`, `doctors`, `doctor_schedules`, `appointments`, `queue_counters`, `queue_tickets`, `queue_events` |
| Hotels | `room_types`, `rooms`, `reservations` |
| Revenue | `commission_rules`, `subscription_plans`, `business_subscriptions`, `ad_packages`, `ad_campaigns`, `settlements` |
| Operations | `notifications`, `notification_deliveries`, `support_tickets`, `support_messages`, `system_settings`, `audit_logs` |

Database-level integrity (migration `0001_integrity_constraints.sql`): hotel double-booking exclusion constraint, balanced-journal constraint trigger, append-only triggers on `ledger_lines`, `audit_logs` and `exchange_rates`.

## Web app (`apps/web`)

Route groups: public site (`/`, `/market`, `/businesses`, `/hospitals`, `/hotels`, `/membership{,/standard,/vip}`, `/hospital-registration`, `/hotel-registration`, `/partners`, `/contact`, info pages in `app/[page]`; shared blocks in `components/marketing.tsx`), `/member/*`, `/business/[id]/*` (with hospital and hotel sections shown by business type and staff permission), `/admin/*` (menu filtered by permission), `/display/[token]` (TV queue screen), shared `/notifications`, `/settings`, `/support`, `/receipts/[number]`. Brand tokens (Hide Brown, Acacia, Grain, Chalk, Ink; Space Grotesk + Inter) are in `app/globals.css`; logo and cards in `components/brand.tsx`.

### Mapping of required pages

Some required pages are combined for usability: Country/City management → `/admin/geo`; Currency management + Exchange rates → `/admin/fx`; Payment management + QR transactions + refunds + reconciliation → `/admin/payments` tabs; Department + Doctor management + Doctor schedules → `/business/[id]/hospital/doctors`; Reception + Queue management → `/business/[id]/hospital/reception`; Hotel room management + availability → `/hotel/rooms` and `/hotel/availability`; Hotel/Hospital dashboards are the business dashboard for those business types.

## Brand note

The attached brand boards show the wordmark "GAMBAR"; the brief names the product **GAMBER**, so the app uses GAMBER. The brief's navy/gold card colours conflict with the attached brand board; the app follows the attached brand (Standard card in Chalk/Hide Brown, VIP card in Ink→Hide with Acacia gold). Both are one-line changes in `components/brand.tsx` if you decide otherwise.
