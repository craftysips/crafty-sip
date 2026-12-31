# Crafty Sip pickup test

Use a separate Worker for this branch. Do not attach the shop domain or deploy to the live Worker. From the repository root in a fresh checkout, run Node 22+ with Wrangler 4.

    node --test square.test.mjs
    mkdir -p dist && cp -R index.html menu.html b c d shared dist/
    npx wrangler@4 deploy --name crafty-sip-sandbox
    npx wrangler@4 secret put SQUARE_SANDBOX_TOKEN --name crafty-sip-sandbox
    npx wrangler@4 secret put SQUARE_SANDBOX_LOCATION_ID --name crafty-sip-sandbox
    npx wrangler@4 secret put SANDBOX_TEST_CODE --name crafty-sip-sandbox

Enter each value privately when prompted. Use the Sandbox Access token from thecraftysip, the Location ID copied from Sandbox > Locations for the same test account, and an independent random 24-character alphanumeric tester password. Never paste the Square token in the menu, chat, logs or Git. Only share the test password with authorized testers.

On the resulting workers.dev URL open /menu?sandbox=1. Add two large Strawberry Matcha Lattes, check $16.50 subtotal, choose a future Eastern time, enter the tester password and place a test order. Use fictional notes. Confirm the returned ID, items, pickup time and simulated payment in Square Developer Console > Sandbox test accounts > Default Test Account > Open > Orders. Check API logs on failures. If a result is ambiguous, check Square before changing the cart or time. The same pending cart and time reuse the request ID when storage is available.

The standard menu and table flow remain browser demos. The sandbox uses a fixed test card, a fictional customer and 15-minute test slots for seven days without store-hour, capacity, tax or stock rules. No production payments, POS printing or live reservations. Delete the temporary Worker when finished.
