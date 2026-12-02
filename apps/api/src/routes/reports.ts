import { Hono } from "hono";
import { type AppContext, type Env, type Variables, businessDate, fail, now, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

interface ReportQuery {
  from: string;
  to: string;
  hourFrom?: number;
  hourTo?: number;
}

function params(c: AppContext): ReportQuery {
  const today = businessDate(now(), c.env.BUSINESS_TIMEZONE);
  const from = c.req.query("from") ?? today;
  const to = c.req.query("to") ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !/^\d{4}-\d{2}-\d{2}$/.test(to)) {
    fail(400, "INVALID_DATE", "Dates must be YYYY-MM-DD");
  }
  if (from > to) fail(400, "INVALID_RANGE", "from must be before to");
  const hourFrom = c.req.query("hourFrom") === undefined ? undefined : Number(c.req.query("hourFrom"));
  const hourTo = c.req.query("hourTo") === undefined ? undefined : Number(c.req.query("hourTo"));
  if (hourFrom !== undefined && (hourFrom < 0 || hourFrom > 23)) fail(400, "INVALID_HOUR", "hourFrom must be 0-23");
  if (hourTo !== undefined && (hourTo < 0 || hourTo > 23)) fail(400, "INVALID_HOUR", "hourTo must be 0-23");
  return { from, to, hourFrom, hourTo };
}

function hourOf(ts: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ts));
  return Number(parts.find((p) => p.type === "hour")?.value ?? "0");
}

export async function buildReport(c: AppContext, q: ReportQuery): Promise<Record<string, unknown>> {
  const tz = c.env.BUSINESS_TIMEZONE;
  const [billRows, paymentRows, itemRows, outstanding] = await Promise.all([
    c.env.DB.prepare(`SELECT b.*, cu.name AS customer_name FROM bills b LEFT JOIN customers cu ON cu.id=b.customer_id
      WHERE b.status='pending' AND b.business_date BETWEEN ? AND ?`).bind(q.from, q.to).all<Record<string, unknown>>(),
    c.env.DB.prepare(`SELECT p.*, b.bill_number, cu.name AS customer_name FROM payments p
      JOIN bills b ON b.id=p.bill_id LEFT JOIN customers cu ON cu.id=b.customer_id
      WHERE p.status='active' AND p.business_date BETWEEN ? AND ?`).bind(q.from, q.to).all<Record<string, unknown>>(),
    c.env.DB.prepare(`SELECT bi.*, p.name AS product_name, cat.name AS category_name FROM bill_items bi
      JOIN bills b ON b.id=bi.bill_id AND b.status='pending'
      LEFT JOIN products p ON p.id=bi.product_id LEFT JOIN categories cat ON cat.id=p.category_id
      WHERE b.business_date BETWEEN ? AND ?`).bind(q.from, q.to).all<Record<string, unknown>>(),
    c.env.DB.prepare(`SELECT COALESCE(SUM(total_paisa - paid_paisa),0) AS balance FROM bills WHERE status='pending' AND business_date<=?`)
      .bind(q.to).first<{ balance: number }>(),
  ]);

  const inHours = (ts: number) => {
    if (q.hourFrom === undefined && q.hourTo === undefined) return true;
    const h = hourOf(Number(ts), tz);
    return h >= (q.hourFrom ?? 0) && h <= (q.hourTo ?? 23);
  };
  const bills = billRows.results.filter((b) => inHours(b.created_at as number));
  const payments = paymentRows.results.filter((p) => inHours(p.received_at as number));
  const billIds = new Set(bills.map((b) => String(b.id)));
  const items = itemRows.results.filter((i) => billIds.has(String(i.bill_id)));

  const sum = (arr: Record<string, unknown>[], key: string) => arr.reduce((s, r) => s + Number(r[key] ?? 0), 0);
  const salesGenerated = sum(bills, "total_paisa");
  const paymentsReceived = sum(payments, "amount_paisa");
  const discountsPaisa = sum(bills, "item_discount_paisa") + sum(bills, "bill_discount_paisa");
  const taxPaisa = sum(bills, "tax_paisa");

  const byMethod: Record<string, number> = {};
  for (const p of payments) byMethod[String(p.method)] = (byMethod[String(p.method)] ?? 0) + Number(p.amount_paisa);

  const byCategory: Record<string, number> = {};
  const byProduct: Record<string, { name: string; qty: number; revenuePaisa: number }> = {};
  let gamingRevenuePaisa = 0;
  let customRevenuePaisa = 0;
  for (const i of items) {
    const revenue = Number(i.line_total_paisa);
    const cat = String(i.category_name ?? (i.source_type === "gaming_session" ? "GAMING" : "CUSTOM ITEMS"));
    byCategory[cat] = (byCategory[cat] ?? 0) + revenue;
    const key = String(i.product_id ?? `custom:${i.name}`);
    const entry = byProduct[key] ?? { name: String(i.name), qty: 0, revenuePaisa: 0 };
    entry.qty += Number(i.qty);
    entry.revenuePaisa += revenue;
    byProduct[key] = entry;
    if (i.source_type === "gaming_session") gamingRevenuePaisa += revenue;
    if (i.is_custom === 1) customRevenuePaisa += revenue;
  }

  const daily: Record<string, { salesPaisa: number; paymentsPaisa: number; bills: number }> = {};
  const ensure = (d: string) => (daily[d] ??= { salesPaisa: 0, paymentsPaisa: 0, bills: 0 });
  for (const b of bills) { const d = String(b.business_date); ensure(d).salesPaisa += Number(b.total_paisa); ensure(d).bills += 1; }
  for (const p of payments) { const d = String(p.business_date); ensure(d).paymentsPaisa += Number(p.amount_paisa); }

  const hourly: Record<string, { salesPaisa: number; paymentsPaisa: number; bills: number }> = {};
  const ensureH = (h: string) => (hourly[h] ??= { salesPaisa: 0, paymentsPaisa: 0, bills: 0 });
  for (const b of bills) { const h = String(hourOf(Number(b.created_at), tz)).padStart(2, "0"); ensureH(h).salesPaisa += Number(b.total_paisa); ensureH(h).bills += 1; }
  for (const p of payments) { const h = String(hourOf(Number(p.received_at), tz)).padStart(2, "0"); ensureH(h).paymentsPaisa += Number(p.amount_paisa); }

  const transactions = [
    ...bills.map((b) => ({ type: "sale", id: b.bill_number, at: b.created_at, customer: b.customer_name ?? b.guest_name ?? "Guest", amountPaisa: Number(b.total_paisa) })),
    ...payments.map((p) => ({ type: "payment", id: p.bill_number, at: p.received_at, customer: p.customer_name ?? "Guest", amountPaisa: Number(p.amount_paisa), method: p.method })),
  ].sort((a, b) => Number(b.at) - Number(a.at));

  return {
    period: { from: q.from, to: q.to, hourFrom: q.hourFrom ?? null, hourTo: q.hourTo ?? null },
    salesGeneratedPaisa: salesGenerated,
    paymentsReceivedPaisa: paymentsReceived,
    outstandingPaisa: outstanding?.balance ?? 0,
    billCount: bills.length,
    customerCount: new Set([...bills, ...payments].map((r) => String(r.customer_name ?? r.guest_name ?? "Guest"))).size,
    discountsPaisa,
    taxPaisa,
    byMethod,
    byCategory,
    byProduct: Object.entries(byProduct).map(([id, v]) => ({ id, ...v })).sort((a, b) => b.revenuePaisa - a.revenuePaisa),
    daily: Object.entries(daily).map(([date, v]) => ({ date, ...v })).sort((a, b) => a.date.localeCompare(b.date)),
    hourly: Object.entries(hourly).map(([hour, v]) => ({ hour: `${hour}:00`, ...v })).sort((a, b) => a.hour.localeCompare(b.hour)),
    gamingRevenuePaisa,
    customRevenuePaisa,
    transactions,
  };
}

export function mountReports(app: App): void {
  app.get("/reports", async (c) => {
    requirePermission(c, "reports.view");
    return c.json(await buildReport(c, params(c)));
  });

  app.get("/reports/export", async (c) => {
    requirePermission(c, "reports.view");
    const report = await buildReport(c, params(c));
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = ["type,reference,date,customer,amount_paisa,method"];
    for (const t of report.transactions as Record<string, unknown>[]) {
      lines.push([esc(t.type), esc(t.id), esc(new Date(Number(t.at)).toISOString()), esc(t.customer), esc(t.amountPaisa), esc(t.method ?? "")].join(","));
    }
    c.header("Content-Type", "text/csv; charset=utf-8");
    const period = report.period as { from: string; to: string };
    c.header("Content-Disposition", `attachment; filename="levelx-report-${period.from}-${period.to}.csv"`);
    return c.body(lines.join("\n"));
  });
}
