/**
 * All monetary values in LEVELX CAFE are integer PAISA.
 * Never use floating point for money. 100 paisa = 1 PKR.
 */

export type Paisa = number;

export function rupeesToPaisa(rupees: number): Paisa {
  if (!Number.isFinite(rupees)) throw new Error("Invalid rupee amount");
  return Math.round(rupees * 100);
}

export function paisaToRupees(paisa: Paisa): number {
  return paisa / 100;
}

/** "Rs. 900" / "Rs. 1,250.50" */
export function formatMoney(paisa: Paisa): string {
  const safe = Number.isFinite(paisa) ? (paisa as number) : 0;
  const negative = safe < 0;
  const abs = Math.abs(Math.trunc(safe));
  const rupees = Math.floor(abs / 100);
  const rest = abs % 100;
  const body = `Rs. ${rupees.toLocaleString("en-US")}${rest ? `.${String(rest).padStart(2, "0")}` : ""}`;
  return negative ? `-${body}` : body;
}

/** Parse user-entered money text into paisa. Returns null when invalid. */
export function parseMoney(input: string | number): Paisa | null {
  if (typeof input === "number") {
    if (!Number.isFinite(input)) return null;
    return Math.round(input * 100);
  }
  const cleaned = String(input).replace(/[^0-9.\-]/g, "").trim();
  if (!cleaned || cleaned === "-" || cleaned === ".") return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export function clampNonNegative(value: Paisa): Paisa {
  return Math.max(0, Math.trunc(value));
}
