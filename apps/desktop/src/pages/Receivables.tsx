import { useState } from "react";
import { Search, Wallet, Receipt, Ban, Clock3, UsersRound } from "lucide-react";
import { formatMoney } from "@levelx/shared";
import { api } from "../lib/api.js";
import { rupees, useAuth } from "../lib/store.js";
import { useGet, useSend } from "../lib/hooks.js";
import { PaymentFlow } from "./POS.js";
import { ReceiptModal } from "../components/Receipt.js";
import { Empty, Loading, Modal, PageHead, Stat, StatusBadge, errText, useToast } from "../components/ui.js";

export function Receivables() {
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [date, setDate] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [pay, setPay] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<string | null>(null);
  const send = useSend();
  const toast = useToast();
  const can = useAuth((s) => s.can);

  const query = `/api/bills?limit=200${search ? `&search=${encodeURIComponent(search)}` : ""}${status ? `&paymentStatus=${status}` : ""}${date ? `&from=${date}&to=${date}` : ""}`;
  const list = useGet<{ bills: any[]; totals: any }>(["bills", search, status, date], query);
  const stats = useGet<{ totals: any }>(["bill-stats"], "/api/bills?limit=1");

  const voidBill = async (id: string) => {
    if (!window.confirm("Cancel this bill? Stock will be restored.")) return;
    const reason = window.prompt("Cancellation reason");
    if (!reason) return;
    try {
      await send.mutateAsync({ path: `/api/bills/${id}/void`, method: "POST", body: { reason } });
      toast.push("Bill cancelled and stock restored");
    } catch (e) { toast.push(errText(e), "err"); }
  };

  return (
    <div>
      <PageHead title="Pending Receivables" desc="Bills created, payments collected, balances outstanding"
        actions={<button className="btn" onClick={() => list.refetch()}><Clock3 size={14} /> Refresh</button>} />
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <Stat label="Outstanding total" value={formatMoney(Number(stats.data?.totals?.balance ?? 0))} foot="Across all pending bills" icon={<Wallet size={17} />} />
        <Stat label="Open bills" value={String(stats.data?.totals?.n ?? 0)} foot="All bill records" icon={<Receipt size={17} />} />
        <Stat label="Filtered balance" value={formatMoney(Number(list.data?.totals?.balance ?? 0))} foot="Current filter" icon={<UsersRound size={17} />} />
        <Stat label="Filtered bills" value={String(list.data?.totals?.n ?? 0)} foot="Current filter" />
      </div>
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row wrap">
          <div className="search-box"><Search /><input className="input" placeholder="Search customer, phone or bill…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <select className="select" style={{ width: 160 }} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All statuses</option><option value="unpaid">Pending</option><option value="partial">Partially paid</option><option value="paid">Paid</option>
          </select>
          <input className="input" type="date" style={{ width: 160 }} value={date} onChange={(e) => setDate(e.target.value)} />
          <div className="spacer" />
          <span className="dim small">Today / week / month filters available in Reports</span>
        </div>
      </div>
      <div className="tbl-wrap">
        {list.isLoading ? <Loading /> : !list.data?.bills?.length ? <Empty title="No bills found" text="Create a pending bill from the POS." /> : (
          <table>
            <thead><tr><th>Bill</th><th>Customer</th><th>Items</th><th>Total</th><th>Paid</th><th>Balance</th><th>Status</th><th>Created</th><th></th></tr></thead>
            <tbody>
              {list.data.bills.map((b) => (
                <tr key={b.id}>
                  <td className="mono" style={{ fontWeight: 600 }}>{b.bill_number}</td>
                  <td>{b.customer_name || b.guest_name || "Guest"}<div className="dim small">{b.customer_phone || b.guest_phone || ""}</div></td>
                  <td className="mono">{b.payment_count}</td>
                  <td className="mono">{formatMoney(Number(b.total_paisa))}</td>
                  <td className="mono">{formatMoney(Number(b.paid_paisa))}</td>
                  <td className="mono" style={{ fontWeight: 700, color: Number(b.total_paisa) - Number(b.paid_paisa) > 0 ? "var(--amber)" : "var(--green)" }}>
                    {formatMoney(Number(b.total_paisa) - Number(b.paid_paisa))}
                  </td>
                  <td><StatusBadge status={b.status === "void" ? "void" : b.payment_status} /></td>
                  <td className="dim small">{new Date(b.created_at).toLocaleString()}</td>
                  <td>
                    <div className="row">
                      <button className="btn sm" onClick={() => setSelected(b.id)}>Open</button>
                      {b.status !== "void" && b.payment_status !== "paid" && <button className="btn primary sm" onClick={() => setPay(b.id)}><Wallet size={12} /> Pay</button>}
                      {b.status !== "void" && can("bills.void") && <button className="btn danger sm" onClick={() => voidBill(b.id)}><Ban size={12} /></button>}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {selected && <BillDetail id={selected} onClose={() => setSelected(null)} onPay={() => { setPay(selected); setSelected(null); }} onReceipt={() => { setReceipt(selected); setSelected(null); }} />}
      {pay && <PaymentFlow billId={pay} onClose={() => setPay(null)} />}
      {receipt && <ReceiptModal billId={receipt} onClose={() => setReceipt(null)} />}
    </div>
  );
}

export function BillDetail({ id, onClose, onPay, onReceipt }: { id: string; onClose: () => void; onPay?: () => void; onReceipt?: () => void }) {
  const detail = useGet<any>(["bill-detail", id], `/api/bills/${id}`);
  const d = detail.data;
  const age = d?.bill ? Math.max(0, Math.round((Date.now() - Number(d.bill.created_at)) / 3_600_000)) : 0;
  return (
    <Modal title={`Bill ${d?.bill?.bill_number ?? ""}`} onClose={onClose} wide>
      {detail.isLoading ? <Loading /> : !d ? <Empty /> : <>
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <div><div className="dim small">Customer</div><strong>{d.bill.customer_name || d.bill.guest_name || "Guest"}</strong><div className="dim small">{d.bill.customer_phone || d.bill.guest_phone || ""}</div></div>
          <div><div className="dim small">Created</div><strong className="small">{new Date(d.bill.created_at).toLocaleString()}</strong><div className="dim small">{age}h old</div></div>
          <div><div className="dim small">Total</div><strong className="mono">{formatMoney(Number(d.bill.total_paisa))}</strong></div>
          <div><div className="dim small">Balance</div><strong className="mono" style={{ color: "var(--amber)" }}>{formatMoney(Number(d.balancePaisa))}</strong></div>
        </div>
        <div className="grid g2">
          <div>
            <div className="card-title" style={{ marginBottom: 8 }}>Purchased items</div>
            <div className="tbl-wrap">
              <table><thead><tr><th>Item</th><th>Qty</th><th>Price</th><th>Disc</th><th>Total</th></tr></thead><tbody>
                {d.items.map((i: any) => <tr key={i.id}><td>{i.name}</td><td className="mono">{i.qty}</td><td className="mono">{formatMoney(i.unit_price_paisa)}</td><td className="mono">{formatMoney(i.discount_paisa)}</td><td className="mono">{formatMoney(i.line_total_paisa)}</td></tr>)}
              </tbody></table>
            </div>
            {d.bill.notes && <div className="small muted" style={{ marginTop: 8 }}>Note: {d.bill.notes}</div>}
          </div>
          <div>
            <div className="card-title" style={{ marginBottom: 8 }}>Payment timeline</div>
            {!d.payments.length ? <Empty title="No payments yet" text="This bill is fully outstanding." /> : (
              <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                {d.payments.map((p: any) => (
                  <div key={p.id} className="card" style={{ padding: 10, background: "var(--bg-card-2)" }}>
                    <div className="row"><StatusBadge status={p.status} /><span className="mono" style={{ fontWeight: 700 }}>{formatMoney(Number(p.amount_paisa))}</span><div className="spacer" /><span className="dim small">{new Date(p.received_at).toLocaleString()}</span></div>
                    <div className="small muted" style={{ marginTop: 5 }}>{p.method}{p.reference ? ` · ${p.reference}` : ""} · by {p.cashier_name}</div>
                  </div>
                ))}
              </div>
            )}
            <div className="row" style={{ marginTop: 14 }}>
              {onPay && d.bill.status !== "void" && d.bill.payment_status !== "paid" && <button className="btn primary" onClick={onPay}>Receive payment</button>}
              {onReceipt && d.receiptAvailable && <button className="btn" onClick={onReceipt}><Receipt size={14} /> Receipt</button>}
            </div>
          </div>
        </div>
      </>}
    </Modal>
  );
}
