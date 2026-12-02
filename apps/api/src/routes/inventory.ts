import { Hono } from "hono";
import { z } from "zod";
import { type Env, type Variables, assertNot, audit, fail, id, now, parsePagination, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

export function mountInventory(app: App): void {
  app.get("/inventory/summary", async (c) => {
    const [products, low, value] = await Promise.all([
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE active=1").first<{ n: number }>(),
      c.env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE active=1 AND stock_qty<=low_stock_at").first<{ n: number }>(),
      c.env.DB.prepare("SELECT COALESCE(SUM(stock_qty*purchase_price_paisa),0) AS v FROM products WHERE active=1").first<{ v: number }>(),
    ]);
    return c.json({ productCount: products?.n ?? 0, lowStockCount: low?.n ?? 0, stockValuePaisa: value?.v ?? 0 });
  });

  app.get("/inventory/low-stock", async (c) => {
    const rows = await c.env.DB.prepare("SELECT id,name,sku,stock_qty,low_stock_at,unit FROM products WHERE active=1 AND stock_qty<=low_stock_at ORDER BY stock_qty, name").all();
    return c.json({ products: rows.results });
  });

  app.get("/inventory/movements", async (c) => {
    const { limit, offset } = parsePagination(c);
    const productId = c.req.query("productId");
    const reason = c.req.query("reason");
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (productId) { clauses.push("sm.product_id=?"); args.push(productId); }
    if (reason) { clauses.push("sm.reason=?"); args.push(reason); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const rows = await c.env.DB.prepare(`SELECT sm.*, p.name AS product_name, u.name AS user_name FROM stock_movements sm
      LEFT JOIN products p ON p.id=sm.product_id LEFT JOIN users u ON u.id=sm.created_by
      ${where} ORDER BY sm.created_at DESC LIMIT ? OFFSET ?`).bind(...args, limit, offset).all();
    return c.json({ movements: rows.results });
  });

  app.post("/inventory/adjust", async (c) => {
    requirePermission(c, "inventory.manage");
    const b = z.object({
      productId: z.string(), deltaQty: z.number().int().min(-100000).max(100000).refine((v) => v !== 0, "Quantity change cannot be zero"),
      reason: z.enum(["purchase", "adjustment", "damaged", "return", "opening"]),
      note: z.string().max(500).optional(),
    }).parse(await c.req.json());
    const product = await c.env.DB.prepare("SELECT * FROM products WHERE id=?").bind(b.productId).first<Record<string, unknown>>();
    if (!product) fail(404, "NOT_FOUND", "Product not found");
    const t = now();
    const statements = [
      c.env.DB.prepare("UPDATE products SET stock_qty=stock_qty+?, updated_at=? WHERE id=?").bind(b.deltaQty, t, product.id),
      c.env.DB.prepare("INSERT INTO stock_movements(id,product_id,delta_qty,reason,ref_id,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)")
        .bind(id("stk"), product.id, b.deltaQty, b.reason, null, b.note ?? null, c.get("principal").id, t),
      await audit(c, "inventory.adjust", "products", String(product.id), { stock: product.stock_qty }, { delta: b.deltaQty, reason: b.reason }),
    ];
    const allowNegative = await c.env.DB.prepare("SELECT value FROM settings WHERE key='allow_negative_stock'").first<{ value: string }>();
    if (allowNegative?.value !== "true") {
      statements.splice(1, 0, assertNot(c, "(SELECT stock_qty FROM products WHERE id=?) < 0", product.id));
    }
    await c.env.DB.batch(statements);
    const after = await c.env.DB.prepare("SELECT stock_qty FROM products WHERE id=?").bind(product.id).first<{ stock_qty: number }>();
    return c.json({ ok: true, stockQty: after?.stock_qty });
  });
}
