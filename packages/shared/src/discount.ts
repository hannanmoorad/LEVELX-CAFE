import type { Paisa } from "./money.js";

export type DiscountType = "none" | "flat" | "percent";

export interface DiscountInput {
  type: DiscountType;
  value: number; // rupees for flat, percent for percent
  maxPaisa?: Paisa;
}

/**
 * Compute a discount amount in paisa. Always clamped to [0, base].
 * Percent is computed in basis points to avoid floating point drift.
 */
export function computeDiscount(basePaisa: Paisa, discount: DiscountInput): Paisa {
  if (basePaisa <= 0) return 0;
  let amount = 0;
  if (discount.type === "flat") {
    amount = Math.round(discount.value * 100);
  } else if (discount.type === "percent") {
    const bps = Math.round(Math.max(0, discount.value) * 100);
    amount = Math.round((basePaisa * bps) / 10_000);
  }
  if (discount.maxPaisa !== undefined && discount.maxPaisa >= 0) {
    amount = Math.min(amount, discount.maxPaisa);
  }
  return Math.min(Math.max(0, Math.trunc(amount)), basePaisa);
}
