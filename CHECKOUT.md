# Hosted checkout preparation

This branch is for review only. Do not merge or deploy to the shop without approval. Checkout is disabled unless all required settings exist. No custom refunds are included.

Run node --test square.test.mjs with Node 22+. Tests use mocked Square responses. Use an isolated preview to test the hosted checkout path before release. This is separate from the fixed-card Sandbox flow at /menu?sandbox=1.

- For a separate workers.dev test instance only, use CHECKOUT_MODE=hosted-test, the existing Sandbox secrets and /menu?checkout=test. Use fictional pickup names and test cards only.
- Set PICKUP_HOURS_ET to a JSON object with keys Sun through Sat. Each value is a pair of integer minutes after local midnight for opening and closing, or [] when closed. Optional YYYY-MM-DD overrides support holidays. Confirm the actual schedule before enabling.
- PICKUP_TAX_PERCENT is an explicit JSON map from exact menu item names to confirmed tax percentages, with optional default. Prices exclude tax. No rates are assumed. Confirm seller tax configuration, pickup eligibility and availability. The checkout page shows the final tax-inclusive payment amount.
- Only after approval, use production runtime secrets SQUARE_PRODUCTION_TOKEN and SQUARE_PRODUCTION_LOCATION_ID on the shop Worker and CHECKOUT_MODE=live for the two shop hostnames. Keep secrets out of Git, build logs and client code. Keep the static build that generates dist and deploy the Worker with its ASSETS binding.
- Before go-live verify real Square account activation, checkout link and pickup support, payment return, canceled and abandoned sessions, order visibility and duplicate prevention. Square is the payment system of record. The browser checks the order and payment on return. No independent webhook listener, inventory synchronization or automated cancellation of stale payment links is included. Confirm operational handling of late payments and unavailable products before launch.
