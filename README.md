# Sygna

Sygna is a lightweight self-hosted analytics tool for internal product observability. It tracks pageviews, sessions, referrers, and custom events across projects like Yara and SaleSpot without trying to become a Google Analytics clone.

It is intentionally small:

- TypeScript monorepo
- Fastify + SQLite API
- Vite + React dashboard
- tiny browser SDK plus plain browser script
- optional AI summary polishing with deterministic fallback

## What ships in the MVP

- pageview tracking
- session and visitor counting
- top pages, referrers, and custom events
- daily traffic trends
- plain-English daily summary
- optional LLM summary polishing when configured

## What does not ship

- billing
- multi-tenancy
- heavy auth
- cohorts
- advanced attribution
- plugin marketplace
- complex anomaly detection

## Repo layout

- `apps/api` - Fastify API and SQLite analytics store
- `apps/dashboard` - Vite + React dashboard
- `packages/sdk` - TypeScript browser SDK plus `browser/sygna.js`
- `examples` - copy-paste integration examples and starter wrappers for Yara and SaleSpot

## Quick start

```bash
cd /Users/georgeriley/code/Sygna
nvm use 22
npm install
npm run seed
```

Run the API and dashboard in separate terminals:

```bash
npm run dev:api
```

```bash
npm run dev:dashboard
```

Open:

- Dashboard: `http://localhost:5173`
- API health: `http://localhost:4000/api/health`

## Configuration

The app works with defaults for local development. Environment variables are optional unless you want to override ports, DB path, enable an ingest key, or turn on AI polishing.

See [`.env.example`](./.env.example) for the available variables.

Important: Sygna reads from the process environment. It does not load `.env` files automatically, so use your shell, your process manager, or your deployment platform to supply values.

You do not need OpenAI keys for pageviews, events, the dashboard, or the ingest API. OpenAI settings are only used when `SYGNA_ENABLE_AI=true`.

For a non-Docker macOS deploy with Cloudflare Tunnel, see [`docs/deploy-macos-cloudflare.md`](./docs/deploy-macos-cloudflare.md).

## Useful commands

```bash
npm run check
npm run test
npm run build
./scripts/build-dashboard.sh
```

## SDK API

The SDK stays intentionally small:

```ts
trackPageView()
trackEvent(name, payload)
```

### React / SPA usage

```ts
import { initSygna } from "@sygna/sdk";

const sygna = initSygna({
  projectKey: "yara",
  projectName: "Yara",
  apiUrl: "http://localhost:4000",
  // ingestKey: "internal-ingest-key",
  autoPageviews: true
});

sygna.trackEvent("lab_notes_opened", {
  player: "Bukayo Saka"
});
```

Starter wrapper: [`examples/yara.ts`](./examples/yara.ts)

Full example: [`examples/yara-react.tsx`](./examples/yara-react.tsx)

### Plain browser usage

```html
<script src="/path/to/node_modules/@sygna/sdk/browser/sygna.js"></script>
<script>
  const sygna = window.Sygna.init({
    projectKey: "salespot",
    projectName: "SaleSpot",
    apiUrl: "http://localhost:4000",
    // ingestKey: "internal-ingest-key"
  });

  sygna.trackEvent("vendor_waitlist_submitted", {
    channel: "instagram"
  });
</script>
```

Starter wrapper: [`examples/salespot.ts`](./examples/salespot.ts)

Full example: [`examples/salespot-browser.html`](./examples/salespot-browser.html)

## Integration examples

### Yara

Yara is a React-style app, so the simplest integration is:

1. Initialize Sygna once at app boot.
2. Keep `autoPageviews: true` for route changes.
3. Track only a few meaningful internal actions like `lab_notes_opened`, `player_selected`, or `fpl_squad_sync_completed`.

See [`examples/yara.ts`](./examples/yara.ts), [`examples/yara-react.tsx`](./examples/yara-react.tsx), and [`examples/README.md`](./examples/README.md).

### SaleSpot

SaleSpot can use either the SDK package or the plain browser script. For a simple marketing or waitlist page:

1. Load `browser/sygna.js`.
2. Initialize once with `projectKey: "salespot"`.
3. Track high-signal actions like `vendor_waitlist_submitted`, `shop_viewed`, and `checkout_started`.

See [`examples/salespot.ts`](./examples/salespot.ts), [`examples/salespot-browser.html`](./examples/salespot-browser.html), and [`examples/README.md`](./examples/README.md).

## Ingestion API

`POST /api/ingest`

Supported request shapes:

- a single event object
- an array of event objects
- `{ "events": [...] }`

### Single event example

```json
{
  "projectKey": "yara",
  "projectName": "Yara",
  "type": "pageview",
  "path": "/fpl-squad",
  "url": "https://yara.example.com/fpl-squad",
  "sessionId": "session-123",
  "visitorId": "visitor-456",
  "referrer": "https://reddit.com/r/FantasyPL",
  "utmSource": "reddit",
  "utmMedium": "social",
  "utmCampaign": "gw32-launch",
  "timestamp": "2026-04-02T10:00:00.000Z"
}
```

### Example response

```json
{
  "ok": true,
  "ingested": 2,
  "accepted": 2,
  "rejected": 1,
  "errors": [
    {
      "index": 1,
      "message": "type must be either 'pageview' or 'event'."
    }
  ]
}
```

Notes:

- batches are capped at 100 events
- invalid rows in a batch are reported without blocking valid rows
- `projectKey`, `sessionId`, and `visitorId` are required
- custom events require a non-empty `name`
- `payload` must be a JSON object when provided
- if `SYGNA_INGEST_SECRET` is set on the API, clients must send the same value in `x-sygna-key`
- browser-side ingest keys are lightweight hardening for trusted deployments, not strong auth
- set `SYGNA_ALLOWED_ORIGINS` for the browser apps you trust to call the API
- set `SYGNA_READ_HOSTS` and `SYGNA_INGEST_HOSTS` if you want separate dashboard and ingest hostnames

## Smoke test with curl

```bash
curl -X POST http://localhost:4000/api/ingest \
  -H "Content-Type: application/json" \
  -d '{
    "projectKey": "yara",
    "projectName": "Yara",
    "type": "event",
    "name": "lab_notes_opened",
    "path": "/players/bukayo-saka",
    "sessionId": "local-session-1",
    "visitorId": "local-visitor-1",
    "payload": { "player": "Bukayo Saka" }
  }'
```

If you set `SYGNA_INGEST_SECRET`, add:

```bash
-H "x-sygna-key: your-ingest-key"
```

Then load:

- `http://localhost:4000/api/projects`
- `http://localhost:4000/api/overview?projectKey=yara&days=14`
- `http://localhost:5173`

## AI summary layer

Sygna works fully without AI. OpenAI keys are not required for ingestion, queries, or the dashboard.

If you want optional summary polishing, provide:

```bash
SYGNA_ENABLE_AI=true
OPENAI_API_KEY=...
OPENAI_MODEL=...
OPENAI_BASE_URL=https://api.openai.com/v1
```

When AI is disabled or unavailable, Sygna falls back to deterministic rule-based summaries.

## Build and self-host

```bash
npm run build
npm run start --workspace @sygna/api
```

The dashboard builds to [`apps/dashboard/dist`](./apps/dashboard/dist). The API stays a single Node service backed by a SQLite file, which keeps deployment small and easy to self-host.

## Why SQLite first

SQLite is the right default for Sygna right now:

- zero external database to provision
- straightforward local and single-host deployment
- easy backups and inspection
- enough for the current internal observability workload

Move off SQLite only when write concurrency or operational constraints make it necessary.
