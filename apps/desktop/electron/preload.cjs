const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("levelx", {
  api: (request) => ipcRenderer.invoke("api:request", request),
  token: {
    get: () => ipcRenderer.invoke("token:get"),
    set: (token) => ipcRenderer.invoke("token:set", token),
    clear: () => ipcRenderer.invoke("token:clear"),
  },
  config: {
    get: () => ipcRenderer.invoke("config:get"),
    set: (patch) => ipcRenderer.invoke("config:set", patch),
  },
  printReceipt: (payload) => ipcRenderer.invoke("print:receipt", payload),
});
