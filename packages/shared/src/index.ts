export * from "./money.js";
export * from "./discount.js";

export const ROLES = ["owner", "manager", "cashier"] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  "pos.sell",
  "bills.discount.item",
  "bills.discount.bill",
  "bills.discount.exceptional",
  "bills.void",
  "payments.receive",
  "payments.void",
  "products.manage",
  "products.cost.view",
  "inventory.manage",
  "customers.manage",
  "gaming.manage",
  "reports.view",
  "reports.profit",
  "staff.manage",
  "settings.manage",
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export const DEFAULT_ROLE_PERMISSIONS: Record<Role, readonly Permission[]> = {
  owner: PERMISSIONS,
  manager: [
    "pos.sell",
    "bills.discount.item",
    "bills.discount.bill",
    "payments.receive",
    "products.manage",
    "products.cost.view",
    "inventory.manage",
    "customers.manage",
    "gaming.manage",
    "reports.view",
  ],
  cashier: [
    "pos.sell",
    "bills.discount.item",
    "bills.discount.bill",
    "payments.receive",
    "customers.manage",
  ],
};

export type BillStatus = "pending" | "void";
export type PaymentStatus = "unpaid" | "partial" | "paid";

export const PAYMENT_METHOD_SEED = [
  { key: "cash", name: "Cash" },
  { key: "online", name: "Online / Bank Transfer" },
  { key: "card", name: "Card" },
  { key: "other", name: "Other" },
] as const;
