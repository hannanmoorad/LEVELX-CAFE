import { useEffect, useRef, useState } from "react";
import { ImagePlus, Printer, RotateCcw } from "lucide-react";
import { api } from "../lib/api.js";
import { Field, errText, useToast } from "./ui.js";
import { DEFAULT_RECEIPT_SETTINGS, ReceiptPaper, printReceipt, sampleReceiptData } from "./Receipt.js";

const TOGGLES: [string, string][] = [
  ["logo", "Logo"], ["storeName", "Store name"], ["tagline", "Tagline"], ["address", "Address"],
  ["phone", "Phone number"], ["receiptNumber", "Receipt number"], ["billNumber", "Bill number"],
  ["customerName", "Customer name"], ["customerPhone", "Customer phone"], ["cashier", "Cashier name"],
  ["date", "Date"], ["time", "Time"], ["sku", "Product SKU"], ["qty", "Item quantity"],
  ["unitPrice", "Unit price"], ["discount", "Discount details"], ["subtotal", "Subtotal"],
  ["total", "Total"], ["paid", "Amount paid"], ["balance", "Remaining balance"], ["method", "Payment method"],
];

export function ReceiptDesigner({ settings, set, onSave, onReset }: {
  settings: Record<string, any>;
  set: (key: string, value: any) => void;
  onSave: () => void;
  onReset: () => void;
}) {
  const s = { ...DEFAULT_RECEIPT_SETTINGS, ...settings };
  const fileRef = useRef<HTMLInputElement>(null);
  const [printers, setPrinters] = useState<{ name: string; isDefault?: boolean }[]>([]);
  const [uploading, setUploading] = useState(false);
  const toast = useToast();
  const show = { ...(DEFAULT_RECEIPT_SETTINGS.receipt_show as Record<string, boolean>), ...(s.receipt_show ?? {}) };

  useEffect(() => {
    void window.levelx?.printer.list().then((list) => setPrinters(list ?? [])).catch(() => setPrinters([]));
  }, []);

  const uploadLogo = async (file?: File) => {
    if (!file) return;
    if (file.size > 500_000) { toast.push("Logo must be under 500 KB", "err"); return; }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = () => reject(new Error("Could not read image"));
        reader.readAsDataURL(file);
      });
      const r = await api<{ key: string }>("/api/media/logo", { method: "POST", body: { dataUrl } });
      set("receipt_logo_key", r.key);
      toast.push("Logo uploaded and saved with receipt settings");
    } catch (e) { toast.push(errText(e), "err"); }
    finally { setUploading(false); }
  };

  const toggle = (key: string, value: boolean) => set("receipt_show", { ...show, [key]: value });
  const testPrint = async () => {
    const result = await printReceipt(sampleReceiptData(s), { silent: false });
    toast.push(result.ok ? "Test receipt sent to printer" : (result.reason || "Test print failed"), result.ok ? "ok" : "err");
  };

  return (
    <div className="grid g2" style={{ alignItems: "start" }}>
      <div>
        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><div className="card-title">Receipt branding &amp; header</div><div className="spacer" />
            <button className="btn sm" onClick={onReset}><RotateCcw size={12} /> Reset</button></div>
          <div className="grid g2">
            <Field label="Café display name"><input className="input" value={s.receipt_name} onChange={(e) => set("receipt_name", e.target.value)} /></Field>
            <Field label="Subtitle / tagline"><input className="input" value={s.receipt_tagline} onChange={(e) => set("receipt_tagline", e.target.value)} /></Field>
            <Field label="Address"><input className="input" value={s.receipt_address} onChange={(e) => set("receipt_address", e.target.value)} /></Field>
            <Field label="Phone number"><input className="input" value={s.receipt_phone} onChange={(e) => set("receipt_phone", e.target.value)} /></Field>
            <Field label="Additional contact"><input className="input" value={s.receipt_contact} onChange={(e) => set("receipt_contact", e.target.value)} /></Field>
            <Field label="Social / contact text"><input className="input" value={s.receipt_social} onChange={(e) => set("receipt_social", e.target.value)} /></Field>
            <Field label="Logo size (px)"><input className="input mono" type="number" min="24" max="160" value={Number(s.receipt_logo_size)} onChange={(e) => set("receipt_logo_size", Number(e.target.value))} /></Field>
            <Field label="Logo alignment"><select className="select" value={s.receipt_logo_align} onChange={(e) => set("receipt_logo_align", e.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></Field>
            <Field label="Business name alignment"><select className="select" value={s.receipt_name_align} onChange={(e) => set("receipt_name_align", e.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></Field>
            <Field label="Header alignment"><select className="select" value={s.receipt_header_align} onChange={(e) => set("receipt_header_align", e.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select></Field>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden
              onChange={(e) => void uploadLogo(e.target.files?.[0])} />
            <button className="btn" disabled={uploading} onClick={() => fileRef.current?.click()}><ImagePlus size={14} /> {uploading ? "Uploading…" : "Upload logo"}</button>
            {s.receipt_logo_key && <button className="btn ghost sm" onClick={() => set("receipt_logo_key", null)}>Remove logo</button>}
          </div>
        </div>

        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><div className="card-title">Receipt information</div></div>
          <div className="grid g3">
            {TOGGLES.map(([key, label]) => <label key={key} className="row small">
              <input type="checkbox" checked={show[key] !== false} onChange={(e) => toggle(key, e.target.checked)} /> {label}
            </label>)}
          </div>
        </div>

        <div className="card" style={{ marginBottom: 14 }}>
          <div className="card-head"><div className="card-title">Typography &amp; footer</div></div>
          <div className="grid g3">
            <Field label="Font size (px)"><input className="input mono" type="number" min="9" max="18" value={Number(s.receipt_font_size)} onChange={(e) => set("receipt_font_size", Number(e.target.value))} /></Field>
            <Field label="Margins (mm)"><input className="input mono" type="number" min="0" max="8" value={Number(s.receipt_margins)} onChange={(e) => set("receipt_margins", Number(e.target.value))} /></Field>
            <Field label="Item spacing (px)"><input className="input mono" type="number" min="0" max="8" value={Number(s.receipt_item_spacing)} onChange={(e) => set("receipt_item_spacing", Number(e.target.value))} /></Field>
          </div>
          <div style={{ marginTop: 12 }}><Field label="Footer lines (one per line)">
            <textarea className="textarea" value={(Array.isArray(s.receipt_footer_lines) ? s.receipt_footer_lines : []).join("\n")}
              onChange={(e) => set("receipt_footer_lines", e.target.value.split("\n"))} />
          </Field></div>
          <div style={{ marginTop: 10, maxWidth: 220 }}><Field label="Footer alignment">
            <select className="select" value={s.receipt_footer_align} onChange={(e) => set("receipt_footer_align", e.target.value)}><option value="left">Left</option><option value="center">Center</option><option value="right">Right</option></select>
          </Field></div>
        </div>

        <div className="card">
          <div className="card-head"><Printer size={16} /><div className="card-title">Direct thermal printer</div></div>
          <div className="grid g2">
            <Field label="Connection"><select className="select" value={s.printer_connection} onChange={(e) => set("printer_connection", e.target.value)}>
              <option value="system">Windows / system printer driver</option><option value="network">Network ESC/POS (TCP 9100)</option>
            </select></Field>
            {s.printer_connection === "system" ? <Field label="Printer device">
              <select className="select" value={s.printer_device_name ?? ""} onChange={(e) => set("printer_device_name", e.target.value)}>
                <option value="">Default system printer</option>{printers.map((p) => <option key={p.name} value={p.name}>{p.name}{p.isDefault ? " (default)" : ""}</option>)}
              </select></Field> : <>
              <Field label="Printer IP / hostname"><input className="input mono" value={s.printer_network_host ?? ""} onChange={(e) => set("printer_network_host", e.target.value)} placeholder="192.168.1.50" /></Field>
              <Field label="Port"><input className="input mono" type="number" value={Number(s.printer_network_port ?? 9100)} onChange={(e) => set("printer_network_port", Number(e.target.value))} /></Field>
            </>}
            <Field label="Paper width"><select className="select" value={80} onChange={() => set("receipt_width", 80)}><option value={80}>80 mm</option></select></Field>
            <Field label="Auto-print after payment"><select className="select" value={s.printer_auto_print ? "on" : "off"} onChange={(e) => set("printer_auto_print", e.target.value === "on")}><option value="on">ON</option><option value="off">OFF</option></select></Field>
          </div>
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={testPrint}><Printer size={14} /> Print test receipt</button>
            <button className="btn primary" onClick={onSave}>Save settings</button>
          </div>
          <div className="dim small" style={{ marginTop: 10 }}>
            System mode uses the installed Windows printer driver (no driver is bundled). Network mode sends raw ESC/POS bytes directly to a thermal printer on port 9100 — no driver required, but the printer must be reachable on the LAN.
          </div>
        </div>
      </div>

      <div className="card" style={{ position: "sticky", top: 0 }}>
        <div className="card-head"><div className="card-title">Live receipt preview (80 mm)</div></div>
        <ReceiptPaper data={sampleReceiptData(s)} preview />
        <div className="dim small" style={{ marginTop: 10 }}>Preview updates instantly as you change settings. Sample figures are preview-only — no transaction is created or recorded.</div>
      </div>
    </div>
  );
}
