/* =====================================================================
   1. TIPOS DE FICHA, COLORES, RELACIONES E ICONOS VECTORIALES
   ===================================================================== */
const DEFAULT_ENTRY_TYPES = [
  { id: "personaje",  label: "Personaje",  iconKind: "svg", iconValue: "Personaje",  iconColor: "#5b7cfa", textColor: "#5b7cfa", linkColors: true, order: 0,  isBase: true },
  { id: "lugar",      label: "Lugar",      iconKind: "svg", iconValue: "Lugar",      iconColor: "#34b8a8", textColor: "#34b8a8", linkColors: true, order: 10, isBase: true },
  { id: "nave",       label: "Nave",       iconKind: "svg", iconValue: "Nave",       iconColor: "#9b7df5", textColor: "#9b7df5", linkColors: true, order: 20, isBase: true },
  { id: "faccion",    label: "Facción",    iconKind: "svg", iconValue: "Facción",    iconColor: "#ef7b45", textColor: "#ef7b45", linkColors: true, order: 30, isBase: true },
  { id: "tecnologia", label: "Tecnología", iconKind: "svg", iconValue: "Tecnología", iconColor: "#e0b341", textColor: "#e0b341", linkColors: true, order: 40, isBase: true },
  { id: "especie",    label: "Especie",    iconKind: "svg", iconValue: "Especie",    iconColor: "#e65e99", textColor: "#e65e99", linkColors: true, order: 50, isBase: true },
  { id: "evento",     label: "Evento",     iconKind: "svg", iconValue: "Evento",     iconColor: "#8ca3b5", textColor: "#8ca3b5", linkColors: true, order: 60, isBase: true },
  { id: "otro",       label: "Otro",       iconKind: "svg", iconValue: "Otro",       iconColor: "#9aa3bd", textColor: "#9aa3bd", linkColors: true, order: 70, isBase: true }
];

const COL = {
  "Línea temporal": "#d9622b"
};

const RELATION_TYPES = [
  { key: "padre", label: "Padre / Madre", group: "Familiares", defaultColor: "#7c6cf0", dash: "", arrow: true },
  { key: "pareja", label: "Pareja", group: "Familiares", defaultColor: "#e05a9a", dash: "", arrow: false },
  { key: "hermano", label: "Hermano/a", group: "Familiares", defaultColor: "#38b89a", dash: "6 4", arrow: false },
  { key: "libre", label: "Vínculo libre", group: "General", defaultColor: "#908cab", dash: "3 4", arrow: false },
  { key: "adoptante", label: "Adoptante de", group: "Familiares", defaultColor: "#9b7df5", dash: "", arrow: true },
  { key: "aliado", label: "Aliado de", group: "Política y sociedad", defaultColor: "#38b89a", dash: "", arrow: false },
  { key: "enemigo", label: "Enemigo de", group: "Política y sociedad", defaultColor: "#e06b62", dash: "6 4", arrow: false },
  { key: "gobierna", label: "Gobierna", group: "Política y sociedad", defaultColor: "#e0b341", dash: "", arrow: true },
  { key: "sirve", label: "Sirve a", group: "Política y sociedad", defaultColor: "#6aa8d8", dash: "", arrow: true },
  { key: "protege", label: "Protege", group: "Política y sociedad", defaultColor: "#4da98e", dash: "3 4", arrow: true },
  { key: "rival", label: "Rival de", group: "Política y sociedad", defaultColor: "#d58a48", dash: "6 4", arrow: false },
  { key: "creado-por", label: "Creado por", group: "Creación y dependencia", defaultColor: "#a78bfa", dash: "", arrow: true },
  { key: "fundo", label: "Fundó", group: "Creación y dependencia", defaultColor: "#d2a84f", dash: "", arrow: true },
  { key: "controla", label: "Controla", group: "Creación y dependencia", defaultColor: "#5b9bd5", dash: "", arrow: true },
  { key: "destruyo", label: "Destruyó", group: "Creación y dependencia", defaultColor: "#dd6c59", dash: "6 4", arrow: true },
  { key: "pertenece", label: "Pertenece a", group: "Creación y dependencia", defaultColor: "#8c91a8", dash: "", arrow: true },
  { key: "originario", label: "Originario de", group: "Creación y dependencia", defaultColor: "#4fb7c5", dash: "", arrow: true }
];

const DEFAULT_REL_COLORS = Object.fromEntries(RELATION_TYPES.map(r => [r.key, r.defaultColor]));
const relMeta = key => RELATION_TYPES.find(r => r.key === key) || RELATION_TYPES[3];

const PATH = {
  Personaje: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/>',
  Lugar: '<path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  Nave: '<path d="M12 3c3 2.5 4.5 6 4.5 10l-2 3h-5l-2-3c0-4 1.5-7.5 4.5-10z"/><circle cx="12" cy="10" r="1.6"/><path d="M7.5 14 5 17.5l3.5-.5M16.5 14l2.5 3.5-3.5-.5M10 19l2 2.5 2-2.5"/>',
  "Facción": '<path d="M12 3l7 3v5.5c0 4.5-3 8-7 9.5-4-1.5-7-5-7-9.5V6z"/>',
  "Tecnología": '<rect x="7" y="7" width="10" height="10" rx="2"/><path d="M10 3v4M14 3v4M10 17v4M14 17v4M3 10h4M3 14h4M17 10h4M17 14h4"/>',
  Especie: '<path d="M7 3c0 6 10 6 10 12s-10 6-10 6M17 3c0 6-10 6-10 12M8.5 8h7M8.5 16h7"/>',
  Evento: '<path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6-5.3-3-5.3 3 1.2-6-4.5-4.1 6-.7z"/>',
  Otro: '<path d="M12 3l9 9-9 9-9-9z"/>',
  Planeta: '<circle cx="12" cy="12" r="7"/><ellipse cx="12" cy="12" rx="11" ry="3.5" transform="rotate(-22 12 12)"/>',
  Estrella: '<path d="M12 2v20M2 12h20M5.6 5.6l12.8 12.8M18.4 5.6 5.6 18.4"/>',
  Galaxia: '<circle cx="12" cy="12" r="2.2"/><path d="M12 5a7 7 0 0 1 7 7c0 2.5-1.5 4.5-3.5 5.5M12 19a7 7 0 0 1-7-7c0-2.5 1.5-4.5 3.5-5.5"/>',
  Luna: '<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>',
  Arma: '<path d="M14.5 3.5 20.5 9.5 9 21H3v-6zM12 6l6 6"/>',
  Reliquia: '<path d="M6 3h12l4 6-10 12L2 9z"/><path d="M2 9h20M12 21 8.5 9 12 3l3.5 6z"/>',
  Corona: '<path d="M3 18h18l-2-10-4.5 4L12 6l-2.5 6L5 8z"/>',
  Libro: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M6 19h13"/>',
  Craneo: '<circle cx="12" cy="10" r="6"/><path d="M9 16v4h6v-4M9.5 10.5h.01M14.5 10.5h.01"/>',
  Rayo: '<path d="M13 2 4 14h7l-1 8 10-12h-7z"/>',
  Ojo: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7z"/><circle cx="12" cy="12" r="3"/>',
  Portal: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><path d="M12 3v4M12 17v4"/>',
  Ciudad: '<path d="M3 21h18M5 21V9l4-2v14M9 21V4h6v17M15 21v-8l4 2v6"/>',
  Bandera: '<path d="M5 21V4h11l-2 4 2 4H5"/>',
  "Línea temporal": '<path d="M3 12h18"/><circle cx="8" cy="12" r="2"/><circle cx="16" cy="12" r="2"/><path d="M8 5v5M16 14v5"/>',
  Carpeta: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/>',
  Trash: '<path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14M10 11v6M14 11v6"/>',
  Link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
  Pin: '<path d="M9 3h6l-1 6 3 3H7l3-3zM12 12v9"/>',
  Texto: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  Imagen: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="8.5" cy="9" r="1.5"/><path d="m21 15-5-5L5 20"/>',
  Galeria: '<rect x="3" y="3" width="13" height="13" rx="2"/><path d="m7 12 3-3 3 3"/><rect x="8" y="8" width="13" height="13" rx="2"/>',
  Cita: '<path d="M4 5h7v7H5v4H3v-6a5 5 0 0 1 1-5zM15 5h7v7h-6v4h-2v-6a5 5 0 0 1 1-5z"/>',
  Tabla: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16M15 4v16"/>',
  Edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  Copy: '<rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  Sparkle: '<path d="m12 3 1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8Z"/>',
  Video: '<rect x="2.5" y="5" width="14" height="14" rx="2"/><path d="m16.5 10 5-3v10l-5-3Z"/>',
  Audio: '<path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/>',
  Model3D: '<path d="M12 2.5 20.5 7.2v9.6L12 21.5 3.5 16.8V7.2Z"/><path d="M12 21.5V12m0 0 8.5-4.8M12 12 3.5 7.2"/>',
  FolderMedia: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/><circle cx="12" cy="13" r="2.2"/>'
};

const ICON_LIBRARY = [
  { key: "Personaje", tags: "persona humano piloto heroe npc" },
  { key: "Lugar", tags: "ubicacion mapa pin sitio mundo" },
  { key: "Nave", tags: "cohete flota crucero caza espacio" },
  { key: "Facción", tags: "escudo imperio casa clan orden" },
  { key: "Tecnología", tags: "chip maquina ia implante cyber" },
  { key: "Especie", tags: "adn alien raza biologia criatura" },
  { key: "Evento", tags: "estrella batalla guerra hito era" },
  { key: "Otro", tags: "rombo nota misc general" },
  { key: "Planeta", tags: "orbe anillos mundo sistema astro" },
  { key: "Estrella", tags: "sol luz supernova energia" },
  { key: "Galaxia", tags: "espiral cosmos nebulosa universo" },
  { key: "Luna", tags: "satelite noche eclipse" },
  { key: "Arma", tags: "espada reliquia filo combate" },
  { key: "Reliquia", tags: "gema artefacto cristal tesoro" },
  { key: "Corona", tags: "rey reina dinastia gobierno" },
  { key: "Libro", tags: "codice lore archivo historia documento" },
  { key: "Craneo", tags: "muerte peligro ruina secta" },
  { key: "Rayo", tags: "energia plasma poder magia" },
  { key: "Ojo", tags: "vision secreto culto vigilancia" },
  { key: "Portal", tags: "salto wormhole puerta dimension" },
  { key: "Ciudad", tags: "metropolis estacion base colonia" },
  { key: "Bandera", tags: "territorio ejercito conquista" }
];

const EMOJI_PRESETS = ["👤","🪐","🚀","🛡️","⚙️","🧬","⚔️","💎","👑","📜","💀","⚡","👁️","🌀","🏙️","🚩","🌟","🛸"];

const icon = (type, size = 16) =>
  `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATH[type] || PATH.Otro}</svg>`;

/* Contraste WCAG y utilidades de color */
function hexToRgb(h) {
  const clean = String(h || "#9aa3bd").replace("#", "");
  const full = clean.length === 3 ? clean.split("").map(c => c + c).join("") : clean;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return [154, 163, 189];
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
function relLum(h) {
  const ch = c => {
    const v = c / 255;
    return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
  };
  const [r, g, b] = hexToRgb(h);
  return 0.2126 * ch(r) + 0.7152 * ch(g) + 0.0722 * ch(b);
}
function contrastRatio(c1, c2) {
  const l1 = relLum(c1);
  const l2 = relLum(c2);
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}
function badgeFg(bgHex) {
  return contrastRatio(bgHex, "#0e0c18") >= contrastRatio(bgHex, "#ffffff") ? "#0e0c18" : "#ffffff";
}
function isValidHex(s) {
  return /^#[0-9a-fA-F]{6}$/.test(String(s || "").trim());
}
function sanitizeCustomSvg(raw) {
  const src = String(raw || "").trim();
  if (!src) return "";
  try {
    const doc = new DOMParser().parseFromString(src, "image/svg+xml");
    const svg = doc.querySelector("svg");
    if (!svg || doc.querySelector("parsererror")) return "";
    svg.querySelectorAll("script,foreignObject,iframe,object,embed,style").forEach(el => el.remove());
    svg.querySelectorAll("*").forEach(el => {
      Array.from(el.attributes).forEach(attr => {
        const name = attr.name.toLowerCase();
        const val = attr.value.toLowerCase();
        if (name.startsWith("on") || val.includes("javascript:") || val.includes("data:")) {
          el.removeAttribute(attr.name);
        }
      });
    });
    svg.setAttribute("width", "100%");
    svg.setAttribute("height", "100%");
    if (!svg.getAttribute("viewBox")) svg.setAttribute("viewBox", "0 0 24 24");
    return svg.outerHTML;
  } catch (e) {
    return "";
  }
}

