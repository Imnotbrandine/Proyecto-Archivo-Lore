/* =====================================================================
   ARCHIVO — Proceso principal de Electron [T-005]
   Ejecución 100 % local y privada: abre index.html en ventana propia,
   sin dependencias de red, y permite la vista previa de Códice PDF.
   ===================================================================== */
const path = require("path");
const { pathToFileURL } = require("url");
const { app, BrowserWindow } = require("electron");

const INDEX_PATH = path.join(__dirname, "index.html");
const INDEX_URL = pathToFileURL(INDEX_PATH).href;

/**
 * Permite únicamente el archivo local index.html [con posibles parámetros ?profile=... o #hash].
 */
function isLocalIndexUrl(targetUrl) {
  if (!targetUrl) return false;
  const base = targetUrl.split(/[?#]/)[0];
  return base === INDEX_URL;
}

/**
 * Crea la ventana principal de Archivo con aislamiento estricto de seguridad.
 */
function createMainWindow() {
  const win = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 960,
    minHeight: 600,
    title: "Archivo — Lore Sci-Fi",
    backgroundColor: "#14110f",
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true
    }
  });

  // Permite la ventana hija en blanco que usa js/pdf-export.js para «Imprimir / Guardar PDF».
  // Bloquea cualquier otra ventana o URL externa para mantener la app 100 % local.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (!url || url === "about:blank") {
      return {
        action: "allow",
        overrideBrowserWindowOptions: {
          width: 1024,
          height: 768,
          minWidth: 640,
          minHeight: 480,
          title: "Archivo — Vista previa de Códice PDF",
          backgroundColor: "#14110f",
          autoHideMenuBar: true,
          webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true
          }
        }
      };
    }
    return { action: "deny" };
  });

  // Evita que la ventana principal navegue fuera de index.html.
  win.webContents.on("will-navigate", (event, targetUrl) => {
    if (!isLocalIndexUrl(targetUrl)) {
      event.preventDefault();
    }
  });

  win.loadFile(INDEX_PATH);
  return win;
}

app.whenReady().then(() => {
  createMainWindow();

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") {
    app.quit();
  }
});
