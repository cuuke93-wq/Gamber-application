# GAMBER administrator guide

Sign in with an administrator account. The menu shows only the areas your role's permissions allow. Every decision and every view of decrypted personal data is recorded in **Audit logs**. Enable two-factor authentication in **Profile & settings**.

## Roles
| Role | Can |
|---|---|
| Super Administrator | Everything |
| Financial Administrator | Payments, refunds, BNPL, revenue, commissions, settlements, subscriptions, exchange rates |
| Verification Officer | Member and business verification (including decrypted documents), VIP decisions |
| Customer Support Agent | Support tickets, payment look-ups |

Create custom roles and administrator accounts in **Roles & admins**.

## Daily work
- **Dashboard**: platform totals and an action queue of everything waiting for a decision.
- **Member verification**: open a pending application, check identity documents, employment and guarantor, then Approve, Request info (with a note) or Reject (with a reason). You cannot review your own application. Suspend/reactivate members and change membership level with a reason.
- **Business verification**: start review, check licences and owner ID, verify the payout account, then approve/request info/reject. Approval requires the registration certificate, licence and owner ID.
- **VIP management**: with the *manual* policy, approve or reject members who reached the monthly threshold.
- **Payments & QR**: search transactions, open any payment to see attempts, verified provider callbacks and ledger lines; approve refunds; run the daily **Reconciliation**; review **Suspicious** activity (forged/tampered callbacks, repeated wrong PINs, high-velocity payers); see which **Providers** are integrated.
- **BNPL**: review applications with their risk score and factors, set the limit, approve or reject; suspend, mark defaulted, close accounts or change limits; monitor outstanding, overdue and repayments.
- **Settlements**: Generate settlements → a *different* administrator approves (Super Administrators may self-approve; every approval is audited) → record the payout reference. The net amount always equals the business's ledger balance.
- **Revenue**: commission, subscription and advertising income by month, country, city, category and business. Customer sales and BNPL balances are shown separately and are not revenue.
- **Advertising**: approve or reject paid ads (rejection refunds the business).
- **Support**: tickets sorted by priority; reply, add internal notes, change status.
- **Website enquiries**: messages from the public Contact, Partner, Hospital and Hotel registration pages. Open one to see the details, add an internal note, mark it in progress or close it. Reply by email or phone; the reference (INQ-…) is what the sender was given.
- **Hospitals & queues / Hotels**: live operational monitoring.

## Configuration
- **Discounts**: rules by country, city, category, business, product, level (Standard/VIP/any) or promotion, with min spend, dates and product exclusions. The most specific matching rule wins. Rules with usage are suspended rather than deleted.
- **Commissions**: global default plus overrides by country, city, category, business or transaction type.
- **Subscriptions**: plan prices in USD/SOS/KES and limits.
- **Countries & cities**: add cities/districts; set **payments mode** and **BNPL mode** per country. Live modes are blocked unless the deployment allows live financial services (and, for BNPL, a licence reference is recorded).
- **Currencies & FX**: publish new rates (1 USD = x SOS/KES). Past transactions keep the rate recorded at payment time.
- **System settings**: VIP threshold, approval and validity policy; discount stacking; default commission; payment window; BNPL limits, repayment period, suspension threshold and agreement version; data-retention period (stored for the retention policy; an automated purge job is not implemented yet); run background jobs manually.
- **Notifications**: broadcast to members or businesses (optionally by city, SMS/email).
- **Reports**: transaction, city, currency, savings, member and business reports with CSV export.
