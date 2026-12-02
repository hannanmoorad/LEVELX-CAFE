import { useState } from "react";
import { Search, Plus, UsersRound } from "lucide-react";
import { formatMoney } from "@levelx/shared";
import { api } from "../lib/api.js";
import { useGet } from "../lib/hooks.js";
import { Empty, Field, Loading, Modal, PageHead, Stat, StatusBadge, errText, useToast } from "../components/ui.js";
import { BillDetail } from "./Receivables.js";

export function Customers() {
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<string | null>(null);
  const [create, setCreate] = useState(false);
  const list = useGet<{ customers: any[]; total: number }>(["customers", search], `/api/customers?search=${encodeURIComponent(search)}`);
  return (
    <div>
      <PageHead title="Customers" desc={`${list.data?.total ?? 0} registered customers`} actions={<button className="btn primary" onClick={() => setCreate(true)}><Plus size={14} /> Add customer</button>} />
      <div className="card" style={{ marginBottom: 14 }}><div className="search-box"><Search /><input className="input" placeholder="Search by name or phoneâ€¦" value={search} onChange={(e) => setSearch(e.target.value)} /></div></div>
      <div className="tbl-wrap">
        {list.isLoading ? <Loading /> : !list.data?.customers?.length ? <Empty title="No customers found" /> : (
          <table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Pending bills</th><th>Outstanding</th><th>Last visit</th><th></th></tr></thead><tbody>
            {list.data.customers.map((c) => <tr key={c.id}>
              <td><strong>{c.name}</strong>{c.is_walkin ? <span className="badge gray" style={{ marginLeft: 6 }}>GUEST</span> : null}</td>
              <td className="mono">{c.phone}</td><td className="dim small">{c.email || "â€”"}</td>
              <td className="mono">{c.pending_bills}</td>
              <td className="mono" style={{ color: Number(c.balance_paisa) > 0 ? "var(--amber)" : "var(--green)" }}>{formatMoney(Number(c.balance_paisa))}</td>
              <td className="dim small">{c.last_visit_at ? new Date(c.last_visit_at).toLocaleString() : "â€”"}</td>
              <td><button className="btn sm" onClick={() => setSelected(c.id)}>Profile</button></td>
            </tr>)}
          </tbody></table>
        )}
      </div>
      {create && <CustomerForm onClose={() => setCreate(false)} />}
      {selected && <CustomerProfile id={selected} onClose={() => setSelected(null)} />}
    </div>
  );
}

function CustomerForm({ onClose }: { onClose: () => void }) {
  const [name, setName] = useState(""); const [phone, setPhone] = useState(""); const [email, setEmail] = useState(""); const [notes, setNotes] = useState("");
  const toast = useToast();
  return (
    <Modal title="Add customer" onClose={onClose}>
      <div className="grid g2">
        <Field label="Name *"><input className="input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></Field>
        <Field label="Phone *"><input className="input mono" value={phone} onChange={(e) => setPhone(e.target.value)} /></Field>
        <Field label="Email"><input className="input" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Notes"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
      </div>
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={async () => {
        try { const r = await api<any>("/api/customers", { method: "POST", body: { name, phone, email: email || null, notes: notes || null } }); toast.push(r.existing ? "Existing customer selected" : "Customer created"); onClose(); }
        catch (e) { toast.push(errText(e), "err"); }
      }}>Save customer</button>
    </Modal>
  );
}

function CustomerProfile({ id, onClose }: { id: string; onClose: () => void }) {
  const p = useGet<any>(["customer-profile", id], `/api/customers/${id}`);
  const [bill, setBill] = useState<string | null>(null);
  const d = p.data;
  return (
    <Modal title="Customer profile" onClose={onClose} wide>
      {p.isLoading ? <Loading /> : !d ? <Empty /> : <>
        <div className="grid g4" style={{ marginBottom: 16 }}>
          <Stat label="Name" value={d.customer.name} foot={d.customer.phone} icon={<UsersRound size={17} />} />
          <Stat label="Purchases" value={formatMoney(Number(d.totals.purchases_paisa))} />
          <Stat label="Payments" value={formatMoney(Number(d.totals.paid_paisa))} />
          <Stat label="Outstanding" value={formatMoney(Number(d.totals.outstanding_paisa))} />
        </div>
        <div className="grid g2">
          <div><div className="card-title" style={{ marginBottom: 8 }}>Bills</div>
            <div style={{ maxHeight: 280, overflow: "auto" }} className="tbl-wrap"><table><thead><tr><th>Bill</th><th>Total</th><th>Balance</th><th>Status</th><th></th></tr></thead><tbody>
              {d.bills.map((b: any) => <tr key={b.id}><td className="mono">{b.bill_number}</td><td className="mono">{formatMoney(b.total_paisa)}</td><td className="mono">{formatMoney(b.total_paisa - b.paid_paisa)}</td><td><StatusBadge status={b.status === "void" ? "void" : b.payment_status} /></td><td><button className="btn sm" onClick={() => setBill(b.id)}>Open</button></td></tr>)}
            </tbody></table></div>
          </div>
          <div><div className="card-title" style={{ marginBottom: 8 }}>Payments &amp; gaming</div>
            <div style={{ maxHeight: 280, overflow: "auto" }}>
              {d.payments.map((pay: any) => <div key={pay.id} className="card small" style={{ marginBottom: 6, padding: 8, background: "var(--bg-card-2)" }}>
                <div className="row"><span className="badge green">{pay.method}</span><strong className="mono">{formatMoney(pay.amount_paisa)}</strong><div className="spacer" /><span className="dim">{new Date(pay.received_at).toLocaleDateString()}</span></div>
              </div>)}
              {d.gamingSessions.map((s: any) => <div key={s.id} className="card small" style={{ marginBottom: 6, padding: 8, background: "var(--bg-card-2)" }}>
                Gaming session Â· {s.status} Â· {s.billed_minutes ?? 0} min Â· {formatMoney(s.amount_paisa ?? 0)}
              </div>)}
            </div>
          </div>
        </div>
      </>}
      {bill && <BillDetail id={bill} onClose={() => setBill(null)} />}
    </Modal>
  );
}

