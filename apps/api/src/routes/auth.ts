import { Hono } from "hono";
import { z } from "zod";
import { verifySecret, hashToken } from "../crypto.js";
import { AppError, type Env, type Variables, createSession, now, resolveSession } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

const loginSchema = z.object({
  username: z.string().min(1).max(80),
  mode: z.enum(["password", "pin"]),
  password: z.string().optional(),
  pin: z.string().optional(),
  device: z.string().max(120).optional(),
});

// Best-effort per-isolate throttle. Documented limitation: not global across regions.
const failures = new Map<string, { count: number; until: number }>();

export function mountAuth(app: App): void {
  app.post("/auth/login", async (c) => {
    const body = loginSchema.parse(await c.req.json());
    const key = `${body.username.toLowerCase()}|${c.req.header("CF-Connecting-IP") ?? "local"}`;
    const entry = failures.get(key);
    if (entry && entry.until > now() && entry.count >= 8) {
      throw new AppError(429, "TOO_MANY_ATTEMPTS", "Too many attempts. Try again later.");
    }
    const user = await c.env.DB.prepare(
      "SELECT id, username, name, role_key, password_hash, pin_hash, active FROM users WHERE username = ? COLLATE NOCASE",
    ).bind(body.username).first<Record<string, unknown>>();

    const supplied = body.mode === "pin" ? body.pin : body.password;
    const stored = body.mode === "pin" ? user?.pin_hash : user?.password_hash;
    const valid = !!user && user.active === 1 && !!supplied && !!stored && await verifySecret(supplied, String(stored));

    if (!valid) {
      const count = (entry && entry.until > now() ? entry.count : 0) + 1;
      failures.set(key, { count, until: now() + 15 * 60 * 1000 });
      throw new AppError(401, "INVALID_CREDENTIALS", "Invalid username or credentials");
    }
    failures.delete(key);

    const token = await createSession(c, String(user!.id), body.device);
    await c.env.DB.prepare("UPDATE users SET last_login_at = ? WHERE id = ?").bind(now(), user!.id).run();
    const perms = await c.env.DB.prepare("SELECT permission FROM role_permissions WHERE role_key = ?")
      .bind(user!.role_key).all<{ permission: string }>();

    return c.json({
      token,
      user: {
        id: user!.id,
        username: user!.username,
        name: user!.name,
        role: user!.role_key,
        permissions: perms.results.map((r) => r.permission),
      },
    });
  });

  app.post("/auth/logout", async (c) => {
    await resolveSession(c);
    const hash = c.get("tokenHash");
    if (hash) await c.env.DB.prepare("UPDATE sessions SET revoked_at = ? WHERE token_hash = ?").bind(now(), hash).run();
    return c.json({ ok: true });
  });

  app.get("/auth/me", async (c) => {
    await resolveSession(c);
    const p = c.get("principal");
    if (!p) throw new AppError(401, "UNAUTHENTICATED", "Login required");
    return c.json({ user: p });
  });
}
