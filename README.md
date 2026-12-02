# GAMBER – Membership Shopping & Services Marketplace

**SHOP • SAVE • ENJOY** — a membership marketplace connecting verified members with verified shops, pharmacies, restaurants, hospitals and hotels in **Garowe, Mogadishu (Somalia) and Nairobi (Kenya)**, with signed QR payments, membership discounts, VIP credit (BNPL), hospital queues and hotel bookings.

| | |
|---|---|
| `apps/api` | NestJS + TypeScript REST API, PostgreSQL (Drizzle ORM), 225 endpoints |
| `apps/web` | Next.js 15 + React 19 + Tailwind v4 web app (responsive, light/dark, PWA manifest) |
| `docs/` | [Architecture & database](docs/ARCHITECTURE.md) · [Security assessment](docs/SECURITY.md) · [API reference](docs/API.md) · [Payment & provider integrations](docs/INTEGRATIONS.md) · [Deployment](docs/DEPLOYMENT.md) · Guides for [administrators](docs/guides/ADMIN.md), [businesses](docs/guides/BUSINESS.md), [members](docs/guides/MEMBER.md) |

> **Regulated services are not live.** Payments run against a clearly marked **sandbox** provider and BNPL is **disabled** (or sandbox in demo data) per country. Real providers (EVC Plus, eDahab, Sahal, ZAAD, M-Pesa, Airtel Money, cards, banks) are registered but inactive until merchant agreements, credentials, certification and legal/regulatory clearance exist. See [INTEGRATIONS.md](docs/INTEGRATIONS.md).

## Quick start (development)

Requirements: Node 20+, PostgreSQL 14+ (with the `btree_gist` extension, bundled with PostgreSQL).

```bash
npm install
```

```bash
cp apps/api/.env.example apps/api/.env   # then fill DATABASE_URL and generate the three keys (command in the file)
```

```bash
npm run db:reset -w apps/api             # migrate + reference data + DEMO data (development only)
```

```bash
npm run dev:api                          # API on http://localhost:4000
```

```bash
npm run dev:web                          # Web on http://localhost:3000 (proxies /api to the API)
```

Or with Docker: `docker compose up --build`. To put a test site online in a few clicks, use the Render Blueprint (`render.yaml`) — see [DEPLOYMENT.md](docs/DEPLOYMENT.md).

### Demo accounts (development data only)

All demo passwords are `Demo#Gamber2026`, payment PIN `2580`. Super admin: `admin@gamber.app` / `Admin#Gamber2026`.

| Role | Email |
|---|---|
| Standard member (Garowe) | amina@demo.gamber.app |
| VIP member (Mogadishu) | hassan@demo.gamber.app |
| Standard member (Nairobi) | wanjiru@demo.gamber.app |
| Member awaiting verification | pending@demo.gamber.app |
| Business owners | owner.garowe@ · owner.mogadishu@ · owner.nairobi@ · hospital@ · hotel@ (all `@demo.gamber.app`) |
| Staff | cashier@ (Nugaal Fresh Market) · reception@ (Garowe General Hospital) |
| Admin roles | finance@ (financial admin) · verify@ (verification officer) · support@ (support agent) |

Demo exchange rates (1 USD = 571 SOS / 129.2 KES) are **samples** — publish real rates in Admin → Currencies & FX before launch.

## Tests

```bash
npm test                                 # API: 30 unit tests (financial rules) + 42 end-to-end workflow tests on an isolated test DB
```

```bash
node apps/web/e2e/walkthrough.mjs        # browser walkthrough of all roles (needs both apps running on fresh demo data)
```

```bash
node apps/web/e2e/website.mjs            # public website: all 20 pages on desktop + phone, links, enquiry form → admin, filters, registration hand-off
```

Run each browser suite against a freshly started API: login is rate-limited (10/min per IP), so running both back to back can trip the limit.

The end-to-end suites cover every acceptance criterion: registration → verification → Standard membership → shopping with server-side discounts → VIP qualification and automatic upgrade → BNPL $50 limit (including concurrent draws) → business registration and approval → products → dynamic and static QR payments → signed callbacks (replay, forgery and amount tampering rejected) → receipts → refunds → hospital booking (concurrent double-booking prevented) → atomic queue numbers → reception and TV display → hotel double-booking prevention → commissions, settlements (ledger-reconciled, four-eyes) and revenue → permission and data-exposure checks.

## What is implemented

- **Public website** (same app, same API): Home, About, How GAMBER works, Membership benefits, Standard membership, VIP membership (with live progress when signed in), Explore businesses (country/city/type/category/search), Marketplace, Hotels, Hospitals & clinics, Business / Hospital / Hotel registration (hands off into the real verified application flow), Become a partner, Contact us, FAQ, Login, Member registration, Privacy Policy, Terms. Contact and partnership forms are stored and triaged under Admin → Website enquiries. Testimonials are clearly labelled demo content.

- **Identity & security**: scrypt password hashing, httpOnly session cookies + CSRF header, account lockout, OTP email/phone verification, optional TOTP 2FA, transaction PIN with lockout, role-based access control (platform roles + per-business staff permissions), rate limiting, Helmet, AES-256-GCM encryption of ID numbers, salaries, guarantor and bank details, encrypted private document storage with access logs, append-only audit log (database-enforced).
- **Members**: 6-step application with document uploads, statuses Draft → Pending Review → Info Required / Approved / Rejected / Suspended, member IDs per city (`GGAR-0001`), signed digital cards (Standard & VIP designs) verifiable by businesses.
- **Membership**: configurable discount engine (country/city/category/business/product/level/promotion, min spend, dates, exclusions, no stacking unless allowed), VIP tracker and $300 monthly qualification in USD equivalent net of refunds, auto/manual approval, permanent/annual/monthly validity.
- **Marketplace**: products, services, service bookings, search/filter/nearby (GPS), business profiles with maps and directions, reviews, cart, orders with atomic stock reservation, cancellations with automatic refunds.
- **Payments**: payment intents, signed static & dynamic QR codes, PIN-authorised payment, idempotency keys, verified provider callbacks with replay and amount checks, sandbox provider, pluggable provider adapters, receipts, refunds, reconciliation, suspicious-activity views, double-entry ledger with DB-enforced balancing.
- **BNPL**: per-country regulatory switch, application + transparent risk assessment + admin decision, row-locked credit draws, FIFO repayments, reminders, overdue marking and suspension, no interest or fees.
- **Hospitals**: departments, doctors, schedules, slot booking with DB-unique slots, atomic per-doctor queue numbers, ticket with QR check-in, reception console (arrive/call/recall/start/complete/no-show/cancel/reschedule, walk-ins), live SSE TV display without patient data, reports.
- **Hotels**: room types, rooms, availability calendar, reservations with a PostgreSQL exclusion constraint against double booking, pay-now or pay-at-hotel, check-in/out, guests, analytics.
- **Revenue**: configurable commissions, Basic/Premium/Enterprise subscriptions priced in USD/SOS/KES, ad packages with approval, ledger-backed settlements with CSV statements, revenue dashboards by stream/country/city/category/business.
- **Administration**: dashboard, verification queues, VIP, discounts, products, categories, payments, BNPL, revenue, commissions, settlements, subscriptions, advertising, hospital and hotel monitoring, support desk, broadcasts, reports with CSV export, countries/cities/districts, currencies and FX history, roles and administrators, audit logs, system settings and background jobs.

## Before launch (not code)

Legal review of the Privacy Policy and Terms (drafts provided) in Somalia and Kenya; data-protection registration (Somalia DPA 2023, Kenya DPA 2019); payment-provider merchant agreements; credit/BNPL licensing; SMS/email provider accounts; production hosting, backups and monitoring as described in [DEPLOYMENT.md](docs/DEPLOYMENT.md).
