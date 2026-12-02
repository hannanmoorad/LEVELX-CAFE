import { useMemo, useState } from "react";
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ArrowDownRight, ArrowUpRight, Search, Plus, Wallet, ReceiptText, Ban, Clock3, TrendingUp, ShoppingBag, AlertTriangle, Play, Square, Monitor } from "lucide-react";
import { formatMoney } from "@levelx/shared";
import { api, uid } from "../lib/api.js";
import { useGet, useSend } from "../lib/hooks.js";
import { useAuth } from "../lib/store.js";
import { BillDetail } from "./Receivables.js";
import { ReceiptModal } from "../components/Receipt.js";
import { Empty, Loading, Modal, PageHead, Stat, StatusBadge, errText, useToast } from "../components/ui.js";

function pkDate(d: Date) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(d);
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}
function today() { return pkDate(new Date()); }
function daysAgo(n: number) { return pkDate(new Date(Date.now() - n * 86_400_000)); }
function pctChange(cur: number, prev: number) { if (!prev) return cur ? 100 : 0; return Math.round(((cur - prev) / prev) * 100); }

export function Dashboard({ go }: { go: (p: string) => void }) {
  const can = useAuth((s) => s.can);
  const user = useAuth((s) => s.user);
  const [chartMode, setChartMode] = useState<"hourly" | "daily" | "weekly" | "monthly" | "yearly">("daily");
  const t = today(); const y = daysAgo(1);
  const report = useGet<any>(["dash-report", t], `/api/reports?from=${t}&to=${t}`, { enabled: can("reports.view") });
  const prev = useGet<any>(["dash-prev", y], `/api/reports?from=${y}&to=${y}`, { enabled: can("reports.view") });
  const catToday = useGet<any>(["dash-cat", t], `/api/reports/categories?from=${t}&to=${t}`, { enabled: can("reports.view") });
  const catPrev = useGet<any>(["dash-cat-prev", y], `/api/reports/categories?from=${y}&to=${y}`, { enabled: can("reports.view") });
  const low = useGet<{ products: any[] }>(["low-stock"], "/api/inventory/low-stock");
  const receivables = useGet<{ totals: any }>(["bill-stats"], "/api/bills?limit=1");
  const recent = useGet<{ bills: any[] }>(["recent-bills"], "/api/bills?limit=8");

  const chartRange = useMemo(() => {
    const now = new Date();
    if (chartMode === "hourly") return { from: t, to: t, prevFrom: y, prevTo: y };
    if (chartMode === "daily") return { from: daysAgo(6), to: t, prevFrom: daysAgo(13), prevTo: daysAgo(7) };
    if (chartMode === "weekly") return { from: daysAgo(27), to: t, prevFrom: daysAgo(55), prevTo: daysAgo(28) };
    if (chartMode === "monthly") return { from: pkDate(new Date(now.getFullYear(), now.getMonth() - 5, 1)), to: t, prevFrom: pkDate(new Date(now.getFullYear(), now.getMonth() - 11, 1)), prevTo: pkDate(new Date(now.getFullYear(), now.getMonth() - 6, 0)) };
    return { from: `${now.getFullYear() - 1}-01-01`, to: t, prevFrom: `${now.getFullYear() - 2}-01-01`, prevTo: `${now.getFullYear() - 1}-12-31` };
  }, [chartMode, t, y]);
  const chart = useGet<any>(["dash-chart", chartMode, chartRange.from, chartRange.to], `/api/reports?from=${chartRange.from}&to=${chartRange.to}`, { enabled: can("reports.view") });
  const chartPrev = useGet<any>(["dash-chart-prev", chartMode, chartRange.prevFrom, chartRange.prevTo], `/api/reports?from=${chartRange.prevFrom}&to=${chartRange.prevTo}`, { enabled: can("reports.view") });

  const r = report.data; const p = prev.data;
  const cats = catToday.data?.categories ?? [];
  const prevCats = new Map<string, any>((catPrev.data?.categories ?? []).map((c: any) => [c.id, c]));
  const chartData = useMemo(() => {
    if (chartMode === "hourly") {
      const cur = new Map((chart.data?.hourly ?? []).map((h: any) => [h.hour, h]));
      const pr = new Map((chartPrev.data?.hourly ?? []).map((h: any) => [h.hour, h]));
      return Array.from({ length: 24 }, (_, i) => { const h = `${String(i).padStart(2, "0")}:00`; const c: any = cur.get(h); const pv: any = pr.get(h); return { label: h, sales: Number(c?.salesPaisa ?? 0), payments: Number(c?.paymentsPaisa ?? 0), prevSales: Number(pv?.salesPaisa ?? 0) }; });
    }
    const cur = new Map((chart.data?.daily ?? []).map((d: any) => [d.date, d]));
    const pr = new Map((chartPrev.data?.daily ?? []).map((d: any) => [d.date, d]));
    const keys = [...new Set([...cur.keys(), ...pr.keys()])].map(String).sort();
    return keys.map((k) => { const c: any = cur.get(k); const pv: any = pr.get(k); return { label: k.slice(5), sales: Number(c?.salesPaisa ?? 0), payments: Number(c?.paymentsPaisa ?? 0), prevSales: Number(pv?.salesPaisa ?? 0) }; });
  }, [chartMode, chart.data, chartPrev.data]);

  const topProducts = useMemo(() => {
    const all: any[] = [];
    for (const c of cats) for (const prd of c.products ?? []) all.push({ ...prd, category: c.name });
    return all.sort((a, b) => b.qty - a.qty).slice(0, 8);
  }, [cats]);
  const totalSales = Number(r?.salesGeneratedPaisa ?? 0);

  const delta = (cur: number, prevV: number) => {
    const pc = pctChange(cur, prevV); const up = pc >= 0;
    return <span className={`badge ${up ? "green" : "red"}`} style={{ marginLeft: 8 }}>{up ? <ArrowUpRight size={10} /> : <ArrowDownRight size={10} />} {Math.abs(pc)}%</span>;
  };

  return (
    <div>
      <PageHead
        title={`Good day, ${user?.name?.split(" ")[0] ?? "there"}`}
        desc={`${new Date().toLocaleDateString("en-PK", { weekday: "long", year: "numeric", month: "long", day: "numeric", timeZone: "Asia/Karachi" })} · LEVELX CAFE`}
        actions={<div className="row"><button className="btn primary" onClick={() => go("pos")}><Plus size={14} /> New Sale</button><button className="btn" onClick={() => go("receivables")}>Pending Receivables</button><button className="btn" onClick={() => go("reports")}>View Reports</button></div>}
      />

      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat label="Today's Sales Generated" value={can("reports.view") ? formatMoney(totalSales) : "—"} foot={can("reports.view") ? <>{delta(totalSales, Number(p?.salesGeneratedPaisa ?? 0))} vs yesterday</> : "Manager access required"} icon={<TrendingUp size={17} />} />
        <Stat label="Today's Payments Received" value={can("reports.view") ? formatMoney(Number(r?.paymentsReceivedPaisa ?? 0)) : "—"} foot={can("reports.view") ? <>{delta(Number(r?.paymentsReceivedPaisa ?? 0), Number(p?.paymentsReceivedPaisa ?? 0))} vs yesterday</> : "Manager access required"} icon={<Wallet size={17} />} />
        <Stat label="Outstanding Receivables" value={formatMoney(Number(receivables.data?.totals?.balance ?? 0))} foot="All open balances" icon={<ReceiptText size={17} />} />
        <Stat label="Today's Transactions" value={can("reports.view") ? String(r?.billCount ?? 0) : "—"} foot={can("reports.view") ? <>Discounts {formatMoney(Number(r?.discountsPaisa ?? 0))} · Gaming {formatMoney(Number(r?.gamingRevenuePaisa ?? 0))}</> : "Manager access required"} icon={<ShoppingBag size={17} />} />
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row" style={{ marginBottom: 12 }}><div className="card-title">Sales performance</div><div className="spacer" />
          {(["hourly", "daily", "weekly", "monthly", "yearly"] as const).map((m) => <button key={m} className={`btn sm ${chartMode === m ? "primary" : ""}`} onClick={() => setChartMode(m)}>{m.charAt(0).toUpperCase() + m.slice(1)}</button>)}
        </div>
        <div className="chart-box"><ResponsiveContainer><AreaChart data={chartData}>
          <defs><linearGradient id="sg" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="#dc2626" stopOpacity={0.25} /><stop offset="95%" stopColor="#dc2626" stopOpacity={0} /></linearGradient></defs>
          <CartesianGrid strokeDasharray="3 3" stroke="var(--line-soft)" /><XAxis dataKey="label" tick={{ fontSize: 10, fill: "#8b93a6" }} /><YAxis tick={{ fontSize: 10, fill: "#8b93a6" }} />
          <Tooltip formatter={(v: any, n: any) => [formatMoney(Number(v)), n]} />
          <Area type="monotone" dataKey="sales" name="Sales" stroke="#dc2626" fill="url(#sg)" />
          <Area type="monotone" dataKey="payments" name="Payments" stroke="#34d399" fill="transparent" />
          <Area type="monotone" dataKey="prevSales" name="Previous period" stroke="#737373" strokeDasharray="4 4" fill="transparent" />
        </AreaChart></ResponsiveContainer></div>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="card-head"><div className="card-title">Category performance</div><div className="spacer" /><button className="btn sm" onClick={() => go("category-analytics")}>Open analytics</button></div>
        <div className="grid g4">
          {cats.length ? cats.map((c: any) => { const pv = prevCats.get(c.id); const share = totalSales ? Math.round((c.salesPaisa / totalSales) * 100) : 0; return (
            <button key={c.id} className="card" style={{ textAlign: "left", cursor: "pointer", padding: 14 }} onClick={() => {
              const n = String(c.name).toUpperCase();
              if (c.id === "cat_food" || n.includes("FOOD")) go("food-analytics");
              else if (c.id === "cat_drinks" || n.includes("DRINK")) go("drinks-analytics");
              else if (c.id === "cat_chips" || n.includes("CHIP") || n.includes("SNACK")) go("snacks-analytics");
              else if (c.id === "cat_custom" || n.includes("CUSTOM")) go("custom-analytics");
              else if (c.id === "cat_gaming" || n.includes("GAMING")) go("gaming-analytics");
              else go("all-sales");
            }}>
              <div className="row"><strong style={{ fontSize: 12 }}>{c.name}</strong><div className="spacer" /><span className="badge violet">{share}%</span></div>
              <div className="mono" style={{ font: "700 20px var(--display)", margin: "8px 0 2px" }}>{formatMoney(c.salesPaisa)}</div>
              <div className="dim small">Received {formatMoney(c.receivedPaisa)} · Due {formatMoney(c.outstandingPaisa)}</div>
              <div className="row small" style={{ marginTop: 8 }}><span>{c.qty} units</span><div className="spacer" />{pv ? delta(c.salesPaisa, pv.salesPaisa) : <span className="dim">new</span>}</div>
            </button>
          ); }) : <Empty title="No category sales today" />}
        </div>
      </div>

      <div className="grid g2" style={{ marginBottom: 16 }}>
        <div className="card">
          <div className="card-head"><div className="card-title">Top selling products</div></div>
          {!topProducts.length ? <Empty title="No sales yet" /> : <div className="tbl-wrap"><table><thead><tr><th>Product</th><th>Category</th><th>Qty</th><th>Sales</th><th>Received</th></tr></thead><tbody>
            {topProducts.map((p: any) => <tr key={p.key}><td><strong>{p.name}</strong></td><td className="small dim">{p.category}</td><td className="mono">{p.qty}</td><td className="mono">{formatMoney(p.salesPaisa)}</td><td className="mono">{formatMoney(p.receivedPaisa)}</td></tr>)}
          </tbody></table></div>}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title">Business insights</div></div>
          <div style={{ display: "grid", gap: 8 }}>
            {cats.length > 0 && <div className="row small"><TrendingUp size={14} className="muted" /> Best category today: <strong>{cats[0].name}</strong> ({formatMoney(cats[0].salesPaisa)})</div>}
            {topProducts[0] && <div className="row small"><ShoppingBag size={14} className="muted" /> Most sold: <strong>{topProducts[0].name}</strong> ({topProducts[0].qty} units)</div>}
            {Number(receivables.data?.totals?.balance ?? 0) > 0 && <div className="row small"><AlertTriangle size={14} className="muted" /> Outstanding receivables: <strong>{formatMoney(Number(receivables.data?.totals?.balance ?? 0))}</strong></div>}
            {(low.data?.products?.length ?? 0) > 0 && <div className="row small"><AlertTriangle size={14} className="muted" /> Low stock items: <strong>{low.data!.products.length}</strong></div>}
            {Number(r?.gamingRevenuePaisa ?? 0) > 0 && <div className="row small"><Clock3 size={14} className="muted" /> Gaming revenue today: <strong>{formatMoney(Number(r.gamingRevenuePaisa))}</strong></div>}
            {!cats.length && !topProducts.length && <Empty title="No insights yet" text="Create sales to see business insights." />}
          </div>
          <div className="card-title" style={{ margin: "18px 0 8px" }}>Payment mix today</div>
          {!r?.byMethod || !Object.keys(r.byMethod).length ? <div className="dim small">No payments today</div> : Object.entries(r.byMethod).map(([k, v]) => (
            <div className="sum-row" key={k} style={{ padding: "5px 0" }}><span className="small muted">{k.toUpperCase()}</span><span className="mono">{formatMoney(Number(v))}</span></div>
          ))}
        </div>
      </div>

      <div className="card">
        <div className="card-head"><div className="card-title">Recent transactions</div><div className="spacer" /><button className="btn sm" onClick={() => go("sales")}>View all</button></div>
        {!recent.data?.bills?.length ? <Empty title="No transactions yet" /> : <div className="tbl-wrap"><table><thead><tr><th>Bill</th><th>Customer</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Time</th></tr></thead><tbody>
          {recent.data.bills.map((b: any) => <tr key={b.id}><td className="mono">{b.bill_number}</td><td>{b.customer_name || b.guest_name || "Guest"}</td><td className="mono">{formatMoney(b.total_paisa)}</td><td className="mono">{formatMoney(b.paid_paisa)}</td><td className="mono">{formatMoney(b.total_paisa - b.paid_paisa)}</td><td><StatusBadge status={b.status === "void" ? "void" : b.payment_status} /></td><td className="dim small">{new Date(b.created_at).toLocaleString()}</td></tr>)}
        </tbody></table></div>}
      </div>
    </div>
  );
}

export function SalesHistory() {
  const [search, setSearch] = useState(""); const [status, setStatus] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const [detail, setDetail] = useState<string | null>(null); const [receipt, setReceipt] = useState<string | null>(null);
  const list = useGet<{ bills: any[]; totals: any }>(["history", search, status, from, to],
    `/api/bills?limit=200${search ? `&search=${encodeURIComponent(search)}` : ""}${status ? `&paymentStatus=${status}` : ""}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`);
  return (
    <div>
      <PageHead title="Sales History" desc="Complete transaction ledger — historical data survives product archives" />
      <div className="card" style={{ marginBottom: 14 }}><div className="row wrap">
        <div className="search-box"><Search /><input className="input" placeholder="Bill, customer, phone…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <select className="select" style={{ width: 140 }} value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All</option><option value="unpaid">Pending</option><option value="partial">Partial</option><option value="paid">Paid</option><option value="void">Void</option></select>
        <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div></div>
      <div className="tbl-wrap">
        {list.isLoading ? <Loading /> : !list.data?.bills?.length ? <Empty title="No transactions" /> : (
          <table><thead><tr><th>Bill ID</th><th>Customer</th><th>Total</th><th>Discount</th><th>Paid</th><th>Balance</th><th>Status</th><th>Created</th><th>Cashier</th><th></th></tr></thead><tbody>
            {list.data.bills.map((b) => <tr key={b.id}>
              <td className="mono" style={{ fontWeight: 600 }}>{b.bill_number}</td>
              <td>{b.customer_name || b.guest_name || "Guest"}</td>
              <td className="mono">{formatMoney(b.total_paisa)}</td>
              <td className="mono">{formatMoney(b.item_discount_paisa + b.bill_discount_paisa)}</td>
              <td className="mono">{formatMoney(b.paid_paisa)}</td>
              <td className="mono">{formatMoney(b.total_paisa - b.paid_paisa)}</td>
              <td><StatusBadge status={b.status === "void" ? "void" : b.payment_status} /></td>
              <td className="dim small">{new Date(b.created_at).toLocaleString()}</td>
              <td className="small">{b.cashier_name}</td>
              <td><div className="row"><button className="btn sm" onClick={() => setDetail(b.id)}>Details</button>
                {b.status !== "void" && b.payment_status !== "unpaid" && <button className="btn sm" title="Receipt" onClick={() => setReceipt(b.id)}><ReceiptText size={12} /></button>}</div></td>
            </tr>)}
          </tbody></table>
        )}
      </div>
      {detail && <BillDetail id={detail} onClose={() => setDetail(null)} />}
      {receipt && <ReceiptModal billId={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

export function Payments() {
  const [method, setMethod] = useState(""); const [from, setFrom] = useState(""); const [to, setTo] = useState("");
  const list = useGet<{ payments: any[]; totals: any }>(["payments", method, from, to],
    `/api/payments?limit=200${method ? `&method=${method}` : ""}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`);
  const send = useSend(); const toast = useToast(); const can = useAuth((s) => s.can);
  return (
    <div>
      <PageHead title="Payments" desc={`${formatMoney(Number(list.data?.totals?.total ?? 0))} received in view`} />
      <div className="card" style={{ marginBottom: 14 }}><div className="row wrap">
        <select className="select" style={{ width: 200 }} value={method} onChange={(e) => setMethod(e.target.value)}><option value="">All methods</option><option value="cash">Cash</option><option value="online">Online</option><option value="card">Card</option><option value="other">Other</option></select>
        <input className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} /><input className="input" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
      </div></div>
      <div className="tbl-wrap">
        {list.isLoading ? <Loading /> : !list.data?.payments?.length ? <Empty title="No payments recorded" /> : (
          <table><thead><tr><th>Bill</th><th>Customer</th><th>Amount</th><th>Method</th><th>Reference</th><th>Received by</th><th>When</th><th></th></tr></thead><tbody>
            {list.data.payments.map((p) => <tr key={p.id}>
              <td className="mono">{p.bill_number}</td><td>{p.customer_name || "Guest"}</td>
              <td className="mono" style={{ fontWeight: 700 }}>{formatMoney(p.amount_paisa)}</td>
              <td><span className="badge blue">{p.method.toUpperCase()}</span></td><td className="small">{p.reference || "—"}</td>
              <td className="small">{p.cashier_name}</td><td className="dim small">{new Date(p.received_at).toLocaleString()}</td>
              <td>{can("payments.void") && <button className="btn danger sm" title="Void payment" onClick={async () => {
                const reason = window.prompt("Void reason (audit required)"); if (!reason) return;
                try { await send.mutateAsync({ path: `/api/payments/${p.id}/void`, method: "POST", body: { reason } }); toast.push("Payment voided and balance restored"); }
                catch (e) { toast.push(errText(e), "err"); }
              }}><Ban size={12} /></button>}</td>
            </tr>)}
          </tbody></table>
        )}
      </div>
    </div>
  );
}


export function Stations() {
  const stations = useGet<{ stations: any[] }>(["stations"], "/api/stations", { refetchInterval: 15_000 });
  const sessions = useGet<{ sessions: any[] }>(["sessions"], "/api/gaming/sessions?limit=50", { refetchInterval: 15_000 });
  const bills = useGet<{ bills: any[] }>(["open-bills"], "/api/bills?limit=100&paymentStatus=unpaid");
  const [start, setStart] = useState<any | null>(null);
  const [link, setLink] = useState<any | null>(null);
  const send = useSend(); const toast = useToast();
  const act = async (path: string, body: any, msg: string) => {
    try { await send.mutateAsync({ path, method: "POST", body }); toast.push(msg); }
    catch (e) { toast.push(errText(e), "err"); }
  };
  return (
    <div>
      <PageHead title="Gaming Stations" desc="Start sessions, bill by actual duration, link charges to a customer bill" />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        {stations.data?.stations?.map((s) => (
          <div className="card" key={s.id}>
            <div className="row"><Monitor size={17} /><strong>{s.name}</strong><div className="spacer" /><StatusBadge status={s.status} /></div>
            <div className="dim small" style={{ margin: "10px 0 4px" }}>{s.type || "Gaming station"}</div>
            <div className="mono" style={{ fontWeight: 700 }}>{formatMoney(s.hourly_rate_paisa)}<span className="dim small"> /hr</span></div>
            <div className="dim small">{s.billing_interval_min} min billing interval</div>
            <div className="row" style={{ marginTop: 14 }}>
              {s.status === "available" ? <button className="btn primary sm block" onClick={() => setStart(s)}><Play size={12} /> Start</button>
                : <button className="btn sm block" onClick={async () => {
                  const active = sessions.data?.sessions?.find((x) => x.station_id === s.id && x.status === "active");
                  if (active) await act(`/api/gaming/sessions/${active.id}/stop`, {}, "Session stopped and charge calculated");
                }}><Square size={12} /> Stop</button>}
            </div>
          </div>
        ))}
      </div>
      <div className="card"><div className="card-head"><div className="card-title">Sessions</div></div>
        {!sessions.data?.sessions?.length ? <Empty title="No sessions yet" /> : <div className="tbl-wrap"><table><thead><tr><th>Station</th><th>Customer</th><th>Started</th><th>Minutes</th><th>Amount</th><th>Status</th><th></th></tr></thead><tbody>
          {sessions.data.sessions.map((s) => <tr key={s.id}><td>{s.station_name}</td><td>{s.customer_name || "Guest"}</td><td className="small">{new Date(s.started_at).toLocaleString()}</td><td className="mono">{s.billed_minutes ?? "—"}</td><td className="mono">{formatMoney(s.amount_paisa ?? 0)}</td><td><StatusBadge status={s.status} /></td>
            <td>{s.status === "ended" && <button className="btn sm" onClick={() => setLink(s)}>Add to bill</button>}</td></tr>)}
        </tbody></table></div>}
      </div>
      {start && <StartModal station={start} onClose={() => setStart(null)} />}
      {link && <Modal title="Add gaming charge to bill" onClose={() => setLink(null)}>
        <div className="field"><label>Select an open bill</label><select className="select" id="gaming-bill">
          {(bills.data?.bills ?? []).filter((b) => b.payment_status !== "paid").map((b) => <option key={b.id} value={b.id}>{b.bill_number} · {b.customer_name || "Guest"} · {formatMoney(b.total_paisa)}</option>)}
        </select></div>
        <div className="toast info" style={{ position: "static", marginTop: 12 }}>Charge: {formatMoney(link.amount_paisa)} for {link.billed_minutes} minutes. A session can only be billed once.</div>
        <button className="btn primary block" style={{ marginTop: 14 }} onClick={async () => {
          const billId = (document.getElementById("gaming-bill") as HTMLSelectElement)?.value;
          if (!billId) { toast.push("Create an open bill first", "err"); return; }
          await act(`/api/gaming/sessions/${link.id}/add-to-bill`, { billId }, "Gaming charge added to bill"); setLink(null);
        }}>Add charge</button>
      </Modal>}
    </div>
  );
}

function StartModal({ station, onClose }: { station: any; onClose: () => void }) {
  const [search, setSearch] = useState(""); const [customerId, setCustomerId] = useState<string | null>(null); const [name, setName] = useState("");
  const customers = useGet<{ customers: any[] }>(["cust-search", search], `/api/customers?search=${encodeURIComponent(search)}`);
  const send = useSend(); const toast = useToast();
  return (
    <Modal title={`Start session — ${station.name}`} onClose={onClose}>
      <div className="search-box" style={{ maxWidth: "none", marginBottom: 10 }}><Search /><input className="input" placeholder="Find customer…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
      <div style={{ maxHeight: 180, overflow: "auto" }}>
        {customers.data?.customers?.map((c) => <button key={c.id} className="btn ghost" style={{ width: "100%", justifyContent: "space-between" }} onClick={() => { setCustomerId(c.id); setName(c.name); }}>
          <span>{c.name}</span><span className="dim small">{c.phone}</span></button>)}
      </div>
      {name && <div className="badge green" style={{ marginTop: 8 }}>{name} selected</div>}
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={async () => {
        try { await send.mutateAsync({ path: "/api/gaming/sessions", method: "POST", body: { stationId: station.id, customerId: customerId || undefined } }); toast.push("Session started"); onClose(); }
        catch (e) { toast.push(errText(e), "err"); }
      }}><Play size={14} /> Start session</button>
    </Modal>
  );
}
