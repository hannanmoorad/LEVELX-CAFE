const { app, BrowserWindow, ipcMain, net, safeStorage, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");

const userData = () => app.getPath("userData");
const tokenPath = () => path.join(userData(), "session.bin");
const configPath = () => path.join(userData(), "config.json");

function readConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), "utf8"));
  } catch {
    return { apiBase: "", printer: { width: 80, deviceName: "" } };
  }
}
function writeConfig(config) {
  fs.mkdirSync(userData(), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(config, null, 2));
}
function readToken() {
  try {
    const raw = fs.readFileSync(tokenPath());
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(raw) : raw.toString("utf8");
  } catch {
    return "";
  }
}
function writeToken(token) {
  fs.mkdirSync(userData(), { recursive: true });
  const data = token && safeStorage.isEncryptionAvailable() ? safeStorage.encryptString(token) : Buffer.from(token || "");
  fs.writeFileSync(tokenPath(), data);
}

let win;

function createWindow() {
  win = new BrowserWindow({
    width: 1500,
    height: 940,
    minWidth: 1120,
    minHeight: 700,
    backgroundColor: "#0a0c12",
    title: "LEVELX CAFE POS",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });
  const devUrl = process.env.LEVELX_DEV_URL || "http://127.0.0.1:5173";
  if (process.env.NODE_ENV === "development" || !app.isPackaged) {
    win.loadURL(devUrl).catch(() => win.loadFile(path.join(__dirname, "../dist/index.html")));
    win.webContents.openDevTools({ mode: "detach" });
  } else {
    win.loadFile(path.join(__dirname, "../dist/index.html"));
  }
  win.webContents.setWindowOpenHandler(({ url }) => {
    shell.openExternal(url);
    return { action: "deny" };
  });
}

app.whenReady().then(() => {
  createWindow();
  app.on("activate", () => { if (BrowserWindow.getAllWindows().length === 0) createWindow(); });
});
app.on("window-all-closed", () => { if (process.platform !== "darwin") app.quit(); });

ipcMain.handle("config:get", () => readConfig());
ipcMain.handle("config:set", (_e, patch) => {
  const next = { ...readConfig(), ...patch };
  writeConfig(next);
  return next;
});

ipcMain.handle("token:get", () => readToken());
ipcMain.handle("token:set", (_e, token) => { writeToken(token); return true; });
ipcMain.handle("token:clear", () => { writeToken(""); return true; });

ipcMain.handle("api:request", async (_e, { path: apiPath, method = "GET", body }) => {
  const config = readConfig();
  const base = config.apiBase || process.env.LEVELX_API_URL || "http://127.0.0.1:8787";
  const token = readToken();
  const headers = { "Content-Type": "application/json", Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await net.fetch(`${base.replace(/\/$/, "")}${apiPath}`, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const text = await res.text();
    let data;
    try { data = text ? JSON.parse(text) : {}; } catch { data = { raw: text }; }
    return { status: res.status, data };
  } catch (error) {
    return { status: 0, data: { error: { code: "OFFLINE", message: String(error && error.message || error) } } };
  }
});

ipcMain.handle("print:receipt", async (_e, { html, width = 80, savePdf }) => {
  const printWindow = new BrowserWindow({ show: false, width: 400, height: 900, webPreferences: { contextIsolation: true } });
  await printWindow.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(html)}`);
  const cssWidth = width === 58 ? "58mm" : "80mm";
  if (savePdf) {
    const result = await printWindow.webContents.printToPDF({ printBackground: true, pageWidth: cssWidth, pageHeight: "200mm", marginsType: 1 });
    const { canceled, filePath } = await require("electron").dialog.showSaveDialog({
      title: "Save receipt PDF",
      defaultPath: path.join(app.getPath("documents"), "levelx-receipt.pdf"),
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    });
    if (!canceled && filePath) fs.writeFileSync(filePath, result);
    printWindow.destroy();
    return { ok: !canceled, path: filePath };
  }
  return await new Promise((resolve) => {
    printWindow.webContents.print({ silent: false, printBackground: true, deviceName: readConfig().printer?.deviceName || undefined }, (success, reason) => {
      printWindow.destroy();
      resolve({ ok: success, reason });
    });
  });
});
