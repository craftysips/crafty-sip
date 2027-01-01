# Hosted checkout preparation

The default wrangler.jsonc builds the static site. The shop deployment uses npx wrangler deploy --config wrangler.checkout.jsonc after building dist. Keep CHECKOUT_MODE and PICKUP_EMAIL off until release approval. Store both Square production values as Worker secrets. Checkout is disabled unless all required settings exist. No custom refunds are included.

Run `node --test square.test.mjs` with Node 22.13 or newer. The suite includes pickup email tests with in-memory SQLite, mocked Square and Resend responses, and simulated alarm times. Use an isolated preview to test the hosted checkout path before release. This is separate from the fixed-card Sandbox flow at /menu?sandbox=1.

- On the dedicated Sandbox host in SQUARE-SANDBOX.md, use CHECKOUT_MODE=hosted-test, the existing Sandbox secrets and /menu?checkout=test. Use fictional pickup names and test cards only.
- Set PICKUP_HOURS_ET to a JSON object with keys Sun through Sat. Each value is a pair of integer minutes after local midnight for opening and closing, or [] when closed. Optional YYYY-MM-DD overrides support holidays. Confirm the actual schedule before enabling.
- PICKUP_TAX_PERCENT is an explicit JSON map from exact menu item names to confirmed tax percentages, with optional default. Prices exclude tax. No rates are assumed. Confirm seller tax configuration, pickup eligibility and availability. The checkout page shows the final tax-inclusive payment amount.
- Only after approval, use production runtime secrets SQUARE_PRODUCTION_TOKEN and SQUARE_PRODUCTION_LOCATION_ID on the shop Worker and CHECKOUT_MODE=live for the two shop hostnames. Keep secrets out of Git, build logs and client code. Keep the static build that generates dist and deploy the Worker with its ASSETS binding.
- Before go-live verify real Square account activation, checkout link and pickup support, payment return, canceled and abandoned sessions, order visibility and duplicate prevention. Square is the payment system of record. The browser checks the order and payment on return. No independent webhook listener, inventory synchronization or automated cancellation of stale payment links is included. Confirm operational handling of late payments and unavailable products before launch.

## Optional pickup email

Hosted checkout can send one transactional confirmation with a private status link. Leave the feature off until configured. The demo and fixed-card Sandbox paths never send email.

1. Use a Resend Free account and verify the sending domain thecraftysip.com with the DNS records provided by Resend. Keep link tracking and open tracking off so the private link is never rewritten. Use a sending-only API key scoped to this domain.
2. Set RESEND_API_KEY as a Worker secret and PICKUP_EMAIL=on as a Worker variable. Keep Sandbox and production settings separate. The existing SQLite-backed PICKUP_NUMBERS binding handles pending messages and scheduling. No separate queue, webhook or paid add-on is required. The checkout field stays hidden without both settings.
3. With CHECKOUT_MODE=hosted-test, use /menu?checkout=test and only the Resend test destination delivered@resend.dev. Verify the event in Resend. Repeat with the email blank and with payment canceled. No confirmation should be sent in either case.
4. After release approval, check a real inbox on an authorized order. Open the link on a fresh device and confirm the number, Eastern time and status match the store. A link grants access to that order's pickup status for up to 30 days after pickup. Anyone holding it can view that status.
5. Stay on the free plan and monitor account-wide limits in Resend. A full quota or delivery failure does not reverse payment. The on-screen receipt and My orders remain available independently. Set PICKUP_EMAIL=off to disable new requests and stop queued delivery at the next check.

The Worker checks Square in the background for up to two hours from checkout creation, including when the shopper closes the page. Retries use one Resend idempotency key per confirmation. The local queue clears the recipient and item summary on provider acceptance or expiry. Provider acceptance does not guarantee inbox delivery. Orders paid after the window receive no automated email.
