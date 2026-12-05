import { Hono } from "hono";
import { z } from "zod";
import { computeDiscount, type DiscountInput } from "@levelx/shared";
import { type AppContext, type Env, type Variables, assertNot, audit, businessDate, fail, hashRequest, id, idempotencyStatement, idempotent, now, parsePagination, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

export const RECEIPT_DEFAULTS: Record<string, unknown> = {
  receipt_name: "LEVELX CAFE",
  receipt_tagline: "PREMIUM GAMING CAFE",
  receipt_address: "",
  receipt_phone: "",
  receipt_contact: "",
  receipt_logo_key: null,
  receipt_logo_size: 64,
  receipt_logo_align: "center",
  receipt_name_align: "center",
  receipt_header_align: "center",
  receipt_footer_align: "center",
  receipt_footer_lines: ["Thank you for visiting LEVELX CAFE!", "Enjoy your gaming experience."],
  receipt_social: "",
  receipt_show: {
    logo: true, storeName: true, address: true, phone: true, receiptNumber: true, billNumber: true,
    customerName: true, customerPhone: true, cashier: true, date: true, time: true, sku: false,
    qty: true, unitPrice: true, discount: true, subtotal: true, total: true, paid: true,
    balance: true, method: true, tagline: true,
  },
  receipt_font_size: 12,
  receipt_margins: 2,
  receipt_item_spacing: 3,
  receipt_width: 80,
  printer_auto_print: true,
  printer_connection: "system",
  printer_device_name: "",
  printer_network_host: "",
  printer_network_port: 9100,
};

const itemSchema = z.object({
  productId: z.string().optional(),
  name: z.string().max(120).optional(),
  sku: z.string().max(60).optional(),
  categoryId: z.string().optional(),
  qty: z.number().int().min(1).max(10000),
  unitPrice: z.number().min(0).optional(),       // only used for custom items
  costPrice: z.number().min(0).optional(),
  unit: z.string().max(20).optional(),
  discountType: z.enum(["none", "flat", "percent"]).default("none"),
  discountValue: z.number().min(0).default(0),
  note: z.string().max(500).optional(),
  sourceType: z.string().max(40).optional(),
  sourceId: z.string().max(80).optional(),
});

const billSchema = z.object({
  customerId: z.string().optional(),
  guestName: z.string().max(120).optional(),
  guestPhone: z.string().max(30).optional(),
  items: z.array(itemSchema).min(1).max(200),
  billDiscountType: z.enum(["none", "flat", "percent"]).default("none"),
  billDiscountValue: z.number().min(0).default(0),
  notes: z.string().max(2000).optional(),
  idempotencyKey: z.string().min(8).max(120),
});

interface Line {
  productId: string | null;
  name: string;
  sku: string | null;
  unitPricePaisa: number;
  qty: number;
  discount: DiscountInput;
  discountPaisa: number;
  lineTotalPaisa: number;
  unit: string;
  isCustom: number;
  note?: string;
  sourceType?: string;
  sourceId?: string;
}

async function setting(c: AppContext, key: string, fallback: unknown): Promise<unknown> {
  const r = await c.env.DB.prepare("SELECT value FROM settings WHERE key=?").bind(key).first<{ value: string }>();
  if (!r) return fallback;
  try { return JSON.parse(r.value); } catch { return r.value; }
}

export async function billDetail(c: AppContext, billId: string): Promise<Record<string, unknown> | null> {
  const bill = await c.env.DB.prepare(`SELECT b.*, u.name AS cashier_name, cu.name AS customer_name, cu.phone AS customer_phone
    FROM bills b LEFT JOIN users u ON u.id=b.created_by LEFT JOIN customers cu ON cu.id=b.customer_id WHERE b.id=?`)
    .bind(billId).first<Record<string, unknown>>();
  if (!bill) return null;
  const [items, payments] = await Promise.all([
    c.env.DB.prepare("SELECT * FROM bill_items WHERE bill_id=? ORDER BY created_at, rowid").bind(billId).all(),
    c.env.DB.prepare("SELECT p.*, u.name AS cashier_name FROM payments p JOIN users u ON u.id=p.received_by WHERE p.bill_id=? ORDER BY p.received_at")
      .bind(billId).all(),
  ]);
  const paid = payments.results.filter((p) => p.status === "active").reduce((s, p) => s + Number(p.amount_paisa), 0);
  const total = Number(bill.total_paisa);
  return {
    bill,
    items: items.results,
    payments: payments.results,
    balancePaisa: Math.max(0, total - paid),
    receiptAvailable: bill.status === "pending" && payments.results.some((p) => p.status === "active"),
  };
}

function billNumber(ts: number): string {
  const d = businessDate(ts).replace(/-/g, "");
  const rand = Array.from(crypto.getRandomValues(new Uint8Array(3))).map((b) => b.toString(16).padStart(2, "0")).join("").toUpperCase();
  return `LX-${d}-${rand}`;
}

export function mountBills(app: App): void {
  app.post("/bills", async (c) => {
    const principal = requirePermission(c, "pos.sell");
    const b = billSchema.parse(await c.req.json());
    const requestHash = await hashRequest(b);
    const cached = await idempotent(c, "bill.create", b.idempotencyKey, requestHash);
    if (cached) return c.json(cached);

    const t = now();
    const bd = businessDate(t, c.env.BUSINESS_TIMEZONE);
    let customerId: string | null = b.customerId ?? null;
    if (!customerId && b.guestPhone) {
      const found = await c.env.DB.prepare("SELECT id FROM customers WHERE phone=?").bind(b.guestPhone).first<{ id: string }>();
      if (found) customerId = found.id;
    }

    const ids = [...new Set(b.items.filter((i) => i.productId).map((i) => i.productId!))];
    const productRows = ids.length
      ? (await c.env.DB.prepare(`SELECT * FROM products WHERE id IN (${ids.map(() => "?").join(",")})`).bind(...ids).all()).results as unknown as Record<string, unknown>[]
      : [];
    const products = new Map(productRows.map((p) => [String(p.id), p]));

    const globalMax = Number(await setting(c, "default_discount_max_pct", 20));
    const hasItemDiscount = b.items.some((i) => i.discountType !== "none" && i.discountValue > 0);
    if (hasItemDiscount) requirePermission(c, "bills.discount.item");

    const lines: Line[] = [];
    for (const item of b.items) {
      let name = item.name?.trim() || "";
      let sku: string | null = item.sku ?? null;
      let unit = item.unit ?? "pcs";
      let isCustom = 0;
      let unitPricePaisa: number;
      let productId: string | null = null;

      if (item.productId) {
        const p = products.get(item.productId);
        if (!p) fail(400, "INVALID_PRODUCT", `Unknown product: ${item.productId}`);
        if (!p.active) fail(409, "PRODUCT_INACTIVE", `${p.name} is not active`);
        productId = String(p.id);
        name = String(p.name);
        sku = p.sku ? String(p.sku) : null;
        unit = String(p.unit);
        unitPricePaisa = Number(p.selling_price_paisa);
        if (item.discountType !== "none" && item.discountValue > 0 && !p.allow_discount) {
          fail(403, "DISCOUNT_NOT_ALLOWED", `Discounts are disabled for ${p.name}`);
        }
        const maxPct = p.max_discount_pct === null || p.max_discount_pct === undefined ? globalMax : Number(p.max_discount_pct);
        if (item.discountType === "percent" && item.discountValue > maxPct) requirePermission(c, "bills.discount.exceptional");
      } else {
        isCustom = 1;
        if (!name) fail(400, "INVALID_ITEM", "Custom items need a name");
        if (item.unitPrice === undefined || item.unitPrice <= 0) fail(400, "INVALID_ITEM", "Custom items need a price above zero");
        unitPricePaisa = Math.round(item.unitPrice * 100);
        if (item.costPrice !== undefined) requirePermission(c, "products.cost.view");
      }

      const base = unitPricePaisa * item.qty;
      const discount: DiscountInput = {
        type: item.discountType,
        value: item.discountValue,
        maxPaisa: item.productId ? undefined : base,
      };
      const discountPaisa = computeDiscount(base, discount);
      if (discountPaisa > 0 && item.productId) {
        const p = products.get(item.productId)!;
        const maxPct = p.max_discount_pct === null || p.max_discount_pct === undefined ? globalMax : Number(p.max_discount_pct);
        const effectivePct = item.discountType === "percent" ? item.discountValue : (discountPaisa / base) * 100;
        if (effectivePct > maxPct) requirePermission(c, "bills.discount.exceptional");
      }
      lines.push({
        productId, name, sku, unitPricePaisa, qty: item.qty, discount, discountPaisa,
        lineTotalPaisa: Math.max(0, base - discountPaisa), unit, isCustom,
        note: item.note, sourceType: item.sourceType, sourceId: item.sourceId,
      });
    }

    const subtotal = lines.reduce((s, l) => s + l.unitPricePaisa * l.qty, 0);
    const itemDiscount = lines.reduce((s, l) => s + l.discountPaisa, 0);
    const afterItem = Math.max(0, subtotal - itemDiscount);
    const billDiscount = computeDiscount(afterItem, { type: b.billDiscountType, value: b.billDiscountValue });
    if (billDiscount > 0) {
      requirePermission(c, "bills.discount.bill");
      if (b.billDiscountType === "percent" && b.billDiscountValue > globalMax) requirePermission(c, "bills.discount.exceptional");
    }
    const afterDiscount = Math.max(0, afterItem - billDiscount);
    const taxPercent = Number(await setting(c, "tax_percent", 0));
    const tax = Math.round((afterDiscount * taxPercent) / 100);
    const total = Math.max(0, afterDiscount + tax);

    const deductStock = (await setting(c, "stock_rule", "deduct_on_bill_create")) === "deduct_on_bill_create";
    const allowNegative = (await setting(c, "allow_negative_stock", false)) === true;
    const aggregated = new Map<string, number>();
    if (deductStock) {
      for (const l of lines) if (l.productId) aggregated.set(l.productId, (aggregated.get(l.productId) ?? 0) + l.qty);
    }

    const bid = id("bil");
    const statements = [
      c.env.DB.prepare(`INSERT INTO bills(id,bill_number,customer_id,guest_name,guest_phone,status,payment_status,subtotal_paisa,item_discount_paisa,bill_discount_paisa,tax_paisa,total_paisa,paid_paisa,notes,business_date,created_by,created_at,updated_at)
        VALUES(?,?,?,?,?,'pending','unpaid',?,?,?,?,?,0,?,?,?,?,?)`).bind(
        bid, billNumber(t), customerId, b.guestName ?? null, b.guestPhone ?? null,
        subtotal, itemDiscount, billDiscount, tax, total, b.notes ?? null, bd, principal.id, t, t,
      ),
    ];
    for (const [pid, qty] of aggregated) {
      statements.push(c.env.DB.prepare("UPDATE products SET stock_qty=stock_qty-?, updated_at=? WHERE id=? AND stock_qty>=?")
        .bind(qty, t, pid, qty));
      if (!allowNegative) statements.push(assertNot(c, "(SELECT stock_qty FROM products WHERE id=?) < 0", pid));
      statements.push(c.env.DB.prepare(
        "INSERT INTO stock_movements(id,product_id,delta_qty,reason,ref_id,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)",
      ).bind(id("stk"), pid, -qty, "sale", bid, "Bill " + bid, principal.id, t));
    }
    for (const l of lines) {
      statements.push(c.env.DB.prepare(`INSERT INTO bill_items(id,bill_id,product_id,name,sku,unit_price_paisa,qty,discount_type,discount_value,discount_paisa,line_total_paisa,unit,is_custom,source_type,source_id,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
        id("itm"), bid, l.productId, l.name, l.sku, l.unitPricePaisa, l.qty,
        l.discount.type, l.discount.value, l.discountPaisa, l.lineTotalPaisa, l.unit, l.isCustom,
        l.sourceType ?? null, l.sourceId ?? null, t,
      ));
    }
    if (customerId) statements.push(c.env.DB.prepare("UPDATE customers SET last_visit_at=? WHERE id=?").bind(t, customerId));
    statements.push(idempotencyStatement(c, "bill.create", b.idempotencyKey, requestHash, { pending: true }));
    statements.push(await audit(c, "bill.create", "bills", bid, undefined, { total_paisa: total, customerId }));

    try {
      await c.env.DB.batch(statements);
    } catch (e) {
      const cachedAfter = await idempotent(c, "bill.create", b.idempotencyKey, requestHash);
      if (cachedAfter) return c.json(cachedAfter);
      const msg = String(e);
      if (msg.includes("CHECK constraint failed") || msg.includes("stock_qty")) {
        fail(409, "INSUFFICIENT_STOCK", "One or more products do not have enough stock");
      }
      if (msg.includes("UNIQUE constraint failed")) {
        fail(409, "DUPLICATE_BILL", "Bill already created");
      }
      throw e;
    }

    const detail = await billDetail(c, bid);
    const savedResponse = { bill: detail?.bill, balancePaisa: detail?.balancePaisa };
    await c.env.DB.prepare("UPDATE idempotency_keys SET response_json=? WHERE key=?")
      .bind(JSON.stringify(savedResponse), `bill.create:${b.idempotencyKey}`).run();
    return c.json({ bill: detail?.bill, items: detail?.items, balancePaisa: detail?.balancePaisa, receiptAvailable: false }, 201);
  });

  app.get("/bills", async (c) => {
    const { limit, offset } = parsePagination(c);
    const clauses: string[] = [];
    const args: unknown[] = [];
    const search = (c.req.query("search") ?? "").trim();
    const status = c.req.query("status");
    const paymentStatus = c.req.query("paymentStatus");
    const customerId = c.req.query("customerId");
    const from = c.req.query("from");
    const to = c.req.query("to");
    if (search) { clauses.push("(b.bill_number LIKE ? OR cu.name LIKE ? OR cu.phone LIKE ? OR b.guest_name LIKE ?)"); args.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`); }
    if (status) { clauses.push("b.status = ?"); args.push(status); }
    if (paymentStatus) { clauses.push("b.payment_status = ?"); args.push(paymentStatus); }
    if (customerId) { clauses.push("b.customer_id = ?"); args.push(customerId); }
    if (from) { clauses.push("b.business_date >= ?"); args.push(from); }
    if (to) { clauses.push("b.business_date <= ?"); args.push(to); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const [rows, totals] = await Promise.all([
      c.env.DB.prepare(`SELECT b.*, cu.name AS customer_name, cu.phone AS customer_phone, u.name AS cashier_name,
        (SELECT COUNT(*) FROM payments p WHERE p.bill_id=b.id AND p.status='active') AS payment_count
        FROM bills b LEFT JOIN customers cu ON cu.id=b.customer_id LEFT JOIN users u ON u.id=b.created_by
        ${where} ORDER BY b.created_at DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all(),
      c.env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(total_paisa),0) AS total, COALESCE(SUM(total_paisa-paid_paisa),0) AS balance FROM bills b LEFT JOIN customers cu ON cu.id=b.customer_id ${where}`)
        .bind(...args).first<Record<string, number>>(),
    ]);
    return c.json({ bills: rows.results, totals, limit, offset });
  });

  app.get("/bills/:id", async (c) => {
    const detail = await billDetail(c, c.req.param("id"));
    if (!detail) fail(404, "NOT_FOUND", "Bill not found");
    return c.json(detail);
  });

  app.post("/bills/:id/void", async (c) => {
    requirePermission(c, "bills.void");
    const detail = await billDetail(c, c.req.param("id"));
    if (!detail) fail(404, "NOT_FOUND", "Bill not found");
    const bill = detail.bill as Record<string, unknown>;
    if (bill.status === "void") fail(409, "ALREADY_VOID", "Bill already cancelled");
    if (Number(bill.paid_paisa) > 0) fail(409, "PAID_BILL", "Void all payments before cancelling this bill");
    const body = z.object({ reason: z.string().min(3).max(500) }).parse(await c.req.json().catch(() => ({})));
    const t = now();
    const statements = [
      c.env.DB.prepare("UPDATE bills SET status='void', voided_at=?, voided_by=?, void_reason=?, updated_at=? WHERE id=?")
        .bind(t, c.get("principal").id, body.reason, t, bill.id),
    ];
    for (const item of detail.items as Record<string, unknown>[]) {
      if (item.product_id) {
        const qty = Number(item.qty);
        statements.push(c.env.DB.prepare("UPDATE products SET stock_qty=stock_qty+?, updated_at=? WHERE id=?").bind(qty, t, item.product_id));
        statements.push(c.env.DB.prepare(
          "INSERT INTO stock_movements(id,product_id,delta_qty,reason,ref_id,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)",
        ).bind(id("stk"), item.product_id, qty, "void_restore", String(bill.id), "Bill cancelled: " + body.reason, c.get("principal").id, t));
      }
    }
    statements.push(await audit(c, "bill.void", "bills", String(bill.id), bill, { reason: body.reason }));
    await c.env.DB.batch(statements);
    return c.json({ ok: true });
  });

  app.post("/bills/:id/settle-discount", async (c) => {
    requirePermission(c, "bills.discount.bill");
    const body = z.object({
      amount: z.number().positive().optional(),
      value: z.number().positive().optional(),
      type: z.enum(["flat", "percent"]).default("flat"),
    }).parse(await c.req.json());
    const detail = await billDetail(c, c.req.param("id"));
    if (!detail) fail(404, "NOT_FOUND", "Bill not found");
    const bill = detail.bill as Record<string, unknown>;
    if (bill.status === "void") fail(409, "VOID_BILL", "Cancelled bill cannot be discounted");
    const balance = Number(detail.balancePaisa ?? 0);
    const raw = body.value ?? body.amount;
    if (raw === undefined || raw <= 0) fail(400, "INVALID_DISCOUNT", "Discount value must be greater than zero");
    const discountPaisa = body.type === "percent"
      ? Math.min(balance, Math.round((balance * raw) / 100))
      : Math.round(raw * 100);
    if (discountPaisa <= 0) fail(400, "INVALID_DISCOUNT", "Discount amount must be greater than zero");
    if (discountPaisa > balance) fail(409, "DISCOUNT_TOO_LARGE", "Discount cannot exceed remaining balance");
    const newBillDiscount = Number(bill.bill_discount_paisa ?? 0) + discountPaisa;
    const newTotal = Number(bill.total_paisa ?? 0) - discountPaisa;
    if (newTotal < Number(bill.paid_paisa ?? 0)) fail(409, "DISCOUNT_TOO_LARGE", "Discount would go below paid amount");
    const t = now();
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE bills SET bill_discount_paisa=?, total_paisa=?, updated_at=? WHERE id=?").bind(newBillDiscount, newTotal, t, bill.id),
      await audit(c, "bill.discount.settle", "bills", String(bill.id), { bill_discount_paisa: bill.bill_discount_paisa, total_paisa: bill.total_paisa }, { bill_discount_paisa: newBillDiscount, total_paisa: newTotal, discount_paisa: discountPaisa, type: body.type, value: raw }),
    ]);
    const updated = await billDetail(c, String(bill.id));
    return c.json({ ok: true, balancePaisa: updated?.balancePaisa ?? Math.max(0, newTotal - Number(bill.paid_paisa ?? 0)), totalPaisa: newTotal, discountPaisa });
  });

  app.get("/bills/:id/receipt", async (c) => {
    const detail = await billDetail(c, c.req.param("id"));
    if (!detail) fail(404, "NOT_FOUND", "Bill not found");
    const rows = await c.env.DB.prepare("SELECT key,value FROM settings").all<{ key: string; value: string }>();
    const saved: Record<string, unknown> = {};
    for (const r of rows.results) { try { saved[r.key] = JSON.parse(r.value); } catch { saved[r.key] = r.value; } }
    const settings = { ...RECEIPT_DEFAULTS, ...saved };
    const active = (detail.payments as Record<string, unknown>[]).filter((p) => p.status === "active")
      .sort((a, b) => Number(a.received_at) - Number(b.received_at));
    if (!active.length) fail(409, "RECEIPT_NOT_READY", "A receipt is available once at least one payment has been recorded");
    const bill = detail.bill as Record<string, unknown>;
    const lastId = active[active.length - 1]?.id;
    const cashierName = String(bill.cashier_name ?? "");
    const footerLines = Array.isArray(settings.receipt_footer_lines) ? settings.receipt_footer_lines : [String(settings.receipt_footer_lines ?? "")];
    return c.json({
      brand: {
        name: String(settings.receipt_name ?? settings.cafe_name ?? "LEVELX CAFE"),
        footer: footerLines.join("\n"),
        currency: String(settings.currency_symbol ?? "Rs."),
        width: Number(settings.receipt_width ?? 80),
      },
      receiptSettings: settings,
      receiptNumber: `RCP-${String(bill.bill_number).replace(/^LX-/, "")}`,
      billNumber: bill.bill_number,
      status: detail.balancePaisa === 0 ? "PAID" : "PARTIAL",
      customer: { name: bill.customer_name ?? bill.guest_name ?? "Guest", phone: bill.customer_phone ?? bill.guest_phone ?? "" },
      items: detail.items,
      amounts: {
        subtotal_paisa: bill.subtotal_paisa, item_discount_paisa: bill.item_discount_paisa,
        bill_discount_paisa: bill.bill_discount_paisa, tax_paisa: bill.tax_paisa,
        total_paisa: bill.total_paisa, paid_paisa: bill.paid_paisa, balance_paisa: detail.balancePaisa,
      },
      payments: active.map((p) => ({
        amount_paisa: p.amount_paisa, method: p.method, reference: p.reference,
        received_at: p.received_at, cashier: p.cashier_name, isCurrent: p.id === lastId,
      })),
      cashier: cashierName,
      createdAt: bill.created_at,
    });
  });
}
