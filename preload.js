/* =====================================================================
   ARCHIVO — Script preload seguro de Electron [T-005]
   Expone únicamente metadatos de solo lectura; no expone Node ni IPC.
   ===================================================================== */
const { contextBridge } = require("electron");

contextBridge.exposeInMainWorld("archivoDesktop", Object.freeze({
  isElectron: true,
  platform: process.platform,
  versions: Object.freeze({
    electron: process.versions.electron || "",
    chrome: process.versions.chrome || "",
    node: process.versions.node || ""
  })
}));
