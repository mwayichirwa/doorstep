# DOORSTEP Malawi

DOORSTEP is a mobile-first, multi-vendor marketplace for Malawi. The app uses Next.js 15 (App Router and server actions) with Supabase Auth, Postgres, Row Level Security and private Storage. Prices and ledger amounts are integer MWK; commissions use basis points.

## Current functionality

### Marketplace and checkout

- Buyer accounts, vendor registration and administrator approval.
- Account profile details, private profile-photo uploads, email/password updates, notifications, and role-gated buyer/seller tools.
- Sellers may add an optional public Malawi phone number to an approved shop profile for call and WhatsApp links; personal account phone numbers remain private.
- Nationwide location hierarchy covering all 28 districts, with sample towns, campuses, trading centres and neighbourhoods. Location search includes descendants, so a district/region selection can find sellers in its towns.
- Product catalogue, keyword/category/location/price/shop filters, cart and WhatsApp product sharing. WhatsApp is not used for checkout.
- In development, sample showcase products can be added to a separate practice cart to inspect/edit quantities, compare seeded Lilongwe/Blantyre delivery estimates, and practice checkout with simulated cash, mobile-money and bank choices. Practice data never enters the real cart, creates orders, or takes payments.
- Customers manage saved delivery locations in Account. Home displays the selected general area read-only, and checkout uses only the active default address. Addresses referenced by previous orders are archived rather than changed or deleted.
- One master order per checkout with a private fulfilment order per seller. Checkout calculates and stores seller-specific commission and earnings on the server, locks stock, snapshots items and checks active delivery zones.
- The delivery charge is the zone fee plus the configured additional-pickup fee for each extra seller; it is split across seller orders for traceable delivery and COD amounts.
- Sellers only see their own fulfilment orders. Mobile-money orders cannot enter vendor fulfilment until a provider event is server-verified. Buyers get consolidated order tracking and can confirm receipt.

### Delivery and administration

- Rider registration with private ID upload, operating location and administrator approval.
- Rider availability, automatic offers for eligible ready orders, manual administrator assignment, accept/reject, pickup, in-transit and delivery updates.
- Separate rider assignment per seller order; rider access to buyer contact/address details is limited to accepted assignments.
- In-app buyer delivery notifications, delivery history and rider earnings.
- Per-seller COD amount due/collected, collecting rider, remittance state and append-only reconciliation history.
- Administrator operations for vendor/rider verification, delivery-zone coverage and fees, manual assignments, COD reconciliation, complaints, global commission, mobile-money checkout configuration, and configurable featured-shop/product and subscription fees.
- Audit entries for sensitive operations and RLS on the order, delivery, payment and finance records.

Mobile-money checkout is disabled by default. Enabling a provider in Operations also requires its server-side readiness configuration; only enable it after its provider-specific payment-initiation and signed-callback adapter has been implemented and tested.

### PWA

- Web app manifest, branded install icon, service worker and offline fallback page.
- The service worker caches only the offline fallback page; application assets and account, cart, checkout, order and API requests are always fetched from the network.
- Service workers are unregistered during local development to prevent stale assets and hydration mismatches.

## Run locally

1. Create a Supabase project and apply all migrations in `supabase/migrations/` in filename order. Then apply `supabase/seed.sql`.
2. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
3. Install dependencies and run `npm install` then `npm run dev`.
4. Create an administrator using the Supabase SQL editor:

   ```sql
   insert into user_roles(user_id, role)
   select id, 'admin' from profiles where phone = '+265...';
   ```

5. Sign in as an administrator, open **Operations**, and activate/configure only the delivery zones that DOORSTEP can currently serve. All other areas remain searchable, but checkout correctly reports delivery as unavailable.

New Auth users receive a profile and buyer role from a database trigger; email confirmation can remain enabled.

### Optional local test accounts

To try buyer, seller, and delivery-partner account experiences without confirmation or approval steps, use an isolated local Supabase instance only. This requires Docker and the Supabase CLI:

1. Run `supabase start`, then `supabase db reset` to apply migrations and seed the local database.
2. Get the local API URL, anon key, and service-role key from `supabase status`. Put the URL and anon key in `.env.local` as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`; put the service-role key in `SUPABASE_SERVICE_ROLE_KEY`.
3. Set `DOORSTEP_LOCAL_TEST_ACCOUNTS=true` in `.env.local` and restart `npm run dev`.

The local signup flow auto-confirms the email and provisions buyer, seller, and rider test profiles. Simulated approvals are visibly labelled **Local test · not verified**. The app rejects this mode outside development, without a loopback Supabase URL, or without the server-only local service-role key. Never point it at a hosted project or put the service-role key in a `NEXT_PUBLIC_*` variable. Leave the flag `false` for ordinary signup.

## Mobile-money integration contract and outstanding configuration

The app never accepts a buyer button-click as proof of payment. Orders using Airtel Money or TNM Mpamba remain pending until the server processes a verified callback. The server-only endpoint accepts a normalized JSON event at:

- `POST /api/payments/webhook/airtel-money`
- `POST /api/payments/webhook/tnm-mpamba`

The request must include `x-doorstep-signature: sha256=<hex HMAC-SHA256 of the exact raw body>`. The normalized body contains `event_reference`, `order_reference`, `provider_reference`, `status` (`succeeded`, `failed`, `refunded` or `reversed`), `amount_mwk`, and optional `processing_fee_mwk`. The database checks the order reference, payment method and amount, records idempotency, and writes ledger/audit entries. Refund/reversal callbacks currently support full-order amounts only.

**This is an integration boundary, not a live Airtel/TNM adapter.** Provider credentials, native callback signatures/payload mapping, and payment-initiation APIs are not configured. Do not direct a provider to this endpoint until its provider-specific adapter has been implemented and verified against that provider's documentation and test environment. Set `SUPABASE_SERVICE_ROLE_KEY`, `AIRTEL_MONEY_WEBHOOK_SECRET` and `TNM_MPAMBA_WEBHOOK_SECRET` only in the server environment; never expose them as `NEXT_PUBLIC_*`.

Other outstanding external/operational work:

- SMS/push delivery for notifications; current delivery notifications are in-app.
- Provider payout schedules and a payment-provider integration for initiating refunds.
- Location-management UI for extending the seeded towns/campuses/trading centres/neighbourhoods.
- Product image upload/optimization, analytics and multi-order delivery batching.
- Featured fees and future subscription prices can be configured, but subscription billing and paid-feature workflows are not active.

## Tests and checks

- `npm test` runs the focused pricing tests.
- `bash supabase/tests/run.sh` runs the local Postgres checkout, RLS, payment-verification, rider-delivery, audit and account-location checks (requires PostgreSQL client/server tools and Bash).
- `npm run typecheck` and `npm run build` validate the app.

Configure the Supabase project and provider credentials before deployment; no external payment service is active by default.
