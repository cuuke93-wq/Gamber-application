# Deployment guide

## 1. Configuration

Copy `apps/api/.env.example` to `apps/api/.env` and set every value. Generate each key with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
```

| Variable | Notes |
|---|---|
| `DATA_ENCRYPTION_KEY` | Encrypts PII fields and private documents. **Back it up securely — losing it makes encrypted data unrecoverable.** Store in a secrets manager, never in git. |
| `HMAC_SECRET` | Signs QR codes and cards. Rotating it invalidates printed QR codes and cards (businesses can reissue QR codes). |
| `SANDBOX_CALLBACK_SECRET` | Only used by the sandbox provider. |
| `NODE_ENV=production` | Disables the sandbox provider, demo data loading, and development verification codes. |
| `PAYMENT_MODE`, `ALLOW_LIVE_FINANCIAL_SERVICES` | Keep `ALLOW_LIVE_FINANCIAL_SERVICES=false` until provider agreements and licences are in place. |
| `WEB_ORIGIN` | The public web URL (CORS). |

Web app: `API_URL` (internal URL of the API, used by the Next.js proxy).

## 2. Database

PostgreSQL 14+ with `btree_gist` available. Migrations run automatically when the API container starts (`src/db/migrate.ts`). Load reference data and create the first super administrator once:

```bash
SEED_ADMIN_EMAIL=you@yourdomain SEED_ADMIN_PASSWORD='<strong password>' npm run db:seed -w apps/api
```

Never run `db:reset` or `db:seed -- --demo` against production (both refuse when `NODE_ENV=production`).

## 3. Run

Single server: `docker compose up -d --build` (set `POSTGRES_PASSWORD` in a root `.env`). Put a reverse proxy (Caddy, nginx, a cloud load balancer) in front of `web:3000` with TLS, HSTS and HTTP→HTTPS redirect. Do not expose `api` or `db` publicly except `POST /api/payments/callbacks/*`, which the web proxy already forwards.

Scaling: the API is stateless except for local file storage and in-process SSE fan-out. For more than one API instance: move files to a private object store (see INTEGRATIONS.md) and replace the queue event emitter in `hospitals.ts` with Redis pub/sub or PostgreSQL `LISTEN/NOTIFY`. Background jobs already use advisory locks, so running several instances is safe.

## 4. Backup & recovery

- Daily `pg_dump` (or managed-database point-in-time recovery, retention ≥ 30 days) plus encrypted off-site copies.
- Back up the storage volume (documents are already encrypted) and the secrets separately from the database.
- Test a restore quarterly. The ledger balance trigger and append-only tables make tampering detectable after restore.

## 5. Monitoring

- `GET /api/health` for uptime checks.
- Alert on API 5xx rates, payment intents stuck in `pending_provider` (Admin → Payments → Reconciliation), callback anomalies, overdue BNPL, and job failures in logs.
- Review Admin → Audit logs and document-access logs regularly.

## 6. Production readiness checklist

- [ ] Secrets generated and stored in a secrets manager; `.env` not in git.
- [ ] TLS everywhere; cookies are `Secure` automatically in production.
- [ ] First super admin created; 2FA enabled for every administrator.
- [ ] Real exchange rates published (demo rates are samples).
- [ ] Privacy Policy and Terms reviewed by counsel in Somalia and Kenya; data-protection registration done.
- [ ] Payment providers contracted, implemented, certified (INTEGRATIONS.md) before switching any country to live.
- [ ] BNPL left `disabled` until licensed.
- [ ] SMS and email providers configured.
- [ ] Backups and restore test complete; monitoring and alerts configured.
- [ ] Penetration test and load test performed.
