# Integration Examples

These examples are meant to be copied into real apps with minimal editing. They keep the Sygna SDK surface small while giving each product a thin wrapper for its own event names.

## Recommended pattern

1. Initialize one Sygna client per app.
2. Wrap `trackEvent(name, payload)` in app-specific helpers.
3. Keep the helper layer small and focused on the few product actions you actually care about.
4. Do not expose raw tracking calls everywhere in the app if the event names are known in advance.
5. If the Sygna API sets `SYGNA_INGEST_SECRET`, pass the same value as `ingestKey` when you initialize the client.

## Included examples

- [`yara.ts`](./yara.ts) and [`yara-react.tsx`](./yara-react.tsx): React-oriented integration for Yara.
- [`salespot.ts`](./salespot.ts) and [`salespot-browser.html`](./salespot-browser.html): package-based and plain-browser integration options for SaleSpot.

## Why this shape

This keeps Sygna product-agnostic while still making each consuming app easy to wire up:

- Sygna owns transport, sessions, pageviews, and ingest format.
- The app owns which events matter.
- Event naming stays stable and readable.
