import { Hono } from "hono";
import { z } from "zod";
import { type Env, type Variables, assertNot, audit, businessDate, fail, hashRequest, id, idempotencyStatement, idempotent, now, parsePagination, requirePermission } from "../lib.js";
import { billDetail } from "./bills.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

const paymentSchema = z.object({
  billId: z.string().min(1),
  amount: z.number().positive().max(100_000_000),
  method: z.string().min(1).max(40),
  reference: z.string().max(120).optional(),
  note: z.string().max(500).optional(),
  idempotencyKey: z.string().min(8).max(120),
});

export function mountPayments(app: App): void {
  app.get("/payment-methods", async (c) => {
    const rows = await c.env.DB.prepare("SELECT * FROM payment_methods WHERE active=1 ORDER BY sort_order").all();
    return c.json({ methods: rows.results });
  });

  app.get("/payments", async (c) => {
    const { limit, offset } = parsePagination(c);
    const clauses = ["p.status='active'"];
    const args: unknown[] = [];
    const method = c.req.query("method");
    const from = c.req.query("from");
    const to = c.req.query("to");
    const billId = c.req.query("billId");
    if (method) { clauses.push("p.method=?"); args.push(method); }
    if (from) { clauses.push("p.business_date>=?"); args.push(from); }
    if (to) { clauses.push("p.business_date<=?"); args.push(to); }
    if (billId) { clauses.push("p.bill_id=?"); args.push(billId); }
    const where = `WHERE ${clauses.join(" AND ")}`;
    const [rows, totals] = await Promise.all([
      c.env.DB.prepare(`SELECT p.*, b.bill_number, u.name AS customer_name, us.name AS cashier_name
        FROM payments p JOIN bills b ON b.id=p.bill_id LEFT JOIN customers u ON u.id=b.customer_id LEFT JOIN users us ON us.id=p.received_by
        ${where} ORDER BY p.received_at DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all(),
      c.env.DB.prepare(`SELECT COUNT(*) AS n, COALESCE(SUM(amount_paisa),0) AS total FROM payments p ${where}`).bind(...args).first<Record<string, number>>(),
    ]);
    return c.json({ payments: rows.results, totals, limit, offset });
  });

  app.post("/payments", async (c) => {
    const principal = requirePermission(c, "payments.receive");
    const b = paymentSchema.parse(await c.req.json());
    const requestHash = await hashRequest(b);
    const cached = await idempotent(c, "payment.receive", b.idempotencyKey, requestHash);
    if (cached) return c.json(cached);

    const method = await c.env.DB.prepare("SELECT key FROM payment_methods WHERE key=? AND active=1").bind(b.method).first();
    if (!method) fail(400, "INVALID_METHOD", "Unknown or inactive payment method");

    const detail = await billDetail(c, b.billId);
    if (!detail) fail(404, "NOT_FOUND", "Bill not found");
    const bill = detail.bill as Record<string, unknown>;
    if (bill.status !== "pending") fail(409, "BILL_NOT_PENDING", "This bill cannot receive payments");
    const amount = Math.round(b.amount * 100);
    const paidBefore = Number(bill.paid_paisa);
    const balance = Math.max(0, Number(bill.total_paisa) - paidBefore);
    if (amount > balance) fail(409, "OVERPAYMENT", `Remaining balance is ${balance} paisa`);
    const newPaid = paidBefore + amount;
    const t = now();
    const bd = businessDate(t, c.env.BUSINESS_TIMEZONE);
    const pid = id("pay");

    const insert = c.env.DB.prepare(`INSERT INTO payments(id,bill_id,amount_paisa,method,reference,received_by,received_at,business_date,idempotency_key,status,note)
      SELECT ?, b.id, ?, ?, ?, ?, ?, ?, ?, 'active', ?
      FROM bills b WHERE b.id=? AND b.status='pending' AND ? <= (b.total_paisa - b.paid_paisa)`)
      .bind(pid, amount, b.method, b.reference ?? null, principal.id, t, bd, b.idempotencyKey, b.note ?? null, b.billId, amount);

    const statements = [
      insert,
      c.env.DB.prepare(`UPDATE bills SET paid_paisa=?, payment_status=CASE WHEN ? >= total_paisa THEN 'paid' ELSE 'partial' END, updated_at=?
        WHERE id=? AND paid_paisa=?`).bind(newPaid, newPaid, t, b.billId, paidBefore),
      assertNot(c, "(SELECT paid_paisa FROM bills WHERE id=?) <> ?", b.billId, newPaid),
      idempotencyStatement(c, "payment.receive", b.idempotencyKey, requestHash, { pending: true }),
      await audit(c, "payment.receive", "payments", pid, { paidBefore }, { amountPaisa: amount, method: b.method, billId: b.billId }),
    ];

    try {
      const results = await c.env.DB.batch(statements);
      if (Number(results[0]?.meta?.changes ?? 0) !== 1) {
        await c.env.DB.prepare("DELETE FROM idempotency_keys WHERE key=?").bind(`payment.receive:${b.idempotencyKey}`).run();
        fail(409, "PAYMENT_REJECTED", "Bill balance changed. Please retry.");
      }
    } catch (e) {
      if (e instanceof Error && "status" in e) throw e;
      const cachedAfter = await idempotent(c, "payment.receive", b.idempotencyKey, requestHash);
      if (cachedAfter) return c.json(cachedAfter);
      if (String(e).includes("UNIQUE constraint failed")) {
        const winner = await idempotent(c, "payment.receive", b.idempotencyKey, requestHash);
        if (winner) return c.json(winner);
      }
      throw e;
    }

    const after = await billDetail(c, b.billId);
    const response = {
      payment: (after?.payments as Record<string, unknown>[]).find((p) => p.id === pid),
      bill: after?.bill,
      balancePaisa: after?.balancePaisa,
      status: after?.bill && (after.bill as Record<string, unknown>).payment_status,
      receiptAvailable: after?.receiptAvailable,
    };
    await c.env.DB.prepare("UPDATE idempotency_keys SET response_json=? WHERE key=?")
      .bind(JSON.stringify(response), `payment.receive:${b.idempotencyKey}`).run();
    return c.json(response, 201);
  });

  app.post("/payments/:id/void", async (c) => {
    requirePermission(c, "payments.void");
    const b = z.object({ reason: z.string().min(3).max(500) }).parse(await c.req.json());
    const payment = await c.env.DB.prepare("SELECT * FROM payments WHERE id=?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!payment) fail(404, "NOT_FOUND", "Payment not found");
    if (payment.status === "voided") fail(409, "ALREADY_VOIDED", "Payment already voided");
    const t = now();
    const bill = await c.env.DB.prepare("SELECT * FROM bills WHERE id=?").bind(payment.bill_id).first<Record<string, unknown>>();
    if (!bill) fail(404, "NOT_FOUND", "Bill not found");
    const newPaid = Math.max(0, Number(bill.paid_paisa) - Number(payment.amount_paisa));
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO payment_voids(id,payment_id,reason,voided_by,voided_at) VALUES(?,?,?,?,?)")
        .bind(id("pvd"), payment.id, b.reason, c.get("principal").id, t),
      c.env.DB.prepare("UPDATE payments SET status='voided' WHERE id=?").bind(payment.id),
      c.env.DB.prepare(`UPDATE bills SET paid_paisa=?, payment_status=CASE WHEN ?<=0 THEN 'unpaid' WHEN ?>=total_paisa THEN 'paid' ELSE 'partial' END, updated_at=? WHERE id=?`)
        .bind(newPaid, newPaid, newPaid, t, bill.id),
      await audit(c, "payment.void", "payments", String(payment.id), payment, { reason: b.reason }),
    ]);
    return c.json({ ok: true, balancePaisa: Number(bill.total_paisa) - newPaid });
  });
}
