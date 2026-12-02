import type { Context } from "hono";
import type { D1Database } from "@cloudflare/workers-types";
import { randomId, hashToken } from "./crypto.js";

export interface Env {
  DB: D1Database;
  ASSETS?: R2Bucket;
  APP_NAME: string;
  BUSINESS_TIMEZONE: string;
  ALLOWED_ORIGINS: string;
}

export type AppContext = Context<{ Bindings: Env; Variables: Variables }>;

export interface Principal {
  id: string;
  username: string;
  name: string;
  role: string;
  permissions: string[];
}

export type Variables = { principal: Principal; tokenHash: string };

export class AppError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export function fail(status: number, code: string, message: string): never {
  throw new AppError(status, code, message);
}

export const now = (): number => Date.now();

/** YYYY-MM-DD in the configured business timezone (default Asia/Karachi). */
export function businessDate(ts: number, tz = "Asia/Karachi"): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date(ts));
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

export function id(prefix: string): string {
  return randomId(prefix + "_");
}

export function requirePermission(c: Context<{ Bindings: Env; Variables: Variables }>, permission: string): Principal {
  const principal = c.get("principal");
  if (!principal) fail(401, "UNAUTHENTICATED", "Login required");
  if (!principal.permissions.includes(permission)) {
    fail(403, "FORBIDDEN", `Permission required: ${permission}`);
  }
  return principal;
}

export async function audit(
  c: Context<{ Bindings: Env; Variables: Variables }>,
  action: string,
  entity: string,
  entityId: string | null,
  before?: unknown,
  after?: unknown,
): Promise<D1PreparedStatement> {
  const p = c.get("principal");
  return c.env.DB.prepare(
    "INSERT INTO audit_logs(id,actor_id,action,entity,entity_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)",
  ).bind(id("aud"), p?.id ?? null, action, entity, entityId, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null, now());
}

/** Statement that aborts the enclosing D1 batch when the condition is true. */
export function assertNot(c: Context<{ Bindings: Env; Variables: Variables }>, conditionSql: string, ...bindings: unknown[]): D1PreparedStatement {
  return c.env.DB.prepare(`INSERT INTO tx_assert(x) SELECT 1 WHERE ${conditionSql}`).bind(...bindings);
}

export async function resolveSession(c: Context<{ Bindings: Env; Variables: Variables }>): Promise<void> {
  const header = c.req.header("Authorization") ?? "";
  if (!header.startsWith("Bearer ")) return;
  const token = header.slice(7).trim();
  if (!token) return;
  const tokenHash = await hashToken(token);
  const row = await c.env.DB.prepare(
    `SELECT s.token_hash, s.expires_at, s.revoked_at,
            u.id, u.username, u.name, u.role_key, u.active
       FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.token_hash = ?`,
  ).bind(tokenHash).first<Record<string, unknown>>();
  if (!row || row.revoked_at || Number(row.expires_at) <= now() || !row.active) return;
  const perms = await c.env.DB.prepare("SELECT permission FROM role_permissions WHERE role_key = ?")
    .bind(row.role_key).all<{ permission: string }>();
  c.set("tokenHash", tokenHash);
  c.set("principal", {
    id: String(row.id),
    username: String(row.username),
    name: String(row.name),
    role: String(row.role_key),
    permissions: perms.results.map((r) => r.permission),
  });
}

export async function createSession(c: Context<{ Bindings: Env; Variables: Variables }>, userId: string, device?: string): Promise<string> {
  const { randomId } = await import("./crypto.js");
  const token = randomId("lx_");
  const tokenHash = await hashToken(token);
  const t = now();
  await c.env.DB.prepare(
    "INSERT INTO sessions(token_hash,user_id,device_label,created_at,last_seen_at,expires_at) VALUES(?,?,?,?,?,?)",
  ).bind(tokenHash, userId, device ?? "POS Terminal", t, t, t + 12 * 60 * 60 * 1000).run();
  return token;
}

export async function idempotent(
  c: Context<{ Bindings: Env; Variables: Variables }>,
  scope: string,
  key: string,
  requestHash: string,
): Promise<unknown | undefined> {
  const row = await c.env.DB.prepare("SELECT response_json FROM idempotency_keys WHERE key = ?")
    .bind(`${scope}:${key}`).first<{ response_json: string }>();
  return row ? JSON.parse(row.response_json) : undefined;
}

export function idempotencyStatement(c: Context<{ Bindings: Env; Variables: Variables }>, scope: string, key: string, requestHash: string, response: unknown): D1PreparedStatement {
  return c.env.DB.prepare(
    "INSERT INTO idempotency_keys(key,scope,request_hash,response_json,created_at) VALUES(?,?,?,?,?)",
  ).bind(`${scope}:${key}`, scope, requestHash, JSON.stringify(response), now());
}

export async function hashRequest(value: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(value));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function parsePagination(c: Context): { limit: number; offset: number } {
  const limit = Math.min(Math.max(Number(c.req.query("limit") ?? 50), 1), 200);
  const offset = Math.max(Number(c.req.query("offset") ?? 0), 0);
  return { limit, offset };
}
