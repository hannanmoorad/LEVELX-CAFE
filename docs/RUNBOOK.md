# Runbook — LEVELX CAFE

## Daily opening

1. Start the café PC and launch LEVELX CAFE POS.
2. Confirm the title bar shows **Connected**.
3. Cashier signs in with username + PIN (owner/manager use password).
4. Check **Dashboard → Attention** for low stock and occupied stations.

## Daily closing

1. **Pending Receivables**: settle or note outstanding bills.
2. **Reports**: select today, record sales generated vs payments received.
3. Export CSV if required.
4. Sign out.

## Common issues

| Symptom | Action |
|---|---|
| "Offline — writes blocked" | Check internet and the health endpoint; no transaction was queued or synced. |
| Login rejected | Check username (case-insensitive) and PIN/password. After 8 failures the account is throttled for 15 minutes per isolate. |
| Product cannot be added to bill | Check stock and whether the product was archived; adjust stock in Inventory. |
| Payment rejected "balance changed" | Refresh the bill — another cashier likely collected a payment first; retry with the remaining balance. |
| Receipt button missing | Final receipts only exist when `paid == total`. |
| Station cannot start | Station is occupied/reserved/maintenance; stop the active session or change status. |
| Gaming charge duplicated | Impossible via API: `bill_items(source_type, source_id)` is unique. |

## Financial integrity checks

```sql
SELECT id, total_paisa, paid_paisa, (total_paisa - paid_paisa) AS balance
FROM bills WHERE status='pending' AND paid_paisa > total_paisa;  -- must be empty

SELECT p.id FROM payments p
JOIN bills b ON b.id=p.bill_id
WHERE p.status='active' AND p.amount_paisa > (b.total_paisa - (SELECT COALESCE(SUM(x.amount_paisa),0) FROM payments x WHERE x.bill_id=b.id AND x.status='active' AND x.received_at<=p.received_at));
-- must be empty
```

Run these after any manual DB intervention.
