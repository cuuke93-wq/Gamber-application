# Deployment guide

## Quickest: put a public TEST site online with Render (recommended)

The repository contains a Render Blueprint (`render.yaml`) and an all-in-one `Dockerfile`: one service runs the website and the API together (the website proxies `/api` to the API inside the container), plus a managed PostgreSQL database.

1. Create a free account at **render.com** and connect your GitHub account (grant access to the `gamber-application` repository).
2. In Render: **New → Blueprint** → choose the repository and the branch that contains `render.yaml`.
3. Render shows two values to fill in:
   - `SEED_ADMIN_EMAIL` – your super-administrator email;
   - `SEED_ADMIN_PASSWORD` – a strong password only you know.
   The three encryption/signing secrets are generated automatically (and must never be changed afterwards, or encrypted data becomes unreadable).
4. Click **Apply**. The first build takes about 10 minutes. On every start the service applies migrations, loads reference data and (once) the demo data, then serves the site at `https://gamber-XXXX.onrender.com`.
5. Open the address on your phone or computer and use the browser's **Install app** option: the installed GAMBER app uses the same live site and data.

The Blueprint deploys a **public demo** (`PUBLIC_DEMO=true`): a banner on every page, simulated sandbox payments, demo accounts (password `Demo#Gamber2026`, PIN `2580`) and on-screen phone/email verification codes, because no SMS/email provider is connected. Password-reset codes are never shown. Anyone who knows the demo passwords can use the demo accounts — **do not enter real personal data on the demo site.** Your own super-admin account uses the private password you chose.

Free-plan limits: the service sleeps after ~15 minutes idle (first request then takes ~1 minute), uploaded files are lost on redeploy (no persistent disk), and the free database expires after 30 days. Upgrade the service and database plans and attach a disk at `/app/storage` for anything longer-lived.

**Going live later:** set `PUBLIC_DEMO=false` and `SEED_DEMO=false`, start from a fresh database (no demo accounts), connect SMS/email providers, add your domain, then follow the production checklist below. Live payments additionally need `ALLOW_LIVE_FINANCIAL_SERVICES=true` and contracted providers (INTEGRATIONS.md).

The same image runs on any container host or VPS:

```bash
docker build -t gamber .
```

```bash
docker run -p 3000:3000 -e DATABASE_URL=postgres://... -e DATA_ENCRYPTION_KEY=... -e HMAC_SECRET=... -e SANDBOX_CALLBACK_SECRET=... -e SEED_ADMIN_EMAIL=... -e SEED_ADMIN_PASSWORD=... gamber
```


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
