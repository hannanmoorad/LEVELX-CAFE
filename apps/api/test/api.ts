import { exports } from "cloudflare:workers";

export interface ApiResult {
  status: number;
  data: Record<string, any>;
}

export async function api(
  path: string,
  opts: { method?: string; body?: unknown; token?: string } = {},
): Promise<ApiResult> {
  const res = await (exports as any).default.fetch(
    new Request(`https://pos.levelx.local${path}`, {
      method: opts.method ?? "GET",
      headers: {
        "Content-Type": "application/json",
        ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
      },
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    }),
  );
  return { status: res.status, data: (await res.json()) as Record<string, any> };
}

export async function login(role: "owner" | "cashier" = "owner"): Promise<string> {
  const r = await api("/api/auth/login", {
    method: "POST",
    body: role === "owner"
      ? { username: "owner", mode: "password", password: "Admin@123", device: "test" }
      : { username: "cashier", mode: "pin", pin: "1234", device: "test" },
  });
  if (r.status !== 200) throw new Error(`Login failed: ${JSON.stringify(r.data)}`);
  return String(r.data.token);
}
