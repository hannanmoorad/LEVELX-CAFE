import { Hono } from "hono";
import { z } from "zod";
import { type Env, type Variables, audit, id, now, parsePagination, requirePermission, fail, businessDate } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

const categorySchema = z.object({
  name: z.string().min(1).max(80),
  sortOrder: z.number().int().min(0).optional(),
  active: z.boolean().optional(),
});

const productSchema = z.object({
  name: z.string().min(1).max(120),
  sku: z.string().max(60).nullable().optional(),
  categoryId: z.string().nullable().optional(),
  purchasePrice: z.number().min(0).optional(),
  sellingPrice: z.number().min(0),
  stockQty: z.number().int().min(0).optional(),
  lowStockAt: z.number().int().min(0).optional(),
  unit: z.string().max(20).optional(),
  allowDiscount: z.boolean().optional(),
  maxDiscountPct: z.number().min(0).max(100).nullable().optional(),
  description: z.string().max(1000).nullable().optional(),
  imageKey: z.string().max(300).nullable().optional(),
  active: z.boolean().optional(),
  isCustom: z.boolean().optional(),
});

export function mountCatalog(app: App): void {
  app.get("/categories", async (c) => {
    const rows = await c.env.DB.prepare("SELECT * FROM categories ORDER BY sort_order, name").all();
    return c.json({ categories: rows.results });
  });

  app.post("/categories", async (c) => {
    requirePermission(c, "products.manage");
    const b = categorySchema.parse(await c.req.json());
    const existing = await c.env.DB.prepare("SELECT id FROM categories WHERE name = ? COLLATE NOCASE").bind(b.name).first();
    if (existing) fail(409, "DUPLICATE_CATEGORY", "A category with that name already exists");
    const row = { id: id("cat"), name: b.name, sort_order: b.sortOrder ?? 0, active: b.active === false ? 0 : 1, created_at: now() };
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO categories(id,name,sort_order,active,created_at) VALUES(?,?,?,?,?)")
        .bind(row.id, row.name, row.sort_order, row.active, row.created_at),
      await audit(c, "category.create", "categories", row.id, undefined, row),
    ]);
    return c.json({ category: row }, 201);
  });

  app.patch("/categories/:id", async (c) => {
    requirePermission(c, "products.manage");
    const b = categorySchema.partial().parse(await c.req.json());
    const old = await c.env.DB.prepare("SELECT * FROM categories WHERE id = ?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!old) fail(404, "NOT_FOUND", "Category not found");
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE categories SET name=?, sort_order=?, active=? WHERE id=?`).bind(
        b.name ?? old.name, b.sortOrder ?? old.sort_order, b.active === undefined ? old.active : (b.active ? 1 : 0), old.id,
      ),
      await audit(c, "category.update", "categories", String(old.id), old, b),
    ]);
    return c.json({ ok: true });
  });

  app.delete("/categories/:id", async (c) => {
    requirePermission(c, "products.manage");
    const used = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM products WHERE category_id = ?").bind(c.req.param("id")).first<{ n: number }>();
    if (used && used.n > 0) {
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE categories SET active = 0 WHERE id = ?").bind(c.req.param("id")),
        await audit(c, "category.deactivate", "categories", c.req.param("id")),
      ]);
      return c.json({ ok: true, deactivated: true });
    }
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM categories WHERE id = ?").bind(c.req.param("id")),
      await audit(c, "category.delete", "categories", c.req.param("id")),
    ]);
    return c.json({ ok: true, deleted: true });
  });

  app.get("/products", async (c) => {
    const { limit, offset } = parsePagination(c);
    const search = (c.req.query("search") ?? "").trim();
    const categoryId = c.req.query("categoryId") ?? "";
    const activeRaw = c.req.query("active");
    const clauses: string[] = [];
    const args: unknown[] = [];
    if (search) { clauses.push("(p.name LIKE ? OR p.sku LIKE ?)"); args.push(`%${search}%`, `%${search}%`); }
    if (categoryId) { clauses.push("p.category_id = ?"); args.push(categoryId); }
    if (activeRaw !== undefined) { clauses.push("p.active = ?"); args.push(activeRaw === "true" ? 1 : 0); }
    const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const [rows, count] = await Promise.all([
      c.env.DB.prepare(`SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id = p.category_id ${where} ORDER BY p.name LIMIT ? OFFSET ?`)
        .bind(...args, limit, offset).all(),
      c.env.DB.prepare(`SELECT COUNT(*) AS n FROM products p ${where}`).bind(...args).first<{ n: number }>(),
    ]);
    return c.json({ products: rows.results, total: count?.n ?? 0, limit, offset });
  });

  app.get("/products/:id", async (c) => {
    const row = await c.env.DB.prepare("SELECT p.*, c.name AS category_name FROM products p LEFT JOIN categories c ON c.id=p.category_id WHERE p.id=?")
      .bind(c.req.param("id")).first();
    if (!row) fail(404, "NOT_FOUND", "Product not found");
    return c.json({ product: row });
  });

  app.post("/products", async (c) => {
    requirePermission(c, "products.manage");
    const b = productSchema.parse(await c.req.json());
    const t = now();
    const row = {
      id: id("prd"), name: b.name, sku: b.sku ?? null, category_id: b.categoryId ?? null,
      purchase_price_paisa: Math.round((b.purchasePrice ?? 0) * 100),
      selling_price_paisa: Math.round(b.sellingPrice * 100),
      stock_qty: b.stockQty ?? 0, low_stock_at: b.lowStockAt ?? 5, unit: b.unit ?? "pcs",
      allow_discount: b.allowDiscount === false ? 0 : 1, max_discount_pct: b.maxDiscountPct ?? null,
      description: b.description ?? null, image_key: b.imageKey ?? null,
      active: b.active === false ? 0 : 1, is_custom: b.isCustom ? 1 : 0, created_at: t, updated_at: t,
    };
    await c.env.DB.batch([
      c.env.DB.prepare(`INSERT INTO products(id,name,sku,category_id,purchase_price_paisa,selling_price_paisa,stock_qty,low_stock_at,unit,allow_discount,max_discount_pct,description,image_key,active,is_custom,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).bind(
        row.id, row.name, row.sku, row.category_id, row.purchase_price_paisa, row.selling_price_paisa,
        row.stock_qty, row.low_stock_at, row.unit, row.allow_discount, row.max_discount_pct,
        row.description, row.image_key, row.active, row.is_custom, row.created_at, row.updated_at,
      ),
      ...(row.stock_qty > 0 ? [c.env.DB.prepare(
        "INSERT INTO stock_movements(id,product_id,delta_qty,reason,ref_id,note,created_by,created_at) VALUES(?,?,?,?,?,?,?,?)",
      ).bind(id("stk"), row.id, row.stock_qty, "opening", null, "Opening stock", c.get("principal").id, t)] : []),
      await audit(c, "product.create", "products", row.id, undefined, row),
    ]);
    return c.json({ product: row }, 201);
  });

  app.patch("/products/:id", async (c) => {
    requirePermission(c, "products.manage");
    const b = productSchema.partial().parse(await c.req.json());
    if (b.purchasePrice !== undefined) requirePermission(c, "products.cost.view");
    const old = await c.env.DB.prepare("SELECT * FROM products WHERE id = ?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!old) fail(404, "NOT_FOUND", "Product not found");
    const next = {
      name: b.name ?? old.name, sku: b.sku !== undefined ? b.sku : old.sku,
      category_id: b.categoryId !== undefined ? b.categoryId : old.category_id,
      purchase_price_paisa: b.purchasePrice !== undefined ? Math.round(b.purchasePrice * 100) : old.purchase_price_paisa,
      selling_price_paisa: b.sellingPrice !== undefined ? Math.round(b.sellingPrice * 100) : old.selling_price_paisa,
      low_stock_at: b.lowStockAt ?? old.low_stock_at, unit: b.unit ?? old.unit,
      allow_discount: b.allowDiscount === undefined ? old.allow_discount : (b.allowDiscount ? 1 : 0),
      max_discount_pct: b.maxDiscountPct !== undefined ? b.maxDiscountPct : old.max_discount_pct,
      description: b.description !== undefined ? b.description : old.description,
      image_key: b.imageKey !== undefined ? b.imageKey : old.image_key,
      active: b.active === undefined ? old.active : (b.active ? 1 : 0),
    };
    await c.env.DB.batch([
      c.env.DB.prepare(`UPDATE products SET name=?,sku=?,category_id=?,purchase_price_paisa=?,selling_price_paisa=?,low_stock_at=?,unit=?,allow_discount=?,max_discount_pct=?,description=?,image_key=?,active=?,updated_at=? WHERE id=?`)
        .bind(next.name, next.sku, next.category_id, next.purchase_price_paisa, next.selling_price_paisa,
          next.low_stock_at, next.unit, next.allow_discount, next.max_discount_pct, next.description,
          next.image_key, next.active, now(), old.id),
      await audit(c, "product.update", "products", String(old.id), old, next),
    ]);
    return c.json({ ok: true });
  });

  app.delete("/products/:id", async (c) => {
    requirePermission(c, "products.manage");
    const t = now();
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE products SET active=0, archived_at=? WHERE id=?").bind(t, c.req.param("id")),
      await audit(c, "product.archive", "products", c.req.param("id")),
    ]);
    return c.json({ ok: true, archived: true });
  });

  app.get("/settings/public", async (c) => {
    const rows = await c.env.DB.prepare("SELECT key, value FROM settings").all<{ key: string; value: string }>();
    const out: Record<string, unknown> = {};
    for (const r of rows.results) {
      try { out[r.key] = JSON.parse(r.value); } catch { out[r.key] = r.value; }
    }
    return c.json({ settings: out, generatedOn: businessDate(now()) });
  });
}
