import { useState } from "react";
import { Search, Plus, Archive, Package, AlertTriangle, SlidersHorizontal } from "lucide-react";
import { formatMoney } from "@levelx/shared";
import { api, ApiError } from "../lib/api.js";
import { useGet, useSend } from "../lib/hooks.js";
import { useAuth } from "../lib/store.js";
import { Empty, Field, Loading, Modal, PageHead, Stat, errText, useToast } from "../components/ui.js";

export function Products({ onCustom }: { onCustom?: () => void }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [edit, setEdit] = useState<any | null>(null);
  const cats = useGet<{ categories: any[] }>(["categories"], "/api/categories");
  const list = useGet<{ products: any[]; total: number }>(["products-admin", search, category],
    `/api/products?limit=200&search=${encodeURIComponent(search)}${category ? `&categoryId=${category}` : ""}`);
  const send = useSend();
  const toast = useToast();
  const can = useAuth((s) => s.can);

  const archive = async (id: string) => {
    if (!window.confirm("Archive this product? Historical bills stay intact.")) return;
    try { await send.mutateAsync({ path: `/api/products/${id}`, method: "DELETE" }); toast.push("Product archived"); }
    catch (e) { toast.push(errText(e), "err"); }
  };

  return (
    <div>
      <PageHead title="Products" desc={`${list.data?.total ?? 0} catalogue items`} actions={
        <div className="row"><button className="btn" onClick={() => onCustom?.()}>Custom items</button>
          {can("products.manage") && <button className="btn primary" onClick={() => setEdit({})}><Plus size={14} /> New product</button>}</div>} />
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row wrap">
          <div className="search-box"><Search /><input className="input" placeholder="Search name or SKU…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
          <select className="select" style={{ width: 210 }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>{cats.data?.categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
      </div>
      <div className="tbl-wrap">
        {list.isLoading ? <Loading /> : !list.data?.products?.length ? <Empty title="No products" /> : (
          <table><thead><tr><th>Product</th><th>Category</th><th>Purchase</th><th>Selling</th><th>Stock</th><th>Discount</th><th>Status</th><th></th></tr></thead><tbody>
            {list.data.products.map((p) => (
              <tr key={p.id}>
                <td><strong>{p.name}</strong><div className="dim small">{p.sku || p.unit}</div></td>
                <td className="small">{p.category_name || "—"}</td>
                <td className="mono">{can("products.cost.view") ? formatMoney(p.purchase_price_paisa) : "—"}</td>
                <td className="mono">{formatMoney(p.selling_price_paisa)}</td>
                <td><span className={`badge ${p.stock_qty <= p.low_stock_at ? "amber" : "green"}`}>{p.stock_qty} {p.unit}</span></td>
                <td className="small">{p.allow_discount ? `up to ${p.max_discount_pct ?? 20}%` : "No"}</td>
                <td><span className={`badge ${p.active ? "green" : "gray"}`}>{p.active ? "ACTIVE" : "ARCHIVED"}</span></td>
                <td><div className="row">{can("products.manage") && <>
                  <button className="btn sm" onClick={() => setEdit(p)}>Edit</button>
                  {p.active && <button className="btn danger sm" onClick={() => archive(p.id)}><Archive size={12} /></button>}
                </>}</div></td>
              </tr>
            ))}
          </tbody></table>
        )}
      </div>
      {edit && <ProductForm product={edit.id ? edit : null} cats={cats.data?.categories ?? []} onClose={() => setEdit(null)} />}
    </div>
  );
}

function ProductForm({ product, cats, onClose }: { product: any | null; cats: any[]; onClose: () => void }) {
  const [form, setForm] = useState<any>({
    name: product?.name ?? "", sku: product?.sku ?? "", categoryId: product?.category_id ?? "",
    purchasePrice: product ? product.purchase_price_paisa / 100 : "", sellingPrice: product ? product.selling_price_paisa / 100 : "",
    stockQty: product?.stock_qty ?? 0, lowStockAt: product?.low_stock_at ?? 5, unit: product?.unit ?? "pcs",
    allowDiscount: product ? !!product.allow_discount : true, maxDiscountPct: product?.max_discount_pct ?? 20,
    description: product?.description ?? "",
  });
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  const set = (k: string, v: any) => setForm((s: any) => ({ ...s, [k]: v }));

  const submit = async () => {
    if (!form.name || !form.sellingPrice) { toast.push("Name and selling price are required", "err"); return; }
    setBusy(true);
    try {
      const body: any = {
        name: form.name, sku: form.sku || null, categoryId: form.categoryId || null,
        purchasePrice: Number(form.purchasePrice || 0), sellingPrice: Number(form.sellingPrice),
        ...(product ? {} : { stockQty: Number(form.stockQty) }),
        lowStockAt: Number(form.lowStockAt), unit: form.unit,
        allowDiscount: form.allowDiscount, maxDiscountPct: form.maxDiscountPct === "" ? null : Number(form.maxDiscountPct),
        description: form.description || null,
      };
      await api(product ? `/api/products/${product.id}` : "/api/products", { method: product ? "PATCH" : "POST", body });
      toast.push(product ? "Product updated" : "Product created");
      onClose();
    } catch (e) { toast.push(e instanceof ApiError ? e.message : errText(e), "err"); }
    finally { setBusy(false); }
  };

  return (
    <Modal title={product ? "Edit product" : "New product"} onClose={onClose}>
      <div className="grid g2">
        <Field label="Product name *"><input className="input" value={form.name} onChange={(e) => set("name", e.target.value)} autoFocus /></Field>
        <Field label="SKU / barcode"><input className="input" value={form.sku} onChange={(e) => set("sku", e.target.value)} /></Field>
        <Field label="Category"><select className="select" value={form.categoryId} onChange={(e) => set("categoryId", e.target.value)}><option value="">—</option>{cats.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Unit"><input className="input" value={form.unit} onChange={(e) => set("unit", e.target.value)} /></Field>
        <Field label="Purchase price (Rs.)"><input className="input mono" value={form.purchasePrice} onChange={(e) => set("purchasePrice", e.target.value)} /></Field>
        <Field label="Selling price (Rs.) *"><input className="input mono" value={form.sellingPrice} onChange={(e) => set("sellingPrice", e.target.value)} /></Field>
        <Field label={product ? "Adjust stock" : "Opening stock"}><input className="input mono" type="number" value={form.stockQty} onChange={(e) => set("stockQty", e.target.value)} /></Field>
        <Field label="Low stock alert at"><input className="input mono" type="number" value={form.lowStockAt} onChange={(e) => set("lowStockAt", e.target.value)} /></Field>
        <Field label="Max discount %"><input className="input mono" type="number" value={form.maxDiscountPct} onChange={(e) => set("maxDiscountPct", e.target.value)} /></Field>
        <Field label="Discount allowed"><select className="select" value={form.allowDiscount ? "yes" : "no"} onChange={(e) => set("allowDiscount", e.target.value === "yes")}><option value="yes">Yes</option><option value="no">No</option></select></Field>
      </div>
      <div style={{ marginTop: 12 }}><Field label="Description"><input className="input" value={form.description} onChange={(e) => set("description", e.target.value)} /></Field></div>
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={submit} disabled={busy}>{busy ? "Saving…" : "Save product"}</button>
    </Modal>
  );
}

export function Categories() {
  const [name, setName] = useState("");
  const list = useGet<{ categories: any[] }>(["categories"], "/api/categories");
  const send = useSend();
  const toast = useToast();
  const can = useAuth((s) => s.can("products.manage"));
  const create = async () => {
    if (!name.trim()) return;
    try { await send.mutateAsync({ path: "/api/categories", method: "POST", body: { name, sortOrder: (list.data?.categories?.length ?? 0) + 1 } }); setName(""); toast.push("Category created"); }
    catch (e) { toast.push(errText(e), "err"); }
  };
  const toggle = async (c: any) => {
    try { await send.mutateAsync({ path: `/api/categories/${c.id}`, method: "PATCH", body: { active: !c.active } }); toast.push(c.active ? "Category deactivated" : "Category activated"); }
    catch (e) { toast.push(errText(e), "err"); }
  };
  return (
    <div>
      <PageHead title="Categories" desc="Organise the POS grid" />
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="row">{can && <><input className="input" style={{ maxWidth: 320 }} placeholder="New category name" value={name} onChange={(e) => setName(e.target.value)} />
          <button className="btn primary" onClick={create}><Plus size={14} /> Add</button></>}</div>
      </div>
      <div className="tbl-wrap">
        {!list.data?.categories?.length ? <Empty /> : <table><thead><tr><th>Name</th><th>Order</th><th>Status</th><th></th></tr></thead><tbody>
          {list.data.categories.map((c) => <tr key={c.id}><td><strong>{c.name}</strong></td><td className="mono">{c.sort_order}</td>
            <td><span className={`badge ${c.active ? "green" : "gray"}`}>{c.active ? "ACTIVE" : "HIDDEN"}</span></td>
            <td>{can && <button className="btn sm" onClick={() => toggle(c)}>{c.active ? "Deactivate" : "Activate"}</button>}</td></tr>)}
        </tbody></table>}
      </div>
    </div>
  );
}

export function CustomItems() {
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [category, setCategory] = useState("");
  const cats = useGet<{ categories: any[] }>(["categories"], "/api/categories");
  const list = useGet<{ products: any[] }>(["custom-products"], "/api/products?limit=200&active=true");
  const send = useSend();
  const toast = useToast();
  const save = async () => {
    if (!name || !price) { toast.push("Name and price required", "err"); return; }
    try {
      await send.mutateAsync({ path: "/api/products", method: "POST", body: { name, sellingPrice: Number(price), categoryId: category || "cat_custom", stockQty: 0, isCustom: true, unit: "pcs" } });
      setName(""); setPrice(""); toast.push("Reusable custom item saved");
    } catch (e) { toast.push(errText(e), "err"); }
  };
  const custom = (list.data?.products ?? []).filter((p) => p.is_custom === 1);
  return (
    <div>
      <PageHead title="Custom Items" desc="Frequently used custom orders saved as reusable items" />
      <div className="card" style={{ marginBottom: 14 }}>
        <div className="grid g4">
          <Field label="Item name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Special Fish Plate" /></Field>
          <Field label="Price (Rs.)"><input className="input mono" value={price} onChange={(e) => setPrice(e.target.value)} /></Field>
          <Field label="Category"><select className="select" value={category} onChange={(e) => setCategory(e.target.value)}><option value="cat_custom">Custom items</option>{cats.data?.categories?.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
          <div style={{ display: "flex", alignItems: "end" }}><button className="btn primary block" onClick={save}><Plus size={14} /> Save reusable</button></div>
        </div>
      </div>
      <div className="tbl-wrap">{!custom.length ? <Empty title="No reusable custom items yet" /> : <table><thead><tr><th>Name</th><th>Price</th><th>Category</th></tr></thead><tbody>
        {custom.map((p) => <tr key={p.id}><td>{p.name}</td><td className="mono">{formatMoney(p.selling_price_paisa)}</td><td>{p.category_name || "—"}</td></tr>)}
      </tbody></table>}</div>
    </div>
  );
}

export function Inventory() {
  const summary = useGet<{ productCount: number; lowStockCount: number; stockValuePaisa: number }>(["inventory-summary"], "/api/inventory/summary");
  const low = useGet<{ products: any[] }>(["low-stock"], "/api/inventory/low-stock");
  const moves = useGet<{ movements: any[] }>(["movements"], "/api/inventory/movements?limit=100");
  const [adjust, setAdjust] = useState<any | null>(null);
  return (
    <div>
      <PageHead title="Inventory / Stock" desc="Stock is deducted when a bill is created, restored when cancelled" />
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <Stat label="Active products" value={String(summary.data?.productCount ?? 0)} icon={<Package size={17} />} />
        <Stat label="Low stock alerts" value={String(summary.data?.lowStockCount ?? 0)} icon={<AlertTriangle size={17} />} />
        <Stat label="Stock value" value={formatMoney(Number(summary.data?.stockValuePaisa ?? 0))} foot="At purchase price" icon={<SlidersHorizontal size={17} />} />
      </div>
      <div className="grid g2">
        <div className="card"><div className="card-head"><div className="card-title">Low stock</div></div>
          {!low.data?.products?.length ? <Empty title="All stock levels healthy" /> : <table><thead><tr><th>Product</th><th>Stock</th><th>Alert at</th><th></th></tr></thead><tbody>
            {low.data.products.map((p) => <tr key={p.id}><td>{p.name}</td><td className="mono">{p.stock_qty}</td><td className="mono">{p.low_stock_at}</td><td><button className="btn sm" onClick={() => setAdjust(p)}>Adjust</button></td></tr>)}
          </tbody></table>}
        </div>
        <div className="card"><div className="card-head"><div className="card-title">Stock movements</div><button className="btn sm" onClick={() => setAdjust({ id: "", name: "Choose product" })}><Plus size={12} /> Adjust</button></div>
          <div style={{ maxHeight: 330, overflow: "auto" }}>
            {!moves.data?.movements?.length ? <Empty title="No movements yet" /> : <table><thead><tr><th>Product</th><th>Change</th><th>Reason</th><th>When</th></tr></thead><tbody>
              {moves.data.movements.map((m) => <tr key={m.id}><td>{m.product_name}</td><td className="mono" style={{ color: m.delta_qty > 0 ? "var(--green)" : "var(--red)" }}>{m.delta_qty > 0 ? "+" : ""}{m.delta_qty}</td><td className="small">{m.reason}</td><td className="dim small">{new Date(m.created_at).toLocaleString()}</td></tr>)}
            </tbody></table>}
          </div>
        </div>
      </div>
      {adjust && <AdjustModal product={adjust} onClose={() => setAdjust(null)} />}
    </div>
  );
}

function AdjustModal({ product, onClose }: { product: any; onClose: () => void }) {
  const [pid, setPid] = useState(product.id || "prd_lays");
  const [delta, setDelta] = useState("");
  const [reason, setReason] = useState("purchase");
  const [note, setNote] = useState("");
  const products = useGet<{ products: any[] }>(["all-products-stock"], "/api/products?limit=200&active=true");
  const send = useSend();
  const toast = useToast();
  return (
    <Modal title="Adjust stock" onClose={onClose}>
      <div className="grid g2">
        <Field label="Product"><select className="select" value={pid} onChange={(e) => setPid(e.target.value)}>{products.data?.products?.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
        <Field label="Quantity change"><input className="input mono" type="number" value={delta} onChange={(e) => setDelta(e.target.value)} placeholder="e.g. +20 or -3" /></Field>
        <Field label="Reason"><select className="select" value={reason} onChange={(e) => setReason(e.target.value)}><option value="purchase">Stock purchase</option><option value="adjustment">Adjustment</option><option value="damaged">Damaged</option><option value="return">Return</option><option value="opening">Opening</option></select></Field>
        <Field label="Note"><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
      </div>
      <button className="btn primary block" style={{ marginTop: 16 }} onClick={async () => {
        try { const r = await send.mutateAsync({ path: "/api/inventory/adjust", method: "POST", body: { productId: pid, deltaQty: Number(delta), reason, note } }) as any; toast.push(`New stock: ${r.stockQty}`); onClose(); }
        catch (e) { toast.push(errText(e), "err"); }
      }}>Apply adjustment</button>
    </Modal>
  );
}
