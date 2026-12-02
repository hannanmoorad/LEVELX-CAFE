import { Hono } from "hono";
import { z } from "zod";
import { type Env, type Variables, fail, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

export function mountMedia(app: App): void {
  // Receipt logo upload. The renderer sends a data URL; bytes live in R2 and
  // only the object key is stored in backend settings.
  app.post("/media/logo", async (c) => {
    const p = requirePermission(c, "settings.manage");
    if (p.role !== "owner") fail(403, "FORBIDDEN", "Owner access required");
    if (!c.env.ASSETS) fail(503, "STORAGE_UNAVAILABLE", "R2 storage is not configured. Enable R2 and bind ASSETS bucket.");
    const body = z.object({ dataUrl: z.string().min(20).max(2_000_000) }).parse(await c.req.json());
    const match = /^data:(image\/(png|jpeg|jpg|webp|gif));base64,(.+)$/s.exec(body.dataUrl);
    if (!match) fail(400, "INVALID_IMAGE", "Provide a PNG, JPEG, WebP or GIF data URL");
    const ext = match[2] === "jpeg" ? "jpg" : match[2];
    const bytes = Uint8Array.from(atob(match[3] ?? ""), (ch) => ch.charCodeAt(0));
    if (!bytes.length) fail(400, "INVALID_IMAGE", "Image is empty");
    const key = `brand/logo.${ext}`;
    await c.env.ASSETS.put(key, bytes, {
      httpMetadata: { contentType: `image/${ext === "jpg" ? "jpeg" : ext}` },
      customMetadata: { uploadedBy: c.get("principal").id, purpose: "receipt-logo" },
    });
    return c.json({ key, url: `/api/media/${key}` });
  });

  app.put("/media/:key", async (c) => {
    requirePermission(c, "products.manage");
    if (!c.env.ASSETS) fail(503, "STORAGE_UNAVAILABLE", "R2 storage is not configured. Enable R2 and bind ASSETS bucket.");
    const key = `products/${c.req.param("key").replace(/[^a-zA-Z0-9._-]/g, "")}`;
    const contentType = c.req.header("Content-Type") ?? "application/octet-stream";
    if (!contentType.startsWith("image/")) fail(400, "INVALID_FILE", "Only images can be uploaded");
    await c.env.ASSETS.put(key, c.req.raw.body, { httpMetadata: { contentType }, customMetadata: { uploadedBy: c.get("principal").id } });
    return c.json({ key, url: `/media/${key}` });
  });

  app.get("/media/*", async (c) => {
    if (!c.env.ASSETS) fail(404, "NOT_FOUND", "Image not found");
    const key = c.req.path.replace(/^\/media\//, "");
    const object = await c.env.ASSETS.get(key);
    if (!object) fail(404, "NOT_FOUND", "Image not found");
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("Cache-Control", "public, max-age=86400");
    return new Response(object.body as ReadableStream, { headers });
  });
}
