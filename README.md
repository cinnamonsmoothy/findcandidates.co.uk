# Findcandidates phone number service

The service is now `/decision-maker-phone-numbers/`. The current public purchase flow is **Add to Basket -> WhatsApp**, not Stripe Checkout. Package, price, industry and target decision-makers are formatted into a WhatsApp message for the customer to send. Free samples also use WhatsApp. The page includes a local recruitment fees calculator and a simple industry list. The existing brand, shared header, footer and FAQ styling are retained. Other service pages only receive the updated navigation link. No frontend framework, build step or runtime npm dependency is required.

## Run locally

Requires Node.js 24 or newer (uses native SQLite, fetch and environment loading).

```powershell
Copy-Item .env.example .env
npm.cmd start
```

Open `http://localhost:3000/decision-maker-phone-numbers/`. The current WhatsApp basket, sample CTAs and local calculator work without payment or email credentials. Previously implemented sample and Stripe APIs remain in the server for separate integrations; their production configuration requirements below still apply if used. Do not put secrets in HTML, frontend JavaScript or a static hosting configuration.

## Environment

| Variable | Required use |
| --- | --- |
| `PORT` | HTTP port, default `3000` |
| `HOST` | Bind address, default `127.0.0.1`; use `0.0.0.0` on a container/platform |
| `PUBLIC_ORIGIN` | Exact public origin, no trailing slash; HTTPS in production. Also used for same-origin validation and Stripe return URLs |
| `NODE_ENV` | Set `production` in production |
| `DATABASE_PATH` | Persistent SQLite path, default `./data/findcandidates.sqlite`; never an ephemeral container directory |
| `DATA_HASH_KEY` | Stable random secret of at least 32 characters for keyed agency/domain and IP hashes; back it up securely and do not casually rotate it |
| `STRIPE_SECRET_KEY` | Stripe secret key, initially a test-mode key |
| `STRIPE_WEBHOOK_SECRET` | Signing secret for this endpoint and mode |
| `RESEND_API_KEY` | Resend key with permission to send from your verified domain |
| `EMAIL_FROM` | Verified sending identity; must accept replies or forward them to your support inbox |
| `TEAM_EMAIL` | Monitored team inbox for sourcing and paid-order notifications |
| `COMPLIANCE_REVIEWED` | Default `false`. Set `true` only once the production review below is complete |
| `TRUST_PROXY` | Default `false`. Set `true` only behind a trusted reverse proxy that replaces client-supplied X-Forwarded-For headers |

Generate `DATA_HASH_KEY` with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

The legacy sample/checkout APIs require email configuration, the hashing secret and the review flag; the checkout API also requires both Stripe secrets. The current landing page does not call these APIs. No fake production payments or fabricated sample numbers exist in the application. Test doubles only exist under `tests/`.

## Hosting and redirects

Run one persistent Node server process behind HTTPS, with a persistent writable volume for SQLite (including its WAL/SHM files), restricted filesystem access, encrypted backups, health monitoring and process restart. Do not horizontally scale this SQLite/email-worker implementation without moving persistence and work claiming to shared infrastructure. A dependency-free Dockerfile is included; mount `/app/data`, set `HOST=0.0.0.0`, provide environment secrets and terminate TLS at your proxy.

The Node server issues an HTTP **301** for `/apollo-leads`, `/apollo-leads/` and `/apollo-leads/index.html`. `_redirects` provides equivalent rules for compatible static hosts. The old HTML contains a canonical/meta-refresh fallback, which is **not** an HTTP 301. GitHub Pages alone cannot run the backend or supply these HTTP redirects. Deploy the Node application or configure your hosting/proxy to route the static site and `/api/*` to it on the same origin; do not publish this as a static-only finished checkout.

The new page includes a canonical URL. Internal navigation, local-file link handling, sitemap and robots references are updated. The public service name is Decision Maker Phone Numbers. Free-number marketing buttons open WhatsApp with a tailored request for five free decision-maker phone numbers, matching the CV sourcing page behaviour. The landing page has no sample form; the sample API remains available for prior integrations. The minimal basket collects an industry and target decision-makers and opens a formatted WhatsApp message; it does not take payment or create a server order. Availability and payment are confirmed by the team in WhatsApp. Old CSS class names are retained for reuse only.

## Stripe setup

1. Configure the business name, support contact, website, privacy URL and terms URL in Stripe. Set the terms URL to `https://findcandidates.co.uk/decision-maker-phone-numbers/terms.html`; Checkout requires terms acceptance.
2. Configure the two Stripe secrets. No pre-created products or Price IDs are required: the server constructs one-time GBP line items from its allowlist: 1,000 = 19500p; 3,000 = 52500p; 5,000 = 82500p; 10,000 = 145000p. Frontend prices are ignored. The price is the total charged; confirm VAT/accounting treatment before launch. Automatic tax is not enabled and must not silently add charges to these advertised totals.
3. Add a signed webhook at `https://findcandidates.co.uk/api/stripe/webhook`, listening for `checkout.session.completed` and `checkout.session.async_payment_succeeded`. Use snapshot events containing `data.object.id` (not thin events), and the matching endpoint signing secret. The REST integration uses the Stripe account's configured API version; validate the Checkout Session contract when changing that version.
4. For local test mode: `stripe listen --forward-to localhost:3000/api/stripe/webhook`, then put the reported signing secret in your local environment and restart. Complete a real **Stripe test-mode** checkout with a test card. Verify the dashboard event is delivered, the order becomes paid, both emails arrive and the success page confirms the payment. Repeat the webhook and confirm no duplicate sourcing job or email. Cancel another checkout and confirm targeting is restored.
5. Repeat the configuration for live mode after testing, using live credentials and a live endpoint. Monitor webhook failures; use Stripe's event retry tools after an outage.

Server-created sessions use a stable Stripe idempotency key per order, and record targeting before checkout. Raw webhook signatures are checked with timestamp tolerance and constant-time HMAC comparison. The server retrieves the session from Stripe, verifies payment status, order reference, currency and exact amount, then atomically records the event, marks payment and enqueues confirmations. A repeated event or a different paid event for the same order does not create duplicate fulfilment. The success page only reports payments recorded by that verified webhook; it polls briefly while confirmation is pending. Cards are the only enabled payment method.

## Sourcing and email operations

Samples and orders are real sourcing requests, not an automated contact-data generator. Team notifications contain the targeting and the durable record ID. Run these commands privately on the server:

```powershell
npm.cmd run orders -- orders
npm.cmd run orders -- samples
npm.cmd run orders -- emails
npm.cmd run orders -- claim-order ORDER_UUID
npm.cmd run orders -- order-status ORDER_UUID delivered
npm.cmd run orders -- sample-status SAMPLE_UUID delivered
```

`claim-order` changes only an unclaimed paid order to `sourcing`; a second claim fails. Check and claim before sourcing so multiple team members do not fulfil the same order. Delivery of the actual spreadsheet remains the team's sourcing workflow. Order statuses also support `awaiting_customer`, `refund_pending` and `refunded`. These statuses **do not** issue refunds: issue and verify full or pro-rata refunds in Stripe, then update the order. Do not source orders refunded in Stripe. Refund webhook automation is not included.

For unavailable quantities or very specific niches, contact the buyer before changing targeting; offer agreed alternatives or refund undeliverable quantities at the purchased per-number rate. Full inability to fulfil without agreed alternatives means a full refund. The standard delivery target is 48 hours, with clearly disclosed exceptions for large or highly targeted orders.

Resend sends customer confirmations and team notifications from a persistent email outbox, sequentially, with retry backoff and per-message idempotency keys. Payment webhook acceptance does not depend on email provider uptime. Check `npm.cmd run orders -- emails` and provider delivery logs; accepted emails can still bounce. Uncertain sends older than 23 hours enter `review` rather than risking duplicates beyond Resend's 24-hour idempotency window. Resolve those manually using provider logs. Do not erase or reset the outbox to retry blindly. Monitor the worker process and database backup health.

## Sample controls and privacy

Server validation checks lengths, allowed sectors, targeting, work-email shape and a short list of common free/disposable mail domains. A honeypot, same-origin JSON submission, a persistent per-IP limit (5 sample submissions/hour, 20 checkouts/hour) and unique keyed hashes of normalized agency name and email domain provide basic abuse protection. Domain/name matching is not legal identity verification; aliases, different domains and shared group domains require team review. Verify the actual agency before sourcing the sample. No account, login, payment details or generated sample numbers are required.

Daily retention removes sample details from the active database after 90 days while retaining keyed eligibility hashes, removes sent outbox copies after 30 days and expires rate-limit records after one hour. On startup the same retention runs. A local `purge-sample SAMPLE_UUID` command erases contact details earlier. Review related backups, provider inboxes and exports separately. Record and implement the business's accounting retention period for paid orders; there is deliberately no automatic deletion of paid financial records.

Before setting `COMPLIANCE_REVIEWED=true`, the operator must:

- Confirm the contact-data supplier, source provenance, licence and express right to resell/supply these direct numbers. No supplier or resale rights were supplied with this repository; none have been assumed or independently verified.
- Document the lawful basis and any legitimate-interests assessment, required transparency to people on the lists, objections/suppression handling, TPS/CTPS screening process and freshness, customer responsibilities, and data subject request workflow. The page explains that buying numbers is not marketing consent. See [ICO B2B marketing guidance](https://ico.org.uk/for-organisations/direct-marketing-and-privacy-and-electronic-communications/business-to-business-marketing/).
- Review the privacy and fulfilment copy against actual business practice. Add the legal controller's identity, registered/contact address and support/privacy email before launch; these were not available in the repository. Confirm provider DPAs, international transfer safeguards, access controls, backup retention, complaint handling and accounting retention. The included privacy notice is implementation copy requiring that factual review, not a certification of compliance.
- Verify the actual sourcing capacity, direct-number quality checks, one-free-sample checks, delivery exceptions, refund operation, tax treatment and email deliverability. Keep team inbox and payment alerts monitored.

## Conversion events

There was no existing analytics integration. The page dispatches `findcandidates:analytics` CustomEvents and pushes into `window.dataLayer` only if one already exists. `script.js` owns the shared tracking module, so every WhatsApp handoff on every page reports one `whatsapp_click` event with `service`, `placement`, `intent` (`sample`, `enquiry`, `basket` or `chat`) and `cta_label`. Current landing-page events: `whatsapp_click`, `pricing_package_selected` and `calculator_used`. The legacy payment confirmation page emits `purchase` only after verified payment. Opening a WhatsApp basket is not recorded as a payment or revenue. Package selections, the basket handoff and purchases include quantity, GBP value and currency; purchases include an order ID for deduplication/revenue by package. No contact or targeting fields are sent. Legal and checkout pages are `noindex` and stay out of the funnel. Local storage prevents repeated purchase events in the same browser. Cross-device deduplication belongs in the analytics destination using `transaction_id`.

Google Tag Manager containers `GTM-MZCVSFP4` and `GTM-TZDLQKVQ` are loaded by `/assets/gtm.js` in the head of every page, so `window.dataLayer` now exists and these events reach GTM. No analytics credentials are needed in this repository: tags, consent mode and any GA4 configuration live in the GTM workspaces. Keep the privacy/cookie disclosures and the server Content-Security-Policy in step with the endpoints your tags actually call.

## Verification

```powershell
npm.cmd test
node tests/browser.cjs
```

Backend tests use isolated in-memory SQLite, signed synthetic webhook fixtures and injected gateways; no real charges or emails are sent. Browser tests additionally require Playwright and an installed Microsoft Edge (`PW_CHANNEL` can choose another Playwright browser). They exercise every sample CTA, package maths, custom targeting, formatted WhatsApp basket, saved draft restoration, calculator arithmetic and invalid-input handling, industry coverage, and page widths 320, 390, 768 and 1440. Screenshots go to ignored `test-results/`. Browser test Stripe pages are explicitly test doubles; a live/test-mode Stripe round trip and real provider email delivery still require credentials and the setup above.

## File map

- `decision-maker-phone-numbers/index.html`, `phone-numbers.css`, `order.js`: landing page, responsive presentation, minimal WhatsApp basket, sample CTAs, recruitment fees calculator and industry list.
- `success.html`, `success.js`, `terms.html`, `privacy.html` in that directory: verified confirmation and service information.
- `server/`: native HTTP backend, Stripe REST/signature verification, SQLite and email worker, private sourcing tools.
- `.env.example`, `package.json`, `Dockerfile`, `.dockerignore`: runtime/deployment configuration.
- `tests/`: backend and browser integration checks.
- `index.html`, `nhs-leads/index.html`, `websites/index.html`, `script.js`: service navigation link updates; prior nested-menu changes are preserved.
- `apollo-leads/`, `_redirects`, `sitemap.xml`, `robots.txt`: old-route fallback, host redirects and discovery.

## Calculator assumptions

The calculator runs locally in the browser and does not send its inputs to analytics or a server. Estimated placements = calls x (call-to-placement rate / 100). Potential recruitment fees = placements x average salary x (fee percentage / 100). The default placement rate is 0.5%. These are editable assumptions, not measured conversion rates or promised results. Only fees and estimated placements are shown; costs, profit and ROI percentages are not calculated. Fractional placements are an expected-value illustration. Empty or out-of-range inputs show a dash. Custom full-height split stepper controls change calls by 100, placement rate by 0.1 percentage points, salary by GBP 1,000 and recruitment fee by 1 percentage point, with minimum/maximum limits; native keyboard arrows and direct typing are preserved.

## Cache-safe releases

After changing shared CSS/JavaScript or the phone-number page assets, run `npm.cmd run assets:version` before committing. Every HTML reference includes a content-derived version so existing visitors do not combine new navigation markup with cached old menu styles/scripts. Run `node tests/navigation.cjs` for the cache regression: it rejects outdated versions and checks desktop hover, mobile taps, icon sizing, keyboard dismissal and submenu bounds while simulating stale unversioned browser assets.

## Phone number enquiry chat

The phone-number landing page reuses the CV sourcing page's fixed bottom-right chat trigger, desktop panel and mobile dialog. Its form collects industry, decision-makers, location and quantity; submitting opens a prefilled WhatsApp message for that service. The shared handler selects the correct message using `data-service="phone-numbers"`, leaving the CV sourcing brief unchanged. Check both flows with `node tests/chat.cjs` (desktop, 390px and 320px, closing/keyboard behaviour, field formatting and existing CV regression).
