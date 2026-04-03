# Deploy Sygna On macOS With Cloudflare Tunnel

This setup keeps Sygna always on without Docker:

- the API runs on your Mac with `launchd`
- the dashboard is a built static site served with Python's standard library
- Cloudflare Tunnel exposes one dashboard hostname and one public ingest hostname

## Recommended hostnames

- `analytics.example.com` for the dashboard and read API
- `analytics-ingest.example.com` for browser ingestion from Yara and SaleSpot

That split matters because the API can now restrict read routes and ingest routes by hostname.

## 1. Build the app

Use Node 22.

```bash
cd /Users/georgeriley/code/Sygna
source ~/.nvm/nvm.sh
nvm use 22
npm install
npm run build --workspace @sygna/api
./scripts/build-dashboard.sh
```

`./scripts/build-dashboard.sh` defaults `VITE_API_BASE_URL` to an empty string so the dashboard talks to `/api/*` on the same hostname.

## 2. Choose your API env

Use a local SQLite path that survives reboots:

```env
HOST=127.0.0.1
PORT=4000
SYGNA_DB_PATH=/Users/georgeriley/Library/Application Support/Sygna/sygna.db
SYGNA_ALLOWED_ORIGINS=https://yaraspeaks.com,https://www.yaraspeaks.com,https://salespotng.com,https://www.salespotng.com
SYGNA_READ_HOSTS=analytics.example.com
SYGNA_INGEST_HOSTS=analytics-ingest.example.com
SYGNA_INGEST_RATE_LIMIT_WINDOW_MS=60000
SYGNA_INGEST_RATE_LIMIT_MAX=240
SYGNA_INGEST_SECRET=
SYGNA_ENABLE_AI=false
```

Notes:

- `SYGNA_ALLOWED_ORIGINS` controls which browser origins get CORS access.
- `SYGNA_READ_HOSTS` blocks dashboard/reporting routes on the public ingest hostname.
- `SYGNA_INGEST_HOSTS` blocks `/api/ingest` on the wrong hostname.
- leave `SYGNA_INGEST_SECRET` blank for the public waitlist/Yara case unless you specifically want light extra friction
- leave `SYGNA_ENABLE_AI=false` unless you intentionally want external LLM calls

## 3. Serve the dashboard locally

The dashboard script serves the built `apps/dashboard/dist` folder on `127.0.0.1:4173`.

```bash
cd /Users/georgeriley/code/Sygna
./scripts/start-dashboard.sh
```

## 4. Run the API locally

```bash
cd /Users/georgeriley/code/Sygna
./scripts/start-api.sh
```

Check:

```bash
curl http://127.0.0.1:4000/api/health
```

## 5. Configure Cloudflare Tunnel

Use the example in [`deploy/cloudflared/config.yml.example`](../deploy/cloudflared/config.yml.example).

The important shape is:

- `analytics.example.com/api/*` -> `http://127.0.0.1:4000`
- `analytics.example.com/*` -> `http://127.0.0.1:4173`
- `analytics-ingest.example.com/*` -> `http://127.0.0.1:4000`

This gives you:

- a dashboard hostname that can be protected with Cloudflare Access
- a separate ingest hostname for Yara and the waitlist

Recommended Cloudflare setup:

1. Put a Cloudflare Access policy on `analytics.example.com`
2. Do not put Access on `analytics-ingest.example.com`
3. Route your Yara and waitlist clients to `https://analytics-ingest.example.com`

## 6. Make it always on with launchd

Copy the example files from [`deploy/macos`](../deploy/macos), replace the placeholder paths, then load them:

```bash
cp deploy/macos/com.sygna.api.plist.example ~/Library/LaunchAgents/com.sygna.api.plist
cp deploy/macos/com.sygna.dashboard.plist.example ~/Library/LaunchAgents/com.sygna.dashboard.plist
cp deploy/macos/com.sygna.cloudflared.plist.example ~/Library/LaunchAgents/com.sygna.cloudflared.plist
```

The shipped examples already use your local Sygna path:

- `/Users/georgeriley/code/Sygna`
- `/Users/georgeriley/Library/Application Support/Sygna/sygna.db`
- `/Users/georgeriley/.cloudflared/sygna.yml`

You still need to replace the example hostnames and tunnel ID.

Load them:

```bash
launchctl load ~/Library/LaunchAgents/com.sygna.api.plist
launchctl load ~/Library/LaunchAgents/com.sygna.dashboard.plist
launchctl load ~/Library/LaunchAgents/com.sygna.cloudflared.plist
```

After edits:

```bash
launchctl unload ~/Library/LaunchAgents/com.sygna.api.plist
launchctl unload ~/Library/LaunchAgents/com.sygna.dashboard.plist
launchctl unload ~/Library/LaunchAgents/com.sygna.cloudflared.plist
launchctl load ~/Library/LaunchAgents/com.sygna.api.plist
launchctl load ~/Library/LaunchAgents/com.sygna.dashboard.plist
launchctl load ~/Library/LaunchAgents/com.sygna.cloudflared.plist
```

## 7. Wire the client apps

Yara:

```env
NEXT_PUBLIC_SYGNA_API_URL=https://analytics-ingest.example.com
NEXT_PUBLIC_SYGNA_INGEST_KEY=
```

SaleSpot waitlist:

```html
<script>
  window.SALESPOT_WAITLIST_SYGNA_API_BASE_URL = "https://analytics-ingest.example.com";
  window.SALESPOT_WAITLIST_SYGNA_INGEST_KEY = "";
</script>
```

## 8. What this protects and what it does not

This setup improves the current MVP without changing its shape:

- read APIs are not served on the ingest hostname
- browser origins are limited by CORS
- ingest gets basic rate limiting
- the dashboard hostname can sit behind Cloudflare Access

It does not turn browser ingestion into strong authentication. If a public browser app can send events, a determined user can still replay that traffic.
