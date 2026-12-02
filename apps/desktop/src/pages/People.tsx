import { useState } from "react";
import { Search, Plus, UsersRound, ShieldCheck, Pencil, KeyRound } from "lucide-react";
import { formatMoney } from "@levelx/shared";
import { api } from "../lib/api.js";
import { useGet, useSend } from "../lib/hooks.js";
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
      <div className="card" style={{ marginBottom: 14 }}><div className="search-box"><Search /><input className="input" placeholder="Search by name or phone…" value={search} onChange={(e) => setSearch(e.target.value)} /></div></div>
      <div className="tbl-wrap">
        {list.isLoading ? <Loading /> : !list.data?.customers?.length ? <Empty title="No customers found" /> : (
          <table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Pending bills</th><th>Outstanding</th><th>Last visit</th><th></th></tr></thead><tbody>
            {list.data.customers.map((c) => <tr key={c.id}>
              <td><strong>{c.name}</strong>{c.is_walkin ? <span className="badge gray" style={{ marginLeft: 6 }}>GUEST</span> : null}</td>
              <td className="mono">{c.phone}</td><td className="dim small">{c.email || "—"}</td>
              <td className="mono">{c.pending_bills}</td>
              <td className="mono" style={{ color: Number(c.balance_paisa) > 0 ? "var(--amber)" : "var(--green)" }}>{formatMoney(Number(c.balance_paisa))}</td>
              <td className="dim small">{c.last_visit_at ? new Date(c.last_visit_at).toLocaleString() : "—"}</td>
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
                Gaming session · {s.status} · {s.billed_minutes ?? 0} min · {formatMoney(s.amount_paisa ?? 0)}
              </div>)}
            </div>
          </div>
        </div>
      </>}
      {bill && <BillDetail id={bill} onClose={() => setBill(null)} />}
    </Modal>
  );
}

export function Staff() {
  const [create, setCreate] = useState(false);
  const [edit, setEdit] = useState<any | null>(null);
  const list = useGet<{ staff: any[] }>(["staff"], "/api/staff");
  const roles = useGet<{ roles: any[]; permissions: any[] }>(["roles"], "/api/roles");
  const send = useSend();
  const toast = useToast();
  const [permRole, setPermRole] = useState<string | null>(null);
  const [selected, setSelected] = useState<string[]>([]);

  return (
    <div>
      <PageHead title="Staff & Permissions" desc="Server-side role enforcement · every sensitive action is audited" actions={<button className="btn primary" onClick={() => setCreate(true)}><Plus size={14} /> Add staff</button>} />
      <div className="tbl-wrap" style={{ marginBottom: 16 }}>
        {!list.data?.staff?.length ? <Empty /> : <table><thead><tr><th>Name</th><th>Username</th><th>Role</th><th>PIN</th><th>Active</th><th>Last login</th><th></th></tr></thead><tbody>
          {list.data.staff.map((u) => <tr key={u.id}>
            <td><strong>{u.name}</strong></td><td className="mono">{u.username}</td>
            <td><span className="badge violet">{u.role_key.toUpperCase()}</span></td>
            <td>{u.has_pin ? <span className="badge green">SET</span> : <span className="badge gray">NONE</span>}</td>
            <td><StatusBadge status={u.active ? "available" : "maintenance"} /></td>
            <td className="dim small">{u.last_login_at ? new Date(u.last_login_at).toLocaleString() : "—"}</td>
            <td><button className="btn sm" onClick={() => setEdit(u)}><Pencil size={12} /> Edit</button></td>
          </tr>)}
        </tbody></table>}
      </div>
      <div className="card">
        <div className="card-head"><ShieldCheck size={16} /><div className="card-title">Role permissions</div></div>
        <div className="row wrap">{roles.data?.roles?.map((r) => <button key={r.key} className="btn sm" onClick={() => { setPermRole(r.key); setSelected((roles.data?.permissions ?? []).filter((p) => p.role_key === r.key).map((p) => p.permission)); }}>{r.name}</button>)}</div>
        {permRole && <div style={{ marginTop: 14 }}>
          <div className="grid g4">{(roles.data?.permissions ?? []).filter((p, i, a) => a.findIndex((x) => x.permission === p.permission) === i).map((p) => (
            <label key={p.permission} className="row small"><input type="checkbox" checked={selected.includes(p.permission)} onChange={(e) => setSelected((s) => e.target.checked ? [...s, p.permission] : s.filter((x) => x !== p.permission))} /> {p.permission}</label>
          ))}</div>
          <button className="btn primary sm" style={{ marginTop: 12 }} onClick={async () => {
            try { await send.mutateAsync({ path: `/api/roles/${permRole}/permissions`, method: "PUT", body: { permissions: selected } }); toast.push("Permissions updated — next login will apply them"); }
            catch (e) { toast.push(errText(e), "err"); }
          }}>Save {permRole} permissions</button>
        </div>}
      </div>
      {create && <StaffForm onClose={() => setCreate(false)} />}
      {edit && <StaffEditForm staff={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

function StaffForm({ onClose }: { onClose: () => void }) {
  const [f, setF] = useState<any>({ username: "", name: "", role: "cashier", password: "", pin: "" });
  const toast = useToast(); const send = useSend(); const set = (k: string, v: any) => setF((s: any) => ({ ...s, [k]: v }));
  return (
    <Modal title="Add staff member" onClose={onClose}>
      <div className="grid g2">
        <Field label="Full name *"><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Username *"><input className="input" value={f.username} onChange={(e) => set("username", e.target.value)} /></Field>
        <Field label="Role"><select className="select" value={f.role} onChange={(e) => set("role", e.target.value)}><option value="cashier">Cashier</option><option value="manager">Manager</option><option value="owner">Owner</option></select></Field>
        <Field label="Password *"><input className="input" type="password" value={f.password} onChange={(e) => set("password", e.target.value)} placeholder="Min 8 characters" /></Field>
        <Field label="PIN (optional)"><input className="input mono" type="password" inputMode="numeric" value={f.pin} onChange={(e) => set("pin", e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="4-8 digits" /></Field>
      </div>
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={async () => {
        try { await send.mutateAsync({ path: "/api/staff", method: "POST", body: { ...f, pin: f.pin || undefined } }); toast.push("Staff member created"); onClose(); }
        catch (e) { toast.push(errText(e), "err"); }
      }}>Create account</button>
    </Modal>
  );
}

function StaffEditForm({ staff, onClose }: { staff: any; onClose: () => void }) {
  const [f, setF] = useState({ name: staff.name ?? "", email: staff.email ?? "", role: staff.role_key ?? "cashier", active: !!staff.active, password: "", pin: "", clearPin: false });
  const toast = useToast(); const send = useSend();
  const set = (k: string, v: any) => setF((s) => ({ ...s, [k]: v }));
  return (
    <Modal title={`Edit staff — ${staff.username}`} onClose={onClose}>
      <div className="grid g2">
        <Field label="Full name"><input className="input" value={f.name} onChange={(e) => set("name", e.target.value)} /></Field>
        <Field label="Email"><input className="input" value={f.email} onChange={(e) => set("email", e.target.value)} /></Field>
        <Field label="Role"><select className="select" value={f.role} onChange={(e) => set("role", e.target.value)}><option value="cashier">Cashier</option><option value="manager">Manager</option><option value="owner">Owner</option></select></Field>
        <Field label="Status"><select className="select" value={f.active ? "active" : "inactive"} onChange={(e) => set("active", e.target.value === "active")}><option value="active">Active</option><option value="inactive">Inactive</option></select></Field>
      </div>
      <div className="card" style={{ marginTop: 14, padding: 14, background: "var(--bg-card-2)" }}>
        <div className="row" style={{ marginBottom: 10 }}><KeyRound size={14} /><strong className="small">Reset credentials (owner)</strong><div className="spacer" /><span className={`badge ${staff.has_pin ? "green" : "gray"}`}>{staff.has_pin ? "PIN set" : "No PIN"}</span></div>
        <div className="grid g2">
          <Field label="New password (leave blank to keep)"><input className="input" type="password" value={f.password} onChange={(e) => set("password", e.target.value)} placeholder="Min 8 characters" /></Field>
          <Field label="New PIN (leave blank to keep)">
            <input className="input mono" type="password" inputMode="numeric" value={f.pin} disabled={f.clearPin} onChange={(e) => set("pin", e.target.value.replace(/\D/g, "").slice(0, 8))} placeholder="4-8 digits" />
          </Field>
        </div>
        <label className="row small" style={{ marginTop: 10 }}><input type="checkbox" checked={f.clearPin} onChange={(e) => set("clearPin", e.target.checked)} /> Clear PIN (disable PIN login for this user)</label>
      </div>
      <div className="row" style={{ marginTop: 16, justifyContent: "flex-end" }}>
        <button className="btn" onClick={onClose}>Cancel</button>
        <button className="btn primary" onClick={async () => {
          try {
            const body: any = { name: f.name, email: f.email || null, role: f.role, active: f.active };
            if (f.password) body.password = f.password;
            if (f.clearPin) body.pin = null;
            else if (f.pin) body.pin = f.pin;
            await send.mutateAsync({ path: `/api/staff/${staff.id}`, method: "PATCH", body });
            toast.push("Staff updated");
            onClose();
          } catch (e) { toast.push(errText(e), "err"); }
        }}>Save changes</button>
      </div>
    </Modal>
  );
}
