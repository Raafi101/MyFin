const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("portfolioApp", {
  loadData: () => ipcRenderer.invoke("data:load"),
  saveData: (data) => ipcRenderer.invoke("data:save", data),
  resetDemo: () => ipcRenderer.invoke("data:resetDemo"),
  dataPath: () => ipcRenderer.invoke("system:dataPath"),
  openExternal: (url) => ipcRenderer.invoke("system:openExternal", url),
  plaidCreateLinkToken: (payload) => ipcRenderer.invoke("plaid:createLinkToken", payload),
  plaidExchangePublicToken: (payload) => ipcRenderer.invoke("plaid:exchangePublicToken", payload),
  plaidStartExternalLink: (payload) => ipcRenderer.invoke("plaid:startExternalLink", payload),
  plaidSync: () => ipcRenderer.invoke("plaid:sync"),
  marketHistory: (payload) => ipcRenderer.invoke("market:history", payload)
});
