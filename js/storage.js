/* =====================================================================
   2. ALMACENAMIENTO LOCAL: INDEXEDDB v2 CON RESPALDO EN LOCALSTORAGE
   Mantiene el almacén "state" previo y añade "images" para binarios.
   ===================================================================== */
const DB_NAME = "archivo-lore-v1-idb";
const DB_VERSION = 3;
const STORE_NAME = "state";
const IMAGES_STORE_NAME = "images";
const MEDIA_STORE_NAME = "media";
const STATE_KEY = "main";
const LS_FALLBACK_KEY = "archivo-lore-v1-fallback";

let storageMode = "idb";
let idbHandle = null;

function setStatus(text, saving = false) {
  const el = document.querySelector("#status");
  const tx = document.querySelector("#status-txt");
  if (!el || !tx) return;
  el.classList.toggle("saving", saving);
  tx.textContent = text;
}

let toastTimer = null;
function showToast(text) {
  const el = document.querySelector("#toast");
  if (!el) return;
  el.textContent = text;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2600);
}

function openIDB() {
  return new Promise((resolve, reject) => {
    if (!("indexedDB" in window)) return reject(new Error("Sin IndexedDB"));
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const database = req.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) {
        database.createObjectStore(STORE_NAME);
      }
      if (!database.objectStoreNames.contains(IMAGES_STORE_NAME)) {
        database.createObjectStore(IMAGES_STORE_NAME, { keyPath: "id" });
      }
      if (!database.objectStoreNames.contains(MEDIA_STORE_NAME)) {
        database.createObjectStore(MEDIA_STORE_NAME, { keyPath: "id" });
      }
    };
    req.onblocked = () => {
      setStatus("Cierra otras pestañas de Archivo para actualizar", true);
      showToast("Cierra otras pestañas de Archivo para actualizar el almacén");
    };
    req.onsuccess = () => {
      const dbInst = req.result;
      dbInst.onversionchange = () => { dbInst.close(); };
      resolve(dbInst);
    };
    req.onerror = () => reject(req.error || new Error("Error abriendo IndexedDB"));
  });
}

async function loadState() {
  try {
    idbHandle = await openIDB();
    const data = await new Promise((resolve, reject) => {
      const tx = idbHandle.transaction(STORE_NAME, "readonly");
      const req = tx.objectStore(STORE_NAME).get(STATE_KEY);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
    storageMode = "idb";
    setStatus("Guardado local listo [IndexedDB]");
    return data || emptyDB();
  } catch (err) {
    storageMode = "ls";
    try {
      const raw = localStorage.getItem(LS_FALLBACK_KEY);
      setStatus("Sin IndexedDB no se pueden guardar imágenes", true);
      showToast("Sin IndexedDB no se pueden guardar imágenes");
      return raw ? JSON.parse(raw) : emptyDB();
    } catch (e) {
      setStatus("Sin almacenamiento persistente", true);
      return emptyDB();
    }
  }
}

let saveTimer = null;
function scheduleSave(immediate = false) {
  setStatus("Guardando…", true);
  clearTimeout(saveTimer);
  if (immediate) return persistNow();
  saveTimer = setTimeout(persistNow, 180);
}

async function persistNow() {
  try {
    if (storageMode === "idb" && idbHandle) {
      await new Promise((resolve, reject) => {
        const tx = idbHandle.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(db, STATE_KEY);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      });
      setStatus("Guardado en este equipo");
    } else {
      localStorage.setItem(LS_FALLBACK_KEY, JSON.stringify(db));
      setStatus("Sin IndexedDB no se pueden guardar imágenes", true);
    }
  } catch (err) {
    if (err && (err.name === "QuotaExceededError" || err.code === 22 || err.code === 1014)) {
      setStatus("Sin espacio para imágenes: exporta una copia y libera espacio", true);
    } else {
      setStatus("Error al guardar: exporta tu copia", true);
    }
  }
}
