import { create } from "zustand";
import { computeDiscount, paisaToRupees, type Paisa } from "@levelx/shared";

export interface User {
  id: string;
  username: string;
  name: string;
  role: "owner" | "manager" | "cashier";
  permissions: string[];
}

interface AuthState {
  user: User | null;
  ready: boolean;
  login: (u: User) => void;
  logout: () => void;
  setReady: (v: boolean) => void;
  can: (p: string) => boolean;
}

export const useAuth = create<AuthState>((set, get) => ({
  user: null,
  ready: false,
  login: (user) => set({ user }),
  logout: () => set({ user: null }),
  setReady: (ready) => set({ ready }),
  can: (p) => get().user?.permissions.includes(p) ?? false,
}));

export interface CartLine {
  key: string;
  productId?: string;
  name: string;
  sku?: string;
  qty: number;
  unitPricePaisa: Paisa;
  discountType: "none" | "flat" | "percent";
  discountValue: number;
  isCustom: boolean;
  unit: string;
  costPrice?: number;
  note?: string;
}

interface CartState {
  lines: CartLine[];
  customerId: string | null;
  customerName: string;
  customerPhone: string;
  billDiscountType: "none" | "flat" | "percent";
  billDiscountValue: number;
  notes: string;
  add: (line: CartLine) => void;
  setQty: (key: string, qty: number) => void;
  remove: (key: string) => void;
  setDiscount: (key: string, type: CartLine["discountType"], value: number) => void;
  setBillDiscount: (type: CartLine["discountType"], value: number) => void;
  setCustomer: (id: string | null, name: string, phone: string) => void;
  setNotes: (notes: string) => void;
  clear: () => void;
}

const empty = {
  lines: [] as CartLine[],
  customerId: null as string | null,
  customerName: "",
  customerPhone: "",
  billDiscountType: "none" as const,
  billDiscountValue: 0,
  notes: "",
};

export const useCart = create<CartState>((set) => ({
  ...empty,
  add: (line) => set((s) => {
    const found = s.lines.find((l) => l.key === line.key);
    if (found) return { lines: s.lines.map((l) => l.key === line.key ? { ...l, qty: l.qty + line.qty } : l) };
    return { lines: [...s.lines, line] };
  }),
  setQty: (key, qty) => set((s) => ({ lines: s.lines.map((l) => l.key === key ? { ...l, qty: Math.max(1, Math.floor(qty)) } : l) })),
  remove: (key) => set((s) => ({ lines: s.lines.filter((l) => l.key !== key) })),
  setDiscount: (key, discountType, discountValue) => set((s) => ({ lines: s.lines.map((l) => l.key === key ? { ...l, discountType, discountValue } : l) })),
  setBillDiscount: (billDiscountType, billDiscountValue) => set({ billDiscountType, billDiscountValue }),
  setCustomer: (customerId, customerName, customerPhone) => set({ customerId, customerName, customerPhone }),
  setNotes: (notes) => set({ notes }),
  clear: () => set({ ...empty, lines: [] }),
}));

export interface CartTotals {
  subtotal: Paisa;
  itemDiscount: Paisa;
  billDiscount: Paisa;
  total: Paisa;
}

export function cartTotals(s: Pick<CartState, "lines" | "billDiscountType" | "billDiscountValue">): CartTotals {
  const subtotal = s.lines.reduce((sum, l) => sum + l.unitPricePaisa * l.qty, 0);
  const itemDiscount = s.lines.reduce((sum, l) =>
    sum + computeDiscount(l.unitPricePaisa * l.qty, { type: l.discountType, value: l.discountValue }), 0);
  const afterItem = Math.max(0, subtotal - itemDiscount);
  const billDiscount = computeDiscount(afterItem, { type: s.billDiscountType, value: s.billDiscountValue });
  return { subtotal, itemDiscount, billDiscount, total: Math.max(0, afterItem - billDiscount) };
}

export const rupees = (p: Paisa) => paisaToRupees(p).toLocaleString("en-US", { maximumFractionDigits: 2 });
