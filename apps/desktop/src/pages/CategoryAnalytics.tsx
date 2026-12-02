import { useEffect, useState } from "react";
import { Bar, BarChart, CartesianGrid, Cell, Legend, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { CalendarDays, ChevronLeft, Download, FileText, Printer, Layers3 } from "lucide-react";
import { formatMoney } from "@levelx/shared";
import { api, getApiBase, request } from "../lib/api.js";
import { useGet } from "../lib/hooks.js";
import { Empty, Loading, Modal, PageHead, Stat, errText, useToast } from "../components/ui.js";
import { BillDetail } from "./Receivables.js";

const COLORS = ["#dc2626", "#f87171", "#fca5a5", "#ffffff", "#a3a3a3", "#fbbf24", "#34d399"];

function pkDate(d: Date) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

const PRESETS: { label: string; days?: number; mode?: string }[] = [
  { label: "Today", days: 0 }, { label: "Yesterday", days: 1 }, { label: "Last 7 days", days: 6 },
  { label: "This week", mode: "week" }, { label: "This month", mode: "month" },
  { label: "Previous month", mode: "prevMonth" }, { label: "Last 3 months", days: 89 },
];

function presetRange(preset: string): { from: string; to: string } {
  const today = new Date();
  const p = PRESETS.find((x) => x.label === preset);
  const to = pkDate(today);
  if (p?.mode === "month") return { from: pkDate(new Date(today.getFullYear(), today.getMonth(), 1)), to };
  if (p?.mode === "prevMonth") return {
    from: pkDate(new Date(today.getFullYear(), today.getMonth() - 1, 1)),
    to: pkDate(new Date(today.getFullYear(), today.getMonth(), 0)),
  };
  if (p?.mode === "week") {
    const day = (today.getDay() + 6) % 7;
    return { from: pkDate(new Date(today.getTime() - day * 86_400_000)), to };
  }
  const days = p?.days ?? 0;
  return { from: pkDate(new Date(today.getTime() - days * 86_400_000)), to };
}

type Category = {
  id: string; name: string; salesPaisa: number; receivedPaisa: number; outstandingPaisa: number;
  qty: number; transactions: number; discountsPaisa: number; avgOrderPaisa: number;
  products: any[]; daily: any[]; hourly: any[]; paymentStatusBreakdown: any[];
};

function reportHtml(brand: string, title: string, from: string, to: string, cats: Category[]): string {
  const esc = (v: unknown) => String(v ?? "").replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[c] ?? c));
  const totals = {
    sales: cats.reduce((s, c) => s + c.salesPaisa, 0),
    received: cats.reduce((s, c) => s + c.receivedPaisa, 0),
    outstanding: cats.reduce((s, c) => s + c.outstandingPaisa, 0),
  };
  const rows = cats.map((c) => `<tr><td>${esc(c.name)}</td><td>${c.qty}</td><td>${c.transactions}</td><td>${formatMoney(c.salesPaisa)}</td><td>${formatMoney(c.receivedPaisa)}</td><td>${formatMoney(c.outstandingPaisa)}</td></tr>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page{size:A4;margin:14mm} body{font-family:Arial,sans-serif;color:#111;font-size:12px}
    h1{font-size:22px;margin:0} h2{font-size:14px;margin:18px 0 6px} .sub{color:#666}
    table{width:100%;border-collapse:collapse;margin-top:10px} th,td{border-bottom:1px solid #ddd;padding:7px;text-align:left}
    th{background:#f3f1ff;font-size:10px;text-transform:uppercase} .r{text-align:right} .brand{color:#6d4aff}
  </style></head><body>
    <div class="brand"><h1>${esc(brand)}</h1></div><div class="sub">Category-wise Sales Analytics · ${esc(from)} to ${esc(to)}</div>
    <h2>${esc(title)}</h2>
    <p>Sales generated <b>${formatMoney(totals.sales)}</b> · Payments received <b>${formatMoney(totals.received)}</b> · Outstanding <b>${formatMoney(totals.outstanding)}</b></p>
    <table><thead><tr><th>Category</th><th>Units</th><th>Bills</th><th class="r">Sales</th><th class="r">Received</th><th class="r">Outstanding</th></tr></thead><tbody>${rows}</tbody></table>
    <p class="sub">Sales are attributed to the bill creation date; payments to the payment date. Multi-category bills are allocated pro-rata by remaining item balance. Generated ${new Date().toLocaleString()}.</p>
  </body></html>`;
}

const FOCUS_MAP: Record<string, string[]> = {
  food: ["cat_food", "FOOD"],
  drinks: ["cat_drinks", "DRINKS"],
  snacks: ["cat_chips", "CHIPS & SNACKS", "CHIPS"],
  custom: ["cat_custom", "CUSTOM ITEMS"],
  gaming: ["cat_gaming", "GAMING SESSIONS", "GAMING"],
};

export function CategoryAnalytics({ focus }: { focus?: string } = {}) {
  const [range, setRange] = useState(() => presetRange("This month"));
  const [preset, setPreset] = useState("This month");
  const [selected, setSelected] = useState<Category | null>(null);
  const [productDetail, setProductDetail] = useState<any | null>(null);
  const [bill, setBill] = useState<string | null>(null);
  const toast = useToast();
  const report = useGet<any>(["category-report", range.from, range.to], `/api/reports/categories?from=${range.from}&to=${range.to}`);
  const cats: Category[] = report.data?.categories ?? [];
  const focusKeys = focus ? (FOCUS_MAP[focus] ?? [focus]) : null;
  const focusCat = focusKeys ? cats.find((c) => focusKeys.some((k) => c.id === k || c.name.toUpperCase().includes(k.toUpperCase()))) : null;

  useEffect(() => { if (focusCat) setSelected(focusCat); else if (focus) setSelected(null); }, [focus, focusCat?.id]);

  const applyPreset = (p: string) => { setPreset(p); setRange(presetRange(p)); if (!focus) setSelected(null); };
  const exportCsv = async (cat?: Category, productKey?: string) => {
    let path = `/api/reports/categories/${encodeURIComponent(cat?.id ?? "all")}/export?format=csv&from=${range.from}&to=${range.to}`;
    if (cat?.id === "all") path = `/api/reports/export?from=${range.from}&to=${range.to}`;
    const r = await request(path);
    if (r.status !== 200) { toast.push("Export failed", "err"); return; }
    const blob = new Blob([String((r.data as any).raw ?? "")], { type: "text/csv" });
    const url = URL.createObjectURL(blob); const a = document.createElement("a");
    a.href = url; a.download = `levelx-category-${cat?.name ?? "all"}-${range.from}-${range.to}.csv`; a.click(); URL.revokeObjectURL(url);
    void productKey;
    toast.push("CSV exported");
  };
  const printReport = async (savePdf: boolean, cat?: Category) => {
    const html = reportHtml("LEVELX CAFE", cat ? cat.name : "All categories", range.from, range.to, cat ? [cat] : cats);
    const result = await window.levelx?.printDocument({ html, savePdf, title: `levelx-category-${(cat?.name ?? "all").replace(/\W+/g, "-")}-${range.from}-${range.to}` });
    if (result && !result.ok && !savePdf) toast.push(result.reason || "Print failed", "err");
    else if (savePdf && result?.path) toast.push("Report PDF saved");
  };

  return (
    <div>
      <PageHead title={focusCat ? `${focusCat.name} Analytics` : "Category Analytics"} desc={focusCat ? `Dedicated performance dashboard for ${focusCat.name.toLowerCase()}` : "Sales attribution and payment allocation from real bill items"} actions={
        <div className="row"><button className="btn" onClick={() => void printReport(true)}><Download size={14} /> Export PDF</button>
          <button className="btn" onClick={() => void printReport(false)}><Printer size={14} /> Print report</button>
          <button className="btn" onClick={() => void exportCsv()}><FileText size={14} /> Export CSV</button></div>} />
      <div className="card" style={{ marginBottom: 16 }}><div className="row wrap">
        <CalendarDays size={15} className="muted" />
        {PRESETS.map((p) => <button key={p.label} className={`btn sm ${preset === p.label ? "primary" : ""}`} onClick={() => applyPreset(p.label)}>{p.label}</button>)}
        <input className="input" type="date" style={{ width: 150 }} value={range.from} onChange={(e) => { setPreset(""); setRange((r) => ({ ...r, from: e.target.value })); }} />
        <span className="dim">to</span>
        <input className="input" type="date" style={{ width: 150 }} value={range.to} onChange={(e) => { setPreset(""); setRange((r) => ({ ...r, to: e.target.value })); }} />
      </div></div>

      {report.isLoading ? <Loading /> : (focus && !focusCat) ? <Empty title={`${focus.toUpperCase()} analytics`} text="No sales found for this category in the selected range." /> : !cats.length ? <Empty title="No sales in this range" text="Create bills to see category analytics." /> : <>
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <Stat label="Sales generated" value={formatMoney((focusCat ?? report.data.totals).salesPaisa)} foot="Bills created in range" />
          <Stat label="Payments received" value={formatMoney((focusCat ?? report.data.totals).receivedPaisa)} foot="Allocated to bill items" />
          <Stat label="Outstanding" value={formatMoney((focusCat ?? report.data.totals).outstandingPaisa)} foot="As of end date" />
          <Stat label="Units sold" value={String((focusCat ?? report.data.totals).qty)} foot={focusCat ? `${focusCat.transactions} transactions` : `${cats.length} categories`} />
        </div>

        {!focus && <>
          <div className="grid g2" style={{ marginBottom: 16 }}>
            <div className="card"><div className="card-title" style={{ marginBottom: 12 }}>Category revenue breakdown</div>
              <div className="chart-box"><ResponsiveContainer><PieChart><Pie data={cats} dataKey="salesPaisa" nameKey="name" outerRadius={80}>
                {cats.map((c, i) => <Cell key={c.id} fill={COLORS[i % COLORS.length]} />)}
              </Pie><Tooltip formatter={(v: any) => formatMoney(Number(v))} /><Legend /></PieChart></ResponsiveContainer></div>
            </div>
            <div className="card"><div className="card-title" style={{ marginBottom: 12 }}>Payment status breakdown</div>
              <div className="chart-box"><ResponsiveContainer><PieChart><Pie data={cats.flatMap((c) => c.paymentStatusBreakdown)} dataKey="amountPaisa" nameKey="label" outerRadius={80}>
                {cats.flatMap((c) => c.paymentStatusBreakdown).map((_, i) => <Cell key={i} fill={["#34d399", "#fbbf24", "#f87171"][i % 3]} />)}
              </Pie><Tooltip formatter={(v: any) => formatMoney(Number(v))} /><Legend /></PieChart></ResponsiveContainer></div>
            </div>
          </div>
          <div className="card"><div className="card-head"><Layers3 size={16} /><div className="card-title">Categories — click to open detailed analytics</div></div>
            <div className="grid g3">
              {cats.map((cat) => <button key={cat.id} className="card" style={{ textAlign: "left", cursor: "pointer" }} onClick={() => setSelected(cat)}>
                <div className="row"><strong>{cat.name}</strong><div className="spacer" /><span className="badge violet">{cat.transactions} bills</span></div>
                <div className="stat-value mono" style={{ fontSize: 20 }}>{formatMoney(cat.salesPaisa)}</div>
                <div className="dim small">Received {formatMoney(cat.receivedPaisa)} · Due {formatMoney(cat.outstandingPaisa)}</div>
                <div className="row small" style={{ marginTop: 8 }}><span>{cat.qty} units</span><div className="spacer" /><span>{cat.products.length} products</span></div>
              </button>)}
            </div>
          </div>
        </>}

        {selected && <CategoryDetail cat={selected} range={range} onBack={() => { if (!focus) setSelected(null); }}
          onProduct={(p) => setProductDetail(p)} onCsv={() => void exportCsv(selected)}
          onPdf={() => void printReport(true, selected)} onPrint={() => void printReport(false, selected)}
          onBill={setBill} />}
      </>}
      {productDetail && <ProductDetail category={selected} product={productDetail} range={range} onClose={() => setProductDetail(null)} onBill={setBill}
        onCsv={() => void exportCsv(selected ?? undefined, productDetail.key)} />}
      {bill && <BillDetail id={bill} onClose={() => setBill(null)} />}
    </div>
  );
}

function CategoryDetail({ cat, range, onBack, onProduct, onCsv, onPdf, onPrint, onBill }: {
  cat: Category; range: { from: string; to: string }; onBack: () => void; onProduct: (p: any) => void;
  onCsv: () => void; onPdf: () => void; onPrint: () => void; onBill: (id: string) => void;
}) {
  const top = cat.products.slice(0, 10);
  return (
    <div style={{ marginTop: 16 }}>
      <div className="row"><button className="btn sm" onClick={onBack}><ChevronLeft size={13} /> All categories</button>
        <div className="card-title" style={{ fontSize: 18 }}>{cat.name}</div>
        <div className="spacer" /><button className="btn sm" onClick={onCsv}>CSV</button><button className="btn sm" onClick={onPdf}>PDF</button><button className="btn sm" onClick={onPrint}>Print</button></div>
      <div className="grid g4" style={{ margin: "14px 0" }}>
        <Stat label="Sales generated" value={formatMoney(cat.salesPaisa)} />
        <Stat label="Amount received" value={formatMoney(cat.receivedPaisa)} foot="Payments in selected period" />
        <Stat label="Outstanding" value={formatMoney(cat.outstandingPaisa)} />
        <Stat label="Avg order value" value={formatMoney(cat.avgOrderPaisa)} foot={`${cat.transactions} transactions`} />
      </div>
      <div className="grid g3" style={{ marginBottom: 14 }}>
        <Stat label="Total products sold" value={String(cat.qty)} />
        <Stat label="Discounts given" value={formatMoney(cat.discountsPaisa)} />
        <Stat label="Products in category" value={String(cat.products.length)} />
      </div>
      <div className="grid g2" style={{ marginBottom: 14 }}>
        <div className="card"><div className="card-title" style={{ marginBottom: 10 }}>Daily sales trend</div>
          <div className="chart-box"><ResponsiveContainer><BarChart data={cat.daily}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line-soft)" /><XAxis dataKey="date" tick={{ fontSize: 10, fill: "#8b93a6" }} />
            <YAxis tick={{ fontSize: 10, fill: "#8b93a6" }} /><Tooltip formatter={(v: any) => formatMoney(Number(v))} />
            <Bar dataKey="salesPaisa" name="Sales" fill="#dc2626" radius={[3, 3, 0, 0]} />
            <Bar dataKey="receivedPaisa" name="Received" fill="#34d399" radius={[3, 3, 0, 0]} />
          </BarChart></ResponsiveContainer></div>
        </div>
        <div className="card"><div className="card-title" style={{ marginBottom: 10 }}>Hourly sales performance</div>
          <div className="chart-box"><ResponsiveContainer><BarChart data={cat.hourly ?? []}>
            <CartesianGrid strokeDasharray="3 3" stroke="var(--line-soft)" /><XAxis dataKey="hour" tick={{ fontSize: 10, fill: "#8b93a6" }} />
            <YAxis tick={{ fontSize: 10, fill: "#8b93a6" }} /><Tooltip formatter={(v: any) => formatMoney(Number(v))} />
            <Bar dataKey="salesPaisa" name="Sales" fill="#ef4444" radius={[3, 3, 0, 0]} />
            <Bar dataKey="receivedPaisa" name="Received" fill="#34d399" radius={[3, 3, 0, 0]} />
          </BarChart></ResponsiveContainer></div>
        </div>
      </div>
      <div className="card" style={{ marginBottom: 14 }}><div className="card-title" style={{ marginBottom: 10 }}>Product-wise sales comparison</div>
        <div className="chart-box"><ResponsiveContainer><BarChart data={top} layout="vertical">
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line-soft)" /><XAxis type="number" tick={{ fontSize: 10, fill: "#8b93a6" }} />
          <YAxis type="category" dataKey="name" width={120} tick={{ fontSize: 10, fill: "#8b93a6" }} />
          <Tooltip formatter={(v: any) => formatMoney(Number(v))} /><Bar dataKey="salesPaisa" name="Sales" fill="#dc2626" radius={[0, 3, 3, 0]} />
        </BarChart></ResponsiveContainer></div>
      </div>
      <div className="card"><div className="card-head"><div className="card-title">Product-wise report</div><div className="spacer" /><span className="dim small">Click a product for its sales history</span></div>
        {!cat.products.length ? <Empty /> : <div className="tbl-wrap"><table><thead><tr><th>Product</th><th>Qty</th><th>Sales</th><th>Received</th><th>Paid (allocated)</th><th>Outstanding</th><th>Status</th></tr></thead><tbody>
          {cat.products.map((p: any) => <tr key={p.key} style={{ cursor: "pointer" }} onClick={() => onProduct(p)}>
            <td><strong>{p.name}</strong><div className="dim small">{p.sku || "—"}</div></td><td className="mono">{p.qty}</td>
            <td className="mono">{formatMoney(p.salesPaisa)}</td><td className="mono">{formatMoney(p.receivedPaisa)}</td>
            <td className="mono">{formatMoney(p.paidPaisa)}</td><td className="mono">{formatMoney(p.outstandingPaisa)}</td>
            <td><span className={`badge ${p.paymentStatus === "paid" ? "green" : p.paymentStatus === "partial" ? "amber" : "red"}`}>{p.paymentStatus.toUpperCase()}</span></td>
          </tr>)}
        </tbody></table></div>}
      </div>
      <div className="dim small" style={{ marginTop: 10 }}>Allocation method: {reportDataMethod(range)}</div>
    </div>
  );
}

function reportDataMethod(_range: { from: string; to: string }) {
  return "pro-rata by remaining item balance per payment, in received order. Sales and payments are never counted in the same bucket.";
}

function ProductDetail({ category, product, range, onClose, onBill, onCsv }: {
  category: Category | null; product: any; range: { from: string; to: string }; onClose: () => void;
  onBill: (id: string) => void; onCsv: () => void;
}) {
  const q = useGet<any>(["product-report", category?.id, product.key, range.from, range.to],
    `/api/reports/categories/${encodeURIComponent(category?.id ?? "")}/products/${encodeURIComponent(product.key)}?from=${range.from}&to=${range.to}`);
  return (
    <Modal title={`${product.name} — sales history`} onClose={onClose} wide>
      <div className="row"><div className="stat-label">Quantity</div><strong className="mono">{product.qty}</strong>
        <div className="spacer" /><button className="btn sm" onClick={onCsv}>Export product CSV</button></div>
      <div className="grid g4" style={{ margin: "14px 0" }}>
        <Stat label="Sales generated" value={formatMoney(product.salesPaisa)} />
        <Stat label="Received in period" value={formatMoney(product.receivedPaisa)} />
        <Stat label="Outstanding" value={formatMoney(product.outstandingPaisa)} />
        <Stat label="Discounts" value={formatMoney(product.discountsPaisa)} />
      </div>
      {q.isLoading ? <Loading /> : !q.data?.bills?.length ? <Empty title="No bills for this product" /> : (
        <div className="tbl-wrap"><table><thead><tr><th>Bill</th><th>Date</th><th>Customer</th><th>Qty</th><th>Sales</th><th>Paid</th><th>Due</th><th>Status</th></tr></thead><tbody>
          {q.data.bills.map((b: any) => <tr key={b.billId} style={{ cursor: "pointer" }} onClick={() => onBill(b.billId)}>
            <td className="mono">{b.billNumber}</td><td className="dim small">{new Date(b.createdAt).toLocaleString()}</td>
            <td>{b.customer}</td><td className="mono">{b.qty}</td><td className="mono">{formatMoney(b.salesPaisa)}</td>
            <td className="mono">{formatMoney(b.paidPaisa)}</td><td className="mono">{formatMoney(b.outstandingPaisa)}</td><td>{b.status}</td>
          </tr>)}
        </tbody></table></div>
      )}
      <div className="dim small" style={{ marginTop: 10 }}>Click a bill to open the original transaction.</div>
    </Modal>
  );
}
