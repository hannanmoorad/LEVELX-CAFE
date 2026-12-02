import { useEffect, useState } from "react";
import { BarChart3, Download, Printer, Settings2, Moon, Sun, Server } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { formatMoney } from "@levelx/shared";
import { api, getApiBase, request, setApiBase } from "../lib/api.js";
import { useGet } from "../lib/hooks.js";
import { Empty, Field, Loading, PageHead, Stat, errText, useToast } from "../components/ui.js";
import { ReceiptDesigner } from "../components/ReceiptDesigner.js";
import { DEFAULT_RECEIPT_SETTINGS } from "../components/Receipt.js";

const pkDate = (d: Date) => {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
};

export function Reports() {
  const [from, setFrom] = useState(pkDate(new Date()));
  const [to, setTo] = useState(pkDate(new Date()));
  const [hourFrom, setHourFrom] = useState(""); const [hourTo, setHourTo] = useState("");
  const query = `/api/reports?from=${from}&to=${to}${hourFrom !== "" ? `&hourFrom=${hourFrom}` : ""}${hourTo !== "" ? `&hourTo=${hourTo}` : ""}`;
  const report = useGet<any>(["report", from, to, hourFrom, hourTo], query);
  const toast = useToast();

  const preset = (days: number) => {
    const t = new Date(); const f = new Date(t.getTime() - days * 86_400_000);
    setFrom(pkDate(f)); setTo(pkDate(t));
  };
  const exportCsv = async () => {
    try {
      const r = await request(`/api/reports/export?from=${from}&to=${to}${hourFrom !== "" ? `&hourFrom=${hourFrom}` : ""}${hourTo !== "" ? `&hourTo=${hourTo}` : ""}`);
      if (r.status !== 200) throw new Error("Export failed");
      const blob = new Blob([String(r.data.raw ?? JSON.stringify(r.data))], { type: "text/csv" });
      // Worker returns raw text; when proxied through IPC it comes back as {raw}
      const url = URL.createObjectURL(blob); const a = document.createElement("a");
      a.href = url; a.download = `levelx-report-${from}-${to}.csv`; a.click(); URL.revokeObjectURL(url);
      toast.push("CSV exported");
    } catch (e) { toast.push(errText(e), "err"); }
  };
  const r = report.data;

  return (
    <div>
      <PageHead title="Reports & Analytics" desc="Sales generated, payments received and receivables are reported separately" actions={<button className="btn" onClick={exportCsv}><Download size={14} /> Export CSV</button>} />
      <div className="card" style={{ marginBottom: 16 }}><div className="row wrap">
        <button className="btn sm" onClick={() => { const t = pkDate(new Date()); setFrom(t); setTo(t); }}>Today</button>
        <button className="btn sm" onClick={() => preset(1)}>Yesterday</button>
        <button className="btn sm" onClick={() => preset(7)}>This week</button>
        <button className="btn sm" onClick={() => preset(30)}>This month</button>
        <input className="input" type="date" style={{ width: 150 }} value={from} onChange={(e) => setFrom(e.target.value)} />
        <span className="dim">to</span><input className="input" type="date" style={{ width: 150 }} value={to} onChange={(e) => setTo(e.target.value)} />
        <input className="input mono" type="number" min="0" max="23" style={{ width: 62 }} placeholder="From h" value={hourFrom} onChange={(e) => setHourFrom(e.target.value)} />
        <input className="input mono" type="number" min="0" max="23" style={{ width: 62 }} placeholder="To h" value={hourTo} onChange={(e) => setHourTo(e.target.value)} />
      </div></div>
      {report.isLoading ? <Loading /> : !r ? <Empty /> : <>
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <Stat label="Sales generated" value={formatMoney(Number(r.salesGeneratedPaisa))} foot="Bills created in range" icon={<BarChart3 size={17} />} />
          <Stat label="Payments received" value={formatMoney(Number(r.paymentsReceivedPaisa))} foot="Collected in range" icon={<Download size={17} />} />
          <Stat label="Outstanding" value={formatMoney(Number(r.outstandingPaisa))} foot="Still owed" />
          <Stat label="Discounts given" value={formatMoney(Number(r.discountsPaisa))} foot={`${r.billCount} bills`} />
        </div>
        <div className="grid g2" style={{ marginBottom: 16 }}>
          <div className="card"><div className="card-title" style={{ marginBottom: 12 }}>Daily sales vs payments</div>
            {!r.daily?.length ? <Empty title="No data in range" /> : <div className="chart-box"><ResponsiveContainer><BarChart data={r.daily}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--line-soft)" />
              <XAxis dataKey="date" tick={{ fill: "#8b93a6", fontSize: 10 }} /><YAxis tick={{ fill: "#8b93a6", fontSize: 10 }} />
              <Tooltip contentStyle={{ background: "#141823", border: "1px solid #232a3a", borderRadius: 8 }} formatter={(v: any) => formatMoney(Number(v))} />
              <Bar dataKey="salesPaisa" name="Sales" fill="#dc2626" radius={[4, 4, 0, 0]} />
              <Bar dataKey="paymentsPaisa" name="Payments" fill="#f5f5f5" radius={[4, 4, 0, 0]} />
            </BarChart></ResponsiveContainer></div>}
          </div>
          <div className="card"><div className="card-title" style={{ marginBottom: 12 }}>Payment methods</div>
            {!Object.keys(r.byMethod ?? {}).length ? <Empty title="No payments" /> : Object.entries(r.byMethod).map(([k, v]) => (
              <div className="sum-row" key={k} style={{ padding: "9px 0" }}><span className="badge blue">{k.toUpperCase()}</span><span className="mono">{formatMoney(Number(v))}</span></div>
            ))}
            <div className="sum-row" style={{ padding: "9px 0" }}><span>Gaming revenue</span><span className="mono">{formatMoney(Number(r.gamingRevenuePaisa))}</span></div>
            <div className="sum-row" style={{ padding: "9px 0" }}><span>Custom item revenue</span><span className="mono">{formatMoney(Number(r.customRevenuePaisa))}</span></div>
            <div className="sum-row" style={{ padding: "9px 0" }}><span>Tax collected</span><span className="mono">{formatMoney(Number(r.taxPaisa))}</span></div>
          </div>
        </div>
        <div className="grid g2">
          <div className="card"><div className="card-title" style={{ marginBottom: 10 }}>Category performance</div>
            {!Object.keys(r.byCategory ?? {}).length ? <Empty /> : Object.entries(r.byCategory).sort((a: any, b: any) => Number(b[1]) - Number(a[1])).map(([k, v]: any) => (
              <div className="sum-row" key={k} style={{ padding: "8px 0" }}><span className="small">{k}</span><span className="mono">{formatMoney(Number(v))}</span></div>
            ))}
          </div>
          <div className="card"><div className="card-title" style={{ marginBottom: 10 }}>Top products</div>
            {!r.byProduct?.length ? <Empty /> : r.byProduct.slice(0, 10).map((p: any) => (
              <div className="sum-row" key={p.id} style={{ padding: "7px 0" }}><span className="small">{p.name} <span className="dim">× {p.qty}</span></span><span className="mono">{formatMoney(p.revenuePaisa)}</span></div>
            ))}
          </div>
        </div>
        <div className="card" style={{ marginTop: 16 }}><div className="card-title" style={{ marginBottom: 10 }}>Transactions in range ({r.transactions?.length ?? 0})</div>
          <div style={{ maxHeight: 320, overflow: "auto" }}><table><thead><tr><th>Type</th><th>Reference</th><th>Time</th><th>Customer</th><th>Amount</th><th>Method</th></tr></thead><tbody>
            {(r.transactions ?? []).map((t: any, i: number) => <tr key={`${t.type}-${i}`}><td><span className={`badge ${t.type === "sale" ? "violet" : "green"}`}>{t.type.toUpperCase()}</span></td><td className="mono">{t.id}</td><td className="dim small">{new Date(t.at).toLocaleString()}</td><td>{t.customer}</td><td className="mono">{formatMoney(t.amountPaisa)}</td><td className="small">{t.method || "—"}</td></tr>)}
          </tbody></table></div>
        </div>
      </>}
    </div>
  );
}

export function SettingsPage() {
  const [values, setValues] = useState<Record<string, any> | null>(null);
  const [tab, setTab] = useState<"general" | "receipt">("general");
  const [base, setBaseState] = useState("");
  const [theme, setTheme] = useState(document.documentElement.dataset.theme === "light" ? "light" : "dark");
  const settings = useGet<{ settings: { key: string; value: string }[] }>(["settings"], "/api/settings");
  const toast = useToast();

  const parsed = values ?? Object.fromEntries((settings.data?.settings ?? []).map((s) => {
    try { return [s.key, JSON.parse(s.value)]; } catch { return [s.key, s.value]; }
  }));

  useEffect(() => { void getApiBase().then(setBaseState); }, []);
  const set = (k: string, v: any) => setValues((s) => ({ ...(s ?? parsed), [k]: v }));
  const resetReceipt = () => setValues((s) => ({ ...(s ?? parsed), ...DEFAULT_RECEIPT_SETTINGS }));
  const save = async () => {
    try {
      await api("/api/settings", { method: "PUT", body: { values: parsed } });
      await setApiBase(base);
      document.documentElement.dataset.theme = theme;
      localStorage.setItem("levelx.theme", theme);
      toast.push("Settings saved");
    } catch (e) { toast.push(errText(e), "err"); }
  };

  return (
    <div>
      <PageHead title="Settings" desc="Business profile, receipt designer, printer and connection" actions={<button className="btn primary" onClick={save}><Settings2 size={14} /> Save settings</button>} />
      <div className="row" style={{ marginBottom: 14 }}>
        <div className="seg" style={{ width: 260 }}><button className={tab === "general" ? "active" : ""} onClick={() => setTab("general")}>General</button>
          <button className={tab === "receipt" ? "active" : ""} onClick={() => setTab("receipt")}>Receipt &amp; Printer</button></div>
      </div>
      {tab === "general" && <div className="grid g2">
        <div className="card"><div className="card-head"><div className="card-title">Business profile</div></div>
          <div className="grid g2">
            <Field label="Cafe name"><input className="input" value={String(parsed.cafe_name ?? "")} onChange={(e) => set("cafe_name", e.target.value)} /></Field>
            <Field label="Currency"><select className="select" value={String(parsed.currency ?? "PKR")} onChange={(e) => { set("currency", e.target.value); set("currency_symbol", e.target.value === "PKR" ? "Rs." : "$"); }}><option value="PKR">PKR</option><option value="USD">USD</option></select></Field>
            <Field label="Tax %"><input className="input mono" type="number" value={Number(parsed.tax_percent ?? 0)} onChange={(e) => set("tax_percent", Number(e.target.value))} /></Field>
            <Field label="Timezone"><input className="input" value={String(parsed.timezone ?? "Asia/Karachi")} readOnly /></Field>
          </div>
        </div>
        <div className="card"><div className="card-head"><Printer size={16} /><div className="card-title">Receipt & printer</div></div>
          <div className="grid g2">
            <Field label="Paper width"><select className="select" value={Number(parsed.receipt_width ?? 80)} onChange={(e) => set("receipt_width", Number(e.target.value))}><option value={58}>58 mm</option><option value={80}>80 mm</option></select></Field>
            <Field label="Theme"><div className="seg"><button className={theme === "dark" ? "active" : ""} onClick={() => setTheme("dark")}><Moon size={12} /> Dark</button><button className={theme === "light" ? "active" : ""} onClick={() => setTheme("light")}><Sun size={12} /> Light</button></div></Field>
          </div>
          <div style={{ marginTop: 12 }}><Field label="Receipt footer"><input className="input" value={String(parsed.receipt_footer ?? "")} onChange={(e) => set("receipt_footer", e.target.value)} /></Field></div>
          <div className="dim small" style={{ marginTop: 12 }}>Printing uses the default system thermal printer. PDF export is available on every final receipt.</div>
        </div>
        <div className="card"><div className="card-head"><div className="card-title">Billing rules</div></div>
          <div className="grid g2">
            <Field label="Stock rule"><input className="input" value={String(parsed.stock_rule ?? "deduct_on_bill_create")} readOnly /></Field>
            <Field label="Gaming billing"><input className="input" value={String(parsed.gaming_billing_mode ?? "interval_ceil")} readOnly /></Field>
            <Field label="Default max discount %"><input className="input mono" type="number" value={Number(parsed.default_discount_max_pct ?? 20)} onChange={(e) => set("default_discount_max_pct", Number(e.target.value))} /></Field>
            <Field label="Negative stock"><select className="select" value={String(parsed.allow_negative_stock ?? false)} onChange={(e) => set("allow_negative_stock", e.target.value === "true")}><option value="false">Block</option><option value="true">Allow</option></select></Field>
          </div>
          <div className="dim small" style={{ marginTop: 12 }}>Stock is deducted at bill creation and restored on cancellation. Payments never change stock.</div>
        </div>
        <div className="card"><div className="card-head"><Server size={16} /><div className="card-title">Connection</div></div>
          <Field label="Cloudflare API base URL"><input className="input mono" value={base} onChange={(e) => setBaseState(e.target.value)} placeholder="https://api.yourdomain.com" /></Field>
          <div className="dim small" style={{ marginTop: 10 }}>The POS connects to this domain. No URL is hardcoded in the application source.</div>
          <button className="btn sm" style={{ marginTop: 12 }} onClick={async () => { const ok = (await request("/health")).status === 200; toast.push(ok ? "Server reachable" : "Server unreachable", ok ? "ok" : "err"); }}>Test connection</button>
        </div>
      </div>}
      {tab === "receipt" && <ReceiptDesigner settings={parsed} set={set} onSave={save} onReset={resetReceipt} />}
    </div>
  );
}
