export interface ApiResult<T = any> {
  status: number;
  data: T;
}

export interface Bridge {
  api(req: { path: string; method?: string; body?: unknown }): Promise<ApiResult>;
  token: { get(): Promise<string>; set(t: string): Promise<boolean>; clear(): Promise<boolean> };
  config: { get(): Promise<{ apiBase: string; printer?: { width: number; deviceName?: string } }>; set(p: unknown): Promise<unknown> };
  printer: { list(): Promise<{ name: string; isDefault?: boolean; status?: number }[]> };
  printReceipt(p: { html: string; data?: unknown; settings?: Record<string, unknown>; width?: number; savePdf?: boolean; silent?: boolean }): Promise<{ ok: boolean; reason?: string; path?: string; method?: string }>;
  printDocument(p: { html: string; savePdf?: boolean; title?: string }): Promise<{ ok: boolean; reason?: string; path?: string }>;
}

declare global {
  interface Window {
    levelx?: Bridge;
  }
}

const BASE_KEY = "levelx.apiBase";
const TOKEN_KEY = "levelx.token";

export async function getApiBase(): Promise<string> {
  if (window.levelx) {
    const config = await window.levelx.config.get();
    if (config?.apiBase) return config.apiBase.replace(/\/$/, "");
  }
  const stored = localStorage.getItem(BASE_KEY);
  if (stored) return stored.replace(/\/$/, "");
  if (import.meta.env.VITE_API_URL) return String(import.meta.env.VITE_API_URL).replace(/\/$/, "");
  const host = window.location.hostname;
  if (host && host !== "localhost" && host !== "127.0.0.1") return `http://${host}:8787`;
  return "http://127.0.0.1:8787";
}

export async function setApiBase(base: string): Promise<void> {
  const value = base.replace(/\/$/, "");
  if (window.levelx) await window.levelx.config.set({ apiBase: value });
  else localStorage.setItem(BASE_KEY, value);
}

export async function getToken(): Promise<string> {
  if (window.levelx) return window.levelx.token.get();
  return localStorage.getItem(TOKEN_KEY) || "";
}

export async function setToken(token: string): Promise<void> {
  if (window.levelx) await window.levelx.token.set(token);
  else localStorage.setItem(TOKEN_KEY, token);
}

export async function clearToken(): Promise<void> {
  if (window.levelx) await window.levelx.token.clear();
  else localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
  ) {
    super(message);
  }
}

export async function request<T = any>(
  path: string,
  opts: { method?: string; body?: unknown } = {},
): Promise<ApiResult<T>> {
  if (window.levelx) {
    const result = await window.levelx.api({ path, method: opts.method ?? "GET", body: opts.body });
    if (result.status === 0) throw new ApiError(0, "OFFLINE", "Cannot reach the LEVELX CAFE server. Check your connection.");
    return result as ApiResult<T>;
  }
  const base = await getApiBase();
  const token = await getToken();
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let response: Response;
  try {
    response = await fetch(`${base}${path}`, {
      method: opts.method ?? "GET",
      headers,
      body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
    });
  } catch {
    throw new ApiError(0, "OFFLINE", "Cannot reach the LEVELX CAFE server. Check your connection.");
  }
  const text = await response.text();
  let data: any;
  try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
  return { status: response.status, data };
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown } = {}): Promise<T> {
  const result = await request<T>(path, opts);
  if (result.status >= 400) {
    const err = (result.data as any)?.error;
    throw new ApiError(result.status, err?.code ?? "ERROR", err?.message ?? `Request failed (${result.status})`);
  }
  return result.data;
}

export async function health(): Promise<boolean> {
  try {
    const r = await request("/health");
    return r.status === 200 && r.data.ok === true;
  } catch {
    return false;
  }
}

export const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
