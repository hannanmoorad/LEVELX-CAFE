import { useState } from "react";
import { ArrowUpRight, Search, Play, Square, Plus, Monitor, Wallet, ReceiptText, Ban } from "lucide-react";
import { formatMoney } from "@levelx/shared";
import { api, uid } from "../lib/api.js";
import { useGet, useSend } from "../lib/hooks.js";
import { useAuth } from "../lib/store.js";
import { BillDetail } from "./Receivables.js";
import { ReceiptModal } from "../components/Receipt.js";
import { Empty, Field, Loading, Modal, PageHead, Stat, StatusBadge, errText, useToast } from "../components/ui.js";

function today() {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const g = (t: string) => p.find((x) => x.type === t)?.value ?? "";
  return `${g("year")}-${g("month")}-${g("day")}`;
}

export function Dashboard({ go }: { go: (p: string) => void }) {
  const can = useAuth((s) => s.can);
  const report = useGet<any>(["dashboard-report", today()], `/api/reports?from=${today()}&to=${today()}`, { enabled: can("reports.view") });
  const low = useGet<{ products: any[] }>(["low-stock"], "/api/inventory/low-stock");
  const stations = useGet<{ stations: any[] }>(["stations"], "/api/stations");
  const receivables = useGet<{ totals: any }>(["bill-stats"], "/api/bills?limit=1");
  const user = useAuth((s) => s.user);
  const r = report.data;
  return (
    <div>
      <PageHead title={`Good day, ${user?.name?.split(" ")[0] ?? "there"}`} desc="Today at LEVELX CAFE" />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat label="Sales generated" value={can("reports.view") ? formatMoney(Number(r?.salesGeneratedPaisa ?? 0)) : "—"} foot={can("reports.view") ? "Bills created today" : "Manager access required"} icon={<ArrowUpRight size={17} />} />
        <Stat label="Payments received" value={can("reports.view") ? formatMoney(Number(r?.paymentsReceivedPaisa ?? 0)) : "—"} foot={can("reports.view") ? "Cash + online + card" : "Manager access required"} icon={<Wallet size={17} />} />
        <Stat label="Outstanding" value={formatMoney(Number(receivables.data?.totals?.balance ?? 0))} foot="All open receivables" icon={<ReceiptText size={17} />} />
        <Stat label="Bills today" value={can("reports.view") ? String(r?.billCount ?? 0) : "—"} foot={can("reports.view") ? `${r?.customerCount ?? 0} customers` : "Manager access required"} icon={<Monitor size={17} />} />
      </div>
      <div className="grid g2">
        <div className="card">
          <div className="card-head"><div className="card-title">Quick actions</div></div>
          <div className="grid g2" style={{ gap: 10 }}>
            <button className="btn primary block" onClick={() => go("pos")}><Plus size={15} /> New sale</button>
            <button className="btn block" onClick={() => go("receivables")}>Pending bills</button>
            <button className="btn block" onClick={() => go("customers")}>Find customer</button>
            <button className="btn block" onClick={() => go("reports")}>Reports</button>
          </div>
          <div className="card-title" style={{ margin: "20px 0 8px" }}>Payment mix today</div>
          {!r?.byMethod || !Object.keys(r.byMethod).length ? <Empty title="No payments today" /> : Object.entries(r.byMethod).map(([k, v]) => (
            <div className="sum-row" key={k} style={{ padding: "6px 0" }}><span className="small muted">{k.toUpperCase()}</span><span className="mono">{formatMoney(Number(v))}</span></div>
          ))}
        </div>
        <div className="card">
          <div className="card-head"><div className="card-title">Attention</div><div className="spacer" /><button className="btn sm" onClick={() => go("stations")}>Stations</button></div>
          <div className="small muted">Low stock</div>
          {!low.data?.products?.length ? <div className="badge green" style={{ marginTop: 8 }}>All good</div> : low.data.products.slice(0, 5).map((p) => (
            <div className="row small" key={p.id} style={{ padding: "6px 0", borderBottom: "1px solid var(--line-soft)" }}><span>{p.name}</span><div className="spacer" /><span className="badge amber mono">{p.stock_qty} left</span></div>
          ))}
          <div className="small muted" style={{ marginTop: 16 }}>Gaming stations</div>
          <div className="row wrap" style={{ marginTop: 8 }}>
            {stations.data?.stations?.map((s) => <span key={s.id} className={`badge ${s.status === "available" ? "green" : s.status === "occupied" ? "red" : "gray"}`}>{s.name} · {s.status}</span>)}
          </div>
        </div>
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
