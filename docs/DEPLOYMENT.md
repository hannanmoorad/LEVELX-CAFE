# Deployment — LEVELX CAFE

Prerequisites: a Cloudflare account, Wrangler authenticated (`npx wrangler login`), and a domain on Cloudflare.

## 1. Create the production resources

```bash
cd apps/api
npx wrangler d1 create levelx-cafe-db          # copy the returned database_id
npx wrangler r2 bucket create levelx-cafe-assets
```

Put the `database_id` into `wrangler.jsonc` under `env.production.d1_databases[0]` (and `env.staging` if used). Never commit an API token.

## 2. Apply migrations

```bash
npm run migrate:remote -w @levelx/api           # default (dev) binding
npx wrangler d1 migrations apply DB --remote --env staging
npx wrangler d1 migrations apply DB --remote --env production
```

`0001_schema.sql` creates tables/indexes/constraints. `0002_seed.sql` is idempotent and inserts roles, demo users, payment methods, categories, products and stations. Change the demo passwords immediately after first login.

## 3. Secrets and variables

```bash
npx wrangler secret put JWT_SIGNING_KEY --env production   # reserved for future token signing
```

Non-secret variables (`APP_NAME`, `BUSINESS_TIMEZONE`, `ALLOWED_ORIGINS`) are in `wrangler.jsonc`. Set `ALLOWED_ORIGINS` to the desktop package origin and `null` for local Electron development. The API uses bearer tokens, not cookies, so CSRF risk is minimal.

## 4. Deploy

```bash
npm run deploy -w @levelx/api                             # default
npx wrangler deploy --env staging
npx wrangler deploy --env production
```

## 5. Domain

In Cloudflare dashboard → Workers & Pages → `levelx-cafe-api` → Settings → Triggers → Custom Domains, add e.g. `api.levelxcafe.pk`. Alternatively add a route in `wrangler.jsonc`:

```jsonc
"routes": [{ "pattern": "api.levelxcafe.pk/*", "zone_name": "levelxcafe.pk" }]
```

Health check: `GET https://api.levelxcafe.pk/health` → `{ "ok": true, ... }`.

## 6. Staging first

Deploy to staging, run the full cashier journey there, then promote. Never run migrations against production without a backup. D1 Time Travel provides point-in-time recovery; also export with `npx wrangler d1 export levelx-cafe-db --remote --output backup.sql` before migrations.

## 7. Connect the desktop app

1. Build: `npm run dist -w @levelx/desktop` (produces an NSIS installer in `apps/desktop/release`).
2. Launch the app, sign in, open **Settings → Connection**.
3. Set API base URL to `https://api.levelxcafe.pk` and save. The value is stored in the Electron user-data `config.json`; it is not compiled into the app.
4. The title bar badge should show **Connected**.

## 8. Rollback

Worker deployments are versioned in the Cloudflare dashboard. D1 schema changes are forward-only; for a bad migration restore from a D1 Time Travel point or an exported SQL backup.

## Production checklist

- [ ] Demo passwords changed, unused accounts disabled
- [ ] D1 migration history verified
- [ ] R2 bucket bound and private
- [ ] Custom domain + HTTPS active
- [ ] Health endpoint monitored
- [ ] WAF/rate limiting in front of `/api/auth/login`
- [ ] Daily D1 backup or Time Travel enabled
- [ ] Receipt printer configured on the café PC

## Receipt printing on the caf� PC

- **System printer**: install the thermal printer's Windows driver, pick it under **Settings ? Receipt & Printer**, paper width 80 mm. Electron prints silently to the chosen device; no driver is bundled.
- **Network printer**: choose *Network ESC/POS (TCP 9100)*, enter the printer's LAN IP/hostname and port. No driver needed; ensure the PC can reach the printer. Printing is independent of payment success.
- Print test receipt verifies margins/toggles. If printing fails after a saved payment, use **Retry Print**.
