import { useEffect, useMemo, useRef, useState } from "react";
import { Search, Plus, Minus, Trash2, UserRound, Sparkles, Percent, ReceiptText, Wallet, X, Check } from "lucide-react";
import { formatMoney, paisaToRupees, rupeesToPaisa } from "@levelx/shared";
import { api, ApiError, uid } from "../lib/api.js";
import { cartTotals, rupees, useCart, type CartLine } from "../lib/store.js";
import { useGet, useSend } from "../lib/hooks.js";
import { Empty, Loading, Modal, errText, useToast } from "../components/ui.js";
import { autoPrintReceipt, ReceiptModal } from "../components/Receipt.js";

export function POS({ onNavigate }: { onNavigate: (p: string) => void }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<string>("");
  const [showCustomer, setShowCustomer] = useState(false);
  const [showCustom, setShowCustom] = useState(false);
  const [payBill, setPayBill] = useState<string | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const toast = useToast();
  const send = useSend();
  const cart = useCart();
  const totals = useMemo(() => cartTotals(cart), [cart]);

  const cats = useGet<{ categories: any[] }>(["categories"], "/api/categories");
  const products = useGet<{ products: any[]; total: number }>(
    ["products", search, category],
    `/api/products?limit=200&search=${encodeURIComponent(search)}${category ? `&categoryId=${category}` : ""}&active=true`,
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "/" && document.activeElement?.tagName !== "INPUT") { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "F9") { e.preventDefault(); document.getElementById("pos-save")?.click(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const addProduct = (p: any) => {
    cart.add({
      key: `p:${p.id}`, productId: p.id, name: p.name, sku: p.sku ?? undefined, qty: 1,
      unitPricePaisa: Number(p.selling_price_paisa), discountType: "none", discountValue: 0,
      isCustom: false, unit: p.unit ?? "pcs",
    });
  };

  const save = async (receive: boolean) => {
    if (!cart.lines.length) { toast.push("Add at least one item to the bill", "err"); return; }
    try {
      const body: any = {
        items: cart.lines.map((l) => ({
          ...(l.productId ? { productId: l.productId } : {
            name: l.name, unitPrice: rupeesToPaisa(l.unitPricePaisa) / 100,
            costPrice: l.costPrice, unit: l.unit, sku: l.sku,
          }),
          qty: l.qty, discountType: l.discountType, discountValue: l.discountValue,
          note: l.note,
        })),
        billDiscountType: cart.billDiscountType,
        billDiscountValue: cart.billDiscountValue,
        notes: cart.notes,
        idempotencyKey: uid(),
      };
      if (cart.customerId) body.customerId = cart.customerId;
      else if (cart.customerName) { body.guestName = cart.customerName; body.guestPhone = cart.customerPhone || undefined; }

      const r = await api<{ bill: any }>("/api/bills", { method: "POST", body });
      toast.push(`Bill ${r.bill.bill_number} saved as pending`);
      cart.clear();
      if (receive) setPayBill(r.bill.id);
      else onNavigate("receivables");
    } catch (e) {
      toast.push(e instanceof ApiError ? e.message : errText(e), "err");
    }
  };

  return (
    <div className="pos">
      <div className="pos-left">
        <div className="pos-head">
          <div className="search-box">
            <Search />
            <input ref={searchRef} className="input" placeholder="Search products…  (press /)" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <button className="btn" onClick={() => setShowCustom(true)}><Sparkles size={15} /> Custom Item</button>
          <button className="btn" onClick={() => setShowCustomer(true)}><UserRound size={15} /> {cart.customerName || "Select customer"}</button>
        </div>
        <div className="cat-row">
          <button className={`cat-chip ${!category ? "active" : ""}`} onClick={() => setCategory("")}>All products</button>
          {cats.data?.categories?.filter((c) => c.active).map((c) => (
            <button key={c.id} className={`cat-chip ${category === c.id ? "active" : ""}`} onClick={() => setCategory(c.id)}>{c.name}</button>
          ))}
        </div>
        {products.isLoading ? <Loading /> : !products.data?.products?.length ? <Empty title="No products found" text="Try another search or category." /> : (() => {
          const list = products.data.products as any[];
          const groups = category
            ? [[list[0]?.category_name || "Products", list] as const]
            : Array.from(list.reduce((m: Map<string, any[]>, p: any) => {
                const k = p.category_name || "Other";
                if (!m.has(k)) m.set(k, []);
                m.get(k)!.push(p);
                return m;
              }, new Map<string, any[]>()).entries());
          return <div style={{ display: "grid", gap: 18 }}>
            {groups.map(([name, items]) => (
              <section key={String(name)}>
                <div className="row" style={{ marginBottom: 10 }}>
                  <div style={{ fontWeight: 800, fontSize: 13, letterSpacing: ".02em" }}>{name}</div>
                  <div className="spacer" />
                  <span className="badge violet">{items.length}</span>
                </div>
                <div className="product-grid">
                  {items.map((p: any) => (
                    <button key={p.id} className="product-card" onClick={() => addProduct(p)}>
                      <div className="product-thumb">{String(p.name).slice(0, 2).toUpperCase()}</div>
                      <div className="product-name">{p.name}</div>
                      <div className="row small">
                        <span className={Number(p.stock_qty) <= Number(p.low_stock_at) ? "badge amber" : "badge green"}>
                          {Number(p.stock_qty) <= Number(p.low_stock_at) ? "Low" : "In stock"}
                        </span>
                        <span className="dim">{p.stock_qty} {p.unit}</span>
                      </div>
                      <div className="product-meta"><span className="product-price mono">{formatMoney(Number(p.selling_price_paisa))}</span><Plus size={16} /></div>
                    </button>
                  ))}
                </div>
              </section>
            ))}
          </div>;
        })()}
      </div>

      <aside className="pos-right">
        <div className="cart-head">
          <strong>Current Bill</strong>
          <span className="badge violet" style={{ marginLeft: 8 }}>{cart.lines.reduce((s, l) => s + l.qty, 0)} items</span>
          <div className="spacer" />
          {cart.lines.length > 0 && <button className="btn ghost sm" onClick={cart.clear}>Clear</button>}
        </div>
        <div className="cart-items">
          {!cart.lines.length ? <Empty title="Cart is empty" text="Tap a product card to add it." /> : cart.lines.map((l) => (
            <div key={l.key} className="cart-line">
              <div>
                <div className="cart-line-name">{l.name}{l.isCustom && <span className="badge blue" style={{ marginLeft: 6 }}>CUSTOM</span>}</div>
                <div className="cart-line-sub mono">{formatMoney(l.unitPricePaisa)} each · {formatMoney(l.unitPricePaisa * l.qty)}</div>
                <div className="row" style={{ marginTop: 6 }}>
                  <div className="qty-ctl">
                    <button className="qty-btn" onClick={() => cart.setQty(l.key, l.qty - 1)}><Minus size={12} /></button>
                    <input className="qty-input mono" value={l.qty} onChange={(e) => cart.setQty(l.key, Number(e.target.value) || 1)} />
                    <button className="qty-btn" onClick={() => cart.setQty(l.key, l.qty + 1)}><Plus size={12} /></button>
                  </div>
                  <select className="select" style={{ width: 74, padding: "4px 5px", fontSize: 10 }} value={l.discountType}
                    onChange={(e) => cart.setDiscount(l.key, e.target.value as any, l.discountValue)}>
                    <option value="none">No disc</option><option value="flat">Rs off</option><option value="percent">%</option>
                  </select>
                  {l.discountType !== "none" && <input className="input mono" style={{ width: 52, padding: "4px 6px", fontSize: 10 }} value={l.discountValue}
                    onChange={(e) => cart.setDiscount(l.key, l.discountType, Number(e.target.value) || 0)} />}
                </div>
              </div>
              <div style={{ textAlign: "right" }}>
                <div className="mono" style={{ fontWeight: 700 }}>{formatMoney(Math.max(0, l.unitPricePaisa * l.qty - (l.discountType === "flat" ? rupeesToPaisa(l.discountValue || 0) : l.discountType === "percent" ? Math.round(l.unitPricePaisa * l.qty * (l.discountValue || 0) / 100) : 0)))}</div>
                <button className="btn ghost sm" style={{ padding: 4 }} onClick={() => cart.remove(l.key)}><Trash2 size={13} /></button>
              </div>
            </div>
          ))}
        </div>
        <div className="cart-foot">
          <div className="row">
            <span className="small muted">Customer</span><div className="spacer" />
            <span className="small">{cart.customerName || "Guest"}</span>
          </div>
          <div className="row">
            <Percent size={13} className="muted" />
            <select className="select" style={{ width: 80, padding: "5px 7px" }} value={cart.billDiscountType} onChange={(e) => cart.setBillDiscount(e.target.value as any, cart.billDiscountValue)}>
              <option value="none">Bill disc</option><option value="flat">Rs off</option><option value="percent">%</option>
            </select>
            {cart.billDiscountType !== "none" && <input className="input mono" style={{ width: 70, padding: "5px 7px" }} value={cart.billDiscountValue} onChange={(e) => cart.setBillDiscount(cart.billDiscountType, Number(e.target.value) || 0)} />}
            <input className="input" placeholder="Note (optional)" value={cart.notes} onChange={(e) => cart.setNotes(e.target.value)} />
          </div>
          <div className="sum-row"><span>Subtotal</span><span className="mono">{formatMoney(totals.subtotal)}</span></div>
          <div className="sum-row"><span>Item discounts</span><span className="mono">-{formatMoney(totals.itemDiscount)}</span></div>
          <div className="sum-row"><span>Bill discount</span><span className="mono">-{formatMoney(totals.billDiscount)}</span></div>
          <div className="sum-row total"><span>Grand total</span><span className="mono">{formatMoney(totals.total)}</span></div>
          <div className="grid g2" style={{ gap: 8 }}>
            <button id="pos-save" className="btn" onClick={() => save(false)} disabled={send.isPending}><ReceiptText size={15} /> Save Pending</button>
            <button className="btn primary" onClick={() => save(true)} disabled={send.isPending}><Wallet size={15} /> Receive Payment</button>
          </div>
          <div className="dim small" style={{ textAlign: "center" }}>Press <span className="kbd">/</span> to search · <span className="kbd">F9</span> save pending</div>
        </div>
      </aside>

      {showCustomer && <CustomerPicker onPick={(c) => { cart.setCustomer(c.id, c.name, c.phone); setShowCustomer(false); }} onClose={() => setShowCustomer(false)} />}
      {showCustom && <CustomItemModal onAdd={(l) => { cart.add(l); setShowCustom(false); }} onClose={() => setShowCustom(false)} />}
      {payBill && <PaymentFlow billId={payBill} onClose={() => setPayBill(null)} />}
    </div>
  );
}

function CustomerPicker({ onPick, onClose }: { onPick: (c: any) => void; onClose: () => void }) {
  const [search, setSearch] = useState("");
  const [name, setName] = useState("");
  const toast = useToast();
  const cart = useCart();
  const list = useGet<{ customers: any[] }>(["customer-search", search], `/api/customers?search=${encodeURIComponent(search)}`);
  const send = useSend();

  const create = async () => {
    if (!name.trim()) { toast.push("Customer name is required", "err"); return; }
    try {
      const r = await send.mutateAsync({ path: "/api/customers", method: "POST", body: { name: name.trim() } }) as any;
      onPick(r.customer);
      toast.push(r.existing ? "Existing customer selected" : "Customer created");
    } catch (e) { toast.push(errText(e), "err"); }
  };

  return (
    <Modal title="Select customer" onClose={onClose}>
      <div className="row" style={{ marginBottom: 12 }}>
        <div className="search-box"><Search /><input className="input" placeholder="Search customer name..." value={search} onChange={(e) => setSearch(e.target.value)} autoFocus /></div>
      </div>
      <div style={{ maxHeight: 240, overflow: "auto" }}>
        {!list.data?.customers?.length ? <Empty title="No matching customer" /> : list.data.customers.map((c) => (
          <button key={c.id} className="btn ghost" style={{ width: "100%", justifyContent: "space-between" }} onClick={() => onPick(c)}>
            <span><strong>{c.name}</strong></span>
            <span className="badge amber mono">{rupees(c.balance_paisa)} due</span>
          </button>
        ))}
      </div>
      <hr style={{ border: 0, borderTop: "1px solid var(--line)", margin: "16px 0" }} />
      <div className="field"><label>New customer name</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></div>
      <button className="btn primary block" style={{ marginTop: 12 }} onClick={create}>Create & select</button>
      <button className="btn block" style={{ marginTop: 8 }} onClick={async () => {
        if (name.trim()) {
          try {
            const r = await send.mutateAsync({ path: "/api/customers", method: "POST", body: { name: name.trim() } }) as any;
            onPick(r.customer);
            toast.push(r.existing ? "Existing customer selected" : "Customer saved");
          } catch (e) { toast.push(errText(e), "err"); }
        } else {
          cart.setCustomer(null, "Walk-in", "");
          onClose();
        }
      }}>Continue as walk-in guest</button>
    </Modal>
  );
}

function CustomItemModal({ onAdd, onClose }: { onAdd: (l: CartLine) => void; onClose: () => void }) {
  const [name, setName] = useState("");
  const [qty, setQty] = useState(1);
  const [price, setPrice] = useState("");
  const [cost, setCost] = useState("");
  const [unit, setUnit] = useState("pcs");
  const [note, setNote] = useState("");
  const cats = useGet<{ categories: any[] }>(["categories"], "/api/categories");
  const toast = useToast();
  return (
    <Modal title="Add custom item" onClose={onClose}>
      <div className="grid g2">
        <div className="field"><label>Item name *</label><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Special Fish Plate" autoFocus /></div>
        <div className="field"><label>Quantity</label><input className="input mono" type="number" min="1" value={qty} onChange={(e) => setQty(Number(e.target.value) || 1)} /></div>
        <div className="field"><label>Price per unit (Rs.) *</label><input className="input mono" value={price} onChange={(e) => setPrice(e.target.value)} /></div>
        <div className="field"><label>Cost (Rs., optional)</label><input className="input mono" value={cost} onChange={(e) => setCost(e.target.value)} /></div>
        <div className="field"><label>Unit</label><input className="input" value={unit} onChange={(e) => setUnit(e.target.value)} /></div>
        <div className="field"><label>Category (optional)</label><select className="select" id="custom-cat"><option value="">Uncategorised</option>{cats.data?.categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      </div>
      <div className="field" style={{ marginTop: 12 }}><label>Notes</label><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></div>
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={() => {
        const p = Number(price);
        if (!name || !p || p <= 0) { toast.push("Enter a name and a price above zero", "err"); return; }
        onAdd({ key: `c:${uid()}`, name, qty, unitPricePaisa: rupeesToPaisa(p), discountType: "none", discountValue: 0, isCustom: true, unit, costPrice: cost ? Number(cost) : undefined, note });
      }}><Check size={15} /> Add to cart</button>
    </Modal>
  );
}

export function PaymentFlow({ billId, onClose }: { billId: string; onClose: () => void }) {
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("cash");
  const [reference, setReference] = useState("");
  const [discount, setDiscount] = useState("");
  const [discountType, setDiscountType] = useState<"flat" | "percent">("flat");
  const [receipt, setReceipt] = useState(false);
  const [showReceipt, setShowReceipt] = useState(false);
  const [printStatus, setPrintStatus] = useState<{ ok: boolean; message: string } | null>(null);
  const [printing, setPrinting] = useState(false);
  const toast = useToast();
  const detail = useGet<any>(["bill", billId], `/api/bills/${billId}`);
  const methods = useGet<{ methods: any[] }>(["payment-methods"], "/api/payment-methods");
  const config = useGet<{ settings: Record<string, any> }>(["public-settings"], "/api/settings/public");
  const send = useSend();
  const b = detail.data?.bill;
  const balancePaisa = Number(detail.data?.balancePaisa ?? 0);
  const enteredPaisa = Math.round((Number(String(amount).replace(/,/g, "").trim()) || 0) * 100);
  const remainingAfterEntry = Math.max(0, balancePaisa - (enteredPaisa > 0 ? enteredPaisa : 0));

  const applyDiscount = async () => {
    const raw = Number(String(discount).replace(/,/g, "").trim());
    if (!Number.isFinite(raw) || raw <= 0) { toast.push("Enter a valid discount value", "err"); return; }
    try {
      const r = await send.mutateAsync({ path: `/api/bills/${billId}/settle-discount`, method: "POST", body: { value: raw, type: discountType } }) as any;
      toast.push(`Discount applied. New balance ${formatMoney(Number(r.balancePaisa ?? 0))}`);
      setDiscount("");
      void detail.refetch();
    } catch (e) { toast.push(errText(e), "err"); }
  };

  const pay = async () => {
    const value = Number(String(amount).replace(/,/g, "").trim());
    if (!Number.isFinite(value) || value <= 0) { toast.push("Enter a valid amount", "err"); return; }
    try {
      const r = await send.mutateAsync({
        path: "/api/payments", method: "POST",
        body: { billId, amount: value, method, reference: reference || undefined, idempotencyKey: uid() },
      }) as any;
      toast.push(`Payment saved · Balance ${formatMoney(r.balancePaisa)}${r.balancePaisa === 0 ? " · Bill PAID" : ""}`);
      setAmount("");
      setReceipt(true);
      if (config.data?.settings?.printer_auto_print !== false) {
        setPrinting(true);
        try {
          const { result } = await autoPrintReceipt(billId);
          setPrintStatus(result.ok
            ? { ok: true, message: result.method === "network-escpos" ? "Receipt sent to thermal printer" : "Receipt printed successfully" }
            : { ok: false, message: result.reason || "Printing failed" });
          toast.push(result.ok ? "Payment saved and receipt printed" : `Payment saved, but printing failed: ${result.reason || "unknown error"}`, result.ok ? "ok" : "err");
        } catch (e) {
          setPrintStatus({ ok: false, message: errText(e) });
          toast.push("Payment saved, but printing failed", "err");
        } finally {
          setPrinting(false);
        }
      }
      void detail.refetch();
    } catch (e) { toast.push(errText(e), "err"); }
  };

  const retryPrint = async () => {
    setPrinting(true);
    try {
      const { result } = await autoPrintReceipt(billId);
      setPrintStatus(result.ok ? { ok: true, message: "Receipt printed successfully" } : { ok: false, message: result.reason || "Printing failed" });
      toast.push(result.ok ? "Receipt printed" : result.reason || "Printing failed", result.ok ? "ok" : "err");
    } catch (e) { toast.push(errText(e), "err"); }
    finally { setPrinting(false); }
  };

  return (
    <>
    <Modal title="Receive Payment" onClose={onClose}>
      {detail.isLoading ? <Loading /> : <>
        <div className="card" style={{ background: "var(--bg-card-2)", marginBottom: 14 }}>
          <div className="row"><div><div className="small dim">Bill</div><strong>{b?.bill_number}</strong></div><div className="spacer" />
            <div style={{ textAlign: "right" }}><div className="small dim">Balance</div><strong className="mono" style={{ fontSize: 18 }}>{formatMoney(Number(detail.data?.balancePaisa ?? 0))}</strong></div>
          </div>
          <div className="row small" style={{ marginTop: 8 }}><span>{b?.customer_name || b?.guest_name || "Guest"}</span><div className="spacer" /><span className="dim">Total {formatMoney(Number(b?.total_paisa ?? 0))} · Paid {formatMoney(Number(b?.paid_paisa ?? 0))}</span></div>
        </div>
        <div className="grid g2">
          <div className="field"><label>Amount (Rs.)</label><input className="input mono" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder={String(paisaToRupees(Number(detail.data?.balancePaisa ?? 0)))} /></div>
          <div className="field"><label>Payment method</label><select className="select" value={method} onChange={(e) => setMethod(e.target.value)}>
            {(methods.data?.methods ?? [{ key: "cash", name: "Cash" }, { key: "online", name: "Online / Bank Transfer" }]).map((m) => <option key={m.key} value={m.key}>{m.name}</option>)}
          </select></div>
        </div>
        <div className="field" style={{ marginTop: 12 }}><label>Reference (optional)</label><input className="input" value={reference} onChange={(e) => setReference(e.target.value)} /></div>
        {balancePaisa > 0 && (
          <div className="card" style={{ marginTop: 12, padding: 12, background: "var(--bg-card-2)" }}>
            <div className="row small" style={{ marginBottom: 8 }}>
              <span>Balance due</span>
              <div className="spacer" />
              <strong className="mono" style={{ color: "var(--amber)" }}>{formatMoney(balancePaisa)}</strong>
            </div>
            {enteredPaisa > 0 && remainingAfterEntry > 0 && (
              <div className="row small" style={{ marginBottom: 8 }}>
                <span>Remaining after this payment</span>
                <div className="spacer" />
                <strong className="mono">{formatMoney(remainingAfterEntry)}</strong>
              </div>
            )}
            <div className="grid g2">
              <div className="field">
                <label>Discount ({discountType === "percent" ? "%" : "Rs."})</label>
                <input className="input mono" value={discount} onChange={(e) => setDiscount(e.target.value)} placeholder={discountType === "percent" ? "10" : String(paisaToRupees(remainingAfterEntry > 0 ? remainingAfterEntry : balancePaisa))} />
              </div>
              <div className="field">
                <label>Discount type</label>
                <select className="select" value={discountType} onChange={(e) => setDiscountType(e.target.value as "flat" | "percent")}>
                  <option value="flat">Rs (flat)</option>
                  <option value="percent">% percent</option>
                </select>
              </div>
            </div>
            <div className="row" style={{ marginTop: 8 }}>
              <button className="btn" onClick={() => { setDiscountType("flat"); setDiscount(String(paisaToRupees(remainingAfterEntry > 0 ? remainingAfterEntry : balancePaisa))); }}>Discount remaining</button>
              <div className="spacer" />
              <button className="btn primary" onClick={applyDiscount} disabled={send.isPending}>Apply Discount</button>
            </div>
          </div>
        )}
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn" onClick={() => setAmount(String(paisaToRupees(Number(detail.data?.balancePaisa ?? 0))))}>Full balance</button>
          <div className="spacer" />
          <button className="btn primary" onClick={pay} disabled={send.isPending}><Wallet size={15} /> Receive Payment</button>
        </div>
        {receipt && <div style={{ marginTop: 12 }}>
          <div className="row">
            <div className={`toast ${printStatus?.ok === false ? "err" : "ok"}`} style={{ position: "static", flex: 1 }}>
              {printStatus ? printStatus.message : (printing ? "Sending receipt to printer…" : (b?.payment_status === "paid" ? "Bill fully paid. Final receipt ready." : "Payment recorded. Receipt available."))}
            </div>
            <button className="btn" onClick={() => setShowReceipt(true)}>View Receipt</button>
          </div>
          {printStatus?.ok === false && <button className="btn primary block" style={{ marginTop: 8 }} disabled={printing} onClick={retryPrint}>Retry Print</button>}
        </div>}
      </>}
    </Modal>
    {showReceipt && <ReceiptModal billId={billId} onClose={() => setShowReceipt(false)} />}
    </>
  );
}
