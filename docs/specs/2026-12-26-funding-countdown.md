# Funding countdown v0.1.0

## Goal
Compare next perpetual funding payments on ten exchanges from a browser embed, local CLI or typed ESM. Keep credentials and trading out of the web surface.

## Decisions
- Use the installed SDKs for public data and signed actions. Normalize decimal rates, interval hours and Unix milliseconds. Mark estimates and unavailable markets explicitly.
- Use simple 365-day APR and opposite signed long and short cash flows. Rank comparable rates by APR.
- Serve static assets and a read-only API on loopback. Support explicit fixtures and visible fallback in the widget.
- Keep orders opt-in, limit-only and dry by default. Require environment credentials for live actions, persist reservations before submission, and restrict cancellation to journaled orders.

## Acceptance criteria
Script, iframe and manual mounts show a ticking, responsive comparison with controls and accessible SVG. One venue failure leaves others usable. CLI supports table, JSON and safe CSV. Ten SDK routes preserve built-in attribution. Order and aggregate limits survive restarts. The package includes compiled assets, CLI and declarations.

## Test plan
Use offline calculator, adapter, widget, CLI, loopback and signed SDK tests. Run typecheck, build, lint, test and package verification. Check the live gate fails closed without RUN_LIVE_TESTS. Do not contact production exchanges or place live orders during development.
