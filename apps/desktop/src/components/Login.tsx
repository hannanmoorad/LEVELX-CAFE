import { useState } from "react";
import { api, ApiError, setToken } from "../lib/api.js";
import { useAuth, type User } from "../lib/store.js";
import { errText, useToast } from "./ui.js";

export function Login() {
  const [mode, setMode] = useState<"pin" | "password">("pin");
  const [username, setUsername] = useState("cashier");
  const [secret, setSecret] = useState("1234");
  const [busy, setBusy] = useState(false);
  const login = useAuth((s) => s.login);
  const toast = useToast();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ token: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: mode === "pin"
          ? { username, mode, pin: secret, device: "LEVELX POS Terminal" }
          : { username, mode, password: secret, device: "LEVELX POS Terminal" },
      });
      await setToken(r.token);
      login(r.user);
      toast.push(`Welcome back, ${r.user.name}`);
    } catch (e) {
      toast.push(e instanceof ApiError ? e.message : errText(e), "err");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login-screen">
      <form className="login-card" onSubmit={submit}>
        <div className="login-mark">LX</div>
        <h1>LEVELX CAFE</h1>
        <p className="sub">Premium Gaming Cafe · Point of Sale</p>
        <div className="tabs">
          <button type="button" className={mode === "pin" ? "active" : ""} onClick={() => { setMode("pin"); setUsername("cashier"); setSecret("1234"); }}>Counter PIN</button>
          <button type="button" className={mode === "password" ? "active" : ""} onClick={() => { setMode("password"); setUsername("owner"); setSecret(""); }}>Manager Login</button>
        </div>
        <div className="field" style={{ marginBottom: 14 }}>
          <label>Username</label>
          <input className="input" value={username} onChange={(e) => setUsername(e.target.value)} autoFocus />
        </div>
        <div className="field">
          <label>{mode === "pin" ? "PIN" : "Password"}</label>
          <input className="input" type={mode === "pin" ? "password" : "password"} value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={mode === "pin" ? "4-digit PIN" : "Password"} />
        </div>
        <button className="btn primary block" style={{ marginTop: 20, padding: 12 }} disabled={busy}>{busy ? "Signing in…" : "Sign in to POS"}</button>
        <div className="login-foot">
          Demo: cashier / PIN 1234 · owner / Admin@123<br />
          Change these credentials in Staff &amp; Permissions after first login.
        </div>
      </form>
    </div>
  );
}
