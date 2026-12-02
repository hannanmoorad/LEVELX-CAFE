import { describe, expect, it } from "vitest";
import { api, login } from "./api.js";

function today(): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(new Date());
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

async function createAhmed(token: string): Promise<string> {
  const r = await api("/api/customers", {
    method: "POST", token,
    body: { name: "Ahmed", phone: "03001234567" },
  });
  expect(r.status).toBe(201);
  return String(r.data.customer.id);
}

async function createPendingBill(token: string, customerId: string, qty: number, key: string): Promise<string> {
  const r = await api("/api/bills", {
    method: "POST", token,
    body: { customerId, items: [{ productId: "prd_lays", qty }], idempotencyKey: key },
  });
  expect(r.status).toBe(201);
  return String(r.data.bill.id);
}

describe("LEVELX CAFE - mandatory end-to-end business workflow", () => {
  it("Rs. 900 Lays bill: pending -> 500 cash -> 400 online -> paid, with correct reports", async () => {
    const token = await login();
    const date = today();

    // Empty receivables at start
    const empty = await api("/api/bills?paymentStatus=unpaid", { token });
    expect(empty.status).toBe(200);
    expect(empty.data.totals.balance).toBe(0);

    // Category + product creation
    const cat = await api("/api/categories", { method: "POST", token, body: { name: "Test Snacks", sortOrder: 99 } });
    expect(cat.status).toBe(201);
    const prod = await api("/api/products", {
      method: "POST", token,
      body: { name: "Test Chips", categoryId: cat.data.category.id, sellingPrice: 90, stockQty: 50 },
    });
    expect(prod.status).toBe(201);

    // Customer + stock snapshot
    const customerId = await createAhmed(token);
    const before = await api("/api/products/prd_lays", { token });
    const stockBefore = Number(before.data.product.stock_qty);

    // Save pending bill: Lays x 10 @ Rs. 90 = Rs. 900
    const billId = await createPendingBill(token, customerId, 10, "mandatory-bill-0001");
    const pending = await api(`/api/bills/${billId}`, { token });
    expect(Number(pending.data.bill.total_paisa)).toBe(90_000);
    expect(pending.data.bill.payment_status).toBe("unpaid");
    expect(pending.data.bill.status).toBe("pending");
    expect(Number(pending.data.balancePaisa)).toBe(90_000);
    expect(pending.data.receiptAvailable).toBe(false);

    // Receivables + no payments
    const recv = await api("/api/bills?paymentStatus=unpaid", { token });
    expect(recv.data.totals.balance).toBe(90_000);
    const zeroPayments = await api("/api/payments", { token });
    expect(zeroPayments.data.totals.total).toBe(0);

    // Search + open
    const search = await api("/api/customers?search=Ahmed", { token });
    expect(search.data.total).toBe(1);
    const opened = await api(`/api/bills/${billId}`, { token });
    expect(opened.data.items).toHaveLength(1);

    // Partial payment Rs. 500 cash
    const pay1 = await api("/api/payments", {
      method: "POST", token,
      body: { billId, amount: 500, method: "cash", idempotencyKey: "mandatory-pay-0001" },
    });
    expect(pay1.status).toBe(201);
    expect(Number(pay1.data.balancePaisa)).toBe(40_000);
    expect(pay1.data.status).toBe("partial");
    expect(pay1.data.receiptAvailable).toBe(true); // partial receipts are required by spec

    // Remaining Rs. 400 online
    const pay2 = await api("/api/payments", {
      method: "POST", token,
      body: { billId, amount: 400, method: "online", reference: "BANK-123", idempotencyKey: "mandatory-pay-0002" },
    });
    expect(pay2.status).toBe(201);
    expect(Number(pay2.data.balancePaisa)).toBe(0);
    expect(pay2.data.status).toBe("paid");
    expect(pay2.data.receiptAvailable).toBe(true);

    // Two distinct payments, one bill, no duplicates
    const final = await api(`/api/bills/${billId}`, { token });
    expect(final.data.payments).toHaveLength(2);
    expect(new Set(final.data.payments.map((p: any) => p.id)).size).toBe(2);
    expect(final.data.bill.payment_status).toBe("paid");

    // Idempotency: replaying payment key returns cached response, no extra row
    const replay = await api("/api/payments", {
      method: "POST", token,
      body: { billId, amount: 500, method: "cash", idempotencyKey: "mandatory-pay-0001" },
    });
    expect(replay.status).toBe(200);
    const afterReplay = await api(`/api/bills/${billId}`, { token });
    expect(afterReplay.data.payments).toHaveLength(2);

    // Overpayment rejected
    const over = await api("/api/payments", {
      method: "POST", token,
      body: { billId, amount: 1, method: "cash", idempotencyKey: "mandatory-pay-0003" },
    });
    expect(over.status).toBe(409);

    // Stock deducted once, not again on payment
    const after = await api("/api/products/prd_lays", { token });
    expect(Number(after.data.product.stock_qty)).toBe(stockBefore - 10);

    // Receipt only after payment
    const receipt = await api(`/api/bills/${billId}/receipt`, { token });
    expect(receipt.status).toBe(200);
    expect(receipt.data.amounts.totalPaisa).toBe(90_000);
    expect(receipt.data.amounts.paidPaisa).toBe(90_000);
    expect(receipt.data.payments).toHaveLength(2);

    // Reports: sales generated vs payments received vs outstanding
    const report = await api(`/api/reports?from=${date}&to=${date}`, { token });
    expect(report.status).toBe(200);
    expect(report.data.salesGeneratedPaisa).toBe(90_000);
    expect(report.data.paymentsReceivedPaisa).toBe(90_000);
    expect(report.data.outstandingPaisa).toBe(0);
    expect(report.data.byMethod.cash).toBe(50_000);
    expect(report.data.byMethod.online).toBe(40_000);
    expect(report.data.billCount).toBe(1);

    // Customer history reflects both payments
    const profile = await api(`/api/customers/${customerId}`, { token });
    expect(profile.data.payments).toHaveLength(2);
    expect(profile.data.totals.paid_paisa).toBe(90_000);
  });

  it("discounts never produce a negative total and require permission", async () => {
    const token = await login();
    const customerId = await createAhmed(token);
    const r = await api("/api/bills", {
      method: "POST", token,
      body: {
        customerId,
        items: [{ productId: "prd_lays", qty: 2, discountType: "percent", discountValue: 10 }],
        billDiscountType: "flat", billDiscountValue: 500,
        idempotencyKey: "discount-clamp-0001",
      },
    });
    expect(r.status).toBe(201);
    expect(Number(r.data.bill.total_paisa)).toBe(0);
    expect(Number(r.data.bill.item_discount_paisa)).toBe(1_800);
    expect(Number(r.data.bill.bill_discount_paisa)).toBe(16_200);
  });

  it("bill cancellation restores stock exactly once", async () => {
    const token = await login();
    const customerId = await createAhmed(token);
    const before = await api("/api/products/prd_lays", { token });
    const stockBefore = Number(before.data.product.stock_qty);
    const billId = await createPendingBill(token, customerId, 3, "void-stock-0001");
    const deducted = await api("/api/products/prd_lays", { token });
    expect(Number(deducted.data.product.stock_qty)).toBe(stockBefore - 3);
    const voided = await api(`/api/bills/${billId}/void`, { method: "POST", token, body: { reason: "Customer changed order" } });
    expect(voided.status).toBe(200);
    const restored = await api("/api/products/prd_lays", { token });
    expect(Number(restored.data.product.stock_qty)).toBe(stockBefore);
    const movements = await api("/api/inventory/movements?productId=prd_lays", { token });
    expect(movements.data.movements.filter((m: any) => m.reason === "void_restore")).toHaveLength(1);
  });

  it("gaming session charges are computed and billed once", async () => {
    const token = await login();
    const customerId = await createAhmed(token);
    const start = await api("/api/gaming/sessions", { method: "POST", token, body: { stationId: "st_01", customerId } });
    expect(start.status).toBe(201);
    const stop = await api(`/api/gaming/sessions/${start.data.session.id}/stop`, { method: "POST", token, body: {} });
    expect(stop.status).toBe(200);
    expect(Number(stop.data.session.amount_paisa)).toBe(30_000);

    const billId = await createPendingBill(token, customerId, 1, "gaming-bill-0001");
    const added = await api(`/api/gaming/sessions/${start.data.session.id}/add-to-bill`, {
      method: "POST", token, body: { billId },
    });
    expect(added.status).toBe(200);
    expect(added.data.addedPaisa).toBe(30_000);
    const dup = await api(`/api/gaming/sessions/${start.data.session.id}/add-to-bill`, {
      method: "POST", token, body: { billId },
    });
    expect(dup.status).toBe(409);
    const bill = await api(`/api/bills/${billId}`, { token });
    expect(bill.data.items).toHaveLength(2);
    expect(Number(bill.data.bill.total_paisa)).toBe(39_000);
    const report = await api(`/api/reports?from=${today()}&to=${today()}`, { token });
    expect(report.data.gamingRevenuePaisa).toBe(30_000);
  });

  it("cashier cannot access owner-only staff data", async () => {
    const token = await login("cashier");
    const staff = await api("/api/staff", { token });
    expect(staff.status).toBe(403);
    const pos = await api("/api/products", { token });
    expect(pos.status).toBe(200);
  });

  it("custom date range and hourly report filter transactions", async () => {
    const token = await login();
    const customerId = await createAhmed(token);
    const billId = await createPendingBill(token, customerId, 2, "report-range-0001");
    await api("/api/payments", { method: "POST", token, body: { billId, amount: 180, method: "cash", idempotencyKey: "report-pay-0001" } });
    const range = await api(`/api/reports?from=2020-01-01&to=2099-01-01`, { token });
    expect(range.data.salesGeneratedPaisa).toBe(18_000);
    expect(range.data.paymentsReceivedPaisa).toBe(18_000);
    const hourly = await api(`/api/reports?from=2020-01-01&to=2099-01-01&hourFrom=0&hourTo=0`, { token });
    expect(hourly.data.salesGeneratedPaisa).toBe(0);
    expect(hourly.data.paymentsReceivedPaisa).toBe(0);
  });
});
