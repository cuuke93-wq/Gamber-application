# GAMBER security assessment — OWASP Top 10 / ASVS 4.0 / MASVS 2

**Date:** 2 December 2026 · **Scope:** `apps/api` (NestJS REST API), `apps/web` (Next.js web app / installable PWA), PostgreSQL schema and deployment configuration · **Method:** dependency audit, secret scan, code review against OWASP ASVS L2 and MASVS, automated black-box probes (`scripts/security-probe.sh`), end-to-end tests, browser walkthrough.

> This is an internal engineering assessment, not a certified penetration test. An independent penetration test is still required before handling real money or personal data (see DEPLOYMENT.md checklist).

## Summary

| Severity | Found | Fixed | Accepted / deployment control |
|---|---|---|---|
| High | 1 | 1 | 0 |
| Medium | 4 | 3 | 1 |
| Low | 7 | 4 | 3 |
| Informational | 4 | 0 | 4 |

## Findings

| ID | Severity | Category | Finding | Status |
|---|---|---|---|---|
| G-01 | **High** | A05 Misconfiguration / ASVS V14.1 | `NODE_ENV` defaulted to `development`. A server started without it would return OTP codes in API responses (verification and password-reset bypass) and enable the sandbox "approve payment" endpoint (free purchases). | **Fixed** — defaults to `production`; compose file sets it explicitly. |
| G-02 | Medium | A01 Broken access control / ASVS V4.2 | `GET /api/businesses/:id/queue/stream` (staff SSE) only required a session: any member could subscribe to any hospital's live queue summary (doctor names, ticket codes; no patient data). | **Fixed** — authorised before the stream opens; regression test added. |
| G-03 | Medium | A07 / ASVS V2.2, V11.1 | Express trusted one proxy hop unconditionally, so a client could spoof `X-Forwarded-For` and reset the IP rate limiter. | **Fixed** for direct API access (`TRUST_PROXY`, default `loopback`; verified 429 from an external address). Through the Next.js server, the client's header is passed on unchanged, so production **must** run behind a reverse proxy that appends the real IP (nginx `$proxy_add_x_forwarded_for`, Caddy, cloud LB) — already required in DEPLOYMENT.md. Per-account lockout (5 failures → 15 min) caps password guessing regardless. |
| G-04 | Medium | A05 / ASVS V14.4 | Web app sent no Content-Security-Policy or HSTS. | **Fixed** — CSP (`default-src 'self'`, `frame-ancestors 'none'`, `object-src 'none'`, restricted frames/connect), COOP, HSTS in production. |
| G-05 | Medium | A06 Vulnerable components | `next@15.5.29` bundles `postcss` < 8.5.10 (GHSA-qx2v-qp2m-jg93 and related). PostCSS only processes the app's own CSS at build time; no user input reaches it. | **Accepted** until upgrade to Next 16 (breaking change). Track in dependency updates. |
| G-06 | Low | ASVS V3.3 | Changing the password or disabling 2FA did not sign out other sessions. | **Fixed** — other sessions revoked; test added. (Password reset already revoked all.) |
| G-07 | Low | ASVS V3.3 | Administrator sessions lasted 7 days. | **Fixed** — 12 hours for administrators. |
| G-08 | Low | ASVS V3.4 | Session cookie lacked `__Host-` prefix. | **Fixed** — `__Host-gamber_session` in production (HttpOnly, Secure, SameSite=Lax, Path=/). |
| G-09 | Low | ASVS V12.5 | Private PDF documents were served inline. | **Fixed** — PDFs download as attachments; all private files carry `Content-Security-Policy: sandbox`, `nosniff`, `no-store`. |
| G-10 | Low | A04 / robustness | Invalid dates on the revenue report caused HTTP 500. | **Fixed** — returns 400. |
| G-11 | Low | ASVS V2.2 / account enumeration | Registration reveals that an email/phone already exists (needed for usable sign-up). Login and password reset do not enumerate. | **Accepted** — rate-limited (10/min/IP). |
| G-12 | Low | ASVS V2.8 | 2FA (TOTP) is optional for administrators. | **Accepted as policy item** — enforce organisationally before launch (DEPLOYMENT.md checklist); can be made mandatory in code. |
| G-13 | Low | Privacy / MASVS-PRIVACY | Public product images keep their original metadata (EXIF, possibly GPS). | **Accepted** — recommend re-encoding images on upload. |
| G-14 | Info | ASVS V2.4 | scrypt N=2¹⁴, r=8 (OWASP suggests N=2¹⁷ for scrypt). | Consider raising cost after load testing. |
| G-15 | Info | ASVS V6.2 | No built-in encryption-key rotation (ciphertexts are versioned `v1.` to allow it). | Plan before launch. |
| G-16 | Info | ASVS V2.8 | A TOTP code can be reused within its 30-second window. | Store last-used counter if required. |
| G-17 | Info | CSP | `script-src` allows `'unsafe-inline'` (Next.js bootstrap scripts). | Move to nonce-based CSP when practical. |

## Verified controls (probe results)

| Test | Result |
|---|---|
| SQL injection in search/filter parameters (`' OR 1=1--`, `UNION`, `DROP`) | Blocked — parameterised queries; malformed numeric params → 400 |
| Missing / forged session cookie or bearer token | 401 |
| Cookie-authenticated write without `X-Requested-With` (CSRF) | 403 |
| Member calling 6 admin endpoints | 403 on all |
| Another member's order / receipt / payment | 404 / 403 / 403 |
| Member reading a hospital reception queue / staff stream | 403 / 403 (after G-02 fix) |
| Cashier reading another business's transactions | 403 |
| Owner sending `status` / `ownerId` in a profile update (mass assignment) | Ignored |
| Client-supplied `discountMinor` / `priceMinor`, negative quantity | Ignored / 400 |
| Paying someone else's payment request | 403 |
| Forged payment-provider callback signature | 403; replayed signed callback ignored; tampered amount → payment failed and flagged |
| Path traversal on file endpoints | 404 |
| Login brute force | 429 after 10/min/IP; account lock after 5 failures |
| Session cookie | HttpOnly, SameSite=Lax; Secure + `__Host-` in production |
| Secrets in git history | None |

## OWASP Top 10 (2021) coverage

| Risk | Controls in GAMBER |
|---|---|
| A01 Broken access control | Global auth guard; platform permissions on every admin route; business-scoped permission check per handler; ownership filters on member data; IDOR probes above |
| A02 Cryptographic failures | AES-256-GCM for PII and documents; HMAC-signed QR/cards/ID hashes; scrypt passwords and PINs; TLS + HSTS; no card data stored |
| A03 Injection | Drizzle parameterised SQL; zod validation on every input; React output escaping; only server-generated SVG rendered as HTML |
| A04 Insecure design | Server-side pricing/discounts; payment success only from verified callbacks; single-use intents + idempotency; DB-enforced ledger balance, unique slots, no double booking; four-eyes settlements |
| A05 Security misconfiguration | Secure-by-default env, helmet, CSP/HSTS, fail-fast config validation, generic error responses |
| A06 Vulnerable components | `npm audit` in review; G-05 tracked |
| A07 Identification & authentication | Lockout, rate limits, OTP verification, TOTP, PIN for payments, session revocation, short admin sessions |
| A08 Software & data integrity | Signed callbacks, append-only ledger/audit/FX tables (DB triggers), CI tests |
| A09 Logging & monitoring | Audit log of all critical actions, document-access log, suspicious-payment views, reconciliation report |
| A10 SSRF | API makes no requests to user-supplied URLs |

## MASVS 2 mapping

GAMBER currently ships as a responsive web app installable as a PWA; **there is no native Android/iOS app yet**, so MASVS-RESILIENCE (anti-tampering, root/jailbreak detection, obfuscation) and native platform-interaction controls are **not applicable** and must be assessed when native apps are built. Applicable controls:

| MASVS group | Status |
|---|---|
| MASVS-STORAGE | ✅ No tokens, personal or payment data in `localStorage`/IndexedDB (only the theme preference). Session token is an HttpOnly cookie, not readable by JavaScript. Receipts and documents are fetched on demand with `no-store` for private files. No service-worker caching of API data. |
| MASVS-CRYPTO | ✅ All cryptography is server-side with standard primitives (AES-256-GCM, HMAC-SHA256, scrypt, CSPRNG); no keys in client code. |
| MASVS-AUTH | ✅ Server-side session validation, PIN step-up for payments, optional TOTP, lockout, logout revokes session. ⚠ G-12 (admin 2FA policy). |
| MASVS-NETWORK | ✅ HTTPS required in production (HSTS, Secure cookies); same-origin API via proxy; strict CORS. Certificate pinning is not applicable to web apps. |
| MASVS-PLATFORM | ✅ Camera used only for QR scanning, with `Permissions-Policy: camera=(self)`, geolocation on request, microphone/payment denied; no WebView bridges; `frame-ancestors 'none'` prevents clickjacking; deep links validated server-side (signed QR payloads). |
| MASVS-CODE | ✅ Inputs validated server-side; dependencies audited (G-05); no dynamic code evaluation in production CSP. |
| MASVS-RESILIENCE | N/A for web; required for future native apps. |
| MASVS-PRIVACY | ✅ Data minimisation (businesses see member numbers only; public queue screens show codes only); encrypted PII; access logging; draft privacy policy. ⚠ G-13; retention purge job not yet implemented. |

## Public demo mode (`PUBLIC_DEMO=true`)

Used for the online test site. It keeps every production protection (HTTPS-only `__Host-` cookies, HSTS, CSP, short admin sessions, no default super-admin password) but enables the simulated payment provider, demo accounts with published passwords, and on-screen phone/email verification codes. Password-reset codes are never displayed in production mode. The API refuses to start if `PUBLIC_DEMO` and `ALLOW_LIVE_FINANCIAL_SERVICES` are both enabled. A banner on every page marks the environment. Treat all data on a demo site as public.

## Re-running the assessment

```bash
npm audit
```

```bash
scripts/security-probe.sh                 # against a running stack with fresh demo data
```

```bash
npm test                                  # includes security regression tests
```

Run the probe script from a non-loopback address (or behind the production proxy) to test rate-limit and IP-spoofing behaviour realistically; from `localhost` the client itself is a trusted proxy address.
