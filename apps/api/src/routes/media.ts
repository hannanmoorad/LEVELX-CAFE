import { Hono } from "hono";
import { type Env, type Variables, fail, requirePermission } from "../lib.js";

type App = Hono<{ Bindings: Env; Variables: Variables }>;

export function mountMedia(app: App): void {
  app.put("/media/:key", async (c) => {
    requirePermission(c, "products.manage");
    const key = `products/${c.req.param("key").replace(/[^a-zA-Z0-9._-]/g, "")}`;
    const contentType = c.req.header("Content-Type") ?? "application/octet-stream";
    if (!contentType.startsWith("image/")) fail(400, "INVALID_FILE", "Only images can be uploaded");
    await c.env.ASSETS.put(key, c.req.raw.body, { httpMetadata: { contentType }, customMetadata: { uploadedBy: c.get("principal").id } });
    return c.json({ key, url: `/media/${key}` });
  });

  app.get("/media/*", async (c) => {
    const key = c.req.path.replace(/^\/media\//, "");
    const object = await c.env.ASSETS.get(key);
    if (!object) fail(404, "NOT_FOUND", "Image not found");
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set("Cache-Control", "public, max-age=86400");
    return new Response(object.body as ReadableStream, { headers });
  });
}
