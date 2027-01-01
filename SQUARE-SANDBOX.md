# Crafty Sip pickup tests

Run `node --test square.test.mjs` with Node 22.13 or newer. The tests run locally without keys and cover both checkout flows and optional pickup email.

The dedicated test Worker uses `sandbox/wrangler.jsonc`. Its host is `crafty-sip-sandbox.craftysips2027.workers.dev`. It requires the matching Square Sandbox token and location as Worker secrets. Anonymous submissions are rate limited. Use fictional names and notes.

- Open `/menu?sandbox=1` for a simulated fixed-card order. Verify items, pickup time and amount in the Square Sandbox dashboard. This flow never sends email.
- Open `/menu?checkout=test` for hosted checkout with Square test cards. See [the checkout guide](CHECKOUT.md#optional-pickup-email) for the optional Resend test inbox.

Production checkout stays disabled in the default static build. Keep all secrets out of source control and browser code.
