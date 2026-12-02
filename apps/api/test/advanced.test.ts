import { describe, expect, it } from "vitest";
import { allocate } from "../src/analytics.js";
import { api, login } from "./api.js";

function today(): string {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

const TINY_PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==";

describe("payment allocation", () => {
  it("allocates a partial payment pro-rata and reconciles exactly", () => {
    const allocations = allocate(
      [{ id: "a", lineTotalPaisa: 30_000 }, { id: "b", lineTotalPaisa: 10_000 }],
      [{ id: "p1", amountPaisa: 15_000, receivedAt: 1, businessDate: "2026-12-02" }],
    );
    expect(allocations.get("a")!.paidPaisa).toBe(11_250);
    expect(allocations.get("b")!.paidPaisa).toBe(3_750);
    expect(allocations.get("a")!.outstandingPaisa).toBe(18_750);
    expect(allocations.get("b")!.outstandingPaisa).toBe(6_250);
    expect([...allocations.values()].reduce((s, a) => s + a.paidPaisa, 0)).toBe(15_000);
  });

  it("never exceeds item balance across successive payments", () => {
    const allocations = allocate(
      [{ id: "a", lineTotalPaisa: 9_000 }, { id: "b", lineTotalPaisa: 1_000 }],
      [
        { id: "p1", amountPaisa: 8_000, receivedAt: 1, businessDate: "2026-12-02" },
        { id: "p2", amountPaisa: 2_000, receivedAt: 2, businessDate: "2026-12-03" },
      ],
    );
    for (const a of allocations.values()) expect(a.outstandingPaisa).toBeGreaterThanOrEqual(0);
    expect([...allocations.values()].reduce((s, a) => s + a.paidPaisa, 0)).toBe(10_000);
    expect(allocations.get("a")!.receivedByDate.get("2026-12-03")).toBeGreaterThan(0);
  });
});

describe("category analytics, receipts and settings", () => {
  it("splits a multi-category partial payment without double counting sales", async () => {
    const token = await login("owner");
    const date = today();
    const customer = await api("/api/customers", { method: "POST", token, body: { name: "Analytics Customer", phone: "03009998888" } });
    const chips = await api("/api/products", { method: "POST", token, body: { name: "Analytics Chips", categoryId: "cat_chips", sellingPrice: 100, stockQty: 50 } });
    const drink = await api("/api/products", { method: "POST", token, body: { name: "Analytics Drink", categoryId: "cat_drinks", sellingPrice: 50, stockQty: 50 } });
    const bill = await api("/api/bills", {
      method: "POST", token,
      body: {
        customerId: customer.data.customer.id,
        items: [{ productId: chips.data.product.id, qty: 3 }, { productId: drink.data.product.id, qty: 2 }],
        idempotencyKey: "analytics-bill-0001",
      },
    });
    expect(bill.status).toBe(201);
    const billId = bill.data.bill.id;

    await api("/api/payments", { method: "POST", token, body: { billId, amount: 150, method: "cash", idempotencyKey: "analytics-pay-0001" } });

    const partial = await api(`/api/bills/${billId}/receipt`, { token });
    expect(partial.status).toBe(200);
    expect(partial.data.status).toBe("PARTIAL");
    expect(partial.data.payments).toHaveLength(1);
    expect(partial.data.amounts.balancePaisa).toBe(25_000);

    const first = await api(`/api/reports/categories?from=${date}&to=${date}`, { token });
    expect(first.status).toBe(200);
    const chipsCat = first.data.categories.find((c: any) => c.id === "cat_chips");
    const drinksCat = first.data.categories.find((c: any) => c.id === "cat_drinks");
    expect(chipsCat.salesPaisa).toBe(30_000);
    expect(drinksCat.salesPaisa).toBe(10_000);
    expect(chipsCat.receivedPaisa).toBe(11_250);
    expect(drinksCat.receivedPaisa).toBe(3_750);
    expect(first.data.totals.receivedPaisa).toBe(15_000);
    expect(first.data.totals.salesPaisa).toBe(40_000);

    await api("/api/payments", { method: "POST", token, body: { billId, amount: 250, method: "online", idempotencyKey: "analytics-pay-0002" } });
    const final = await api(`/api/reports/categories?from=${date}&to=${date}`, { token });
    expect(final.data.totals.salesPaisa).toBe(40_000); // sale never counted twice
    expect(final.data.totals.receivedPaisa).toBe(40_000);
    expect(final.data.totals.outstandingPaisa).toBe(0);
    const finalChips = final.data.categories.find((c: any) => c.id === "cat_chips");
    expect(finalChips.products[0].paymentStatus).toBe("paid");
    expect(finalChips.products[0].qty).toBe(3);

    const detail = await api(`/api/reports/categories/cat_chips/products/${chips.data.product.id}?from=${date}&to=${date}`, { token });
    expect(detail.status).toBe(200);
    expect(detail.data.bills).toHaveLength(1);
    expect(detail.data.bills[0].salesPaisa).toBe(30_000);

    const receipt = await api(`/api/bills/${billId}/receipt`, { token });
    expect(receipt.data.status).toBe("PAID");
    expect(receipt.data.payments).toHaveLength(2);
  });

  it("persists receipt customization in backend settings", async () => {
    const token = await login("owner");
    const saved = await api("/api/settings", {
      method: "PUT", token,
      body: { values: {
        receipt_name: "LEVELX TEST CAFE",
        receipt_footer_lines: ["Line one", "Line two"],
        receipt_show: { logo: false, sku: true, balance: false },
        printer_auto_print: false,
      } },
    });
    expect(saved.status).toBe(200);
    const read = await api("/api/settings", { token });
    const map = Object.fromEntries(read.data.settings.map((s: any) => [s.key, JSON.parse(s.value)]));
    expect(map.receipt_name).toBe("LEVELX TEST CAFE");
    expect(map.receipt_footer_lines).toEqual(["Line one", "Line two"]);
    expect(map.printer_auto_print).toBe(false);

    const logo = await api("/api/media/logo", { method: "POST", token, body: { dataUrl: TINY_PNG } });
    expect(logo.status).toBe(200);
    expect(logo.data.key).toBe("brand/logo.png");
  });
});
