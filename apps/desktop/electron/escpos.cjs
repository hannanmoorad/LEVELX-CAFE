// Minimal ESC/POS encoder for 80mm network thermal printers (port 9100).
// Uses only Node built-ins, so it works inside Electron's main process.
const ESC = 0x1b;
const GS = 0x1d;

function pad2(text, length) {
  const s = String(text ?? "");
  if (s.length >= length) return s.slice(0, length);
  const right = Math.max(1, Math.ceil((length - s.length) / 2));
  return " ".repeat(right) + s + " ".repeat(length - s.length - right);
}

function money(paisa) {
  const v = Math.max(0, Math.round(Number(paisa || 0))) / 100;
  return `Rs. ${v.toLocaleString("en-US", { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

function wrap(text, width) {
  const words = String(text ?? "").split(/\s+/);
  const lines = [];
  let line = "";
  for (const word of words) {
    if ((line + " " + word).trim().length > width && line) { lines.push(line); line = word; }
    else line = (line + " " + word).trim();
  }
  if (line) lines.push(line);
  return lines;
}

function buildEscPos(data, settings = {}) {
  const show = settings.receipt_show ?? {};
  const width = Number(settings.receipt_font_size ?? 12) >= 14 ? 32 : 42;
  const chunks = [];
  const text = (value, opts = {}) => {
    const s = String(value ?? "");
    if (opts.bold) chunks.push(Buffer.from([ESC, 0x45, 0x01]));
    if (opts.align) chunks.push(Buffer.from([ESC, 0x61, opts.align]));
    chunks.push(Buffer.from(s + "\n", "utf8"));
    if (opts.bold) chunks.push(Buffer.from([ESC, 0x45, 0x00]));
    if (opts.align) chunks.push(Buffer.from([ESC, 0x61, 0x00]));
  };
  const row = (left, right, bold = false) => {
    const l = String(left ?? "").slice(0, width - 12);
    const r = String(right ?? "");
    text(l + " ".repeat(Math.max(1, width - l.length - r.length)) + r, { bold });
  };
  const rule = () => text("-".repeat(width));

  chunks.push(Buffer.from([ESC, 0x40])); // initialize
  const alignChar = { left: 0x00, center: 0x01, right: 0x02 };
  const headerAlign = alignChar[settings.receipt_header_align] ?? 0x01;

  if (show.storeName !== false) {
    chunks.push(Buffer.from([ESC, 0x61, alignChar[settings.receipt_name_align] ?? headerAlign]));
    chunks.push(Buffer.from([GS, 0x21, 0x11])); // double height/width
    text(settings.receipt_name || "LEVELX CAFE");
    chunks.push(Buffer.from([GS, 0x21, 0x00]));
    chunks.push(Buffer.from([ESC, 0x61, 0x00]));
  }
  if (show.tagline !== false && settings.receipt_tagline) text(settings.receipt_tagline, { align: headerAlign });
  for (const key of ["receipt_address", "receipt_phone", "receipt_contact", "receipt_social"]) {
    if (show[key.replace("receipt_", "").replace("address", "address").replace("phone", "phone")] !== false && settings[key]) {
      for (const line of wrap(settings[key], width)) text(line, { align: headerAlign });
    }
  }
  rule();
  if (show.receiptNumber !== false) text(`Receipt : ${data.receiptNumber}`);
  if (show.billNumber !== false) text(`Bill     : ${data.billNumber}`);
  if (show.date !== false || show.time !== false) {
    const d = new Date(data.createdAt || Date.now());
    text(`${show.date !== false ? d.toLocaleDateString() : ""}${show.time !== false ? " " + d.toLocaleTimeString() : ""}`.trim());
  }
  if (show.customerName !== false) text(`Customer: ${data.customer?.name || "Guest"}`);
  if (show.customerPhone !== false && data.customer?.phone) text(`Phone   : ${data.customer.phone}`);
  if (data.status) text(`Status  : ${data.status}`);
  rule();

  const spacing = "\n".repeat(Math.max(0, Math.min(4, Number(settings.receipt_item_spacing ?? 1) - 1)));
  for (const item of data.items || []) {
    text(item.name);
    if (show.sku && item.sku) text(`SKU: ${item.sku}`);
    const qty = Number(item.qty || 0);
    const unit = show.unitPrice !== false ? ` x ${money(item.unit_price_paisa)}` : "";
    text(`  ${qty}${unit}`);
    if (show.discount !== false && Number(item.discount_paisa) > 0) text(`  Discount -${money(item.discount_paisa)}`);
    row("", money(item.line_total_paisa));
    if (spacing) chunks.push(Buffer.from(spacing, "utf8"));
  }
  rule();
  if (show.subtotal !== false) row("Subtotal", money(data.amounts?.subtotal_paisa));
  if (show.discount !== false && Number(data.amounts?.item_discount_paisa) > 0) row("Item discount", `-${money(data.amounts.item_discount_paisa)}`);
  if (show.discount !== false && Number(data.amounts?.bill_discount_paisa) > 0) row("Bill discount", `-${money(data.amounts.bill_discount_paisa)}`);
  if (show.total !== false) row("TOTAL", money(data.amounts?.total_paisa), true);
  rule();
  for (const p of data.payments || []) {
    if (show.method !== false) row(String(p.method || "Payment").toUpperCase(), money(p.amount_paisa));
  }
  if (show.paid !== false) row("AMOUNT RECEIVED", money(data.amounts?.paid_paisa), true);
  if (show.balance !== false) row("REMAINING BALANCE", money(data.amounts?.balance_paisa), true);
  rule();
  if (show.cashier !== false && data.cashier) text(`Cashier: ${data.cashier}`, { align: 0x00 });
  const footerAlign = alignChar[settings.receipt_footer_align] ?? 0x01;
  for (const line of (settings.receipt_footer_lines || [])) text(wrap(line, width).join("\n"), { align: footerAlign });
  chunks.push(Buffer.from([ESC, 0x64, 0x03])); // feed
  chunks.push(Buffer.from([GS, 0x56, 0x42, 0x01])); // partial cut
  return Buffer.concat(chunks);
}

module.exports = { buildEscPos };
