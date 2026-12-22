#!/usr/bin/env node
/* tools/sync-bundles.js — Comprueba o regenera espejos JS de perfiles (tarea T-003).
 *
 * Fuente única de verdad en disco:
 *   - profiles/index.json -> espejo profiles/index.js
 *   - profiles/<id>/profile.json + data/*.json -> espejo profiles/<id>/bundle.js
 *
 * Uso (desde la raíz del proyecto):
 *   node tools/sync-bundles.js --check   solo comprueba si algún espejo está desfasado o falta (sale con 1)
 *   node tools/sync-bundles.js           regenera los espejos JS desde los JSON (nunca modifica JSON)
 *
 * Reutiliza el entorno simulado de tools/check.js para ensamblar los perfiles con la misma lógica
 * exacta de ProfileStore.assembleProfileData(). Sin dependencias.
 */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const { cargarScripts, RAIZ } = require("./check.js");

const CHECK_ONLY = process.argv.includes("--check");
const PROFILES_DIR = path.join(RAIZ, "profiles");

function leerRutasScripts() {
  const html = fs.readFileSync(path.join(RAIZ, "index.html"), "utf8");
  return [...html.matchAll(/<script\b[^>]*\bsrc="([^"]+)"[^>]*>/g)]
    .map((m) => m[1])
    .filter((s) => /^js\/.+\.js$/.test(s));
}

function formatIndexJs(indexObj) {
  return (
    "/* Índice de perfiles públicos para apertura local sin servidor [file://] */\n" +
    `window.__ARCHIVO_REGISTER_PROFILES_INDEX__ && window.__ARCHIVO_REGISTER_PROFILES_INDEX__(${JSON.stringify(indexObj)});\n`
  );
}

function formatBundleJs(profileId, manifest, dbObj) {
  const payload = { profile: manifest, db: dbObj };
  return (
    "/* Espejo autogenerado para apertura local sin servidor [file://] — Sincronizado con data/*.json */\n" +
    `window.__ARCHIVO_REGISTER_PROFILE_BUNDLE__ && window.__ARCHIVO_REGISTER_PROFILE_BUNDLE__(${JSON.stringify(profileId)}, ${JSON.stringify(payload)});\n`
  );
}

function parseRegisteredPayload(text, marker) {
  if (typeof text !== "string" || !text.trim()) return null;
  const idx = text.indexOf(marker);
  if (idx === -1) return null;
  const end = text.lastIndexOf(");");
  if (end === -1 || end <= idx) return null;
  const inner = text.slice(idx + marker.length, end).trim();
  const payloadStr = marker.includes("BUNDLE")
    ? inner.slice(inner.indexOf(",") + 1).trim()
    : inner;
  try {
    return JSON.parse(payloadStr);
  } catch (e) {
    return null;
  }
}

function leerJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

(async () => {
  console.log(`Archivo · espejos de perfiles (${CHECK_ONLY ? "comprobación" : "sincronización JSON → JS"})\n`);
  let desfasados = 0;
  let actualizados = 0;

  // 1. Índice profiles/index.json -> profiles/index.js
  const idxJsonPath = path.join(PROFILES_DIR, "index.json");
  const idxJsPath = path.join(PROFILES_DIR, "index.js");
  if (fs.existsSync(idxJsonPath)) {
    const idxObj = leerJson(idxJsonPath);
    const actualIdx = fs.existsSync(idxJsPath)
      ? parseRegisteredPayload(fs.readFileSync(idxJsPath, "utf8"), "__ARCHIVO_REGISTER_PROFILES_INDEX__(")
      : null;
    const okIdx = actualIdx !== null && JSON.stringify(actualIdx) === JSON.stringify(idxObj);
    if (okIdx) {
      console.log("\u2714 profiles/index.js sincronizado con profiles/index.json.");
    } else if (CHECK_ONLY) {
      desfasados++;
      console.log(`\u2716 profiles/index.js ${fs.existsSync(idxJsPath) ? "está desfasado" : "falta"} respecto a profiles/index.json.`);
    } else {
      fs.writeFileSync(idxJsPath, formatIndexJs(idxObj), "utf8");
      actualizados++;
      console.log("\u2714 profiles/index.js regenerado desde profiles/index.json.");
    }
  }

  // 2. Perfiles profiles/<id>/profile.json + data/*.json -> bundle.js
  const { ctx, fallos } = cargarScripts(leerRutasScripts());
  await new Promise((r) => setImmediate(() => setImmediate(r)));
  if (Object.keys(fallos).length) {
    console.error("\u2716 Error cargando módulos:", fallos);
    process.exit(1);
  }

  const subdirs = fs.readdirSync(PROFILES_DIR, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith("."))
    .map((d) => d.name)
    .sort();

  for (const id of subdirs) {
    const pDir = path.join(PROFILES_DIR, id);
    const manifestPath = path.join(pDir, "profile.json");
    if (!fs.existsSync(manifestPath)) continue;

    const manifest = leerJson(manifestPath);
    const filesDef = manifest.files || {};
    const relPaths = [
      filesDef.meta || "data/meta.json",
      filesDef.timelines || "data/timelines.json",
      filesDef.tree || "data/tree.json",
      filesDef.maps || "data/maps.json",
      ...(Array.isArray(filesDef.entries) ? filesDef.entries.map((s) => (typeof s === "string" ? s : s && s.file)).filter(Boolean) : [])
    ];

    const jsonEntries = [];
    for (const rel of relPaths) {
      const full = path.join(pDir, rel);
      if (fs.existsSync(full)) {
        jsonEntries.push([rel, leerJson(full)]);
      }
    }

    ctx.__m = manifest;
    ctx.__j = jsonEntries;
    const assembled = vm.runInContext("ProfileStore.assembleProfileData(__m, new Map(__j))", ctx);
    if (!assembled) {
      desfasados++;
      console.log(`\u2716 profiles/${id}: no se pudo ensamblar profile.json + data/*.json.`);
      continue;
    }

    const dbObj = { ...assembled, updatedAt: Number(manifest.updatedAt) || 0 };
    const expectedPayload = { profile: manifest, db: dbObj };
    const bundlePath = path.join(pDir, "bundle.js");
    const actualPayload = fs.existsSync(bundlePath)
      ? parseRegisteredPayload(fs.readFileSync(bundlePath, "utf8"), "__ARCHIVO_REGISTER_PROFILE_BUNDLE__(")
      : null;

    const same = actualPayload !== null && JSON.stringify(actualPayload) === JSON.stringify(expectedPayload);
    if (same) {
      console.log(`\u2714 profiles/${id}/bundle.js sincronizado con data/*.json.`);
    } else if (CHECK_ONLY) {
      desfasados++;
      console.log(`\u2716 profiles/${id}/bundle.js ${fs.existsSync(bundlePath) ? "está desfasado" : "falta"} respecto a data/*.json.`);
    } else {
      fs.writeFileSync(bundlePath, formatBundleJs(id, manifest, dbObj), "utf8");
      actualizados++;
      console.log(`\u2714 profiles/${id}/bundle.js regenerado desde data/*.json.`);
    }
  }

  console.log("");
  if (CHECK_ONLY) {
    console.log(desfasados ? `RESULTADO: ${desfasados} espejo(s) desfasado(s). Ejecuta: node tools/sync-bundles.js` : "RESULTADO: todos los espejos sincronizados.");
    process.exit(desfasados ? 1 : 0);
  } else {
    console.log(`RESULTADO: ${actualizados} espejo(s) regenerado(s).`);
    process.exit(0);
  }
})().catch((err) => {
  console.error("\u2716 Error en sync-bundles.js:", err);
  process.exit(1);
});
