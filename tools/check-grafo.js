#!/usr/bin/env node
/* tools/check-grafo.js — Verifica enlaces de bloques de texto en el grafo (tarea T-018).
 *
 * Reutiliza el entorno simulado de tools/check.js (cargarScripts) para ejecutar el código
 * real de buildNetGraphModel() y getEntryLinkSections().
 *
 * Uso (desde la raíz del proyecto):
 *   node tools/check-grafo.js
 *
 * Solo usa Node (16 o superior). Sin dependencias. Sale con código 1 si hay errores.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { cargarScripts, RAIZ } = require("./check.js");

const errores = [];
const ok = (m) => console.log("\u2714 " + m);
const fallo = (m) => { errores.push(m); console.log("\u2716 " + m); };

function leerRutasScripts() {
  const html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
  return [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)]
    .map((m) => m[1])
    .filter((s) => /^js\/.+\.js$/.test(s));
}

function decodificarHtmlBasico(html) {
  return String(html || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&amp;/gi, "&");
}

function instalarStubTemplate(ctx) {
  const origCreate = ctx.document.createElement.bind(ctx.document);
  ctx.document.createElement = (tag) => {
    if (String(tag).toLowerCase() === "template") {
      let raw = "";
      return {
        get innerHTML() { return raw; },
        set innerHTML(v) { raw = String(v || ""); },
        get content() { return { textContent: decodificarHtmlBasico(raw) }; }
      };
    }
    return origCreate(tag);
  };
}

function cargarModeloPerfilDefault(ctx) {
  const pDir = path.join(RAIZ, "profiles", "default");
  const manifest = JSON.parse(fs.readFileSync(path.join(pDir, "profile.json"), "utf8"));
  const rels = [
    manifest.files.meta || "data/meta.json",
    manifest.files.timelines || "data/timelines.json",
    manifest.files.tree || "data/tree.json",
    manifest.files.maps || "data/maps.json",
    ...(manifest.files.entries || []).map((s) => (typeof s === "string" ? s : s.file)).filter(Boolean)
  ];
  const entries = rels.map((rel) => [rel, JSON.parse(fs.readFileSync(path.join(pDir, rel), "utf8"))]);
  ctx.__defM = manifest;
  ctx.__defJ = entries;
  return vm.runInContext("db = ProfileStore.assembleProfileData(__defM, new Map(__defJ)); buildNetGraphModel();", ctx);
}

(async () => {
  console.log("Archivo \u00b7 test de grafo y enlaces en bloques de texto\n");

  const rutas = leerRutasScripts();
  const { ctx, fallos } = cargarScripts(rutas);
  await new Promise((r) => setImmediate(() => setImmediate(r)));
  if (Object.keys(fallos).length) {
    Object.entries(fallos).forEach(([r, m]) => fallo(`Error cargando ${r}: ${m}`));
    process.exit(1);
  }
  instalarStubTemplate(ctx);
  ok(`Entorno reutilizado desde tools/check.js (${rutas.length} scripts cargados).`);

  // Caso 1: ficha A enlaza a B SOLO desde bloque de texto; C sin enlaces; D enlaza a E desde body y bloque (dedup)
  ctx.__casoGrafo = {
    entries: [
      {
        id: "a", name: "Ficha Alfa", typeId: "otro", type: "Otro", body: "", rels: [],
        contentBlocks: [{ id: "b1", type: "text", title: "", text: "<p>Referencia a [[Ficha Beta]].</p>" }]
      },
      { id: "b", name: "Ficha Beta", typeId: "otro", type: "Otro", body: "", rels: [], contentBlocks: [] },
      { id: "c", name: "Ficha Gamma", typeId: "otro", type: "Otro", body: "Texto sin menciones.", rels: [], contentBlocks: [] },
      {
        id: "d", name: "Ficha Delta", typeId: "otro", type: "Otro", body: "Menciona a Ficha Épsilon.", rels: [],
        contentBlocks: [{ id: "b2", type: "text", title: "", text: "<p>También [[Ficha Épsilon]].</p>" }]
      },
      { id: "e", name: "Ficha Épsilon", typeId: "otro", type: "Otro", body: "", rels: [], contentBlocks: [] }
    ],
    folders: [],
    timelines: [],
    tree: { boards: [], activeBoardId: "", nodes: [], edges: [] },
    maps: { items: [], activeMapId: "" },
    settings: { showAutoMentions: true }
  };

  const model = vm.runInContext("db = normalizeDB(__casoGrafo); buildNetGraphModel();", ctx);
  const edges = model.edges || [];

  const ab = edges.filter((ed) => ed.key === "a|b");
  if (ab.length !== 1) fallo(`Se esperaba exactamente 1 arista a|b desde bloque de texto, hay ${ab.length}.`);
  else if (!ab[0].hasExplicit) fallo("La arista a|b debería tener hasExplicit = true.");
  else ok("Enlace explícito [[Ficha Beta]] solo en bloque de texto genera arista a|b (hasExplicit=true).");

  const cEdges = edges.filter((ed) => ed.a.id === "c" || ed.b.id === "c");
  if (cEdges.length !== 0) fallo(`Ficha Gamma (sin enlaces) no debería generar aristas, tiene ${cEdges.length}.`);
  else ok("Ficha Gamma sin enlaces no genera aristas.");

  const de = edges.filter((ed) => ed.key === "d|e");
  if (de.length !== 1) fallo(`Se esperaba 1 arista deduplicada d|e (body + bloque), hay ${de.length}.`);
  else if (!de[0].hasExplicit || !de[0].hasAuto) fallo(`d|e debería conservar hasAuto=true y hasExplicit=true (auto=${de[0].hasAuto}, explicit=${de[0].hasExplicit}).`);
  else ok("Deduplicación correcta en d|e (1 sola arista con hasAuto=true y hasExplicit=true).");

  // Caso 2: mención automática en título de bloque de texto
  ctx.__casoTitulo = {
    entries: [
      {
        id: "x", name: "Nave Aurora", typeId: "nave", type: "Nave", body: "", rels: [],
        contentBlocks: [{ id: "bx", type: "text", title: "Bitácora de Planeta Helion", text: "<p>Sin más.</p>" }]
      },
      { id: "y", name: "Planeta Helion", typeId: "lugar", type: "Lugar", body: "", rels: [], contentBlocks: [] }
    ],
    folders: [], timelines: [], tree: { boards: [], activeBoardId: "", nodes: [], edges: [] }, maps: { items: [], activeMapId: "" }
  };
  const mTit = vm.runInContext("db = normalizeDB(__casoTitulo); buildNetGraphModel();", ctx);
  const xy = (mTit.edges || []).filter((ed) => ed.key === "x|y");
  if (xy.length !== 1 || !xy[0].hasAuto) fallo("Mención automática en título de bloque de texto no generó arista x|y con hasAuto=true.");
  else ok("Mención automática en título de bloque de texto genera arista x|y (hasAuto=true).");

  // Informativo: recuento de aristas en perfil de muestra profiles/default/
  const defModel = cargarModeloPerfilDefault(ctx);
  console.log(`ℹ Perfil de muestra (profiles/default): ${defModel.nodes.length} nodo(s), ${defModel.edges.length} arista(s) [${defModel.edges.map((ed) => ed.key).sort().join(", ")}].`);

  console.log("\n" + (errores.length ? `RESULTADO: ${errores.length} error(es).` : "RESULTADO: grafo verificado."));
  process.exit(errores.length ? 1 : 0);
})().catch((err) => {
  console.error("\u2716 Error en check-grafo.js:", err);
  process.exit(1);
});
