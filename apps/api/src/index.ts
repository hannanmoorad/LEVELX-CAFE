import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { AppError, type Env, type Variables, now, resolveSession } from "./lib.js";
import { mountAuth } from "./routes/auth.js";
import { mountCatalog } from "./routes/catalog.js";
import { mountCustomers } from "./routes/customers.js";
import { mountBills } from "./routes/bills.js";
import { mountPayments } from "./routes/payments.js";
import { mountGaming } from "./routes/gaming.js";
import { mountInventory } from "./routes/inventory.js";
import { mountReports } from "./routes/reports.js";
import { mountCategoryAnalytics } from "./routes/categoryAnalytics.js";
import { mountAdmin } from "./routes/admin.js";
import { mountMedia } from "./routes/media.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

const app = new Hono<{ Bindings: Env; Variables: Variables }>();

app.use("*", async (c, next) => {
  const allowed = (c.env.ALLOWED_ORIGINS ?? "http://localhost:5173,null").split(",").map((s) => s.trim()).filter(Boolean);
  return cors({
    origin: (o) => {
      if (!o) return allowed[0] ?? "http://localhost:5173";
      if (allowed.includes(o) || allowed.includes("*")) return o;
      try {
        const u = new URL(o);
        const isPrivate = /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(u.hostname);
        if (isPrivate) return o;
      } catch { /* ignore */ }
      return allowed[0] ?? "http://localhost:5173";
    },
    credentials: true,
    allowMethods: ["GET", "POST", "PATCH", "PUT", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
  })(c, next);
});
app.use("*", logger());
app.use("/api/*", async (c, next) => { await resolveSession(c); await next(); });

app.get("/health", (c) => c.json({ ok: true, service: "levelx-cafe-api", time: now(), version: "1.0.0" }));

const api = new Hono<{ Bindings: Env; Variables: Variables }>();
mountAuth(api);
mountCatalog(api);
mountCustomers(api);
mountBills(api);
mountPayments(api);
mountGaming(api);
mountInventory(api);
mountReports(api);
mountCategoryAnalytics(api);
mountAdmin(api);
mountMedia(api);
app.route("/api", api);

app.onError((err, c) => {
  if (err instanceof AppError) return c.json({ error: { code: err.code, message: err.message } }, err.status as 400);
  const message = err instanceof Error ? err.message : "Unexpected error";
  console.error("Unhandled error:", err);
  return c.json({ error: { code: "INTERNAL_ERROR", message } }, 500 as 400);
});

app.notFound((c) => c.json({ error: { code: "NOT_FOUND", message: "Endpoint not found" } }, 404));

export default app;
