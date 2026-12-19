# Crafty Sip

Open index.html in a browser to compare four working design previews. No dependencies or build step. Open the repository root in Codex to edit the project.

- A / Cream and B / Pink keep their original layouts.
- C / Seoul uses a manual three-photo carousel.
- D / Beads uses a letter-bead still life.
- shared/studio.js controls menu data, prices, booking and navigation across all four pages.
- shared/base.css covers C and D. Each design also has its own style.css.
- Keep the shared folder beside the four design directories. The photos are AI illustrations.

## Preview locally

Run `python3 -m http.server 8080` from this directory, then open [C](http://localhost:8080/#C) or [D](http://localhost:8080/#D).
For table 7 use [the comparison page](http://localhost:8080/?table=7#D) or [the standalone C menu](http://localhost:8080/c/index.html?table=7).
Tables 1–11 are supported. Each design keeps its own selections until reload.

## Smoke test

Switch between all designs. Add a latte and check the $5.50 subtotal. Select Medium with three guests and a future date for a $255 preview. Check both photo controls on C. Test the mobile navigation and the shop.

This is a design demo. Prices and booking times are samples. No checkout, POS submission, inventory sync or reservation is active.
