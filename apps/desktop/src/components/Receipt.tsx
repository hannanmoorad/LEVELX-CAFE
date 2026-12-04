import { useEffect, useState } from "react";
import { formatMoney } from "@levelx/shared";
import { Modal, errText, useToast } from "./ui.js";
import { getApiBase, request } from "../lib/api.js";

export const DEFAULT_RECEIPT_SETTINGS: Record<string, any> = {
  receipt_name: "LEVELX CAFE",
  receipt_tagline: "PREMIUM GAMING CAFE",
  receipt_address: "",
  receipt_phone: "",
  receipt_contact: "",
  receipt_logo_key: null,
  receipt_logo_size: 64,
  receipt_logo_align: "center",
  receipt_name_align: "center",
  receipt_header_align: "center",
  receipt_footer_align: "center",
  receipt_footer_lines: ["Thank you for visiting LEVELX CAFE!", "Enjoy your gaming experience."],
  receipt_social: "",
  receipt_show: {
    logo: true, storeName: true, address: true, phone: true, receiptNumber: true, billNumber: true,
    customerName: true, customerPhone: true, cashier: true, date: true, time: true, sku: false,
    qty: true, unitPrice: true, discount: true, subtotal: true, total: true, paid: true,
    balance: true, method: true, tagline: true,
  },
  receipt_font_size: 12,
  receipt_margins: 2,
  receipt_item_spacing: 3,
  receipt_width: 80,
  printer_auto_print: true,
  printer_connection: "system",
  printer_device_name: "",
  printer_network_host: "",
  printer_network_port: 9100,
};

export interface ReceiptData {
  brand: { name: string; footer: string; currency: string; width: number };
  receiptSettings: Record<string, any>;
  receiptNumber: string;
  billNumber: string;
  status?: string;
  customer: { name: string; phone: string };
  items: any[];
  amounts: {
    subtotal_paisa: number; item_discount_paisa: number; bill_discount_paisa: number;
    tax_paisa: number; total_paisa: number; paid_paisa: number; balance_paisa: number;
  };
  payments: any[];
  cashier: string;
  createdAt: number;
}

const shown = (d: ReceiptData, key: string) => (d.receiptSettings?.receipt_show ?? DEFAULT_RECEIPT_SETTINGS.receipt_show)?.[key] !== false;

function useLogoUrl(key: string | null | undefined): string {
  const [url, setUrl] = useState("");
  useEffect(() => {
    let active = true;
    if (key) void getApiBase().then((base) => { if (active) setUrl(`${base}/api/media/${key}`); });
    else setUrl("");
    return () => { active = false; };
  }, [key]);
  return url;
}

export function ReceiptPaper({ data, preview = false }: { data: ReceiptData; preview?: boolean }) {
  const s = { ...DEFAULT_RECEIPT_SETTINGS, ...(data.receiptSettings ?? {}) };
  const logoUrl = useLogoUrl(s.receipt_logo_key);
  const footerLines = Array.isArray(s.receipt_footer_lines) ? s.receipt_footer_lines : String(s.receipt_footer_lines ?? "").split("\n");
  const align = (v: string): "left" | "center" | "right" => (v === "left" || v === "right" ? v : "center");
  const headerAlign = align(s.receipt_header_align);
  const line = (a: string, b: string, bold = false) => <div className={`r ${bold ? "bold" : ""}`}><span>{a}</span><span>{b}</span></div>;
  const created = new Date(data.createdAt || Date.now());

  return (
    <div className={`receipt-paper ${s.receipt_width === 58 ? "w58" : "w80"}`}
      style={{ fontSize: `${Number(s.receipt_font_size ?? 12)}px`, padding: `${Number(s.receipt_margins ?? 2)}mm` }}>
      {preview && <div className="center bold" style={{ border: "1px dashed #999", marginBottom: 6 }}>PREVIEW — NO TRANSACTION</div>}
      {shown(data, "logo") && logoUrl && <div className="center" style={{ textAlign: align(s.receipt_logo_align) }}><img src={logoUrl} alt="Cafe logo" style={{ width: Number(s.receipt_logo_size ?? 64), maxWidth: "100%", objectFit: "contain" }} /></div>}
      {shown(data, "storeName") && <h2 style={{ textAlign: align(s.receipt_name_align) }}>{s.receipt_name}</h2>}
      {shown(data, "tagline") && s.receipt_tagline && <div className="center small" style={{ textAlign: headerAlign }}>{s.receipt_tagline}</div>}
      {shown(data, "address") && s.receipt_address && <div className="small" style={{ textAlign: headerAlign }}>{s.receipt_address}</div>}
      {shown(data, "phone") && s.receipt_phone && <div className="small" style={{ textAlign: headerAlign }}>{s.receipt_phone}</div>}
      {s.receipt_contact && <div className="small" style={{ textAlign: headerAlign }}>{s.receipt_contact}</div>}
      {s.receipt_social && <div className="small" style={{ textAlign: headerAlign }}>{s.receipt_social}</div>}
      <hr />
      {shown(data, "receiptNumber") && <div className="small">Receipt : {data.receiptNumber}</div>}
      {shown(data, "billNumber") && <div className="small">Bill     : {data.billNumber}</div>}
      {(shown(data, "date") || shown(data, "time")) && <div className="small">{shown(data, "date") ? created.toLocaleDateString() : ""} {shown(data, "time") ? created.toLocaleTimeString() : ""}</div>}
      {shown(data, "customerName") && <div className="small">Customer: {data.customer?.name || "Guest"}</div>}
      {shown(data, "customerPhone") && data.customer?.phone && <div className="small">Phone   : {data.customer.phone}</div>}
      {data.status && <div className="small bold">Status  : {data.status}</div>}
      <hr />
      {data.items.map((i: any) => (
        <div key={i.id} style={{ marginBottom: Number(s.receipt_item_spacing ?? 3) }}>
          <div>{i.name}</div>
          {shown(data, "sku") && i.sku && <div className="small">SKU: {i.sku}</div>}
          <div className="small">{shown(data, "qty") ? `${i.qty} ` : ""}{shown(data, "unitPrice") ? `x ${formatMoney(i.unit_price_paisa)}` : ""}{shown(data, "discount") && Number(i.discount_paisa) > 0 ? `  (-${formatMoney(i.discount_paisa)})` : ""}</div>
          <div className="r"><span></span><span>{formatMoney(i.line_total_paisa)}</span></div>
        </div>
      ))}
      <hr />
      {shown(data, "subtotal") && line("Subtotal", formatMoney(data.amounts.subtotal_paisa))}
      {shown(data, "discount") && Number(data.amounts.item_discount_paisa) > 0 && line("Item discount", `-${formatMoney(data.amounts.item_discount_paisa)}`)}
      {shown(data, "discount") && Number(data.amounts.bill_discount_paisa) > 0 && line("Bill discount", `-${formatMoney(data.amounts.bill_discount_paisa)}`)}
      {Number(data.amounts.tax_paisa) > 0 && line("Tax", formatMoney(data.amounts.tax_paisa))}
      {shown(data, "total") && line("TOTAL", formatMoney(data.amounts.total_paisa), true)}
      <hr />
      {(data.payments ?? []).map((p: any, idx: number) => (
        <div key={p.id ?? idx}>
          {line(`${shown(data, "method") ? String(p.method).toUpperCase() : "PAYMENT"} · ${new Date(Number(p.received_at ?? p.receivedAt ?? data.createdAt ?? Date.now())).toLocaleString()}`, formatMoney(p.amount_paisa ?? p.amountPaisa ?? 0))}
          <div className="small">By {p.cashier}{p.reference ? ` · ${p.reference}` : ""}{p.isCurrent ? " · current" : " · previous"}</div>
        </div>
      ))}
      {shown(data, "paid") && line("AMOUNT RECEIVED", formatMoney(data.amounts.paid_paisa), true)}
      {shown(data, "balance") && line("REMAINING BALANCE", formatMoney(data.amounts.balance_paisa), true)}
      <hr />
      {shown(data, "cashier") && data.cashier && <div className="center">Cashier: {data.cashier}</div>}
      {footerLines.map((l: string, i: number) => <div key={i} className="center small" style={{ textAlign: align(s.receipt_footer_align), marginTop: i === 0 ? 10 : 0 }}>{l}</div>)}
    </div>
  );
}

const esc = (v: unknown) => String(v ?? "").replace(/[&<>"]/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[ch] ?? ch));

export function receiptHtml(data: ReceiptData): string {
  const s = { ...DEFAULT_RECEIPT_SETTINGS, ...(data.receiptSettings ?? {}) };
  const width = s.receipt_width === 58 ? "58mm" : "80mm";
  const show = (key: string) => shown(data, key);
  const al = (v: string): "left" | "center" | "right" => (v === "left" || v === "right" ? v : "center");
  const footerLines = Array.isArray(s.receipt_footer_lines) ? s.receipt_footer_lines : String(s.receipt_footer_lines ?? "").split("\n");
  const created = new Date(data.createdAt || Date.now());
  const row = (a: string, b: string, bold = false) => `<div class="r${bold ? " b" : ""}"><span>${esc(a)}</span><span>${esc(b)}</span></div>`;
  const logo = show("logo") && s.receipt_logo_key
    ? `<img src="/api/media/${esc(s.receipt_logo_key)}" style="width:${Number(s.receipt_logo_size ?? 64)}px;max-width:100%;object-fit:contain" />` : "";
  const items = data.items.map((i: any) => `<div style="margin-bottom:${Number(s.receipt_item_spacing ?? 3)}px">
    <div>${esc(i.name)}</div>
    ${show("sku") && i.sku ? `<div class="s">SKU: ${esc(i.sku)}</div>` : ""}
    <div class="s">${show("qty") ? `${i.qty} ` : ""}${show("unitPrice") ? `x ${esc(formatMoney(i.unit_price_paisa))}` : ""}${show("discount") && Number(i.discount_paisa) > 0 ? ` (-${esc(formatMoney(i.discount_paisa))})` : ""}</div>
    ${row("", formatMoney(i.line_total_paisa))}
  </div>`).join("");
  const pays = (data.payments ?? []).map((p: any) => row(`${show("method") ? String(p.method).toUpperCase() : "PAYMENT"} · ${new Date(Number(p.received_at ?? p.receivedAt ?? data.createdAt ?? Date.now())).toLocaleString()}`, formatMoney(p.amount_paisa ?? p.amountPaisa ?? 0)));
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${width} auto; margin: ${Number(s.receipt_margins ?? 2)}mm; }
    body { font-family:'Courier New',monospace; font-size:${Number(s.receipt_font_size ?? 12)}px; width:${width}; margin:0 auto; color:#000; }
    h2 { margin:0 0 2px; font-size:1.45em; } hr { border:0; border-top:1px dashed #333; margin:7px 0; }
    .c{text-align:center} .s{font-size:.84em} .r{display:flex;justify-content:space-between;gap:6px} .b{font-weight:bold}
  </style></head><body>
    <div class="c" style="text-align:${al(s.receipt_logo_align)}">${logo}</div>
    ${show("storeName") ? `<h2 style="text-align:${al(s.receipt_name_align)}">${esc(s.receipt_name)}</h2>` : ""}
    ${show("tagline") && s.receipt_tagline ? `<div class="c s" style="text-align:${al(s.receipt_header_align)}">${esc(s.receipt_tagline)}</div>` : ""}
    ${show("address") && s.receipt_address ? `<div class="s" style="text-align:${al(s.receipt_header_align)}">${esc(s.receipt_address)}</div>` : ""}
    ${show("phone") && s.receipt_phone ? `<div class="s" style="text-align:${al(s.receipt_header_align)}">${esc(s.receipt_phone)}</div>` : ""}
    ${s.receipt_contact ? `<div class="s" style="text-align:${al(s.receipt_header_align)}">${esc(s.receipt_contact)}</div>` : ""}
    ${s.receipt_social ? `<div class="s" style="text-align:${al(s.receipt_header_align)}">${esc(s.receipt_social)}</div>` : ""}
    <hr>
    ${show("receiptNumber") ? `<div class="s">Receipt : ${esc(data.receiptNumber)}</div>` : ""}
    ${show("billNumber") ? `<div class="s">Bill     : ${esc(data.billNumber)}</div>` : ""}
    ${show("date") || show("time") ? `<div class="s">${show("date") ? created.toLocaleDateString() : ""} ${show("time") ? created.toLocaleTimeString() : ""}</div>` : ""}
    ${show("customerName") ? `<div class="s">Customer: ${esc(data.customer?.name || "Guest")}</div>` : ""}
    ${show("customerPhone") && data.customer?.phone ? `<div class="s">Phone   : ${esc(data.customer.phone)}</div>` : ""}
    ${data.status ? `<div class="s b">Status  : ${esc(data.status)}</div>` : ""}
    <hr>${items}<hr>
    ${show("subtotal") ? row("Subtotal", formatMoney(data.amounts.subtotal_paisa)) : ""}
    ${show("discount") && Number(data.amounts.item_discount_paisa) > 0 ? row("Item discount", `-${formatMoney(data.amounts.item_discount_paisa)}`) : ""}
    ${show("discount") && Number(data.amounts.bill_discount_paisa) > 0 ? row("Bill discount", `-${formatMoney(data.amounts.bill_discount_paisa)}`) : ""}
    ${Number(data.amounts.tax_paisa) > 0 ? row("Tax", formatMoney(data.amounts.tax_paisa)) : ""}
    ${show("total") ? row("TOTAL", formatMoney(data.amounts.total_paisa), true) : ""}
    <hr>${pays.join("")}
    ${show("paid") ? row("AMOUNT RECEIVED", formatMoney(data.amounts.paid_paisa), true) : ""}
    ${show("balance") ? row("REMAINING BALANCE", formatMoney(data.amounts.balance_paisa), true) : ""}
    <hr>${show("cashier") && data.cashier ? `<div class="c">Cashier: ${esc(data.cashier)}</div>` : ""}
    ${footerLines.map((l: string) => `<div class="c s" style="text-align:${al(s.receipt_footer_align)}">${esc(l)}</div>`).join("")}
  </body></html>`;
}

export function sampleReceiptData(settings: Record<string, any>): ReceiptData {
  const merged = { ...DEFAULT_RECEIPT_SETTINGS, ...settings };
  return {
    brand: { name: merged.receipt_name, footer: "", currency: "Rs.", width: Number(merged.receipt_width ?? 80) },
    receiptSettings: merged,
    receiptNumber: "RCP-TEST",
    billNumber: "LX-TEST",
    status: "TEST PRINT",
    customer: { name: "Test Customer", phone: "03XXXXXXXXX" },
    items: [{ id: "test", name: "Sample item", sku: "SAMPLE-1", qty: 1, unit_price_paisa: 10000, discount_paisa: 0, line_total_paisa: 10000 }],
    amounts: { subtotal_paisa: 10000, item_discount_paisa: 0, bill_discount_paisa: 0, tax_paisa: 0, total_paisa: 10000, paid_paisa: 10000, balance_paisa: 0 },
    payments: [{ id: "test", method: "cash", amount_paisa: 10000, received_at: Date.now(), cashier: "Cashier", isCurrent: true }],
    cashier: "Cashier",
    createdAt: Date.now(),
  };
}

function normalizeReceipt(raw: any): ReceiptData {
  const a = raw?.amounts ?? {};
  const amounts = {
    subtotal_paisa: Number(a.subtotal_paisa ?? a.subtotalPaisa ?? 0),
    item_discount_paisa: Number(a.item_discount_paisa ?? a.itemDiscountPaisa ?? 0),
    bill_discount_paisa: Number(a.bill_discount_paisa ?? a.billDiscountPaisa ?? 0),
    tax_paisa: Number(a.tax_paisa ?? a.taxPaisa ?? 0),
    total_paisa: Number(a.total_paisa ?? a.totalPaisa ?? 0),
    paid_paisa: Number(a.paid_paisa ?? a.paidPaisa ?? 0),
    balance_paisa: Number(a.balance_paisa ?? a.balancePaisa ?? 0),
  };
  const payments = Array.isArray(raw?.payments) ? raw.payments.map((p: any) => ({
    ...p,
    amount_paisa: Number(p.amount_paisa ?? p.amountPaisa ?? 0),
    received_at: Number(p.received_at ?? p.receivedAt ?? 0),
  })) : [];
  return { ...raw, amounts, payments, createdAt: Number(raw?.createdAt ?? raw?.created_at ?? Date.now()) } as ReceiptData;
}

export async function fetchReceipt(billId: string): Promise<ReceiptData | null> {
  const r = await request(`/api/bills/${billId}/receipt`);
  if (r.status !== 200) throw new Error(r.data?.error?.message ?? "Receipt unavailable");
  return normalizeReceipt(r.data);
}

export async function printReceipt(data: ReceiptData, opts: { savePdf?: boolean; silent?: boolean } = {}) {
  if (!window.levelx) return { ok: false, reason: "Printing requires the LEVELX CAFE desktop application" };
  const base = await getApiBase();
  const html = receiptHtml(data).replace(/\/api\/media\//g, `${base}/api/media/`);
  return window.levelx.printReceipt({
    html, data, settings: data.receiptSettings,
    width: Number(data.receiptSettings?.receipt_width ?? 80),
    silent: opts.silent ?? true, savePdf: opts.savePdf ?? false,
  });
}

export async function autoPrintReceipt(billId: string) {
  const data = await fetchReceipt(billId);
  if (!data) return { result: { ok: false, reason: "Receipt unavailable", method: undefined }, data: null };
  return { result: await printReceipt(data, { silent: true }), data };
}

export function ReceiptModal({ billId, onClose, title = "Payment Receipt" }: { billId: string; onClose: () => void; title?: string }) {
  const [data, setData] = useState<ReceiptData | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const toast = useToast();
  useEffect(() => {
    fetchReceipt(billId).then(setData).catch((e) => setError(errText(e)));
  }, [billId]);

  const doPrint = async (savePdf: boolean) => {
    if (!data) return;
    setBusy(true);
    const result = await printReceipt(data, { savePdf, silent: !savePdf });
    setBusy(false);
    if (savePdf && result.path) toast.push("Receipt PDF saved");
    else if (!result.ok) toast.push(result.reason || "Printing failed", "err");
    else toast.push(result.method === "network-escpos" ? "Receipt sent to thermal printer" : "Receipt printed");
  };

  return (
    <Modal title={title} onClose={onClose}>
      {error && <div className="toast err" style={{ position: "static" }}>{error}</div>}
      {!data && !error && <div className="loading">Preparing receipt…</div>}
      {data && <>
        <ReceiptPaper data={data} />
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn primary" disabled={busy} onClick={() => doPrint(false)}>Print Receipt</button>
          <button className="btn" disabled={busy} onClick={() => doPrint(true)}>Save PDF</button>
          <div className="spacer" />
          <span className="dim small">Reprinting never creates a payment</span>
        </div>
      </>}
    </Modal>
  );
}
