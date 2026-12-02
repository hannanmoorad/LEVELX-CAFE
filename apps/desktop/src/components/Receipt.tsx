import { formatMoney } from "@levelx/shared";
import { Modal, errText, useToast } from "./ui.js";
import { request } from "../lib/api.js";

export interface ReceiptData {
  brand: { name: string; footer: string; currency: string; width: number };
  receiptNumber: string;
  billNumber: string;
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

export function ReceiptPaper({ data }: { data: ReceiptData }) {
  const w = data.brand.width === 58 ? "w58" : "w80";
  const line = (a: string, b: string, bold = false) => (
    <div className={`r ${bold ? "bold" : ""}`}><span>{a}</span><span>{b}</span></div>
  );
  return (
    <div className={`receipt-paper ${w}`}>
      <h2>{data.brand.name}</h2>
      <div className="center small">PREMIUM GAMING CAFE</div>
      <hr />
      <div className="small">Receipt : {data.receiptNumber}</div>
      <div className="small">Bill    : {data.billNumber}</div>
      <div className="small">Date    : {new Date(data.createdAt).toLocaleString()}</div>
      <div className="small">Customer: {data.customer.name} {data.customer.phone}</div>
      <hr />
      {data.items.map((i: any) => (
        <div key={i.id}>
          <div>{i.name}</div>
          <div className="small">{i.qty} x {formatMoney(i.unit_price_paisa)} {Number(i.discount_paisa) > 0 ? `(-${formatMoney(i.discount_paisa)})` : ""}</div>
          <div className="r"><span></span><span>{formatMoney(i.line_total_paisa)}</span></div>
        </div>
      ))}
      <hr />
      {line("Subtotal", formatMoney(data.amounts.subtotal_paisa))}
      {Number(data.amounts.item_discount_paisa) > 0 && line("Item discount", `-${formatMoney(data.amounts.item_discount_paisa)}`)}
      {Number(data.amounts.bill_discount_paisa) > 0 && line("Bill discount", `-${formatMoney(data.amounts.bill_discount_paisa)}`)}
      {Number(data.amounts.tax_paisa) > 0 && line("Tax", formatMoney(data.amounts.tax_paisa))}
      {line("TOTAL", formatMoney(data.amounts.total_paisa), true)}
      <hr />
      {data.payments.map((p: any) => (
        <div key={p.id ?? p.received_at}>
          {line(`${p.method} · ${new Date(p.received_at).toLocaleString()}`, formatMoney(p.amount_paisa))}
          <div className="small">By {p.cashier}{p.reference ? ` · ${p.reference}` : ""}</div>
        </div>
      ))}
      {line("AMOUNT PAID", formatMoney(data.amounts.paid_paisa), true)}
      {line("BALANCE", formatMoney(data.amounts.balance_paisa), true)}
      <hr />
      <div className="center">Cashier: {data.cashier}</div>
      <div className="center small" style={{ marginTop: 10 }}>{data.brand.footer}</div>
      <div className="center small">www.levelxcafe.pk</div>
    </div>
  );
}

export function receiptHtml(data: ReceiptData): string {
  const width = data.brand.width === 58 ? "58mm" : "80mm";
  const rows = data.items.map((i: any) => `<tr><td>${i.name}<small>${i.qty} x ${formatMoney(i.unit_price_paisa)}</small></td><td>${formatMoney(i.line_total_paisa)}</td></tr>`).join("");
  const pays = data.payments.map((p: any) => `<div>${p.method} — ${formatMoney(p.amount_paisa)} <small>${new Date(p.received_at).toLocaleString()} · ${p.cashier}</small></div>`).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><style>
    @page { size: ${width} auto; margin: 2mm; }
    body { font-family: 'Courier New', monospace; font-size: 12px; width: ${width}; margin: 0 auto; color:#000; }
    h2 { text-align:center; margin:0 0 2px; font-size:17px; } hr { border:0; border-top:1px dashed #333; margin:8px 0; }
    .c{text-align:center} .r{display:flex;justify-content:space-between} .b{font-weight:bold} small{display:block;font-size:10px}
    table{width:100%;border-collapse:collapse} td{padding:3px 0;vertical-align:top} td:last-child{text-align:right}
  </style></head><body>
    <h2>${data.brand.name}</h2><div class="c">PREMIUM GAMING CAFE</div><hr>
    <div>Receipt: ${data.receiptNumber}</div><div>Bill: ${data.billNumber}</div>
    <div>Date: ${new Date(data.createdAt).toLocaleString()}</div><div>Customer: ${data.customer.name} ${data.customer.phone}</div><hr>
    <table>${rows}</table><hr>
    <div class="r"><span>Subtotal</span><span>${formatMoney(data.amounts.subtotal_paisa)}</span></div>
    <div class="r b"><span>TOTAL</span><span>${formatMoney(data.amounts.total_paisa)}</span></div><hr>
    ${pays}<div class="r b"><span>PAID</span><span>${formatMoney(data.amounts.paid_paisa)}</span></div>
    <div class="r b"><span>BALANCE</span><span>${formatMoney(data.amounts.balance_paisa)}</span></div><hr>
    <div class="c">Cashier: ${data.cashier}</div><div class="c">${data.brand.footer}</div>
  </body></html>`;
}

export function ReceiptModal({ billId, onClose }: { billId: string; onClose: () => void }) {
  const [data, setData] = useState<ReceiptData | null>(null);
  const [error, setError] = useState("");
  const toast = useToast();
  useEffect(() => {
    request(`/api/bills/${billId}/receipt`)
      .then((r) => { if (r.status === 200) setData(r.data as ReceiptData); else setError(r.data?.error?.message ?? "Receipt unavailable"); })
      .catch((e) => setError(errText(e)));
  }, [billId]);

  const print = async (savePdf: boolean) => {
    if (!data) return;
    const result = await window.levelx?.printReceipt({ html: receiptHtml(data), width: data.brand.width, savePdf });
    if (result && !result.ok && !savePdf) toast.push(result.reason || "Printing cancelled", "err");
    else if (savePdf && result?.path) toast.push("Receipt PDF saved", "ok");
  };

  return (
    <Modal title="Final Payment Receipt" onClose={onClose}>
      {error && <div className="toast err" style={{ position: "static" }}>{error}</div>}
      {!data && !error && <div className="loading">Preparing receipt…</div>}
      {data && <>
        <ReceiptPaper data={data} />
        <div className="row" style={{ marginTop: 16 }}>
          <button className="btn primary" onClick={() => print(false)}>Print Receipt</button>
          <button className="btn" onClick={() => print(true)}>Save PDF</button>
          <div className="spacer" />
          <span className="dim small">Reprinting never creates a payment</span>
        </div>
      </>}
    </Modal>
  );
}

// local imports placed at bottom to keep the receipt module self-contained
import { useEffect, useState } from "react";
