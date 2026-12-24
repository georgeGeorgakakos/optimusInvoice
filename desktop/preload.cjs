const { contextBridge, ipcRenderer } = require("electron");
contextBridge.exposeInMainWorld("optimusDesktop", {
    pickModel: () => ipcRenderer.invoke("pick-model"),
    openModels: () => ipcRenderer.invoke("open-models"),
});
