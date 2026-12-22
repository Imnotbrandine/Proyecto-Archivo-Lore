/* =====================================================================
   2B. GESTIÓN DE IMÁGENES [v.2.0]
   Única puerta de acceso a los binarios de imagen [preparado para Electron].
   ===================================================================== */
(() => {
  const REF_PREFIX = "img:";
  const REF_RE = /^img:([0-9a-f]{16,64})$/i;
  const ALLOWED_MIME = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
  const MAX_CACHE = 300;
  const THUMB_PX = 320;
  const WEBP_QUALITY = 0.82;
  const MAX_CONCURRENCY = 2;

  const urlCache = new Map();     // clave "<id>:<v>" -> objectURL [orden LRU]
  const pendingUrls = new Map();  // clave "<id>:<v>" -> Promise<string|null>
  let persistRequested = false;
  let ioInstance = null;
  let lightboxState = null;

  /* ---------- Utilidades de formato y hash ---------- */
  function extractId(ref) {
    if (typeof ref !== "string") return null;
    const m = REF_RE.exec(ref.trim());
    return m ? m[1].toLowerCase() : null;
  }

  function isLegacyDataUrl(val) {
    return typeof val === "string" && /^data:image\/(?!svg)/i.test(val.trim());
  }

  function formatBytes(bytes) {
    const n = Number(bytes) || 0;
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
  }

  function extFromMime(mime) {
    if (mime === "image/jpeg") return "jpg";
    if (mime === "image/png") return "png";
    if (mime === "image/gif") return "gif";
    return "webp";
  }

  function mimeFromExt(ext) {
    const e = String(ext || "").toLowerCase();
    if (e === "jpg" || e === "jpeg") return "image/jpeg";
    if (e === "png") return "image/png";
    if (e === "gif") return "image/gif";
    return "image/webp";
  }

  function detectMimeFromBytes(bytes) {
    if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
    if (bytes.length >= 4 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return "image/png";
    if (bytes.length >= 4 && bytes[0] === 0x47 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x38) return "image/gif";
    if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 &&
        bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) return "image/webp";
    return "";
  }

  function looksLikeSvg(bytes) {
    const sampleLen = Math.min(bytes.length, 256);
    let txt = "";
    for (let i = 0; i < sampleLen; i++) txt += String.fromCharCode(bytes[i]);
    return /<\s*(svg|\?xml)/i.test(txt.trim());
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
    const combined = 4294967296 * (2097151 & h2) + (h1 >>> 0);
    return combined.toString(16).padStart(14, "0");
  }

  async function hashBuffer(arrayBuffer) {
    if (window.crypto && crypto.subtle && typeof crypto.subtle.digest === "function") {
      try {
        const digest = await crypto.subtle.digest("SHA-256", arrayBuffer);
        const arr = new Uint8Array(digest);
        let hex = "";
        for (let i = 0; i < 16; i++) hex += arr[i].toString(16).padStart(2, "0");
        return hex; // 32 caracteres hex
      } catch (e) {
        // Continúa al hash alternativo si subtle no está disponible
      }
    }
    const bytes = new Uint8Array(arrayBuffer);
    const lenHex = (bytes.length >>> 0).toString(16).padStart(8, "0");
    return (cyrb53Hex(bytes, 0) + cyrb53Hex(bytes, 1337) + lenHex).slice(0, 32);
  }

  /* Detecta si un GIF contiene más de un fotograma [animado] */
  function isAnimatedGif(bytes) {
    if (bytes.length < 14) return false;
    if (bytes[0] !== 0x47 || bytes[1] !== 0x49 || bytes[2] !== 0x46) return false;
    let frames = 0;
    const packed = bytes[10];
    let i = 13;
    if (packed & 0x80) i += 3 * (1 << ((packed & 0x07) + 1));
    while (i < bytes.length) {
      const b = bytes[i++];
      if (b === 0x3b) break;
      if (b === 0x2c) {
        frames++;
        if (frames > 1) return true;
        i += 8;
        if (i >= bytes.length) break;
        const lp = bytes[i++];
        if (lp & 0x80) i += 3 * (1 << ((lp & 0x07) + 1));
        i++; // LZW min code size
        while (i < bytes.length) {
          const sz = bytes[i++];
          if (!sz) break;
          i += sz;
        }
      } else if (b === 0x21) {
        i++; // Extension label
        while (i < bytes.length) {
          const sz = bytes[i++];
          if (!sz) break;
          i += sz;
        }
      } else {
        break;
      }
    }
    return false;
  }

  /* ---------- Caché LRU de Object URLs ---------- */
  function cacheKey(id, variant) {
    return `${id}:${variant}`;
  }

  function cacheGet(id, variant) {
    const k = cacheKey(id, variant);
    if (!urlCache.has(k)) return null;
    const url = urlCache.get(k);
    urlCache.delete(k);
    urlCache.set(k, url);
    return url;
  }

  function cacheSet(id, variant, url) {
    const k = cacheKey(id, variant);
    if (urlCache.has(k)) {
      const prev = urlCache.get(k);
      if (prev && prev !== url) {
        try { URL.revokeObjectURL(prev); } catch (e) {}
      }
      urlCache.delete(k);
    } else if (urlCache.size >= MAX_CACHE) {
      const oldestKey = urlCache.keys().next().value;
      const oldestUrl = urlCache.get(oldestKey);
      urlCache.delete(oldestKey);
      try { URL.revokeObjectURL(oldestUrl); } catch (e) {}
    }
    urlCache.set(k, url);
    return url;
  }

  function cacheEvictId(id) {
    for (const v of ["thumb", "med", "orig"]) {
      const k = cacheKey(id, v);
      if (urlCache.has(k)) {
        try { URL.revokeObjectURL(urlCache.get(k)); } catch (e) {}
        urlCache.delete(k);
      }
    }
  }

  /* ---------- Acceso a IndexedDB [almacén images] ---------- */
  function ensureImagesDB() {
    if (storageMode !== "idb" || !idbHandle || !idbHandle.objectStoreNames.contains(IMAGES_STORE_NAME)) {
      return null;
    }
    return idbHandle;
  }

  function isQuotaError(err) {
    if (!err) return false;
    return err.name === "QuotaExceededError" || err.code === 22 || err.code === 1014;
  }

  function reportQuotaError() {
    setStatus("Sin espacio para imágenes: exporta una copia y libera espacio", true);
    showToast("Sin espacio para imágenes: exporta una copia y libera espacio");
  }

  function idbGetRecord(id) {
    const handle = ensureImagesDB();
    if (!handle || !id) return Promise.resolve(null);
    return new Promise(resolve => {
      try {
        const tx = handle.transaction(IMAGES_STORE_NAME, "readonly");
        const req = tx.objectStore(IMAGES_STORE_NAME).get(id);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      } catch (e) {
        resolve(null);
      }
    });
  }

  function idbPutRecord(record) {
    const handle = ensureImagesDB();
    if (!handle) return Promise.reject(new Error("Sin IndexedDB no se pueden guardar imágenes"));
    return new Promise((resolve, reject) => {
      try {
        const tx = handle.transaction(IMAGES_STORE_NAME, "readwrite");
        tx.objectStore(IMAGES_STORE_NAME).put(record);
        tx.oncomplete = () => resolve();
        tx.onerror = () => {
          if (isQuotaError(tx.error)) reportQuotaError();
          reject(tx.error || new Error("Error guardando imagen"));
        };
      } catch (e) {
        if (isQuotaError(e)) reportQuotaError();
        reject(e);
      }
    });
  }

  function idbDeleteRecord(id) {
    const handle = ensureImagesDB();
    if (!handle || !id) return Promise.resolve();
    return new Promise(resolve => {
      try {
        const tx = handle.transaction(IMAGES_STORE_NAME, "readwrite");
        tx.objectStore(IMAGES_STORE_NAME).delete(id);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      } catch (e) {
        resolve();
      }
    });
  }

  function idbGetAllRecords() {
    const handle = ensureImagesDB();
    if (!handle) return Promise.resolve([]);
    return new Promise(resolve => {
      try {
        const tx = handle.transaction(IMAGES_STORE_NAME, "readonly");
        const req = tx.objectStore(IMAGES_STORE_NAME).getAll();
        req.onsuccess = () => resolve(Array.isArray(req.result) ? req.result : []);
        req.onerror = () => resolve([]);
      } catch (e) {
        resolve([]);
      }
    });
  }

  async function requestPersistenceOnce() {
    if (persistRequested) return;
    persistRequested = true;
    if (navigator.storage && typeof navigator.storage.persisted === "function" && typeof navigator.storage.persist === "function") {
      try {
        const already = await navigator.storage.persisted();
        if (already) return;
        const granted = await navigator.storage.persist();
        showToast(granted
          ? "Almacenamiento persistente activado para tus imágenes"
          : "El navegador no concedió almacenamiento persistente; recuerda exportar copias .zip");
      } catch (e) {}
    }
  }

  /* ---------- Decodificación y redimensionado ---------- */
  async function decodeImageSource(blob) {
    if (typeof createImageBitmap === "function") {
      try {
        const bmp = await createImageBitmap(blob);
        return { source: bmp, w: bmp.width, h: bmp.height, close: () => bmp.close() };
      } catch (e) {
        // Alternativa Image
      }
    }
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve({ source: img, w: img.naturalWidth || img.width, h: img.naturalHeight || img.height, close: () => {} });
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        reject(new Error("No se pudo decodificar la imagen"));
      };
      img.src = url;
    });
  }

  async function renderResizedWebp(decoded, maxPx) {
    const scale = Math.min(1, maxPx / Math.max(1, decoded.w, decoded.h));
    const tw = Math.max(1, Math.round(decoded.w * scale));
    const th = Math.max(1, Math.round(decoded.h * scale));

    if (typeof OffscreenCanvas === "function") {
      const oc = new OffscreenCanvas(tw, th);
      const ctx = oc.getContext("2d");
      ctx.clearRect(0, 0, tw, th);
      ctx.drawImage(decoded.source, 0, 0, tw, th);
      try {
        return await oc.convertToBlob({ type: "image/webp", quality: WEBP_QUALITY });
      } catch (e) {
        return await oc.convertToBlob({ type: "image/png" });
      }
    }

    const canvas = document.createElement("canvas");
    canvas.width = tw;
    canvas.height = th;
    const ctx = canvas.getContext("2d");
    ctx.clearRect(0, 0, tw, th);
    ctx.drawImage(decoded.source, 0, 0, tw, th);
    return new Promise((resolve, reject) => {
      canvas.toBlob(b => {
        if (b) resolve(b);
        else reject(new Error("No se pudo codificar la imagen"));
      }, "image/webp", WEBP_QUALITY);
    });
  }

  function validateUploadFile(file) {
    if (!file) throw new Error("Archivo vacío");
    const name = String(file.name || "").toLowerCase();
    const mime = String(file.type || "").toLowerCase();
    if (mime === "image/svg+xml" || name.endsWith(".svg")) {
      throw new Error("No se admiten archivos SVG como imágenes");
    }
    if (mime && !ALLOWED_MIME.has(mime)) {
      throw new Error(`Formato no admitido [${mime}]`);
    }
    if (!mime && name && !/\.(jpe?g|png|webp|gif)$/i.test(name)) {
      throw new Error("Solo se admiten JPG, PNG, WebP y GIF");
    }
  }

  function dataUrlToBlob(dataUrl) {
    const comma = dataUrl.indexOf(",");
    if (comma < 0) throw new Error("Data URL inválida");
    const header = dataUrl.slice(0, comma);
    const body = dataUrl.slice(comma + 1);
    const mimeMatch = /^data:([^;]+)/i.exec(header);
    const mime = (mimeMatch ? mimeMatch[1] : "image/webp").toLowerCase();
    const isBase64 = /;base64$/i.test(header);
    if (isBase64) {
      const bin = atob(body);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    }
    return new Blob([decodeURIComponent(body)], { type: mime });
  }

  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error("Error leyendo blob"));
      r.readAsDataURL(blob);
    });
  }

  /* ---------- Recorrido de referencias en db ---------- */
  function visitImageFields(targetDB, fn) {
    if (!targetDB || typeof targetDB !== "object") return;
    (targetDB.entries || []).forEach(entry => {
      if (entry && typeof entry.img === "string" && entry.img) {
        fn(entry.img, val => { entry.img = val; });
      }
      (entry?.contentBlocks || []).forEach(block => {
        if (!block) return;
        if (block.type === "image" && typeof block.src === "string" && block.src) {
          fn(block.src, val => { block.src = val; });
        } else if (block.type === "gallery" && Array.isArray(block.images)) {
          block.images.forEach(im => {
            if (im && typeof im.src === "string" && im.src) {
              fn(im.src, val => { im.src = val; });
            }
          });
        }
      });
    });
    (targetDB.timelines || []).forEach(tl => {
      (tl?.events || []).forEach(ev => {
        if (ev && typeof ev.img === "string" && ev.img) {
          fn(ev.img, val => { ev.img = val; });
        }
      });
    });
    (targetDB.maps?.items || []).forEach(m => {
      if (m && typeof m.bgImg === "string" && m.bgImg) {
        fn(m.bgImg, val => { m.bgImg = val; });
      }
    });
  }

  /* ---------- Escritor y lector ZIP sin dependencias [CRC32 + store/deflate] ---------- */
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  async function getBlobCrc32(blob, cachedCrc) {
    if (typeof cachedCrc === "number" && Number.isFinite(cachedCrc)) {
      return cachedCrc >>> 0;
    }
    return crc32(new Uint8Array(await blob.arrayBuffer()));
  }

  const ZIP_MAX_ENTRIES = 65000;
  const ZIP_MAX_BYTES = 4000000000; // Margen seguro bajo el límite de 32 bits (~4,29 GB)
  const ZIP_LIMIT_MSG = "El proyecto supera el límite del formato ZIP [65.000 archivos o 4 GB]. Prueba a exportar sin originales o en modo ligero.";

  function makeZipLimitError() {
    const err = new Error(ZIP_LIMIT_MSG);
    err.code = "ZIP_LIMIT_EXCEEDED";
    return err;
  }

  function estimateZipEntryBytes(nameBytesLen, payloadSize) {
    // Cabecera local (30 + nombre) + datos + cabecera central (46 + nombre)
    return 76 + (nameBytesLen * 2) + payloadSize;
  }

  function assertZipLimits(entries) {
    if (!Array.isArray(entries)) return 0;
    if (entries.length > ZIP_MAX_ENTRIES) {
      throw makeZipLimitError();
    }
    const enc = new TextEncoder();
    let total = 22; // End of Central Directory (EOCD)
    for (const item of entries) {
      const nameLen = enc.encode(String(item?.name || "")).length;
      const isBlob = !item?.data && item?.blob instanceof Blob;
      const size = Number.isFinite(item?.size) ? item.size : (isBlob ? item.blob.size : (item?.data?.length || 0));
      total += estimateZipEntryBytes(nameLen, size);
      if (total > ZIP_MAX_BYTES) {
        throw makeZipLimitError();
      }
    }
    return total;
  }

  function buildStoreZip(entries) {
    assertZipLimits(entries);
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const item of entries) {
      const nameBytes = enc.encode(item.name);
      const isBlob = !item.data && item.blob instanceof Blob;
      const payload = isBlob ? item.blob : item.data;
      const size = isBlob ? (Number.isFinite(item.size) ? item.size : item.blob.size) : item.data.length;
      const crc = (typeof item.crc === "number" && Number.isFinite(item.crc))
        ? (item.crc >>> 0)
        : (isBlob
          ? (() => { throw new Error(`Falta CRC32 precalculado para ${item.name}`); })()
          : crc32(item.data));

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(6, 0x0800, true); // UTF-8
      lv.setUint16(8, 0, true);      // store
      lv.setUint16(10, 0, true);
      lv.setUint16(12, 0, true);
      lv.setUint32(14, crc, true);
      lv.setUint32(18, size, true);
      lv.setUint32(22, size, true);
      lv.setUint16(26, nameBytes.length, true);
      lv.setUint16(28, 0, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, payload);

      const ch = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(ch.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(8, 0x0800, true);
      cv.setUint16(10, 0, true);
      cv.setUint16(12, 0, true);
      cv.setUint16(14, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, size, true);
      cv.setUint32(24, size, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint16(30, 0, true);
      cv.setUint16(32, 0, true);
      cv.setUint16(34, 0, true);
      cv.setUint16(36, 0, true);
      cv.setUint32(38, 0, true);
      cv.setUint32(42, offset, true);
      ch.set(nameBytes, 46);
      centralParts.push(ch);

      offset += lh.length + size;
    }

    const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(4, 0, true);
    ev.setUint16(6, 0, true);
    ev.setUint16(8, entries.length, true);
    ev.setUint16(10, entries.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);
    ev.setUint16(20, 0, true);

    return new Blob([...localParts, ...centralParts, eocd], { type: "application/zip" });
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream !== "function") {
      throw new Error("Este navegador no soporta archivos ZIP comprimidos con deflate");
    }
    const ds = new DecompressionStream("deflate-raw");
    const stream = new Blob([compressedBytes]).stream().pipeThrough(ds);
    const buf = await new Response(stream).arrayBuffer();
    return new Uint8Array(buf);
  }

  async function readZipEntries(arrayBuffer) {
    const bytes = new Uint8Array(arrayBuffer);
    const dv = new DataView(arrayBuffer);
    let eocdPos = -1;
    const minPos = Math.max(0, bytes.length - 65557);
    for (let i = bytes.length - 22; i >= minPos; i--) {
      if (dv.getUint32(i, true) === 0x06054b50) {
        eocdPos = i;
        break;
      }
    }
    if (eocdPos < 0) throw new Error("Archivo ZIP inválido");

    const entryCount = dv.getUint16(eocdPos + 10, true);
    const cdOffset = dv.getUint32(eocdPos + 16, true);
    const dec = new TextDecoder("utf-8");
    const result = new Map();

    let pos = cdOffset;
    for (let i = 0; i < entryCount; i++) {
      if (dv.getUint32(pos, true) !== 0x02014b50) throw new Error("Directorio central ZIP dañado");
      const method = dv.getUint16(pos + 10, true);
      const compSize = dv.getUint32(pos + 20, true);
      const nameLen = dv.getUint16(pos + 28, true);
      const extraLen = dv.getUint16(pos + 30, true);
      const commentLen = dv.getUint16(pos + 32, true);
      const localOffset = dv.getUint32(pos + 42, true);
      const rawName = dec.decode(bytes.subarray(pos + 46, pos + 46 + nameLen));
      const name = rawName.replace(/\\/g, "/").replace(/^\.\//, "");
      pos += 46 + nameLen + extraLen + commentLen;

      if (name.endsWith("/")) continue;
      if (dv.getUint32(localOffset, true) !== 0x04034b50) throw new Error("Cabecera local ZIP dañada");
      const lhNameLen = dv.getUint16(localOffset + 26, true);
      const lhExtraLen = dv.getUint16(localOffset + 28, true);
      const dataStart = localOffset + 30 + lhNameLen + lhExtraLen;
      const rawData = bytes.subarray(dataStart, dataStart + compSize);

      if (method === 0) {
        result.set(name, rawData);
      } else if (method === 8) {
        result.set(name, await inflateRaw(rawData));
      } else {
        throw new Error(`Método de compresión ZIP no soportado [${method}]`);
      }
    }
    return result;
  }

  function findZipEntry(map, target) {
    if (map.has(target)) return map.get(target);
    const suffix = "/" + target;
    for (const [k, v] of map.entries()) {
      if (k.endsWith(suffix)) return v;
    }
    return null;
  }

  /* ---------- API pública ImageStore ---------- */
  const ImageStore = {
    isAvailable() {
      return Boolean(ensureImagesDB());
    },

    isRef(val) {
      return Boolean(extractId(val));
    },

    isLegacy(val) {
      return isLegacyDataUrl(val);
    },

    formatBytes,

    async put(file, opts = {}) {
      if (!ensureImagesDB()) {
        showToast("Sin IndexedDB no se pueden guardar imágenes");
        throw new Error("Sin IndexedDB no se pueden guardar imágenes");
      }
      validateUploadFile(file);
      const ab = await file.arrayBuffer();
      const rawBytes = new Uint8Array(ab);
      const detectedMime = detectMimeFromBytes(rawBytes);
      if (!detectedMime && looksLikeSvg(rawBytes)) {
        throw new Error("No se admiten archivos SVG como imágenes");
      }
      const mime = (detectedMime || file.type || mimeFromExt(String(file.name || "").split(".").pop())).toLowerCase();
      if (!ALLOWED_MIME.has(mime)) {
        throw new Error(`Formato de imagen no admitido [${mime}]`);
      }

      const id = await hashBuffer(ab);
      const ref = REF_PREFIX + id;

      const rawCrc = crc32(rawBytes);
      const existing = await idbGetRecord(id);
      if (existing) {
        const wantOrig = Boolean(opts.keepOriginal ?? db.settings?.keepOriginals);
        if (wantOrig && !existing.orig) {
          existing.orig = new Blob([ab], { type: mime });
          existing.keepOriginal = true;
          existing.crc = { ...(existing.crc && typeof existing.crc === "object" ? existing.crc : {}), orig: rawCrc };
          await idbPutRecord(existing);
        }
        return ref;
      }

      const rawBlob = new Blob([ab], { type: mime });
      const animatedGif = mime === "image/gif" && isAnimatedGif(rawBytes);

      const decoded = await decodeImageSource(rawBlob);
      let thumbBlob;
      let medBlob;
      try {
        const medPx = Number(opts.mediumPx || db.settings?.mediumPx || 1200);
        const maxDim = Math.max(decoded.w, decoded.h);
        const isWebp = mime === "image/webp";
        // Evita recodificar WebP si ya entra en el tamaño destino [sin pérdida generacional]
        thumbBlob = (isWebp && maxDim <= THUMB_PX) ? rawBlob : await renderResizedWebp(decoded, THUMB_PX);
        medBlob = (animatedGif || (isWebp && maxDim <= medPx)) ? rawBlob : await renderResizedWebp(decoded, medPx);
      } finally {
        decoded.close();
      }

      const keepOriginal = Boolean(opts.keepOriginal ?? db.settings?.keepOriginals);
      const thumbCrc = thumbBlob === rawBlob ? rawCrc : await getBlobCrc32(thumbBlob);
      const medCrc = medBlob === rawBlob ? rawCrc : (medBlob === thumbBlob ? thumbCrc : await getBlobCrc32(medBlob));
      const record = {
        id,
        mime,
        w: decoded.w,
        h: decoded.h,
        created: Date.now(),
        keepOriginal,
        thumb: thumbBlob,
        med: medBlob,
        orig: keepOriginal ? rawBlob : null,
        crc: {
          thumb: thumbCrc,
          med: medCrc,
          orig: keepOriginal ? rawCrc : null
        }
      };

      await idbPutRecord(record);
      requestPersistenceOnce();
      return ref;
    },

    async putMany(fileList, onProgress) {
      const files = Array.from(fileList || []).filter(Boolean);
      if (!files.length) return { refs: [], failed: [] };
      if (!ensureImagesDB()) {
        showToast("Sin IndexedDB no se pueden guardar imágenes");
        return { refs: [], failed: files.map(f => ({ name: f.name || "archivo", error: "Sin IndexedDB" })) };
      }

      const refs = new Array(files.length).fill(null);
      const failed = [];
      let done = 0;
      let cursor = 0;

      const worker = async () => {
        while (cursor < files.length) {
          const i = cursor++;
          const f = files[i];
          try {
            refs[i] = await ImageStore.put(f);
          } catch (err) {
            failed.push({ name: f.name || `archivo ${i + 1}`, error: err?.message || "Error" });
          }
          done++;
          if (files.length > 1) showToast(`Procesando ${done}/${files.length}…`);
          if (typeof onProgress === "function") onProgress(done, files.length);
        }
      };

      const workers = [];
      const count = Math.min(MAX_CONCURRENCY, files.length);
      for (let w = 0; w < count; w++) workers.push(worker());
      await Promise.all(workers);

      if (failed.length) {
        const names = failed.slice(0, 3).map(x => x.name).join(", ");
        showToast(`No se pudieron procesar ${failed.length} archivo${failed.length === 1 ? "" : "s"}: ${names}`);
      }
      return { refs: refs.filter(Boolean), failed };
    },

    async getBlob(ref, v = "med") {
      if (!ref || typeof ref !== "string") return null;
      if (typeof MediaStore !== "undefined" && MediaStore.isMediaPath(ref)) {
        return MediaStore.getBlob(ref);
      }
      if (isLegacyDataUrl(ref)) {
        try { return dataUrlToBlob(ref); } catch (e) { return null; }
      }
      const id = extractId(ref);
      if (!id) return null;
      const rec = await idbGetRecord(id);
      if (!rec) return null;
      if (v === "orig") return rec.orig || null;
      if (v === "thumb") return rec.thumb || rec.med || rec.orig || null;
      return rec.med || rec.orig || rec.thumb || null;
    },

    urlSync(ref, v = "med") {
      if (!ref || typeof ref !== "string") return null;
      if (typeof MediaStore !== "undefined" && MediaStore.isMediaPath(ref)) {
        return MediaStore.resolveUrlSync(ref);
      }
      if (isLegacyDataUrl(ref)) return ref;
      const id = extractId(ref);
      if (!id) return null;
      return cacheGet(id, v);
    },

    async url(ref, v = "med") {
      if (!ref || typeof ref !== "string") return null;
      if (typeof MediaStore !== "undefined" && MediaStore.isMediaPath(ref)) {
        return MediaStore.resolveUrl(ref, v);
      }
      if (isLegacyDataUrl(ref)) return ref;
      const id = extractId(ref);
      if (!id) return null;
      const cached = cacheGet(id, v);
      if (cached) return cached;

      const k = cacheKey(id, v);
      if (pendingUrls.has(k)) return pendingUrls.get(k);

      const promise = (async () => {
        try {
          const blob = await ImageStore.getBlob(ref, v);
          if (!blob) return null;
          const objUrl = URL.createObjectURL(blob);
          return cacheSet(id, v, objUrl);
        } catch (e) {
          return null;
        } finally {
          pendingUrls.delete(k);
        }
      })();
      pendingUrls.set(k, promise);
      return promise;
    },

    async remove(ref) {
      const id = extractId(ref) || (typeof ref === "string" && /^[0-9a-f]{16,64}$/i.test(ref) ? ref.toLowerCase() : null);
      if (!id) return;
      cacheEvictId(id);
      await idbDeleteRecord(id);
    },

    async list() {
      const recs = await idbGetAllRecords();
      return recs.map(r => ({
        id: r.id,
        mime: r.mime,
        w: r.w,
        h: r.h,
        created: r.created,
        keepOriginal: Boolean(r.keepOriginal),
        thumbBytes: r.thumb?.size || 0,
        medBytes: r.med?.size || 0,
        origBytes: r.orig?.size || 0
      }));
    },

    async stats() {
      const recs = await idbGetAllRecords();
      let thumbBytes = 0;
      let medBytes = 0;
      let origBytes = 0;
      for (const r of recs) {
        thumbBytes += r.thumb?.size || 0;
        medBytes += r.med?.size || 0;
        origBytes += r.orig?.size || 0;
      }
      return {
        count: recs.length,
        bytes: thumbBytes + medBytes + origBytes,
        thumbBytes,
        medBytes,
        origBytes
      };
    },

    collectRefs(targetDB) {
      const used = new Set();
      visitImageFields(targetDB, val => {
        const id = extractId(val);
        if (id) used.add(id);
      });
      return used;
    },

    countLegacy(targetDB) {
      let n = 0;
      visitImageFields(targetDB, val => {
        if (isLegacyDataUrl(val)) n++;
      });
      return n;
    },

    async countMissingRefs(targetDB) {
      const used = ImageStore.collectRefs(targetDB);
      if (!used.size) return 0;
      const existing = new Set((await ImageStore.list()).map(r => r.id));
      let missing = 0;
      used.forEach(id => { if (!existing.has(id)) missing++; });
      return missing;
    },

    async gc(targetDB) {
      const used = ImageStore.collectRefs(targetDB);
      const recs = await idbGetAllRecords();
      let removed = 0;
      let freedBytes = 0;
      for (const r of recs) {
        if (!used.has(r.id)) {
          freedBytes += (r.thumb?.size || 0) + (r.med?.size || 0) + (r.orig?.size || 0);
          await ImageStore.remove(r.id);
          removed++;
        }
      }
      return { removed, freedBytes };
    },

    async migrateLegacy(targetDB, onProgress) {
      const tasks = [];
      visitImageFields(targetDB, (val, setter) => {
        if (isLegacyDataUrl(val)) tasks.push({ val, setter });
      });
      if (!tasks.length) return { converted: 0, failed: 0 };

      let done = 0;
      let converted = 0;
      let failed = 0;
      const dedupCache = new Map();

      for (const t of tasks) {
        try {
          let ref = dedupCache.get(t.val);
          if (!ref) {
            const blob = dataUrlToBlob(t.val);
            ref = await ImageStore.put(blob);
            dedupCache.set(t.val, ref);
          }
          t.setter(ref);
          converted++;
        } catch (e) {
          failed++;
        }
        done++;
        if (typeof onProgress === "function") onProgress(done, tasks.length);
        if (done % 2 === 0) await new Promise(r => setTimeout(r, 0));
      }
      return { converted, failed };
    },

    async exportZip(targetDB, opts = {}) {
      const light = Boolean(opts.light);
      const enc = new TextEncoder();
      const zipEntries = [];
      const manifestImgs = [];
      let estBytes = 22;
      const pushZipEntry = entry => {
        const nameLen = enc.encode(entry.name).length;
        const size = Number.isFinite(entry.size) ? entry.size : (entry.data ? entry.data.length : (entry.blob ? entry.blob.size : 0));
        estBytes += estimateZipEntryBytes(nameLen, size);
        if (zipEntries.length + 1 > ZIP_MAX_ENTRIES || estBytes > ZIP_MAX_BYTES) {
          throw makeZipLimitError();
        }
        zipEntries.push(entry);
      };

      if (!light) {
        const usedIds = ImageStore.collectRefs(targetDB);
        for (const id of usedIds) {
          const rec = await idbGetRecord(id);
          if (!rec) continue;
          manifestImgs.push({ id: rec.id, w: rec.w || 0, h: rec.h || 0, mime: rec.mime || "image/webp" });
          if (rec.thumb) {
            const crc = await getBlobCrc32(rec.thumb, rec.crc?.thumb);
            pushZipEntry({ name: `imagenes/${id}.thumb.webp`, blob: rec.thumb, crc, size: rec.thumb.size });
          }
          if (rec.med) {
            const medExt = rec.med.type === "image/gif" ? "gif" : "webp";
            const crc = await getBlobCrc32(rec.med, rec.crc?.med);
            pushZipEntry({ name: `imagenes/${id}.med.${medExt}`, blob: rec.med, crc, size: rec.med.size });
          }
          if (rec.orig) {
            const origExt = extFromMime(rec.orig.type || rec.mime);
            const crc = await getBlobCrc32(rec.orig, rec.crc?.orig);
            pushZipEntry({ name: `imagenes/${id}.orig.${origExt}`, blob: rec.orig, crc, size: rec.orig.size });
          }
        }
      }

      const manifestMedia = [];
      if (!light && typeof MediaStore !== "undefined") {
        const extra = await MediaStore.collectZipEntries(targetDB);
        extra.forEach(item => {
          pushZipEntry({ name: item.name, data: item.data });
          manifestMedia.push({ path: item.name, kind: item.kind, id: item.id || "" });
        });
      }

      const manifest = {
        formato: "archivo-lore",
        version: "2.8",
        imagenes: manifestImgs,
        media: manifestMedia
      };
      const datosBytes = enc.encode(JSON.stringify(targetDB, null, 2));
      const manifestBytes = enc.encode(JSON.stringify(manifest, null, 2));
      zipEntries.unshift(
        { name: "datos.json", data: datosBytes },
        { name: "manifest.json", data: manifestBytes }
      );
      return buildStoreZip(zipEntries);
    },

    async exportEmbeddedJson(targetDB) {
      const clone = JSON.parse(JSON.stringify(targetDB));
      const tasks = [];
      visitImageFields(clone, (val, setter) => {
        if (extractId(val)) tasks.push({ val, setter });
      });
      const dataCache = new Map();
      for (const t of tasks) {
        let durl = dataCache.get(t.val);
        if (durl === undefined) {
          const blob = await ImageStore.getBlob(t.val, "med");
          durl = blob ? await blobToDataUrl(blob) : "";
          dataCache.set(t.val, durl);
        }
        t.setter(durl);
      }
      return new Blob([JSON.stringify(clone, null, 2)], { type: "application/json" });
    },

    async estimateEmbeddedSize(targetDB) {
      const used = ImageStore.collectRefs(targetDB);
      let raw = JSON.stringify(targetDB).length;
      for (const id of used) {
        const rec = await idbGetRecord(id);
        if (rec?.med) raw += Math.ceil(rec.med.size * 1.37);
      }
      return raw;
    },

    buildZip(entries) {
      return buildStoreZip(entries);
    },

    async peekZip(file) {
      const ab = await file.arrayBuffer();
      const map = await readZipEntries(ab);
      const dec = new TextDecoder("utf-8");
      const dataBytes = findZipEntry(map, "datos.json");
      if (dataBytes) {
        const parsed = JSON.parse(dec.decode(dataBytes));
        if (!parsed || !Array.isArray(parsed.entries)) throw new Error("datos.json inválido");
        return { map, parsed, normalized: normalizeDB(parsed) };
      }
      // Soporte para ZIP de perfil segmentado [profile.json + data/*.json]
      if (typeof ProfileStore !== "undefined" && typeof ProfileStore.parseSegmentedZipMap === "function") {
        const seg = ProfileStore.parseSegmentedZipMap(map);
        if (seg) return { map, parsed: seg.db, normalized: normalizeDB(seg.db), profileMeta: seg.manifest };
      }
      throw new Error("El archivo ZIP no contiene datos.json ni profile.json válido");
    },

    async importZip(file, preloaded = null) {
      const { map, normalized } = preloaded || await ImageStore.peekZip(file);
      const dec = new TextDecoder("utf-8");

      const manifestMeta = new Map();
      const manifestBytes = findZipEntry(map, "manifest.json");
      if (manifestBytes) {
        try {
          const m = JSON.parse(dec.decode(manifestBytes));
          (m.imagenes || []).forEach(im => { if (im && im.id) manifestMeta.set(String(im.id).toLowerCase(), im); });
        } catch (e) {}
      }

      const grouped = new Map();
      for (const [name, bytes] of map.entries()) {
        const match = /(?:^|\/)imagenes\/([0-9a-f]{16,64})\.(thumb|med|orig)\.([a-z0-9]+)$/i.exec(name);
        if (!match) continue;
        const id = match[1].toLowerCase();
        const variant = match[2].toLowerCase();
        const ext = match[3].toLowerCase();
        if (!grouped.has(id)) grouped.set(id, { blobs: {}, crc: {} });
        const slot = grouped.get(id);
        slot.blobs[variant] = new Blob([bytes], { type: mimeFromExt(ext) });
        slot.crc[variant] = crc32(bytes);
      }

      if (ensureImagesDB() && grouped.size) {
        let done = 0;
        const total = grouped.size;
        for (const [id, entry] of grouped.entries()) {
          const blobs = entry.blobs;
          const crcs = entry.crc;
          const meta = manifestMeta.get(id) || {};
          const existing = await idbGetRecord(id);
          if (!existing) {
            const thumb = blobs.thumb || blobs.med || blobs.orig || null;
            const med = blobs.med || blobs.orig || blobs.thumb || null;
            const orig = blobs.orig || null;
            const thumbCrc = blobs.thumb ? crcs.thumb : (blobs.med ? crcs.med : (blobs.orig ? crcs.orig : null));
            const medCrc = blobs.med ? crcs.med : (blobs.orig ? crcs.orig : (blobs.thumb ? crcs.thumb : null));
            await idbPutRecord({
              id,
              mime: meta.mime || blobs.orig?.type || blobs.med?.type || "image/webp",
              w: Number(meta.w) || 0,
              h: Number(meta.h) || 0,
              created: Date.now(),
              keepOriginal: Boolean(orig),
              thumb,
              med,
              orig,
              crc: {
                thumb: thumbCrc,
                med: medCrc,
                orig: orig ? crcs.orig : null
              }
            });
          } else if (blobs.orig && !existing.orig) {
            existing.orig = blobs.orig;
            existing.keepOriginal = true;
            existing.crc = { ...(existing.crc && typeof existing.crc === "object" ? existing.crc : {}), orig: crcs.orig };
            await idbPutRecord(existing);
          }
          done++;
          if (total > 3 && (done % 4 === 0 || done === total)) {
            showToast(`Importando imágenes ${done}/${total}…`);
          }
        }
      }

      if (typeof MediaStore !== "undefined") {
        await MediaStore.importZipEntries(map, normalized);
      }

      return normalized;
    }
  };

  /* ---------- Plantillas e hidratación diferida ---------- */
  function renderImgTag(ref, variant = "med", attrs = {}) {
    if (!ref) return "";
    const cached = ImageStore.urlSync(ref, variant);
    const cls = attrs.className ? ` class="${esc(attrs.className)}"` : "";
    const alt = ` alt="${esc(attrs.alt || "")}"`;
    const style = attrs.style ? ` style="${esc(attrs.style)}"` : "";
    const extra = attrs.extra || "";
    const srcAttr = cached ? ` src="${esc(cached)}"` : "";
    return `<img${cls}${srcAttr} data-img="${esc(ref)}" data-v="${esc(variant)}"${alt}${style} loading="lazy"${extra}>`;
  }

  function markMissingImage(imgEl) {
    if (!imgEl || !imgEl.isConnected) return;
    if (imgEl.dataset.imgMissing === "1") return;
    imgEl.dataset.imgMissing = "1";
    const ph = document.createElement("span");
    ph.className = "img-missing";
    if (imgEl.className) ph.className += " " + imgEl.className;
    if (imgEl.getAttribute("style")) ph.setAttribute("style", imgEl.getAttribute("style"));
    ph.title = "Imagen no disponible en el almacén local";
    ph.textContent = "Imagen no disponible";
    imgEl.replaceWith(ph);
  }

  async function hydrateOneImg(imgEl) {
    if (!imgEl || !imgEl.isConnected) return;
    const ref = imgEl.dataset.img;
    const variant = imgEl.dataset.v || "med";
    if (!ref || imgEl.dataset.imgLoaded === "1") return;
    imgEl.dataset.imgLoaded = "1";
    const url = await ImageStore.url(ref, variant);
    if (!imgEl.isConnected) return;
    if (url) {
      imgEl.src = url;
    } else {
      markMissingImage(imgEl);
    }
  }

  function getImageObserver() {
    if (ioInstance || typeof IntersectionObserver !== "function") return ioInstance;
    ioInstance = new IntersectionObserver(entries => {
      entries.forEach(entry => {
        if (entry.isIntersecting) {
          ioInstance.unobserve(entry.target);
          hydrateOneImg(entry.target);
        }
      });
    }, { rootMargin: "240px 0px" });
    return ioInstance;
  }

  function attachLegacyMediaFallback(imgEl) {
    if (!imgEl || imgEl.dataset.mediaFbBound === "1") return;
    imgEl.dataset.mediaFbBound = "1";
    imgEl.addEventListener("error", () => {
      const ref = imgEl.dataset.img || "";
      if (imgEl.dataset.legacyMediaTried !== "1" && /^media\//i.test(ref)) {
        const curSrc = imgEl.getAttribute("src") || "";
        if (curSrc.startsWith("profiles/")) {
          imgEl.dataset.legacyMediaTried = "1";
          imgEl.src = ref;
          return;
        }
      }
      markMissingImage(imgEl);
    });
  }

  function hydrateImages(container) {
    const root = container || document;
    const imgs = root.querySelectorAll("img[data-img]");
    if (!imgs.length) return;
    const io = getImageObserver();
    imgs.forEach(img => {
      attachLegacyMediaFallback(img);
      const ref = img.dataset.img;
      const v = img.dataset.v || "med";
      const cached = ImageStore.urlSync(ref, v);
      if (cached) {
        if (img.getAttribute("src") !== cached) img.src = cached;
        img.dataset.imgLoaded = "1";
        return;
      }
      if (io) io.observe(img);
      else hydrateOneImg(img);
    });
  }

  function hydrateSvgImages(svgRoot) {
    if (!svgRoot) return;
    const nodes = svgRoot.querySelectorAll("image[data-svg-img]");
    nodes.forEach(node => {
      const ref = node.getAttribute("data-svg-img");
      const v = node.getAttribute("data-svg-v") || "thumb";
      if (!ref) return;
      const cached = ImageStore.urlSync(ref, v);
      if (cached) {
        node.setAttribute("href", cached);
        return;
      }
      ImageStore.url(ref, v).then(url => {
        if (!node.isConnected) return;
        if (url) node.setAttribute("href", url);
      });
    });
  }

  /* ---------- Modal de texto reutilizable [sustituye prompt] ---------- */
  function askText({ title = "Introducir texto", label = "Nombre", value = "", confirmText = "Aceptar" } = {}) {
    return new Promise(resolve => {
      let settled = false;
      const bg = document.createElement("div");
      bg.className = "modal-bg";
      bg.innerHTML = `
        <div class="modal-box" role="dialog" aria-modal="true" aria-label="${esc(title)}">
          <h3>${esc(title)}</h3>
          <label for="ask-text-input">${esc(label)}</label>
          <input id="ask-text-input" type="text" value="${esc(value)}" autocomplete="off">
          <div class="row" style="margin-top:14px;justify-content:flex-end">
            <button type="button" class="ghost" id="ask-text-cancel">Cancelar</button>
            <button type="button" id="ask-text-ok">${esc(confirmText)}</button>
          </div>
        </div>`;

      const input = bg.querySelector("#ask-text-input");
      const finish = result => {
        if (settled) return;
        settled = true;
        document.removeEventListener("keydown", onKey, true);
        bg.remove();
        resolve(result);
      };

      const onKey = ev => {
        if (ev.key === "Escape") {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          finish(null);
        } else if (ev.key === "Enter" && document.activeElement === input) {
          ev.preventDefault();
          ev.stopImmediatePropagation();
          finish(input.value);
        }
      };

      bg.addEventListener("click", ev => { if (ev.target === bg) finish(null); });
      bg.querySelector("#ask-text-cancel").onclick = () => finish(null);
      bg.querySelector("#ask-text-ok").onclick = () => finish(input.value);
      document.addEventListener("keydown", onKey, true);
      document.body.appendChild(bg);
      requestAnimationFrame(() => {
        input.focus();
        input.select();
      });
    });
  }

  /* ---------- Visor ampliado [lightbox] accesible por teclado ---------- */
  function closeImageLightbox() {
    if (!lightboxState) return;
    document.removeEventListener("keydown", lightboxState.onKey, true);
    lightboxState.el.remove();
    const prevFocus = lightboxState.prevFocus;
    lightboxState = null;
    if (prevFocus && typeof prevFocus.focus === "function" && prevFocus.isConnected) {
      prevFocus.focus();
    }
  }

  function openImageLightbox(items, startIndex = 0) {
    if (!Array.isArray(items) || !items.length) return;
    closeImageLightbox();

    const prevFocus = document.activeElement;
    let index = Math.max(0, Math.min(items.length - 1, startIndex));

    const bg = document.createElement("div");
    bg.className = "img-lightbox";
    bg.setAttribute("role", "dialog");
    bg.setAttribute("aria-modal", "true");
    bg.setAttribute("aria-label", "Visor de imagen ampliada");
    bg.innerHTML = `
      <button type="button" class="lb-close" aria-label="Cerrar visor" title="Cerrar [Esc]">×</button>
      ${items.length > 1 ? '<button type="button" class="lb-nav lb-prev" aria-label="Imagen anterior" title="Anterior [←]">‹</button>' : ""}
      <figure class="lb-stage">
        <img class="lb-img" alt="">
        <figcaption class="lb-cap"></figcaption>
      </figure>
      ${items.length > 1 ? '<button type="button" class="lb-nav lb-next" aria-label="Imagen siguiente" title="Siguiente [→]">›</button>' : ""}
      ${items.length > 1 ? '<div class="lb-counter" aria-live="polite"></div>' : ""}`;

    const imgEl = bg.querySelector(".lb-img");
    const capEl = bg.querySelector(".lb-cap");
    const counterEl = bg.querySelector(".lb-counter");
    const closeBtn = bg.querySelector(".lb-close");
    let reqToken = 0;

    const showItem = async idx => {
      index = (idx + items.length) % items.length;
      const item = items[index];
      const token = ++reqToken;
      imgEl.alt = item.alt || item.caption || "";
      capEl.textContent = item.caption || "";
      capEl.hidden = !item.caption;
      if (counterEl) counterEl.textContent = `${index + 1} / ${items.length}`;

      const url = (await ImageStore.url(item.ref, "orig")) || (await ImageStore.url(item.ref, "med"));
      if (token !== reqToken || !bg.isConnected) return;
      if (url) {
        imgEl.hidden = false;
        imgEl.src = url;
      } else {
        imgEl.hidden = true;
        capEl.hidden = false;
        capEl.textContent = "Imagen no disponible";
      }
    };

    const onKey = ev => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        closeImageLightbox();
      } else if (ev.key === "ArrowLeft" && items.length > 1) {
        ev.preventDefault();
        showItem(index - 1);
      } else if (ev.key === "ArrowRight" && items.length > 1) {
        ev.preventDefault();
        showItem(index + 1);
      }
    };

    bg.addEventListener("click", ev => {
      if (ev.target === bg) closeImageLightbox();
    });
    closeBtn.onclick = closeImageLightbox;
    bg.querySelector(".lb-prev")?.addEventListener("click", () => showItem(index - 1));
    bg.querySelector(".lb-next")?.addEventListener("click", () => showItem(index + 1));
    document.addEventListener("keydown", onKey, true);

    document.body.appendChild(bg);
    lightboxState = { el: bg, onKey, prevFocus };
    closeBtn.focus();
    showItem(index);
  }

  window.ImageStore = ImageStore;
  window.renderImgTag = renderImgTag;
  window.hydrateImages = hydrateImages;
  window.hydrateSvgImages = hydrateSvgImages;
  window.openImageLightbox = openImageLightbox;
  window.closeImageLightbox = closeImageLightbox;
  window.askText = askText;
})();
