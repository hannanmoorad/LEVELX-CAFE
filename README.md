# LEVELX CAFE

Premium online Gaming Café POS & management system. The daily interface is a dedicated **Electron desktop app** connected to a Cloudflare Worker API backed by D1.

## Quick start (local development)

```bash
npm install
npm run migrate:local -w @levelx/api     # applies migrations + starter data to local D1
npm run dev:api                          # Worker at http://127.0.0.1:8787
npm run dev:desktop                      # Vite renderer at http://127.0.0.1:5173
```

In another terminal: `npm run electron -w @levelx/desktop` to open the real desktop window (it loads the Vite dev server). For browser-only UI testing, open `http://127.0.0.1:5173` — the renderer falls back to plain `fetch` when the Electron bridge is absent.

### Demo logins

| Role | Username | Secret |
|---|---|---|
| Cashier | `cashier` | PIN `1234` |
| Owner | `owner` | Password `Admin@123` |

Change these immediately in **Staff & Permissions** on a real installation.

## Verification

```bash
npm run test -w @levelx/api    # 6 integration tests on real local D1 (Miniflare)
npx tsc -p apps/api/tsconfig.json --noEmit
npx tsc -p apps/desktop/tsconfig.json --noEmit
npm run build -w @levelx/desktop
```

The test suite includes the mandatory scenario: Lays × 10 at Rs. 90 → Rs. 900 pending → Rs. 500 cash + Rs. 400 online → paid, with two distinct payment records, correct reports, stock deduction once, idempotent replay, and receipt availability.

## Structure

```
apps/api          Cloudflare Worker (Hono), D1 schema/triggers-free guarded mutations, R2 media
apps/desktop      Electron main/preload + React POS renderer
packages/shared   Money (integer paisa), discounts, roles and permissions
docs              ARCHITECTURE.md, DEPLOYMENT.md, RUNBOOK.md
```

## Production

See `docs/DEPLOYMENT.md`. No credentials are stored in this repository. The desktop app's API domain is configured from **Settings → Connection** (or the Electron user-data config), never hardcoded in source.
