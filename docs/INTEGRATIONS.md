# External integrations — status and activation

Nothing in this repository pretends an external integration is live. Each one below states what works now and what is needed to activate it.

## Payment providers (`apps/api/src/modules/gateways.ts`)

| Provider | Countries | Status | Needed to activate |
|---|---|---|---|
| **GAMBER Sandbox** | all | ✅ Working (development/testing only; refuses to run in production) | — |
| EVC Plus (Hormuud, via WaafiPay) | SO | Registered, inactive | WaafiPay merchant account; `WAAFIPAY_MERCHANT_UID`, `WAAFIPAY_API_USER_ID`, `WAAFIPAY_API_KEY` |
| eDahab (Dahabshiil) | SO | Registered, inactive | eDahab merchant API access; `EDAHAB_API_KEY`, `EDAHAB_SECRET` |
| Sahal (Golis) | SO | Registered, inactive | Golis merchant agreement and API documentation |
| ZAAD (Telesom) | SO | Registered, inactive | Telesom authorisation and API documentation |
| M-Pesa (Safaricom Daraja STK Push) | KE | Registered, inactive | Daraja production app, paybill/till; `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE`, `MPESA_PASSKEY`, `MPESA_CALLBACK_URL` |
| Airtel Money | KE | Registered, inactive | Airtel Africa merchant API; `AIRTEL_CLIENT_ID`, `AIRTEL_CLIENT_SECRET` |
| Visa / Mastercard | all | Registered, inactive | PCI-DSS compliant processor (hosted payment page/tokenisation — GAMBER never stores card data) |
| Bank transfer | all | Registered, inactive | Bank partnership and reconciliation feed |

### How a provider adapter is completed

Every adapter implements the same interface (`initiate`, `parseCallback`, `refund`, `configured`, `missingConfig`). To activate one:

1. Sign the merchant agreement and obtain sandbox credentials and the provider's official API documentation.
2. Implement `initiate` (push/STK request), `parseCallback` (verify the provider's signature or token and map statuses) and `refund` in `gateways.ts`, replacing `pendingProvider(...)`.
3. Point the provider's callback URL at `POST /api/payments/callbacks/<code>` (HTTPS, public).
4. Certify in the provider's test environment; run the reconciliation report daily against the provider's settlement file.
5. In production set `ALLOW_LIVE_FINANCIAL_SERVICES=true`, set the country's payments mode to **live** (Admin → Countries & cities) and enable the provider (Admin → Payments → Providers). Each switch is audited.

The rest of the system (intents, PIN, idempotency, callback de-duplication, amount checks, ledger, receipts, refunds, settlements) is provider-independent and already tested with the sandbox.

## BNPL (VIP credit)

Per-country mode: `disabled` (default in production seed) → `sandbox` → `live`. Going live requires a recorded licence/authorisation reference and `ALLOW_LIVE_FINANCIAL_SERVICES=true`. No interest, fees or penalties are implemented. Obtain legal advice on credit/BNPL regulation (Central Bank of Somalia; Central Bank of Kenya Digital Credit Providers regulations) before enabling.

## SMS and email

In-app notifications always work. External delivery uses adapters in `apps/api/src/core/notify.ts`:
- **Email**: set `SMTP_URL` (any SMTP provider). Without it messages are logged and recorded as `skipped`.
- **SMS**: integration point for Africa's Talking, Hormuud or Safaricom bulk SMS. Requires a commercial account; implement `smsAdapter.send` with the chosen provider's API.
- In development, verification codes are returned in API responses because no provider is configured; this is disabled when `NODE_ENV=production`.

## Exchange rates

Manual by default (Admin → Currencies & FX). Rates are append-only. To automate, add a scheduled job that fetches from a licensed source (e.g. Central Bank of Kenya published rates) and inserts a new `exchange_rates` row; set `FX_PROVIDER` accordingly.

## Maps

The web app embeds OpenStreetMap (no key) and links to Google Maps directions. Nearby search is computed in PostgreSQL from stored GPS coordinates. For Google Maps JavaScript embeds, add a restricted browser API key.

## File storage

Local encrypted storage (`STORAGE_DIR`) by default. For multi-server production, replace `core/files.ts` read/write with a private S3/GCS bucket (keep application-level encryption and the authorised download endpoint).
