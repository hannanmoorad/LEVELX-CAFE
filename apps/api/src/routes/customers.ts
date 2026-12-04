import { Hono } from "hono";
import { z } from "zod";
import { type Env, type Variables, audit, fail, id, now, parsePagination, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

const customerSchema = z.object({
  name: z.string().min(1).max(120),
  phone: z.string().max(30).optional().nullable(),
  email: z.string().max(120).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
  isWalkin: z.boolean().optional(),
});

export function mountCustomers(app: App): void {
  app.get("/customers", async (c) => {
    const { limit, offset } = parsePagination(c);
    const search = (c.req.query("search") ?? "").trim();
    const where = search ? "WHERE name LIKE ? OR phone LIKE ?" : "";
    const args = search ? [`%${search}%`, `%${search}%`] : [];
    const [rows, count] = await Promise.all([
      c.env.DB.prepare(`SELECT c.*,
        (SELECT COUNT(*) FROM bills b WHERE b.customer_id=c.id AND b.status='pending') AS pending_bills,
        (SELECT COALESCE(SUM(b.total_paisa - b.paid_paisa),0) FROM bills b WHERE b.customer_id=c.id AND b.status='pending') AS balance_paisa
        FROM customers c ${where} ORDER BY c.last_visit_at DESC, c.created_at DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all(),
      c.env.DB.prepare(`SELECT COUNT(*) AS n FROM customers c ${where}`).bind(...args).first<{ n: number }>(),
    ]);
    return c.json({ customers: rows.results, total: count?.n ?? 0 });
  });

  app.post("/customers", async (c) => {
    const b = customerSchema.parse(await c.req.json());
    requirePermission(c, "customers.manage");
    const phone = (b.phone ?? "").trim() || `NP-${id("p").slice(2, 10).toUpperCase()}`;
    if (!phone.startsWith("NP-")) {
      const existing = await c.env.DB.prepare("SELECT * FROM customers WHERE phone = ?").bind(phone).first<Record<string, unknown>>();
      if (existing) {
        return c.json({ customer: existing, existing: true, message: "Customer with this phone already exists" }, 200);
      }
    }
    const row = {
      id: id("cus"), name: b.name, phone, email: b.email ?? null, notes: b.notes ?? null,
      is_walkin: b.isWalkin ? 1 : 0, created_at: now(), last_visit_at: null,
    };
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO customers(id,name,phone,email,notes,is_walkin,created_at) VALUES(?,?,?,?,?,?,?)")
        .bind(row.id, row.name, row.phone, row.email, row.notes, row.is_walkin, row.created_at),
      await audit(c, "customer.create", "customers", row.id, undefined, row),
    ]);
    return c.json({ customer: row, existing: false }, 201);
  });

  app.get("/customers/:id", async (c) => {
    const cust = await c.env.DB.prepare("SELECT * FROM customers WHERE id=?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!cust) fail(404, "NOT_FOUND", "Customer not found");
    const [bills, payments, sessions, aggregates] = await Promise.all([
      c.env.DB.prepare("SELECT id,bill_number,total_paisa,paid_paisa,payment_status,status,business_date,created_at FROM bills WHERE customer_id=? ORDER BY created_at DESC LIMIT 200")
        .bind(cust.id).all(),
      c.env.DB.prepare("SELECT p.*, b.bill_number FROM payments p JOIN bills b ON b.id=p.bill_id WHERE b.customer_id=? ORDER BY p.received_at DESC LIMIT 200")
        .bind(cust.id).all(),
      c.env.DB.prepare("SELECT * FROM gaming_sessions WHERE customer_id=? ORDER BY started_at DESC LIMIT 200").bind(cust.id).all(),
      c.env.DB.prepare(`SELECT
        COALESCE(SUM(CASE WHEN status='pending' THEN total_paisa END),0) AS purchases_paisa,
        COALESCE(SUM(CASE WHEN status='pending' THEN total_paisa - paid_paisa END),0) AS outstanding_paisa,
        COALESCE((SELECT SUM(amount_paisa) FROM payments p JOIN bills b2 ON b2.id=p.bill_id WHERE b2.customer_id=? AND p.status='active'),0) AS paid_paisa
        FROM bills WHERE customer_id=?`).bind(cust.id, cust.id).first<Record<string, number>>(),
    ]);
    return c.json({
      customer: cust,
      bills: bills.results,
      payments: payments.results,
      gamingSessions: sessions.results,
      totals: aggregates ?? { purchases_paisa: 0, outstanding_paisa: 0, paid_paisa: 0 },
    });
  });

  app.patch("/customers/:id", async (c) => {
    requirePermission(c, "customers.manage");
    const b = customerSchema.partial().parse(await c.req.json());
    const old = await c.env.DB.prepare("SELECT * FROM customers WHERE id=?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!old) fail(404, "NOT_FOUND", "Customer not found");
    if (b.phone && b.phone !== old.phone) {
      const dup = await c.env.DB.prepare("SELECT id FROM customers WHERE phone=? AND id<>?").bind(b.phone, old.id).first();
      if (dup) fail(409, "DUPLICATE_PHONE", "Another customer already uses this phone number");
    }
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE customers SET name=?,phone=?,email=?,notes=?,is_walkin=? WHERE id=?").bind(
        b.name ?? old.name, b.phone ?? old.phone,
        b.email !== undefined ? b.email : old.email, b.notes !== undefined ? b.notes : old.notes,
        b.isWalkin === undefined ? old.is_walkin : (b.isWalkin ? 1 : 0), old.id,
      ),
      await audit(c, "customer.update", "customers", String(old.id), old, b),
    ]);
    return c.json({ ok: true });
  });
}
