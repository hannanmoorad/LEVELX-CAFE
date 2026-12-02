import { useEffect, useState, type ReactNode } from "react";
import {
  LayoutDashboard, MousePointer2, WalletCards, UsersRound, Package, Tags, Sparkles,
  History, CreditCard, ChartNoAxesCombined, Boxes, ShieldCheck, Settings2, LogOut, WifiOff, Wifi,
} from "lucide-react";
import { clearToken, getToken, api, health } from "./lib/api.js";
import { useAuth } from "./lib/store.js";
import { Login } from "./components/Login.js";
import { ToastProvider, useToast } from "./components/ui.js";
import { Dashboard, SalesHistory, Payments } from "./pages/Operations.js";
import { Receivables } from "./pages/Receivables.js";
import { POS } from "./pages/POS.js";
import { Categories, CustomItems, Inventory, Products } from "./pages/Catalog.js";
import { Customers, Staff } from "./pages/People.js";
import { Reports, SettingsPage } from "./pages/Insights.js";
import { CategoryAnalytics } from "./pages/CategoryAnalytics.js";

interface NavItem { id: string; label: string; icon: ReactNode; group: string }

const NAV: NavItem[] = [
  { id: "dashboard", label: "Dashboard", icon: <LayoutDashboard size={17} />, group: "OVERVIEW" },
  { id: "pos", label: "POS / New Sale", icon: <MousePointer2 size={17} />, group: "OVERVIEW" },
  { id: "receivables", label: "Pending Receivables", icon: <WalletCards size={17} />, group: "OVERVIEW" },
  { id: "sales", label: "Sales History", icon: <History size={17} />, group: "SALES" },
  { id: "payments", label: "Payments", icon: <CreditCard size={17} />, group: "SALES" },
  { id: "reports", label: "Reports & Analytics", icon: <ChartNoAxesCombined size={17} />, group: "SALES" },
  { id: "category-analytics", label: "Category Analytics", icon: <ChartNoAxesCombined size={17} />, group: "SALES" },
  { id: "products", label: "Products", icon: <Package size={17} />, group: "CATALOGUE" },
  { id: "categories", label: "Categories", icon: <Tags size={17} />, group: "CATALOGUE" },
  { id: "custom", label: "Custom Items", icon: <Sparkles size={17} />, group: "CATALOGUE" },
  { id: "inventory", label: "Inventory / Stock", icon: <Boxes size={17} />, group: "CATALOGUE" },
  { id: "customers", label: "Customers", icon: <UsersRound size={17} />, group: "PEOPLE" },
  { id: "staff", label: "Staff & Permissions", icon: <ShieldCheck size={17} />, group: "ADMIN" },
  { id: "settings", label: "Settings", icon: <Settings2 size={17} />, group: "ADMIN" },
];

const TITLES: Record<string, string> = Object.fromEntries(NAV.map((n) => [n.id, n.label]));

function Shell() {
  const [page, setPage] = useState("dashboard");
  const [online, setOnline] = useState(true);
  const user = useAuth((s) => s.user);
  const logout = useAuth((s) => s.logout);
  const toast = useToast();

  useEffect(() => {
    const check = async () => setOnline(await health());
    void check();
    const t = setInterval(check, 15_000);
    return () => clearInterval(t);
  }, []);

  const signOut = async () => {
    try { await api("/api/auth/logout", { method: "POST" }); } catch { /* local logout still works */ }
    await clearToken(); logout();
  };

  const nav = NAV.filter((n) => n.id !== "settings" || user?.role === "owner");
  const groups = [...new Set(nav.map((n) => n.group))];
  const render = () => {
    switch (page) {
      case "dashboard": return <Dashboard go={setPage} />;
      case "pos": return <POS onNavigate={setPage} />;
      case "receivables": return <Receivables />;
      case "sales": return <SalesHistory />;
      case "payments": return <Payments />;
      case "reports": return <Reports />;
      case "category-analytics": return <CategoryAnalytics />;
      case "products": return <Products onCustom={() => setPage("custom")} />;
      case "categories": return <Categories />;
      case "custom": return <CustomItems />;
      case "inventory": return <Inventory />;
      case "customers": return <Customers />;
      case "staff": return <Staff />;
      case "settings": return user?.role === "owner" ? <SettingsPage /> : <Dashboard go={setPage} />;
      default: return <Dashboard go={setPage} />;
    }
  };

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand"><div className="brand-mark">LX</div><div><div className="brand-name">LEVELX CAFE</div><div className="brand-sub">GAMING CAFE POS</div></div></div>
        <nav className="nav-scroll" aria-label="Main navigation" data-testid="nav-scroll">
          {groups.map((g) => <div className="nav-group" key={g}>
            <div className="nav-label">{g}</div>
            {nav.filter((n) => n.group === g).map((n) => (
              <button key={n.id} data-nav-item={n.id} className={`nav-item ${page === n.id ? "active" : ""}`} onClick={() => setPage(n.id)} title={n.label}>
                <span className="icon">{n.icon}</span><span>{n.label}</span>
              </button>
            ))}
          </div>)}
        </nav>
        <div className="sidebar-foot">
          <div className="user-chip">
            <div className="avatar">{String(user?.name ?? "?").slice(0, 2).toUpperCase()}</div>
            <div><div className="user-name">{user?.name}</div><div className="user-role">{user?.role}</div></div>
            <div className="spacer" />
            <button className="btn ghost sm" title="Sign out" onClick={signOut}><LogOut size={15} /></button>
          </div>
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="page-title">{TITLES[page === "settings" && user?.role !== "owner" ? "dashboard" : page]}</div>
          <div className="page-desc">Premium Gaming Cafe Management</div>
          <div className="topbar-right">
            <span className={`conn ${online ? "" : "off"}`}>{online ? <Wifi size={13} /> : <WifiOff size={13} />}{online ? "Connected" : "Offline — writes blocked"}</span>
            <span className="badge violet">{user?.role?.toUpperCase()}</span>
          </div>
        </header>
        {!online && <div className="toast err" style={{ position: "static", margin: "10px 22px 0", borderRadius: 10 }}>
          Connection lost. Transactions cannot be saved or marked as synced. Reconnect to continue.
        </div>}
        <main className={`content ${page === "pos" ? "flush" : ""}`}>{render()}</main>
      </div>
    </div>
  );
}

export function App() {
  const { ready, setReady, login } = useAuth();
  const toast = useToast();

  useEffect(() => {
    document.documentElement.dataset.theme = localStorage.getItem("levelx.theme") ?? "dark";
    (async () => {
      const token = await getToken();
      if (token) {
        try {
          const me = await api<{ user: any }>("/api/auth/me");
          login(me.user);
        } catch {
          await clearToken();
          toast.push("Session expired — please sign in again", "err");
        }
      }
      setReady(true);
    })();
  }, []);

  if (!ready) return <div className="login-screen"><div className="loading">Starting LEVELX CAFE…</div></div>;
  return useAuth.getState().user ? <Shell /> : <Login />;
}
