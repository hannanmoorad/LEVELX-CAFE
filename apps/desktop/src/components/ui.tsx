import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { X, Inbox, Loader2 } from "lucide-react";

type ToastKind = "ok" | "err" | "info";
interface Toast { id: number; text: string; kind: ToastKind }
interface ToastCtx { push: (text: string, kind?: ToastKind) => void }
const Ctx = createContext<ToastCtx>({ push: () => {} });

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((text: string, kind: ToastKind = "ok") => {
    const id = Date.now() + Math.random();
    setItems((s) => [...s, { id, text, kind }]);
    setTimeout(() => setItems((s) => s.filter((t) => t.id !== id)), 4200);
  }, []);
  return (
    <Ctx.Provider value={{ push }}>
      {children}
      <div className="toast-stack">
        {items.map((t) => <div key={t.id} className={`toast ${t.kind}`}>{t.text}</div>)}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);

export function Modal({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  return (
    <div className="modal-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className={`modal ${wide ? "wide" : ""}`}>
        <div className="modal-head">
          <div className="modal-title">{title}</div>
          <div className="spacer" />
          <button className="btn ghost sm" onClick={onClose} aria-label="Close"><X size={16} /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Empty({ title = "Nothing here yet", text }: { title?: string; text?: string }) {
  return <div className="empty"><Inbox size={26} /><div className="big">{title}</div>{text && <div className="small">{text}</div>}</div>;
}

export function Loading() {
  return <div className="loading"><Loader2 size={22} className="spin" /> Loading…</div>;
}

export function PageHead({ title, desc, actions }: { title: string; desc?: string; actions?: ReactNode }) {
  return (
    <div className="row wrap" style={{ marginBottom: 16 }}>
      <div>
        <div style={{ font: "600 18px var(--display)" }}>{title}</div>
        {desc && <div className="dim small" style={{ marginTop: 3 }}>{desc}</div>}
      </div>
      <div className="spacer" />
      {actions}
    </div>
  );
}

export function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    paid: "green", unpaid: "red", partial: "amber", pending: "amber",
    void: "gray", available: "green", occupied: "red", reserved: "amber", maintenance: "gray",
    active: "blue", ended: "violet", billed: "green",
  };
  return <span className={`badge ${map[status] ?? "gray"}`}>{status.replace("_", " ").toUpperCase()}</span>;
}

export function Stat({ label, value, foot, icon }: { label: string; value: string; foot?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="stat">
      {icon && <div className="ico">{icon}</div>}
      <div className="stat-label">{label}</div>
      <div className="stat-value mono">{value}</div>
      {foot && <div className="stat-foot">{foot}</div>}
    </div>
  );
}

export function Field({ label, children, hint }: { label: string; children: ReactNode; hint?: string }) {
  return <div className="field"><label>{label}</label>{children}{hint && <span className="dim small">{hint}</span>}</div>;
}

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}
