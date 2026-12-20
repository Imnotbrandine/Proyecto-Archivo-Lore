/* =====================================================================
   2. ALMACENAMIENTO LOCAL: INDEXEDDB v3 MULTIPERFIL CON RESPALDO LS
   Mantiene los almacenes "state", "images" y "media".
   Cada perfil se guarda bajo su clave aislada "profile:<id>".
   ===================================================================== */
const DB_NAME = "archivo-lore-v1-idb";
const DB_VERSION = 3;
const STORE_NAME = "state";
const IMAGES_STORE_NAME = "images";
const MEDIA_STORE_NAME = "media";
const STATE_KEY = "main"; // Clave heredada de v.1.x–v.2.8 para migración automática
const PROFILES_REG_KEY = "profiles:registry";
const LS_FALLBACK_KEY = "archivo-lore-v1-fallback";

let storageMode = "idb";
let idbHandle = null;
let activeStorageProfileId = "default";

function setActiveStorageProfileId(id) {
  const clean = String(id || "default").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "") || "default";
  activeStorageProfileId = clean;
  return clean;
}

function getActiveStorageProfileId() {
  return activeStorageProfileId;
}

function profileStateKey(id) {
  const clean = String(id || activeStorageProfileId || "default").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "") || "default";
  return `profile:${clean}`;
}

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
  toastTimer = setTimeout(() => el.classList.remove("show"), 2800);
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

async function initStorage() {
  if (idbHandle && storageMode === "idb") return true;
  try {
    idbHandle = await openIDB();
    storageMode = "idb";
    return true;
  } catch (err) {
    storageMode = "ls";
    setStatus("Sin IndexedDB: modo respaldo ligero", true);
    return false;
  }
}

async function idbStateGet(key) {
  if (storageMode === "idb" && idbHandle) {
    return new Promise(resolve => {
      try {
        const tx = idbHandle.transaction(STORE_NAME, "readonly");
        const req = tx.objectStore(STORE_NAME).get(key);
        req.onsuccess = () => resolve(req.result !== undefined ? req.result : null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }
  try {
    const lsKey = key === STATE_KEY ? LS_FALLBACK_KEY : `${LS_FALLBACK_KEY}:${key}`;
    const raw = localStorage.getItem(lsKey);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

async function idbStatePut(key, value) {
  if (storageMode === "idb" && idbHandle) {
    return new Promise((resolve, reject) => {
      try {
        const tx = idbHandle.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).put(value, key);
        tx.oncomplete = resolve;
        tx.onerror = () => reject(tx.error);
      } catch (e) {
        reject(e);
      }
    });
  }
  const lsKey = key === STATE_KEY ? LS_FALLBACK_KEY : `${LS_FALLBACK_KEY}:${key}`;
  localStorage.setItem(lsKey, JSON.stringify(value));
}

async function idbStateDelete(key) {
  if (storageMode === "idb" && idbHandle) {
    return new Promise(resolve => {
      try {
        const tx = idbHandle.transaction(STORE_NAME, "readwrite");
        tx.objectStore(STORE_NAME).delete(key);
        tx.oncomplete = resolve;
        tx.onerror = () => resolve();
      } catch (e) {
        resolve();
      }
    });
  }
  try {
    localStorage.removeItem(`${LS_FALLBACK_KEY}:${key}`);
  } catch (e) {}
}

async function loadState(profileId = activeStorageProfileId) {
  await initStorage();
  const data = await idbStateGet(profileStateKey(profileId));
  return data || null;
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
    if (db && typeof db === "object") {
      db.updatedAt = Date.now();
    }
    const pid = activeStorageProfileId;
    await idbStatePut(profileStateKey(pid), db);
    if (typeof ProfileStore !== "undefined" && typeof ProfileStore.onLocalPersisted === "function") {
      ProfileStore.onLocalPersisted(pid, db);
    } else {
      setStatus(`Guardado [${pid}]`);
    }
  } catch (err) {
    if (err && (err.name === "QuotaExceededError" || err.code === 22 || err.code === 1014)) {
      setStatus("Sin espacio local: vincula el repo o exporta una copia", true);
    } else {
      setStatus("Error al guardar: exporta tu copia", true);
    }
  }
}
