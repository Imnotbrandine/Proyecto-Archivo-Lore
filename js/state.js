/* =====================================================================
   3. ESTADO GLOBAL, ORDEN UNIFICADO Y UTILIDADES
   ===================================================================== */
const cloneDefaultTypes = () => DEFAULT_ENTRY_TYPES.map(t => ({ ...t }));

const emptyDB = () => ({
  entries: [],
  folders: [],
  timelines: [],
  entryTypes: cloneDefaultTypes(),
  relationColors: { ...DEFAULT_REL_COLORS },
  tree: { nodes: [], edges: [] },
  maps: { items: [], activeMapId: "" },
  settings: { showAutoMentions: true, appTitle: "Archivo", keepOriginals: false, mediumPx: 1200, theme: "editorial", focusMode: false },
  updatedAt: 0
});

const emptyTree = () => ({ nodes: [], edges: [], boards: [], activeBoardId: "", customRelations: [] });
const emptyMaps = () => ({ items: [], activeMapId: "" });

function normalizeFolderParents(targetDB) {
  const folderMap = new Map(targetDB.folders.map(f => [f.id, f]));
  targetDB.folders.forEach(f => {
    const rawParent = typeof f.parentId === "string" ? f.parentId : (typeof f.folder === "string" ? f.folder : "");
    if (!rawParent || !folderMap.has(rawParent) || rawParent === f.id) {
      f.parentId = "";
      return;
    }
    // Evita ciclos en cadenas de carpetas padre
    const seen = new Set([f.id]);
    let curP = rawParent;
    let valid = true;
    while (curP) {
      if (seen.has(curP) || !folderMap.has(curP)) {
        valid = false;
        break;
      }
      seen.add(curP);
      const pObj = folderMap.get(curP);
      curP = typeof pObj.parentId === "string" ? pObj.parentId : (typeof pObj.folder === "string" ? pObj.folder : "");
    }
    f.parentId = valid ? rawParent : "";
  });
}

function isFolderOrDescendant(folderId, candidateId) {
  if (!folderId || !candidateId) return false;
  if (folderId === candidateId) return true;
  const visited = new Set([folderId]);
  const queue = [folderId];
  while (queue.length) {
    const curr = queue.shift();
    for (const f of db.folders) {
      if ((f.parentId || "") === curr && !visited.has(f.id)) {
        if (f.id === candidateId) return true;
        visited.add(f.id);
        queue.push(f.id);
      }
    }
  }
  return false;
}

function getSubfolders(parentId = "") {
  const pid = parentId || "";
  return db.folders
    .filter(f => (f.parentId || "") === pid)
    .sort((a, b) => {
      const ao = Number.isFinite(a.order) ? a.order : 0;
      const bo = Number.isFinite(b.order) ? b.order : 0;
      if (ao !== bo) return ao - bo;
      return (a.name || "").localeCompare(b.name || "", "es");
    });
}

function ensureOrders(targetDB) {
  normalizeFolderParents(targetDB);
  const validFolders = new Set(targetDB.folders.map(f => f.id));

  /* Nivel raiz: carpetas raiz, fichas sueltas y lineas temporales sueltas */
  const rootObjs = [
    ...targetDB.folders.filter(f => !validFolders.has(f.parentId || "")).map(o => ({ o, grp: 0, nm: o.name || "" })),
    ...targetDB.entries.filter(e => !validFolders.has(e.folder)).map(o => ({ o, grp: 1, nm: o.name || "" })),
    ...targetDB.timelines.filter(tl => !validFolders.has(tl.folder)).map(o => ({ o, grp: 2, nm: o.name || "" }))
  ];
  const anyRootHasOrder = rootObjs.some(x => Number.isFinite(x.o.order));
  if (!anyRootHasOrder) {
    rootObjs.sort((a, b) => a.grp - b.grp || (a.grp === 0 ? 0 : a.nm.localeCompare(b.nm, "es")));
    rootObjs.forEach((x, idx) => { x.o.order = idx * 10; });
  } else {
    let maxOrd = rootObjs.reduce((m, x) => Number.isFinite(x.o.order) ? Math.max(m, x.o.order) : m, -10);
    rootObjs.filter(x => !Number.isFinite(x.o.order))
      .sort((a, b) => a.grp - b.grp || a.nm.localeCompare(b.nm, "es"))
      .forEach(x => { maxOrd += 10; x.o.order = maxOrd; });
  }

  /* Interior de cada carpeta: subcarpetas, fichas y lineas temporales */
  targetDB.folders.forEach(f => {
    const inside = [
      ...targetDB.folders.filter(sf => (sf.parentId || "") === f.id).map(o => ({ o, grp: 0, nm: o.name || "" })),
      ...targetDB.entries.filter(e => e.folder === f.id).map(o => ({ o, grp: 1, nm: o.name || "" })),
      ...targetDB.timelines.filter(tl => tl.folder === f.id).map(o => ({ o, grp: 2, nm: o.name || "" }))
    ];
    const anyHas = inside.some(x => Number.isFinite(x.o.order));
    if (!anyHas) {
      inside.sort((a, b) => a.grp - b.grp || a.nm.localeCompare(b.nm, "es"));
      inside.forEach((x, idx) => { x.o.order = idx * 10; });
    } else {
      let maxOrd = inside.reduce((m, x) => Number.isFinite(x.o.order) ? Math.max(m, x.o.order) : m, -10);
      inside.filter(x => !Number.isFinite(x.o.order))
        .sort((a, b) => a.grp - b.grp || a.nm.localeCompare(b.nm, "es"))
        .forEach(x => { maxOrd += 10; x.o.order = maxOrd; });
    }
  });
}

function normalizeImageValue(val) {
  if (typeof val !== "string") return "";
  const s = val.trim();
  if (!s) return "";
  if (/^img:[0-9a-f]{16,64}$/i.test(s)) return s.toLowerCase();
  if (/^data:image\/(?!svg)/i.test(s)) return s;
  if (typeof MediaStore !== "undefined") {
    const mp = MediaStore.cleanMediaPath(s);
    if (mp) return mp;
  }
  return "";
}

function normalizeMediaValue(val) {
  if (typeof val !== "string") return "";
  const s = val.trim();
  if (!s) return "";
  if (/^media:[0-9a-f]{16,64}$/i.test(s)) return s.toLowerCase();
  if (typeof MediaStore !== "undefined") {
    const mp = MediaStore.cleanMediaPath(s);
    if (mp) return mp;
  }
  return "";
}

const normalizeDB = raw => {
  const safe = raw && typeof raw === "object" ? { ...raw } : emptyDB();
  safe.entries = Array.isArray(safe.entries) ? safe.entries : [];
  safe.folders = Array.isArray(safe.folders) ? safe.folders : [];
  safe.timelines = Array.isArray(safe.timelines) ? safe.timelines.filter(t => t && typeof t === "object").map(t => {
    const rawFrom = Number(t.from);
    const from = Number.isFinite(rawFrom) ? Math.round(rawFrom) : -1000;
    const rawTo = Number(t.to);
    let to = Number.isFinite(rawTo) ? Math.round(rawTo) : 1000;
    if (to <= from) to = from + 1;
    const rawEvents = Array.isArray(t.events) ? t.events : [];
    const events = rawEvents.filter(ev => ev && typeof ev === "object").map(ev => {
      const kind = ev.t === "m" ? "m" : "p";
      const ra = Number(ev.a);
      const a = Number.isFinite(ra) ? Math.round(ra) : from;
      const rb = Number(ev.b);
      let b = kind === "m" ? (Number.isFinite(rb) ? Math.round(rb) : a + 1) : a;
      if (kind === "m" && b < a) b = a;
      return {
        id: ev.id ? String(ev.id) : uid(),
        t: kind,
        a,
        b,
        title: String(ev.title ?? ""),
        desc: String(ev.desc ?? ""),
        color: isValidHex(ev.color) ? ev.color : "",
        img: normalizeImageValue(ev.img),
        card: typeof ev.card === "string" && ev.card ? ev.card : (typeof ev.entryId === "string" ? ev.entryId : "")
      };
    });
    return {
      ...t,
      id: t.id ? String(t.id) : uid(),
      name: String(t.name ?? "Línea temporal"),
      from,
      to,
      folder: typeof t.folder === "string" ? t.folder : "",
      events
    };
  }) : [];
  safe.relationColors = { ...DEFAULT_REL_COLORS, ...(safe.relationColors && typeof safe.relationColors === "object" ? safe.relationColors : {}) };
  const rawTree = safe.tree && typeof safe.tree === "object" ? safe.tree : emptyTree();
  const normalizeTreeNode = (node, index) => ({
    ...node,
    id: node?.id ? String(node.id) : uid(),
    entryId: typeof node?.entryId === "string" ? node.entryId : "",
    label: String(node?.label ?? ""),
    sub: String(node?.sub ?? ""),
    color: isValidHex(node?.color) ? node.color : "#7c6cf0",
    x: Number.isFinite(Number(node?.x)) ? Math.max(12, Number(node.x)) : 80 + (index % 4) * 260,
    y: Number.isFinite(Number(node?.y)) ? Math.max(12, Number(node.y)) : 80 + Math.floor(index / 4) * 150
  });
  const normalizeTreeBoard = (board, index) => {
    const nodes = (Array.isArray(board?.nodes) ? board.nodes : []).filter(n => n && typeof n === "object").map(normalizeTreeNode);
    const nodeIds = new Set(nodes.map(n => n.id));
    const edges = (Array.isArray(board?.edges) ? board.edges : []).filter(e => e && typeof e === "object" && nodeIds.has(String(e.from)) && nodeIds.has(String(e.to)) && String(e.from) !== String(e.to)).map(e => ({
      ...e,
      id: e.id ? String(e.id) : uid(),
      from: String(e.from),
      to: String(e.to),
      type: String(e.type || "libre"),
      label: String(e.label ?? ""),
      description: String(e.description ?? ""),
      direction: ["forward", "both", "none"].includes(e.direction) ? e.direction : undefined,
      fromPort: ["top", "right", "bottom", "left"].includes(e.fromPort) ? e.fromPort : "right",
      toPort: ["top", "right", "bottom", "left"].includes(e.toPort) ? e.toPort : "left",
      color: isValidHex(e.color) ? e.color : "",
      startDate: String(e.startDate ?? ""),
      endDate: String(e.endDate ?? "")
    }));
    const rawZoom = Number(board?.zoom);
    return {
      ...board,
      id: board?.id ? String(board.id) : uid(),
      name: String(board?.name || `Esquema ${index + 1}`).trim().slice(0, 64) || `Esquema ${index + 1}`,
      nodes,
      edges,
      zoom: Number.isFinite(rawZoom) ? Math.min(1.8, Math.max(0.35, rawZoom)) : 1
    };
  };
  let treeBoards = Array.isArray(rawTree.boards) ? rawTree.boards.filter(b => b && typeof b === "object").map(normalizeTreeBoard) : [];
  if (!treeBoards.length) {
    // Migra el árbol de las versiones anteriores a un primer esquema independiente.
    treeBoards = [normalizeTreeBoard({ id: "tree-main", name: "Esquema principal", nodes: rawTree.nodes, edges: rawTree.edges, zoom: 1 }, 0)];
  }
  const activeTreeBoardId = treeBoards.some(b => b.id === rawTree.activeBoardId) ? rawTree.activeBoardId : treeBoards[0].id;
  const customRelations = Array.isArray(rawTree.customRelations) ? rawTree.customRelations
    .filter(r => r && typeof r === "object" && r.key && r.label)
    .map(r => ({
      ...r,
      key: String(r.key),
      label: String(r.label).trim().slice(0, 40) || "Relación personalizada",
      group: "Personalizadas",
      defaultColor: isValidHex(r.defaultColor) ? r.defaultColor : "#908cab",
      dash: ["", "6 4", "3 4", "2 3"].includes(r.dash) ? r.dash : "",
      arrow: Boolean(r.arrow)
    })) : [];
  const activeTreeBoard = treeBoards.find(b => b.id === activeTreeBoardId) || treeBoards[0];
  safe.tree = {
    ...rawTree,
    boards: treeBoards,
    activeBoardId: activeTreeBoardId,
    customRelations,
    // Mirror del esquema activo para que las versiones antiguas puedan leerlo como árbol único.
    nodes: activeTreeBoard.nodes,
    edges: activeTreeBoard.edges
  };
  const rawMaps = safe.maps && typeof safe.maps === "object" ? safe.maps : emptyMaps();
  const validScales = ["galaxy", "planet", "city"];
  const normalizeMapItem = (m, idx) => {
    const scale = validScales.includes(m?.scale) ? m.scale : "galaxy";
    const g = m?.gen && typeof m.gen === "object" ? m.gen : {};
    const seedNum = Number(g.seed);
    const cam = m?.camera && typeof m.camera === "object" ? m.camera : {};
    const pins = (Array.isArray(m?.pins) ? m.pins : [])
      .filter(p => p && typeof p === "object")
      .map(p => ({
        id: p.id ? String(p.id) : uid(),
        name: String(p.name ?? "Punto").trim().slice(0, 64) || "Punto",
        kind: String(p.kind || (scale === "galaxy" ? "system" : scale === "planet" ? "city" : "landmark")),
        x: Number.isFinite(Number(p.x)) ? Math.max(-520, Math.min(520, Number(p.x))) : 0,
        y: Number.isFinite(Number(p.y)) ? Math.max(-520, Math.min(520, Number(p.y))) : 0,
        z: Number.isFinite(Number(p.z)) ? Math.max(-220, Math.min(260, Number(p.z))) : 0,
        color: isValidHex(p.color) ? p.color : "#7c6cf0",
        size: Number.isFinite(Number(p.size)) ? Math.max(4, Math.min(28, Number(p.size))) : 9,
        notes: String(p.notes ?? ""),
        entryId: typeof p.entryId === "string" ? p.entryId : "",
        childMapId: typeof p.childMapId === "string" ? p.childMapId : "",
        planetType: ["terrestrial", "desert", "lava", "gas", "ice_giant", "ice", "ocean", "toxic"].includes(p.planetType)
          ? p.planetType
          : (p.planetType === "arid" ? "desert" : (p.planetType === "volcanic" ? "lava" : "")),
        rings: typeof p.rings === "boolean" ? p.rings : null
      }));
    const pinIds = new Set(pins.map(p => p.id));
    const routes = (Array.isArray(m?.routes) ? m.routes : [])
      .filter(r => r && typeof r === "object" && pinIds.has(String(r.from)) && pinIds.has(String(r.to)) && String(r.from) !== String(r.to))
      .map(r => ({
        id: r.id ? String(r.id) : uid(),
        from: String(r.from),
        to: String(r.to),
        label: String(r.label ?? "").slice(0, 48),
        color: isValidHex(r.color) ? r.color : "#38b89a",
        style: ["solid", "dashed", "dotted"].includes(r.style) ? r.style : "dashed"
      }));
    const zones = (Array.isArray(m?.zones) ? m.zones : [])
      .filter(z => z && typeof z === "object" && Array.isArray(z.points) && z.points.length >= 3)
      .map(z => ({
        id: z.id ? String(z.id) : uid(),
        name: String(z.name ?? "Zona").trim().slice(0, 56) || "Zona",
        color: isValidHex(z.color) ? z.color : "#7c6cf0",
        height: Number.isFinite(Number(z.height)) ? Math.max(0, Math.min(240, Number(z.height))) : (scale === "city" ? 36 : 0),
        points: z.points
          .filter(pt => pt && Number.isFinite(Number(pt.x)) && Number.isFinite(Number(pt.y)))
          .map(pt => ({ x: Math.max(-540, Math.min(540, Number(pt.x))), y: Math.max(-540, Math.min(540, Number(pt.y))) }))
      }))
      .filter(z => z.points.length >= 3);
    return {
      id: m?.id ? String(m.id) : uid(),
      name: String(m?.name || `Mapa ${idx + 1}`).trim().slice(0, 64) || `Mapa ${idx + 1}`,
      scale,
      parentId: typeof m?.parentId === "string" ? m.parentId : "",
      parentPinId: typeof m?.parentPinId === "string" ? m.parentPinId : "",
      bgImg: normalizeImageValue(m?.bgImg),
      bgOpacity: Number.isFinite(Number(m?.bgOpacity)) ? Math.max(0.05, Math.min(1, Number(m.bgOpacity))) : 0.72,
      gen: {
        seed: Number.isFinite(seedNum) ? Math.abs(Math.floor(seedNum)) % 999999 : (104729 + idx * 7919),
        shape: ["spiral", "barred", "ring", "cluster"].includes(g.shape) ? g.shape : "spiral",
        arms: Number.isFinite(Number(g.arms)) ? Math.max(2, Math.min(6, Math.round(Number(g.arms)))) : 4,
        stars: Number.isFinite(Number(g.stars)) ? Math.max(150, Math.min(1200, Math.round(Number(g.stars)))) : 560,
        systemCount: Number.isFinite(Number(g.systemCount)) ? Math.max(6, Math.min(40, Math.round(Number(g.systemCount)))) : 18,
        seaLevel: Number.isFinite(Number(g.seaLevel)) ? Math.max(0.15, Math.min(0.75, Number(g.seaLevel))) : 0.44,
        roughness: Number.isFinite(Number(g.roughness)) ? Math.max(1, Math.min(5, Number(g.roughness))) : 2.6,
        relief: Number.isFinite(Number(g.relief)) ? Math.max(0.2, Math.min(2.5, Number(g.relief))) : 1.15,
        palette: ["terrestrial", "desert", "lava", "gas", "ice_giant", "ice", "ocean", "toxic"].includes(g.palette)
          ? g.palette
          : (g.palette === "arid" ? "desert" : (g.palette === "volcanic" ? "lava" : "terrestrial")),
        layout: ["radial", "grid", "organic"].includes(g.layout) ? g.layout : "radial",
        density: Number.isFinite(Number(g.density)) ? Math.max(0.3, Math.min(1, Number(g.density))) : 0.72,
        maxHeight: Number.isFinite(Number(g.maxHeight)) ? Math.max(20, Math.min(140, Math.round(Number(g.maxHeight)))) : 78,
        hasWall: g.hasWall !== false,
        hasRiver: g.hasRiver !== false,
        clouds: g.clouds !== false,
        rings: Boolean(g.rings),
        ringTilt: Number.isFinite(Number(g.ringTilt)) ? Math.max(-0.78, Math.min(0.78, Number(g.ringTilt))) : 0.26,
        ringSize: Number.isFinite(Number(g.ringSize)) ? Math.max(1.65, Math.min(2.65, Number(g.ringSize))) : 2.25,
        ringDensity: Number.isFinite(Number(g.ringDensity)) ? Math.max(0.25, Math.min(1.4, Number(g.ringDensity))) : 0.95,
        ringColor: isValidHex(g.ringColor) ? g.ringColor : "",
        atmo: Number.isFinite(Number(g.atmo)) ? Math.max(0, Math.min(1.5, Number(g.atmo))) : 0.9
      },
      pins,
      routes,
      zones,
      camera: {
        x: Number.isFinite(Number(cam.x)) ? Number(cam.x) : 0,
        y: Number.isFinite(Number(cam.y)) ? Number(cam.y) : 0,
        zoom: Number.isFinite(Number(cam.zoom)) ? Math.max(0.22, Math.min(5.5, Number(cam.zoom))) : 0.78,
        pitch: Number.isFinite(Number(cam.pitch)) ? Math.max(0, Math.min(1.38, Number(cam.pitch))) : 0.88,
        yaw: Number.isFinite(Number(cam.yaw)) ? Number(cam.yaw) : -0.38
      }
    };
  };
  const mapItems = Array.isArray(rawMaps.items) ? rawMaps.items.filter(m => m && typeof m === "object").map(normalizeMapItem) : [];
  const mapIds = new Set(mapItems.map(m => m.id));
  mapItems.forEach(m => {
    if (m.parentId && (!mapIds.has(m.parentId) || m.parentId === m.id)) {
      m.parentId = "";
      m.parentPinId = "";
    }
    m.pins.forEach(p => {
      if (p.childMapId && (!mapIds.has(p.childMapId) || p.childMapId === m.id)) p.childMapId = "";
    });
  });
  safe.maps = {
    items: mapItems,
    activeMapId: mapIds.has(rawMaps.activeMapId) ? rawMaps.activeMapId : (mapItems[0]?.id || "")
  };
  safe.settings = {
    showAutoMentions: true,
    appTitle: "Archivo",
    keepOriginals: false,
    mediumPx: 1200,
    theme: "editorial",
    focusMode: false,
    ...(safe.settings && typeof safe.settings === "object" ? safe.settings : {})
  };
  safe.settings.keepOriginals = Boolean(safe.settings.keepOriginals);
  safe.settings.mediumPx = [960, 1200, 1600].includes(Number(safe.settings.mediumPx))
    ? Number(safe.settings.mediumPx)
    : 1200;
  safe.settings.theme = safe.settings.theme === "cosmic" ? "cosmic" : "editorial";
  safe.settings.focusMode = Boolean(safe.settings.focusMode);
  if (typeof safe.settings.appTitle !== "string" || !safe.settings.appTitle.trim()) {
    safe.settings.appTitle = "Archivo";
  } else {
    safe.settings.appTitle = safe.settings.appTitle.trim().slice(0, 48);
  }
  if (!Array.isArray(safe.entryTypes) || !safe.entryTypes.length) {
    safe.entryTypes = cloneDefaultTypes();
  } else {
    safe.entryTypes = safe.entryTypes
      .filter(t => t && typeof t === "object" && t.id && t.label)
      .map((t, idx) => ({
        id: String(t.id),
        label: String(t.label).trim() || "Tipo",
        iconKind: ["svg", "emoji", "custom"].includes(t.iconKind) ? t.iconKind : "svg",
        iconValue: t.iconValue != null ? String(t.iconValue) : "Otro",
        iconColor: isValidHex(t.iconColor) ? t.iconColor : "#9aa3bd",
        textColor: isValidHex(t.textColor) ? t.textColor : (isValidHex(t.iconColor) ? t.iconColor : "#9aa3bd"),
        linkColors: t.linkColors !== false,
        order: Number.isFinite(t.order) ? t.order : idx * 10,
        isBase: Boolean(t.isBase),
        templateBody: typeof t.templateBody === "string" ? t.templateBody.slice(0, 1200) : "",
        templateBlocks: Array.isArray(t.templateBlocks)
          ? t.templateBlocks
              .filter(b => b && typeof b === "object" && ["text", "image", "gallery", "quote", "table", "video", "audio", "model3d"].includes(b.type))
              .map(b => ({
                type: b.type,
                title: String(b.title ?? "").slice(0, 80),
                text: typeof b.text === "string" ? b.text.slice(0, 1000) : "",
                source: typeof b.source === "string" ? b.source.slice(0, 120) : "",
                rows: Array.isArray(b.rows)
                  ? b.rows.filter(Array.isArray).map(r => r.map(c => String(c ?? "").slice(0, 80)))
                  : (b.type === "table" ? [["Propiedad", "Valor"], ["", ""]] : undefined)
              }))
          : []
      }));
    if (!safe.entryTypes.some(t => t.id === "otro")) {
      safe.entryTypes.push({ ...DEFAULT_ENTRY_TYPES[7], order: safe.entryTypes.length * 10 });
    }
    safe.entryTypes.sort((a, b) => a.order - b.order);
  }
  const typeByIdMap = new Map(safe.entryTypes.map(t => [t.id, t]));
  const typeByFoldMap = new Map(safe.entryTypes.map(t => [normFold(t.label), t]));
  safe.entries.forEach(e => {
    if (e.typeId && typeByIdMap.has(e.typeId)) {
      e.type = typeByIdMap.get(e.typeId).label;
    } else {
      const legacy = typeByFoldMap.get(normFold(e.type || "Otro"));
      e.typeId = legacy ? legacy.id : "otro";
      e.type = (typeByIdMap.get(e.typeId) || safe.entryTypes[0]).label;
    }
    if (typeof e.gx !== "number" || !Number.isFinite(e.gx)) delete e.gx;
    if (typeof e.gy !== "number" || !Number.isFinite(e.gy)) delete e.gy;
    e.pinned = Boolean(e.pinned);
    e.rels = Array.isArray(e.rels)
      ? e.rels
          .filter(r => r && typeof r === "object" && (String(r.to || "").trim() || String(r.label || "").trim()))
          .map(r => ({ to: String(r.to || "").trim(), label: String(r.label || "").trim() }))
      : [];
    e.img = normalizeImageValue(e.img);
    const rawPos = Number(e.imgPos);
    e.imgPos = Number.isFinite(rawPos) ? Math.max(0, Math.min(100, Math.round(rawPos))) : 25;
    e.imgCaption = typeof e.imgCaption === "string" ? e.imgCaption.slice(0, 220) : "";
    if (Array.isArray(e.contentBlocks)) {
      e.contentBlocks.forEach(b => {
        if (!b || typeof b !== "object") return;
        if (b.type === "image") b.src = normalizeImageValue(b.src);
        if (b.type === "gallery" && Array.isArray(b.images)) {
          b.images = b.images
            .filter(im => im && typeof im === "object")
            .map(im => ({ ...im, src: normalizeImageValue(im.src) }))
            .filter(im => im.src);
        }
        if (b.type === "video" || b.type === "audio" || b.type === "model3d") {
          b.src = normalizeMediaValue(b.src);
          if (b.type === "video" || b.type === "audio") b.loop = Boolean(b.loop);
          if (b.type === "video") b.muted = Boolean(b.muted);
        }
      });
    }
  });
  safe.updatedAt = Number.isFinite(Number(safe.updatedAt)) && Number(safe.updatedAt) > 0 ? Math.round(Number(safe.updatedAt)) : 0;
  ensureOrders(safe);
  return safe;
};

let db = emptyDB();
let cur = null;             // id de ficha seleccionada
let curTl = null;           // id de linea temporal seleccionada
/* Estado de la cronologia interactiva [Fase 3] */
const TL_PAL = ["#7c6cf0", "#38b89a", "#f0884f", "#5b7cfa", "#e0b341", "#e65e99", "#38bdf8", "#a78bfa"];
const MAX_TL_UNDO = 50;
let tlTv = null;            // { x0, x1 } ventana visible en años
let tlPopId = null;         // id de evento abierto en popover
let tlUndo = [];            // pila de instantaneas de la linea activa
let tlUndoForId = null;     // id de linea al que pertenece tlUndo
let tlListOpen = false;     // panel lateral de lista cronologica
let tlListQuery = "";
let tlListKind = "all";     // all | p | m
let tlDrag = null;          // estado de arrastre activo
let tlResizeObs = null;
let TL = {};                // geometria actual del SVG
let edit = false;           // modo edicion de ficha
let tab = "entries";        // entries | timeline | graph | tree | maps
let renaming = null;        // id de carpeta en renombrado
let navHistory = [];        // pila de ids para volver atras al navegar como wiki

/* Estado de arrastrar y soltar en barra lateral */
let dragInfo = null;        // { kind: "f"|"e"|"t", id }
let currentDropPlan = null;

/* Estado del lienzo de relaciones [v.1.5] */
const MAX_UNDO = 50;
let treeUndo = [];
let treeShowColors = false;
let treeConnectType = "padre";
let treeSelectedEdge = null;
let treeDrag = null;
let treeSelectedNodes = new Set();
let treeConnectDrag = null;
let treeSearch = "";
let treeRelationFilter = "";
let treeSuppressClickUntil = 0;
let treePanDrag = null;

/* Estado del grafo interactivo [Fase 4] */
const netVt = { x: 0, y: 0, k: 1 };
let netVtReady = false;
let netSel = null;
let netRaf = 0;
let netCamRaf = 0;
let netResizeObs = null;
let netEdgeTimer = null;
let netAcItems = [];
let netAcIdx = 0;
let G = {};

/* Estado de autocompletado [[ ]] en el editor */
let acState = {
  open: false,
  textarea: null,
  entryId: null,
  startIdx: -1,
  endIdx: -1,
  query: "",
  items: [],
  activeIdx: 0
};

const $ = s => document.querySelector(s);
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));
const escRe = s => String(s ?? "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const stripAccents = s => String(s ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "");
const normKey = s => String(s ?? "").trim().toLowerCase();
const normFold = s => stripAccents(normKey(s));

function getActiveTheme() {
  return db.settings?.theme === "cosmic" ? "cosmic" : "editorial";
}
function isEditorialTheme() {
  return getActiveTheme() === "editorial";
}

function buildBlocksFromTypeTemplate(typeObj) {
  const t = typeObj && typeof typeObj === "object" ? typeObj : getType(typeObj);
  if (!t || !Array.isArray(t.templateBlocks) || !t.templateBlocks.length) return [];
  return t.templateBlocks.map(tb => {
    const block = { id: uid(), type: tb.type || "text", title: String(tb.title || "") };
    if (block.type === "text") block.text = String(tb.text || "");
    else if (block.type === "quote") { block.text = String(tb.text || ""); block.source = String(tb.source || ""); }
    else if (block.type === "image" || block.type === "video" || block.type === "audio" || block.type === "model3d") block.src = "";
    else if (block.type === "gallery") block.images = [];
    else if (block.type === "table") {
      block.rows = Array.isArray(tb.rows) && tb.rows.length
        ? tb.rows.map(r => Array.isArray(r) ? r.map(c => String(c ?? "")) : [""])
        : [["Propiedad", "Valor"], ["", ""]];
    }
    return block;
  });
}

function entryHasContent(entry) {
  if (!entry) return false;
  if (String(entry.body || "").trim()) return true;
  if (!Array.isArray(entry.contentBlocks) || !entry.contentBlocks.length) return false;
  return entry.contentBlocks.some(b => {
    if (!b) return false;
    if (b.type === "text") return Boolean(String(b.text || "").replace(/<[^>]+>/g, "").trim());
    if (b.type === "quote") return Boolean(String(b.text || "").trim());
    if (b.type === "image" || b.type === "video" || b.type === "audio" || b.type === "model3d") return Boolean(b.src);
    if (b.type === "gallery") return Array.isArray(b.images) && b.images.length > 0;
    if (b.type === "table") return Array.isArray(b.rows) && b.rows.some((r, idx) => idx > 0 && r.some(c => String(c || "").trim()));
    return false;
  });
}

function applyTypeTemplateToEntry(entry, typeObj, force = false) {
  if (!entry) return false;
  const t = typeObj && typeof typeObj === "object" ? typeObj : getType(typeObj || entry.typeId);
  if (!t) return false;
  const hasTpl = Boolean((t.templateBody || "").trim() || (Array.isArray(t.templateBlocks) && t.templateBlocks.length));
  if (!hasTpl) return false;
  if (!force && entryHasContent(entry)) return false;

  if (!String(entry.body || "").trim() && (t.templateBody || "").trim()) {
    entry.body = t.templateBody;
  }
  const freshBlocks = buildBlocksFromTypeTemplate(t);
  if (freshBlocks.length) {
    if (!Array.isArray(entry.contentBlocks) || !force) entry.contentBlocks = freshBlocks;
    else entry.contentBlocks.push(...freshBlocks);
  }
  return true;
}

const byId = id => db.entries.find(e => e.id === id);
const tlById = id => db.timelines.find(t => t.id === id);
const folderById = id => db.folders.find(f => f.id === id);
const anyItem = id => byId(id) || tlById(id);

function getSortedTypes() {
  return [...(db.entryTypes || DEFAULT_ENTRY_TYPES)].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));
}
function getType(idOrEntry) {
  const id = idOrEntry && typeof idOrEntry === "object" ? idOrEntry.typeId : idOrEntry;
  const list = db.entryTypes || DEFAULT_ENTRY_TYPES;
  return list.find(t => t.id === id) || list.find(t => t.id === "otro") || DEFAULT_ENTRY_TYPES[7];
}
function typeLabel(idOrEntry) {
  return getType(idOrEntry).label;
}
function typeIconColor(idOrEntry) {
  return getType(idOrEntry).iconColor || "#9aa3bd";
}
function typeTextColor(idOrEntry) {
  const t = getType(idOrEntry);
  return t.linkColors !== false ? t.iconColor : (t.textColor || t.iconColor || "#9aa3bd");
}
function renderTypeIcon(tObj, size = 16) {
  const t = (tObj && typeof tObj === "object" && "iconKind" in tObj) ? tObj : getType(tObj);
  if (t.iconKind === "emoji") {
    return `<span style="font-size:${Math.round(size * 0.92)}px;line-height:1;display:inline-flex;align-items:center;justify-content:center" aria-hidden="true">${esc(t.iconValue || "◆")}</span>`;
  }
  if (t.iconKind === "custom") {
    const clean = sanitizeCustomSvg(t.iconValue);
    if (clean) {
      return `<span style="width:${size}px;height:${size}px;display:inline-flex;align-items:center;justify-content:center" aria-hidden="true">${clean}</span>`;
    }
  }
  return icon(t.iconValue || "Otro", size);
}
function refreshTypeFilterSelect() {
  const tf = $("#tf");
  if (!tf) return;
  const prev = tf.value;
  const types = getSortedTypes();
  tf.innerHTML =
    '<option value="">Todos los tipos</option>' +
    types.map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join("") +
    '<option value="__timeline__">Línea temporal</option>';
  if (Array.from(tf.options).some(o => o.value === prev)) tf.value = prev;
  else tf.value = "";
}

function getRootRefs() {
  const validFolders = new Set(db.folders.map(f => f.id));
  const refs = [
    ...db.folders.filter(f => !validFolders.has(f.parentId || "")).map(obj => ({ kind: "f", id: obj.id, obj, grp: 0 })),
    ...db.entries.filter(e => !validFolders.has(e.folder)).map(obj => ({ kind: "e", id: obj.id, obj, grp: 1 })),
    ...db.timelines.filter(tl => !validFolders.has(tl.folder)).map(obj => ({ kind: "t", id: obj.id, obj, grp: 2 }))
  ];
  refs.sort((a, b) => {
    const ao = Number.isFinite(a.obj.order) ? a.obj.order : 0;
    const bo = Number.isFinite(b.obj.order) ? b.obj.order : 0;
    if (ao !== bo) return ao - bo;
    if (a.grp !== b.grp) return a.grp - b.grp;
    return (a.obj.name || "").localeCompare(b.obj.name || "", "es");
  });
  return refs;
}

function getFolderItemRefs(folderId) {
  const refs = [
    ...db.folders.filter(sf => (sf.parentId || "") === folderId).map(obj => ({ kind: "f", id: obj.id, obj, grp: 0 })),
    ...db.entries.filter(e => e.folder === folderId).map(obj => ({ kind: "e", id: obj.id, obj, grp: 1 })),
    ...db.timelines.filter(tl => tl.folder === folderId).map(obj => ({ kind: "t", id: obj.id, obj, grp: 2 }))
  ];
  refs.sort((a, b) => {
    const ao = Number.isFinite(a.obj.order) ? a.obj.order : 0;
    const bo = Number.isFinite(b.obj.order) ? b.obj.order : 0;
    if (ao !== bo) return ao - bo;
    if (a.grp !== b.grp) return a.grp - b.grp;
    return (a.obj.name || "").localeCompare(b.obj.name || "", "es");
  });
  return refs;
}

function reindexRefs(refs) {
  refs.forEach((r, idx) => { r.obj.order = idx * 10; });
}

function nextOrderIn(folderId = "") {
  const refs = folderId && folderById(folderId) ? getFolderItemRefs(folderId) : getRootRefs();
  return refs.reduce((m, r) => Number.isFinite(r.obj.order) ? Math.max(m, r.obj.order) : m, -10) + 10;
}


