#!/usr/bin/env node
/* tools/check-zip-limites.js — Verifica los límites del formato ZIP (tarea T-019).
 *
 * Reutiliza el entorno simulado de tools/check.js (cargarScripts) y entradas sintéticas
 * con "size" simulado (sin reservar 4 GB reales de memoria) para comprobar que:
 *   1. Más de 65.000 entradas abortan con ZIP_LIMIT_EXCEEDED.
 *   2. Un tamaño total simulado de 4,1 GB aborta con ZIP_LIMIT_EXCEEDED.
 *   3. Un ZIP normal sigue generándose válido y legible con ImageStore.peekZip().
 *
 * Uso (desde la raíz del proyecto):
 *   node tools/check-zip-limites.js
 *
 * Solo usa Node (16 o superior). Sin dependencias. Sale con código 1 si hay errores.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { cargarScripts, RAIZ } = require("./check.js");

const MSG_ESPERADO = "El proyecto supera el límite del formato ZIP [65.000 archivos o 4 GB]. Prueba a exportar sin originales o en modo ligero.";
const errores = [];
const ok = (m) => console.log("\u2714 " + m);
const fallo = (m) => { errores.push(m); console.log("\u2716 " + m); };

function leerRutasScripts() {
  const html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
  return [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)]
    .map((m) => m[1])
    .filter((s) => /^js\/.+\.js$/.test(s));
}

function comprobarRechazo(ctx, entries, etiqueta) {
  ctx.__entries = entries;
  try {
    vm.runInContext("ImageStore.buildZip(__entries)", ctx);
    fallo(`${etiqueta}: no lanzó error de límite.`);
  } catch (err) {
    if (err && err.code === "ZIP_LIMIT_EXCEEDED" && err.message === MSG_ESPERADO) {
      ok(`${etiqueta}: abortado con ZIP_LIMIT_EXCEEDED y mensaje esperado.`);
    } else {
      fallo(`${etiqueta}: error inesperado (code=${err?.code}, msg=${err?.message}).`);
    }
  }
}

(async () => {
  console.log("Archivo \u00b7 test de límites ZIP\n");

  const rutas = leerRutasScripts();
  const { ctx, fallos } = cargarScripts(rutas);
  await new Promise((r) => setImmediate(() => setImmediate(r)));
  if (Object.keys(fallos).length) {
    Object.entries(fallos).forEach(([r, m]) => fallo(`Error cargando ${r}: ${m}`));
    process.exit(1);
  }
  ok(`Entorno reutilizado desde tools/check.js (${rutas.length} scripts cargados).`);

  // Caso 1: 65.001 entradas sintéticas (sin datos reales pesados)
  const vacio = new Uint8Array(0);
  const muchas = new Array(65001);
  for (let i = 0; i < 65001; i++) muchas[i] = { name: `f${i}`, data: vacio, crc: 0, size: 0 };
  comprobarRechazo(ctx, muchas, "65.001 entradas");

  // Caso 2: tamaño total simulado de 4,1 GB sin reservar memoria real
  const dummyBlob = new Blob([]);
  const enormes = [
    { name: "parte-1.bin", blob: dummyBlob, crc: 0, size: 2100000000 },
    { name: "parte-2.bin", blob: dummyBlob, crc: 0, size: 2000000000 }
  ];
  comprobarRechazo(ctx, enormes, "Tamaño simulado de 4,1 GB");

  // Caso 3: ZIP normal válido y legible con ImageStore.peekZip()
  const enc = new TextEncoder();
  const datos = enc.encode(JSON.stringify({ entries: [{ id: "z1", name: "Prueba ZIP", typeId: "otro", type: "Otro", body: "", rels: [], contentBlocks: [] }] }));
  ctx.__normalEntries = [{ name: "datos.json", data: datos }];
  const zipBlob = vm.runInContext("ImageStore.buildZip(__normalEntries)", ctx);
  ctx.__zipBlob = zipBlob;
  const peek = await vm.runInContext("ImageStore.peekZip(__zipBlob)", ctx);
  if (!peek || peek.normalized?.entries?.length !== 1 || peek.normalized.entries[0].id !== "z1") {
    fallo("El ZIP normal no se pudo leer de vuelta con ImageStore.peekZip().");
  } else {
    ok(`ZIP normal válido y legible (${zipBlob.size} bytes, 1 ficha).`);
  }

  console.log("\n" + (errores.length ? `RESULTADO: ${errores.length} error(es).` : "RESULTADO: límites ZIP verificados."));
  process.exit(errores.length ? 1 : 0);
})().catch((err) => {
  console.error("\u2716 Error en check-zip-limites.js:", err);
  process.exit(1);
});
