/**
 * Payment allocation for category/product analytics.
 *
 * A payment settles a whole bill, but reports need to attribute it to the
 * categories/products on that bill. We use a deterministic pro-rata method:
 * for each active payment (in received_at order), the amount is distributed
 * across bill items in proportion to each item's *remaining* balance at that
 * moment. Any rounding remainder is assigned to the last item with remaining
 * balance. The same algorithm is used for every report, so received amounts
 * always reconcile exactly with the payments table and never re-count sales.
 */

export interface AllocatableItem {
  id: string;
  lineTotalPaisa: number;
}

export interface AllocatablePayment {
  id: string;
  amountPaisa: number;
  receivedAt: number;
  businessDate: string;
}

export interface ItemAllocation {
  itemId: string;
  paidPaisa: number;
  outstandingPaisa: number;
  /** Received amount broken down by the payment's business date. */
  receivedByDate: Map<string, number>;
}

export function allocate(
  items: AllocatableItem[],
  payments: AllocatablePayment[],
): Map<string, ItemAllocation> {
  const result = new Map<string, ItemAllocation>();
  for (const item of items) {
    result.set(item.id, { itemId: item.id, paidPaisa: 0, outstandingPaisa: item.lineTotalPaisa, receivedByDate: new Map() });
  }
  const sorted = [...payments].sort((a, b) => a.receivedAt - b.receivedAt || a.id.localeCompare(b.id));
  for (const payment of sorted) {
    const remainingItems = items.filter((item) => (result.get(item.id)?.outstandingPaisa ?? 0) > 0);
    if (!remainingItems.length) break; // overpayment is impossible; defensive guard
    let totalRemaining = remainingItems.reduce((s, item) => s + (result.get(item.id)?.outstandingPaisa ?? 0), 0);
    let left = payment.amountPaisa;
    remainingItems.forEach((item, index) => {
      const allocation = result.get(item.id)!;
      const share = index === remainingItems.length - 1
        ? Math.min(allocation.outstandingPaisa, left)
        : Math.min(allocation.outstandingPaisa, Math.round((payment.amountPaisa * allocation.outstandingPaisa) / totalRemaining));
      allocation.outstandingPaisa -= share;
      allocation.paidPaisa += share;
      allocation.receivedByDate.set(payment.businessDate, (allocation.receivedByDate.get(payment.businessDate) ?? 0) + share);
      left -= share;
    });
    // Absorb any sub-paisa rounding remainder into the last item.
    const lastItem = remainingItems.at(-1);
    if (left > 0 && lastItem) {
      const last = result.get(lastItem.id)!;
      const absorb = Math.min(last.outstandingPaisa, left);
      last.outstandingPaisa -= absorb;
      last.paidPaisa += absorb;
      last.receivedByDate.set(payment.businessDate, (last.receivedByDate.get(payment.businessDate) ?? 0) + absorb);
    }
    totalRemaining = 0;
  }
  return result;
}
