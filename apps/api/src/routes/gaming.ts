import { Hono } from "hono";
import { z } from "zod";
import { type Env, type Variables, audit, businessDate, fail, id, now, parsePagination, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

export function mountGaming(app: App): void {
  app.get("/stations", async (c) => {
    const rows = await c.env.DB.prepare(`SELECT s.*, cu.name AS assigned_customer FROM gaming_stations s
      LEFT JOIN customers cu ON cu.id=s.assigned_customer_id ORDER BY s.name`).all();
    return c.json({ stations: rows.results });
  });

  app.post("/stations", async (c) => {
    requirePermission(c, "gaming.manage");
    const b = z.object({
      name: z.string().min(1).max(80), type: z.string().max(80).optional(),
      hourlyRate: z.number().positive(), billingIntervalMin: z.number().int().min(1).max(1440).default(60),
    }).parse(await c.req.json());
    const t = now();
    const row = { id: id("st"), name: b.name, type: b.type ?? null, hourly_rate_paisa: Math.round(b.hourlyRate * 100), billing_interval_min: b.billingIntervalMin, status: "available", active: 1, created_at: t, updated_at: t };
    try {
      await c.env.DB.batch([
        c.env.DB.prepare("INSERT INTO gaming_stations(id,name,type,hourly_rate_paisa,billing_interval_min,status,active,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)")
          .bind(row.id, row.name, row.type, row.hourly_rate_paisa, row.billing_interval_min, row.status, row.active, row.created_at, row.updated_at),
        await audit(c, "station.create", "gaming_stations", row.id, undefined, row),
      ]);
    } catch { fail(409, "DUPLICATE_STATION", "Station name already exists"); }
    return c.json({ station: row }, 201);
  });

  app.patch("/stations/:id", async (c) => {
    requirePermission(c, "gaming.manage");
    const b = z.object({
      name: z.string().min(1).max(80).optional(), type: z.string().max(80).nullable().optional(),
      hourlyRate: z.number().positive().optional(), billingIntervalMin: z.number().int().min(1).max(1440).optional(),
      status: z.enum(["available", "occupied", "reserved", "maintenance"]).optional(),
      active: z.boolean().optional(),
    }).parse(await c.req.json());
    const old = await c.env.DB.prepare("SELECT * FROM gaming_stations WHERE id=?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!old) fail(404, "NOT_FOUND", "Station not found");
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE gaming_stations SET name=?,type=?,hourly_rate_paisa=?,billing_interval_min=?,status=?,active=?,updated_at=? WHERE id=?").bind(
        b.name ?? old.name, b.type !== undefined ? b.type : old.type,
        b.hourlyRate !== undefined ? Math.round(b.hourlyRate * 100) : old.hourly_rate_paisa,
        b.billingIntervalMin ?? old.billing_interval_min, b.status ?? old.status,
        b.active === undefined ? old.active : (b.active ? 1 : 0), now(), old.id,
      ),
      await audit(c, "station.update", "gaming_stations", String(old.id), old, b),
    ]);
    return c.json({ ok: true });
  });

  app.get("/gaming/sessions", async (c) => {
    const { limit, offset } = parsePagination(c);
    const status = c.req.query("status");
    const customerId = c.req.query("customerId");
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (status) { clauses.push("gs.status=?"); args.push(status); }
    if (customerId) { clauses.push("gs.customer_id=?"); args.push(customerId); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = await c.env.DB.prepare(`SELECT gs.*, s.name AS station_name, cu.name AS customer_name, b.bill_number
      FROM gaming_sessions gs JOIN gaming_stations s ON s.id=gs.station_id
      LEFT JOIN customers cu ON cu.id=gs.customer_id LEFT JOIN bills b ON b.id=gs.bill_id
      ${where} ORDER BY gs.started_at DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all();
    return c.json({ sessions: rows.results });
  });

  app.post("/gaming/sessions", async (c) => {
    requirePermission(c, "pos.sell");
    const b = z.object({ stationId: z.string(), customerId: z.string().optional(), note: z.string().max(300).optional() }).parse(await c.req.json());
    const station = await c.env.DB.prepare("SELECT * FROM gaming_stations WHERE id=?").bind(b.stationId).first<Record<string, unknown>>();
    if (!station) fail(404, "NOT_FOUND", "Station not found");
    if (station.status !== "available") fail(409, "STATION_BUSY", "Station is not available");
    const t = now();
    const sess = { id: id("gse"), station_id: station.id, customer_id: b.customerId ?? null, started_at: t, rate_snapshot_paisa: station.hourly_rate_paisa, status: "active", notes: b.note ?? null };
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO gaming_sessions(id,station_id,customer_id,started_at,rate_snapshot_paisa,status,notes,created_by) VALUES(?,?,?,?,?,?,?,?)")
        .bind(sess.id, sess.station_id, sess.customer_id, sess.started_at, sess.rate_snapshot_paisa, sess.status, sess.notes, c.get("principal").id),
      c.env.DB.prepare("UPDATE gaming_stations SET status='occupied', assigned_customer_id=?, session_started_at=?, updated_at=? WHERE id=?")
        .bind(sess.customer_id, t, t, station.id),
      await audit(c, "gaming.start", "gaming_sessions", sess.id, undefined, sess),
    ]);
    return c.json({ session: sess }, 201);
  });

  app.post("/gaming/sessions/:id/stop", async (c) => {
    requirePermission(c, "pos.sell");
    const sess = await c.env.DB.prepare(`SELECT gs.*, s.billing_interval_min AS interval_min FROM gaming_sessions gs
      JOIN gaming_stations s ON s.id=gs.station_id WHERE gs.id=?`).bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!sess) fail(404, "NOT_FOUND", "Session not found");
    if (sess.status !== "active") fail(409, "SESSION_NOT_ACTIVE", "Session is not active");
    const t = now();
    const elapsedMin = Math.max(1, Math.ceil((t - Number(sess.started_at)) / 60_000));
    const interval = Number(sess.interval_min);
    const billedMin = Math.ceil(elapsedMin / interval) * interval;
    const amount = Math.round((billedMin / 60) * Number(sess.rate_snapshot_paisa));
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE gaming_sessions SET ended_at=?, billed_minutes=?, amount_paisa=?, status='ended' WHERE id=?")
        .bind(t, billedMin, amount, sess.id),
      c.env.DB.prepare("UPDATE gaming_stations SET status='available', assigned_customer_id=NULL, session_started_at=NULL, updated_at=? WHERE id=?")
        .bind(t, sess.station_id),
      await audit(c, "gaming.stop", "gaming_sessions", String(sess.id), sess, { billedMin, amountPaisa: amount }),
    ]);
    return c.json({ session: { ...sess, ended_at: t, billed_minutes: billedMin, amount_paisa: amount, status: "ended" } });
  });

  app.post("/gaming/sessions/:id/add-to-bill", async (c) => {
    requirePermission(c, "pos.sell");
    const b = z.object({ billId: z.string().min(1) }).parse(await c.req.json());
    const sess = await c.env.DB.prepare("SELECT * FROM gaming_sessions WHERE id=?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!sess) fail(404, "NOT_FOUND", "Session not found");
    if (sess.status !== "ended") fail(409, "SESSION_NOT_ENDED", "Stop the session first");
    if (sess.bill_id) fail(409, "ALREADY_BILLED", "Session already added to a bill");
    const bill = await c.env.DB.prepare("SELECT * FROM bills WHERE id=? AND status='pending'").bind(b.billId).first<Record<string, unknown>>();
    if (!bill) fail(404, "NOT_FOUND", "Open bill not found");
    if (sess.customer_id && bill.customer_id && sess.customer_id !== bill.customer_id) {
      fail(409, "CUSTOMER_MISMATCH", "Session customer does not match bill customer");
    }
    const t = now();
    const lineTotal = Number(sess.amount_paisa);
    const newSubtotal = Number(bill.subtotal_paisa) + lineTotal;
    const newTotal = Number(bill.total_paisa) + lineTotal;
    try {
      await c.env.DB.batch([
        c.env.DB.prepare(`INSERT INTO bill_items(id,bill_id,product_id,name,unit_price_paisa,qty,discount_type,discount_value,discount_paisa,line_total_paisa,unit,is_custom,source_type,source_id,created_at)
          VALUES(?,?,NULL,?,?,1,'none',0,0,?,'session',0,'gaming_session',?,?)`)
          .bind(id("itm"), bill.id, `Gaming session - ${sess.station_id}`, lineTotal, lineTotal, sess.id, t),
        c.env.DB.prepare("UPDATE bills SET subtotal_paisa=?, total_paisa=?, updated_at=? WHERE id=?")
          .bind(newSubtotal, newTotal, t, bill.id),
        c.env.DB.prepare("UPDATE gaming_sessions SET status='billed', bill_id=? WHERE id=?").bind(bill.id, sess.id),
        await audit(c, "gaming.bill", "gaming_sessions", String(sess.id), undefined, { billId: bill.id, amountPaisa: lineTotal }),
      ]);
    } catch (e) {
      if (String(e).includes("UNIQUE constraint failed")) fail(409, "ALREADY_BILLED", "Session already added to a bill");
      throw e;
    }
    return c.json({ ok: true, addedPaisa: lineTotal, billId: bill.id, businessDate: businessDate(t, c.env.BUSINESS_TIMEZONE) });
  });
}
