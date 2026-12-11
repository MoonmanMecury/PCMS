# PCMS

PCMS is a parcel operations workspace for booking, waybills, dispatch manifests, receiving, collection, and cashier reconciliation.

## Run locally

Use Node.js 24 and the npm lockfile.

```sh
npm ci
npm run dev
```

Open http://localhost:3000. Sign in with a seeded staff account. In development, the counter clerk is `grace.mwamba` and the default password is `platinum123` unless `DEMO_USER_PASSWORD` is set. The browser keeps the access token in memory, so refreshing requires signing in again. Parcels and manifests are saved in this browser's local storage. Use synthetic data in the preview.

## Build and verify

```sh
npm run lint
npm run build
npm start
```

The dashboard requires a staff session. To exercise authenticated API routes on a built server, configure independent random values for `JWT_SECRET` and `OTP_PEPPER` with at least 32 bytes each. Set `DEMO_USER_PASSWORD` explicitly to provision the seeded API accounts in a disposable environment. Those accounts share this password. Without both secrets, the production-mode login endpoint returns HTTP 503.

The local API uses process memory when no database URL is configured. Set `PCMS_DATABASE_URL` to persist API records and sessions in PostgreSQL. Billing businesses use server-side parcel records scoped to their organization. The legacy preview workspace also uses browser-local records. The SMS gateway is simulated.
## WhatsApp receipts

During parcel registration, the clerk confirms the sender's phone by selecting the WhatsApp receipt option. The API records payment and issues a PDF with a verification link and QR code. Delivery runs after payment. A delivery retry uses the existing receipt.

Configure `RECEIPT_PUBLIC_ORIGIN` with the publicly reachable HTTPS origin and set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION` and `WHATSAPP_RECEIPT_TEMPLATE` on the server. The approved template needs a document header and a static body. Its language must match `WHATSAPP_TEMPLATE_LANGUAGE` (default `en_US`). Provider acceptance is tracked separately from payment. Handset delivery is unconfirmed.

Receipt verification reads the API payment ledger. Configure PostgreSQL to keep receipt links valid across restarts.


## Usage billing

Businesses accrue one charge per paid parcel collected, including authorized emergency releases. Charges are keyed by business and parcel, and the rate is captured at completion. All sums use integer ngwee. Issued invoices retain their line items and totals. Credits, refunds, extensions and decisions use separate audit records.

- `src/lib/server/billing-ledger.ts` contains usage, invoicing, settlement and enforcement rules.
- `src/app/api/v1/billing/route.ts` provides permission-scoped billing data, decisions, PDF invoices, CSV exports and proof downloads.
- `src/components/views/BillingView.tsx` provides the manager and platform dashboards.
- `netlify/functions/pcms-billing-cycle.mts` runs hourly to issue closed Lusaka periods, post in-app payment reminders and record enforcement transitions. Write requests enforce deadlines independently of the hourly schedule.

### Database setup and rollout

1. On a new database, apply `supabase/migrations/202612090001_pcms_private_state.sql`. An existing deployment with that migration needs no new SQL. The private PostgreSQL snapshot gains optional billing and tenant operations fields as it is written. PostgreSQL serializes writes with an advisory transaction lock so parcel completion and its usage charge commit together.
2. Configure Netlify production Functions with `PCMS_DATABASE_URL`, `JWT_SECRET` and `OTP_PEPPER`. Set `DEMO_USER_PASSWORD` for the initial database bootstrap if the platform administrator does not already exist. Changing this variable does not change a persisted user's password. The platform role is limited to the unassigned `u-admin` system account.
3. Sign in as the platform administrator. Create businesses and their staff in Billing, then enter the Lenco mobile money destination and instructions. Existing unassigned records stay in the legacy workspace. Review the historical data before transferring any existing staff accounts.
4. After deployment, check that health reports `POSTGRES`, verify the scheduled function is published, and smoke-test billing with a dedicated test business. Use test payment references and synthetic proof attachments.

Managers make payments externally. The platform administrator verifies payments and refunds against actual Lenco records before entering them. Lenco API verification and external reminder delivery require provider integrations. Reminders currently appear in the billing dashboard. Payment proofs are limited to 1 MB and stored in the private database snapshot. Monitor snapshot size and write latency as volume grows.

Run the checks on Node.js 22.18 or later.

```sh
npm run build
node --test tests/billing-ledger.test.ts tests/billing.test.ts tests/billing-e2e.test.mjs tests/notification-delivery.test.ts
```

The HTTP suite uses an isolated server with synthetic credentials and a simulated clock. The suite does not modify a live database or contact a payment or messaging provider.

Platform administrators can generate and refresh closed-period drafts in Settings > Billing. Drafts carry no balance. Issuing an invoice snapshots its charge lines and starts the payment window. The scheduler also issues closed periods after downtime. Approved partial and full payments reduce the same outstanding balance. Documented extensions and timely pending payments protect operational access. Opening a dispute alone preserves the existing payment deadline.
