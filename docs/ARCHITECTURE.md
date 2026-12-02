# Architecture — LEVELX CAFE

## Components

```
[Electron desktop app] ── IPC (token in OS safeStorage) ──> [Cloudflare Worker: Hono API]
        │                                                        │
   React renderer                                          D1 (SQLite) + R2 (images)
```

The renderer never holds the session token or calls the API directly in the packaged app: `electron/preload.cjs` exposes a narrow `api()` bridge, and `electron/main.cjs` adds the bearer header using a token encrypted with `safeStorage`. In browser dev mode the same client falls back to `fetch`, with CORS configured from `ALLOWED_ORIGINS`.

## Money

- Every amount is an **integer number of paisa**. There is no floating-point money anywhere in the API, DB or shared package.
- Discounts are computed server-side with basis-point arithmetic and clamped to `[0, base]`; bill discount is clamped to the post-item-discount subtotal; tax is applied after discounts; the final total can never be negative.
- Client-submitted totals are ignored. The server re-prices catalogue items from the products table.

## Financial state machine

- A bill starts `status = pending`, `payment_status = unpaid`. **No receipt is generated and no payment is recorded.**
- `POST /payments` uses a **single guarded INSERT**: it only inserts when `amount <= total - paid`, with a `UNIQUE(idempotency_key)` constraint. The subsequent balance update is guarded by `paid_paisa = <expected>` and an assertion statement that aborts the D1 batch if the guard fails.
- `payment_status` becomes `partial` or `paid` from the same batch. Payments are immutable rows; voiding inserts a `payment_voids` row and sets `status = 'voided'` — the original amount is never overwritten.
- Replaying an idempotency key returns the stored response, so double-clicks and retries cannot double-charge.
- Receipts are only served from `GET /bills/:id/receipt` when `paid == total`; reprinting reads the same stored bill and payment rows and creates no transaction.

## Inventory model (documented decision)

Stock is **deducted when the pending bill is created**, not when it is paid. Payment therefore never touches stock. Cancelling a bill restores stock and writes a `void_restore` movement. This avoids double deduction and keeps the ledger consistent with "a pending sale still commits the goods".

Because D1 has no interactive transactions, stock writes use `db.batch()` with:
1. a guarded `UPDATE products ... WHERE stock_qty >= qty`, and
2. an assertion statement (`INSERT INTO tx_assert(x) SELECT 1 WHERE <bad condition>`) that violates a CHECK constraint when the guard failed, rolling back the entire batch.

## Accounting separation

| Concept | Source |
|---|---|
| Sales generated | `bills.total_paisa` where `bills.status='pending'` and `business_date` in range |
| Payments received | `payments.amount_paisa` where `status='active'` and `business_date` in range |
| Outstanding | `sum(total - paid)` for pending bills |

The same amount can appear as revenue on one date and cash on another date — never as two revenues or two payments. `business_date` is pre-computed in Asia/Karachi so day grouping does not depend on UTC boundaries. Hourly filters convert timestamps with `Intl.DateTimeFormat` in the business timezone.

## Auth & permissions

- PBKDF2-SHA256 (WebCrypto) with per-secret salt; 210k iterations for passwords, 100k for PINs.
- Opaque session tokens stored hashed in D1, 12h expiry, revocable; cashiers sign in with username + PIN, managers with password.
- Permissions are stored per role and enforced server-side on every route; the UI only hides controls.
- Failed-login throttling is per Worker isolate (documented limitation); production should add Cloudflare WAF rules or Rate Limiting binding for global enforcement.
- Sensitive actions write to `audit_logs`.

## Offline behaviour

Online-first. A connection badge checks `/health` every 15 seconds. When offline, writes are blocked with an explicit banner; nothing is queued and nothing is claimed as synced. A real offline queue is intentionally out of scope.

## Known limitations

- Per-isolate login throttling is not global.
- Image upload exists in the API (R2) but the product form does not yet expose a file picker; image keys can be set via the API.
- Hourly report currently filters by whole hours, not arbitrary minute ranges.
- Print-to-PDF is implemented in the Electron main process; browser-dev printing uses the system print dialog only when the bridge is available.
