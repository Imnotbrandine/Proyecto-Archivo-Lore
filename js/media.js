/* =====================================================================
   2C. GESTIÓN MULTIMEDIA EN CARPETA media/ Y VISOR 3D WEBGL 2 [v.2.8]
   Soporta estructura de repositorio Git:
     media/images/   [JPG, PNG, WebP, GIF]
     media/videos/   [MP4, WebM, OGV, MOV]
     media/audio/    [MP3, WAV, OGG, M4A, FLAC]
     media/models/   [GLB, OBJ]
   Funciona tanto con rutas relativas directas [file://, localhost, GitHub Pages]
   como vinculando la carpeta local media/ [File System Access API] o con
   respaldo en IndexedDB v3 [almacén "media"].
   ===================================================================== */
(() => {
  const MEDIA_ID_RE = /^media:([0-9a-f]{16,64})$/i;
  const MEDIA_PATH_RE = /^(?:media\/|profiles\/[a-z0-9_-]+\/media\/)[a-z0-9._\-\/ ]+$/i;

  const KIND_INFO = {
    image:   { subdir: "images", label: "Imágenes",   exts: new Set(["jpg", "jpeg", "png", "webp", "gif"]), accept: "image/jpeg,image/png,image/webp,image/gif" },
    video:   { subdir: "videos", label: "Vídeos",     exts: new Set(["mp4", "webm", "ogv", "ogg", "mov"]),  accept: "video/mp4,video/webm,video/ogg,.mov" },
    audio:   { subdir: "audio",  label: "Audio",      exts: new Set(["mp3", "wav", "ogg", "m4a", "flac", "aac", "opus"]), accept: "audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/flac,.m4a,.mp3,.wav,.ogg" },
    model3d: { subdir: "models", label: "Modelos 3D", exts: new Set(["glb", "obj"]), accept: ".glb,.obj,model/gltf-binary" }
  };

  const MAX_URL_CACHE = 200;
  const urlCache = new Map();       // ref -> objectURL
  const activeViewers = new Set();  // disposers de visores 3D montados

  // Estado de carpeta vinculada [File System Access API]
  let projectRootHandle = null;     // raíz Proyecto-Archivo-Lore/
  let mediaDirHandle = null;        // handle de profiles/<id>/media/ [o media/ directa]
  let activeMediaProfileId = "default";
  let connectedLabel = "";
  const catalog = new Map();        // "media/images/foo.webp" -> { path, name, kind, ext, size, handle }

  function resolveRelativeDiskPath(cleanPath) {
    if (!cleanPath) return "";
    if (cleanPath.startsWith("profiles/")) return cleanPath;
    return `profiles/${activeMediaProfileId}/${cleanPath}`;
  }

  /* ---------- Utilidades de rutas, MIME y hash ---------- */
  function cleanMediaPath(val) {
    if (typeof val !== "string") return "";
    let s = val.trim().replace(/\\/g, "/").replace(/^\.\//, "");
    if (!s || s.includes("..") || s.includes("\0") || /[<>:"|?*]/.test(s)) return "";
    if (!MEDIA_PATH_RE.test(s)) return "";
    if (/\.svg$/i.test(s)) return "";
    return s;
  }

  function isMediaPath(val) {
    return Boolean(cleanMediaPath(val));
  }

  function extractMediaId(val) {
    if (typeof val !== "string") return null;
    const m = MEDIA_ID_RE.exec(val.trim());
    return m ? m[1].toLowerCase() : null;
  }

  function extOf(nameOrPath) {
    const clean = String(nameOrPath || "").split("?")[0].split("#")[0];
    const dot = clean.lastIndexOf(".");
    return dot >= 0 ? clean.slice(dot + 1).toLowerCase() : "";
  }

  function kindFromPath(pathOrName) {
    const ext = extOf(pathOrName);
    if (KIND_INFO.image.exts.has(ext)) return "image";
    if (KIND_INFO.video.exts.has(ext)) return "video";
    if (KIND_INFO.audio.exts.has(ext)) return "audio";
    if (KIND_INFO.model3d.exts.has(ext)) return "model3d";
    const norm = String(pathOrName || "").replace(/\\/g, "/").toLowerCase();
    if (norm.startsWith("media/videos/")) return "video";
    if (norm.startsWith("media/audio/")) return "audio";
    if (norm.startsWith("media/models/")) return "model3d";
    if (norm.startsWith("media/images/")) return "image";
    return "";
  }

  function mimeFromExt(ext) {
    const e = String(ext || "").toLowerCase();
    const map = {
      jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp", gif: "image/gif",
      mp4: "video/mp4", webm: "video/webm", ogv: "video/ogg", mov: "video/quicktime",
      mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4", flac: "audio/flac", aac: "audio/aac", opus: "audio/opus",
      glb: "model/gltf-binary", obj: "text/plain"
    };
    return map[e] || "application/octet-stream";
  }

  function slugifyBaseName(filename) {
    const raw = String(filename || "archivo").replace(/\.[^.]+$/, "");
    const folded = raw.normalize("NFD").replace(/\p{Diacritic}/gu, "");
    const clean = folded.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40);
    return clean || "archivo";
  }

  function cyrb53Hex(bytes, seed = 0) {
    let h1 = 0xdeadbeef ^ seed;
    let h2 = 0x41c6ce57 ^ seed;
    for (let i = 0; i < bytes.length; i++) {
      const ch = bytes[i];
      h1 = Math.imul(h1 ^ ch, 2654435761);
      h2 = Math.imul(h2 ^ ch, 1597334677);
    }
    h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
    h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
    return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16).padStart(14, "0");
  }

  async function hashArrayBuffer(ab) {
    if (window.crypto && crypto.subtle && typeof crypto.subtle.digest === "function") {
      try {
        const d = await crypto.subtle.digest("SHA-256", ab);
        const arr = new Uint8Array(d);
        let hex = "";
        for (let i = 0; i < 16; i++) hex += arr[i].toString(16).padStart(2, "0");
        return hex;
      } catch (e) {}
    }
    const bytes = new Uint8Array(ab);
    const lenHex = (bytes.length >>> 0).toString(16).padStart(8, "0");
    return (cyrb53Hex(bytes, 0) + cyrb53Hex(bytes, 1337) + lenHex).slice(0, 32);
  }

  function cacheGet(key) {
    if (!urlCache.has(key)) return null;
    const u = urlCache.get(key);
    urlCache.delete(key);
    urlCache.set(key, u);
    return u;
  }

  function cacheSet(key, objUrl) {
    if (urlCache.has(key)) {
      const prev = urlCache.get(key);
      if (prev && prev !== objUrl) { try { URL.revokeObjectURL(prev); } catch (e) {} }
      urlCache.delete(key);
    } else if (urlCache.size >= MAX_URL_CACHE) {
      const oldest = urlCache.keys().next().value;
      const oldUrl = urlCache.get(oldest);
      urlCache.delete(oldest);
      try { URL.revokeObjectURL(oldUrl); } catch (e) {}
    }
    urlCache.set(key, objUrl);
    return objUrl;
  }

  function cacheEvict(key) {
    if (urlCache.has(key)) {
      try { URL.revokeObjectURL(urlCache.get(key)); } catch (e) {}
      urlCache.delete(key);
    }
  }

  /* ---------- Almacén IndexedDB "media" [respaldo para vídeo/audio/3D] ---------- */
  function ensureMediaIDB() {
    if (storageMode !== "idb" || !idbHandle || !idbHandle.objectStoreNames.contains(MEDIA_STORE_NAME)) {
      return null;
    }
    return idbHandle;
  }

  function idbMediaGet(id) {
    const h = ensureMediaIDB();
    if (!h || !id) return Promise.resolve(null);
    return new Promise(resolve => {
      try {
        const tx = h.transaction(MEDIA_STORE_NAME, "readonly");
        const req = tx.objectStore(MEDIA_STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  }

  function idbMediaPut(rec) {
    const h = ensureMediaIDB();
    if (!h) return Promise.reject(new Error("Sin IndexedDB no se puede guardar multimedia localmente"));
    return new Promise((resolve, reject) => {
      try {
        const tx = h.transaction(MEDIA_STORE_NAME, "readwrite");
        tx.objectStore(MEDIA_STORE_NAME).put(rec);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error || new Error("Error guardando archivo multimedia"));
      } catch (e) { reject(e); }
    });
  }

  function idbMediaDelete(id) {
    const h = ensureMediaIDB();
    if (!h || !id) return Promise.resolve();
    return new Promise(resolve => {
      try {
        const tx = h.transaction(MEDIA_STORE_NAME, "readwrite");
        tx.objectStore(MEDIA_STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) { resolve(); }
    });
  }

  function idbMediaAll() {
    const h = ensureMediaIDB();
    if (!h) return Promise.resolve([]);
    return new Promise(resolve => {
      try {
        const tx = h.transaction(MEDIA_STORE_NAME, "readonly");
        const req = tx.objectStore(MEDIA_STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (e) { resolve([]); }
    });
  }

  /* ---------- Integración con carpeta local media/ [File System Access API] ---------- */
  async function scanDirRecursive(dirHandle, prefix) {
    for await (const [name, handle] of dirHandle.entries()) {
      if (name.startsWith(".")) continue;
      const relPath = `${prefix}/${name}`;
      if (handle.kind === "directory") {
        await scanDirRecursive(handle, relPath);
      } else if (handle.kind === "file") {
        const kind = kindFromPath(relPath);
        if (!kind) continue;
        let size = 0;
        try { const f = await handle.getFile(); size = f.size || 0; } catch (e) {}
        catalog.set(relPath, {
          path: relPath,
          name,
          kind,
          ext: extOf(name),
          size,
          handle
        });
      }
    }
  }

  async function writeBlobToMediaSubdir(subdir, filename, blob) {
    if (!mediaDirHandle) throw new Error("Carpeta media/ no vinculada");
    const subHandle = await mediaDirHandle.getDirectoryHandle(subdir, { create: true });
    const fileHandle = await subHandle.getFileHandle(filename, { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(blob);
    await writable.close();
    const relPath = `media/${subdir}/${filename}`;
    catalog.set(relPath, {
      path: relPath,
      name: filename,
      kind: kindFromPath(relPath),
      ext: extOf(filename),
      size: blob.size || 0,
      handle: fileHandle
    });
    cacheEvict(relPath);
    return relPath;
  }

  async function optimizeImageForMediaFolder(file) {
    const ext = extOf(file.name);
    const ab = await file.arrayBuffer();
    const bytes = new Uint8Array(ab);
    const hash = await hashArrayBuffer(ab);
    const keepOrig = Boolean(db.settings?.keepOriginals);
    const isGif = ext === "gif" || file.type === "image/gif";

    if (keepOrig || isGif) {
      const safeExt = KIND_INFO.image.exts.has(ext) ? ext : "webp";
      return {
        blob: new Blob([ab], { type: file.type || mimeFromExt(safeExt) }),
        ext: safeExt,
        hash
      };
    }

    // Convierte a WebP eficiente respetando db.settings.mediumPx y transparencia
    try {
      const rawBlob = new Blob([ab], { type: file.type || mimeFromExt(ext) });
      let bmp = null;
      let imgEl = null;
      let w = 0, h = 0;
      if (typeof createImageBitmap === "function") {
        bmp = await createImageBitmap(rawBlob);
        w = bmp.width; h = bmp.height;
      } else {
        imgEl = await new Promise((resolve, reject) => {
          const u = URL.createObjectURL(rawBlob);
          const im = new Image();
          im.onload = () => { URL.revokeObjectURL(u); resolve(im); };
          im.onerror = () => { URL.revokeObjectURL(u); reject(new Error("No se pudo decodificar")); };
          im.src = u;
        });
        w = imgEl.naturalWidth || imgEl.width;
        h = imgEl.naturalHeight || imgEl.height;
      }
      const maxPx = Number(db.settings?.mediumPx || 1200);
      const scale = Math.min(1, maxPx / Math.max(1, w, h));
      const tw = Math.max(1, Math.round(w * scale));
      const th = Math.max(1, Math.round(h * scale));
      let outBlob = null;
      if (typeof OffscreenCanvas === "function") {
        const oc = new OffscreenCanvas(tw, th);
        const c = oc.getContext("2d");
        c.clearRect(0, 0, tw, th);
        c.drawImage(bmp || imgEl, 0, 0, tw, th);
        outBlob = await oc.convertToBlob({ type: "image/webp", quality: 0.84 });
      } else {
        const cv = document.createElement("canvas");
        cv.width = tw; cv.height = th;
        const c = cv.getContext("2d");
        c.clearRect(0, 0, tw, th);
        c.drawImage(bmp || imgEl, 0, 0, tw, th);
        outBlob = await new Promise(res => cv.toBlob(res, "image/webp", 0.84));
      }
      if (bmp) bmp.close();
      if (outBlob) return { blob: outBlob, ext: "webp", hash };
    } catch (e) {}

    const fallbackExt = KIND_INFO.image.exts.has(ext) ? ext : "png";
    return { blob: new Blob([ab], { type: file.type || mimeFromExt(fallbackExt) }), ext: fallbackExt, hash };
  }

  function visitAllMediaFields(targetDB, fn) {
    if (!targetDB || typeof targetDB !== "object") return;
    (targetDB.entries || []).forEach(entry => {
      if (entry && typeof entry.img === "string" && entry.img) {
        fn("image", entry.img, val => { entry.img = val; });
      }
      (entry?.contentBlocks || []).forEach(block => {
        if (!block) return;
        if (block.type === "image" && typeof block.src === "string" && block.src) {
          fn("image", block.src, val => { block.src = val; });
        } else if (block.type === "gallery" && Array.isArray(block.images)) {
          block.images.forEach(im => {
            if (im && typeof im.src === "string" && im.src) {
              fn("image", im.src, val => { im.src = val; });
            }
          });
        } else if ((block.type === "video" || block.type === "audio" || block.type === "model3d") && typeof block.src === "string" && block.src) {
          fn(block.type, block.src, val => { block.src = val; });
        }
      });
    });
    (targetDB.timelines || []).forEach(tl => {
      (tl?.events || []).forEach(ev => {
        if (ev && typeof ev.img === "string" && ev.img) {
          fn("image", ev.img, val => { ev.img = val; });
        }
      });
    });
    (targetDB.maps?.items || []).forEach(m => {
      if (m && typeof m.bgImg === "string" && m.bgImg) {
        fn("image", m.bgImg, val => { m.bgImg = val; });
      }
    });
  }

  /* ---------- API pública MediaStore ---------- */
  const MediaStore = {
    KIND_INFO,
    cleanMediaPath,
    isMediaPath,
    isMediaId: val => Boolean(extractMediaId(val)),
    kindFromPath,
    extOf,

    isFolderApiSupported() {
      return typeof window.showDirectoryPicker === "function";
    },

    isFolderConnected() {
      return Boolean(mediaDirHandle);
    },

    hasProjectRoot() {
      return Boolean(projectRootHandle);
    },

    getConnectedLabel() {
      return connectedLabel;
    },

    listCatalog(kind = "all") {
      const arr = Array.from(catalog.values());
      const filtered = kind === "all" ? arr : arr.filter(x => x.kind === kind);
      return filtered.sort((a, b) => a.path.localeCompare(b.path, "es"));
    },

    getActiveProfileId() {
      return activeMediaProfileId;
    },

    async setActiveProfile(profileId, rootHandle = undefined) {
      const cleanId = String(profileId || "default").trim().toLowerCase().replace(/[^a-z0-9_-]/g, "") || "default";
      activeMediaProfileId = cleanId;
      if (rootHandle !== undefined) projectRootHandle = rootHandle;
      // Limpia caché de objectURLs de rutas relativas del perfil anterior
      for (const k of Array.from(urlCache.keys())) {
        if (!k.startsWith("media:")) cacheEvict(k);
      }
      catalog.clear();
      if (projectRootHandle) {
        try {
          const profilesDir = await projectRootHandle.getDirectoryHandle("profiles", { create: true });
          const pDir = await profilesDir.getDirectoryHandle(cleanId, { create: true });
          mediaDirHandle = await pDir.getDirectoryHandle("media", { create: true });
          for (const sub of ["images", "videos", "audio", "models"]) {
            await mediaDirHandle.getDirectoryHandle(sub, { create: true });
          }
          connectedLabel = `${projectRootHandle.name}/profiles/${cleanId}/media/`;
          await MediaStore.rescanFolder();
        } catch (e) {
          mediaDirHandle = null;
        }
      }
      return catalog.size;
    },

    async connectFolder() {
      if (!MediaStore.isFolderApiSupported()) {
        showToast("Tu navegador no permite vincular carpetas; usa rutas media/ o abre en Chrome/Edge");
        return false;
      }
      try {
        const picked = await window.showDirectoryPicker({ mode: "readwrite" });
        let linkedLegacyMedia = false;
        if (picked.name.toLowerCase() === "media") {
          linkedLegacyMedia = true;
          projectRootHandle = null;
          mediaDirHandle = picked;
          connectedLabel = "media/ [legado]";
          for (const sub of ["images", "videos", "audio", "models"]) {
            await mediaDirHandle.getDirectoryHandle(sub, { create: true });
          }
          await MediaStore.rescanFolder();
        } else {
          projectRootHandle = picked;
          if (typeof ProfileStore !== "undefined" && typeof ProfileStore.attachRepoRootHandle === "function") {
            await ProfileStore.attachRepoRootHandle(picked, { silent: true });
          } else {
            await MediaStore.setActiveProfile(activeMediaProfileId, picked);
          }
        }
        if (linkedLegacyMedia) {
          showToast(`Aviso: media/ directa es legado [${catalog.size} archivo${catalog.size === 1 ? "" : "s"}]. Vincula la raíz del proyecto para usar profiles/<id>/media/`);
        } else {
          showToast(`Carpeta ${connectedLabel} vinculada [${catalog.size} archivo${catalog.size === 1 ? "" : "s"}]`);
        }
        return true;
      } catch (err) {
        if (err && err.name !== "AbortError") {
          showToast("No se pudo vincular la carpeta del repositorio");
        }
        return false;
      }
    },

    async rescanFolder() {
      if (!mediaDirHandle) return 0;
      catalog.clear();
      await scanDirRecursive(mediaDirHandle, "media");
      return catalog.size;
    },

    disconnectFolder(silent = false) {
      projectRootHandle = null;
      mediaDirHandle = null;
      connectedLabel = "";
      catalog.clear();
      for (const k of Array.from(urlCache.keys())) {
        if (!k.startsWith("media:")) cacheEvict(k);
      }
      if (!silent) showToast("Carpeta desvinculada");
    },

    async saveProjectJsonToRepo(targetDB) {
      if (!projectRootHandle) {
        showToast("Vincula la carpeta raíz del repositorio [Proyecto-Archivo-Lore] para guardar datos.json ahí");
        return false;
      }
      try {
        const fh = await projectRootHandle.getFileHandle("datos.json", { create: true });
        const w = await fh.createWritable();
        await w.write(JSON.stringify(targetDB, null, 2));
        await w.close();
        showToast("datos.json guardado en la raíz del repositorio [listo para commit]");
        return true;
      } catch (err) {
        showToast("Error guardando datos.json en la carpeta del repositorio");
        return false;
      }
    },

    async loadProjectJsonFromRepo() {
      if (!projectRootHandle) return null;
      try {
        const fh = await projectRootHandle.getFileHandle("datos.json");
        const f = await fh.getFile();
        return JSON.parse(await f.text());
      } catch (e) {
        return null;
      }
    },

    async putFile(file, expectedKind = "") {
      if (!file) throw new Error("Archivo vacío");
      const ext = extOf(file.name);
      if (ext === "svg" || file.type === "image/svg+xml") {
        throw new Error("No se admiten archivos SVG como multimedia");
      }
      const detectedKind = expectedKind || kindFromPath(file.name) ||
        (file.type.startsWith("image/") ? "image" :
         file.type.startsWith("video/") ? "video" :
         file.type.startsWith("audio/") ? "audio" : "");
      if (!detectedKind || !KIND_INFO[detectedKind]) {
        throw new Error(`Formato no compatible [${file.name || file.type}]`);
      }
      const info = KIND_INFO[detectedKind];
      if (ext && !info.exts.has(ext) && !(detectedKind === "image" && file.type.startsWith("image/"))) {
        throw new Error(`Extensión .${ext} no admitida para ${info.label.toLowerCase()}`);
      }

      // 1. Si la carpeta media/ está vinculada -> guarda directamente en disco en media/<subcarpeta>/
      if (mediaDirHandle) {
        if (detectedKind === "image") {
          const opt = await optimizeImageForMediaFolder(file);
          const slug = slugifyBaseName(file.name);
          const filename = `${slug}-${opt.hash.slice(0, 8)}.${opt.ext}`;
          return writeBlobToMediaSubdir(info.subdir, filename, opt.blob);
        }
        const ab = await file.arrayBuffer();
        const hash = await hashArrayBuffer(ab);
        const safeExt = ext || (detectedKind === "video" ? "mp4" : (detectedKind === "audio" ? "mp3" : "glb"));
        const slug = slugifyBaseName(file.name);
        const filename = `${slug}-${hash.slice(0, 8)}.${safeExt}`;
        const blob = new Blob([ab], { type: file.type || mimeFromExt(safeExt) });
        return writeBlobToMediaSubdir(info.subdir, filename, blob);
      }

      // 2. Sin carpeta vinculada: imágenes pasan por ImageStore [IndexedDB], otros pasan por almacén "media"
      if (detectedKind === "image") {
        return ImageStore.put(file);
      }
      const ab = await file.arrayBuffer();
      const id = await hashArrayBuffer(ab);
      const safeExt = ext || (detectedKind === "video" ? "mp4" : (detectedKind === "audio" ? "mp3" : "glb"));
      const blob = new Blob([ab], { type: file.type || mimeFromExt(safeExt) });
      const existing = await idbMediaGet(id);
      if (!existing) {
        await idbMediaPut({
          id,
          kind: detectedKind,
          name: file.name || `${detectedKind}.${safeExt}`,
          ext: safeExt,
          mime: blob.type,
          size: blob.size,
          created: Date.now(),
          blob
        });
      }
      return `media:${id}`;
    },

    async putManyImages(fileList) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!files.length) return { refs: [], failed: [] };
      if (!mediaDirHandle) return ImageStore.putMany(files);
      const refs = [];
      const failed = [];
      let done = 0;
      for (const f of files) {
        try {
          refs.push(await MediaStore.putFile(f, "image"));
        } catch (err) {
          failed.push({ name: f.name || "imagen", error: err?.message || "Error" });
        }
        done++;
        if (files.length > 1) showToast(`Guardando en media/images/ ${done}/${files.length}…`);
      }
      if (failed.length) {
        showToast(`No se pudieron procesar ${failed.length} archivo${failed.length === 1 ? "" : "s"}`);
      }
      return { refs, failed };
    },

    resolveUrlSync(ref) {
      if (!ref || typeof ref !== "string") return null;
      const p = cleanMediaPath(ref);
      if (p) {
        const cached = cacheGet(p);
        if (cached) return cached;
        if (mediaDirHandle && catalog.has(p)) return null;
        return resolveRelativeDiskPath(p);
      }
      const mid = extractMediaId(ref);
      if (mid) return cacheGet(`media:${mid}`);
      return ImageStore.urlSync(ref, "med");
    },

    async resolveUrl(ref, variant = "med") {
      if (!ref || typeof ref !== "string") return null;
      const p = cleanMediaPath(ref);
      if (p) {
        const cached = cacheGet(p);
        if (cached) return cached;
        if (mediaDirHandle) {
          const item = catalog.get(p);
          if (item?.handle) {
            try {
              const f = await item.handle.getFile();
              return cacheSet(p, URL.createObjectURL(f));
            } catch (e) {}
          }
        }
        return resolveRelativeDiskPath(p);
      }
      const mid = extractMediaId(ref);
      if (mid) {
        const k = `media:${mid}`;
        const cached = cacheGet(k);
        if (cached) return cached;
        const rec = await idbMediaGet(mid);
        if (!rec?.blob) return null;
        return cacheSet(k, URL.createObjectURL(rec.blob));
      }
      return ImageStore.url(ref, variant);
    },

    async getBlob(ref) {
      if (!ref || typeof ref !== "string") return null;
      const p = cleanMediaPath(ref);
      if (p) {
        if (mediaDirHandle && catalog.has(p)) {
          try { return await catalog.get(p).handle.getFile(); } catch (e) {}
        }
        const profileUrl = resolveRelativeDiskPath(p);
        try {
          const resp = await fetch(profileUrl);
          if (resp.ok) return await resp.blob();
        } catch (e) {}
        if (profileUrl !== p) {
          try {
            const respLegacy = await fetch(p);
            if (respLegacy.ok) return await respLegacy.blob();
          } catch (e) {}
        }
        return null;
      }
      const mid = extractMediaId(ref);
      if (mid) {
        const rec = await idbMediaGet(mid);
        return rec?.blob || null;
      }
      return ImageStore.getBlob(ref, "med");
    },

    async readArrayBuffer(ref) {
      const blob = await MediaStore.getBlob(ref);
      return blob ? blob.arrayBuffer() : null;
    },

    async getMediaMeta(ref) {
      const p = cleanMediaPath(ref);
      if (p) {
        const item = catalog.get(p);
        return {
          ref: p,
          name: p.split("/").pop(),
          kind: item?.kind || kindFromPath(p),
          size: item?.size || 0,
          source: "folder"
        };
      }
      const mid = extractMediaId(ref);
      if (mid) {
        const rec = await idbMediaGet(mid);
        if (!rec) return null;
        return { ref: `media:${mid}`, name: rec.name, kind: rec.kind, size: rec.size || rec.blob?.size || 0, source: "idb" };
      }
      return null;
    },

    async stats() {
      const recs = await idbMediaAll();
      let bytes = 0;
      const byKind = { video: 0, audio: 0, model3d: 0 };
      recs.forEach(r => {
        bytes += r.blob?.size || r.size || 0;
        if (byKind[r.kind] != null) byKind[r.kind]++;
      });
      return {
        idbCount: recs.length,
        idbBytes: bytes,
        byKind,
        catalogCount: catalog.size,
        connected: Boolean(mediaDirHandle)
      };
    },

    async gc(targetDB) {
      const usedIds = new Set();
      visitAllMediaFields(targetDB, (_, val) => {
        const mid = extractMediaId(val);
        if (mid) usedIds.add(mid);
      });
      const recs = await idbMediaAll();
      let removed = 0;
      let freedBytes = 0;
      for (const r of recs) {
        if (!usedIds.has(r.id)) {
          freedBytes += r.blob?.size || r.size || 0;
          cacheEvict(`media:${r.id}`);
          await idbMediaDelete(r.id);
          removed++;
        }
      }
      return { removed, freedBytes };
    },

    /* Migra todos los img:<id> y media:<id> de IndexedDB a archivos reales en la carpeta media/ vinculada */
    async migrateIdbToFolder(targetDB, onProgress) {
      if (!mediaDirHandle) throw new Error("Vincula primero la carpeta media/");
      const tasks = [];
      visitAllMediaFields(targetDB, (kind, val, setter) => {
        if (ImageStore.isRef(val) || extractMediaId(val)) {
          tasks.push({ kind, val, setter });
        }
      });
      if (!tasks.length) return { migrated: 0, failed: 0 };

      const convertedMap = new Map();
      let done = 0, migrated = 0, failed = 0;

      for (const t of tasks) {
        try {
          let nextPath = convertedMap.get(t.val);
          if (!nextPath) {
            if (ImageStore.isRef(t.val)) {
              const orig = await ImageStore.getBlob(t.val, "orig");
              const med = orig || await ImageStore.getBlob(t.val, "med");
              if (!med) throw new Error("Blob ausente");
              const ext = med.type === "image/gif" ? "gif" : (med.type === "image/png" ? "png" : (med.type === "image/jpeg" ? "jpg" : "webp"));
              const shortId = t.val.replace(/^img:/i, "").slice(0, 12);
              nextPath = await writeBlobToMediaSubdir("images", `img-${shortId}.${ext}`, med);
            } else {
              const mid = extractMediaId(t.val);
              const rec = await idbMediaGet(mid);
              if (!rec?.blob) throw new Error("Blob multimedia ausente");
              const info = KIND_INFO[rec.kind] || KIND_INFO.video;
              const slug = slugifyBaseName(rec.name || rec.kind);
              const ext = rec.ext || extOf(rec.name) || "bin";
              nextPath = await writeBlobToMediaSubdir(info.subdir, `${slug}-${mid.slice(0, 8)}.${ext}`, rec.blob);
            }
            convertedMap.set(t.val, nextPath);
          }
          t.setter(nextPath);
          migrated++;
        } catch (e) {
          failed++;
        }
        done++;
        if (typeof onProgress === "function") onProgress(done, tasks.length);
      }
      return { migrated, failed };
    },

    /* Empaquetado para ImageStore.exportZip */
    async collectZipEntries(targetDB) {
      const out = [];
      const seen = new Set();
      const tasks = [];
      visitAllMediaFields(targetDB, (kind, val) => {
        if (seen.has(val)) return;
        const mid = extractMediaId(val);
        const mp = cleanMediaPath(val);
        if (mid) {
          seen.add(val);
          tasks.push({ type: "idb", kind, id: mid, val });
        } else if (mp) {
          seen.add(val);
          tasks.push({ type: "path", kind, path: mp, val });
        }
      });

      for (const t of tasks) {
        if (t.type === "idb") {
          const rec = await idbMediaGet(t.id);
          if (!rec?.blob) continue;
          const info = KIND_INFO[rec.kind] || KIND_INFO.video;
          const ext = rec.ext || "bin";
          out.push({
            name: `media/${info.subdir}/${t.id}.${ext}`,
            data: new Uint8Array(await rec.blob.arrayBuffer()),
            kind: rec.kind,
            id: t.id
          });
        } else {
          const blob = await MediaStore.getBlob(t.path);
          if (!blob) continue;
          out.push({
            name: t.path,
            data: new Uint8Array(await blob.arrayBuffer()),
            kind: t.kind,
            id: ""
          });
        }
      }
      return out;
    },

    /* Importación desde ZIP de archivos media/<subcarpeta>/ */
    async importZipEntries(zipMap, normalizedDB) {
      for (const [name, bytes] of zipMap.entries()) {
        const m = /(?:^|\/)(media\/(images|videos|audio|models)\/.+)$/i.exec(name);
        if (!m) continue;
        const relPath = cleanMediaPath(m[1]);
        const subdir = m[2].toLowerCase();
        if (!relPath) continue;

        const ext = extOf(relPath);
        const blob = new Blob([bytes], { type: mimeFromExt(ext) });

        // Si el nombre es media/<subcarpeta>/<hash>.<ext> y se referencia como media:<hash>, restaurar en IDB
        const baseName = relPath.split("/").pop();
        const idMatch = /^([0-9a-f]{16,64})\.([a-z0-9]+)$/i.exec(baseName);
        if (idMatch && subdir !== "images" && ensureMediaIDB()) {
          const id = idMatch[1].toLowerCase();
          const kind = subdir === "videos" ? "video" : (subdir === "audio" ? "audio" : "model3d");
          const existing = await idbMediaGet(id);
          if (!existing) {
            await idbMediaPut({ id, kind, name: baseName, ext, mime: blob.type, size: blob.size, created: Date.now(), blob });
          }
          continue;
        }

        // Si tenemos carpeta media/ vinculada, escribir directamente en disco
        if (mediaDirHandle) {
          try {
            await writeBlobToMediaSubdir(subdir, baseName, blob);
          } catch (e) {}
        } else if (subdir === "images" && ImageStore.isAvailable()) {
          // Si no hay carpeta vinculada pero el ZIP trae media/images/..., cachear en memoria para esta sesión
          cacheSet(relPath, URL.createObjectURL(blob));
        } else {
          cacheSet(relPath, URL.createObjectURL(blob));
        }
      }
    }
  };

  /* =====================================================================
     VISOR 3D INTERACTIVO WEBGL 2 NATIVO [.OBJ y .GLB / glTF 2.0]
     Sin librerías externas. Órbita 360°, zoom, autorrotación y wireframe.
     ===================================================================== */
  function computeFlatNormals(positions) {
    const norms = new Float32Array(positions.length);
    for (let i = 0; i < positions.length; i += 9) {
      const ax = positions[i], ay = positions[i + 1], az = positions[i + 2];
      const bx = positions[i + 3], by = positions[i + 4], bz = positions[i + 5];
      const cx = positions[i + 6], cy = positions[i + 7], cz = positions[i + 8];
      const abx = bx - ax, aby = by - ay, abz = bz - az;
      const acx = cx - ax, acy = cy - ay, acz = cz - az;
      let nx = aby * acz - abz * acy;
      let ny = abz * acx - abx * acz;
      let nz = abx * acy - aby * acx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      norms[i] = norms[i + 3] = norms[i + 6] = nx;
      norms[i + 1] = norms[i + 4] = norms[i + 7] = ny;
      norms[i + 2] = norms[i + 5] = norms[i + 8] = nz;
    }
    return norms;
  }

  function normalizeMeshData(posList, normList, colList) {
    const count = posList.length / 3;
    if (count < 3) throw new Error("El modelo 3D no contiene geometría válida");
    let minX = Infinity, minY = Infinity, minZ = Infinity;
    let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
    for (let i = 0; i < posList.length; i += 3) {
      const x = posList[i], y = posList[i + 1], z = posList[i + 2];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const cx = (minX + maxX) * 0.5;
    const cy = (minY + maxY) * 0.5;
    const cz = (minZ + maxZ) * 0.5;
    const extent = Math.max(maxX - minX, maxY - minY, maxZ - minZ, 1e-4);
    const scale = 1.85 / extent;

    const positions = new Float32Array(posList.length);
    for (let i = 0; i < posList.length; i += 3) {
      positions[i] = (posList[i] - cx) * scale;
      positions[i + 1] = (posList[i + 1] - cy) * scale;
      positions[i + 2] = (posList[i + 2] - cz) * scale;
    }
    const normals = normList && normList.length === posList.length
      ? new Float32Array(normList)
      : computeFlatNormals(positions);
    const colors = colList && colList.length === posList.length
      ? new Float32Array(colList)
      : (() => {
          const c = new Float32Array(posList.length);
          for (let i = 0; i < c.length; i += 3) { c[i] = 0.84; c[i + 1] = 0.78; c[i + 2] = 0.68; }
          return c;
        })();
    return { positions, normals, colors, vertexCount: count };
  }

  function parseOBJ(text) {
    const verts = [];
    const vnorms = [];
    const posOut = [];
    const normOut = [];
    let hasAllNormals = true;

    const lines = text.split(/\r?\n/);
    for (const raw of lines) {
      const line = raw.trim();
      if (!line || line.startsWith("#")) continue;
      if (line.startsWith("v ")) {
        const p = line.split(/\s+/);
        verts.push(Number(p[1]) || 0, Number(p[2]) || 0, Number(p[3]) || 0);
      } else if (line.startsWith("vn ")) {
        const p = line.split(/\s+/);
        vnorms.push(Number(p[1]) || 0, Number(p[2]) || 0, Number(p[3]) || 0);
      } else if (line.startsWith("f ")) {
        const tokens = line.split(/\s+/).slice(1).filter(Boolean);
        if (tokens.length < 3) continue;
        const parsed = tokens.map(tok => {
          const parts = tok.split("/");
          let vi = parseInt(parts[0], 10);
          if (vi < 0) vi = (verts.length / 3) + vi;
          else vi -= 1;
          let ni = parts[2] ? parseInt(parts[2], 10) : NaN;
          if (Number.isFinite(ni)) {
            if (ni < 0) ni = (vnorms.length / 3) + ni;
            else ni -= 1;
          }
          return { vi, ni };
        });
        for (let k = 1; k < parsed.length - 1; k++) {
          const tri = [parsed[0], parsed[k], parsed[k + 1]];
          for (const v of tri) {
            const o = v.vi * 3;
            posOut.push(verts[o] || 0, verts[o + 1] || 0, verts[o + 2] || 0);
            if (Number.isFinite(v.ni) && v.ni * 3 + 2 < vnorms.length) {
              const no = v.ni * 3;
              normOut.push(vnorms[no], vnorms[no + 1], vnorms[no + 2]);
            } else {
              hasAllNormals = false;
              normOut.push(0, 1, 0);
            }
          }
        }
      }
    }
    return normalizeMeshData(posOut, hasAllNormals ? normOut : null, null);
  }

  function mat4Identity() {
    return [1,0,0,0, 0,1,0,0, 0,0,1,0, 0,0,0,1];
  }

  function mat4Mul(a, b) {
    const out = new Array(16).fill(0);
    for (let c = 0; c < 4; c++) {
      for (let r = 0; r < 4; r++) {
        out[c * 4 + r] =
          a[0 * 4 + r] * b[c * 4 + 0] +
          a[1 * 4 + r] * b[c * 4 + 1] +
          a[2 * 4 + r] * b[c * 4 + 2] +
          a[3 * 4 + r] * b[c * 4 + 3];
      }
    }
    return out;
  }

  function mat4FromTRS(t = [0,0,0], q = [0,0,0,1], s = [1,1,1]) {
    const [x, y, z, w] = q;
    const x2 = x + x, y2 = y + y, z2 = z + z;
    const xx = x * x2, xy = x * y2, xz = x * z2;
    const yy = y * y2, yz = y * z2, zz = z * z2;
    const wx = w * x2, wy = w * y2, wz = w * z2;
    const [sx, sy, sz] = s;
    return [
      (1 - (yy + zz)) * sx, (xy + wz) * sx, (xz - wy) * sx, 0,
      (xy - wz) * sy, (1 - (xx + zz)) * sy, (yz + wx) * sy, 0,
      (xz + wy) * sz, (yz - wx) * sz, (1 - (xx + yy)) * sz, 0,
      t[0], t[1], t[2], 1
    ];
  }

  function parseGLB(ab) {
    const dv = new DataView(ab);
    if (ab.byteLength < 20 || dv.getUint32(0, true) !== 0x46546c67) {
      throw new Error("El archivo no es un GLB válido [glTF 2.0 binario]");
    }
    const totalLen = dv.getUint32(8, true);
    let offset = 12;
    let gltf = null;
    let binBytes = null;

    while (offset + 8 <= Math.min(totalLen, ab.byteLength)) {
      const chunkLen = dv.getUint32(offset, true);
      const chunkType = dv.getUint32(offset + 4, true);
      const start = offset + 8;
      if (chunkType === 0x4e4f534a) { // JSON
        gltf = JSON.parse(new TextDecoder("utf-8").decode(new Uint8Array(ab, start, chunkLen)));
      } else if (chunkType === 0x004e4942) { // BIN
        binBytes = new Uint8Array(ab, start, chunkLen);
      }
      offset = start + chunkLen;
    }
    if (!gltf || !binBytes) throw new Error("GLB incompleto [falta bloque JSON o BIN]");

    const typeCounts = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
    const readAccessor = accIdx => {
      const acc = gltf.accessors?.[accIdx];
      if (!acc || acc.bufferView == null) return null;
      const bv = gltf.bufferViews[acc.bufferView];
      const baseOff = (bv.byteOffset || 0) + (acc.byteOffset || 0);
      const comps = typeCounts[acc.type] || 1;
      const ct = acc.componentType;
      const bpc = ct === 5120 || ct === 5121 ? 1 : (ct === 5122 || ct === 5123 ? 2 : 4);
      const stride = bv.byteStride || (comps * bpc);
      const view = new DataView(binBytes.buffer, binBytes.byteOffset, binBytes.byteLength);
      const out = new Float32Array(acc.count * comps);
      for (let i = 0; i < acc.count; i++) {
        const row = baseOff + i * stride;
        for (let c = 0; c < comps; c++) {
          const p = row + c * bpc;
          let val = 0;
          if (ct === 5126) val = view.getFloat32(p, true);
          else if (ct === 5123) val = view.getUint16(p, true);
          else if (ct === 5125) val = view.getUint32(p, true);
          else if (ct === 5121) val = view.getUint8(p);
          else if (ct === 5122) val = view.getInt16(p, true);
          else if (ct === 5120) val = view.getInt8(p);
          out[i * comps + c] = val;
        }
      }
      return out;
    };

    const posOut = [];
    const normOut = [];
    const colOut = [];
    let hasAllNormals = true;

    const pushMesh = (meshIdx, mat) => {
      const mesh = gltf.meshes?.[meshIdx];
      if (!mesh) return;
      for (const prim of (mesh.primitives || [])) {
        if (prim.mode != null && prim.mode !== 4) continue; // Solo triángulos
        const pos = readAccessor(prim.attributes?.POSITION);
        if (!pos) continue;
        const nrm = prim.attributes?.NORMAL != null ? readAccessor(prim.attributes.NORMAL) : null;
        if (!nrm) hasAllNormals = false;
        const indices = prim.indices != null ? readAccessor(prim.indices) : null;
        const matDef = prim.material != null ? gltf.materials?.[prim.material] : null;
        const baseCol = matDef?.pbrMetallicRoughness?.baseColorFactor || [0.84, 0.78, 0.68, 1];
        const count = indices ? indices.length : (pos.length / 3);

        for (let k = 0; k < count; k++) {
          const vi = indices ? indices[k] : k;
          const x = pos[vi * 3], y = pos[vi * 3 + 1], z = pos[vi * 3 + 2];
          posOut.push(
            mat[0] * x + mat[4] * y + mat[8] * z + mat[12],
            mat[1] * x + mat[5] * y + mat[9] * z + mat[13],
            mat[2] * x + mat[6] * y + mat[10] * z + mat[14]
          );
          if (nrm) {
            const nx = nrm[vi * 3], ny = nrm[vi * 3 + 1], nz = nrm[vi * 3 + 2];
            let rx = mat[0] * nx + mat[4] * ny + mat[8] * nz;
            let ry = mat[1] * nx + mat[5] * ny + mat[9] * nz;
            let rz = mat[2] * nx + mat[6] * ny + mat[10] * nz;
            const nl = Math.hypot(rx, ry, rz) || 1;
            normOut.push(rx / nl, ry / nl, rz / nl);
          } else {
            normOut.push(0, 1, 0);
          }
          colOut.push(baseCol[0], baseCol[1], baseCol[2]);
        }
      }
    };

    const walkNode = (nodeIdx, parentMat) => {
      const node = gltf.nodes?.[nodeIdx];
      if (!node) return;
      const local = Array.isArray(node.matrix) && node.matrix.length === 16
        ? node.matrix
        : mat4FromTRS(node.translation, node.rotation, node.scale);
      const world = mat4Mul(parentMat, local);
      if (node.mesh != null) pushMesh(node.mesh, world);
      (node.children || []).forEach(ch => walkNode(ch, world));
    };

    const scene = gltf.scenes?.[gltf.scene ?? 0];
    if (scene && Array.isArray(scene.nodes) && scene.nodes.length) {
      scene.nodes.forEach(n => walkNode(n, mat4Identity()));
    } else if (Array.isArray(gltf.meshes)) {
      gltf.meshes.forEach((_, idx) => pushMesh(idx, mat4Identity()));
    }

    return normalizeMeshData(posOut, hasAllNormals ? normOut : null, colOut);
  }

  const MODEL_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNorm;
layout(location = 2) in vec3 aCol;

uniform float uAspect;
uniform float uYaw;
uniform float uPitch;
uniform float uDist;

out vec3 vNorm;
out vec3 vCol;
out vec3 vViewPos;

void main() {
  float cy = cos(uYaw), sy = sin(uYaw);
  vec3 p1 = vec3(aPos.x * cy + aPos.z * sy, aPos.y, -aPos.x * sy + aPos.z * cy);
  vec3 n1 = vec3(aNorm.x * cy + aNorm.z * sy, aNorm.y, -aNorm.x * sy + aNorm.z * cy);

  float cp = cos(uPitch), sp = sin(uPitch);
  vec3 p2 = vec3(p1.x, p1.y * cp - p1.z * sp, p1.y * sp + p1.z * cp);
  vec3 n2 = vec3(n1.x, n1.y * cp - n1.z * sp, n1.y * sp + n1.z * cp);

  vec3 viewP = vec3(p2.x, p2.y, p2.z - uDist);
  float f = 2.15;
  float near = 0.1;
  float far = 25.0;
  float zNdc = (-(far + near) * viewP.z - 2.0 * far * near) / (far - near);
  gl_Position = vec4((viewP.x * f) / max(0.2, uAspect), viewP.y * f, zNdc, -viewP.z);

  vNorm = normalize(n2);
  vCol = aCol;
  vViewPos = viewP;
}
`;

  const MODEL_FS = `#version 300 es
precision highp float;
in vec3 vNorm;
in vec3 vCol;
in vec3 vViewPos;

uniform vec3 uRimCol;
uniform float uWire;
out vec4 fragColor;

void main() {
  vec3 N = normalize(vNorm);
  if (!gl_FrontFacing) N = -N;
  vec3 V = normalize(-vViewPos);
  vec3 L1 = normalize(vec3(0.65, 0.78, 0.72));
  vec3 L2 = normalize(vec3(-0.75, -0.25, 0.45));
  float diff1 = max(0.0, dot(N, L1));
  float diff2 = max(0.0, dot(N, L2)) * 0.32;
  vec3 H = normalize(L1 + V);
  float spec = pow(max(0.0, dot(N, H)), 38.0) * 0.28;
  float rim = pow(1.0 - max(0.0, dot(N, V)), 3.0) * 0.45;
  vec3 lit = vCol * (0.18 + diff1 * 0.86 + diff2) + vec3(1.0, 0.96, 0.90) * spec + uRimCol * rim;
  if (uWire > 0.5) lit = mix(lit, uRimCol, 0.75);
  fragColor = vec4(lit, 1.0);
}
`;

  async function mountModel3DViewer(host, ref) {
    if (!host || !ref || host.dataset.modelMounted === "1") return;
    host.dataset.modelMounted = "1";
    const statusEl = host.querySelector(".model3d-status");
    const canvas = host.querySelector(".model3d-canvas");
    if (!canvas) return;

    const showErr = msg => {
      if (statusEl) {
        statusEl.hidden = false;
        statusEl.innerHTML = `<span>${esc(msg)}</span>${MediaStore.isFolderApiSupported() && !MediaStore.isFolderConnected() ? '<button type="button" class="ghost model3d-link-btn">Vincular media/</button>' : ""}`;
        statusEl.querySelector(".model3d-link-btn")?.addEventListener("click", async () => {
          if (await MediaStore.connectFolder()) {
            host.dataset.modelMounted = "0";
            mountModel3DViewer(host, ref);
          }
        });
      }
    };

    try {
      const ab = await MediaStore.readArrayBuffer(ref);
      if (!ab) {
        showErr("No se pudo leer el modelo 3D [en file:// vincula la carpeta media/ o abre en localhost]");
        return;
      }
      const ext = extOf(ref);
      const isGlbMagic = ab.byteLength >= 4 && new DataView(ab).getUint32(0, true) === 0x46546c67;
      const mesh = (ext === "glb" || isGlbMagic)
        ? parseGLB(ab)
        : parseOBJ(new TextDecoder("utf-8").decode(new Uint8Array(ab)));

      const gl = canvas.getContext("webgl2", { antialias: true, alpha: true });
      if (!gl) { showErr("WebGL 2 no disponible para el visor 3D"); return; }

      const compile = (type, src) => {
        const sh = gl.createShader(type);
        gl.shaderSource(sh, src);
        gl.compileShader(sh);
        if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
        return sh;
      };
      const prog = gl.createProgram();
      const vs = compile(gl.VERTEX_SHADER, MODEL_VS);
      const fs = compile(gl.FRAGMENT_SHADER, MODEL_FS);
      gl.attachShader(prog, vs);
      gl.attachShader(prog, fs);
      gl.linkProgram(prog);
      gl.deleteShader(vs);
      gl.deleteShader(fs);

      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      const bindBuf = (loc, data) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, 3, gl.FLOAT, false, 0, 0);
        return b;
      };
      const bPos = bindBuf(0, mesh.positions);
      const bNrm = bindBuf(1, mesh.normals);
      const bCol = bindBuf(2, mesh.colors);
      gl.bindVertexArray(null);

      const uAspect = gl.getUniformLocation(prog, "uAspect");
      const uYaw = gl.getUniformLocation(prog, "uYaw");
      const uPitch = gl.getUniformLocation(prog, "uPitch");
      const uDist = gl.getUniformLocation(prog, "uDist");
      const uRimCol = gl.getUniformLocation(prog, "uRimCol");
      const uWire = gl.getUniformLocation(prog, "uWire");

      let yaw = 0.6, pitch = 0.28, dist = 3.2;
      let autoRotate = true;
      let wireframe = false;
      let drag = null;
      let raf = 0;

      if (statusEl) statusEl.hidden = true;

      const draw = () => {
        raf = 0;
        if (!canvas.isConnected) { cleanup(); return; }
        const rect = canvas.getBoundingClientRect();
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const pw = Math.max(1, Math.round(rect.width * dpr));
        const ph = Math.max(1, Math.round(rect.height * dpr));
        if (canvas.width !== pw || canvas.height !== ph) {
          canvas.width = pw;
          canvas.height = ph;
        }
        if (autoRotate && !drag) yaw += 0.008;

        gl.viewport(0, 0, pw, ph);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(prog);
        gl.uniform1f(uAspect, pw / Math.max(1, ph));
        gl.uniform1f(uYaw, yaw);
        gl.uniform1f(uPitch, pitch);
        gl.uniform1f(uDist, dist);
        const rim = isEditorialTheme() ? [0.88, 0.74, 0.44] : [0.54, 0.46, 0.96];
        gl.uniform3f(uRimCol, rim[0], rim[1], rim[2]);
        gl.uniform1f(uWire, wireframe ? 1.0 : 0.0);

        gl.bindVertexArray(vao);
        gl.drawArrays(wireframe ? gl.LINES : gl.TRIANGLES, 0, mesh.vertexCount);
        gl.bindVertexArray(null);

        if (autoRotate) raf = requestAnimationFrame(draw);
      };

      const kick = () => { if (!raf) raf = requestAnimationFrame(draw); };

      canvas.addEventListener("pointerdown", ev => {
        if (ev.button !== 0) return;
        ev.preventDefault();
        canvas.setPointerCapture?.(ev.pointerId);
        drag = { x: ev.clientX, y: ev.clientY, yaw, pitch, id: ev.pointerId };
      });
      canvas.addEventListener("pointermove", ev => {
        if (!drag || drag.id !== ev.pointerId) return;
        yaw = drag.yaw + (ev.clientX - drag.x) * 0.01;
        pitch = Math.max(-1.45, Math.min(1.45, drag.pitch + (ev.clientY - drag.y) * 0.01));
        kick();
      });
      const endDrag = ev => { if (drag && (ev.pointerId === undefined || drag.id === ev.pointerId)) drag = null; };
      canvas.addEventListener("pointerup", endDrag);
      canvas.addEventListener("pointercancel", endDrag);
      canvas.addEventListener("wheel", ev => {
        ev.preventDefault();
        dist = Math.max(1.35, Math.min(9.0, dist * (ev.deltaY > 0 ? 1.1 : 0.91)));
        kick();
      }, { passive: false });

      const btnRot = host.querySelector('[data-m3d="rot"]');
      const btnWire = host.querySelector('[data-m3d="wire"]');
      const btnReset = host.querySelector('[data-m3d="reset"]');
      if (btnRot) btnRot.onclick = () => { autoRotate = !autoRotate; btnRot.classList.toggle("active", autoRotate); kick(); };
      if (btnWire) btnWire.onclick = () => { wireframe = !wireframe; btnWire.classList.toggle("active", wireframe); kick(); };
      if (btnReset) btnReset.onclick = () => { yaw = 0.6; pitch = 0.28; dist = 3.2; kick(); };

      const cleanup = () => {
        if (raf) cancelAnimationFrame(raf);
        gl.deleteBuffer(bPos); gl.deleteBuffer(bNrm); gl.deleteBuffer(bCol);
        gl.deleteVertexArray(vao);
        gl.deleteProgram(prog);
        activeViewers.delete(cleanup);
      };
      activeViewers.add(cleanup);
      kick();
    } catch (err) {
      showErr(err?.message || "No se pudo cargar el modelo 3D");
    }
  }

  function hydrateMediaBlocks(container) {
    const root = container || document;
    // Vídeo y audio
    root.querySelectorAll("video[data-media-src], audio[data-media-src]").forEach(el => {
      const ref = el.dataset.mediaSrc;
      if (!ref || el.dataset.mediaHydrated === "1") return;
      el.dataset.mediaHydrated = "1";
      MediaStore.resolveUrl(ref).then(url => {
        if (!el.isConnected) return;
        if (url) el.src = url;
      });
    });
    // Visores de modelos 3D
    root.querySelectorAll("[data-model3d-host]").forEach(host => {
      const ref = host.dataset.model3dHost;
      if (ref) mountModel3DViewer(host, ref);
    });
  }

  /* ---------- Selector rápido desde carpeta media/ o ruta relativa ---------- */
  function openMediaPickerModal({ kind = "image", currentRef = "", onSelect } = {}) {
    const existing = document.querySelector(".modal-bg");
    if (existing && existing.dataset.locked !== "1") existing.remove();

    const info = KIND_INFO[kind] || KIND_INFO.image;
    const bg = document.createElement("div");
    bg.className = "modal-bg";

    const draw = () => {
      const files = MediaStore.listCatalog(kind);
      const placeholder = `media/${info.subdir}/ejemplo.${Array.from(info.exts)[0]}`;
      bg.innerHTML = `
        <div class="modal-box wide" role="dialog" aria-modal="true" aria-label="Elegir desde carpeta media/">
          <div class="media-modal-head">
            <h3>Carpeta <code>media/${esc(info.subdir)}/</code></h3>
            <div class="row" style="margin:0">
              ${MediaStore.isFolderApiSupported() ? `<button type="button" class="ghost" id="mpk-link" style="padding:5px 10px;font-size:12px">${MediaStore.isFolderConnected() ? "Reescanear" : "Vincular media/"}</button>` : ""}
              <button type="button" class="ghost" id="mpk-close" style="padding:4px 10px">×</button>
            </div>
          </div>

          <label for="mpk-path">Ruta relativa en el repositorio</label>
          <div class="row" style="margin-top:4px;flex-wrap:nowrap">
            <input id="mpk-path" value="${esc(isMediaPath(currentRef) ? currentRef : "")}" placeholder="${esc(placeholder)}" autocomplete="off">
            <button type="button" id="mpk-use">Usar ruta</button>
          </div>
          <div class="emoji-note">Escribe o elige un archivo que hayas guardado en <code>media/${esc(info.subdir)}/</code>. Se guardará como ruta relativa lista para GitHub.</div>

          <div class="media-picker-grid" id="mpk-grid">
            ${files.length ? files.map(f => `
              <button type="button" class="media-pick-card" data-pick-path="${esc(f.path)}">
                ${kind === "image" ? renderImgTag(f.path, "thumb", { className: "media-pick-thumb", alt: f.name }) : `<span class="media-pick-ic">${icon(kind === "video" ? "Video" : (kind === "audio" ? "Audio" : "Model3D"), 24)}</span>`}
                <span class="media-pick-name" title="${esc(f.path)}">${esc(f.name)}</span>
                <small>${ImageStore.formatBytes(f.size)}</small>
              </button>`).join("") : `<div class="conn-empty" style="grid-column:1/-1">${MediaStore.isFolderConnected() ? `No hay archivos en <code>media/${esc(info.subdir)}/</code> todavía. Sube uno o cópialo en esa carpeta y pulsa Reescanear.` : `Vincula tu carpeta <code>media/</code> para explorar sus archivos visualmente, o escribe la ruta relativa arriba [p. ej. <code>${esc(placeholder)}</code>].`}</div>`}
          </div>
        </div>`;

      hydrateImages(bg);
      bg.querySelector("#mpk-close").onclick = () => bg.remove();
      bg.querySelector("#mpk-link")?.addEventListener("click", async () => {
        if (MediaStore.isFolderConnected()) {
          await MediaStore.rescanFolder();
          showToast("Carpeta media/ actualizada");
        } else {
          await MediaStore.connectFolder();
        }
        draw();
      });
      const useManual = () => {
        const cleaned = cleanMediaPath(bg.querySelector("#mpk-path").value);
        if (!cleaned) { showToast(`Usa una ruta válida dentro de media/ [ej. ${placeholder}]`); return; }
        bg.remove();
        if (typeof onSelect === "function") onSelect(cleaned);
      };
      bg.querySelector("#mpk-use").onclick = useManual;
      bg.querySelector("#mpk-path").addEventListener("keydown", ev => { if (ev.key === "Enter") { ev.preventDefault(); useManual(); } });
      bg.querySelectorAll("[data-pick-path]").forEach(btn => {
        btn.onclick = () => {
          const p = btn.dataset.pickPath;
          bg.remove();
          if (typeof onSelect === "function") onSelect(p);
        };
      });
    };

    bg.addEventListener("click", ev => { if (ev.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    draw();
  }

  /* ---------- Panel unificado «Media» [carpeta media/ + IndexedDB] ---------- */
  async function openMediaHubModal() {
    const existing = document.querySelector(".modal-bg");
    if (existing && existing.dataset.locked !== "1") existing.remove();

    let activeCat = "all";
    const bg = document.createElement("div");
    bg.className = "modal-bg";

    const draw = async () => {
      const imgStats = await ImageStore.stats();
      const mStats = await MediaStore.stats();
      let quotaText = "No disponible";
      if (navigator.storage && typeof navigator.storage.estimate === "function") {
        try {
          const est = await navigator.storage.estimate();
          if (Number.isFinite(est.usage) && Number.isFinite(est.quota)) {
            quotaText = `${ImageStore.formatBytes(est.usage)} / ${ImageStore.formatBytes(est.quota)}`;
          }
        } catch (e) {}
      }
      const catFiles = MediaStore.listCatalog(activeCat);
      const idbRefsCount = ImageStore.collectRefs(db).size + mStats.idbCount;

      bg.innerHTML = `
        <div class="modal-box wide media-hub-modal" role="dialog" aria-modal="true" aria-label="Centro multimedia y carpeta media">
          <div class="media-modal-head">
            <h3>Centro Multimedia · <code>media/</code></h3>
            <button type="button" class="ghost" id="mh-close" style="padding:4px 10px">×</button>
          </div>

          <section class="media-folder-card${MediaStore.isFolderConnected() ? " connected" : ""}">
            <div class="media-folder-top">
              <div>
                <strong>${MediaStore.isFolderConnected() ? `Carpeta vinculada: ${esc(MediaStore.getConnectedLabel())}` : "Carpeta multimedia del perfil [sin vincular]"}</strong>
                <div class="emoji-note" style="margin-top:2px">${MediaStore.isFolderConnected()
                  ? (MediaStore.hasProjectRoot()
                    ? `${mStats.catalogCount} archivo${mStats.catalogCount === 1 ? "" : "s"} indexado${mStats.catalogCount === 1 ? "" : "s"} en images/, videos/, audio/ y models/. Ruta oficial: profiles/&lt;id&gt;/media/ [los perfiles privados quedan fuera de Git].`
                    : `Aviso: estás usando media/ raíz [legado, ignorada en Git salvo .gitkeep]. ${mStats.catalogCount} archivo${mStats.catalogCount === 1 ? "" : "s"} indexado${mStats.catalogCount === 1 ? "" : "s"}. Para separar por perfil, desvincula y elige la carpeta raíz del proyecto [profiles/&lt;id&gt;/media/].`)
                  : "Vincula la carpeta raíz Proyecto-Archivo-Lore para guardar imágenes, vídeos, audio y modelos 3D en profiles/&lt;id&gt;/media/ [ruta oficial; tus perfiles privados quedan fuera de Git]. La carpeta media/ raíz es legado."}</div>
              </div>
            </div>
            <div class="row" style="margin-top:8px">
              ${MediaStore.isFolderConnected() ? `
                <button type="button" class="ghost" id="mh-rescan" style="padding:6px 11px;font-size:12px">Reescanear media/</button>
                ${idbRefsCount > 0 ? `<button type="button" id="mh-migrate" style="padding:6px 12px;font-size:12px">Pasar IndexedDB → media/</button>` : ""}
                ${MediaStore.hasProjectRoot() ? `<button type="button" class="ghost" id="mh-save-json" style="padding:6px 11px;font-size:12px">Sincronizar perfil al disco</button>` : ""}
                <button type="button" class="ghost danger-text" id="mh-unlink" style="padding:6px 11px;font-size:12px">Desvincular</button>
              ` : `
                <button type="button" id="mh-connect"${MediaStore.isFolderApiSupported() ? "" : " disabled"}>Vincular carpeta raíz del proyecto</button>
              `}
            </div>
          </section>

          ${MediaStore.isFolderConnected() ? `
            <div class="media-cat-tabs">
              ${[["all","Todo"],["image","Imágenes"],["video","Vídeos"],["audio","Audio"],["model3d","Modelos 3D"]].map(([k, lbl]) =>
                `<button type="button" class="gs-filter${activeCat === k ? " on" : ""}" data-mh-cat="${k}">${lbl}</button>`
              ).join("")}
            </div>
            <div class="media-picker-grid media-hub-grid">
              ${catFiles.length ? catFiles.map(f => `
                <div class="media-pick-card static" title="${esc(f.path)}">
                  ${f.kind === "image" ? renderImgTag(f.path, "thumb", { className: "media-pick-thumb", alt: f.name }) : `<span class="media-pick-ic">${icon(f.kind === "video" ? "Video" : (f.kind === "audio" ? "Audio" : "Model3D"), 22)}</span>`}
                  <span class="media-pick-name">${esc(f.name)}</span>
                  <small>${esc(f.path.split("/")[1])} · ${ImageStore.formatBytes(f.size)}</small>
                </div>`).join("") : '<div class="conn-empty" style="grid-column:1/-1">Carpeta vacía en esta categoría.</div>'}
            </div>
          ` : ""}

          <div class="img-stats-grid">
            <div class="img-stat"><span>Imágenes en IndexedDB</span><strong>${imgStats.count} [${ImageStore.formatBytes(imgStats.bytes)}]</strong></div>
            <div class="img-stat"><span>Vídeo / Audio / 3D [IDB]</span><strong>${mStats.idbCount} [${ImageStore.formatBytes(mStats.idbBytes)}]</strong></div>
            <div class="img-stat"><span>Archivos en media/</span><strong>${MediaStore.isFolderConnected() ? mStats.catalogCount : "Sin vincular"}</strong></div>
            <div class="img-stat"><span>Cuota del navegador</span><strong>${esc(quotaText)}</strong></div>
          </div>

          <div class="img-settings-box">
            <label class="field-check">
              <input type="checkbox" id="img-keep-orig"${db.settings.keepOriginals ? " checked" : ""}>
              <span>Conservar originales [sin recomprimir a WebP en nuevas imágenes]</span>
            </label>
            <div class="img-med-row">
              <label for="img-med-px">Tamaño de versión mediana [imágenes nuevas]</label>
              <select id="img-med-px">
                <option value="960"${db.settings.mediumPx === 960 ? " selected" : ""}>960 px</option>
                <option value="1200"${db.settings.mediumPx === 1200 ? " selected" : ""}>1200 px [recomendado]</option>
                <option value="1600"${db.settings.mediumPx === 1600 ? " selected" : ""}>1600 px</option>
              </select>
            </div>
          </div>

          <div class="row" style="margin-top:14px;justify-content:space-between">
            <button type="button" class="danger" id="img-gc-btn"${ImageStore.isAvailable() ? "" : " disabled"}>Quitar archivos sin uso [IDB]</button>
            <button type="button" class="ghost" id="img-panel-close">Cerrar</button>
          </div>
        </div>`;

      hydrateImages(bg);
      bg.querySelector("#mh-close").onclick = () => bg.remove();
      bg.querySelector("#img-panel-close").onclick = () => bg.remove();

      bg.querySelector("#mh-connect")?.addEventListener("click", async () => {
        if (await MediaStore.connectFolder()) { render(); draw(); }
      });
      bg.querySelector("#mh-rescan")?.addEventListener("click", async () => {
        const n = await MediaStore.rescanFolder();
        showToast(`Escaneado: ${n} archivo${n === 1 ? "" : "s"} en media/`);
        draw();
      });
      bg.querySelector("#mh-unlink")?.addEventListener("click", () => {
        if (typeof ProfileStore !== "undefined" && ProfileStore.isRepoConnected()) ProfileStore.disconnectRepo();
        else MediaStore.disconnectFolder();
        draw();
      });
      bg.querySelector("#mh-save-json")?.addEventListener("click", async () => {
        if (typeof ProfileStore !== "undefined") await ProfileStore.syncActiveToDisk({ notify: true });
        else await MediaStore.saveProjectJsonToRepo(db);
      });
      bg.querySelector("#mh-migrate")?.addEventListener("click", async () => {
        if (!confirm("¿Exportar las imágenes y archivos de IndexedDB a la carpeta media/ del perfil activo y actualizar todas las fichas para usar rutas relativas media/...?")) return;
        const res = await MediaStore.migrateIdbToFolder(db, (d, tot) => showToast(`Migrando a media/ ${d}/${tot}…`));
        await scheduleSave(true);
        if (typeof ProfileStore !== "undefined" && ProfileStore.isRepoConnected()) await ProfileStore.syncActiveToDisk({ notify: false });
        render();
        showToast(`Migrados ${res.migrated} archivo${res.migrated === 1 ? "" : "s"} a media/${res.failed ? ` [${res.failed} fallidos]` : ""}`);
        draw();
      });
      bg.querySelectorAll("[data-mh-cat]").forEach(btn => {
        btn.onclick = () => { activeCat = btn.dataset.mhCat; draw(); };
      });
      bg.querySelector("#img-keep-orig").onchange = ev => {
        db.settings.keepOriginals = ev.target.checked;
        scheduleSave(true);
      };
      bg.querySelector("#img-med-px").onchange = ev => {
        db.settings.mediumPx = Number(ev.target.value) || 1200;
        scheduleSave(true);
      };
      bg.querySelector("#img-gc-btn").onclick = async () => {
        if (!confirm("¿Eliminar de IndexedDB las imágenes y archivos multimedia que no se usan en ninguna ficha ni evento?")) return;
        const r1 = await ImageStore.gc(db);
        const r2 = await MediaStore.gc(db);
        const totalRem = r1.removed + r2.removed;
        const totalFreed = r1.freedBytes + r2.freedBytes;
        showToast(totalRem
          ? `Eliminados ${totalRem} archivo${totalRem === 1 ? "" : "s"} sin uso [${ImageStore.formatBytes(totalFreed)} liberados]`
          : "No hay archivos sin uso que limpiar");
        draw();
      };
    };

    bg.addEventListener("click", ev => { if (ev.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    draw();
  }

  window.MediaStore = MediaStore;
  window.hydrateMediaBlocks = hydrateMediaBlocks;
  window.openMediaPickerModal = openMediaPickerModal;
  window.openMediaHubModal = openMediaHubModal;
})();
