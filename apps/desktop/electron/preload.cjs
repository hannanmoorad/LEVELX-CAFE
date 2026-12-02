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
  printer: {
    list: () => ipcRenderer.invoke("printer:list"),
  },
  printReceipt: (payload) => ipcRenderer.invoke("print:receipt", payload),
  printDocument: (payload) => ipcRenderer.invoke("print:document", payload),
});
