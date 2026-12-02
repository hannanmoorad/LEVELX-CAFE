import { Hono } from "hono";
import { z } from "zod";
import { hashSecret } from "../crypto.js";
import { type Env, type Variables, audit, fail, id, now, parsePagination, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

export function mountAdmin(app: App): void {
  app.get("/settings", async (c) => {
    const p = requirePermission(c, "settings.manage");
    if (p.role !== "owner") fail(403, "FORBIDDEN", "Owner access required");
    const rows = await c.env.DB.prepare("SELECT key,value,updated_at FROM settings ORDER BY key").all();
    return c.json({ settings: rows.results });
  });

  app.put("/settings", async (c) => {
    const p = requirePermission(c, "settings.manage");
    if (p.role !== "owner") fail(403, "FORBIDDEN", "Owner access required");
    const b = z.object({ values: z.record(z.string(), z.unknown()) }).parse(await c.req.json());
    const t = now();
    const statements = Object.entries(b.values).map(([key, value]) =>
      c.env.DB.prepare("INSERT INTO settings(key,value,updated_at) VALUES(?,?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at")
        .bind(key, JSON.stringify(value), t),
    );
    statements.push(await audit(c, "settings.update", "settings", null, undefined, b.values));
    await c.env.DB.batch(statements);
    return c.json({ ok: true });
  });

  app.get("/staff", async (c) => {
    requirePermission(c, "staff.manage");
    const { limit, offset } = parsePagination(c);
    const rows = await c.env.DB.prepare("SELECT id,username,name,email,role_key,active,created_at,last_login_at,CASE WHEN pin_hash IS NOT NULL THEN 1 ELSE 0 END AS has_pin FROM users ORDER BY created_at LIMIT ? OFFSET ?")
      .bind(limit, offset).all();
    const count = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM users").first<{ n: number }>();
    return c.json({ staff: rows.results, total: count?.n ?? 0 });
  });

  app.post("/staff", async (c) => {
    requirePermission(c, "staff.manage");
    const b = z.object({
      username: z.string().min(2).max(80), name: z.string().min(1).max(120),
      email: z.string().max(120).optional(), role: z.enum(["owner", "manager", "cashier"]),
      password: z.string().min(8), pin: z.string().regex(/^\d{4,8}$/).optional(),
    }).parse(await c.req.json());
    const duplicate = await c.env.DB.prepare("SELECT id FROM users WHERE username=? COLLATE NOCASE").bind(b.username).first();
    if (duplicate) fail(409, "DUPLICATE_USERNAME", "Username already taken");
    const row = {
      id: id("usr"), username: b.username, name: b.name, email: b.email ?? null, role_key: b.role,
      password_hash: await hashSecret(b.password), pin_hash: b.pin ? await hashSecret(b.pin, { iterations: 100_000 }) : null,
      active: 1, created_at: now(),
    };
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO users(id,username,name,email,password_hash,pin_hash,role_key,active,created_at) VALUES(?,?,?,?,?,?,?,?,?)")
        .bind(row.id, row.username, row.name, row.email, row.password_hash, row.pin_hash, row.role_key, row.active, row.created_at),
      await audit(c, "staff.create", "users", row.id, undefined, { username: row.username, role: row.role_key }),
    ]);
    return c.json({ user: { id: row.id, username: row.username, name: row.name, role: row.role_key } }, 201);
  });

  app.patch("/staff/:id", async (c) => {
    requirePermission(c, "staff.manage");
    const b = z.object({
      name: z.string().min(1).max(120).optional(), email: z.string().max(120).nullable().optional(),
      role: z.enum(["owner", "manager", "cashier"]).optional(), active: z.boolean().optional(),
      password: z.string().min(8).optional(), pin: z.string().regex(/^\d{4,8}$/).nullable().optional(),
    }).parse(await c.req.json());
    const old = await c.env.DB.prepare("SELECT id,name,email,role_key,active,password_hash,pin_hash FROM users WHERE id=?").bind(c.req.param("id")).first<Record<string, unknown>>();
    if (!old) fail(404, "NOT_FOUND", "Staff member not found");
    const passwordHash = b.password ? await hashSecret(b.password) : String(old.password_hash);
    const pinHash = b.pin === null ? null : b.pin ? await hashSecret(b.pin, { iterations: 100_000 }) : (old.pin_hash == null ? null : String(old.pin_hash));
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE users SET name=?,email=?,role_key=?,active=?,password_hash=?,pin_hash=? WHERE id=?").bind(
        b.name ?? old.name, b.email !== undefined ? b.email : old.email, b.role ?? old.role_key,
        b.active === undefined ? old.active : (b.active ? 1 : 0),
        passwordHash, pinHash, old.id,
      ),
      await audit(c, "staff.update", "users", String(old.id), { id: old.id, name: old.name, email: old.email, role_key: old.role_key, active: old.active }, { ...b, password: b.password ? "[reset]" : undefined, pin: b.pin === null ? null : b.pin ? "[reset]" : undefined }),
    ]);
    return c.json({ ok: true });
  });

  app.get("/roles", async (c) => {
    requirePermission(c, "staff.manage");
    const rows = await c.env.DB.prepare("SELECT key,name FROM roles ORDER BY key").all();
    const perms = await c.env.DB.prepare("SELECT role_key,permission FROM role_permissions ORDER BY role_key,permission").all();
    return c.json({ roles: rows.results, permissions: perms.results });
  });

  app.put("/roles/:key/permissions", async (c) => {
    requirePermission(c, "staff.manage");
    const b = z.object({ permissions: z.array(z.string().min(1)).max(100) }).parse(await c.req.json());
    const role = await c.env.DB.prepare("SELECT key FROM roles WHERE key=?").bind(c.req.param("key")).first();
    if (!role) fail(404, "NOT_FOUND", "Role not found");
    const statements = [
      c.env.DB.prepare("DELETE FROM role_permissions WHERE role_key=?").bind(c.req.param("key")),
      ...b.permissions.map((p) => c.env.DB.prepare("INSERT INTO role_permissions(role_key,permission) VALUES(?,?)").bind(c.req.param("key"), p)),
      await audit(c, "role.permissions", "roles", c.req.param("key"), undefined, b.permissions),
    ];
    await c.env.DB.batch(statements);
    return c.json({ ok: true });
  });

  app.get("/audit", async (c) => {
    requirePermission(c, "staff.manage");
    const { limit, offset } = parsePagination(c);
    const rows = await c.env.DB.prepare(`SELECT a.*, u.name AS actor_name FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_id
      ORDER BY a.created_at DESC LIMIT ? OFFSET ?`).bind(limit, offset).all();
    return c.json({ logs: rows.results });
  });
}
