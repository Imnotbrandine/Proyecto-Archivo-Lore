#!/usr/bin/env node
/* tools/check-migracion.js — Prueba automática de migración de respaldos v.1.9 (tarea T-007).
 *
 * Reutiliza el entorno simulado de tools/check.js (cargarScripts) y un almacén IndexedDB
 * en memoria para comprobar que normalizeDB() + ImageStore.migrateLegacy() migran todas
 * las imágenes base64 (data:image/...) a referencias img:<hash> sin pérdida de datos.
 *
 * Uso (desde la raíz del proyecto):
 *   node tools/check-migracion.js
 *
 * Solo usa Node (16 o superior). Sin dependencias. Sale con código 1 si hay errores.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { cargarScripts, RAIZ } = require("./check.js");

const FIXTURE_PATH = path.join(RAIZ, "tools", "fixtures", "proyecto-v1.9.json");
const errores = [];
const ok = (m) => console.log("\u2714 " + m);
const fallo = (m) => { errores.push(m); console.log("\u2716 " + m); };

function leerRutasScripts() {
  const html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
  return [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)]
    .map((m) => m[1])
    .filter((s) => /^js\/.+\.js$/.test(s));
}

function crearFakeIdb(storeMap) {
  return {
    objectStoreNames: { contains: (name) => name === "images" },
    transaction(storeName) {
      if (storeName !== "images") throw new Error("Almacén inesperado: " + storeName);
      const tx = {
        error: null,
        oncomplete: null,
        onerror: null,
        objectStore() {
          return {
            get(id) {
              const req = { result: storeMap.get(id) || null, onsuccess: null, onerror: null };
              queueMicrotask(() => req.onsuccess && req.onsuccess());
              return req;
            },
            put(record) {
              storeMap.set(record.id, record);
              queueMicrotask(() => tx.oncomplete && tx.oncomplete());
              return {};
            }
          };
        }
      };
      return tx;
    }
  };
}

function instalarMocksImagen(ctx, storeMap) {
  ctx.__fakeIdb = crearFakeIdb(storeMap);
  ctx.setTimeout = setTimeout;
  ctx.clearTimeout = clearTimeout;
  ctx.createImageBitmap = async () => ({ width: 1, height: 1, close() {} });
  ctx.OffscreenCanvas = function OffscreenCanvas() {
    this.getContext = () => ({ clearRect() {}, drawImage() {} });
    this.convertToBlob = async (opts) => new Blob([new Uint8Array([82, 73, 70, 70])], { type: (opts && opts.type) || "image/webp" });
  };
  vm.runInContext('storageMode = "idb"; idbHandle = __fakeIdb;', ctx);
}

function contarDataImages(obj) {
  const txt = JSON.stringify(obj);
  const matches = txt.match(/data:image\//gi);
  return matches ? matches.length : 0;
}

let finalizado = false;
process.on("exit", (code) => {
  if (!finalizado && code === 0) {
    console.error("\u2716 El test de migración terminó antes de completar todas las comprobaciones (promesa pendiente).");
    process.exitCode = 1;
  }
});

(async () => {
  console.log("Archivo \u00b7 test de migración v.1.9\n");

  const fixture = JSON.parse(fs.readFileSync(FIXTURE_PATH, "utf8"));
  const inicialesDataImg = contarDataImages(fixture);
  if (inicialesDataImg !== 5) {
    fallo(`El fixture debería tener 5 referencias data:image/, pero tiene ${inicialesDataImg}.`);
  } else {
    ok(`Fixture cargado: ${inicialesDataImg} referencias data:image/ en 5 campos distintos.`);
  }

  const rutas = leerRutasScripts();
  const { ctx, fallos } = cargarScripts(rutas);
  const fallosCarga = Object.keys(fallos);
  if (fallosCarga.length) {
    fallosCarga.forEach((r) => fallo(`Error cargando ${r}: ${fallos[r]}`));
    process.exit(1);
  }
  ok(`Entorno reutilizado desde tools/check.js (${rutas.length} scripts cargados).`);

  const storeMap = new Map();
  await new Promise((r) => setImmediate(() => setImmediate(r)));
  instalarMocksImagen(ctx, storeMap);

  ctx.__rawFixture = fixture;
  const normalized = vm.runInContext("normalizeDB(__rawFixture)", ctx);

  // Comprobaciones de normalización estructural v.1.9 -> actual
  if (normalized.entries.length !== 2) fallo(`Se esperaban 2 fichas tras normalizeDB, hay ${normalized.entries.length}.`);
  else ok("Fichas conservadas tras normalizeDB (2/2).");

  const lyra = normalized.entries.find((e) => e.id === "v19_char_1");
  if (!lyra || lyra.typeId !== "personaje") fallo("Falta migración de type='Personaje' -> typeId='personaje'.");
  else ok("Migración de type heredado -> typeId='personaje' correcta.");

  const ev = normalized.timelines?.[0]?.events?.[0];
  if (!ev || ev.card !== "v19_loc_1") fallo(`Alias entryId -> card falló en evento de cronología (card=${ev?.card}).`);
  else ok("Alias heredado entryId -> card en evento de cronología correcto.");

  const boards = normalized.tree?.boards || [];
  if (boards.length !== 1 || boards[0].nodes?.length !== 2 || boards[0].edges?.length !== 1) {
    fallo("Migración del árbol heredado (nodes/edges -> boards) incompleta.");
  } else {
    ok("Migración del árbol heredado (nodes/edges -> boards) correcta.");
  }

  // Migración de imágenes base64 -> img:<hash>
  ctx.__migratedDB = normalized;
  const stats = await vm.runInContext("ImageStore.migrateLegacy(__migratedDB)", ctx);
  if (stats.failed !== 0 || stats.converted !== 5) {
    fallo(`ImageStore.migrateLegacy devolvió converted=${stats.converted}, failed=${stats.failed} (esperado 5, 0).`);
  } else {
    ok(`ImageStore.migrateLegacy convirtió ${stats.converted} referencias sin fallos.`);
  }

  const restantes = contarDataImages(normalized);
  if (restantes !== 0) {
    fallo(`Quedan ${restantes} cadena(s) data:image/ tras la migración.`);
  } else {
    ok("0 cadenas data:image/ restantes tras la migración.");
  }

  // Verificar formato img:<hash> en los 5 campos y deduplicación (2 imágenes únicas)
  const refs = [
    lyra.img,
    lyra.contentBlocks[0].src,
    lyra.contentBlocks[1].images[0].src,
    ev.img,
    normalized.maps.items[0].bgImg
  ];
  const badRefs = refs.filter((r) => !/^img:[0-9a-f]+$/i.test(String(r)));
  if (badRefs.length) fallo(`Referencias inválidas tras migrar: ${badRefs.join(", ")}`);
  else ok("Los 5 campos apuntan a referencias img:<hash> válidas.");

  if (storeMap.size !== 2) {
    fallo(`Deduplicación esperada: 2 registros únicos en IndexedDB simulado, hay ${storeMap.size}.`);
  } else {
    ok("Deduplicación por hash verificada (5 usos -> 2 registros únicos).");
  }

  if (badRefs.length || refs[0] !== refs[1] || refs[0] !== refs[3] || refs[2] !== refs[4] || refs[0] === refs[2]) {
    fallo("Las referencias deduplicadas no coinciden entre copias idénticas/distintas.");
  } else {
    ok("Referencias idénticas comparten el mismo img:<hash>.");
  }

  // Re-normalizar no debe alterar ni perder las referencias img:<hash>
  const renorm = vm.runInContext("normalizeDB(__migratedDB)", ctx);
  if (renorm.entries[0].img !== refs[0] || renorm.maps.items[0].bgImg !== refs[4] || contarDataImages(renorm) !== 0) {
    fallo("normalizeDB() posterior alteró o perdió referencias img:<hash>.");
  } else {
    ok("Re-normalización posterior conserva intactas todas las referencias img:<hash>.");
  }

  finalizado = true;
  console.log("\n" + (errores.length ? `RESULTADO: ${errores.length} error(es).` : "RESULTADO: migración verificada."));
  process.exit(errores.length ? 1 : 0);
})().catch((err) => {
  console.error("\u2716 Error inesperado en check-migracion.js:", err);
  process.exit(1);
});
