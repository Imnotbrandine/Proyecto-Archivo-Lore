/* =====================================================================
   9B. GENERADOR Y VISOR DE MAPAS 2D/3D MULTIESCALA [v.2.1]
   Escalas anidadas [Galaxias-Sistemas -> Planeta-Regiones -> Terreno/Ciudad]
   con cámara unificada 2D cenital <-> 3D picada/frontal y transición continua
   de zoom-in / zoom-out para sensación de mapa escalable infinito.
   ===================================================================== */
(() => {
  const FOV_DIST = 1400;
  const WORLD_HALF = 460;
  const MAX_MAP_UNDO = 40;
  const ZOOM_MIN = 0.24;
  const ZOOM_MAX = 5.5;
  const DIVE_HINT_ZOOM = 1.75;
  const DIVE_TRIGGER_ZOOM = 2.65;
  const ASCEND_HINT_ZOOM = 0.50;
  const ASCEND_TRIGGER_ZOOM = 0.36;

  const SCALE_META = {
    galaxy: { label: "Galaxia · Sistemas", short: "Galaxia", child: "planet", childLabel: "Planeta", icon: "✦" },
    planet: { label: "Planeta · Regiones", short: "Planeta", child: "city",   childLabel: "Ciudad",  icon: "◉" },
    city:   { label: "Terreno · Ciudad",   short: "Ciudad",  child: null,     childLabel: "",        icon: "▣" }
  };

  const PIN_KINDS = {
    galaxy: [
      { key: "planet",  label: "Planeta 3D" },
      { key: "system",  label: "Estrella / Sistema" },
      { key: "capital", label: "Sistema capital" },
      { key: "station", label: "Estación / Portal" },
      { key: "anomaly", label: "Anomalía / Nebulosa" },
      { key: "ruin",    label: "Planeta ruina" }
    ],
    planet: [
      { key: "capital",  label: "Capital" },
      { key: "city",     label: "Ciudad / Asentamiento" },
      { key: "port",     label: "Espaciopuerto" },
      { key: "landmark", label: "Hito geográfico" },
      { key: "ruin",     label: "Ruina / Enclave" }
    ],
    city: [
      { key: "citadel",  label: "Ciudadela / Núcleo" },
      { key: "district", label: "Distrito" },
      { key: "port",     label: "Puerto / Terminal" },
      { key: "landmark", label: "Edificio clave" },
      { key: "plaza",    label: "Plaza / Mercado" }
    ]
  };

  const PLANET_PALETTES = {
    terrestrial: {
      name: "Terrestre / Oceánico",
      deep: [15, 29, 64], shallow: [28, 72, 128], coast: [194, 174, 128],
      low: [56, 118, 76], mid: [44, 92, 66], high: [112, 102, 92], peak: [226, 232, 242],
      seaHex: "#193b6b"
    },
    desert: {
      name: "Desierto / Dunas",
      deep: [62, 88, 96], shallow: [168, 136, 94], coast: [212, 168, 104],
      low: [224, 176, 108], mid: [196, 122, 68], high: [142, 68, 42], peak: [220, 184, 146],
      seaHex: "#a87e52"
    },
    lava: {
      name: "Lava / Volcánico",
      deep: [245, 198, 62], shallow: [232, 62, 16], coast: [42, 30, 32],
      low: [56, 46, 50], mid: [76, 62, 66], high: [108, 86, 82], peak: [248, 122, 34],
      seaHex: "#cc3310"
    },
    gas: {
      name: "Gigante gaseoso",
      deep: [96, 58, 42], shallow: [164, 92, 58], coast: [208, 154, 102],
      low: [236, 218, 186], mid: [204, 146, 94], high: [168, 94, 58], peak: [242, 224, 194],
      seaHex: "#c9925c"
    },
    ice_giant: {
      name: "Gigante helado",
      deep: [20, 58, 142], shallow: [38, 114, 192], coast: [84, 168, 224],
      low: [62, 138, 208], mid: [104, 196, 234], high: [168, 224, 246], peak: [236, 248, 255],
      seaHex: "#2472bf"
    },
    ice: {
      name: "Helado / Glaciar",
      deep: [14, 34, 78], shallow: [64, 128, 178], coast: [144, 188, 218],
      low: [184, 214, 236], mid: [208, 232, 246], high: [142, 168, 202], peak: [244, 250, 255],
      seaHex: "#295c94"
    },
    ocean: {
      name: "Mundo oceánico",
      deep: [6, 22, 66], shallow: [16, 86, 148], coast: [36, 172, 184],
      low: [210, 194, 142], mid: [48, 128, 76], high: [98, 98, 94], peak: [224, 232, 238],
      seaHex: "#0f4e8c"
    },
    toxic: {
      name: "Tóxico / Alienígena",
      deep: [18, 42, 24], shallow: [52, 138, 56], coast: [98, 132, 62],
      low: [56, 78, 64], mid: [86, 58, 118], high: [122, 82, 148], peak: [202, 182, 228],
      seaHex: "#2a7030"
    }
  };

  /* ---------- Estado en memoria del módulo Mapas ---------- */
  let rootEl = null;
  let glCanvasEl = null;
  let glRenderer = null;
  let canvasEl = null;
  let ctx = null;
  let viewW = 800;
  let viewH = 560;
  let dpr = 1;
  let resizeObs = null;
  let rafId = 0;
  let animStartMs = performance.now();

  let activeTool = "select";  // select | pin | route | zone
  let genPanelOpen = false;
  let selected = null;        // { kind: "pin"|"route"|"zone", id }
  let routeFromId = null;     // primer pin al crear ruta
  let draftZone = [];         // vértices [{x,y}] al dibujar zona/bloque
  let hoverPos = null;        // { sx, sy, wx, wy }
  let hoverPinId = null;
  let diveCandidate = null;   // { pin, sx, sy, childMap }
  let ascendHint = "";

  let dragMode = null;        // { type: "pan"|"orbit"|"pin", ... }
  let camAnim = null;         // animación suave de cámara
  let scaleTrans = null;      // transición continua zoom-in / zoom-out
  let transCooldownUntil = 0;

  let mapUndo = [];
  let mapUndoForId = null;

  /* Cachés procedurales y de imagen de fondo */
  const procCache = new Map();
  const bgImgCache = new Map(); // ref -> { img, loaded, failed }

  /* ---------- PRNG determinista y ruido 2D ---------- */
  function mulberry32(seed) {
    let a = (Number(seed) || 1) >>> 0;
    return () => {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hash2D(ix, iy, seed) {
    let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function valueNoise2D(x, y, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash2D(ix, iy, seed);
    const b = hash2D(ix + 1, iy, seed);
    const c = hash2D(ix, iy + 1, seed);
    const d = hash2D(ix + 1, iy + 1, seed);
    return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy;
  }

  function fbm2D(x, y, seed, octaves = 4) {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    let norm = 0;
    for (let o = 0; o < octaves; o++) {
      val += valueNoise2D(x * freq, y * freq, seed + o * 1013) * amp;
      norm += amp;
      amp *= 0.5;
      freq *= 2.04;
    }
    return val / norm;
  }

  function lerp(a, b, t) { return a + (b - a) * t; }
  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
  function smoothstep(e0, e1, x) {
    const t = clamp((x - e0) / Math.max(1e-6, e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  }
  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function rgbStr(rgb, mult = 1, alpha = 1) {
    const r = clamp(Math.round(rgb[0] * mult), 0, 255);
    const g = clamp(Math.round(rgb[1] * mult), 0, 255);
    const b = clamp(Math.round(rgb[2] * mult), 0, 255);
    return alpha < 1 ? `rgba(${r},${g},${b},${alpha.toFixed(3)})` : `rgb(${r},${g},${b})`;
  }

  function shadeHex(hex, factor) {
    const [r, g, b] = hexToRgb(hex);
    return rgbStr([r, g, b], factor, 1);
  }

  function hexAlpha(hex, alpha) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${alpha})`;
  }

  /* ---------- Helpers de datos de mapas ---------- */
  function ensureMapsState() {
    if (!db.maps || typeof db.maps !== "object") db.maps = emptyMaps();
    if (!Array.isArray(db.maps.items)) db.maps.items = [];
    return db.maps;
  }

  function mapById(id) {
    return ensureMapsState().items.find(m => m.id === id) || null;
  }

  function getActiveMap() {
    const ms = ensureMapsState();
    let m = ms.items.find(x => x.id === ms.activeMapId);
    if (!m && ms.items.length) {
      m = ms.items[0];
      ms.activeMapId = m.id;
    }
    return m || null;
  }

  function getMapAncestors(map) {
    const chain = [];
    const seen = new Set();
    let curMap = map;
    while (curMap && !seen.has(curMap.id)) {
      seen.add(curMap.id);
      chain.unshift(curMap);
      curMap = curMap.parentId ? mapById(curMap.parentId) : null;
    }
    return chain;
  }

  function ensureMapUndoScope(map) {
    if (!map) return;
    if (mapUndoForId !== map.id) {
      mapUndo = [];
      mapUndoForId = map.id;
    }
  }

  function snapMap(map) {
    return JSON.stringify({
      name: map.name,
      bgImg: map.bgImg,
      bgOpacity: map.bgOpacity,
      gen: map.gen,
      pins: map.pins,
      routes: map.routes,
      zones: map.zones
    });
  }

  function pushMapUndo(map, snapStr = snapMap(map)) {
    if (!map) return;
    ensureMapUndoScope(map);
    if (mapUndo.length && mapUndo[mapUndo.length - 1] === snapStr) return;
    mapUndo.push(snapStr);
    if (mapUndo.length > MAX_MAP_UNDO) mapUndo.shift();
    updateMapUndoButton();
  }

  function updateMapUndoButton() {
    const btn = rootEl?.querySelector("#map-undo");
    if (!btn) return;
    btn.disabled = !mapUndo.length;
    btn.textContent = mapUndo.length ? `↶ ${mapUndo.length}` : "↶";
  }

  function performMapUndo() {
    const map = getActiveMap();
    if (!map) return;
    ensureMapUndoScope(map);
    if (!mapUndo.length) {
      showToast("Nada que deshacer");
      return;
    }
    try {
      const prev = JSON.parse(mapUndo.pop());
      map.name = prev.name;
      map.bgImg = prev.bgImg || "";
      map.bgOpacity = prev.bgOpacity ?? 0.72;
      map.gen = prev.gen;
      map.pins = prev.pins;
      map.routes = prev.routes;
      map.zones = prev.zones;
    } catch (e) {
      showToast("No se pudo deshacer");
      return;
    }
    selected = null;
    routeFromId = null;
    draftZone = [];
    invalidateMapCache(map.id);
    scheduleSave();
    refreshMapChrome();
    renderMapInspector();
    requestDraw();
    showToast("Acción deshecha");
  }

  function invalidateMapCache(mapId) {
    for (const k of procCache.keys()) {
      if (k.startsWith(mapId + ":")) procCache.delete(k);
    }
  }

  /* ---------- Generadores de nombres y datos iniciales ---------- */
  const SYLLABLES_A = ["Nyx", "Vesp", "Aeth", "Kael", "Sol", "Umbr", "Or", "Thal", "Cael", "Zeph", "Drak", "Vel", "Ast", "Kor", "Lyra", "Syr", "Hel", "Vyr"];
  const SYLLABLES_B = ["ia", "on", "aris", "um", "os", "en", "ora", "is", "an", "eth", "ur", "al", "ix", "ea", " Prime", " IV", " VII"];
  const CITY_PREFIX = ["Bastión", "Sector", "Distrito", "Ciudadela", "Puerto", "Núcleo", "Plaza", "Torre", "Muelle", "Anillo"];

  function pickName(rng, prefixList = null) {
    const a = SYLLABLES_A[Math.floor(rng() * SYLLABLES_A.length)];
    const b = SYLLABLES_B[Math.floor(rng() * SYLLABLES_B.length)];
    if (prefixList) {
      const p = prefixList[Math.floor(rng() * prefixList.length)];
      return `${p} ${a}${b.trim()}`;
    }
    return (a + b).replace(/\s+/g, " ").trim();
  }

  function generateProceduralPinsForMap(map) {
    const rng = mulberry32(map.gen.seed + 911);
    map.pins = [];
    map.routes = [];

    if (map.scale === "galaxy") {
      const count = map.gen.systemCount || 18;
      const arms = map.gen.arms || 4;
      const palette = ["#7c6cf0", "#38bdf8", "#f0884f", "#38b89a", "#e0b341", "#e65e99", "#ebe9f7"];
      for (let i = 0; i < count; i++) {
        let x = 0, y = 0, z = 0;
        if (i === 0) {
          x = (rng() - 0.5) * 35;
          y = (rng() - 0.5) * 35;
          z = (rng() - 0.5) * 18;
        } else if (map.gen.shape === "ring") {
          const ang = (i / count) * Math.PI * 2 + (rng() - 0.5) * 0.28;
          const r = 210 + (rng() - 0.5) * 155;
          x = Math.cos(ang) * r;
          y = Math.sin(ang) * r;
          z = (rng() - 0.5) * 120;
        } else if (map.gen.shape === "cluster") {
          const ang = rng() * Math.PI * 2;
          const r = Math.pow(rng(), 0.72) * 370;
          x = Math.cos(ang) * r;
          y = Math.sin(ang) * r;
          z = (rng() - 0.5) * 165;
        } else {
          const arm = i % arms;
          const frac = (i + 0.5) / count;
          const r = 55 + frac * 345 + (rng() - 0.5) * 34;
          const swirl = (map.gen.shape === "barred" ? 2.1 : 2.9) * (r / 390);
          const ang = (arm / arms) * Math.PI * 2 + swirl + (rng() - 0.5) * 0.42;
          x = Math.cos(ang) * r;
          y = Math.sin(ang) * r;
          z = (rng() - 0.5) * (135 * (1 - frac * 0.35));
        }
        map.pins.push({
          id: uid(),
          name: pickName(rng),
          kind: i === 0 ? "capital" : (rng() < 0.45 ? "planet" : (rng() < 0.22 ? "station" : "system")),
          x: Math.round(x),
          y: Math.round(y),
          z: Math.round(z),
          color: palette[Math.floor(rng() * palette.length)],
          size: i === 0 ? 12 : (7 + Math.floor(rng() * 4)),
          notes: "",
          entryId: "",
          childMapId: "",
          planetType: ["terrestrial", "desert", "lava", "gas", "ice_giant", "ice", "ocean", "toxic"][i % 8],
          rings: (i % 8 === 3 || i % 8 === 4 || (i > 0 && i % 6 === 0))
        });
      }
      // Red de rutas hiperespaciales [árbol mínimo + algunos enlaces cruzados]
      const connected = new Set([0]);
      while (connected.size < map.pins.length) {
        let bestA = -1, bestB = -1, bestD = Infinity;
        connected.forEach(a => {
          for (let b = 0; b < map.pins.length; b++) {
            if (connected.has(b)) continue;
            const d = Math.hypot(map.pins[a].x - map.pins[b].x, map.pins[a].y - map.pins[b].y, (map.pins[a].z - map.pins[b].z) * 0.7);
            if (d < bestD) { bestD = d; bestA = a; bestB = b; }
          }
        });
        if (bestB < 0) break;
        connected.add(bestB);
        map.routes.push({
          id: uid(),
          from: map.pins[bestA].id,
          to: map.pins[bestB].id,
          label: "",
          color: "#5b7cfa",
          style: "dashed"
        });
      }
      for (let extra = 0; extra < Math.min(4, Math.floor(map.pins.length / 4)); extra++) {
        const a = Math.floor(rng() * map.pins.length);
        let bestB = -1, bestD = Infinity;
        for (let b = 0; b < map.pins.length; b++) {
          if (a === b) continue;
          const exists = map.routes.some(r =>
            (r.from === map.pins[a].id && r.to === map.pins[b].id) ||
            (r.from === map.pins[b].id && r.to === map.pins[a].id)
          );
          if (exists) continue;
          const d = Math.hypot(map.pins[a].x - map.pins[b].x, map.pins[a].y - map.pins[b].y);
          if (d < bestD) { bestD = d; bestB = b; }
        }
        if (bestB >= 0 && bestD < 260) {
          map.routes.push({
            id: uid(),
            from: map.pins[a].id,
            to: map.pins[bestB].id,
            label: "",
            color: "#38b89a",
            style: "dotted"
          });
        }
      }
      return;
    }

    if (map.scale === "planet") {
      const colors = ["#f0884f", "#38b89a", "#7c6cf0", "#e0b341", "#e65e99"];
      const isGas = map.gen.palette === "gas" || map.gen.palette === "ice_giant";
      const targetPins = isGas ? 6 : 9;
      let tries = 0;
      while (map.pins.length < targetPins && tries++ < 200) {
        const x = (rng() - 0.5) * 740;
        const y = (rng() - 0.5) * 680;
        if (!isGas) {
          const nx = x / WORLD_HALF;
          const ny = y / WORLD_HALF;
          const h = fbm2D(nx * (map.gen.roughness || 2.6) + 4, ny * (map.gen.roughness || 2.6) + 4, map.gen.seed || 1, 3);
          if (h < (map.gen.seaLevel || 0.44) - 0.02 || h > 0.90) continue;
        }
        if (map.pins.some(p => Math.hypot(p.x - x, p.y - y) < 110)) continue;
        const isCap = map.pins.length === 0;
        map.pins.push({
          id: uid(),
          name: pickName(rng),
          kind: isGas ? (isCap ? "port" : "landmark") : (isCap ? "capital" : (rng() < 0.25 ? "port" : (rng() < 0.5 ? "city" : "landmark"))),
          x: Math.round(x),
          y: Math.round(y),
          z: 6,
          color: isCap ? "#f0884f" : colors[map.pins.length % colors.length],
          size: isCap ? 11 : 8,
          notes: "",
          entryId: "",
          childMapId: ""
        });
      }
      for (let i = 1; i < map.pins.length; i++) {
        let best = 0, bestD = Infinity;
        for (let j = 0; j < i; j++) {
          const d = Math.hypot(map.pins[i].x - map.pins[j].x, map.pins[i].y - map.pins[j].y);
          if (d < bestD) { bestD = d; best = j; }
        }
        if (bestD < 360) {
          map.routes.push({
            id: uid(),
            from: map.pins[best].id,
            to: map.pins[i].id,
            label: "",
            color: "#e0b341",
            style: "solid"
          });
        }
      }
      return;
    }

    if (map.scale === "city") {
      const colors = ["#7c6cf0", "#38b89a", "#f0884f", "#38bdf8", "#e0b341", "#e65e99"];
      const count = 8;
      map.pins.push({
        id: uid(),
        name: "Ciudadela Central",
        kind: "citadel",
        x: 0,
        y: 0,
        z: Math.round((map.gen.maxHeight || 78) * 0.95),
        color: "#f0884f",
        size: 11,
        notes: "",
        entryId: "",
        childMapId: ""
      });
      for (let i = 1; i < count; i++) {
        const ang = ((i - 1) / (count - 1)) * Math.PI * 2 + (rng() - 0.5) * 0.35;
        const r = 130 + rng() * 190;
        map.pins.push({
          id: uid(),
          name: pickName(rng, CITY_PREFIX),
          kind: i % 3 === 0 ? "port" : (i % 2 === 0 ? "district" : "plaza"),
          x: Math.round(Math.cos(ang) * r),
          y: Math.round(Math.sin(ang) * r),
          z: 22,
          color: colors[i % colors.length],
          size: 8,
          notes: "",
          entryId: "",
          childMapId: ""
        });
      }
      for (let i = 1; i < map.pins.length; i++) {
        if (i <= 4) {
          map.routes.push({
            id: uid(),
            from: map.pins[0].id,
            to: map.pins[i].id,
            label: "",
            color: "#38bdf8",
            style: "solid"
          });
        }
      }
    }
  }

  function createNewMap({ name, scale = "galaxy", parentId = "", parentPinId = "", seed = null, withPins = true, palette = "terrestrial", rings = null }) {
    const ms = ensureMapsState();
    const s = seed != null ? seed : Math.floor(10000 + Math.random() * 899999);
    const pal = PLANET_PALETTES[palette] ? palette : "terrestrial";
    const defaultRings = rings !== null ? Boolean(rings) : (pal === "gas" || pal === "ice_giant");
    const base = {
      id: uid(),
      name: (name || "").trim() || `${SCALE_META[scale].short} ${ms.items.filter(x => x.scale === scale).length + 1}`,
      scale,
      parentId,
      parentPinId,
      bgImg: "",
      bgOpacity: 0.72,
      gen: {
        seed: s,
        shape: "spiral",
        arms: 4,
        stars: 580,
        systemCount: 18,
        seaLevel: pal === "ocean" ? 0.56 : 0.44,
        roughness: 2.6,
        relief: 1.2,
        palette: pal,
        layout: "radial",
        density: 0.74,
        maxHeight: 82,
        hasWall: true,
        hasRiver: true,
        clouds: pal !== "desert",
        rings: defaultRings,
        ringTilt: 0.26,
        ringSize: 2.25,
        ringDensity: 0.95,
        ringColor: "",
        atmo: 0.9
      },
      pins: [],
      routes: [],
      zones: [],
      camera: {
        x: 0,
        y: 0,
        zoom: scale === "city" ? 0.92 : 0.78,
        pitch: scale === "galaxy" ? 0.86 : 0.92,
        yaw: -0.38
      }
    };
    if (withPins) generateProceduralPinsForMap(base);
    ms.items.push(base);
    return base;
  }

  function createSampleThreeScaleHierarchy() {
    const ms = ensureMapsState();
    const galaxy = createNewMap({ name: "Galaxia Nyxia", scale: "galaxy", seed: 42187, withPins: true });
    const homePin = galaxy.pins[0] || galaxy.pins[1];
    const planet = createNewMap({
      name: homePin ? `Planeta ${homePin.name}` : "Planeta Aethel",
      scale: "planet",
      parentId: galaxy.id,
      parentPinId: homePin ? homePin.id : "",
      seed: 78213,
      withPins: true
    });
    if (homePin) {
      homePin.kind = "planet";
      homePin.planetType = "terrestrial";
      homePin.rings = true;
      planet.gen.rings = true;
      homePin.childMapId = planet.id;
      homePin.notes = "Planeta principal con anillos 3D y mapa planetario vinculado. Acerca con la rueda o haz doble clic para entrar.";
    }
    const capPin = planet.pins[0];
    const city = createNewMap({
      name: capPin ? `Ciudad ${capPin.name}` : "Ciudadela Vesper",
      scale: "city",
      parentId: planet.id,
      parentPinId: capPin ? capPin.id : "",
      seed: 31904,
      withPins: true
    });
    if (capPin) {
      capPin.childMapId = city.id;
      capPin.notes = "Capital planetaria con plano urbano 3D vinculado. Acerca con la rueda o haz doble clic para entrar.";
    }
    ms.activeMapId = galaxy.id;
    scheduleSave(true);
    return galaxy;
  }

  /* ---------- Cachés procedurales por escala ---------- */
  function getGalaxyCache(map) {
    const key = `${map.id}:gal:${map.gen.seed}:${map.gen.shape}:${map.gen.arms}:${map.gen.stars}`;
    if (procCache.has(key)) return procCache.get(key);
    invalidateMapCache(map.id);

    const rng = mulberry32(map.gen.seed);
    const stars = [];
    const starCols = ["#ebe9f7", "#c4d7ff", "#ffd6a8", "#a8e6ff", "#d4b8ff", "#ffbcd9"];
    const total = map.gen.stars || 560;
    const arms = map.gen.arms || 4;

    for (let i = 0; i < total; i++) {
      let x = 0, y = 0, z = 0;
      const inCore = rng() < 0.14;
      if (inCore) {
        const ang = rng() * Math.PI * 2;
        const r = Math.pow(rng(), 1.8) * 95;
        x = Math.cos(ang) * r;
        y = Math.sin(ang) * r;
        z = (rng() - 0.5) * 44;
      } else if (map.gen.shape === "ring") {
        const ang = rng() * Math.PI * 2;
        const r = 225 + (rng() - 0.5) * 195;
        x = Math.cos(ang) * r;
        y = Math.sin(ang) * r;
        z = (rng() - 0.5) * 95;
      } else if (map.gen.shape === "cluster") {
        const ang = rng() * Math.PI * 2;
        const r = Math.pow(rng(), 0.85) * 420;
        x = Math.cos(ang) * r;
        y = Math.sin(ang) * r;
        z = (rng() - 0.5) * 180;
      } else {
        const arm = i % arms;
        const t = Math.pow(rng(), 0.78);
        const r = 30 + t * 400;
        const barOffset = map.gen.shape === "barred" && r < 110 ? 0.25 : 1;
        const swirl = (map.gen.shape === "barred" ? 2.2 : 3.0) * (r / 410) * barOffset;
        const spread = (rng() - 0.5) * (0.45 + t * 0.55);
        const ang = (arm / arms) * Math.PI * 2 + swirl + spread;
        x = Math.cos(ang) * r;
        y = Math.sin(ang) * r;
        z = (rng() - 0.5) * (95 * (1 - t * 0.5));
      }
      stars.push({
        x, y, z,
        size: 0.8 + Math.pow(rng(), 2) * 2.1,
        color: starCols[Math.floor(rng() * starCols.length)],
        alpha: 0.28 + rng() * 0.65
      });
    }

    const nebulae = [];
    const nebCols = ["#7c6cf0", "#38bdf8", "#e65e99", "#38b89a", "#f0884f"];
    for (let i = 0; i < 18; i++) {
      const arm = i % arms;
      const frac = (i + 0.3) / 18;
      const r = map.gen.shape === "ring" ? (200 + (rng() - 0.5) * 120) : (40 + frac * 330);
      const ang = map.gen.shape === "cluster"
        ? rng() * Math.PI * 2
        : (arm / arms) * Math.PI * 2 + 2.6 * (r / 400) + (rng() - 0.5) * 0.4;
      nebulae.push({
        x: Math.cos(ang) * r,
        y: Math.sin(ang) * r,
        z: (rng() - 0.5) * 60,
        r: 65 + rng() * 95,
        color: nebCols[i % nebCols.length],
        alpha: 0.08 + rng() * 0.07
      });
    }

    const data = { stars, nebulae };
    procCache.set(key, data);
    return data;
  }

  function planetColorAt(h, sea, pal) {
    if (h < sea * 0.62) return pal.deep;
    if (h < sea) return pal.shallow;
    const landT = clamp((h - sea) / Math.max(0.05, 1 - sea), 0, 1);
    if (landT < 0.08) return pal.coast;
    if (landT < 0.34) return pal.low;
    if (landT < 0.62) return pal.mid;
    if (landT < 0.84) return pal.high;
    return pal.peak;
  }

  function getPlanetCache(map) {
    const key = `${map.id}:pla:${map.gen.seed}:${map.gen.seaLevel}:${map.gen.roughness}:${map.gen.palette}`;
    if (procCache.has(key)) return procCache.get(key);
    invalidateMapCache(map.id);

    const N = 64;
    const heights = new Float32Array((N + 1) * (N + 1));
    const seed = map.gen.seed || 1;
    const freq = (map.gen.roughness || 2.6) * 1.15;
    const sea = map.gen.seaLevel || 0.44;
    const pal = PLANET_PALETTES[map.gen.palette] || PLANET_PALETTES.terrestrial;

    for (let j = 0; j <= N; j++) {
      const ny = (j / N) * 2 - 1;
      for (let i = 0; i <= N; i++) {
        const nx = (i / N) * 2 - 1;
        const warpX = fbm2D(nx * 1.3 + 5.1, ny * 1.3 + 1.7, seed + 31, 3) - 0.5;
        const warpY = fbm2D(nx * 1.3 + 9.2, ny * 1.3 + 6.4, seed + 67, 3) - 0.5;
        let h = fbm2D((nx + warpX * 0.42) * freq + 4, (ny + warpY * 0.42) * freq + 4, seed, 5);
        // Suave caída en bordes para formar masa continental limpia
        const edge = Math.max(Math.abs(nx), Math.abs(ny));
        const radial = Math.hypot(nx, ny);
        const falloff = smoothstep(0.76, 1.08, Math.max(edge, radial * 0.88));
        h = clamp(h * (1 - falloff * 0.68), 0, 1);
        heights[j * (N + 1) + i] = h;
      }
    }

    // Canvas 2D pre-renderizado con sombreado de relieve y líneas de costa
    const texSize = 384;
    const tex = document.createElement("canvas");
    tex.width = texSize;
    tex.height = texSize;
    const tctx = tex.getContext("2d");
    const imgData = tctx.createImageData(texSize, texSize);
    const d = imgData.data;

    const sampleAt = (u, v) => {
      const gx = clamp(u * N, 0, N - 0.001);
      const gy = clamp(v * N, 0, N - 0.001);
      const x0 = Math.floor(gx);
      const y0 = Math.floor(gy);
      const fx = gx - x0;
      const fy = gy - y0;
      const row0 = y0 * (N + 1);
      const row1 = (y0 + 1) * (N + 1);
      const a = heights[row0 + x0];
      const b = heights[row0 + x0 + 1];
      const c = heights[row1 + x0];
      const dd = heights[row1 + x0 + 1];
      return a + (b - a) * fx + (c - a) * fy + (a - b - c + dd) * fx * fy;
    };

    for (let py = 0; py < texSize; py++) {
      const v = py / (texSize - 1);
      for (let px = 0; px < texSize; px++) {
        const u = px / (texSize - 1);
        const h = sampleAt(u, v);
        const col = planetColorAt(h, sea, pal);
        let shade = 1;
        if (h >= sea) {
          const hx = sampleAt(Math.min(1, u + 1 / texSize), v) - h;
          const hy = sampleAt(u, Math.min(1, v + 1 / texSize)) - h;
          shade = clamp(1.02 - (hx + hy) * 14, 0.68, 1.32);
          // Resalte fino de costa
          if (h < sea + 0.015) shade *= 1.12;
        } else {
          shade = 0.85 + 0.22 * (h / Math.max(0.05, sea));
        }
        const idx = (py * texSize + px) * 4;
        d[idx] = clamp(Math.round(col[0] * shade), 0, 255);
        d[idx + 1] = clamp(Math.round(col[1] * shade), 0, 255);
        d[idx + 2] = clamp(Math.round(col[2] * shade), 0, 255);
        d[idx + 3] = 255;
      }
    }
    tctx.putImageData(imgData, 0, 0);

    // Malla 3D reducida [38x38 celdas] precalculada con colores sombreados
    const M = 38;
    const meshH = new Float32Array((M + 1) * (M + 1));
    for (let j = 0; j <= M; j++) {
      for (let i = 0; i <= M; i++) {
        meshH[j * (M + 1) + i] = sampleAt(i / M, j / M);
      }
    }

    const data = { N, heights, tex, M, meshH, pal, sea };
    procCache.set(key, data);
    return data;
  }

  function samplePlanetNormalizedHeight(pData, wx, wy) {
    const u = clamp((wx + WORLD_HALF) / (WORLD_HALF * 2), 0, 1);
    const v = clamp((wy + WORLD_HALF) / (WORLD_HALF * 2), 0, 1);
    const N = pData.N;
    const gx = clamp(u * N, 0, N - 0.001);
    const gy = clamp(v * N, 0, N - 0.001);
    const x0 = Math.floor(gx);
    const y0 = Math.floor(gy);
    const fx = gx - x0;
    const fy = gy - y0;
    const row0 = y0 * (N + 1);
    const row1 = (y0 + 1) * (N + 1);
    const a = pData.heights[row0 + x0];
    const b = pData.heights[row0 + x0 + 1];
    const c = pData.heights[row1 + x0];
    const d = pData.heights[row1 + x0 + 1];
    return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
  }

  function planetElevationZ(map, pData, wx, wy) {
    const h = samplePlanetNormalizedHeight(pData, wx, wy);
    const sea = map.gen.seaLevel || 0.44;
    if (h <= sea) return 0;
    const rel = (h - sea) / Math.max(0.05, 1 - sea);
    return Math.pow(rel, 1.35) * 115 * (map.gen.relief || 1.15);
  }

  function getCityCache(map) {
    const key = `${map.id}:cit:${map.gen.seed}:${map.gen.layout}:${map.gen.density}:${map.gen.maxHeight}:${map.gen.hasWall}:${map.gen.hasRiver}`;
    if (procCache.has(key)) return procCache.get(key);
    invalidateMapCache(map.id);

    const rng = mulberry32(map.gen.seed);
    const maxH = map.gen.maxHeight || 78;
    const density = map.gen.density || 0.72;
    const layout = map.gen.layout || "radial";

    // Río curvo opcional
    const river = [];
    if (map.gen.hasRiver) {
      const amp = 45 + rng() * 55;
      const offset = (rng() - 0.5) * 140;
      const phase = rng() * Math.PI * 2;
      for (let i = 0; i <= 24; i++) {
        const t = i / 24;
        const x = -WORLD_HALF + t * WORLD_HALF * 2;
        const y = offset + Math.sin(t * Math.PI * 2 + phase) * amp + 115;
        river.push({ x, y });
      }
    }

    const nearRiver = (x, y) => {
      if (!river.length) return false;
      for (let i = 0; i < river.length; i++) {
        if (Math.hypot(x - river[i].x, y - river[i].y) < 38) return true;
      }
      return false;
    };

    // Calles y avenidas principales
    const roads = [];
    if (layout === "radial") {
      const spokes = 6;
      for (let i = 0; i < spokes; i++) {
        const ang = (i / spokes) * Math.PI * 2 + 0.15;
        roads.push([
          { x: Math.cos(ang) * 46, y: Math.sin(ang) * 46 },
          { x: Math.cos(ang) * 410, y: Math.sin(ang) * 410 }
        ]);
      }
      [125, 245, 355].forEach(rad => {
        const ring = [];
        for (let i = 0; i <= 32; i++) {
          const a = (i / 32) * Math.PI * 2;
          ring.push({ x: Math.cos(a) * rad, y: Math.sin(a) * rad });
        }
        roads.push(ring);
      });
    } else {
      for (let g = -360; g <= 360; g += 90) {
        roads.push([{ x: g, y: -410 }, { x: g, y: 410 }]);
        roads.push([{ x: -410, y: g }, { x: 410, y: g }]);
      }
    }

    // Muralla perimetral opcional
    const wall = [];
    if (map.gen.hasWall) {
      const sides = layout === "grid" ? 4 : 8;
      const r = layout === "grid" ? 430 : 385;
      const rot = layout === "grid" ? Math.PI / 4 : Math.PI / 8;
      for (let i = 0; i < sides; i++) {
        const a = rot + (i / sides) * Math.PI * 2;
        wall.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
      }
    }

    // Edificios procedurales con extrusión 3D
    const buildings = [];
    const districtTints = ["#322c52", "#2b3854", "#3c2e4d", "#283d46", "#3d3345"];
    const accentCols = ["#7c6cf0", "#38bdf8", "#38b89a", "#f0884f", "#e0b341"];

    // Torre central / Ciudadela
    buildings.push({
      x: 0, y: 0, w: 46, d: 46, h: maxH,
      color: "#3f386b", accent: "#7c6cf0", glow: true
    });

    const targetCount = Math.round(90 + density * 145);
    let attempts = 0;
    while (buildings.length < targetCount && attempts++ < targetCount * 6) {
      let x = 0, y = 0;
      if (layout === "grid") {
        const cellX = Math.floor((rng() - 0.5) * 8) * 90 + 45;
        const cellY = Math.floor((rng() - 0.5) * 8) * 90 + 45;
        x = cellX + (rng() - 0.5) * 48;
        y = cellY + (rng() - 0.5) * 48;
      } else if (layout === "radial") {
        const ang = rng() * Math.PI * 2;
        const r = 68 + Math.pow(rng(), 0.72) * 300;
        x = Math.cos(ang) * r;
        y = Math.sin(ang) * r;
      } else {
        const ang = rng() * Math.PI * 2;
        const r = 60 + Math.pow(rng(), 0.85) * 330;
        x = Math.cos(ang) * r + (rng() - 0.5) * 55;
        y = Math.sin(ang) * r + (rng() - 0.5) * 55;
      }
      if (Math.hypot(x, y) < 58 || Math.hypot(x, y) > 372) continue;
      if (nearRiver(x, y)) continue;
      const distNorm = clamp(Math.hypot(x, y) / 380, 0, 1);
      const w = 16 + rng() * 26;
      const d = 16 + rng() * 26;
      if (buildings.some(b => Math.abs(b.x - x) < (b.w + w) * 0.56 && Math.abs(b.y - y) < (b.d + d) * 0.56)) {
        continue;
      }
      const h = Math.max(10, Math.round((1 - distNorm * 0.72) * maxH * (0.32 + rng() * 0.68)));
      const sector = Math.floor(((Math.atan2(y, x) + Math.PI) / (Math.PI * 2)) * districtTints.length) % districtTints.length;
      buildings.push({
        x, y, w, d, h,
        color: districtTints[sector],
        accent: accentCols[sector],
        glow: h > maxH * 0.62
      });
    }

    const data = { river, roads, wall, buildings };
    procCache.set(key, data);
    return data;
  }

  /* ---------- Imagen de fondo opcional vía ImageStore ---------- */
  function getBgImageEntry(ref) {
    if (!ref) return null;
    let entry = bgImgCache.get(ref);
    if (entry) return entry;
    entry = { img: new Image(), loaded: false, failed: false };
    bgImgCache.set(ref, entry);
    ImageStore.url(ref, "med").then(url => {
      if (!url) { entry.failed = true; return; }
      entry.img.onload = () => { entry.loaded = true; requestDraw(); };
      entry.img.onerror = () => { entry.failed = true; };
      entry.img.src = url;
    });
    return entry;
  }

  /* Mapeo afín de un triángulo texturizado para inclinar imágenes personalizadas en 3D */
  function drawTexturedTriangle(img, sx0, sy0, sx1, sy1, sx2, sy2, u0, v0, u1, v1, u2, v2) {
    const det = (u0 - u2) * (v1 - v2) - (u1 - u2) * (v0 - v2);
    if (Math.abs(det) < 1e-5) return;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(sx0, sy0);
    ctx.lineTo(sx1, sy1);
    ctx.lineTo(sx2, sy2);
    ctx.closePath();
    ctx.clip();

    const a = ((sx0 - sx2) * (v1 - v2) - (sx1 - sx2) * (v0 - v2)) / det;
    const b = ((sy0 - sy2) * (v1 - v2) - (sy1 - sy2) * (v0 - v2)) / det;
    const c = ((u0 - u2) * (sx1 - sx2) - (u1 - u2) * (sx0 - sx2)) / det;
    const d = ((u0 - u2) * (sy1 - sy2) - (u1 - u2) * (sy0 - sy2)) / det;
    const e = sx2 - a * u2 - c * v2;
    const f = sy2 - b * u2 - d * v2;
    ctx.transform(a, b, c, d, e, f);
    ctx.drawImage(img, 0, 0);
    ctx.restore();
  }

  function drawWarpedGroundImage(img, cam, opacity) {
    if (!img || !img.naturalWidth || !img.naturalHeight) return;
    const iw = img.naturalWidth;
    const ih = img.naturalHeight;
    ctx.save();
    ctx.globalAlpha *= opacity;
    if (cam.pitch < 0.02 && Math.abs(cam.yaw) < 0.01) {
      const p0 = project(-WORLD_HALF, -WORLD_HALF, 0, cam);
      const p1 = project(WORLD_HALF, WORLD_HALF, 0, cam);
      if (p0 && p1) {
        ctx.drawImage(img, p0.sx, p0.sy, p1.sx - p0.sx, p1.sy - p0.sy);
      }
      ctx.restore();
      return;
    }
    const segs = 6;
    const pts = [];
    for (let j = 0; j <= segs; j++) {
      const wy = -WORLD_HALF + (j / segs) * WORLD_HALF * 2;
      for (let i = 0; i <= segs; i++) {
        const wx = -WORLD_HALF + (i / segs) * WORLD_HALF * 2;
        pts.push(project(wx, wy, 0, cam));
      }
    }
    for (let j = 0; j < segs; j++) {
      const v0 = (j / segs) * ih;
      const v1 = ((j + 1) / segs) * ih;
      for (let i = 0; i < segs; i++) {
        const u0 = (i / segs) * iw;
        const u1 = ((i + 1) / segs) * iw;
        const p00 = pts[j * (segs + 1) + i];
        const p10 = pts[j * (segs + 1) + i + 1];
        const p01 = pts[(j + 1) * (segs + 1) + i];
        const p11 = pts[(j + 1) * (segs + 1) + i + 1];
        if (!p00 || !p10 || !p01 || !p11) continue;
        drawTexturedTriangle(img, p00.sx, p00.sy, p10.sx, p10.sy, p11.sx, p11.sy, u0, v0, u1, v0, u1, v1);
        drawTexturedTriangle(img, p00.sx, p00.sy, p11.sx, p11.sy, p01.sx, p01.sy, u0, v0, u1, v1, u0, v1);
      }
    }
    ctx.restore();
  }

  /* ---------- Motor de proyección 2D cenital <-> 3D picada/frontal ---------- */
  function project(wx, wy, wz, cam) {
    const dx = wx - cam.x;
    const dy = wy - cam.y;
    const dz = wz;
    const cy = Math.cos(cam.yaw);
    const sy = Math.sin(cam.yaw);
    const rx = dx * cy - dy * sy;
    const ry = dx * sy + dy * cy;
    const rz = dz;

    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const persp = sp;

    const zEff = FOV_DIST + persp * (-ry * sp - rz * cp);
    if (zEff < 120) return null;
    const ps = FOV_DIST / zEff;
    const scale = cam.zoom * ps;
    const sx = viewW / 2 + rx * scale;
    const syScreen = viewH / 2 + (ry * cp - rz * sp) * scale;
    return { sx, sy: syScreen, zEff, scale };
  }

  function unproject(sx, syScreen, cam, planeZ = 0) {
    const u = (sx - viewW / 2) / Math.max(1e-4, cam.zoom);
    const v = (syScreen - viewH / 2) / Math.max(1e-4, cam.zoom);
    const cp = Math.cos(cam.pitch);
    const sp = Math.sin(cam.pitch);
    const persp = sp;
    const den = FOV_DIST * cp + v * persp * sp;
    if (Math.abs(den) < 1e-3) return null;
    const ry = (v * (FOV_DIST - persp * planeZ * cp) + FOV_DIST * planeZ * sp) / den;
    const zEff = FOV_DIST + persp * (-ry * sp - planeZ * cp);
    if (zEff < 120) return null;
    const rx = u * (zEff / FOV_DIST);
    const cy = Math.cos(cam.yaw);
    const sy = Math.sin(cam.yaw);
    const dx = rx * cy + ry * sy;
    const dy = -rx * sy + ry * cy;
    return { x: cam.x + dx, y: cam.y + dy };
  }

  function effectivePinZ(map, pin, planetData) {
    if (map.scale === "planet" && planetData) {
      return planetElevationZ(map, planetData, pin.x, pin.y) + (pin.z || 0);
    }
    return pin.z || 0;
  }

  /* ---------- Proyección Esférica 3D del Globo Planetario ---------- */
  function isPlanetGlobe(map) {
    return Boolean(map && map.scale === "planet" && map.camera.pitch > 0.08 && glRenderer && glRenderer.ready);
  }

  function getGlobeTilt(cam) {
    return clamp((cam.pitch - 0.78) * 1.85, -1.22, 1.22);
  }

  function worldToSphereUnit(wx, wy) {
    const lon = (wx / WORLD_HALF) * Math.PI;
    const lat = -(wy / WORLD_HALF) * (Math.PI * 0.48);
    const cl = Math.cos(lat);
    return { x: cl * Math.sin(lon), y: Math.sin(lat), z: cl * Math.cos(lon) };
  }

  function sphereUnitToWorld(ux, uy, uz) {
    const lat = Math.asin(clamp(uy, -1, 1));
    const lon = Math.atan2(ux, uz);
    return {
      x: (lon / Math.PI) * WORLD_HALF,
      y: -(lat / (Math.PI * 0.48)) * WORLD_HALF
    };
  }

  function rotateGlobeVec(v, yaw, tilt) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    const x1 = v.x * cy + v.z * sy;
    const y1 = v.y;
    const z1 = -v.x * sy + v.z * cy;
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    return {
      x: x1,
      y: y1 * ct - z1 * st,
      z: y1 * st + z1 * ct
    };
  }

  function invRotateGlobeVec(v, yaw, tilt) {
    const ct = Math.cos(tilt), st = Math.sin(tilt);
    const x1 = v.x;
    const y1 = v.y * ct + v.z * st;
    const z1 = -v.y * st + v.z * ct;
    const cy = Math.cos(yaw), sy = Math.sin(yaw);
    return {
      x: x1 * cy - z1 * sy,
      y: y1,
      z: x1 * sy + z1 * cy
    };
  }

  function projectGlobe(wx, wy, altNorm, cam) {
    const R = Math.min(viewW, viewH) * 0.36 * cam.zoom;
    const D = 4.0;
    const tilt = getGlobeTilt(cam);
    const u = worldToSphereUnit(wx, wy);
    const r = rotateGlobeVec(u, cam.yaw, tilt);
    const rad = 1.0 + altNorm;
    const px = r.x * rad, py = r.y * rad, pz = r.z * rad;
    const dz = D - pz;
    if (dz < 0.5) return null;
    const sc = (D * R) / dz;
    return {
      sx: viewW * 0.5 + px * sc,
      sy: viewH * 0.5 - py * sc,
      zEff: dz * 350,
      scale: sc / 360,
      visible: r.z > 0.20,
      rz: r.z
    };
  }

  function unprojectGlobe(sx, sy, cam) {
    const R = Math.min(viewW, viewH) * 0.36 * cam.zoom;
    const D = 4.0;
    const dx = (sx - viewW * 0.5) / (D * Math.max(1, R));
    const dy = -(sy - viewH * 0.5) / (D * Math.max(1, R));
    const dz = -1.0;
    const a = dx * dx + dy * dy + dz * dz;
    const b = 2.0 * D * dz;
    const c = D * D - 1.0;
    const disc = b * b - 4.0 * a * c;
    if (disc < 0) return null;
    const t = (-b - Math.sqrt(disc)) / (2.0 * a);
    const hit = { x: t * dx, y: t * dy, z: D + t * dz };
    const u = invRotateGlobeVec(hit, cam.yaw, getGlobeTilt(cam));
    return sphereUnitToWorld(u.x, u.y, u.z);
  }

  function projectMapPoint(map, wx, wy, wz, cam, pData) {
    if (isPlanetGlobe(map)) {
      return projectGlobe(wx, wy, Math.max(0, wz) * 0.0008, cam);
    }
    if (map.scale === "planet" && glRenderer && glRenderer.ready) {
      return {
        sx: viewW * 0.5 + (wx - cam.x) * cam.zoom,
        sy: viewH * 0.5 + (wy - cam.y) * cam.zoom,
        zEff: FOV_DIST - wz,
        scale: cam.zoom,
        visible: true,
        rz: 1
      };
    }
    const p = project(wx, wy, wz, cam);
    return p ? { ...p, visible: true, rz: 1 } : null;
  }

  function unprojectMapPoint(map, sx, sy, cam, planeZ = 0) {
    if (isPlanetGlobe(map)) {
      return unprojectGlobe(sx, sy, cam);
    }
    if (map.scale === "planet" && glRenderer && glRenderer.ready) {
      return {
        x: cam.x + (sx - viewW * 0.5) / Math.max(1e-4, cam.zoom),
        y: cam.y + (sy - viewH * 0.5) / Math.max(1e-4, cam.zoom)
      };
    }
    return unproject(sx, sy, cam, planeZ);
  }

  function pinSeedFromId(id) {
    let h = 2166136261;
    const s = String(id || "x");
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0) % 90000 + 100;
  }

  function buildGalaxySphereSpecs(map, cam) {
    const palList = ["terrestrial", "desert", "lava", "gas", "ice_giant", "ice", "ocean", "toxic"];
    const specs = [];
    for (const pin of (map.pins || [])) {
      const top = project(pin.x, pin.y, pin.z || 0, cam);
      if (!top) continue;
      const child = pin.childMapId ? mapById(pin.childMapId) : null;
      const pSeed = child ? (child.gen.seed || 100) : pinSeedFromId(pin.id);
      let nodeMode = 0; // 0 planeta 3D, 1 estrella 3D, 2 estación/anomalía
      if (child && child.scale === "planet") {
        nodeMode = 0;
      } else if (pin.kind === "planet" || pin.kind === "ruin") {
        nodeMode = 0;
      } else if (pin.kind === "station" || pin.kind === "anomaly") {
        nodeMode = 2;
      } else {
        nodeMode = 1;
      }
      const palette = child
        ? (child.gen.palette || "terrestrial")
        : (pin.planetType && PLANET_PALETTES[pin.planetType] ? pin.planetType : palList[pSeed % palList.length]);
      const sea = child ? (child.gen.seaLevel || 0.44) : 0.44;
      const rough = child ? (child.gen.roughness || 2.5) : 2.4;
      const hasClouds = child
        ? (child.gen.clouds !== false)
        : (palette === "terrestrial" || palette === "ocean" || palette === "ice");
      const hasRings = child
        ? Boolean(child.gen.rings)
        : (typeof pin.rings === "boolean" ? pin.rings : (nodeMode === 0 && (palette === "gas" || pSeed % 5 === 0)));
      const ringTilt = child ? (child.gen.ringTilt ?? 0.26) : (0.24 + ((pSeed % 7) - 3) * 0.08);
      const ringSize = child ? (child.gen.ringSize ?? 2.25) : 2.22;
      const baseR = (pin.size || 9) * (nodeMode === 0 ? 1.55 : 1.35);
      const radiusPx = clamp(baseR * clamp(top.scale * 0.92, 0.58, 1.85), 7.5, 42);
      specs.push({
        pin,
        sx: top.sx,
        sy: top.sy,
        zEff: top.zEff,
        radiusPx,
        nodeMode,
        palette,
        seed: pSeed,
        sea,
        rough,
        hasClouds,
        hasRings,
        ringTilt,
        ringSize,
        selected: selected?.kind === "pin" && selected.id === pin.id,
        color: pin.color || "#7c6cf0"
      });
    }
    specs.sort((a, b) => b.zEff - a.zEff);
    return specs;
  }

  /* ---------- Renderizado de cada escala ---------- */
  function drawGridPlane(cam, polar = false) {
    ctx.save();
    ctx.lineWidth = 1;
    if (polar) {
      ctx.strokeStyle = "rgba(124,108,240,0.13)";
      [110, 220, 330, 440].forEach(rad => {
        ctx.beginPath();
        let started = false;
        for (let i = 0; i <= 56; i++) {
          const a = (i / 56) * Math.PI * 2;
          const p = project(Math.cos(a) * rad, Math.sin(a) * rad, 0, cam);
          if (!p) { started = false; continue; }
          if (!started) { ctx.moveTo(p.sx, p.sy); started = true; }
          else ctx.lineTo(p.sx, p.sy);
        }
        ctx.stroke();
      });
      ctx.strokeStyle = "rgba(124,108,240,0.10)";
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const p0 = project(0, 0, 0, cam);
        const p1 = project(Math.cos(a) * 440, Math.sin(a) * 440, 0, cam);
        if (p0 && p1) {
          ctx.beginPath();
          ctx.moveTo(p0.sx, p0.sy);
          ctx.lineTo(p1.sx, p1.sy);
          ctx.stroke();
        }
      }
    } else {
      ctx.strokeStyle = "rgba(144,140,171,0.10)";
      for (let g = -WORLD_HALF; g <= WORLD_HALF; g += 92) {
        const a1 = project(g, -WORLD_HALF, 0, cam);
        const a2 = project(g, WORLD_HALF, 0, cam);
        if (a1 && a2) { ctx.beginPath(); ctx.moveTo(a1.sx, a1.sy); ctx.lineTo(a2.sx, a2.sy); ctx.stroke(); }
        const b1 = project(-WORLD_HALF, g, 0, cam);
        const b2 = project(WORLD_HALF, g, 0, cam);
        if (b1 && b2) { ctx.beginPath(); ctx.moveTo(b1.sx, b1.sy); ctx.lineTo(b2.sx, b2.sy); ctx.stroke(); }
      }
      // Marco del tablero
      ctx.strokeStyle = "rgba(124,108,240,0.28)";
      ctx.beginPath();
      const corners = [
        project(-WORLD_HALF, -WORLD_HALF, 0, cam),
        project(WORLD_HALF, -WORLD_HALF, 0, cam),
        project(WORLD_HALF, WORLD_HALF, 0, cam),
        project(-WORLD_HALF, WORLD_HALF, 0, cam)
      ];
      if (corners.every(Boolean)) {
        ctx.moveTo(corners[0].sx, corners[0].sy);
        corners.slice(1).forEach(c => ctx.lineTo(c.sx, c.sy));
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();
  }

  function drawGalaxyBackdrop(map, cam) {
    // Fondo espacial profundo con brillo central
    const centerP = project(0, 0, 0, cam);
    if (centerP) {
      const coreR = Math.max(80, 310 * centerP.scale);
      const grad = ctx.createRadialGradient(centerP.sx, centerP.sy, 4, centerP.sx, centerP.sy, coreR);
      grad.addColorStop(0, "rgba(182, 166, 255, 0.24)");
      grad.addColorStop(0.35, "rgba(124, 108, 240, 0.10)");
      grad.addColorStop(1, "rgba(14, 12, 24, 0)");
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, viewW, viewH);
    }

    drawGridPlane(cam, true);

    if (map.bgImg) {
      const bg = getBgImageEntry(map.bgImg);
      if (bg?.loaded) drawWarpedGroundImage(bg.img, cam, map.bgOpacity ?? 0.72);
    }

    const gData = getGalaxyCache(map);

    // Nebulosas suaves
    for (const neb of gData.nebulae) {
      const p = project(neb.x, neb.y, neb.z, cam);
      if (!p) continue;
      const r = neb.r * p.scale;
      if (p.sx + r < 0 || p.sx - r > viewW || p.sy + r < 0 || p.sy - r > viewH) continue;
      const g = ctx.createRadialGradient(p.sx, p.sy, 0, p.sx, p.sy, r);
      g.addColorStop(0, hexAlpha(neb.color, neb.alpha));
      g.addColorStop(1, hexAlpha(neb.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      ctx.fill();
    }

    // Estrellas de fondo
    for (const st of gData.stars) {
      const p = project(st.x, st.y, st.z, cam);
      if (!p || p.sx < -4 || p.sx > viewW + 4 || p.sy < -4 || p.sy > viewH + 4) continue;
      const r = Math.max(0.65, st.size * Math.min(1.6, p.scale * 0.9));
      ctx.globalAlpha = st.alpha;
      ctx.fillStyle = st.color;
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  function drawPlanetBackdrop(map, cam, pData) {
    if (map.bgImg) {
      const bg = getBgImageEntry(map.bgImg);
      if (bg?.loaded) {
        drawWarpedGroundImage(bg.img, cam, map.bgOpacity ?? 0.85);
        drawGridPlane(cam, false);
        return;
      }
    }

    // En vista 2D cenital usamos la textura pre-renderizada de alta resolución
    if (cam.pitch < 0.08) {
      drawWarpedGroundImage(pData.tex, cam, 1);
      drawGridPlane(cam, false);
      return;
    }

    // En vista 3D picada/frontal dibujamos la malla topográfica en relieve ordenada back-to-front O(N)
    const M = pData.M;
    const sea = map.gen.seaLevel || 0.44;
    const reliefScale = 115 * (map.gen.relief || 1.15);
    const pal = pData.pal;
    const step = (WORLD_HALF * 2) / M;

    // Proyecta los (M+1)^2 vértices una sola vez
    const gridPts = new Array((M + 1) * (M + 1));
    for (let j = 0; j <= M; j++) {
      const wy = -WORLD_HALF + j * step;
      for (let i = 0; i <= M; i++) {
        const wx = -WORLD_HALF + i * step;
        const h = pData.meshH[j * (M + 1) + i];
        const z = h <= sea ? 0 : Math.pow((h - sea) / Math.max(0.05, 1 - sea), 1.35) * reliefScale;
        gridPts[j * (M + 1) + i] = project(wx, wy, z, cam);
      }
    }

    // Base oscura bajo el diorama para sensación de bloque topográfico flotante
    const b0 = project(-WORLD_HALF, -WORLD_HALF, -18, cam);
    const b1 = project(WORLD_HALF, -WORLD_HALF, -18, cam);
    const b2 = project(WORLD_HALF, WORLD_HALF, -18, cam);
    const b3 = project(-WORLD_HALF, WORLD_HALF, -18, cam);
    if (b0 && b1 && b2 && b3) {
      ctx.fillStyle = "rgba(8, 7, 16, 0.72)";
      ctx.beginPath();
      ctx.moveTo(b0.sx, b0.sy);
      ctx.lineTo(b1.sx, b1.sy);
      ctx.lineTo(b2.sx, b2.sy);
      ctx.lineTo(b3.sx, b3.sy);
      ctx.closePath();
      ctx.fill();
    }

    const xForward = Math.sin(cam.yaw) >= 0;
    const yForward = Math.cos(cam.yaw) >= 0;
    const iStart = xForward ? 0 : M - 1;
    const iEnd = xForward ? M : -1;
    const iStep = xForward ? 1 : -1;
    const jStart = yForward ? 0 : M - 1;
    const jEnd = yForward ? M : -1;
    const jStep = yForward ? 1 : -1;

    ctx.lineWidth = 0.65;
    for (let j = jStart; j !== jEnd; j += jStep) {
      for (let i = iStart; i !== iEnd; i += iStep) {
        const p00 = gridPts[j * (M + 1) + i];
        const p10 = gridPts[j * (M + 1) + i + 1];
        const p11 = gridPts[(j + 1) * (M + 1) + i + 1];
        const p01 = gridPts[(j + 1) * (M + 1) + i];
        if (!p00 || !p10 || !p11 || !p01) continue;

        const h00 = pData.meshH[j * (M + 1) + i];
        const h10 = pData.meshH[j * (M + 1) + i + 1];
        const h11 = pData.meshH[(j + 1) * (M + 1) + i + 1];
        const h01 = pData.meshH[(j + 1) * (M + 1) + i];
        const hAvg = (h00 + h10 + h11 + h01) * 0.25;
        const baseCol = planetColorAt(hAvg, sea, pal);

        let shade = 1;
        if (hAvg > sea) {
          const slopeX = (h10 + h11 - h00 - h01) * 0.5;
          const slopeY = (h01 + h11 - h00 - h10) * 0.5;
          shade = clamp(1.02 - (slopeX * 0.8 + slopeY * 0.6) * 5.2, 0.58, 1.38);
        } else {
          shade = 0.86 + 0.2 * (hAvg / Math.max(0.05, sea));
        }

        const fill = rgbStr(baseCol, shade, 1);
        ctx.fillStyle = fill;
        ctx.strokeStyle = fill;
        ctx.beginPath();
        ctx.moveTo(p00.sx, p00.sy);
        ctx.lineTo(p10.sx, p10.sy);
        ctx.lineTo(p11.sx, p11.sy);
        ctx.lineTo(p01.sx, p01.sy);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();
      }
    }
  }

  function drawExtrudedPolygon(points, height, fillHex, accentHex, cam, isSelected = false, glow = false) {
    if (!points || points.length < 3) return;
    const basePts = points.map(pt => project(pt.x, pt.y, 0, cam));
    if (basePts.some(p => !p)) return;

    if (height <= 0.5 || cam.pitch < 0.05) {
      ctx.save();
      ctx.fillStyle = hexAlpha(fillHex, height > 0 ? 0.88 : 0.20);
      ctx.strokeStyle = isSelected ? "#ffffff" : (accentHex || fillHex);
      ctx.lineWidth = isSelected ? 2.4 : 1.2;
      ctx.beginPath();
      ctx.moveTo(basePts[0].sx, basePts[0].sy);
      for (let i = 1; i < basePts.length; i++) ctx.lineTo(basePts[i].sx, basePts[i].sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
      return;
    }

    const topPts = points.map(pt => project(pt.x, pt.y, height, cam));
    if (topPts.some(p => !p)) return;

    // Dibuja caras laterales ordenadas por profundidad media
    const faces = [];
    for (let i = 0; i < points.length; i++) {
      const j = (i + 1) % points.length;
      const b0 = basePts[i], b1 = basePts[j], t1 = topPts[j], t0 = topPts[i];
      const depth = (b0.zEff + b1.zEff + t0.zEff + t1.zEff) * 0.25;
      // Iluminación direccional suave según ángulo de la arista
      const ex = points[j].x - points[i].x;
      const ey = points[j].y - points[i].y;
      const len = Math.hypot(ex, ey) || 1;
      const nx = ey / len;
      const ny = -ex / len;
      const light = clamp(0.66 + (nx * 0.5 + ny * 0.65) * 0.28, 0.45, 0.96);
      faces.push({ b0, b1, t1, t0, depth, light });
    }
    faces.sort((a, b) => b.depth - a.depth);

    ctx.save();
    for (const f of faces) {
      ctx.fillStyle = shadeHex(fillHex, f.light);
      ctx.strokeStyle = "rgba(10,8,20,0.45)";
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(f.b0.sx, f.b0.sy);
      ctx.lineTo(f.b1.sx, f.b1.sy);
      ctx.lineTo(f.t1.sx, f.t1.sy);
      ctx.lineTo(f.t0.sx, f.t0.sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }

    // Techo
    ctx.fillStyle = shadeHex(fillHex, 1.18);
    ctx.strokeStyle = isSelected ? "#ffffff" : (glow ? (accentHex || "#7c6cf0") : shadeHex(fillHex, 1.45));
    ctx.lineWidth = isSelected ? 2.2 : (glow ? 1.5 : 0.9);
    ctx.beginPath();
    ctx.moveTo(topPts[0].sx, topPts[0].sy);
    for (let i = 1; i < topPts.length; i++) ctx.lineTo(topPts[i].sx, topPts[i].sy);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function drawCityBackdrop(map, cam) {
    // Base del terreno urbano
    const c0 = project(-WORLD_HALF, -WORLD_HALF, 0, cam);
    const c1 = project(WORLD_HALF, -WORLD_HALF, 0, cam);
    const c2 = project(WORLD_HALF, WORLD_HALF, 0, cam);
    const c3 = project(-WORLD_HALF, WORLD_HALF, 0, cam);
    if (c0 && c1 && c2 && c3) {
      ctx.fillStyle = "#161326";
      ctx.beginPath();
      ctx.moveTo(c0.sx, c0.sy);
      ctx.lineTo(c1.sx, c1.sy);
      ctx.lineTo(c2.sx, c2.sy);
      ctx.lineTo(c3.sx, c3.sy);
      ctx.closePath();
      ctx.fill();
    }

    drawGridPlane(cam, false);

    if (map.bgImg) {
      const bg = getBgImageEntry(map.bgImg);
      if (bg?.loaded) drawWarpedGroundImage(bg.img, cam, map.bgOpacity ?? 0.78);
    }

    const cData = getCityCache(map);

    // Río
    if (cData.river.length > 1) {
      ctx.save();
      ctx.strokeStyle = "rgba(42, 122, 178, 0.55)";
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.lineWidth = Math.max(6, 26 * cam.zoom);
      ctx.beginPath();
      let started = false;
      for (const pt of cData.river) {
        const p = project(pt.x, pt.y, 0.5, cam);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.sx, p.sy); started = true; }
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
      ctx.restore();
    }

    // Calles y avenidas
    ctx.save();
    ctx.strokeStyle = "rgba(144, 140, 171, 0.24)";
    ctx.lineWidth = Math.max(1.2, 3.2 * cam.zoom);
    for (const road of cData.roads) {
      ctx.beginPath();
      let started = false;
      for (const pt of road) {
        const p = project(pt.x, pt.y, 0.8, cam);
        if (!p) continue;
        if (!started) { ctx.moveTo(p.sx, p.sy); started = true; }
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }
    ctx.restore();

    // Muralla perimetral
    if (cData.wall.length >= 3) {
      ctx.save();
      ctx.strokeStyle = "rgba(240, 136, 79, 0.55)";
      ctx.lineWidth = Math.max(2, 4.5 * cam.zoom);
      ctx.beginPath();
      const wp = cData.wall.map(pt => project(pt.x, pt.y, cam.pitch > 0.08 ? 10 : 1, cam));
      if (wp.every(Boolean)) {
        ctx.moveTo(wp[0].sx, wp[0].sy);
        wp.slice(1).forEach(p => ctx.lineTo(p.sx, p.sy));
        ctx.closePath();
        ctx.stroke();
      }
      ctx.restore();
    }

    // Edificios procedurales + zonas extruidas de usuario ordenados por profundidad
    const solids = [];
    for (const b of cData.buildings) {
      const cp = project(b.x, b.y, b.h * 0.5, cam);
      if (!cp) continue;
      const hw = b.w * 0.5, hd = b.d * 0.5;
      solids.push({
        depth: cp.zEff,
        points: [
          { x: b.x - hw, y: b.y - hd },
          { x: b.x + hw, y: b.y - hd },
          { x: b.x + hw, y: b.y + hd },
          { x: b.x - hw, y: b.y + hd }
        ],
        height: b.h,
        color: b.color,
        accent: b.accent,
        glow: b.glow,
        isSelected: false,
        name: ""
      });
    }

    for (const z of (map.zones || [])) {
      if (z.height > 0) {
        const cx = z.points.reduce((s, p) => s + p.x, 0) / z.points.length;
        const cy = z.points.reduce((s, p) => s + p.y, 0) / z.points.length;
        const cp = project(cx, cy, z.height * 0.5, cam);
        if (!cp) continue;
        solids.push({
          depth: cp.zEff,
          points: z.points,
          height: z.height,
          color: z.color,
          accent: z.color,
          glow: true,
          isSelected: selected?.kind === "zone" && selected.id === z.id,
          name: z.name
        });
      }
    }

    solids.sort((a, b) => b.depth - a.depth);
    for (const s of solids) {
      drawExtrudedPolygon(s.points, s.height, s.color, s.accent, cam, s.isSelected, s.glow);
    }
  }

  function drawZonesLayer(map, cam, pData) {
    const globe = isPlanetGlobe(map);
    const glActive = Boolean(glRenderer && glRenderer.ready);

    for (const z of (map.zones || [])) {
      // En ciudad, las zonas con altura ya se renderizan en 3D [WebGL 2 o fallback]
      if (map.scale === "city" && z.height > 0 && (glActive || cam.pitch >= 0.05)) {
        const cx = z.points.reduce((s, p) => s + p.x, 0) / z.points.length;
        const cy = z.points.reduce((s, p) => s + p.y, 0) / z.points.length;
        const lp = project(cx, cy, z.height + 10, cam);
        if (lp && z.name) {
          ctx.save();
          ctx.font = '600 11.5px Bahnschrift, "Segoe UI", Arial, sans-serif';
          ctx.textAlign = "center";
          ctx.fillStyle = "rgba(14,12,24,0.85)";
          ctx.fillText(z.name, lp.sx + 1, lp.sy + 1);
          ctx.fillStyle = selected?.kind === "zone" && selected.id === z.id ? "#ffffff" : "#ebe9f7";
          ctx.fillText(z.name, lp.sx, lp.sy);
          ctx.restore();
        }
        continue;
      }

      const isSel = selected?.kind === "zone" && selected.id === z.id;
      const pts = z.points.map(pt => {
        const elev = !glActive && map.scale === "planet" && pData && cam.pitch >= 0.08 ? planetElevationZ(map, pData, pt.x, pt.y) + 3 : 2;
        return projectMapPoint(map, pt.x, pt.y, elev, cam, pData);
      });
      if (pts.some(p => !p)) continue;
      if (globe && pts.filter(p => p.visible).length < Math.ceil(pts.length * 0.5)) continue;

      ctx.save();
      ctx.fillStyle = hexAlpha(z.color, isSel ? 0.28 : 0.16);
      ctx.strokeStyle = isSel ? "#ffffff" : hexAlpha(z.color, 0.85);
      ctx.lineWidth = isSel ? 2.4 : 1.5;
      ctx.beginPath();
      ctx.moveTo(pts[0].sx, pts[0].sy);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].sx, pts[i].sy);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      if (z.name) {
        const sxAvg = pts.reduce((s, p) => s + p.sx, 0) / pts.length;
        const syAvg = pts.reduce((s, p) => s + p.sy, 0) / pts.length;
        ctx.font = '600 12px Bahnschrift, "Segoe UI", Arial, sans-serif';
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(14,12,24,0.82)";
        ctx.fillText(z.name, sxAvg + 1, syAvg + 1);
        ctx.fillStyle = shadeHex(z.color, 1.35);
        ctx.fillText(z.name, sxAvg, syAvg);
      }
      ctx.restore();
    }

    // Borrador de polígono en dibujo
    if (activeTool === "zone" && draftZone.length) {
      const pts = draftZone.map(pt => projectMapPoint(map, pt.x, pt.y, 4, cam, pData)).filter(p => p && p.visible);
      if (pts.length) {
        ctx.save();
        ctx.strokeStyle = "#7c6cf0";
        ctx.fillStyle = "rgba(124,108,240,0.18)";
        ctx.lineWidth = 2;
        ctx.setLineDash([6, 4]);
        ctx.beginPath();
        ctx.moveTo(pts[0].sx, pts[0].sy);
        pts.slice(1).forEach(p => ctx.lineTo(p.sx, p.sy));
        if (hoverPos) ctx.lineTo(hoverPos.sx, hoverPos.sy);
        if (pts.length >= 2) ctx.closePath();
        ctx.fill();
        ctx.stroke();
        ctx.setLineDash([]);
        pts.forEach(p => {
          ctx.fillStyle = "#ffffff";
          ctx.beginPath();
          ctx.arc(p.sx, p.sy, 4, 0, Math.PI * 2);
          ctx.fill();
        });
        ctx.restore();
      }
    }
  }

  function drawRoutesLayer(map, cam, pData) {
    const pinMap = new Map((map.pins || []).map(p => [p.id, p]));
    const globe = isPlanetGlobe(map);
    const glActive = Boolean(glRenderer && glRenderer.ready);

    for (const r of (map.routes || [])) {
      const a = pinMap.get(r.from);
      const b = pinMap.get(r.to);
      if (!a || !b) continue;
      const isSel = selected?.kind === "route" && selected.id === r.id;

      ctx.save();
      ctx.strokeStyle = isSel ? "#ffffff" : (r.color || "#38b89a");
      ctx.lineWidth = isSel ? 3.2 : 1.9;
      if (r.style === "dashed") ctx.setLineDash([7, 5]);
      else if (r.style === "dotted") ctx.setLineDash([2.5, 4.5]);

      let labelPos = null;
      if (globe) {
        // Arco esférico de gran círculo curvado sobre la superficie del globo
        const ua = worldToSphereUnit(a.x, a.y);
        const ub = worldToSphereUnit(b.x, b.y);
        const tilt = getGlobeTilt(cam);
        const R = Math.min(viewW, viewH) * 0.36 * cam.zoom;
        const D = 4.0;
        const segs = 28;
        ctx.beginPath();
        let started = false;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          let vx = lerp(ua.x, ub.x, t);
          let vy = lerp(ua.y, ub.y, t);
          let vz = lerp(ua.z, ub.z, t);
          const vl = Math.hypot(vx, vy, vz) || 1;
          vx /= vl; vy /= vl; vz /= vl;
          const rot = rotateGlobeVec({ x: vx, y: vy, z: vz }, cam.yaw, tilt);
          if (rot.z <= 0.21) { started = false; continue; }
          const lift = 1.008 + Math.sin(t * Math.PI) * 0.032;
          const dz = D - rot.z * lift;
          const sc = (D * R) / dz;
          const sx = viewW * 0.5 + rot.x * lift * sc;
          const sy = viewH * 0.5 - rot.y * lift * sc;
          if (s === Math.floor(segs / 2)) labelPos = { sx, sy };
          if (!started) { ctx.moveTo(sx, sy); started = true; }
          else ctx.lineTo(sx, sy);
        }
        ctx.stroke();
      } else {
        const segs = !glActive && map.scale === "planet" && cam.pitch >= 0.08 ? 12 : 1;
        ctx.beginPath();
        let started = false;
        for (let s = 0; s <= segs; s++) {
          const t = s / segs;
          const wx = lerp(a.x, b.x, t);
          const wy = lerp(a.y, b.y, t);
          const wz = !glActive && map.scale === "planet" && pData && cam.pitch >= 0.08
            ? planetElevationZ(map, pData, wx, wy) + lerp(a.z || 0, b.z || 0, t) + 3
            : lerp(a.z || 0, b.z || 0, t);
          const pr = projectMapPoint(map, wx, wy, wz, cam, pData);
          if (!pr) continue;
          if (s === Math.floor(segs / 2)) labelPos = pr;
          if (!started) { ctx.moveTo(pr.sx, pr.sy); started = true; }
          else ctx.lineTo(pr.sx, pr.sy);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);

      if (r.label && labelPos) {
        const mx = labelPos.sx;
        const my = labelPos.sy - 7;
        ctx.font = '500 11px Bahnschrift, "Segoe UI", Arial, sans-serif';
        ctx.textAlign = "center";
        ctx.fillStyle = "rgba(14,12,24,0.82)";
        ctx.fillText(r.label, mx + 1, my + 1);
        ctx.fillStyle = "#ebe9f7";
        ctx.fillText(r.label, mx, my);
      }
      ctx.restore();
    }

    // Vista previa de ruta al conectar dos pines
    if (activeTool === "route" && routeFromId && hoverPos) {
      const a = pinMap.get(routeFromId);
      if (a) {
        const pa = projectMapPoint(map, a.x, a.y, glActive ? (a.z || 0) : effectivePinZ(map, a, pData), cam, pData);
        if (pa && pa.visible) {
          ctx.save();
          ctx.strokeStyle = "#7c6cf0";
          ctx.lineWidth = 2;
          ctx.setLineDash([6, 4]);
          ctx.beginPath();
          ctx.moveTo(pa.sx, pa.sy);
          ctx.lineTo(hoverPos.sx, hoverPos.sy);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
  }

  function drawPinsLayer(map, cam, pData, glSphereMap = null) {
    const glActive = Boolean(glRenderer && glRenderer.ready);
    const globe = isPlanetGlobe(map);
    const items = [];
    for (const pin of (map.pins || [])) {
      const wz = glActive && map.scale === "planet" ? (pin.z || 0) : effectivePinZ(map, pin, pData);
      const top = projectMapPoint(map, pin.x, pin.y, wz, cam, pData);
      if (!top || !top.visible) continue;
      const baseZ = !glActive && map.scale === "planet" && pData && cam.pitch >= 0.08 ? planetElevationZ(map, pData, pin.x, pin.y) : 0;
      const base = !globe ? projectMapPoint(map, pin.x, pin.y, baseZ, cam, pData) : null;
      items.push({ pin, top, base, wz, baseZ });
    }
    items.sort((a, b) => b.top.zEff - a.top.zEff);

    const pulse = 0.5 + 0.5 * Math.sin(performance.now() * 0.006);

    for (const it of items) {
      const { pin, top, base, wz, baseZ } = it;
      const isSel = selected?.kind === "pin" && selected.id === pin.id;
      const isHover = hoverPinId === pin.id;
      const hasChild = Boolean(pin.childMapId && mapById(pin.childMapId));
      const isDiveTarget = diveCandidate && diveCandidate.pin.id === pin.id && cam.zoom >= (globe ? 1.55 : DIVE_HINT_ZOOM);
      const glSphere = glSphereMap ? glSphereMap.get(pin.id) : null;
      const r = glSphere
        ? glSphere.radiusPx
        : clamp((pin.size || 9) * clamp(top.scale * 0.85, 0.55, 1.55), 4.5, 22);

      // Atenuación suave cerca del horizonte en el Globo 3D
      const alphaVis = globe ? clamp(smoothstep(0.20, 0.42, top.rz), 0.15, 1) : 1;

      ctx.save();
      ctx.globalAlpha *= alphaVis;

      // Línea vertical al plano de referencia en vista 3D [Galaxia y Ciudad]
      if (!globe && cam.pitch > 0.12 && base && Math.abs(wz - baseZ) > 3) {
        ctx.strokeStyle = hexAlpha(pin.color, 0.42);
        ctx.lineWidth = 1.2;
        ctx.setLineDash([3, 3]);
        ctx.beginPath();
        ctx.moveTo(base.sx, base.sy);
        ctx.lineTo(top.sx, top.sy);
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.strokeStyle = hexAlpha(pin.color, 0.55);
        ctx.beginPath();
        ctx.ellipse(base.sx, base.sy, Math.max(3, r * 0.45), Math.max(1.8, r * 0.45 * Math.cos(cam.pitch)), 0, 0, Math.PI * 2);
        ctx.stroke();
      }

      // Halo de portal cuando tiene submapa o está seleccionado
      if (hasChild || (glSphere && (isSel || isHover))) {
        const ringR = r + (isDiveTarget ? 10 + pulse * 6 : (glSphere ? 5 : 5.5));
        ctx.strokeStyle = isDiveTarget ? "#38bdf8" : (isSel ? "#ffffff" : hexAlpha(pin.color, 0.78));
        ctx.lineWidth = isDiveTarget ? 2.4 : (isSel ? 2.0 : 1.4);
        ctx.setLineDash(isDiveTarget || isSel ? [] : [4, 3]);
        ctx.beginPath();
        ctx.arc(top.sx, top.sy, ringR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // Si NO estamos dibujando una esfera 3D raytrazada en WebGL 2, dibujamos el marcador táctico
      if (!glSphere) {
        const glow = ctx.createRadialGradient(top.sx, top.sy, r * 0.2, top.sx, top.sy, r * 2.2);
        glow.addColorStop(0, hexAlpha(pin.color, isSel || isHover ? 0.55 : 0.34));
        glow.addColorStop(1, hexAlpha(pin.color, 0));
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(top.sx, top.sy, r * 2.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = pin.color || "#7c6cf0";
        ctx.strokeStyle = isSel ? "#ffffff" : (isHover ? "#dcd7ff" : "#0e0c18");
        ctx.lineWidth = isSel ? 2.4 : 1.6;
        ctx.beginPath();
        ctx.arc(top.sx, top.sy, Math.min(r, 11), 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = "rgba(255,255,255,0.78)";
        ctx.beginPath();
        ctx.arc(top.sx - Math.min(r, 11) * 0.22, top.sy - Math.min(r, 11) * 0.22, Math.max(1.4, Math.min(r, 11) * 0.26), 0, Math.PI * 2);
        ctx.fill();
      }

      // Etiqueta tipográfica nítida
      const linked = pin.entryId ? byId(pin.entryId) : null;
      const label = pin.name || (linked ? linked.name : "");
      if (label) {
        ctx.font = `${isSel || hasChild ? "600" : "500"} 12px Bahnschrift, "Segoe UI", Arial, sans-serif`;
        const tag = hasChild ? `${label} ▾` : label;
        const tw = ctx.measureText(tag).width;
        const ly = top.sy + (glSphere ? r + 15 : Math.min(r, 11) + 15);
        ctx.fillStyle = "rgba(12, 10, 22, 0.78)";
        ctx.beginPath();
        if (typeof ctx.roundRect === "function") {
          ctx.roundRect(top.sx - tw / 2 - 6, ly - 11, tw + 12, 16, 8);
        } else {
          ctx.rect(top.sx - tw / 2 - 6, ly - 11, tw + 12, 16);
        }
        ctx.fill();
        if (isSel) {
          ctx.strokeStyle = "rgba(124,108,240,0.85)";
          ctx.lineWidth = 1;
          ctx.stroke();
        }
        ctx.fillStyle = isSel ? "#ffffff" : "#ebe9f7";
        ctx.textAlign = "center";
        ctx.fillText(tag, top.sx, ly + 1);
      }
      ctx.restore();
    }
  }

  function drawSingleMap(map, cam, timeSec, overlayAlpha = 1) {
    const useGL = Boolean(glRenderer && glRenderer.ready);
    if (useGL) {
      ctx.clearRect(0, 0, viewW, viewH);
      let glSphereMap = null;
      if (map.scale === "galaxy") {
        const gData = getGalaxyCache(map);
        const sphereSpecs = buildGalaxySphereSpecs(map, cam);
        glSphereMap = new Map(sphereSpecs.map(s => [s.pin.id, s]));
        glRenderer.renderGalaxy(map, cam, viewW, viewH, dpr, timeSec, gData.stars, sphereSpecs, requestDraw);
      } else if (map.scale === "planet") {
        glRenderer.renderPlanet(map, cam, getGlobeTilt(cam), isPlanetGlobe(map), viewW, viewH, timeSec, requestDraw);
      } else {
        const cData = getCityCache(map);
        glRenderer.renderCity(map, cam, viewW, viewH, timeSec, cData, requestDraw);
      }

      ctx.save();
      ctx.globalAlpha = overlayAlpha;
      drawZonesLayer(map, cam, null);
      drawRoutesLayer(map, cam, null);
      drawPinsLayer(map, cam, null, glSphereMap);
      ctx.restore();
      return;
    }

    // Respaldo Canvas 2D si WebGL 2 no está disponible
    ctx.fillStyle = "#0b0915";
    ctx.fillRect(0, 0, viewW, viewH);

    const pData = map.scale === "planet" ? getPlanetCache(map) : null;
    if (map.scale === "galaxy") drawGalaxyBackdrop(map, cam);
    else if (map.scale === "planet") drawPlanetBackdrop(map, cam, pData);
    else drawCityBackdrop(map, cam);

    drawZonesLayer(map, cam, pData);
    drawRoutesLayer(map, cam, pData);
    drawPinsLayer(map, cam, pData);
  }

  /* ---------- Bucle de dibujo y animaciones ---------- */
  function renderFrame(now) {
    rafId = 0;
    if (tab !== "maps" || !canvasEl || !ctx) return;
    const map = getActiveMap();
    if (!map) return;

    const timeSec = (now - animStartMs) * 0.001;
    let needMore = false;

    // 1. Animación de cámara [cambio 2D <-> 3D o encuadre]
    if (camAnim) {
      const raw = clamp((now - camAnim.t0) / camAnim.dur, 0, 1);
      const p = easeInOutCubic(raw);
      map.camera.x = lerp(camAnim.from.x, camAnim.to.x, p);
      map.camera.y = lerp(camAnim.from.y, camAnim.to.y, p);
      map.camera.zoom = lerp(camAnim.from.zoom, camAnim.to.zoom, p);
      map.camera.pitch = lerp(camAnim.from.pitch, camAnim.to.pitch, p);
      map.camera.yaw = lerp(camAnim.from.yaw, camAnim.to.yaw, p);
      if (raw < 1) needMore = true;
      else {
        camAnim = null;
        scheduleSave();
      }
    }

    // 2. Transición continua entre escalas [efecto zoom infinito]
    if (scaleTrans) {
      const raw = clamp((now - scaleTrans.t0) / scaleTrans.dur, 0, 1);
      const p = easeInOutCubic(raw);
      map.camera.zoom = lerp(scaleTrans.startZoom, scaleTrans.endZoom, p);
      map.camera.x = lerp(scaleTrans.startX, scaleTrans.endX, p);
      map.camera.y = lerp(scaleTrans.startY, scaleTrans.endY, p);

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSingleMap(map, map.camera, timeSec, smoothstep(0.12, 0.88, p));

      // Snapshot compuesto [WebGL 2 + HUD] del mapa anterior atravesando la cámara
      if (scaleTrans.snap) {
        const oldAlpha = 1 - smoothstep(0.06, 0.78, p);
        if (oldAlpha > 0.01) {
          ctx.save();
          ctx.fillStyle = `rgba(11, 9, 21, ${(oldAlpha * 0.45).toFixed(3)})`;
          ctx.fillRect(0, 0, viewW, viewH);
          ctx.globalAlpha = oldAlpha;
          if (scaleTrans.dir === "in") {
            const sc = 1 + 3.4 * (p * p);
            const ax = scaleTrans.anchorX;
            const ay = scaleTrans.anchorY;
            ctx.translate(ax, ay);
            ctx.scale(sc, sc);
            ctx.translate(-ax, -ay);
          } else {
            const sc = Math.max(0.14, 1 - 0.82 * Math.sqrt(p));
            let tx = viewW / 2;
            let ty = viewH / 2;
            if (scaleTrans.targetPin) {
              const pr = projectMapPoint(map, scaleTrans.targetPin.x, scaleTrans.targetPin.y, scaleTrans.targetPin.z || 0, map.camera, null);
              if (pr && pr.visible) { tx = pr.sx; ty = pr.sy; }
            }
            ctx.translate(tx, ty);
            ctx.scale(sc, sc);
            ctx.translate(-viewW / 2, -viewH / 2);
          }
          ctx.drawImage(scaleTrans.snap, 0, 0, viewW, viewH);
          ctx.restore();
        }
      }

      // Pulso radial sutil de profundidad
      const pulseA = Math.sin(p * Math.PI) * 0.22;
      if (pulseA > 0.01) {
        const gx = scaleTrans.dir === "in" ? scaleTrans.anchorX : viewW / 2;
        const gy = scaleTrans.dir === "in" ? scaleTrans.anchorY : viewH / 2;
        const gr = ctx.createRadialGradient(gx, gy, 10, gx, gy, Math.max(viewW, viewH) * 0.65);
        gr.addColorStop(0, `rgba(124,108,240,${pulseA.toFixed(3)})`);
        gr.addColorStop(1, "rgba(124,108,240,0)");
        ctx.fillStyle = gr;
        ctx.fillRect(0, 0, viewW, viewH);
      }

      if (raw < 1) {
        needMore = true;
      } else {
        scaleTrans = null;
        transCooldownUntil = Date.now() + 480;
        scheduleSave();
      }
    } else {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSingleMap(map, map.camera, timeSec, 1);
    }

    updateMapHud(map);

    // Animación viva suave en WebGL 2 [rotación de esferas, deriva de nubes, agua]
    if (glRenderer && glRenderer.ready && !prefersReducedMotion()) needMore = true;
    if (diveCandidate && map.camera.zoom >= (isPlanetGlobe(map) ? 1.55 : DIVE_HINT_ZOOM)) needMore = true;
    if (needMore) rafId = requestAnimationFrame(renderFrame);
  }

  function requestDraw() {
    if (!rafId && tab === "maps" && canvasEl) {
      rafId = requestAnimationFrame(renderFrame);
    }
  }

  function stopMapLoops() {
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    if (resizeObs) { resizeObs.disconnect(); resizeObs = null; }
    if (glRenderer) { glRenderer.dispose(); glRenderer = null; }
    glCanvasEl = null;
    camAnim = null;
    scaleTrans = null;
    dragMode = null;
  }

  function resizeMapCanvas() {
    if (!canvasEl || !rootEl) return;
    const stage = rootEl.querySelector("#map-stage");
    if (!stage) return;
    const r = stage.getBoundingClientRect();
    if (!r.width || !r.height) return;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    viewW = Math.round(r.width);
    viewH = Math.round(r.height);
    const pxW = Math.round(viewW * dpr);
    const pxH = Math.round(viewH * dpr);
    if (canvasEl.width !== pxW || canvasEl.height !== pxH) {
      canvasEl.width = pxW;
      canvasEl.height = pxH;
      if (glRenderer && glRenderer.ready) glRenderer.resize(pxW, pxH);
    }
    requestDraw();
  }

  /* ---------- Transiciones entre escalas y presets de cámara ---------- */
  function findBestDiveCandidate(map, refSx = viewW / 2, refSy = viewH / 2) {
    if (!map) return null;
    const glActive = Boolean(glRenderer && glRenderer.ready);
    const pData = !glActive && map.scale === "planet" ? getPlanetCache(map) : null;
    let best = null;
    let bestDist = Infinity;
    for (const pin of (map.pins || [])) {
      if (!pin.childMapId) continue;
      const childMap = mapById(pin.childMapId);
      if (!childMap) continue;
      const pr = projectMapPoint(map, pin.x, pin.y, glActive && map.scale === "planet" ? (pin.z || 0) : effectivePinZ(map, pin, pData), map.camera, pData);
      if (!pr || !pr.visible) continue;
      const dCursor = Math.hypot(pr.sx - refSx, pr.sy - refSy);
      const dCenter = Math.hypot(pr.sx - viewW / 2, pr.sy - viewH / 2);
      const score = Math.min(dCursor, dCenter * 1.12);
      if (score < 210 && score < bestDist) {
        bestDist = score;
        best = { pin, sx: pr.sx, sy: pr.sy, childMap };
      }
    }
    return best;
  }

  function transitionToMap(targetId, dir = "in", anchorX = viewW / 2, anchorY = viewH / 2) {
    const prevMap = getActiveMap();
    const target = mapById(targetId);
    if (!target || (prevMap && prevMap.id === target.id)) return;

    // Captura instantánea compuesta [WebGL 2 fresco + HUD 2D] para la transición continua
    let snap = null;
    if (prevMap && canvasEl && canvasEl.width > 0 && canvasEl.height > 0 && !prefersReducedMotion()) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSingleMap(prevMap, prevMap.camera, (performance.now() - animStartMs) * 0.001, 1);
      snap = document.createElement("canvas");
      snap.width = canvasEl.width;
      snap.height = canvasEl.height;
      const sctx = snap.getContext("2d");
      if (glCanvasEl && glRenderer && glRenderer.ready) {
        sctx.drawImage(glCanvasEl, 0, 0, snap.width, snap.height);
      }
      sctx.drawImage(canvasEl, 0, 0, snap.width, snap.height);
    }

    // Conserva el modo 2D/3D actual al cambiar de escala
    if (prevMap) {
      target.camera.pitch = prevMap.camera.pitch;
      target.camera.yaw = prevMap.camera.yaw;
    }

    const oldId = prevMap ? prevMap.id : "";
    ensureMapsState().activeMapId = target.id;
    selected = null;
    routeFromId = null;
    draftZone = [];
    diveCandidate = null;
    ascendHint = "";
    camAnim = null;
    ensureMapUndoScope(target);

    if (snap) {
      const restZoom = target.scale === "city" ? 0.95 : 0.82;
      if (dir === "in") {
        scaleTrans = {
          dir: "in",
          snap,
          anchorX,
          anchorY,
          t0: performance.now(),
          dur: 480,
          startZoom: restZoom * 0.30,
          endZoom: restZoom,
          startX: 0,
          endX: 0,
          startY: 0,
          endY: 0,
          targetPin: null
        };
      } else {
        const parentPin = target.pins.find(p => p.childMapId === oldId) ||
          (prevMap?.parentPinId ? target.pins.find(p => p.id === prevMap.parentPinId) : null);
        const focusX = parentPin ? parentPin.x : 0;
        const focusY = parentPin ? parentPin.y : 0;
        scaleTrans = {
          dir: "out",
          snap,
          anchorX: viewW / 2,
          anchorY: viewH / 2,
          t0: performance.now(),
          dur: 480,
          startZoom: restZoom * 2.55,
          endZoom: restZoom,
          startX: focusX,
          endX: focusX * 0.5,
          startY: focusY,
          endY: focusY * 0.5,
          targetPin: parentPin
        };
      }
    } else {
      target.camera.x = 0;
      target.camera.y = 0;
      target.camera.zoom = target.scale === "city" ? 0.92 : 0.80;
      transCooldownUntil = Date.now() + 300;
    }

    scheduleSave();
    refreshMapChrome();
    renderMapInspector();
    renderGenPanel();
    requestDraw();
  }

  function animateCameraTo(map, nextCam, dur = 340) {
    if (!map) return;
    if (prefersReducedMotion()) {
      Object.assign(map.camera, nextCam);
      scheduleSave();
      requestDraw();
      return;
    }
    camAnim = {
      t0: performance.now(),
      dur,
      from: { ...map.camera },
      to: { ...map.camera, ...nextCam }
    };
    requestDraw();
  }

  function setCameraPreset(preset) {
    const map = getActiveMap();
    if (!map) return;
    if (preset === "2d") {
      animateCameraTo(map, { pitch: 0, yaw: 0 });
    } else if (preset === "3d-picada") {
      animateCameraTo(map, { pitch: 0.94, yaw: map.camera.pitch < 0.1 ? -0.42 : map.camera.yaw });
    } else if (preset === "3d-frontal") {
      animateCameraTo(map, { pitch: 1.30, yaw: map.camera.pitch < 0.1 ? -0.22 : map.camera.yaw });
    } else if (preset === "fit") {
      animateCameraTo(map, { x: 0, y: 0, zoom: map.scale === "city" ? 0.92 : 0.80 });
    }
    updateCamPresetButtons(preset);
  }

  function updateCamPresetButtons(forced = "") {
    if (!rootEl) return;
    const map = getActiveMap();
    if (!map) return;
    const p = map.camera.pitch;
    const active = forced || (p < 0.15 ? "2d" : (p < 1.16 ? "3d-picada" : "3d-frontal"));
    rootEl.querySelectorAll("[data-cam-preset]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.camPreset === active);
    });
  }

  function updateMapHud(map) {
    const hudZoom = rootEl?.querySelector("#map-hud-zoom");
    if (hudZoom) {
      const engine = glRenderer && glRenderer.ready ? "WebGL 2" : "2D";
      const mode = map.camera.pitch < 0.12
        ? "2D Cenital"
        : (isPlanetGlobe(map) ? "3D Globo" : (map.camera.pitch < 1.15 ? "3D Picada" : "3D Frontal"));
      hudZoom.textContent = `${SCALE_META[map.scale].short} · ${mode} · ${Math.round(map.camera.zoom * 100)}% · ${engine}`;
    }
    const hintEl = rootEl?.querySelector("#map-scale-hint");
    if (hintEl) {
      let msg = "";
      const diveHintZ = isPlanetGlobe(map) ? 1.55 : DIVE_HINT_ZOOM;
      if (diveCandidate && map.camera.zoom >= diveHintZ) {
        msg = `Sigue acercando para entrar en «${diveCandidate.childMap.name}»`;
      } else if (ascendHint) {
        msg = ascendHint;
      } else if (activeTool === "zone") {
        msg = draftZone.length
          ? `${draftZone.length} vértice${draftZone.length === 1 ? "" : "s"} · Doble clic o Enter para cerrar · Esc cancela`
          : "Haz clic en el mapa para marcar los vértices de la zona o bloque";
      } else if (activeTool === "route") {
        msg = routeFromId ? "Haz clic en el pin de destino para crear la ruta" : "Haz clic en el pin de origen";
      } else if (activeTool === "pin") {
        msg = "Haz clic en cualquier punto del mapa para colocar un pin";
      }
      hintEl.textContent = msg;
      hintEl.hidden = !msg;
    }
    updateCamPresetButtons();
  }

  /* ---------- Hit-testing en pantalla ---------- */
  function hitTestPin(map, sx, sy) {
    const glActive = Boolean(glRenderer && glRenderer.ready);
    const pData = !glActive && map.scale === "planet" ? getPlanetCache(map) : null;
    let hit = null;
    let bestD = Infinity;
    for (const pin of (map.pins || [])) {
      const wz = glActive && map.scale === "planet" ? (pin.z || 0) : effectivePinZ(map, pin, pData);
      const pr = projectMapPoint(map, pin.x, pin.y, wz, map.camera, pData);
      if (!pr || !pr.visible) continue;
      const mult = glActive && map.scale === "galaxy" ? 1.55 : 0.9;
      const r = Math.max(14, (pin.size || 9) * mult * clamp(pr.scale * 0.9, 0.55, 1.8) + 6);
      const d = Math.hypot(pr.sx - sx, pr.sy - sy);
      if (d <= r && d < bestD) {
        bestD = d;
        hit = pin;
      }
    }
    return hit;
  }

  function distToSegment(px, py, x1, y1, x2, y2) {
    const dx = x2 - x1, dy = y2 - y1;
    const l2 = dx * dx + dy * dy;
    if (l2 < 1e-4) return Math.hypot(px - x1, py - y1);
    const t = clamp(((px - x1) * dx + (py - y1) * dy) / l2, 0, 1);
    return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
  }

  function hitTestRoute(map, sx, sy) {
    const pinMap = new Map((map.pins || []).map(p => [p.id, p]));
    const glActive = Boolean(glRenderer && glRenderer.ready);
    const pData = !glActive && map.scale === "planet" ? getPlanetCache(map) : null;
    let hit = null, best = 10;
    for (const r of (map.routes || [])) {
      const a = pinMap.get(r.from), b = pinMap.get(r.to);
      if (!a || !b) continue;
      const pa = projectMapPoint(map, a.x, a.y, glActive && map.scale === "planet" ? (a.z || 0) : effectivePinZ(map, a, pData), map.camera, pData);
      const pb = projectMapPoint(map, b.x, b.y, glActive && map.scale === "planet" ? (b.z || 0) : effectivePinZ(map, b, pData), map.camera, pData);
      if (!pa || !pb || !pa.visible || !pb.visible) continue;
      const d = distToSegment(sx, sy, pa.sx, pa.sy, pb.sx, pb.sy);
      if (d < best) { best = d; hit = r; }
    }
    return hit;
  }

  function pointInPolygon(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i].x, yi = pts[i].y;
      const xj = pts[j].x, yj = pts[j].y;
      const intersect = ((yi > y) !== (yj > y)) && (x < (xj - xi) * (y - yi) / ((yj - yi) || 1e-6) + xi);
      if (intersect) inside = !inside;
    }
    return inside;
  }

  function hitTestZone(map, wx, wy) {
    for (let i = (map.zones || []).length - 1; i >= 0; i--) {
      if (pointInPolygon(wx, wy, map.zones[i].points)) return map.zones[i];
    }
    return null;
  }

  /* ---------- Creación de submapas desde un pin ---------- */
  function createChildMapForPin(map, pin) {
    const childScale = SCALE_META[map.scale]?.child;
    if (!childScale) return;
    pushMapUndo(map);
    const child = createNewMap({
      name: pin.name || `${SCALE_META[childScale].short} nuevo`,
      scale: childScale,
      parentId: map.id,
      parentPinId: pin.id,
      withPins: true,
      palette: pin.planetType || "terrestrial",
      rings: typeof pin.rings === "boolean" ? pin.rings : null
    });
    pin.childMapId = child.id;
    scheduleSave(true);

    const pr = projectMapPoint(map, pin.x, pin.y, pin.z || 0, map.camera, null);
    transitionToMap(child.id, "in", pr && pr.visible ? pr.sx : viewW / 2, pr && pr.visible ? pr.sy : viewH / 2);
    showToast(`${SCALE_META[childScale].short} «${child.name}» creado y vinculado`);
  }

  /* ---------- Arrastrar fichas desde la barra lateral al mapa ---------- */
  function resolveSidebarDrop(ev) {
    if (dragInfo && (dragInfo.kind === "e" || dragInfo.kind === "f")) return dragInfo;
    try {
      const raw = ev.dataTransfer?.getData("text/plain") || "";
      const m = /^([ef]):(.+)$/.exec(raw.trim());
      if (m) return { kind: m[1], id: m[2] };
    } catch (e) {}
    return null;
  }

  function collectFolderEntriesForMap(folderId, visited = new Set()) {
    if (!folderId || visited.has(folderId)) return [];
    visited.add(folderId);
    const out = [];
    getFolderItemRefs(folderId).forEach(r => {
      if (r.kind === "e" && r.obj) out.push(r.obj);
      else if (r.kind === "f") out.push(...collectFolderEntriesForMap(r.id, visited));
    });
    return out;
  }

  function dropSidebarOnMap(info, clientX, clientY) {
    const map = getActiveMap();
    if (!map || !canvasEl) return;
    const rect = canvasEl.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const world = unprojectMapPoint(map, sx, sy, map.camera, 0) || { x: 0, y: 0 };
    const wx = clamp(Math.round(world.x), -440, 440);
    const wy = clamp(Math.round(world.y), -440, 440);

    const entries = info.kind === "e"
      ? [byId(info.id)].filter(Boolean)
      : collectFolderEntriesForMap(info.id);

    if (!entries.length) {
      showToast("No hay fichas para colocar en el mapa");
      return;
    }

    pushMapUndo(map);
    let added = 0;
    let lastPin = null;
    entries.forEach((en, idx) => {
      const existing = map.pins.find(p => p.entryId === en.id);
      if (existing) { lastPin = existing; return; }
      const angle = idx * 2.3;
      const rad = idx === 0 ? 0 : 28 + idx * 14;
      const pin = {
        id: uid(),
        name: en.name || "Sin nombre",
        kind: PIN_KINDS[map.scale][0].key,
        x: clamp(Math.round(wx + Math.cos(angle) * rad), -440, 440),
        y: clamp(Math.round(wy + Math.sin(angle) * rad), -440, 440),
        z: map.scale === "city" ? 24 : (map.scale === "planet" ? 6 : 0),
        color: typeIconColor(en),
        size: 10,
        notes: "",
        entryId: en.id,
        childMapId: ""
      };
      map.pins.push(pin);
      lastPin = pin;
      added++;
    });

    if (lastPin) selected = { kind: "pin", id: lastPin.id };
    scheduleSave();
    renderMapInspector();
    requestDraw();
    if (added) {
      showToast(added === 1 ? `«${lastPin.name}» añadida al mapa` : `${added} fichas añadidas al mapa`);
    } else {
      showToast("Esa ficha ya está colocada en este mapa");
    }
  }

  /* ---------- Interacción del lienzo [ratón, rueda y teclado] ---------- */
  function finishDraftZone() {
    const map = getActiveMap();
    if (!map || draftZone.length < 3) {
      draftZone = [];
      requestDraw();
      return;
    }
    pushMapUndo(map);
    const zone = {
      id: uid(),
      name: map.scale === "city" ? `Bloque ${map.zones.length + 1}` : (map.scale === "planet" ? `Región ${map.zones.length + 1}` : `Sector ${map.zones.length + 1}`),
      color: "#7c6cf0",
      height: map.scale === "city" ? 42 : 0,
      points: draftZone.map(p => ({ x: Math.round(p.x), y: Math.round(p.y) }))
    };
    map.zones.push(zone);
    draftZone = [];
    selected = { kind: "zone", id: zone.id };
    activeTool = "select";
    scheduleSave();
    updateToolButtons();
    renderMapInspector();
    requestDraw();
    showToast(`${zone.name} creada`);
  }

  function handleMapEscape() {
    if (draftZone.length) {
      draftZone = [];
      requestDraw();
      return true;
    }
    if (routeFromId) {
      routeFromId = null;
      requestDraw();
      return true;
    }
    if (genPanelOpen) {
      genPanelOpen = false;
      renderGenPanel();
      return true;
    }
    if (activeTool !== "select") {
      activeTool = "select";
      updateToolButtons();
      requestDraw();
      return true;
    }
    if (selected) {
      selected = null;
      renderMapInspector();
      requestDraw();
      return true;
    }
    return false;
  }

  function bindCanvasEvents(stage, canvas) {
    const getPos = ev => {
      const r = canvas.getBoundingClientRect();
      return { sx: ev.clientX - r.left, sy: ev.clientY - r.top };
    };

    canvas.addEventListener("contextmenu", ev => ev.preventDefault());

    canvas.addEventListener("pointerdown", ev => {
      const map = getActiveMap();
      if (!map || scaleTrans) return;
      camAnim = null;
      const { sx, sy } = getPos(ev);

      // Clic derecho, botón central o Mayús + clic izquierdo -> orbitar 3D [yaw + pitch]
      if (ev.button === 2 || ev.button === 1 || (ev.button === 0 && ev.shiftKey)) {
        ev.preventDefault();
        canvas.setPointerCapture(ev.pointerId);
        dragMode = {
          type: "orbit",
          pointerId: ev.pointerId,
          sx, sy,
          startYaw: map.camera.yaw,
          startPitch: map.camera.pitch,
          moved: false
        };
        canvas.classList.add("orbiting");
        return;
      }

      if (ev.button !== 0) return;

      // Herramienta + Pin
      if (activeTool === "pin") {
        const w = unprojectMapPoint(map, sx, sy, map.camera, 0);
        if (!w) {
          if (isPlanetGlobe(map)) showToast("Haz clic sobre la superficie del planeta");
          return;
        }
        pushMapUndo(map);
        const pin = {
          id: uid(),
          name: `Punto ${map.pins.length + 1}`,
          kind: PIN_KINDS[map.scale][0].key,
          x: clamp(Math.round(w.x), -460, 460),
          y: clamp(Math.round(w.y), -460, 460),
          z: map.scale === "city" ? 24 : (map.scale === "planet" ? 6 : 0),
          color: "#7c6cf0",
          size: 9,
          notes: "",
          entryId: "",
          childMapId: ""
        };
        map.pins.push(pin);
        selected = { kind: "pin", id: pin.id };
        activeTool = "select";
        scheduleSave();
        updateToolButtons();
        renderMapInspector();
        requestDraw();
        return;
      }

      // Herramienta + Ruta
      if (activeTool === "route") {
        const hitPin = hitTestPin(map, sx, sy);
        if (!hitPin) {
          showToast("Haz clic sobre un pin existente");
          return;
        }
        if (!routeFromId) {
          routeFromId = hitPin.id;
          selected = { kind: "pin", id: hitPin.id };
          renderMapInspector();
          requestDraw();
          return;
        }
        if (routeFromId === hitPin.id) {
          routeFromId = null;
          requestDraw();
          return;
        }
        pushMapUndo(map);
        const route = {
          id: uid(),
          from: routeFromId,
          to: hitPin.id,
          label: "",
          color: map.scale === "galaxy" ? "#5b7cfa" : "#e0b341",
          style: map.scale === "galaxy" ? "dashed" : "solid"
        };
        map.routes.push(route);
        routeFromId = null;
        selected = { kind: "route", id: route.id };
        activeTool = "select";
        scheduleSave();
        updateToolButtons();
        renderMapInspector();
        requestDraw();
        showToast("Ruta creada");
        return;
      }

      // Herramienta + Zona / Bloque
      if (activeTool === "zone") {
        const w = unprojectMapPoint(map, sx, sy, map.camera, 0);
        if (!w) {
          if (isPlanetGlobe(map)) showToast("Haz clic sobre la superficie del planeta");
          return;
        }
        if (draftZone.length >= 3) {
          const p0 = projectMapPoint(map, draftZone[0].x, draftZone[0].y, 4, map.camera, null);
          if (p0 && p0.visible && Math.hypot(p0.sx - sx, p0.sy - sy) < 16) {
            finishDraftZone();
            return;
          }
        }
        draftZone.push({ x: clamp(w.x, -460, 460), y: clamp(w.y, -460, 460) });
        requestDraw();
        return;
      }

      // Herramienta Seleccionar / Mover
      const hitPin = hitTestPin(map, sx, sy);
      if (hitPin) {
        selected = { kind: "pin", id: hitPin.id };
        renderMapInspector();
        canvas.setPointerCapture(ev.pointerId);
        const glActive = Boolean(glRenderer && glRenderer.ready);
        const pData = !glActive && map.scale === "planet" ? getPlanetCache(map) : null;
        const wz = glActive && map.scale === "planet" ? (hitPin.z || 0) : effectivePinZ(map, hitPin, pData);
        const startW = unprojectMapPoint(map, sx, sy, map.camera, wz) || { x: hitPin.x, y: hitPin.y };
        dragMode = {
          type: "pin",
          pointerId: ev.pointerId,
          pin: hitPin,
          planeZ: wz,
          offsetX: isPlanetGlobe(map) ? 0 : (hitPin.x - startW.x),
          offsetY: isPlanetGlobe(map) ? 0 : (hitPin.y - startW.y),
          sx, sy,
          beforeSnap: snapMap(map),
          moved: false
        };
        requestDraw();
        return;
      }

      const hitRoute = hitTestRoute(map, sx, sy);
      if (hitRoute) {
        selected = { kind: "route", id: hitRoute.id };
        renderMapInspector();
        requestDraw();
        return;
      }

      // En modo 3D Globo, arrastrar en vacío gira la esfera suavemente
      if (isPlanetGlobe(map)) {
        canvas.setPointerCapture(ev.pointerId);
        dragMode = {
          type: "globe-spin",
          pointerId: ev.pointerId,
          sx, sy,
          startYaw: map.camera.yaw,
          startPitch: map.camera.pitch,
          moved: false
        };
        canvas.classList.add("panning");
        return;
      }

      const startW = unprojectMapPoint(map, sx, sy, map.camera, 0);
      canvas.setPointerCapture(ev.pointerId);
      dragMode = {
        type: "pan",
        pointerId: ev.pointerId,
        sx, sy,
        startCamX: map.camera.x,
        startCamY: map.camera.y,
        startWorld: startW,
        moved: false
      };
      canvas.classList.add("panning");
    });

    canvas.addEventListener("pointermove", ev => {
      const map = getActiveMap();
      if (!map || scaleTrans) return;
      const { sx, sy } = getPos(ev);
      const w = unprojectMapPoint(map, sx, sy, map.camera, 0);
      hoverPos = { sx, sy, wx: w ? w.x : 0, wy: w ? w.y : 0 };

      if (dragMode && dragMode.pointerId === ev.pointerId) {
        if (!dragMode.moved && Math.hypot(sx - dragMode.sx, sy - dragMode.sy) > 3) {
          dragMode.moved = true;
        }
        if (dragMode.type === "orbit" || dragMode.type === "globe-spin") {
          const dx = sx - dragMode.sx;
          const dy = sy - dragMode.sy;
          const isGlobeSpin = isPlanetGlobe(map);
          const sens = isGlobeSpin ? (0.0062 / Math.max(0.55, map.camera.zoom)) : 0.0075;
          map.camera.yaw = dragMode.startYaw + dx * sens;
          const minP = isGlobeSpin ? 0.14 : 0;
          map.camera.pitch = clamp(dragMode.startPitch + dy * (isGlobeSpin ? sens * 0.72 : 0.0065), minP, 1.36);
          requestDraw();
          return;
        }
        if (dragMode.type === "pin" && dragMode.moved) {
          const wp = unprojectMapPoint(map, sx, sy, map.camera, dragMode.planeZ);
          if (wp) {
            dragMode.pin.x = clamp(Math.round(wp.x + dragMode.offsetX), -460, 460);
            dragMode.pin.y = clamp(Math.round(wp.y + dragMode.offsetY), -460, 460);
            requestDraw();
          }
          return;
        }
        if (dragMode.type === "pan" && dragMode.moved) {
          const curCam = { ...map.camera, x: dragMode.startCamX, y: dragMode.startCamY };
          const curW = unprojectMapPoint(map, sx, sy, curCam, 0);
          if (curW && dragMode.startWorld) {
            map.camera.x = clamp(dragMode.startCamX + (dragMode.startWorld.x - curW.x), -650, 650);
            map.camera.y = clamp(dragMode.startCamY + (dragMode.startWorld.y - curW.y), -650, 650);
          } else {
            map.camera.x = clamp(dragMode.startCamX - (sx - dragMode.sx) / map.camera.zoom, -650, 650);
            map.camera.y = clamp(dragMode.startCamY - (sy - dragMode.sy) / map.camera.zoom, -650, 650);
          }
          requestDraw();
          return;
        }
        return;
      }

      // Hover sin arrastre
      const hp = hitTestPin(map, sx, sy);
      const nextHover = hp ? hp.id : null;
      const nextDive = map.camera.zoom >= DIVE_HINT_ZOOM ? findBestDiveCandidate(map, sx, sy) : null;
      const diveChanged = (nextDive?.pin.id || "") !== (diveCandidate?.pin.id || "");
      diveCandidate = nextDive;

      if (nextHover !== hoverPinId || diveChanged || activeTool === "zone" || (activeTool === "route" && routeFromId)) {
        hoverPinId = nextHover;
        canvas.style.cursor = activeTool !== "select" ? "crosshair" : (hoverPinId ? "pointer" : "grab");
        requestDraw();
      }
    });

    const endPointer = ev => {
      const map = getActiveMap();
      const d = dragMode;
      dragMode = null;
      canvas.classList.remove("panning", "orbiting");
      if (!d || !map) return;

      if (d.type === "pin" && d.moved) {
        pushMapUndo(map, d.beforeSnap);
        scheduleSave();
        renderMapInspector();
      } else if (d.type === "orbit" && d.moved) {
        scheduleSave();
        updateCamPresetButtons();
      } else if (d.type === "pan" || d.type === "globe-spin") {
        if (d.moved) {
          scheduleSave();
        } else {
          const { sx, sy } = getPos(ev);
          const w = unprojectMapPoint(map, sx, sy, map.camera, 0);
          const hz = w ? hitTestZone(map, w.x, w.y) : null;
          selected = hz ? { kind: "zone", id: hz.id } : null;
          renderMapInspector();
          requestDraw();
        }
      }
    };
    canvas.addEventListener("pointerup", endPointer);
    canvas.addEventListener("pointercancel", endPointer);

    canvas.addEventListener("dblclick", ev => {
      const map = getActiveMap();
      if (!map || scaleTrans) return;
      if (activeTool === "zone") {
        finishDraftZone();
        return;
      }
      const { sx, sy } = getPos(ev);
      const hitPin = hitTestPin(map, sx, sy);
      if (!hitPin) return;
      if (hitPin.childMapId && mapById(hitPin.childMapId)) {
        transitionToMap(hitPin.childMapId, "in", sx, sy);
        return;
      }
      if (map.scale === "city" && hitPin.entryId && byId(hitPin.entryId)) {
        openEntry(hitPin.entryId, false, true);
      } else if (SCALE_META[map.scale].child) {
        selected = { kind: "pin", id: hitPin.id };
        renderMapInspector();
        showToast(`Usa «Crear ${SCALE_META[map.scale].childLabel} y entrar» en el inspector para bajar de escala`);
      }
    });

    canvas.addEventListener("wheel", ev => {
      const map = getActiveMap();
      if (!map) return;
      ev.preventDefault();
      if (scaleTrans) return;
      camAnim = null;

      const { sx, sy } = getPos(ev);
      const zoomingIn = ev.deltaY < 0;
      const factor = zoomingIn ? 1.13 : (1 / 1.13);

      const globe = isPlanetGlobe(map);
      const before = !globe ? unprojectMapPoint(map, sx, sy, map.camera, 0) : null;
      const nextZoom = clamp(map.camera.zoom * factor, ZOOM_MIN, ZOOM_MAX);
      map.camera.zoom = nextZoom;
      if (!globe) {
        const after = unprojectMapPoint(map, sx, sy, map.camera, 0);
        if (before && after) {
          map.camera.x = clamp(map.camera.x + (before.x - after.x), -650, 650);
          map.camera.y = clamp(map.camera.y + (before.y - after.y), -650, 650);
        }
      }

      const canTransition = Date.now() >= transCooldownUntil;
      diveCandidate = findBestDiveCandidate(map, sx, sy);
      const diveTriggerZ = globe ? 2.25 : DIVE_TRIGGER_ZOOM;

      // Zoom-in continuo hacia el submapa más cercano
      if (zoomingIn && canTransition && nextZoom >= diveTriggerZ && diveCandidate) {
        transitionToMap(diveCandidate.childMap.id, "in", diveCandidate.sx, diveCandidate.sy);
        return;
      }

      // Zoom-out continuo hacia el mapa padre
      const parentMap = map.parentId ? mapById(map.parentId) : null;
      if (parentMap && nextZoom <= ASCEND_HINT_ZOOM) {
        ascendHint = `Sigue alejando para subir a «${parentMap.name}»`;
      } else {
        ascendHint = "";
      }
      if (!zoomingIn && canTransition && parentMap && nextZoom <= ASCEND_TRIGGER_ZOOM) {
        transitionToMap(parentMap.id, "out");
        return;
      }

      requestDraw();
    }, { passive: false });

    // Arrastrar y soltar fichas/carpetas desde la barra lateral al mapa
    const dropBadge = stage.querySelector("#map-drop-badge");
    const setDropVisual = active => {
      stage.classList.toggle("map-drop-over", active);
      dropBadge?.classList.toggle("show", active);
    };
    stage.addEventListener("dragover", ev => {
      const info = resolveSidebarDrop(ev);
      if (!info) return;
      ev.preventDefault();
      ev.dataTransfer.dropEffect = "copy";
      if (dropBadge) {
        dropBadge.textContent = info.kind === "f"
          ? "Suelta para añadir las fichas de esta carpeta al mapa"
          : "Suelta aquí para colocar esta ficha como pin";
      }
      setDropVisual(true);
    });
    stage.addEventListener("dragleave", ev => {
      if (!stage.contains(ev.relatedTarget)) setDropVisual(false);
    });
    stage.addEventListener("drop", ev => {
      const info = resolveSidebarDrop(ev);
      setDropVisual(false);
      if (!info) return;
      ev.preventDefault();
      dragInfo = null;
      currentDropPlan = null;
      if (typeof clearDragMarkers === "function") clearDragMarkers();
      dropSidebarOnMap(info, ev.clientX, ev.clientY);
    });
  }

  /* ---------- UI: Barra superior, migas de pan, generador e inspector ---------- */
  function updateToolButtons() {
    if (!rootEl) return;
    rootEl.querySelectorAll("[data-map-tool]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.mapTool === activeTool);
    });
  }

  function refreshMapChrome() {
    if (!rootEl) return;
    const map = getActiveMap();
    if (!map) return;

    // Migas de pan jerárquicas [Galaxia > Planeta > Ciudad]
    const crumbsEl = rootEl.querySelector("#map-crumbs");
    if (crumbsEl) {
      const chain = getMapAncestors(map);
      crumbsEl.innerHTML = chain.map((m, idx) => {
        const isLast = idx === chain.length - 1;
        const meta = SCALE_META[m.scale];
        return `${idx ? '<span class="map-crumb-sep">›</span>' : ""}<button type="button" class="map-crumb${isLast ? " on" : ""}" data-crumb-id="${esc(m.id)}" title="${esc(meta.label)}">${meta.icon} ${esc(m.name)}</button>`;
      }).join("");
      crumbsEl.querySelectorAll("[data-crumb-id]").forEach(btn => {
        btn.onclick = () => {
          const tid = btn.dataset.crumbId;
          if (tid !== map.id) transitionToMap(tid, "out");
        };
      });
    }

    // Selector rápido de todos los mapas agrupados por escala
    const selEl = rootEl.querySelector("#map-select");
    if (selEl) {
      const ms = ensureMapsState();
      const groups = ["galaxy", "planet", "city"].map(sc => {
        const list = ms.items.filter(m => m.scale === sc);
        if (!list.length) return "";
        return `<optgroup label="${esc(SCALE_META[sc].label)}">${list.map(m =>
          `<option value="${esc(m.id)}"${m.id === map.id ? " selected" : ""}>${esc(m.name)}</option>`
        ).join("")}</optgroup>`;
      }).join("");
      selEl.innerHTML = groups;
    }

    const quickWrap = rootEl.querySelector("#map-planet-quick");
    if (quickWrap) {
      const isPlanet = map.scale === "planet";
      quickWrap.hidden = !isPlanet;
      if (isPlanet) {
        const palSel = quickWrap.querySelector("#map-quick-pal");
        const ringBtn = quickWrap.querySelector("#map-quick-rings");
        if (palSel) palSel.value = map.gen.palette || "terrestrial";
        if (ringBtn) ringBtn.classList.toggle("active", Boolean(map.gen.rings));
      }
    }

    updateMapUndoButton();
    updateToolButtons();
    updateCamPresetButtons();
    updateMapHud(map);
  }

  function renderGenPanel() {
    const panel = rootEl?.querySelector("#map-gen-panel");
    const btn = rootEl?.querySelector("#map-gen-toggle");
    if (!panel) return;
    panel.hidden = !genPanelOpen;
    btn?.classList.toggle("active", genPanelOpen);
    if (!genPanelOpen) return;

    const map = getActiveMap();
    if (!map) return;
    const g = map.gen;

    let scaleFields = "";
    if (map.scale === "galaxy") {
      scaleFields = `
        <label for="mg-shape">Forma de galaxia</label>
        <select id="mg-shape">
          <option value="spiral"${g.shape === "spiral" ? " selected" : ""}>Espiral</option>
          <option value="barred"${g.shape === "barred" ? " selected" : ""}>Espiral barrada</option>
          <option value="ring"${g.shape === "ring" ? " selected" : ""}>Anillo</option>
          <option value="cluster"${g.shape === "cluster" ? " selected" : ""}>Cúmulo</option>
        </select>
        <label for="mg-arms">Brazos [${g.arms}]</label>
        <input id="mg-arms" type="range" min="2" max="6" step="1" value="${g.arms}">
        <label for="mg-stars">Estrellas de fondo [${g.stars}]</label>
        <input id="mg-stars" type="range" min="180" max="1100" step="40" value="${g.stars}">
        <label for="mg-syscnt">Sistemas al regenerar pines [${g.systemCount}]</label>
        <input id="mg-syscnt" type="range" min="6" max="36" step="1" value="${g.systemCount}">`;
    } else if (map.scale === "planet") {
      const isGas = g.palette === "gas" || g.palette === "ice_giant";
      const seaLabel = g.palette === "lava" ? "Cobertura de lava" : (g.palette === "desert" ? "Cuencas / oasis" : "Nivel del mar");
      scaleFields = `
        <label for="mg-pal">Tipo de planeta</label>
        <select id="mg-pal">
          ${Object.entries(PLANET_PALETTES).map(([k, v]) => `<option value="${k}"${g.palette === k ? " selected" : ""}>${esc(v.name)}</option>`).join("")}
        </select>
        ${!isGas ? `<label for="mg-sea">${seaLabel} [${Math.round(g.seaLevel * 100)}%]</label>
        <input id="mg-sea" type="range" min="0.16" max="0.74" step="0.02" value="${g.seaLevel}">` : ""}
        <label for="mg-rough">${isGas ? "Turbulencia de bandas" : "Rugosidad continental"} [${g.roughness.toFixed(1)}]</label>
        <input id="mg-rough" type="range" min="1.2" max="4.5" step="0.1" value="${g.roughness}">
        ${!isGas ? `<label for="mg-relief">Relieve normal-map [${g.relief.toFixed(2)}×]</label>
        <input id="mg-relief" type="range" min="0.3" max="2.4" step="0.05" value="${g.relief}">` : ""}
        <label for="mg-atmo">Atmósfera Fresnel [${Math.round((g.atmo ?? 0.9) * 100)}%]</label>
        <input id="mg-atmo" type="range" min="0" max="1.5" step="0.05" value="${g.atmo ?? 0.9}">
        ${!isGas ? `<label class="field-check"><input type="checkbox" id="mg-clouds"${g.clouds !== false ? " checked" : ""}><span>Nubes atmosféricas</span></label>` : ""}
        <div class="map-gen-bg-box">
          <label class="field-check" style="margin-top:0"><input type="checkbox" id="mg-rings"${g.rings ? " checked" : ""}><span><strong>Anillos planetarios 3D</strong></span></label>
          ${g.rings ? `
            <label for="mg-rtilt">Inclinación 3D [${Math.round((g.ringTilt ?? 0.26) * 57.3)}°]</label>
            <input id="mg-rtilt" type="range" min="-0.75" max="0.75" step="0.03" value="${g.ringTilt ?? 0.26}">
            <label for="mg-rsize">Anchura exterior [${(g.ringSize ?? 2.25).toFixed(2)}×]</label>
            <input id="mg-rsize" type="range" min="1.70" max="2.65" step="0.05" value="${g.ringSize ?? 2.25}">
            <label for="mg-rdens">Densidad [${Math.round((g.ringDensity ?? 0.95) * 100)}%]</label>
            <input id="mg-rdens" type="range" min="0.25" max="1.4" step="0.05" value="${g.ringDensity ?? 0.95}">
            <div class="row" style="margin-top:6px;align-items:center">
              <label for="mg-rcol" style="margin:0;flex:1">Color personalizado</label>
              <input id="mg-rcol" type="color" value="${esc(g.ringColor || "#dfd2bc")}" style="width:44px;height:26px;padding:2px">
              ${g.ringColor ? '<button type="button" class="ghost" id="mg-rcol-auto" style="padding:3px 7px;font-size:11px">Auto</button>' : ""}
            </div>` : ""}
        </div>`;
    } else {
      scaleFields = `
        <label for="mg-layout">Trazado urbano</label>
        <select id="mg-layout">
          <option value="radial"${g.layout === "radial" ? " selected" : ""}>Radial [ciudadela central]</option>
          <option value="grid"${g.layout === "grid" ? " selected" : ""}>Retícula ortogonal</option>
          <option value="organic"${g.layout === "organic" ? " selected" : ""}>Orgánico</option>
        </select>
        <label for="mg-dens">Densidad urbana [${Math.round(g.density * 100)}%]</label>
        <input id="mg-dens" type="range" min="0.3" max="1" step="0.05" value="${g.density}">
        <label for="mg-maxh">Altura máxima 3D [${g.maxHeight}]</label>
        <input id="mg-maxh" type="range" min="24" max="135" step="4" value="${g.maxHeight}">
        <label class="field-check"><input type="checkbox" id="mg-wall"${g.hasWall ? " checked" : ""}><span>Muralla / anillo perimetral</span></label>
        <label class="field-check"><input type="checkbox" id="mg-river"${g.hasRiver ? " checked" : ""}><span>Río atravesando la ciudad</span></label>`;
    }

    panel.innerHTML = `
      <div class="map-gen-head">
        <strong>Generador · ${esc(SCALE_META[map.scale].short)}</strong>
        <button type="button" class="ghost" id="mg-close" aria-label="Cerrar">×</button>
      </div>
      <div class="map-gen-seed-row">
        <div style="flex:1">
          <label for="mg-seed" style="margin-top:0">Semilla</label>
          <input id="mg-seed" type="number" value="${g.seed}">
        </div>
        <button type="button" class="ghost" id="mg-rand" title="Nueva semilla aleatoria" style="margin-top:18px">Aleatoria</button>
      </div>
      ${scaleFields}
      <div class="row" style="margin-top:12px">
        <button type="button" class="ghost" id="mg-repins" style="flex:1;font-size:12px">Regenerar con pines</button>
      </div>
      <div class="map-gen-bg-box">
        <div class="map-gen-sub">Imagen base propia [opcional]</div>
        <div class="row" style="margin-top:4px">
          <button type="button" class="ghost" id="mg-bg-pick" style="font-size:12px;padding:5px 10px"${ImageStore.isAvailable() || MediaStore.isFolderConnected() ? "" : ' disabled title="Sin IndexedDB ni carpeta media/ vinculada"'}>${map.bgImg ? "Cambiar imagen" : "Subir imagen"}</button>
          ${map.bgImg ? '<button type="button" class="ghost" id="mg-bg-del" style="font-size:12px;padding:5px 10px">Quitar</button>' : ""}
          <input type="file" id="mg-bg-file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
        </div>
        ${map.bgImg ? `<label for="mg-bg-op">Opacidad imagen [${Math.round((map.bgOpacity ?? 0.72) * 100)}%]</label><input id="mg-bg-op" type="range" min="0.1" max="1" step="0.05" value="${map.bgOpacity ?? 0.72}">` : ""}
      </div>`;

    const applyGenChange = (redrawPanel = false) => {
      invalidateMapCache(map.id);
      scheduleSave();
      requestDraw();
      if (redrawPanel) renderGenPanel();
    };

    panel.querySelector("#mg-close").onclick = () => { genPanelOpen = false; renderGenPanel(); };
    panel.querySelector("#mg-seed").onchange = ev => {
      pushMapUndo(map);
      g.seed = Math.abs(Math.floor(Number(ev.target.value) || 1)) % 999999;
      applyGenChange(false);
    };
    panel.querySelector("#mg-rand").onclick = () => {
      pushMapUndo(map);
      g.seed = Math.floor(10000 + Math.random() * 899999);
      applyGenChange(true);
    };

    if (map.scale === "galaxy") {
      panel.querySelector("#mg-shape").onchange = ev => { pushMapUndo(map); g.shape = ev.target.value; applyGenChange(false); };
      panel.querySelector("#mg-arms").oninput = ev => { g.arms = Number(ev.target.value); applyGenChange(true); };
      panel.querySelector("#mg-stars").oninput = ev => { g.stars = Number(ev.target.value); applyGenChange(true); };
      panel.querySelector("#mg-syscnt").oninput = ev => { g.systemCount = Number(ev.target.value); renderGenPanel(); };
    } else if (map.scale === "planet") {
      panel.querySelector("#mg-pal").onchange = ev => {
        pushMapUndo(map);
        g.palette = ev.target.value;
        applyGenChange(true);
        refreshMapChrome();
      };
      panel.querySelector("#mg-sea")?.addEventListener("input", ev => { g.seaLevel = Number(ev.target.value); applyGenChange(true); });
      panel.querySelector("#mg-rough").oninput = ev => { g.roughness = Number(ev.target.value); applyGenChange(true); };
      panel.querySelector("#mg-relief")?.addEventListener("input", ev => { g.relief = Number(ev.target.value); scheduleSave(); requestDraw(); renderGenPanel(); });
      panel.querySelector("#mg-atmo").oninput = ev => { g.atmo = Number(ev.target.value); scheduleSave(); requestDraw(); renderGenPanel(); };
      panel.querySelector("#mg-clouds")?.addEventListener("change", ev => { pushMapUndo(map); g.clouds = ev.target.checked; scheduleSave(); requestDraw(); });
      panel.querySelector("#mg-rings").onchange = ev => {
        pushMapUndo(map);
        g.rings = ev.target.checked;
        scheduleSave();
        refreshMapChrome();
        renderGenPanel();
        requestDraw();
      };
      panel.querySelector("#mg-rtilt")?.addEventListener("input", ev => { g.ringTilt = Number(ev.target.value); scheduleSave(); requestDraw(); renderGenPanel(); });
      panel.querySelector("#mg-rsize")?.addEventListener("input", ev => { g.ringSize = Number(ev.target.value); scheduleSave(); requestDraw(); renderGenPanel(); });
      panel.querySelector("#mg-rdens")?.addEventListener("input", ev => { g.ringDensity = Number(ev.target.value); scheduleSave(); requestDraw(); renderGenPanel(); });
      panel.querySelector("#mg-rcol")?.addEventListener("input", ev => { g.ringColor = ev.target.value; scheduleSave(); requestDraw(); });
      panel.querySelector("#mg-rcol-auto")?.addEventListener("click", () => { g.ringColor = ""; scheduleSave(); renderGenPanel(); requestDraw(); });
    } else {
      panel.querySelector("#mg-layout").onchange = ev => { pushMapUndo(map); g.layout = ev.target.value; applyGenChange(false); };
      panel.querySelector("#mg-dens").oninput = ev => { g.density = Number(ev.target.value); applyGenChange(true); };
      panel.querySelector("#mg-maxh").oninput = ev => { g.maxHeight = Number(ev.target.value); applyGenChange(true); };
      panel.querySelector("#mg-wall").onchange = ev => { pushMapUndo(map); g.hasWall = ev.target.checked; applyGenChange(false); };
      panel.querySelector("#mg-river").onchange = ev => { pushMapUndo(map); g.hasRiver = ev.target.checked; applyGenChange(false); };
    }

    panel.querySelector("#mg-repins").onclick = () => {
      if (map.pins.length && !confirm("Esto reemplazará los pines y rutas actuales de este mapa por nuevos puntos procedurales [tus zonas y submapas existentes no se borran]. ¿Continuar?")) {
        return;
      }
      pushMapUndo(map);
      g.seed = Math.floor(10000 + Math.random() * 899999);
      invalidateMapCache(map.id);
      generateProceduralPinsForMap(map);
      selected = null;
      scheduleSave(true);
      renderGenPanel();
      renderMapInspector();
      requestDraw();
      showToast("Mapa y pines regenerados");
    };

    panel.querySelector("#mg-bg-pick").onclick = () => panel.querySelector("#mg-bg-file").click();
    panel.querySelector("#mg-bg-file").onchange = async ev => {
      const f = ev.target.files[0];
      if (!f) return;
      try {
        const ref = await MediaStore.putFile(f, "image");
        pushMapUndo(map);
        map.bgImg = ref;
        bgImgCache.delete(ref);
        scheduleSave(true);
        renderGenPanel();
        requestDraw();
        showToast("Imagen base cargada");
      } catch (err) {
        showToast(err?.message || "No se pudo cargar la imagen");
      }
      ev.target.value = "";
    };
    panel.querySelector("#mg-bg-del")?.addEventListener("click", () => {
      pushMapUndo(map);
      map.bgImg = "";
      scheduleSave(true);
      renderGenPanel();
      requestDraw();
    });
    panel.querySelector("#mg-bg-op")?.addEventListener("input", ev => {
      map.bgOpacity = Number(ev.target.value);
      scheduleSave();
      requestDraw();
      renderGenPanel();
    });
  }

  function renderMapInspector() {
    const panel = rootEl?.querySelector("#map-inspector");
    const map = getActiveMap();
    if (!panel || !map) return;

    // 1. Inspector de Pin
    if (selected?.kind === "pin") {
      const pin = map.pins.find(p => p.id === selected.id);
      if (!pin) { selected = null; return renderMapInspector(); }

      const kinds = PIN_KINDS[map.scale] || PIN_KINDS.galaxy;
      const entryOpts = `<option value="">Sin vincular</option>` +
        db.entries
          .slice()
          .sort((a, b) => (a.name || "").localeCompare(b.name || "", "es"))
          .map(e => `<option value="${esc(e.id)}"${pin.entryId === e.id ? " selected" : ""}>${esc(e.name || "Sin nombre")} [${esc(typeLabel(e))}]</option>`)
          .join("");

      const childScale = SCALE_META[map.scale].child;
      const linkedChild = pin.childMapId ? mapById(pin.childMapId) : null;
      const availChildren = childScale
        ? ensureMapsState().items.filter(m => m.scale === childScale && m.id !== map.id)
        : [];

      const submapBlock = childScale ? `
        <div class="map-ins-sec">
          <label for="mp-child">Submapa [${esc(SCALE_META[childScale].label)}]</label>
          <select id="mp-child">
            <option value="">Ninguno</option>
            ${availChildren.map(c => `<option value="${esc(c.id)}"${pin.childMapId === c.id ? " selected" : ""}>${esc(c.name)}</option>`).join("")}
          </select>
          <div class="row" style="margin-top:6px">
            ${linkedChild
              ? `<button type="button" id="mp-enter-child" style="flex:1">Entrar en ${esc(SCALE_META[childScale].short)} ▾</button>`
              : `<button type="button" id="mp-create-child" style="flex:1">+ Crear ${esc(SCALE_META[childScale].short)} y entrar</button>`}
          </div>
        </div>` : "";

      const showGalaxyPlanetCfg = map.scale === "galaxy" && (pin.kind === "planet" || pin.kind === "ruin" || (linkedChild && linkedChild.scale === "planet"));
      const curPinPal = (linkedChild && linkedChild.scale === "planet") ? (linkedChild.gen.palette || "terrestrial") : (pin.planetType || "terrestrial");
      const curPinRings = (linkedChild && linkedChild.scale === "planet") ? Boolean(linkedChild.gen.rings) : Boolean(pin.rings);
      const galaxyPlanetBlock = showGalaxyPlanetCfg ? `
        <div class="map-ins-sec">
          <label for="mp-ptype">Tipo de planeta 3D</label>
          <select id="mp-ptype">
            ${Object.entries(PLANET_PALETTES).map(([k, v]) => `<option value="${k}"${curPinPal === k ? " selected" : ""}>${esc(v.name)}</option>`).join("")}
          </select>
          <label class="field-check" style="margin-top:4px"><input type="checkbox" id="mp-prings"${curPinRings ? " checked" : ""}><span>Anillos planetarios 3D</span></label>
        </div>` : "";

      panel.innerHTML = `
        <div class="tree-inspector-head"><span class="eyebrow">INSPECTOR</span><strong>Pin · ${esc(SCALE_META[map.scale].short)}</strong><button type="button" class="ghost" id="mp-close">×</button></div>
        <label for="mp-name">Nombre</label>
        <input id="mp-name" value="${esc(pin.name)}">
        <label for="mp-kind">Categoría</label>
        <select id="mp-kind">${kinds.map(k => `<option value="${esc(k.key)}"${pin.kind === k.key ? " selected" : ""}>${esc(k.label)}</option>`).join("")}</select>
        ${galaxyPlanetBlock}
        <div class="map-ins-pair">
          <div><label for="mp-color">Color</label><input id="mp-color" type="color" value="${esc(pin.color)}"></div>
          <div><label for="mp-size">Tamaño [${pin.size}]</label><input id="mp-size" type="range" min="5" max="20" step="1" value="${pin.size}"></div>
        </div>
        <label for="mp-z">Altura Z [${pin.z}]</label>
        <input id="mp-z" type="range" min="${map.scale === "galaxy" ? -160 : 0}" max="180" step="2" value="${pin.z}">
        <label for="mp-entry">Ficha vinculada</label>
        <select id="mp-entry">${entryOpts}</select>
        ${pin.entryId && byId(pin.entryId) ? '<button type="button" class="ghost" id="mp-open-entry">Abrir ficha en la wiki</button>' : ""}
        ${submapBlock}
        <label for="mp-notes">Notas</label>
        <textarea id="mp-notes" rows="3" placeholder="Detalles, coordenadas, facción…">${esc(pin.notes || "")}</textarea>
        <div class="tree-inspector-actions"><button type="button" class="danger" id="mp-del">Eliminar pin</button></div>`;

      let undoPushed = false;
      const snapOnce = () => { if (!undoPushed) { pushMapUndo(map); undoPushed = true; } };

      panel.querySelector("#mp-close").onclick = () => { selected = null; renderMapInspector(); requestDraw(); };
      panel.querySelector("#mp-name").oninput = ev => { snapOnce(); pin.name = ev.target.value; scheduleSave(); requestDraw(); };
      panel.querySelector("#mp-kind").onchange = ev => { snapOnce(); pin.kind = ev.target.value; scheduleSave(); renderMapInspector(); requestDraw(); };
      panel.querySelector("#mp-ptype")?.addEventListener("change", ev => {
        snapOnce();
        pin.planetType = ev.target.value;
        if (linkedChild && linkedChild.scale === "planet") {
          linkedChild.gen.palette = ev.target.value;
          invalidateMapCache(linkedChild.id);
        }
        scheduleSave();
        requestDraw();
      });
      panel.querySelector("#mp-prings")?.addEventListener("change", ev => {
        snapOnce();
        pin.rings = ev.target.checked;
        if (linkedChild && linkedChild.scale === "planet") {
          linkedChild.gen.rings = ev.target.checked;
        }
        scheduleSave();
        requestDraw();
      });
      panel.querySelector("#mp-color").oninput = ev => { snapOnce(); pin.color = ev.target.value; scheduleSave(); requestDraw(); };
      panel.querySelector("#mp-size").oninput = ev => { snapOnce(); pin.size = Number(ev.target.value); scheduleSave(); requestDraw(); };
      panel.querySelector("#mp-z").oninput = ev => {
        snapOnce();
        pin.z = Number(ev.target.value);
        panel.querySelector('label[for="mp-z"]').textContent = `Altura Z [${pin.z}]`;
        scheduleSave();
        requestDraw();
      };
      panel.querySelector("#mp-entry").onchange = ev => {
        snapOnce();
        pin.entryId = ev.target.value;
        const linked = pin.entryId ? byId(pin.entryId) : null;
        if (linked && /^Punto \d+$/.test(pin.name)) pin.name = linked.name || pin.name;
        scheduleSave();
        renderMapInspector();
        requestDraw();
      };
      panel.querySelector("#mp-open-entry")?.addEventListener("click", () => openEntry(pin.entryId, false, true));
      panel.querySelector("#mp-notes").oninput = ev => { snapOnce(); pin.notes = ev.target.value; scheduleSave(); };

      const childSel = panel.querySelector("#mp-child");
      if (childSel) {
        childSel.onchange = ev => {
          snapOnce();
          const cid = ev.target.value;
          pin.childMapId = cid;
          if (cid) {
            const cm = mapById(cid);
            if (cm) { cm.parentId = map.id; cm.parentPinId = pin.id; }
          }
          scheduleSave(true);
          renderMapInspector();
          requestDraw();
        };
      }
      panel.querySelector("#mp-enter-child")?.addEventListener("click", () => {
        const pr = projectMapPoint(map, pin.x, pin.y, pin.z || 0, map.camera, null);
        transitionToMap(pin.childMapId, "in", pr && pr.visible ? pr.sx : viewW / 2, pr && pr.visible ? pr.sy : viewH / 2);
      });
      panel.querySelector("#mp-create-child")?.addEventListener("click", () => createChildMapForPin(map, pin));

      panel.querySelector("#mp-del").onclick = () => {
        if (!confirm(`¿Eliminar el pin «${pin.name}» y sus rutas conectadas?`)) return;
        pushMapUndo(map);
        map.pins = map.pins.filter(p => p.id !== pin.id);
        map.routes = map.routes.filter(r => r.from !== pin.id && r.to !== pin.id);
        selected = null;
        scheduleSave();
        renderMapInspector();
        requestDraw();
        showToast("Pin eliminado");
      };
      return;
    }

    // 2. Inspector de Ruta
    if (selected?.kind === "route") {
      const route = map.routes.find(r => r.id === selected.id);
      if (!route) { selected = null; return renderMapInspector(); }
      const pa = map.pins.find(p => p.id === route.from);
      const pb = map.pins.find(p => p.id === route.to);
      panel.innerHTML = `
        <div class="tree-inspector-head"><span class="eyebrow">INSPECTOR</span><strong>Ruta</strong><button type="button" class="ghost" id="mr-close">×</button></div>
        <div class="tree-inspector-route"><span>${esc(pa?.name || "Origen")}</span><b>↔</b><span>${esc(pb?.name || "Destino")}</span></div>
        <label for="mr-lbl">Etiqueta</label>
        <input id="mr-lbl" value="${esc(route.label || "")}" placeholder="Ej. Ruta comercial, Corredor…">
        <label for="mr-col">Color</label>
        <input id="mr-col" type="color" value="${esc(route.color || "#38b89a")}">
        <label for="mr-sty">Estilo de línea</label>
        <select id="mr-sty">
          <option value="solid"${route.style === "solid" ? " selected" : ""}>Continua</option>
          <option value="dashed"${route.style === "dashed" ? " selected" : ""}>Discontinua</option>
          <option value="dotted"${route.style === "dotted" ? " selected" : ""}>Punteada</option>
        </select>
        <div class="tree-inspector-actions"><button type="button" class="danger" id="mr-del">Eliminar ruta</button></div>`;

      panel.querySelector("#mr-close").onclick = () => { selected = null; renderMapInspector(); requestDraw(); };
      panel.querySelector("#mr-lbl").oninput = ev => { route.label = ev.target.value; scheduleSave(); requestDraw(); };
      panel.querySelector("#mr-col").oninput = ev => { route.color = ev.target.value; scheduleSave(); requestDraw(); };
      panel.querySelector("#mr-sty").onchange = ev => { pushMapUndo(map); route.style = ev.target.value; scheduleSave(); requestDraw(); };
      panel.querySelector("#mr-del").onclick = () => {
        pushMapUndo(map);
        map.routes = map.routes.filter(r => r.id !== route.id);
        selected = null;
        scheduleSave();
        renderMapInspector();
        requestDraw();
        showToast("Ruta eliminada");
      };
      return;
    }

    // 3. Inspector de Zona / Bloque
    if (selected?.kind === "zone") {
      const zone = map.zones.find(z => z.id === selected.id);
      if (!zone) { selected = null; return renderMapInspector(); }
      panel.innerHTML = `
        <div class="tree-inspector-head"><span class="eyebrow">INSPECTOR</span><strong>${map.scale === "city" ? "Bloque / Distrito" : "Zona / Territorio"}</strong><button type="button" class="ghost" id="mz-close">×</button></div>
        <label for="mz-name">Nombre</label>
        <input id="mz-name" value="${esc(zone.name)}">
        <label for="mz-col">Color</label>
        <input id="mz-col" type="color" value="${esc(zone.color)}">
        <label for="mz-h">Altura extrusión 3D [${zone.height}]</label>
        <input id="mz-h" type="range" min="0" max="160" step="2" value="${zone.height}">
        <div class="tree-inspector-actions"><button type="button" class="danger" id="mz-del">Eliminar zona</button></div>`;

      panel.querySelector("#mz-close").onclick = () => { selected = null; renderMapInspector(); requestDraw(); };
      panel.querySelector("#mz-name").oninput = ev => { zone.name = ev.target.value; scheduleSave(); requestDraw(); };
      panel.querySelector("#mz-col").oninput = ev => { zone.color = ev.target.value; scheduleSave(); requestDraw(); };
      panel.querySelector("#mz-h").oninput = ev => {
        zone.height = Number(ev.target.value);
        panel.querySelector('label[for="mz-h"]').textContent = `Altura extrusión 3D [${zone.height}]`;
        scheduleSave();
        requestDraw();
      };
      panel.querySelector("#mz-del").onclick = () => {
        pushMapUndo(map);
        map.zones = map.zones.filter(z => z.id !== zone.id);
        selected = null;
        scheduleSave();
        renderMapInspector();
        requestDraw();
        showToast("Zona eliminada");
      };
      return;
    }

    // 4. Vista general del mapa activo
    const parent = map.parentId ? mapById(map.parentId) : null;
    const linkedChildren = map.pins
      .filter(p => p.childMapId && mapById(p.childMapId))
      .map(p => ({ pin: p, child: mapById(p.childMapId) }));

    panel.innerHTML = `
      <div class="tree-inspector-head"><span class="eyebrow">${esc(SCALE_META[map.scale].label.toUpperCase())}</span><strong>${esc(map.name)}</strong></div>
      <div class="map-meta-chips">
        <span>${map.pins.length} pines</span>
        <span>${map.routes.length} rutas</span>
        <span>${map.zones.length} zonas</span>
      </div>
      ${parent ? `<button type="button" class="ghost" id="mi-up">↑ Subir a «${esc(parent.name)}»</button>` : ""}
      ${linkedChildren.length ? `
        <div class="map-ins-sec">
          <div class="eyebrow" style="color:var(--mute);font-size:10px;letter-spacing:.08em;margin-bottom:4px">SUBMAPAS VINCULADOS</div>
          <div class="map-sub-list">
            ${linkedChildren.map(x => `<button type="button" class="ghost map-sub-btn" data-dive-pin="${esc(x.pin.id)}"><span>${SCALE_META[x.child.scale].icon} ${esc(x.child.name)}</span><small>Entrar ▾</small></button>`).join("")}
          </div>
        </div>` : ""}
      <div class="tree-inspector-tip"><strong>Zoom infinito entre escalas</strong><span>Gira la rueda acercando sobre un pin con anillo para sumergirte en su submapa, o aléjate del todo para volver a la escala superior.</span></div>
      <div class="tree-inspector-tip"><strong>Cámara 2D y 3D</strong><span>Usa los botones superiores o arrastra con clic derecho [o Mayús + clic] para inclinar y orbitar entre vista cenital, picada y frontal.</span></div>
      <div class="tree-inspector-tip"><strong>Arrastra desde tu wiki</strong><span>Suelta cualquier ficha o carpeta de la barra lateral sobre el mapa para crear pines enlazados.</span></div>`;

    panel.querySelector("#mi-up")?.addEventListener("click", () => transitionToMap(parent.id, "out"));
    panel.querySelectorAll("[data-dive-pin]").forEach(btn => {
      btn.onclick = () => {
        const pin = map.pins.find(p => p.id === btn.dataset.divePin);
        if (!pin || !pin.childMapId) return;
        const pr = projectMapPoint(map, pin.x, pin.y, pin.z || 0, map.camera, null);
        transitionToMap(pin.childMapId, "in", pr && pr.visible ? pr.sx : viewW / 2, pr && pr.visible ? pr.sy : viewH / 2);
      };
    });
  }

  /* ---------- Modal para crear mapa nuevo ---------- */
  function openCreateMapModal() {
    const existing = document.querySelector(".modal-bg");
    if (existing) existing.remove();
    const bg = document.createElement("div");
    bg.className = "modal-bg";
    bg.innerHTML = `
      <div class="modal-box" role="dialog" aria-modal="true" aria-label="Nuevo mapa">
        <h3>Nuevo mapa</h3>
        <label for="nm-name">Nombre</label>
        <input id="nm-name" placeholder="Ej. Sector Orión, Planeta Vesper, Ciudadela…">
        <label for="nm-scale">Escala</label>
        <select id="nm-scale">
          <option value="galaxy">1 · Galaxia y sistemas</option>
          <option value="planet">2 · Planeta y regiones</option>
          <option value="city">3 · Terreno y ciudad</option>
        </select>
        <div id="nm-planet-opts" hidden>
          <label for="nm-pal">Tipo de planeta</label>
          <select id="nm-pal">
            ${Object.entries(PLANET_PALETTES).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join("")}
          </select>
          <label class="field-check" style="margin-top:8px">
            <input type="checkbox" id="nm-rings">
            <span>Añadir anillos planetarios 3D</span>
          </label>
        </div>
        <label class="field-check" style="margin-top:10px">
          <input type="checkbox" id="nm-pins" checked>
          <span>Generar puntos iniciales procedurales</span>
        </label>
        <div class="row" style="margin-top:16px;justify-content:flex-end">
          <button type="button" class="ghost" id="nm-cancel">Cancelar</button>
          <button type="button" id="nm-create">Crear mapa</button>
        </div>
      </div>`;
    bg.addEventListener("click", ev => { if (ev.target === bg) bg.remove(); });
    bg.querySelector("#nm-cancel").onclick = () => bg.remove();
    const nmScale = bg.querySelector("#nm-scale");
    const nmPlanetOpts = bg.querySelector("#nm-planet-opts");
    nmScale.onchange = () => { nmPlanetOpts.hidden = nmScale.value !== "planet"; };
    bg.querySelector("#nm-create").onclick = () => {
      const name = bg.querySelector("#nm-name").value.trim();
      const scale = nmScale.value;
      const withPins = bg.querySelector("#nm-pins").checked;
      const palette = bg.querySelector("#nm-pal").value;
      const rings = bg.querySelector("#nm-rings").checked;
      const created = createNewMap({ name, scale, withPins, palette, rings });
      ensureMapsState().activeMapId = created.id;
      scheduleSave(true);
      bg.remove();
      renderMapsView($("#view"));
      showToast(`Mapa «${created.name}» creado`);
    };
    document.body.appendChild(bg);
    requestAnimationFrame(() => bg.querySelector("#nm-name")?.focus());
  }

  /* ---------- Render principal de la pestaña Mapas ---------- */
  function renderMapsView(v) {
    stopMapLoops();
    rootEl = v;
    const ms = ensureMapsState();

    if (!ms.items.length) {
      v.innerHTML = `
        <div class="stub-card map-empty-card">
          <h3>Mapas 2D / 3D multiescala</h3>
          <p>Crea mapas conectados en tres escalas [Galaxias · Sistemas → Planeta · Regiones → Terreno · Ciudad], cambia suavemente entre vista <strong>2D cenital</strong> y <strong>3D picada/frontal</strong>, y usa la rueda del ratón para sumergirte de una escala a otra.</p>
          <div class="map-empty-grid">
            <button type="button" id="map-start-demo">✦ Crear ejemplo conectado [3 escalas]</button>
            <button type="button" class="ghost" id="map-start-gal">+ Nueva Galaxia [Escala 1]</button>
            <button type="button" class="ghost" id="map-start-pla">+ Nuevo Planeta [Escala 2]</button>
            <button type="button" class="ghost" id="map-start-cit">+ Nueva Ciudad [Escala 3]</button>
          </div>
        </div>`;
      v.querySelector("#map-start-demo").onclick = () => {
        createSampleThreeScaleHierarchy();
        renderMapsView(v);
        showToast("Universo de 3 escalas listo · Acerca con la rueda sobre el sistema resaltado");
      };
      v.querySelector("#map-start-gal").onclick = () => {
        ms.activeMapId = createNewMap({ scale: "galaxy" }).id;
        scheduleSave(true);
        renderMapsView(v);
      };
      v.querySelector("#map-start-pla").onclick = () => {
        ms.activeMapId = createNewMap({ scale: "planet" }).id;
        scheduleSave(true);
        renderMapsView(v);
      };
      v.querySelector("#map-start-cit").onclick = () => {
        ms.activeMapId = createNewMap({ scale: "city" }).id;
        scheduleSave(true);
        renderMapsView(v);
      };
      return;
    }

    const map = getActiveMap();
    ensureMapUndoScope(map);
    selected = null;
    routeFromId = null;
    draftZone = [];

    v.innerHTML = `
      <div class="map-shell">
        <div class="map-bar">
          <div class="map-crumbs" id="map-crumbs" aria-label="Escalas de navegación"></div>
          <span class="map-spacer"></span>
          <div class="map-ctrl-group">
            <select id="map-select" aria-label="Cambiar de mapa"></select>
            <button type="button" class="ghost" id="map-new" title="Crear nuevo mapa">＋</button>
            <button type="button" class="ghost" id="map-rename" title="Renombrar mapa">✎</button>
            <button type="button" class="ghost" id="map-del" title="Eliminar mapa">×</button>
          </div>
          <span class="tree-sep"></span>
          <div class="map-cam-pills" role="group" aria-label="Perspectiva de cámara">
            <button type="button" class="ghost" data-cam-preset="2d" title="Vista cenital plana">2D Cenital</button>
            <button type="button" class="ghost" data-cam-preset="3d-picada" title="Vista 3D en picada">3D Picada</button>
            <button type="button" class="ghost" data-cam-preset="3d-frontal" title="Vista 3D baja casi frontal">3D Frontal</button>
          </div>
          <button type="button" class="ghost" id="map-fit" title="Centrar y encuadrar vista">Ajustar</button>
        </div>

        <div class="map-bar map-bar-tools">
          <div class="map-tool-group" role="group" aria-label="Herramientas de edición">
            <button type="button" class="ghost active" data-map-tool="select" title="Seleccionar, mover pines o desplazar mapa">Mover</button>
            <button type="button" class="ghost" data-map-tool="pin" title="Colocar un pin nuevo">+ Pin</button>
            <button type="button" class="ghost" data-map-tool="route" title="Conectar dos pines con una ruta">+ Ruta</button>
            <button type="button" class="ghost" data-map-tool="zone" title="Dibujar zona, región o bloque 3D">+ Zona</button>
          </div>
          <span class="tree-sep"></span>
          <button type="button" class="ghost" id="map-gen-toggle">Generador</button>
          <div class="map-planet-quick" id="map-planet-quick" hidden>
            <select id="map-quick-pal" aria-label="Tipo de planeta">
              ${Object.entries(PLANET_PALETTES).map(([k, v]) => `<option value="${k}">${esc(v.name)}</option>`).join("")}
            </select>
            <button type="button" class="ghost" id="map-quick-rings" title="Activar o desactivar anillos planetarios 3D">◎ Anillos 3D</button>
          </div>
          <button type="button" class="ghost" id="map-undo" disabled title="Deshacer [Ctrl+Z]">↶</button>
          <span class="map-spacer"></span>
          <span class="map-hud-zoom" id="map-hud-zoom"></span>
        </div>

        <div class="map-workspace">
          <div class="map-stage" id="map-stage">
            <canvas id="map-gl"></canvas>
            <canvas id="map-canvas"></canvas>
            <div class="map-scale-hint" id="map-scale-hint" hidden></div>
            <div class="map-drop-badge" id="map-drop-badge" aria-hidden="true">Suelta aquí para colocar en el mapa</div>
            <div class="map-gen-panel" id="map-gen-panel" hidden></div>
          </div>
          <aside class="tree-inspector map-inspector" id="map-inspector"></aside>
        </div>
      </div>`;

    const stage = v.querySelector("#map-stage");
    glCanvasEl = v.querySelector("#map-gl");
    glRenderer = typeof MapGLRenderer === "function" ? new MapGLRenderer(glCanvasEl) : null;
    canvasEl = v.querySelector("#map-canvas");
    ctx = canvasEl.getContext("2d");

    bindCanvasEvents(stage, canvasEl);

    v.querySelector("#map-select").onchange = ev => {
      const next = mapById(ev.target.value);
      if (!next || next.id === getActiveMap()?.id) return;
      const curScaleOrder = { galaxy: 0, planet: 1, city: 2 };
      const dir = curScaleOrder[next.scale] > curScaleOrder[getActiveMap().scale] ? "in" : "out";
      transitionToMap(next.id, dir);
    };
    v.querySelector("#map-new").onclick = openCreateMapModal;
    v.querySelector("#map-rename").onclick = async () => {
      const curM = getActiveMap();
      if (!curM) return;
      const nextName = await askText({
        title: "Renombrar mapa",
        label: "Nombre del mapa",
        value: curM.name,
        confirmText: "Guardar"
      });
      if (nextName === null) return;
      const clean = nextName.trim().slice(0, 64);
      if (!clean || clean === curM.name) return;
      pushMapUndo(curM);
      curM.name = clean;
      scheduleSave();
      refreshMapChrome();
      renderMapInspector();
    };
    v.querySelector("#map-del").onclick = () => {
      const curM = getActiveMap();
      if (!curM) return;
      if (!confirm(`¿Eliminar el mapa «${curM.name}»?`)) return;
      const parentId = curM.parentId;
      ms.items = ms.items.filter(x => x.id !== curM.id);
      ms.items.forEach(m => {
        if (m.parentId === curM.id) { m.parentId = ""; m.parentPinId = ""; }
        m.pins.forEach(p => { if (p.childMapId === curM.id) p.childMapId = ""; });
      });
      ms.activeMapId = (parentId && mapById(parentId)) ? parentId : (ms.items[0]?.id || "");
      invalidateMapCache(curM.id);
      scheduleSave(true);
      renderMapsView(v);
      showToast("Mapa eliminado");
    };

    v.querySelectorAll("[data-cam-preset]").forEach(btn => {
      btn.onclick = () => setCameraPreset(btn.dataset.camPreset);
    });
    v.querySelector("#map-fit").onclick = () => setCameraPreset("fit");
    v.querySelectorAll("[data-map-tool]").forEach(btn => {
      btn.onclick = () => {
        activeTool = btn.dataset.mapTool;
        routeFromId = null;
        draftZone = [];
        updateToolButtons();
        requestDraw();
      };
    });
    v.querySelector("#map-gen-toggle").onclick = () => {
      genPanelOpen = !genPanelOpen;
      renderGenPanel();
    };
    v.querySelector("#map-quick-pal").onchange = ev => {
      const curM = getActiveMap();
      if (!curM || curM.scale !== "planet") return;
      pushMapUndo(curM);
      curM.gen.palette = ev.target.value;
      invalidateMapCache(curM.id);
      scheduleSave();
      renderGenPanel();
      requestDraw();
    };
    v.querySelector("#map-quick-rings").onclick = () => {
      const curM = getActiveMap();
      if (!curM || curM.scale !== "planet") return;
      pushMapUndo(curM);
      curM.gen.rings = !curM.gen.rings;
      scheduleSave();
      refreshMapChrome();
      renderGenPanel();
      requestDraw();
    };
    v.querySelector("#map-undo").onclick = performMapUndo;

    v.tabIndex = -1;
    v.onkeydown = ev => {
      if (ev.key === "Enter" && activeTool === "zone" && draftZone.length >= 3) {
        ev.preventDefault();
        finishDraftZone();
      }
    };

    refreshMapChrome();
    renderMapInspector();
    renderGenPanel();
    resizeMapCanvas();

    if ("ResizeObserver" in window) {
      resizeObs = new ResizeObserver(() => {
        if (tab === "maps") resizeMapCanvas();
      });
      resizeObs.observe(stage);
    }
  }

  function jumpToMapTarget(mapId, pinId = "") {
    const target = mapById(mapId);
    if (!target) return;
    ensureMapsState().activeMapId = target.id;
    const focusPin = () => {
      const m = getActiveMap();
      if (!m || m.id !== target.id) return;
      if (pinId) {
        const pin = (m.pins || []).find(p => p.id === pinId);
        if (pin) {
          selected = { kind: "pin", id: pin.id };
          if (isPlanetGlobe(m)) {
            const lon = (pin.x / WORLD_HALF) * Math.PI;
            const lat = -(pin.y / WORLD_HALF) * (Math.PI * 0.48);
            const targetPitch = clamp(0.78 + (-lat / 1.85), 0.16, 1.34);
            animateCameraTo(m, { yaw: -lon, pitch: targetPitch, zoom: Math.max(m.camera.zoom, 1.05) }, 380);
          } else {
            animateCameraTo(m, { x: pin.x, y: pin.y, zoom: Math.max(m.camera.zoom, 1.1) }, 380);
          }
          renderMapInspector();
          requestDraw();
          return;
        }
      }
      renderMapInspector();
      requestDraw();
    };
    if (tab === "maps") {
      renderMapsView($("#view"));
      requestAnimationFrame(focusPin);
    } else {
      go("maps", () => requestAnimationFrame(focusPin));
    }
  }

  window.renderMapsView = renderMapsView;
  window.stopMapLoops = stopMapLoops;
  window.performMapUndo = performMapUndo;
  window.handleMapEscape = handleMapEscape;
  window.resizeMapCanvas = resizeMapCanvas;
  window.jumpToMapTarget = jumpToMapTarget;
})();
