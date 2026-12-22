/* =====================================================================
   3B. GESTOR DE PERFILES EN profiles/ Y DATOS SEGMENTADOS [v.2.9]
   Cada perfil vive en profiles/<id>/ con datos segmentados por tipo:
     profiles/<id>/profile.json       [manifiesto y fecha]
     profiles/<id>/bundle.js          [espejo para file:// sin CORS]
     profiles/<id>/data/meta.json     [ajustes, carpetas, tipos, colores]
     profiles/<id>/data/personajes.json, facciones.json, lugares.json…
     profiles/<id>/data/timelines.json, tree.json, maps.json
     profiles/<id>/media/{images,videos,audio,models}/
   ===================================================================== */
(() => {
  const BASE_SEGMENT_NAMES = {
    personaje: "personajes",
    lugar: "lugares",
    nave: "naves",
    faccion: "facciones",
    tecnologia: "tecnologias",
    especie: "especies",
    evento: "eventos",
    otro: "otros"
  };
  const RESERVED_SEGMENTS = new Set(["meta", "timelines", "tree", "maps", "profile"]);

  let repoRootHandle = null;
  let repoName = "";
  let diskProfileIds = new Set();
  let syncTimer = null;
  let registry = {
    activeId: "default",
    autoSync: true,
    profiles: [
      { id: "default", name: "Default [Demo]", description: "Perfil público incluido en el repositorio.", publish: true, updatedAt: 0, lastRepoSyncAt: 0 }
    ]
  };

  // Registros para carga sin servidor [file://]
  let fileIndexPayload = null;
  const fileBundles = new Map();
  window.__ARCHIVO_REGISTER_PROFILES_INDEX__ = payload => { fileIndexPayload = payload || null; };
  window.__ARCHIVO_REGISTER_PROFILE_BUNDLE__ = (id, payload) => {
    if (id && payload) fileBundles.set(String(id), payload);
  };

  /* ---------- Utilidades de slug y segmentación ---------- */
  function slugifyProfileId(raw) {
    const folded = String(raw || "").normalize("NFD").replace(/\p{Diacritic}/gu, "");
    const clean = folded.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 36);
    return clean || "perfil";
  }

  function slugifySegment(raw) {
    const folded = String(raw || "").normalize("NFD").replace(/\p{Diacritic}/gu, "");
    let clean = folded.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 32) || "otros";
    if (RESERVED_SEGMENTS.has(clean)) clean = `${clean}-fichas`;
    return clean;
  }

  function computeSegmentFilenameMap(entryTypes) {
    const map = new Map(); // typeId -> "data/<slug>.json"
    const used = new Set();
    const types = Array.isArray(entryTypes) ? entryTypes : [];

    types.forEach(t => {
      if (!t || !t.id) return;
      let base = BASE_SEGMENT_NAMES[t.id] || slugifySegment(t.label || t.id);
      let candidate = base;
      let n = 2;
      while (used.has(candidate)) {
        candidate = `${base}-${n++}`;
      }
      used.add(candidate);
      map.set(t.id, `data/${candidate}.json`);
    });
    return map;
  }

  /* Divide db completo en manifiesto profile.json + archivos data/*.json + bundle.js */
  function segmentProfileData(targetDB, meta) {
    const norm = normalizeDB(targetDB);
    const updatedAt = norm.updatedAt || Date.now();
    const pId = slugifyProfileId(meta?.id || "default");
    const pName = String(meta?.name || pId).trim().slice(0, 48) || pId;
    const pDesc = String(meta?.description || "").trim().slice(0, 180);

    const fileMapByType = computeSegmentFilenameMap(norm.entryTypes);
    const groups = new Map(); // filePath -> { typeId, label, entries: [] }

    // Garantiza agrupación ordenada según entryTypes
    norm.entryTypes.forEach(t => {
      const f = fileMapByType.get(t.id) || "data/otros.json";
      if (!groups.has(f)) groups.set(f, { typeId: t.id, label: t.label, file: f, entries: [] });
    });

    norm.entries.forEach(e => {
      const tid = e.typeId || "otro";
      let f = fileMapByType.get(tid);
      if (!f) {
        f = "data/otros.json";
        if (!groups.has(f)) groups.set(f, { typeId: "otro", label: "Otro", file: f, entries: [] });
      }
      groups.get(f).entries.push(e);
    });

    const entryManifestList = [];
    const files = {};

    // Solo escribimos archivos de categoría que tengan al menos 1 ficha [mantiene data/ limpio]
    groups.forEach(g => {
      if (!g.entries.length) return;
      entryManifestList.push({
        typeId: g.typeId,
        label: g.label,
        file: g.file,
        count: g.entries.length
      });
      files[g.file] = JSON.stringify(g.entries, null, 2) + "\n";
    });

    const metaObj = {
      settings: norm.settings,
      folders: norm.folders,
      entryTypes: norm.entryTypes,
      relationColors: norm.relationColors
    };
    files["data/meta.json"] = JSON.stringify(metaObj, null, 2) + "\n";
    files["data/timelines.json"] = JSON.stringify(norm.timelines || [], null, 2) + "\n";
    files["data/tree.json"] = JSON.stringify(norm.tree || emptyTree(), null, 2) + "\n";
    files["data/maps.json"] = JSON.stringify(norm.maps || emptyMaps(), null, 2) + "\n";

    const manifest = {
      formato: "archivo-lore-profile",
      version: "2.9",
      id: pId,
      name: pName,
      description: pDesc,
      updatedAt,
      files: {
        meta: "data/meta.json",
        entries: entryManifestList,
        timelines: "data/timelines.json",
        tree: "data/tree.json",
        maps: "data/maps.json"
      }
    };
    files["profile.json"] = JSON.stringify(manifest, null, 2) + "\n";

    const bundleObj = { profile: manifest, db: { ...norm, updatedAt } };
    files["bundle.js"] = formatProfileBundleJs(pId, manifest, bundleObj.db);

    return { manifest, files };
  }

  function formatProfileBundleJs(profileId, manifest, dbObj) {
    const cleanId = slugifyProfileId(profileId || manifest?.id || "default");
    const bundleObj = { profile: manifest, db: dbObj };
    return (
      "/* Espejo autogenerado para apertura local sin servidor [file://] — Sincronizado con data/*.json */\n" +
      `window.__ARCHIVO_REGISTER_PROFILE_BUNDLE__ && window.__ARCHIVO_REGISTER_PROFILE_BUNDLE__(${JSON.stringify(cleanId)}, ${JSON.stringify(bundleObj)});\n`
    );
  }

  function parseBundlePayload(bundleText) {
    if (typeof bundleText !== "string" || !bundleText.trim()) return null;
    const marker = "__ARCHIVO_REGISTER_PROFILE_BUNDLE__(";
    const start = bundleText.indexOf(marker);
    if (start === -1) return null;
    const comma = bundleText.indexOf(",", start + marker.length);
    const end = bundleText.lastIndexOf(");");
    if (comma === -1 || end === -1 || end <= comma) return null;
    try {
      return JSON.parse(bundleText.slice(comma + 1, end).trim());
    } catch (e) {
      return null;
    }
  }

  /* Reconstruye db completo desde manifiesto profile.json y un mapa de textos JSON */
  function assembleProfileData(manifest, jsonByRelPath) {
    if (!manifest || typeof manifest !== "object") return null;
    const filesDef = manifest.files || {};
    const meta = jsonByRelPath.get(filesDef.meta || "data/meta.json") || {};
    const timelines = jsonByRelPath.get(filesDef.timelines || "data/timelines.json") || [];
    const tree = jsonByRelPath.get(filesDef.tree || "data/tree.json") || emptyTree();
    const maps = jsonByRelPath.get(filesDef.maps || "data/maps.json") || emptyMaps();

    const entries = [];
    const seenIds = new Set();
    const entrySpecs = Array.isArray(filesDef.entries) ? filesDef.entries : [];
    entrySpecs.forEach(spec => {
      const rel = typeof spec === "string" ? spec : spec?.file;
      if (!rel) return;
      const arr = jsonByRelPath.get(rel);
      if (!Array.isArray(arr)) return;
      arr.forEach(e => {
        if (!e || typeof e !== "object") return;
        const eid = e.id ? String(e.id) : "";
        if (eid && seenIds.has(eid)) return;
        if (eid) seenIds.add(eid);
        entries.push(e);
      });
    });

    return normalizeDB({
      entries,
      folders: Array.isArray(meta.folders) ? meta.folders : [],
      timelines: Array.isArray(timelines) ? timelines : [],
      entryTypes: Array.isArray(meta.entryTypes) ? meta.entryTypes : cloneDefaultTypes(),
      relationColors: meta.relationColors && typeof meta.relationColors === "object" ? meta.relationColors : { ...DEFAULT_REL_COLORS },
      tree,
      maps,
      settings: meta.settings && typeof meta.settings === "object" ? meta.settings : {},
      updatedAt: Number(manifest.updatedAt) || 0
    });
  }

  /* ---------- Lectura de repositorio [HTTP / GitHub Pages y file://] ---------- */
  function isHttpProtocol() {
    return location.protocol === "http:" || location.protocol === "https:";
  }

  function loadScriptOnce(src) {
    return new Promise(resolve => {
      const s = document.createElement("script");
      const sep = src.includes("?") ? "&" : "?";
      s.src = `${src}${sep}t=${Date.now()}`;
      let done = false;
      const finish = ok => {
        if (done) return;
        done = true;
        s.remove();
        resolve(ok);
      };
      s.onload = () => finish(true);
      s.onerror = () => finish(false);
      setTimeout(() => finish(false), 3500);
      document.head.appendChild(s);
    });
  }

  async function fetchJsonQuiet(url) {
    try {
      const resp = await fetch(url, { cache: "no-store" });
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  }

  async function loadPublishedIndexFromRepo() {
    if (isHttpProtocol()) {
      const idx = await fetchJsonQuiet("profiles/index.json");
      if (idx && Array.isArray(idx.profiles)) return idx;
    }
    fileIndexPayload = null;
    await loadScriptOnce("profiles/index.js");
    if (fileIndexPayload && Array.isArray(fileIndexPayload.profiles)) return fileIndexPayload;
    return null;
  }

  async function readProfileFromDiskHandle(profileId) {
    if (!repoRootHandle) return null;
    try {
      const profilesDir = await repoRootHandle.getDirectoryHandle("profiles");
      const pDir = await profilesDir.getDirectoryHandle(profileId);
      const manifestHandle = await pDir.getFileHandle("profile.json");
      const manifest = JSON.parse(await (await manifestHandle.getFile()).text());
      const dataDir = await pDir.getDirectoryHandle("data");

      const jsonMap = new Map();
      const filesToRead = new Set([
        manifest.files?.meta || "data/meta.json",
        manifest.files?.timelines || "data/timelines.json",
        manifest.files?.tree || "data/tree.json",
        manifest.files?.maps || "data/maps.json"
      ]);
      (manifest.files?.entries || []).forEach(spec => {
        const rel = typeof spec === "string" ? spec : spec?.file;
        if (rel) filesToRead.add(rel);
      });

      for (const rel of filesToRead) {
        const base = rel.replace(/^data\//, "");
        try {
          const fh = await dataDir.getFileHandle(base);
          jsonMap.set(rel, JSON.parse(await (await fh.getFile()).text()));
        } catch (e) {}
      }
      const assembled = assembleProfileData(manifest, jsonMap);
      return assembled ? { manifest, db: assembled, source: "disk" } : null;
    } catch (e) {
      // Respaldo: datos.json plano dentro de profiles/<id>/
      try {
        const profilesDir = await repoRootHandle.getDirectoryHandle("profiles");
        const pDir = await profilesDir.getDirectoryHandle(profileId);
        const fh = await pDir.getFileHandle("datos.json");
        const parsed = JSON.parse(await (await fh.getFile()).text());
        return { manifest: { id: profileId, name: profileId, updatedAt: parsed.updatedAt || 0 }, db: normalizeDB(parsed), source: "disk" };
      } catch (e2) {
        return null;
      }
    }
  }

  async function loadProfileFromRepo(profileId) {
    // 1. Si hay carpeta vinculada, leer directo de disco [sin CORS]
    if (repoRootHandle) {
      const fromDisk = await readProfileFromDiskHandle(profileId);
      if (fromDisk) return fromDisk;
    }

    // 2. En HTTP / GitHub Pages: leer profile.json + data/*.json en paralelo
    if (isHttpProtocol()) {
      const base = `profiles/${profileId}`;
      const manifest = await fetchJsonQuiet(`${base}/profile.json`);
      if (manifest && manifest.files) {
        const relPaths = [
          manifest.files.meta || "data/meta.json",
          manifest.files.timelines || "data/timelines.json",
          manifest.files.tree || "data/tree.json",
          manifest.files.maps || "data/maps.json",
          ...(manifest.files.entries || []).map(s => (typeof s === "string" ? s : s?.file)).filter(Boolean)
        ];
        const jsonMap = new Map();
        await Promise.all(relPaths.map(async rel => {
          const parsed = await fetchJsonQuiet(`${base}/${rel}`);
          if (parsed !== null) jsonMap.set(rel, parsed);
        }));
        const assembled = assembleProfileData(manifest, jsonMap);
        if (assembled) return { manifest, db: assembled, source: "http" };
      }
      // Respaldo HTTP si el usuario guardó un datos.json único
      const flat = await fetchJsonQuiet(`${base}/datos.json`);
      if (flat && Array.isArray(flat.entries)) {
        return { manifest: { id: profileId, name: profileId, updatedAt: flat.updatedAt || 0 }, db: normalizeDB(flat), source: "http" };
      }
    }

    // 3. En file:// [doble clic en index.html]: cargar espejo bundle.js
    fileBundles.delete(profileId);
    await loadScriptOnce(`profiles/${profileId}/bundle.js`);
    const bundled = fileBundles.get(profileId);
    if (bundled && bundled.db) {
      return {
        manifest: bundled.profile || { id: profileId, name: profileId, updatedAt: bundled.db.updatedAt || 0 },
        db: normalizeDB(bundled.db),
        source: "bundle"
      };
    }
    return null;
  }

  /* ---------- Escritura en disco [profiles/<id>/ + profiles/index.*] ---------- */
  async function writeTextFile(dirHandle, filename, content) {
    const fh = await dirHandle.getFileHandle(filename, { create: true });
    const w = await fh.createWritable();
    await w.write(content);
    await w.close();
  }

  async function writePublicIndexToDisk() {
    if (!repoRootHandle) return;
    try {
      const profilesDir = await repoRootHandle.getDirectoryHandle("profiles", { create: true });
      const pubList = registry.profiles
        .filter(p => p.publish)
        .map(p => ({
          id: p.id,
          name: p.name,
          description: p.description || "",
          updatedAt: p.updatedAt || Date.now()
        }));
      if (!pubList.some(p => p.id === "default")) {
        const def = registry.profiles.find(p => p.id === "default");
        if (def) pubList.unshift({ id: "default", name: def.name, description: def.description || "", updatedAt: def.updatedAt || Date.now() });
      }
      const indexObj = {
        version: "2.9",
        defaultProfile: pubList.some(p => p.id === "default") ? "default" : (pubList[0]?.id || "default"),
        profiles: pubList
      };
      await writeTextFile(profilesDir, "index.json", JSON.stringify(indexObj, null, 2) + "\n");
      await writeTextFile(
        profilesDir,
        "index.js",
        "/* Índice de perfiles públicos para apertura local sin servidor [file://] */\n" +
        `window.__ARCHIVO_REGISTER_PROFILES_INDEX__ && window.__ARCHIVO_REGISTER_PROFILES_INDEX__(${JSON.stringify(indexObj)});\n`
      );
    } catch (e) {}
  }

  async function writeProfileSegmentedToDisk(profileId, targetDB) {
    if (!repoRootHandle) return false;
    const meta = getProfileMeta(profileId) || { id: profileId, name: profileId, description: "" };
    const { manifest, files } = segmentProfileData(targetDB, meta);

    const profilesDir = await repoRootHandle.getDirectoryHandle("profiles", { create: true });
    const pDir = await profilesDir.getDirectoryHandle(profileId, { create: true });
    const dataDir = await pDir.getDirectoryHandle("data", { create: true });
    const mediaDir = await pDir.getDirectoryHandle("media", { create: true });
    for (const sub of ["images", "videos", "audio", "models"]) {
      await mediaDir.getDirectoryHandle(sub, { create: true });
    }

    // Escribe profile.json, bundle.js y cada archivo data/*.json
    await writeTextFile(pDir, "profile.json", files["profile.json"]);
    await writeTextFile(pDir, "bundle.js", files["bundle.js"]);

    const expectedDataNames = new Set();
    for (const [rel, text] of Object.entries(files)) {
      if (!rel.startsWith("data/")) continue;
      const fname = rel.slice("data/".length);
      expectedDataNames.add(fname);
      await writeTextFile(dataDir, fname, text);
    }

    // Elimina archivos .json obsoletos en data/ [p. ej. categorías que se quedaron vacías]
    try {
      for await (const [fname, handle] of dataDir.entries()) {
        if (handle.kind === "file" && fname.endsWith(".json") && !expectedDataNames.has(fname)) {
          await dataDir.removeEntry(fname);
        }
      }
    } catch (e) {}

    diskProfileIds.add(profileId);
    meta.updatedAt = manifest.updatedAt;
    meta.lastRepoSyncAt = manifest.updatedAt;
    await saveRegistry();
    await writePublicIndexToDisk();
    return manifest;
  }

  /* ---------- Registro de perfiles en IndexedDB ---------- */
  function getProfileMeta(id) {
    return registry.profiles.find(p => p.id === id) || null;
  }

  function ensureProfileMeta(meta) {
    const cleanId = slugifyProfileId(meta?.id || "default");
    let existing = getProfileMeta(cleanId);
    if (!existing) {
      existing = {
        id: cleanId,
        name: String(meta?.name || cleanId).trim().slice(0, 48) || cleanId,
        description: String(meta?.description || "").trim().slice(0, 180),
        publish: cleanId === "default" ? true : Boolean(meta?.publish),
        updatedAt: Number(meta?.updatedAt) || 0,
        lastRepoSyncAt: Number(meta?.lastRepoSyncAt) || 0
      };
      registry.profiles.push(existing);
    } else {
      if (meta?.name && existing.name === existing.id) existing.name = String(meta.name).trim().slice(0, 48);
      if (meta?.description && !existing.description) existing.description = String(meta.description).trim().slice(0, 180);
      if (typeof meta?.publish === "boolean") existing.publish = meta.publish;
    }
    return existing;
  }

  async function saveRegistry() {
    await idbStatePut(PROFILES_REG_KEY, registry);
  }

  async function scanProfilesOnDisk() {
    diskProfileIds.clear();
    if (!repoRootHandle) return 0;
    try {
      const profilesDir = await repoRootHandle.getDirectoryHandle("profiles", { create: true });
      for await (const [name, handle] of profilesDir.entries()) {
        if (handle.kind !== "directory" || name.startsWith(".")) continue;
        const cleanId = slugifyProfileId(name);
        if (cleanId !== name) continue;
        diskProfileIds.add(cleanId);
        let pName = cleanId === "default" ? "Default [Demo]" : cleanId;
        let pDesc = "";
        let pUpd = 0;
        try {
          const mh = await handle.getFileHandle("profile.json");
          const parsed = JSON.parse(await (await mh.getFile()).text());
          if (parsed.name) pName = parsed.name;
          if (parsed.description) pDesc = parsed.description;
          if (parsed.updatedAt) pUpd = Number(parsed.updatedAt) || 0;
        } catch (e) {}
        ensureProfileMeta({ id: cleanId, name: pName, description: pDesc, publish: cleanId === "default" ? true : undefined, updatedAt: pUpd });
      }
      await saveRegistry();
      return diskProfileIds.size;
    } catch (e) {
      return 0;
    }
  }

  function hasMeaningfulData(d) {
    if (!d || typeof d !== "object") return false;
    return (Array.isArray(d.entries) && d.entries.length > 0) ||
           (Array.isArray(d.timelines) && d.timelines.length > 0) ||
           (Array.isArray(d.maps?.items) && d.maps.items.length > 0) ||
           (Array.isArray(d.tree?.boards) && d.tree.boards.some(b => (b.nodes || []).length > 0));
  }

  /* ---------- API pública ProfileStore ---------- */
  const ProfileStore = {
    slugifyProfileId,
    segmentProfileData,
    assembleProfileData,

    getActiveProfileId() {
      return registry.activeId || "default";
    },

    getActiveProfileMeta() {
      return getProfileMeta(registry.activeId) || registry.profiles[0];
    },

    listProfiles() {
      return registry.profiles.slice();
    },

    isRepoConnected() {
      return Boolean(repoRootHandle);
    },

    getRepoName() {
      return repoName;
    },

    isAutoSyncEnabled() {
      return registry.autoSync !== false;
    },

    isProfileOnDisk(id) {
      return diskProfileIds.has(id);
    },

    /* Comprueba si profiles/<id>/bundle.js coincide con la fuente de verdad en disco (profile.json + data/*.json) */
    async checkBundleStatus(profileId) {
      const cleanId = slugifyProfileId(profileId);
      if (!repoRootHandle) return { profileId: cleanId, state: "unlinked" };
      const fromDisk = await readProfileFromDiskHandle(cleanId);
      if (!fromDisk || !fromDisk.manifest || !fromDisk.manifest.files) {
        return { profileId: cleanId, state: "no-disk" };
      }
      let bundleText = "";
      try {
        const profilesDir = await repoRootHandle.getDirectoryHandle("profiles");
        const pDir = await profilesDir.getDirectoryHandle(cleanId);
        const bh = await pDir.getFileHandle("bundle.js");
        bundleText = await (await bh.getFile()).text();
      } catch (e) {
        return { profileId: cleanId, state: "missing" };
      }
      const actual = parseBundlePayload(bundleText);
      if (!actual) return { profileId: cleanId, state: "stale" };
      const expected = {
        profile: fromDisk.manifest,
        db: { ...fromDisk.db, updatedAt: Number(fromDisk.manifest.updatedAt) || 0 }
      };
      const same = JSON.stringify(actual) === JSON.stringify(expected);
      return { profileId: cleanId, state: same ? "ok" : "stale" };
    },

    /* Regenera exclusivamente profiles/<id>/bundle.js a partir de profile.json + data/*.json [sin modificar JSON ni IDB] */
    async regenerateBundleFromDisk(profileId) {
      const cleanId = slugifyProfileId(profileId);
      if (!repoRootHandle) throw new Error("Vincula primero la carpeta raíz del proyecto");
      const fromDisk = await readProfileFromDiskHandle(cleanId);
      if (!fromDisk || !fromDisk.manifest || !fromDisk.manifest.files) {
        throw new Error(`No se encontró profile.json válido en profiles/${cleanId}/`);
      }
      const profilesDir = await repoRootHandle.getDirectoryHandle("profiles");
      const pDir = await profilesDir.getDirectoryHandle(cleanId);
      const dbObj = { ...fromDisk.db, updatedAt: Number(fromDisk.manifest.updatedAt) || 0 };
      const bundleText = formatProfileBundleJs(cleanId, fromDisk.manifest, dbObj);
      await writeTextFile(pDir, "bundle.js", bundleText);
      return true;
    },

    /* Parsea un ZIP segmentado [profiles/<id>/profile.json + data/*.json] */
    parseSegmentedZipMap(zipMap) {
      const dec = new TextDecoder("utf-8");
      let manifestKey = "";
      for (const name of zipMap.keys()) {
        if (/(?:^|\/)profile\.json$/i.test(name)) {
          manifestKey = name;
          break;
        }
      }
      if (!manifestKey) return null;
      const prefix = manifestKey.slice(0, manifestKey.length - "profile.json".length);
      const manifest = JSON.parse(dec.decode(zipMap.get(manifestKey)));
      if (!manifest || manifest.formato !== "archivo-lore-profile" || !manifest.files) return null;

      const jsonMap = new Map();
      const needed = [
        manifest.files.meta || "data/meta.json",
        manifest.files.timelines || "data/timelines.json",
        manifest.files.tree || "data/tree.json",
        manifest.files.maps || "data/maps.json",
        ...(manifest.files.entries || []).map(s => (typeof s === "string" ? s : s?.file)).filter(Boolean)
      ];
      needed.forEach(rel => {
        const bytes = zipMap.get(prefix + rel);
        if (bytes) {
          try { jsonMap.set(rel, JSON.parse(dec.decode(bytes))); } catch (e) {}
        }
      });
      const assembled = assembleProfileData(manifest, jsonMap);
      return assembled ? { manifest, db: assembled } : null;
    },

    /* Inicialización al arrancar index.html */
    async init() {
      await initStorage();

      // 1. Cargar registro local de perfiles o migrar desde clave heredada "main"
      const savedReg = await idbStateGet(PROFILES_REG_KEY);
      if (savedReg && Array.isArray(savedReg.profiles) && savedReg.profiles.length) {
        registry = {
          activeId: slugifyProfileId(savedReg.activeId || "default"),
          autoSync: savedReg.autoSync !== false,
          profiles: savedReg.profiles.map(p => ({
            id: slugifyProfileId(p.id),
            name: String(p.name || p.id).trim().slice(0, 48),
            description: String(p.description || "").trim().slice(0, 180),
            publish: Boolean(p.publish),
            updatedAt: Number(p.updatedAt) || 0,
            lastRepoSyncAt: Number(p.lastRepoSyncAt) || 0
          }))
        };
      } else {
        // Primera vez en v.2.9: comprobar si existen datos previos en clave "main"
        const legacy = await idbStateGet(STATE_KEY);
        registry = {
          activeId: "default",
          autoSync: true,
          profiles: [
            { id: "default", name: "Default [Demo]", description: "Perfil público incluido en el repositorio.", publish: true, updatedAt: 0, lastRepoSyncAt: 0 }
          ]
        };
        if (legacy && hasMeaningfulData(legacy)) {
          const normLegacy = normalizeDB(legacy);
          normLegacy.updatedAt = normLegacy.updatedAt || Date.now();
          await idbStatePut(profileStateKey("local"), normLegacy);
          const localTitle = normLegacy.settings?.appTitle && normLegacy.settings.appTitle !== "Archivo"
            ? `${normLegacy.settings.appTitle} [local]`
            : "Mi Archivo [local]";
          registry.profiles.unshift({
            id: "local",
            name: localTitle,
            description: "Migrado automáticamente desde tu almacén local anterior.",
            publish: false,
            updatedAt: normLegacy.updatedAt,
            lastRepoSyncAt: 0
          });
          registry.activeId = "local";
        }
        await saveRegistry();
      }

      // 2. Descubrir perfiles públicos publicados en el repositorio [profiles/index.json o index.js]
      const repoIdx = await loadPublishedIndexFromRepo();
      if (repoIdx && Array.isArray(repoIdx.profiles)) {
        repoIdx.profiles.forEach(rp => {
          if (!rp || !rp.id) return;
          ensureProfileMeta({
            id: rp.id,
            name: rp.name || rp.id,
            description: rp.description || "",
            publish: true,
            updatedAt: Number(rp.updatedAt) || 0
          });
        });
      }

      // 3. Permitir abrir perfil concreto por parámetro URL [?profile=nombre]
      const urlProfile = new URLSearchParams(location.search).get("profile");
      if (urlProfile) {
        const cleanUrlId = slugifyProfileId(urlProfile);
        ensureProfileMeta({ id: cleanUrlId, name: cleanUrlId, publish: cleanUrlId === "default" });
        registry.activeId = cleanUrlId;
      }

      if (!getProfileMeta(registry.activeId)) {
        registry.activeId = registry.profiles[0]?.id || "default";
      }

      await saveRegistry();
      return ProfileStore.loadProfileData(registry.activeId, { silentSync: true });
    },

    /* Carga un perfil combinando IndexedDB y los archivos segmentados del repositorio */
    async loadProfileData(profileId, opts = {}) {
      const cleanId = slugifyProfileId(profileId);
      const meta = ensureProfileMeta({ id: cleanId, name: cleanId });
      registry.activeId = cleanId;
      setActiveStorageProfileId(cleanId);
      if (typeof MediaStore !== "undefined" && typeof MediaStore.setActiveProfile === "function") {
        await MediaStore.setActiveProfile(cleanId);
      }

      const localRaw = await idbStateGet(profileStateKey(cleanId));
      const localDB = localRaw ? normalizeDB(localRaw) : null;
      const repoPack = await loadProfileFromRepo(cleanId);

      let chosen = null;
      let loadedFromRepo = false;

      if (repoPack && !localDB) {
        // Dispositivo nuevo o GitHub Pages: carga directa desde el repositorio
        chosen = repoPack.db;
        loadedFromRepo = true;
      } else if (repoPack && localDB) {
        const repoTime = Number(repoPack.manifest?.updatedAt || repoPack.db.updatedAt) || 0;
        const localTime = Number(localDB.updatedAt) || 0;
        const lastSync = Number(meta.lastRepoSyncAt) || 0;

        if (opts.forceRepo) {
          chosen = repoPack.db;
          loadedFromRepo = true;
        } else if (repoTime > localTime && localTime <= lastSync) {
          // Sin ediciones locales pendientes y el repo está más nuevo [p. ej. tras git pull]
          chosen = repoPack.db;
          loadedFromRepo = true;
        } else if (repoTime > localTime && localTime > lastSync && !opts.silentSync) {
          // Ambos tienen cambios: preguntar al usuario
          const useRepo = confirm(
            `El perfil «${meta.name}» tiene una versión más reciente en el repositorio.\n\nPulsa Aceptar para cargar la versión del repositorio o Cancelar para conservar tu borrador local.`
          );
          chosen = useRepo ? repoPack.db : localDB;
          loadedFromRepo = useRepo;
        } else {
          chosen = localDB;
        }
      } else if (localDB) {
        chosen = localDB;
      } else {
        chosen = emptyDB();
      }

      if (loadedFromRepo) {
        if (repoPack.manifest?.name && meta.name === meta.id) meta.name = repoPack.manifest.name;
        meta.updatedAt = chosen.updatedAt || Date.now();
        meta.lastRepoSyncAt = meta.updatedAt;
        await idbStatePut(profileStateKey(cleanId), chosen);
      }
      await saveRegistry();

      if (repoRootHandle) {
        setStatus(`Perfil «${meta.name}» · repo vinculado`);
      } else if (loadedFromRepo) {
        setStatus(`Perfil «${meta.name}» cargado del repositorio`);
      } else {
        setStatus(`Guardado local [${meta.name}]`);
      }

      return chosen;
    },

    /* Vincula la carpeta raíz Proyecto-Archivo-Lore/ [compartida con MediaStore] */
    async attachRepoRootHandle(handle, opts = {}) {
      if (!handle) return false;
      repoRootHandle = handle;
      repoName = handle.name || "repositorio";
      await scanProfilesOnDisk();
      if (typeof MediaStore !== "undefined" && typeof MediaStore.setActiveProfile === "function") {
        await MediaStore.setActiveProfile(registry.activeId, repoRootHandle);
      }
      refreshProfileSelect();
      if (!opts.silent) {
        showToast(`Repositorio «${repoName}» vinculado [${diskProfileIds.size} perfil${diskProfileIds.size === 1 ? "" : "es"} en profiles/]`);
      }
      setStatus(`Repositorio «${repoName}» vinculado [${registry.activeId}]`);
      return true;
    },

    async connectRepoFolder() {
      if (typeof window.showDirectoryPicker !== "function") {
        showToast("Tu navegador no soporta vinculación directa de carpetas [usa Chrome/Edge o exporta el perfil en .zip]");
        return false;
      }
      try {
        const picked = await window.showDirectoryPicker({ mode: "readwrite" });
        return await ProfileStore.attachRepoRootHandle(picked);
      } catch (err) {
        if (err && err.name !== "AbortError") showToast("No se pudo vincular la carpeta del repositorio");
        return false;
      }
    },

    disconnectRepo() {
      repoRootHandle = null;
      repoName = "";
      diskProfileIds.clear();
      clearTimeout(syncTimer);
      if (typeof MediaStore !== "undefined" && typeof MediaStore.disconnectFolder === "function") {
        MediaStore.disconnectFolder(true);
      }
      setStatus(`Guardado local [${registry.activeId}]`);
      showToast("Carpeta del repositorio desvinculada");
    },

    /* Llamado automáticamente por persistNow() al guardar cambios en IndexedDB */
    onLocalPersisted(profileId, targetDB) {
      const meta = getProfileMeta(profileId);
      if (meta) {
        meta.updatedAt = targetDB?.updatedAt || Date.now();
        saveRegistry();
      }
      if (repoRootHandle && registry.autoSync !== false) {
        setStatus(`Guardado [${profileId}] · sincronizando disco…`, true);
        clearTimeout(syncTimer);
        syncTimer = setTimeout(() => {
          ProfileStore.syncActiveToDisk({ notify: false });
        }, 420);
      } else {
        setStatus(`Guardado local [${meta?.name || profileId}]`);
      }
    },

    async syncActiveToDisk(opts = {}) {
      if (!repoRootHandle) {
        if (opts.notify) showToast("Vincula primero la carpeta raíz del repositorio");
        return false;
      }
      try {
        const pid = registry.activeId;
        const manifest = await writeProfileSegmentedToDisk(pid, db);
        const segCount = (manifest.files?.entries?.length || 0) + 4;
        setStatus(`Sincronizado en profiles/${pid}/ [${segCount} JSON]`);
        if (opts.notify) {
          showToast(`Sincronizado en profiles/${pid}/data/ [${segCount} archivos + bundle.js]`);
        }
        return true;
      } catch (err) {
        setStatus("Error sincronizando con disco", true);
        if (opts.notify) showToast("No se pudo escribir en la carpeta profiles/");
        return false;
      }
    },

    async switchProfile(nextId, opts = {}) {
      const cleanId = slugifyProfileId(nextId);
      if (!cleanId) return false;
      if (cleanId === registry.activeId && !opts.force) return false;

      // Guarda el perfil actual antes de cambiar
      await persistNow();
      clearTimeout(syncTimer);
      if (repoRootHandle && registry.autoSync !== false) {
        await ProfileStore.syncActiveToDisk({ notify: false });
      }

      const nextDB = await ProfileStore.loadProfileData(cleanId, opts);
      db = normalizeDB(nextDB);
      if (typeof onProfileSwitched === "function") onProfileSwitched(cleanId);
      return true;
    },

    async createProfile({ name, id = "", description = "", publish = false, copyTypesFromCurrent = true, cloneCurrent = false } = {}) {
      const cleanName = String(name || "").trim().slice(0, 48);
      if (!cleanName) throw new Error("Escribe un nombre para el perfil");
      let baseId = slugifyProfileId(id || cleanName);
      if (baseId === "index") baseId = "perfil-index";
      let finalId = baseId;
      let n = 2;
      while (getProfileMeta(finalId)) finalId = `${baseId}-${n++}`;

      const now = Date.now();
      let initialDB;
      if (cloneCurrent) {
        initialDB = normalizeDB(JSON.parse(JSON.stringify(db)));
        initialDB.updatedAt = now;
      } else {
        initialDB = emptyDB();
        initialDB.updatedAt = now;
        initialDB.settings.appTitle = cleanName;
        initialDB.settings.theme = db.settings?.theme || "editorial";
        if (copyTypesFromCurrent && Array.isArray(db.entryTypes)) {
          initialDB.entryTypes = JSON.parse(JSON.stringify(db.entryTypes));
          initialDB.relationColors = { ...db.relationColors };
        }
      }

      const meta = {
        id: finalId,
        name: cleanName,
        description: String(description || "").trim().slice(0, 180),
        publish: Boolean(publish),
        updatedAt: now,
        lastRepoSyncAt: 0
      };
      registry.profiles.push(meta);
      await idbStatePut(profileStateKey(finalId), initialDB);
      await saveRegistry();
      if (repoRootHandle) {
        await writeProfileSegmentedToDisk(finalId, initialDB);
      }
      await ProfileStore.switchProfile(finalId, { force: true });
      showToast(`Perfil «${cleanName}» creado [profiles/${finalId}/]`);
      return meta;
    },

    async renameProfile(profileId, newName) {
      const meta = getProfileMeta(profileId);
      const clean = String(newName || "").trim().slice(0, 48);
      if (!meta || !clean) return false;
      meta.name = clean;
      await saveRegistry();
      if (repoRootHandle && diskProfileIds.has(profileId)) {
        const targetData = profileId === registry.activeId ? db : normalizeDB(await idbStateGet(profileStateKey(profileId)) || emptyDB());
        await writeProfileSegmentedToDisk(profileId, targetData);
      }
      refreshProfileSelect();
      return true;
    },

    async setProfilePublish(profileId, publish) {
      const meta = getProfileMeta(profileId);
      if (!meta) return;
      meta.publish = profileId === "default" ? true : Boolean(publish);
      await saveRegistry();
      if (repoRootHandle) await writePublicIndexToDisk();
    },

    async setAutoSync(enabled) {
      registry.autoSync = Boolean(enabled);
      await saveRegistry();
    },

    async deleteProfile(profileId) {
      if (profileId === "default") {
        showToast("El perfil «default» no se puede eliminar");
        return false;
      }
      if (registry.profiles.length <= 1) {
        showToast("Debe quedar al menos un perfil activo");
        return false;
      }
      registry.profiles = registry.profiles.filter(p => p.id !== profileId);
      await idbStateDelete(profileStateKey(profileId));
      await saveRegistry();
      if (repoRootHandle) await writePublicIndexToDisk();
      if (registry.activeId === profileId) {
        const fallback = registry.profiles[0]?.id || "default";
        await ProfileStore.switchProfile(fallback, { force: true });
      } else {
        refreshProfileSelect();
      }
      showToast(`Perfil «${profileId}» eliminado del almacén local`);
      return true;
    },

    /* Exporta el perfil activo [o indicado] como ZIP segmentado listo para descomprimir en profiles/ */
    async exportProfileZip(profileId = registry.activeId) {
      const meta = getProfileMeta(profileId) || { id: profileId, name: profileId, description: "" };
      const targetDB = profileId === registry.activeId
        ? db
        : normalizeDB(await idbStateGet(profileStateKey(profileId)) || emptyDB());
      const { files } = segmentProfileData(targetDB, meta);
      const enc = new TextEncoder();
      const zipEntries = [];

      for (const [rel, text] of Object.entries(files)) {
        zipEntries.push({ name: `profiles/${meta.id}/${rel}`, data: enc.encode(text) });
      }

      // Incluye imágenes de IndexedDB y archivos media/ del perfil dentro de profiles/<id>/media/
      if (typeof MediaStore !== "undefined") {
        const extra = await MediaStore.collectZipEntries(targetDB);
        extra.forEach(item => {
          const cleanName = item.name.startsWith("profiles/") ? item.name : `profiles/${meta.id}/${item.name}`;
          zipEntries.push({ name: cleanName, data: item.data });
        });
      }
      if (typeof ImageStore !== "undefined") {
        const usedIds = ImageStore.collectRefs(targetDB);
        for (const id of usedIds) {
          const blob = await ImageStore.getBlob(`img:${id}`, "med");
          if (!blob) continue;
          const ext = blob.type === "image/gif" ? "gif" : "webp";
          zipEntries.push({
            name: `profiles/${meta.id}/media/images/img-${id.slice(0, 12)}.${ext}`,
            data: new Uint8Array(await blob.arrayBuffer())
          });
        }
      }
      return ImageStore.buildZip(zipEntries);
    }
  };

  /* ---------- UI: Selector de perfil en barra lateral + Modal Gestor ---------- */
  function refreshProfileSelect() {
    const sel = document.querySelector("#profile-select");
    if (!sel) return;
    const activeId = ProfileStore.getActiveProfileId();
    sel.innerHTML = registry.profiles.map(p => {
      const tag = p.publish ? "" : " [local]";
      return `<option value="${esc(p.id)}"${p.id === activeId ? " selected" : ""}>${esc(p.name)}${tag}</option>`;
    }).join("");
  }

  function openProfilesModal() {
    const existing = document.querySelector(".modal-bg");
    if (existing && existing.dataset.locked !== "1") existing.remove();

    const bg = document.createElement("div");
    bg.className = "modal-bg";
    const bundleStates = new Map();
    let checkingBundles = false;

    const refreshBundleStates = async () => {
      if (!ProfileStore.isRepoConnected() || checkingBundles) return;
      checkingBundles = true;
      for (const p of registry.profiles) {
        if (!ProfileStore.isProfileOnDisk(p.id)) {
          bundleStates.delete(p.id);
          continue;
        }
        try {
          const st = await ProfileStore.checkBundleStatus(p.id);
          bundleStates.set(p.id, st.state);
        } catch (e) {}
      }
      checkingBundles = false;
      if (bg.isConnected) draw();
    };

    const draw = () => {
      const activeId = ProfileStore.getActiveProfileId();
      const activeMeta = ProfileStore.getActiveProfileMeta();
      const fsSupported = typeof window.showDirectoryPicker === "function";
      const segPreview = segmentProfileData(db, activeMeta);
      const segChips = [
        `meta.json`,
        ...segPreview.manifest.files.entries.map(e => `${e.file.replace(/^data\//, "")} [${e.count}]`),
        `timelines.json [${(db.timelines || []).length}]`,
        `tree.json`,
        `maps.json [${(db.maps?.items || []).length}]`
      ];
      const staleIds = registry.profiles
        .map(p => p.id)
        .filter(id => {
          const st = bundleStates.get(id);
          return st === "stale" || st === "missing";
        });

      bg.innerHTML = `
        <div class="modal-box wide profiles-modal" role="dialog" aria-modal="true" aria-label="Gestor de perfiles">
          <div class="media-modal-head">
            <h3>Perfiles y sincronización Git · <code>profiles/</code></h3>
            <button type="button" class="ghost" id="pm-close" style="padding:4px 10px">×</button>
          </div>

          <section class="media-folder-card${ProfileStore.isRepoConnected() ? " connected" : ""}">
            <div>
              <strong>${ProfileStore.isRepoConnected() ? `Repositorio vinculado: ${esc(ProfileStore.getRepoName())}/profiles/` : "Carpeta del repositorio [sin vincular]"}</strong>
              <div class="emoji-note" style="margin-top:2px">${ProfileStore.isRepoConnected()
                ? `Fuente de verdad en disco: <code>profiles/${esc(activeId)}/data/*.json</code> + <code>profile.json</code>. El espejo <code>bundle.js</code> se regenera automáticamente para <code>file://</code>.`
                : (fsSupported
                  ? "Vincula tu carpeta local <code>Proyecto-Archivo-Lore</code> para leer y guardar tus perfiles segmentados [<code>data/*.json</code> es la fuente de verdad; <code>bundle.js</code> es un espejo autogenerado para <code>file://</code>]."
                  : "Este navegador no ofrece sincronización directa con carpetas [File System Access API]. Usa <strong>Exportar perfil .zip</strong> e <strong>Importar .zip / .json</strong> para respaldar o mover tus perfiles sin perder datos.")}</div>
            </div>
            <div class="row" style="margin-top:8px;flex-wrap:wrap">
              ${ProfileStore.isRepoConnected() ? `
                <button type="button" id="pm-sync-now" style="padding:6px 12px;font-size:12px">Sincronizar ahora</button>
                <button type="button" class="ghost" id="pm-reload-disk" style="padding:6px 11px;font-size:12px">Cargar desde disco</button>
                <button type="button" class="ghost" id="pm-rescan" style="padding:6px 11px;font-size:12px">Reescanear profiles/</button>
                <button type="button" class="ghost" id="pm-import-zip" style="padding:6px 11px;font-size:12px">Importar .zip / .json</button>
                <button type="button" class="ghost danger-text" id="pm-unlink" style="padding:6px 11px;font-size:12px">Desvincular</button>
              ` : (fsSupported ? `
                <button type="button" id="pm-connect">Vincular carpeta del repositorio</button>
                <button type="button" class="ghost" id="pm-export-active" style="padding:6px 11px;font-size:12px">Exportar perfil .zip</button>
                <button type="button" class="ghost" id="pm-import-zip" style="padding:6px 11px;font-size:12px">Importar .zip / .json</button>
              ` : `
                <button type="button" id="pm-export-active" style="padding:6px 12px;font-size:12px">Exportar perfil .zip</button>
                <button type="button" class="ghost" id="pm-import-zip" style="padding:6px 11px;font-size:12px">Importar .zip / .json</button>
              `)}
            </div>
            ${ProfileStore.isRepoConnected() ? `
              <label class="field-check" style="margin-top:8px">
                <input type="checkbox" id="pm-autosync"${ProfileStore.isAutoSyncEnabled() ? " checked" : ""}>
                <span>Auto-sincronizar en disco al guardar cambios [recomendado]</span>
              </label>` : ""}
          </section>

          ${staleIds.length ? `
            <section class="media-folder-card" style="margin-top:10px;border-color:rgba(210,168,79,0.6)">
              <div class="row" style="justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <div class="emoji-note" style="margin:0"><strong>Aviso:</strong> el espejo <code>bundle.js</code> está desfasado o falta respecto a <code>data/*.json</code> en: <code>${staleIds.map(esc).join(", ")}</code>. En apertura <code>file://</code> no verás los cambios manuales del JSON hasta regenerarlo.</div>
                <button type="button" class="ghost" id="pm-regen-bundles" style="padding:5px 10px;font-size:12px">Regenerar bundle.js</button>
              </div>
            </section>` : ""}

          <div class="pm-segments-box">
            <div class="pm-sec-title">Archivos segmentados del perfil activo [<code>profiles/${esc(activeId)}/data/</code>]</div>
            <div class="pm-segment-chips">${segChips.map(c => `<code>${esc(c)}</code>`).join("")}</div>
          </div>

          <div class="pm-sec-title" style="margin-top:12px">Tus perfiles [${registry.profiles.length}]</div>
          <div class="pm-list">
            ${registry.profiles.map(p => {
              const isAct = p.id === activeId;
              const onDisk = ProfileStore.isProfileOnDisk(p.id);
              const bState = bundleStates.get(p.id);
              const bundleBadge = bState === "stale"
                ? '<span class="pm-badge priv" title="bundle.js no coincide con profile.json + data/*.json">bundle desfasado</span>'
                : (bState === "missing" ? '<span class="pm-badge priv" title="Falta bundle.js para apertura file://">falta bundle.js</span>' : "");
              return `
                <div class="pm-row${isAct ? " active" : ""}">
                  <div class="pm-row-main">
                    <div class="pm-row-head">
                      <strong>${esc(p.name)}</strong>
                      <code class="pm-id">profiles/${esc(p.id)}/</code>
                      <span class="pm-badge ${p.publish ? "pub" : "priv"}">${p.publish ? "Público [index.json]" : "Solo local"}</span>
                      ${onDisk ? '<span class="pm-badge disk">En disco</span>' : ""}
                      ${bundleBadge}
                    </div>
                    <div class="pm-row-sub">
                      <label class="field-check pm-pub-check">
                        <input type="checkbox" data-pm-pub="${esc(p.id)}"${p.publish ? " checked" : ""}${p.id === "default" ? " disabled" : ""}>
                        <span>Incluir en <code>profiles/index.json</code> para GitHub Pages${!p.publish && p.id !== "default" ? "" : (p.id !== "default" ? ` [añade <code>!profiles/${esc(p.id)}/</code> en .gitignore]` : "")}</span>
                      </label>
                    </div>
                  </div>
                  <div class="pm-row-acts">
                    ${isAct ? '<span class="pm-active-pill">Activo</span>' : `<button type="button" data-pm-open="${esc(p.id)}" style="padding:5px 10px;font-size:12px">Abrir</button>`}
                    <button type="button" class="ghost" data-pm-ren="${esc(p.id)}" title="Renombrar">✎</button>
                    <button type="button" class="ghost" data-pm-zip="${esc(p.id)}" title="Descargar carpeta segmentada .zip">↓ .zip</button>
                    ${p.id !== "default" ? `<button type="button" class="ghost danger-text" data-pm-del="${esc(p.id)}" title="Eliminar perfil local">×</button>` : ""}
                  </div>
                </div>`;
            }).join("")}
          </div>

          <section class="pm-create-box">
            <div class="pm-sec-title">Crear perfil nuevo</div>
            <div class="row" style="margin-top:6px;flex-wrap:wrap">
              <input id="pm-new-name" placeholder="Ej. Lyra, Campaña 2027, Borrador…" style="flex:1;min-width:180px">
              <button type="button" id="pm-create-empty" style="padding:7px 12px;font-size:12.5px">+ Crear vacío</button>
              <button type="button" class="ghost" id="pm-create-clone" style="padding:7px 12px;font-size:12.5px">Duplicar actual</button>
            </div>
            <div class="emoji-note">Los perfiles nuevos se crean como <strong>Solo local</strong> e ignorados automáticamente por <code>.gitignore</code> para no subir tus borradores privados a GitHub.</div>
          </section>
        </div>`;

      bg.querySelector("#pm-close").onclick = () => bg.remove();
      bg.querySelector("#pm-connect")?.addEventListener("click", async () => {
        if (await ProfileStore.connectRepoFolder()) {
          draw();
          refreshBundleStates();
        }
      });
      bg.querySelector("#pm-unlink")?.addEventListener("click", () => {
        bundleStates.clear();
        ProfileStore.disconnectRepo();
        draw();
      });
      bg.querySelector("#pm-rescan")?.addEventListener("click", async () => {
        const n = await scanProfilesOnDisk();
        refreshProfileSelect();
        showToast(`Escaneado: ${n} perfil${n === 1 ? "" : "es"} encontrado${n === 1 ? "" : "s"} en profiles/`);
        draw();
        refreshBundleStates();
      });
      bg.querySelector("#pm-sync-now")?.addEventListener("click", async () => {
        await ProfileStore.syncActiveToDisk({ notify: true });
        bundleStates.set(activeId, "ok");
        draw();
        refreshBundleStates();
      });
      bg.querySelector("#pm-export-active")?.addEventListener("click", async () => {
        showToast(`Empaquetando perfil ${activeId}…`);
        try {
          const blob = await ProfileStore.exportProfileZip(activeId);
          const dateStr = new Date().toISOString().slice(0, 10);
          downloadBlob(blob, `profile-${activeId}-${dateStr}.zip`);
          showToast(`Perfil «${activeId}» exportado con JSON segmentados`);
        } catch (e) {
          showToast(e?.code === "ZIP_LIMIT_EXCEEDED" ? e.message : "Error exportando el paquete de perfil");
        }
      });
      bg.querySelector("#pm-import-zip")?.addEventListener("click", () => {
        const fileInput = document.querySelector("#file");
        if (fileInput) {
          bg.remove();
          fileInput.click();
        } else {
          showToast("Usa el botón Importar de la barra lateral");
        }
      });
      bg.querySelector("#pm-regen-bundles")?.addEventListener("click", async () => {
        if (!confirm(`¿Regenerar bundle.js desde data/*.json para: ${staleIds.join(", ")}? Solo se sobrescribe el espejo bundle.js; tus archivos JSON no se modifican.`)) return;
        let okCount = 0;
        for (const id of staleIds) {
          try {
            await ProfileStore.regenerateBundleFromDisk(id);
            bundleStates.set(id, "ok");
            okCount++;
          } catch (e) {
            showToast(e?.message || `No se pudo regenerar bundle.js de ${id}`);
          }
        }
        if (okCount) showToast(`Espejo bundle.js regenerado en ${okCount} perfil${okCount === 1 ? "" : "es"}`);
        draw();
      });
      bg.querySelector("#pm-reload-disk")?.addEventListener("click", async () => {
        if (!confirm(`¿Recargar el perfil «${activeMeta.name}» desde los archivos JSON del disco? Se descartarán cambios sin sincronizar en IndexedDB.`)) return;
        await ProfileStore.switchProfile(activeId, { force: true, forceRepo: true });
        showToast("Perfil recargado desde los archivos JSON del disco");
        draw();
      });
      bg.querySelector("#pm-autosync")?.addEventListener("change", async ev => {
        await ProfileStore.setAutoSync(ev.target.checked);
      });

      bg.querySelectorAll("[data-pm-open]").forEach(btn => {
        btn.onclick = async () => {
          await ProfileStore.switchProfile(btn.dataset.pmOpen);
          bg.remove();
        };
      });
      bg.querySelectorAll("[data-pm-ren]").forEach(btn => {
        btn.onclick = async () => {
          const m = getProfileMeta(btn.dataset.pmRen);
          if (!m) return;
          const next = await askText({ title: "Renombrar perfil", label: "Nombre visible", value: m.name, confirmText: "Guardar" });
          if (next && next.trim()) {
            await ProfileStore.renameProfile(m.id, next.trim());
            draw();
          }
        };
      });
      bg.querySelectorAll("[data-pm-pub]").forEach(cb => {
        cb.onchange = async () => {
          await ProfileStore.setProfilePublish(cb.dataset.pmPub, cb.checked);
          refreshProfileSelect();
          draw();
        };
      });
      bg.querySelectorAll("[data-pm-zip]").forEach(btn => {
        btn.onclick = async () => {
          const pid = btn.dataset.pmZip;
          showToast(`Empaquetando perfil ${pid}…`);
          try {
            const blob = await ProfileStore.exportProfileZip(pid);
            const dateStr = new Date().toISOString().slice(0, 10);
            downloadBlob(blob, `profile-${pid}-${dateStr}.zip`);
            showToast(`Perfil «${pid}» exportado con JSON segmentados`);
          } catch (e) {
            showToast(e?.code === "ZIP_LIMIT_EXCEEDED" ? e.message : "Error exportando el paquete de perfil");
          }
        };
      });
      bg.querySelectorAll("[data-pm-del]").forEach(btn => {
        btn.onclick = async () => {
          const pid = btn.dataset.pmDel;
          if (!confirm(`¿Eliminar el perfil «${pid}» del almacén del navegador? [Los archivos que ya estén en disco en profiles/${pid}/ no se borran automáticamente.]`)) return;
          await ProfileStore.deleteProfile(pid);
          draw();
        };
      });

      const runCreate = async cloneCurrent => {
        const inp = bg.querySelector("#pm-new-name");
        const nm = inp.value.trim();
        if (!nm) { inp.focus(); showToast("Escribe un nombre para el perfil"); return; }
        try {
          await ProfileStore.createProfile({ name: nm, publish: false, cloneCurrent, copyTypesFromCurrent: true });
          bg.remove();
        } catch (err) {
          showToast(err?.message || "No se pudo crear el perfil");
        }
      };
      bg.querySelector("#pm-create-empty").onclick = () => runCreate(false);
      bg.querySelector("#pm-create-clone").onclick = () => runCreate(true);
      bg.querySelector("#pm-new-name").addEventListener("keydown", ev => {
        if (ev.key === "Enter") { ev.preventDefault(); runCreate(false); }
      });
    };

    bg.addEventListener("click", ev => { if (ev.target === bg) bg.remove(); });
    document.body.appendChild(bg);
    draw();
    refreshBundleStates();
  }

  window.ProfileStore = ProfileStore;
  window.refreshProfileSelect = refreshProfileSelect;
  window.openProfilesModal = openProfilesModal;
})();
