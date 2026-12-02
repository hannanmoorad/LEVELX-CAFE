import { Hono } from "hono";
import { allocate, type AllocatableItem, type AllocatablePayment } from "../analytics.js";
import { type AppContext, type Env, type Variables, businessDate, fail, now, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

const GAMING_ID = "cat_gaming";
const GAMING_NAME = "GAMING SESSIONS";
const CUSTOM_ID = "cat_custom";
const CUSTOM_NAME = "CUSTOM ITEMS";

function params(c: AppContext): { from: string; to: string } {
  const today = businessDate(now(), c.env.BUSINESS_TIMEZONE);
  const from = c.req.query("from") ?? today;
  const to = c.req.query("to") ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) fail(400, "INVALID_DATE", "Dates must be YYYY-MM-DD");
  if (from > to) fail(400, "INVALID_RANGE", "from must be before to");
  return { from, to };
}

function hourOf(ts: number, tz: string): string {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ts));
  return `${(parts.find((p) => p.type === "hour")?.value ?? "00").padStart(2, "0")}:00`;
}

interface ItemRow {
  item_id: string;
  bill_id: string;
  bill_number: string;
  bill_date: string;
  created_at: number;
  customer_name: string | null;
  guest_name: string | null;
  payment_status: string;
  product_id: string | null;
  name: string;
  sku: string | null;
  qty: number;
  line_total_paisa: number;
  discount_paisa: number;
  source_type: string | null;
  category_id: string;
  category_name: string;
}

type ProductStat = {
  key: string; name: string; sku: string | null; qty: number;
  salesPaisa: number; paidPaisa: number; outstandingPaisa: number;
  receivedPaisa: number; discountsPaisa: number; paymentStatus: "paid" | "partial" | "pending";
};

type CategoryStat = {
  id: string; name: string; salesPaisa: number; receivedPaisa: number; outstandingPaisa: number;
  qty: number; transactions: number; discountsPaisa: number; avgOrderPaisa: number;
  products: ProductStat[]; daily: { date: string; salesPaisa: number; receivedPaisa: number }[];
  hourly: { hour: string; salesPaisa: number; receivedPaisa: number }[];
  paymentStatusBreakdown: { label: string; amountPaisa: number }[];
};

const ITEM_SELECT = `SELECT bi.id AS item_id, bi.bill_id, b.bill_number, b.business_date AS bill_date,
  b.created_at, cu.name AS customer_name, b.guest_name, b.payment_status,
  bi.product_id, bi.name, bi.sku, bi.qty, bi.line_total_paisa, bi.discount_paisa, bi.source_type,
  cat.id AS category_id, cat.name AS category_name
  FROM bill_items bi JOIN bills b ON b.id=bi.bill_id AND b.status='pending'
  LEFT JOIN customers cu ON cu.id=b.customer_id
  LEFT JOIN products p ON p.id=bi.product_id
  LEFT JOIN categories cat ON cat.id=p.category_id`;

async function fetchItems(c: AppContext, where: string, bindings: unknown[]): Promise<ItemRow[]> {
  const r = await c.env.DB.prepare(`${ITEM_SELECT} WHERE ${where}`).bind(...bindings).all();
  return r.results as unknown as ItemRow[];
}

function categoryOf(item: ItemRow): { id: string; name: string } {
  if (item.source_type === "gaming_session") return { id: GAMING_ID, name: GAMING_NAME };
  if (item.product_id) return { id: item.category_id || "uncategorised", name: item.category_name || "UNCATEGORISED" };
  return { id: CUSTOM_ID, name: CUSTOM_NAME };
}

function productKey(item: ItemRow): string {
  return item.product_id ?? `custom:${item.name}`;
}

function toAllocatable(items: ItemRow[]): AllocatableItem[] {
  return items.map((item) => ({ id: item.item_id, lineTotalPaisa: Number(item.line_total_paisa) }));
}

function groupByBill(items: ItemRow[]): Map<string, ItemRow[]> {
  const map = new Map<string, ItemRow[]>();
  for (const item of items) {
    const list = map.get(item.bill_id);
    if (list) list.push(item); else map.set(item.bill_id, [item]);
  }
  return map;
}

async function paymentsForBillIds(c: AppContext, from: string, to: string): Promise<Record<string, AllocatablePayment[]>> {
  const r = await c.env.DB.prepare(`SELECT p.id,p.bill_id,p.amount_paisa,p.received_at,p.business_date
    FROM payments p JOIN bills b ON b.id=p.bill_id AND b.status='pending'
    WHERE b.business_date BETWEEN ? AND ? AND p.business_date <= ? AND p.status='active'`).bind(from, to, to).all<Record<string, unknown>>();
  const map: Record<string, AllocatablePayment[]> = {};
  for (const p of r.results) {
    (map[String(p.bill_id)] ??= []).push({
      id: String(p.id), amountPaisa: Number(p.amount_paisa), receivedAt: Number(p.received_at), businessDate: String(p.business_date),
    });
  }
  return map;
}

async function paymentsInRange(c: AppContext, from: string, to: string): Promise<{ billId: string; payment: AllocatablePayment }[]> {
  const r = await c.env.DB.prepare(`SELECT p.id,p.bill_id,p.amount_paisa,p.received_at,p.business_date
    FROM payments p JOIN bills b ON b.id=p.bill_id AND b.status='pending'
    WHERE p.business_date BETWEEN ? AND ? AND p.status='active'`).bind(from, to).all<Record<string, unknown>>();
  return r.results.map((p) => ({
    billId: String(p.bill_id),
    payment: { id: String(p.id), amountPaisa: Number(p.amount_paisa), receivedAt: Number(p.received_at), businessDate: String(p.business_date) },
  }));
}

export async function buildCategoryReport(c: AppContext, from: string, to: string) {
  const categoryRows = await c.env.DB.prepare("SELECT id,name FROM categories ORDER BY sort_order,name").all<{ id: string; name: string }>();
  const categoryNames = new Map<string, string>(categoryRows.results.map((r) => [r.id, r.name]));
  categoryNames.set(GAMING_ID, GAMING_NAME);
  categoryNames.set(CUSTOM_ID, CUSTOM_NAME);

  const inRangeItems = await fetchItems(c, "b.business_date BETWEEN ? AND ?", [from, to]);
  const inRangeBills = groupByBill(inRangeItems);
  const rangePayments = await paymentsInRange(c, from, to);

  // Bills created earlier but paid in this period: include their received amounts.
  const outsideBillIds = [...new Set(rangePayments.map((p) => p.billId))].filter((id) => !inRangeBills.has(id));
  const outsideItems: ItemRow[] = [];
  for (let i = 0; i < outsideBillIds.length; i += 80) {
    const chunk = outsideBillIds.slice(i, i + 80);
    outsideItems.push(...await fetchItems(c, `b.id IN (${chunk.map(() => "?").join(",")})`, chunk));
  }
  const allItems = [...inRangeItems, ...outsideItems];
  const allByBill = groupByBill(allItems);
  const allItemById = new Map(allItems.map((item) => [item.item_id, item]));

  const billPayments = await paymentsForBillIds(c, from, to);
  const salesAlloc = new Map<string, ReturnType<typeof allocate>>();
  for (const [billId, rows] of inRangeBills) salesAlloc.set(billId, allocate(toAllocatable(rows), billPayments[billId] ?? []));

  const receivedByItem = new Map<string, { total: number; byDate: Map<string, number>; byHour: Map<string, number> }>();
  for (const { payment, billId } of rangePayments) {
    const rows = allByBill.get(billId);
    if (!rows) continue;
    const one = allocate(toAllocatable(rows), [payment]);
    const hk = hourOf(payment.receivedAt, c.env.BUSINESS_TIMEZONE);
    for (const [itemId, a] of one) {
      if (!a.paidPaisa) continue;
      const entry = receivedByItem.get(itemId) ?? { total: 0, byDate: new Map<string, number>(), byHour: new Map<string, number>() };
      entry.total += a.paidPaisa;
      for (const [date, amount] of a.receivedByDate) entry.byDate.set(date, (entry.byDate.get(date) ?? 0) + amount);
      entry.byHour.set(hk, (entry.byHour.get(hk) ?? 0) + a.paidPaisa);
      receivedByItem.set(itemId, entry);
    }
  }

  const report = new Map<string, CategoryStat>();
  const productsByCategory = new Map<string, Map<string, ProductStat>>();
  const dailyByCategory = new Map<string, Map<string, { salesPaisa: number; receivedPaisa: number }>>();
  const hourlyByCategory = new Map<string, Map<string, { salesPaisa: number; receivedPaisa: number }>>();
  const billsByCategory = new Map<string, Set<string>>();

  const ensureCategory = (id: string, name: string): CategoryStat => {
    let cat = report.get(id);
    if (!cat) {
      cat = { id, name, salesPaisa: 0, receivedPaisa: 0, outstandingPaisa: 0, qty: 0, transactions: 0, discountsPaisa: 0, avgOrderPaisa: 0, products: [], daily: [], hourly: [], paymentStatusBreakdown: [] };
      report.set(id, cat);
    }
    return cat;
  };
  for (const [id, name] of categoryNames) ensureCategory(id, name);

  const ensureProduct = (catId: string, item: ItemRow): ProductStat => {
    const map = productsByCategory.get(catId) ?? productsByCategory.set(catId, new Map()).get(catId)!;
    const key = productKey(item);
    let p = map.get(key);
    if (!p) {
      p = { key, name: item.name, sku: item.sku, qty: 0, salesPaisa: 0, paidPaisa: 0, outstandingPaisa: 0, receivedPaisa: 0, discountsPaisa: 0, paymentStatus: "pending" };
      map.set(key, p);
    }
    return p;
  };
  const addReceived = (item: ItemRow, cat: CategoryStat) => {
    const received = receivedByItem.get(item.item_id);
    if (!received) return;
    cat.receivedPaisa += received.total;
    const daily = dailyByCategory.get(cat.id) ?? dailyByCategory.set(cat.id, new Map()).get(cat.id)!;
    for (const [date, amount] of received.byDate) {
      const d = daily.get(date) ?? { salesPaisa: 0, receivedPaisa: 0 };
      d.receivedPaisa += amount;
      daily.set(date, d);
    }
    const hourly = hourlyByCategory.get(cat.id) ?? hourlyByCategory.set(cat.id, new Map()).get(cat.id)!;
    for (const [hk, amount] of received.byHour) {
      const h = hourly.get(hk) ?? { salesPaisa: 0, receivedPaisa: 0 };
      h.receivedPaisa += amount;
      hourly.set(hk, h);
    }
    const p = ensureProduct(cat.id, item);
    p.receivedPaisa += received.total;
    if (p.salesPaisa === 0 && p.qty === 0) p.paymentStatus = "paid";
  };

  for (const item of inRangeItems) {
    const info = categoryOf(item);
    const cat = ensureCategory(info.id, info.name);
    const alloc = salesAlloc.get(item.bill_id)?.get(item.item_id);
    const paid = alloc?.paidPaisa ?? 0;
    const outstanding = Math.max(0, Number(item.line_total_paisa) - paid);
    const received = receivedByItem.get(item.item_id)?.total ?? 0;

    cat.salesPaisa += Number(item.line_total_paisa);
    cat.outstandingPaisa += outstanding;
    cat.qty += Number(item.qty);
    cat.discountsPaisa += Number(item.discount_paisa);
    const bills = billsByCategory.get(cat.id) ?? billsByCategory.set(cat.id, new Set()).get(cat.id)!;
    bills.add(item.bill_id);

    const daily = dailyByCategory.get(cat.id) ?? dailyByCategory.set(cat.id, new Map()).get(cat.id)!;
    const day = daily.get(item.bill_date) ?? { salesPaisa: 0, receivedPaisa: 0 };
    day.salesPaisa += Number(item.line_total_paisa);
    daily.set(item.bill_date, day);
    const hourly = hourlyByCategory.get(cat.id) ?? hourlyByCategory.set(cat.id, new Map()).get(cat.id)!;
    const hk = hourOf(Number(item.created_at), c.env.BUSINESS_TIMEZONE);
    const hr = hourly.get(hk) ?? { salesPaisa: 0, receivedPaisa: 0 };
    hr.salesPaisa += Number(item.line_total_paisa);
    hourly.set(hk, hr);

    const p = ensureProduct(cat.id, item);
    p.qty += Number(item.qty);
    p.salesPaisa += Number(item.line_total_paisa);
    p.paidPaisa += paid;
    p.outstandingPaisa += outstanding;
    p.discountsPaisa += Number(item.discount_paisa);
    p.paymentStatus = outstanding === 0 ? "paid" : paid > 0 ? "partial" : "pending";
    addReceived(item, cat); // single place that adds receivedPaisa
  }

  // Payments in range against bills created before the range.
  for (const item of outsideItems) {
    const info = categoryOf(item);
    const cat = ensureCategory(info.id, info.name);
    const received = receivedByItem.get(item.item_id);
    if (!received) continue;
    cat.receivedPaisa += received.total;
    const daily = dailyByCategory.get(cat.id) ?? dailyByCategory.set(cat.id, new Map()).get(cat.id)!;
    for (const [date, amount] of received.byDate) {
      const d = daily.get(date) ?? { salesPaisa: 0, receivedPaisa: 0 };
      d.receivedPaisa += amount;
      daily.set(date, d);
    }
    const hourly = hourlyByCategory.get(cat.id) ?? hourlyByCategory.set(cat.id, new Map()).get(cat.id)!;
    for (const [hk, amount] of received.byHour) {
      const h = hourly.get(hk) ?? { salesPaisa: 0, receivedPaisa: 0 };
      h.receivedPaisa += amount;
      hourly.set(hk, h);
    }
    const p = ensureProduct(cat.id, item);
    p.receivedPaisa += received.total;
    if (p.qty === 0 && p.salesPaisa === 0) p.paymentStatus = "paid";
  }

  for (const cat of report.values()) {
    cat.transactions = billsByCategory.get(cat.id)?.size ?? 0;
    cat.avgOrderPaisa = cat.transactions ? Math.round(cat.salesPaisa / cat.transactions) : 0;
    cat.products = [...(productsByCategory.get(cat.id)?.values() ?? [])].sort((a, b) => b.qty - a.qty || b.salesPaisa - a.salesPaisa);
    cat.daily = [...(dailyByCategory.get(cat.id)?.entries() ?? [])].map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date));
    cat.hourly = [...(hourlyByCategory.get(cat.id)?.entries() ?? [])].map(([hour, v]) => ({ hour, ...v })).sort((a, b) => a.hour.localeCompare(b.hour));
    cat.paymentStatusBreakdown = [
      { label: "PAID", amountPaisa: cat.products.filter((p) => p.paymentStatus === "paid").reduce((s, p) => s + p.salesPaisa, 0) },
      { label: "PARTIAL", amountPaisa: cat.products.filter((p) => p.paymentStatus === "partial").reduce((s, p) => s + p.outstandingPaisa, 0) },
      { label: "PENDING", amountPaisa: cat.products.filter((p) => p.paymentStatus === "pending").reduce((s, p) => s + p.outstandingPaisa, 0) },
    ];
  }

  const list = [...report.values()].filter((cat) => cat.transactions > 0 || cat.salesPaisa > 0 || cat.receivedPaisa > 0)
    .sort((a, b) => b.salesPaisa - a.salesPaisa);
  return {
    period: { from, to },
    categories: list,
    totals: {
      salesPaisa: list.reduce((s, c) => s + c.salesPaisa, 0),
      receivedPaisa: list.reduce((s, c) => s + c.receivedPaisa, 0),
      outstandingPaisa: list.reduce((s, c) => s + c.outstandingPaisa, 0),
      qty: list.reduce((s, c) => s + c.qty, 0),
      discountsPaisa: list.reduce((s, c) => s + c.discountsPaisa, 0),
    },
    allocationMethod: "pro-rata by remaining item balance per payment, in received_at order",
  };
}

export function mountCategoryAnalytics(app: App): void {
  app.get("/reports/categories", async (c) => {
    requirePermission(c, "reports.view");
    const { from, to } = params(c);
    return c.json(await buildCategoryReport(c, from, to));
  });

  app.get("/reports/categories/:categoryId/products/:productKey", async (c) => {
    requirePermission(c, "reports.view");
    const { from, to } = params(c);
    const report = await buildCategoryReport(c, from, to);
    const cat = report.categories.find((x) => x.id === c.req.param("categoryId"));
    if (!cat) fail(404, "NOT_FOUND", "Category not found in the selected range");
    const product = cat.products.find((p) => p.key === c.req.param("productKey"));
    if (!product) fail(404, "NOT_FOUND", "Product not found in this category report");
    const items = await fetchItems(c, "b.business_date BETWEEN ? AND ?", [from, to]);
    const allPayments = await paymentsForBillIds(c, from, to);
    const byBill = groupByBill(items);
    const rows: Record<string, unknown>[] = [];
    for (const item of items) {
      const info = categoryOf(item);
      if (productKey(item) !== product.key || info.id !== cat.id) continue;
      const alloc = allocate(toAllocatable(byBill.get(item.bill_id) ?? []), allPayments[item.bill_id] ?? []).get(item.item_id);
      rows.push({
        billId: item.bill_id, billNumber: item.bill_number, createdAt: item.created_at,
        customer: item.customer_name ?? item.guest_name ?? "Guest", qty: item.qty,
        salesPaisa: Number(item.line_total_paisa), paidPaisa: alloc?.paidPaisa ?? 0,
        outstandingPaisa: alloc?.outstandingPaisa ?? 0, status: item.payment_status,
      });
    }
    return c.json({ product, category: { id: cat.id, name: cat.name }, period: { from, to }, bills: rows });
  });

  app.get("/reports/categories/:categoryId/export", async (c) => {
    requirePermission(c, "reports.view");
    const { from, to } = params(c);
    const report = await buildCategoryReport(c, from, to);
    const cat = report.categories.find((x) => x.id === c.req.param("categoryId"));
    if (!cat) fail(404, "NOT_FOUND", "Category not found in the selected range");
    if ((c.req.query("format") ?? "csv") === "json") return c.json(cat);
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [`LEVELX CAFE - ${cat.name} - ${from} to ${to}`];
    lines.push(`Sales generated,${cat.salesPaisa},Payments received,${cat.receivedPaisa},Outstanding,${cat.outstandingPaisa}`);
    lines.push("Product,Quantity,Sales(paisa),Paid(paisa),Outstanding(paisa),Discounts(paisa),Status");
    for (const p of cat.products) lines.push([esc(p.name), p.qty, p.salesPaisa, p.paidPaisa, p.outstandingPaisa, p.discountsPaisa, esc(p.paymentStatus)].join(","));
    c.header("Content-Type", "text/csv; charset=utf-8");
    c.header("Content-Disposition", `attachment; filename="levelx-${cat.name.replace(/\W+/g, "-").toLowerCase()}-${from}-${to}.csv"`);
    return c.body(lines.join("\n"));
  });
}
