# PCMS

PCMS is a parcel operations workspace for booking, waybills, dispatch manifests, receiving, collection, and cashier reconciliation.

## Run locally

Use Node.js 20.9 or later and the npm lockfile.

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

The API currently stores records in process memory and uses a simulated SMS gateway. A restart resets the API dataset and sessions. Branches and audit events load from the API. Parcel workflows still use browser-local records shared by users of the same browser profile.
## WhatsApp receipts

During parcel registration, the clerk confirms the sender's phone by selecting the WhatsApp receipt option. The API records payment and issues a PDF with a verification link and QR code. Delivery runs after payment. A delivery retry uses the existing receipt.

Configure `RECEIPT_PUBLIC_ORIGIN` with the publicly reachable HTTPS origin and set `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_GRAPH_VERSION` and `WHATSAPP_RECEIPT_TEMPLATE` on the server. The approved template needs a document header and a static body. Its language must match `WHATSAPP_TEMPLATE_LANGUAGE` (default `en_US`). Provider acceptance is tracked separately from payment. Handset delivery is unconfirmed.

Receipt verification currently uses the process-local payment ledger. Restarting the server invalidates existing receipt links. A persistent shared payment ledger is required for live issuance.
