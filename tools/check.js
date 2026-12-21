#!/usr/bin/env node
/* tools/check.js — Verificación automática de Archivo (tarea T-002).
 *
 * Uso (desde la raíz del proyecto):
 *   node tools/check.js          comprobaciones habituales antes de entregar
 *   node tools/check.js --deps   además, mide qué scripts necesita cada módulo al cargar
 *   node tools/check.js --verbose   muestra también los mensajes de consola de la app simulada
 *
 * Solo usa Node (16 o superior). Sin dependencias. Sale con código 1 si hay errores.
 * Límite: el arranque se simula con un DOM falso; no prueba WebGL, la interfaz ni el rendimiento.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");

const RAIZ = path.resolve(__dirname, "..");
const ARGS = new Set(process.argv.slice(2));
// Globales que deben existir tras cargar todos los scripts (añadir aquí los nuevos módulos).
const GLOBALES_ESPERADOS = ["emptyDB", "normalizeDB", "ImageStore", "MediaStore", "ProfileStore"];

const resultado = { errores: [], avisos: [] };
const ok = (m) => console.log("\u2714 " + m);
const fallo = (m) => { resultado.errores.push(m); console.log("\u2716 " + m); };
const aviso = (m) => { resultado.avisos.push(m); console.log("\u26A0 " + m); };
const leer = (rel) => fs.readFileSync(path.join(RAIZ, rel), "utf8");
const asincronos = [];
process.on("unhandledRejection", (e) => asincronos.push(String((e && e.message) || e)));

/* ---------- utilidades ---------- */
// Sustituye comentarios por espacios para no alterar los números de línea.
function sinComentarios(src) {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
    .replace(/(^|[^:"'`\\])\/\/.*$/gm, "$1");
}
function ubicacion(e) {
  const m = /([\w.\-]+\.js):(\d+)/.exec(String((e && e.stack) || ""));
  return m ? ` (${m[1]}, línea ${m[2]})` : "";
}

/* ---------- 1. index.html ---------- */
function comprobarIndex() {
  const html = leer("index.html");
  const lista = [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)].map((m) => m[1]);
  if (/<script\b[^>]*type=["']module["']/i.test(html)) fallo('index.html: prohibido type="module" (scripts clásicos únicamente).');
  const externos = [...html.matchAll(/\b(?:src|href)=["'](https?:\/\/[^"']+)/gi)].map((m) => m[1]);
  externos.forEach((u) => fallo("index.html: recurso externo no permitido: " + u));
  const rutas = lista.filter((s) => /^js\/.+\.js$/.test(s));
  let faltan = 0;
  rutas.forEach((r) => { if (!fs.existsSync(path.join(RAIZ, r))) { fallo("index.html carga un script que no existe: " + r); faltan++; } });
  const enDisco = fs.readdirSync(path.join(RAIZ, "js")).filter((f) => f.endsWith(".js")).map((f) => "js/" + f);
  enDisco.filter((f) => !rutas.includes(f)).forEach((f) => aviso(f + " existe pero no se carga en index.html."));
  if (!faltan && !externos.length) ok(`index.html: ${rutas.length} scripts clásicos, sin recursos externos.`);
  return rutas.filter((r) => fs.existsSync(path.join(RAIZ, r)));
}

/* ---------- 2. sintaxis ---------- */
function comprobarSintaxis(rutas) {
  let malos = 0;
  rutas.forEach((r) => {
    try { new vm.Script(leer(r), { filename: r }); }
    catch (e) { malos++; fallo(`Sintaxis en ${r}: ${e.message}${ubicacion(e)}`); }
  });
  if (!malos) ok(`Sintaxis: ${rutas.length} archivos correctos.`);
}

/* ---------- 3. declaraciones globales duplicadas ---------- */
// Solo declaraciones en columna 0. "const vec2 POS" (shaders GLSL) no encaja porque tras el nombre no hay "=".
const RE_DECL = /^(?:(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)\s*\(|(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*(?:=|;|,|$)|class\s+([A-Za-z_$][\w$]*)\b)/gm;
function comprobarDuplicados(rutas) {
  const vistos = new Map();
  let n = 0;
  rutas.forEach((r) => {
    const propios = new Set();
    for (const m of sinComentarios(leer(r)).matchAll(RE_DECL)) {
      const nombre = m[1] || m[2] || m[3];
      if (propios.has(nombre)) { aviso(`${nombre} se declara dos veces en ${r}.`); continue; }
      propios.add(nombre);
      if (vistos.has(nombre)) { n++; fallo(`Declaración global duplicada: ${nombre} en ${vistos.get(nombre)} y ${r}.`); }
      else vistos.set(nombre, r);
    }
  });
  if (!n) ok(`Duplicados: ninguno (${vistos.size} nombres globales revisados).`);
}

/* ---------- 4. código prohibido ---------- */
function comprobarProhibidos(rutas) {
  let n = 0;
  rutas.forEach((r) => {
    if (/(?<![\w$.])prompt\s*\(|window\.prompt\s*\(/.test(sinComentarios(leer(r)))) { n++; fallo(`Prohibido prompt() en ${r} (no funciona en Electron).`); }
  });
  if (!n) ok("prompt(): ninguno.");
}

/* ---------- 5. arranque simulado ---------- */
function proxyAny() {
  return new Proxy(function () {}, {
    get: (t, k) => (k === Symbol.toPrimitive ? () => "" : k === "length" ? 0 : k === "then" ? undefined : k === Symbol.iterator ? function* () {} : proxyAny()),
    set: () => true, apply: () => proxyAny(), construct: () => proxyAny(),
  });
}
function crearEntorno() {
  const win = {};
  const doc = { querySelector: () => proxyAny(), querySelectorAll: () => [], getElementById: () => proxyAny(), createElement: () => proxyAny(), createElementNS: () => proxyAny(),
    addEventListener() {}, removeEventListener() {}, body: proxyAny(), documentElement: proxyAny(), head: proxyAny(), activeElement: null, readyState: "complete" };
  const silencio = { log() {}, info() {}, debug() {}, warn() {}, error() {} };
  const ctx = {
    window: win, document: doc, console: ARGS.has("--verbose") ? console : silencio,
    setTimeout: () => 0, clearTimeout() {}, setInterval: () => 0, clearInterval() {}, requestAnimationFrame: () => 0, cancelAnimationFrame() {}, queueMicrotask,
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} }, navigator: { storage: {}, userAgent: "check.js" }, crypto: require("crypto").webcrypto,
    performance: { now: () => 0 }, location: { href: "file:///index.html", protocol: "file:", host: "", hostname: "", pathname: "/index.html", search: "", hash: "", origin: "null" }, history: { pushState() {}, replaceState() {} }, fetch: () => Promise.reject(new Error("sin red (simulado)")),
    Blob, TextEncoder, TextDecoder, URL, URLSearchParams, Response, Promise, atob, btoa, structuredClone, AbortController,
    Node: { ELEMENT_NODE: 1, TEXT_NODE: 3 },
    ResizeObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    IntersectionObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    MutationObserver: function () { this.observe = () => {}; this.disconnect = () => {}; },
    getComputedStyle: () => proxyAny(), addEventListener() {}, removeEventListener() {}, confirm: () => true, alert() {},
    matchMedia: () => ({ matches: false, addEventListener() {} }), innerWidth: 1400, innerHeight: 900,
    Event: function () {}, CustomEvent: function () {}, Image: function () {}, FileReader: function () {}, DOMParser: function () { this.parseFromString = () => proxyAny(); },
  };
  Object.assign(win, ctx); ctx.window = win; ctx.self = win; ctx.globalThis = ctx; win.document = doc;
  vm.createContext(ctx);
  return { ctx, win };
}
// Carga los scripts en orden. Devuelve { ctx, fallos: { archivo: mensaje } }.
function cargarScripts(rutas, omitir = new Set()) {
  const { ctx, win } = crearEntorno();
  const fallos = {};
  rutas.forEach((r) => {
    if (omitir.has(r)) return;
    try { vm.runInContext(leer(r), ctx, { filename: r }); }
    catch (e) { fallos[r] = `${e.name}: ${e.message}${ubicacion(e)}`; }
    for (const k of Object.keys(win)) if (!(k in ctx)) ctx[k] = win[k]; // window.X -> global X, como en el navegador
  });
  return { ctx, fallos };
}
const esperar = () => new Promise((r) => setImmediate(() => setImmediate(r)));

async function comprobarArranque(rutas) {
  asincronos.length = 0;
  const { ctx, fallos } = cargarScripts(rutas);
  await esperar();
  const malos = Object.keys(fallos);
  malos.forEach((r) => fallo(`Arranque simulado: ${r} falla al cargar: ${fallos[r]}`));
  if (malos.length) return;
  ok(`Arranque simulado: los ${rutas.length} scripts cargan en el orden de index.html.`);
  const sin = GLOBALES_ESPERADOS.filter((g) => vm.runInContext(`typeof ${g}`, ctx) === "undefined");
  sin.forEach((g) => fallo(`Falta el global esperado: ${g}.`));
  if (!sin.length) ok(`Globales esperados presentes: ${GLOBALES_ESPERADOS.join(", ")}.`);
  try { vm.runInContext("normalizeDB(emptyDB())", ctx); ok("normalizeDB(emptyDB()) funciona."); }
  catch (e) { fallo(`normalizeDB(emptyDB()) lanza una excepción: ${e.message}${ubicacion(e)}`); }
  if (asincronos.length) aviso(`${asincronos.length} error(es) asíncronos durante el arranque simulado (p. ej. «${asincronos[0]}»); pueden ser propios del entorno simulado.`);
}

/* ---------- opcional: dependencias reales al cargar ---------- */
async function medirDependencias(rutas) {
  console.log("\nDependencias al cargar (se omite cada script y se ve cuáles dejan de cargar):");
  const base = cargarScripts(rutas).fallos;
  if (Object.keys(base).length) { console.log("  No se puede medir: el arranque base ya falla."); return; }
  const necesita = {};
  for (const x of rutas) {
    const { fallos } = cargarScripts(rutas, new Set([x]));
    await esperar();
    Object.keys(fallos).forEach((f) => (necesita[f] = necesita[f] || []).push(x.replace("js/", "")));
  }
  rutas.forEach((r) => console.log("  " + r.replace("js/", "").padEnd(20) + (necesita[r] ? necesita[r].join(", ") : "nada")));
  console.log("  (Mínimo: un script que toque el DOM real al arrancar tendría más dependencias.)");
}

/* ---------- principal ---------- */
async function main() {
  console.log("Archivo \u00b7 verificación automática\n");
  const rutas = comprobarIndex();
  comprobarSintaxis(rutas);
  comprobarDuplicados(rutas);
  comprobarProhibidos(rutas);
  await comprobarArranque(rutas);
  if (ARGS.has("--deps")) await medirDependencias(rutas);
  const e = resultado.errores.length, a = resultado.avisos.length;
  console.log("\n" + (e ? `RESULTADO: ${e} error(es), ${a} aviso(s). NO ENTREGAR.` : `RESULTADO: todo correcto${a ? ` (${a} aviso(s))` : ""}.`));
  process.exit(e ? 1 : 0);
}

if (require.main === module) {
  main();
}

module.exports = { crearEntorno, cargarScripts, comprobarIndex, RAIZ };
