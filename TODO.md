# TODO.md — Lista viva de mejoras y tareas

> **Reglas de este archivo:**
>
> * Los agentes de IA **no inventan tareas ni cambian prioridades** por iniciativa propia; solo el usuario decide.
>
> * Las prioridades iniciales son una propuesta y el usuario puede reorganizarlas en cualquier momento.
>
> * Al completar una tarea, se marca `[x]` y se mueve a la sección **Hecho** indicando fecha, versión y agente [`AAAA-MM-DD · v.X.Y · agente`].
>
> * Al empezar una tarea, se mueve a **En curso** indicando agente y fecha. Las tareas nuevas las añade solo el usuario [o el agente a petición suya].

## Prioridad alta

*(Vacío)*

## Prioridad media

* [ ] **T-001 · Dividir archivos y funciones gigantes**

  * **Descripción:** `js/maps.js` tiene ~3.800 líneas y 87 funciones; `js/entries.js` tiene ~1.400 líneas con solo 16 funciones, es decir, funciones enormes, haciendo cada cambio más caro y arriesgado.

  * **Módulos afectados:** `js/maps.js`, `js/entries.js`, `index.html` (orden de carga), `README.md`, `AGENTS.md`.

  * **Criterios de aceptación:** (1) dividir `maps.js` en módulos más pequeños (editor, capa HUD, inspector y utilidades) sin cambiar el comportamiento ni los nombres públicos usados desde otros archivos; (2) trocear las funciones más largas de `entries.js` en funciones de menos de ~80 líneas; (3) actualizar el orden de scripts y la tabla de módulos del `README.md` y de `AGENTS.md`; (4) ejecutar `node tools/check.js` antes y después de cada entrega y regenerar la tabla de dependencias con `--deps`; (5) hacerlo en entregas pequeñas, un módulo cada vez.

  * **Riesgos o dependencias:** dependencias implícitas entre funciones globales; es el cambio con más riesgo de regresión; `T-002` ya está hecha, así que ejecutar `node tools/check.js` antes y después de cada paso.

## Prioridad baja

* [ ] **T-008 · Revisión de accesibilidad por teclado y ARIA en los módulos nuevos**

  * **Descripción:** auditar y mejorar la navegación por teclado y atributos ARIA en los módulos recientes.

  * **Módulos afectados:** `js/maps.js`, `js/profiles.js`, `js/media.js`, `js/global-search.js`, `js/pdf-export.js`, `index.html`, `styles.css`.

  * **Criterios de aceptación:** todos los diálogos, botones y controles de mapas, perfiles, multimedia, buscador global y exportación a PDF son operables con teclado, tienen foco visible y etiquetas ARIA adecuadas.

  * **Riesgos o dependencias:** revisar que los atajos de teclado no entren en conflicto con los controles interactivos de mapas 3D o edición de texto.

* [ ] **T-009 · Archivos puente mínimos para herramientas de IA (`CLAUDE.md` y `GEMINI.md`)**

  * **Descripción:** crear archivos mínimos en la raíz que remitan a `AGENTS.md` como fuente única de verdad para herramientas que busquen nombres específicos.

  * **Módulos afectados:** nuevos `CLAUDE.md` y `GEMINI.md`, `README.md` (sección Estructura).

  * **Criterios de aceptación:** (1) comprobar en la documentación oficial de cada herramienta qué archivo de instrucciones lee automáticamente; (2) crear `CLAUDE.md` y `GEMINI.md` con una sola referencia clara a `AGENTS.md` sin duplicar reglas; (3) mencionarlos en `README.md`.

  * **Riesgos o dependencias:** ninguno; evitar duplicar contenido para que `AGENTS.md` siga siendo la única fuente de verdad.

## En curso

> Solo se mueve aquí una tarea al empezarla, con agente y fecha.

*(Vacío)*

## Ideas sin priorizar

*(Vacío — reservado para el usuario)*

## Hecho

* [x] **T-019 · Control de límites del ZIP de exportación** — `2026-12-22 · v.2.9.6 · Antigravity`

  * **Qué hace:** añade `assertZipLimits()` en `buildStoreZip()` y validación incremental en `exportZip()` (`js/images.js`) con margen seguro de `65.000` archivos y `4.000.000.000` bytes (incluyendo cabeceras). Lanza `ZIP_LIMIT_EXCEEDED` con mensaje claro en español y lo muestran los cuatro puntos de exportación `.zip` en `js/main.js` y `js/profiles.js` sin descargar nada. Añade `tools/check-zip-limites.js` (`npm run check:zip-limites`).

  * **Probado:** con Node.js `v26.15.1`: `check-zip-limites.js` (65.001 entradas rechazadas, 4,1 GB simulados sin reservar memoria rechazados y ZIP normal válido/legible con `peekZip`), `check.js`, `check-migracion.js`, `sync-bundles.js --check` y `check-grafo.js`.

  * **No probado:** exportación real con proyectos >65.000 archivos o >4 GB ni aviso visual en navegador/Electron.

* [x] **T-018 · El grafo no incluye los enlaces de los bloques de texto** — `2026-12-22 · v.2.9.5 · Antigravity`

  * **Qué hace:** en `buildNetGraphModel()` (`js/graph.js:177-191`), reemplaza `tokenizeBody(e.body, e.id, idx, true)` por `getEntryLinkSections(e, idx, true)` reutilizando el índice `idx` ya construido en la línea 151. Mantiene intactos `e.rels`, cronología, árbol, deduplicación por par y flags `hasExplicit` / `hasAuto`. Añade `tools/check-grafo.js` (`npm run check:grafo`).

  * **Probado:** con Node.js `v26.15.1`: `check-grafo.js` fallaba en 3/4 casos antes del cambio y pasó todos tras el cambio (bloque `text` explícito, ficha aislada, dedup `body`+bloque y mención automática en título). Perfil `profiles/default/`: 3 nodos, 3 aristas antes y después. También pasan `check.js`, `check-migracion.js` y `sync-bundles.js --check`.

  * **No probado:** renderizado visual del grafo en navegador/Electron real.

* [x] **T-003 · Perfiles: una sola fuente de verdad** — `2026-12-22 · v.2.9.4 · Antigravity`

  * **Qué hace:** documenta `profile.json` + `data/*.json` [e `index.json`] como única fuente de verdad en disco y `bundle.js` [`index.js`] como espejos de solo lectura (`JSON → JS`). Añade `ProfileStore.checkBundleStatus()`, `ProfileStore.regenerateBundleFromDisk()` [con confirmación y sin tocar JSON ni IDB], badges/banner de desfase y alternativa explícita **Exportar perfil .zip / Importar .zip / .json** cuando no existe File System Access API. Añade `tools/sync-bundles.js` (`npm run check:bundles` / `npm run sync:bundles`) y sincroniza canónicamente `profiles/default/bundle.js`.

  * **Probado:** con Node.js `v26.15.1`: `node tools/check.js` (`RESULTADO: todo correcto.`), `node tools/check-migracion.js` (`RESULTADO: migración verificada.`) y `node tools/sync-bundles.js` + `--check` (`RESULTADO: todos los espejos sincronizados.`).

  * **No probado:** modal de Perfiles en navegador real (con y sin `showDirectoryPicker` en Firefox/Safari) y regeneración interactiva sobre carpeta vinculada real.

* [x] **T-006 · Verificar y corregir dos puntos pendientes del sistema de imágenes (heredados de v2.0)** — `2026-12-21 · v.2.9.3 · Antigravity`

  * **Qué hace:** ambos puntos confirmados vigentes en `v.2.9.2` y corregidos en `js/images.js`: (a) si la fuente es `image/webp` y `maxDim <= medPx`, `med` guarda `rawBlob` sin recodificar [y `thumb` si `maxDim <= THUMB_PX`]; (b) `put()` e `importZip()` almacenan `crc: { thumb, med, orig }`, `getBlobCrc32()` reutiliza ese CRC sin leer `arrayBuffer()`, y `buildStoreZip()` acepta `{ name, blob, crc, size }` componiendo el ZIP desde referencias `Blob` sin cargar todas las imágenes en memoria JS a la vez. Sin cambios en el esquema de IndexedDB (`DB_VERSION`), ids por hash ni formato ZIP.

  * **Probado:** con Node.js `v26.15.1`: `node tools/check.js` (`RESULTADO: todo correcto.`), `node tools/check-migracion.js` (`RESULTADO: migración verificada.`) y prueba dedicada de 320 imágenes únicas (WebP ≤ `medPx` sin recodificar `med`, WebP ≤ `THUMB_PX` con 0 recodificaciones, WebP > `medPx` redimensionado, exportación ZIP de 320 imágenes con **0** lecturas `blob.arrayBuffer()`, lectura íntegra con `ImageStore.peekZip` de 320 fichas + 640 archivos y compatibilidad con registro legado sin `crc`).

  * **No probado:** exportación/importación ZIP real en navegador con 300+ fotos reales de varios MB ni medición de memoria en Chromium/Electron real.

* [x] **T-007 · Test de migración de datos antiguos** — `2026-12-21 · v.2.9.2 [mantenimiento] · Antigravity`

  * **Qué hace:** exporta `cargarScripts` / `crearEntorno` desde `tools/check.js` (sin alterar su CLI), añade el respaldo de ejemplo `tools/fixtures/proyecto-v1.9.json` (5 `data:image/png;base64,...` en los 5 campos de imagen, `type` sin `typeId`, alias `entryId` en cronología y árbol `nodes`/`edges` sin `boards`) y el script `tools/check-migracion.js` (`npm run check:migracion`).

  * **Probado:** con Node.js `v26.15.1` en Windows: `node tools/check.js` → `RESULTADO: todo correcto.` y `node tools/check-migracion.js` → `RESULTADO: migración verificada.` (5 convertidas, 0 fallos, 0 `data:image/` restantes, deduplicación 5 → 2 registros `img:<hash>`, re-normalización intacta).

  * **No probado:** decodificación/codificación WebP real en canvas de navegador e IndexedDB real (el test usa stubs de `createImageBitmap`, `OffscreenCanvas` e IndexedDB en memoria).

* [x] **T-005 · Empaquetado con Electron** — `2026-12-21 · v.2.9.2 · Antigravity`

  * **Qué hace:** añade `main.js` [proceso principal seguro con `contextIsolation`, `sandbox`, bloqueo de navegación externa y `setWindowOpenHandler` que permite `about:blank` para `js/pdf-export.js`], `preload.js` [solo lectura] y `package.json` [`electron` + `electron-builder`, excluyendo perfiles privados, `media/` y `.obsidian/`]. Añade `node_modules/`, `dist/` y `out/` a `.gitignore`, y documenta en `README.md` ejecución, empaquetado, rutas de datos y valoración del modo «proyecto como carpeta» reutilizando `ImageStore` y `MediaStore`. Sin cambios en `js/`, `styles.css` ni `index.html`.

  * **Probado:** `package.json` parseado con PowerShell `ConvertFrom-Json`; reglas de `.gitignore` comprobadas con `git check-ignore -v` (`node_modules/`, `dist/`, `out/`); revisión estática de ausencia de `prompt()` y URLs externas en `main.js` y `preload.js`.

  * **No probado:** `node tools/check.js`, `npm install`, `npm start`, `npm run pack` / `npm run dist`, apertura de ventana Electron y exportación PDF real en escritorio (Node.js/npm no están instalados en este equipo → **no verificado**).

* [x] **T-004 · Política de `media/` y privacidad en Git** — `2026-12-21 · v.2.9.2 · Antigravity`

  * **Qué hace:** fija **`profiles/<id>/media/`** como ruta multimedia oficial y deja `media/` raíz como legado ignorado en Git salvo `.gitkeep` (`.gitignore` y nota en `.gitattributes`). `MediaStore.connectFolder()` y el Centro Multimedia (`js/media.js`) avisan al vincular `media/` directamente y recomiendan la raíz del proyecto, manteniendo sin cambios el respaldo de lectura para rutas relativas `media/...` ya guardadas. Sustituye la sección provisional del `README.md` por *Qué se sube a GitHub y qué no*, actualiza `AGENTS.md` §4 y sube `APP_VERSION` / `#app-version` a `v.2.9.2`. El borrado de `media/images/0c3744fb842a46c6872907b73539ecc5.jpg` se confirmó en commit aparte (`2128957`).

  * **Probado:** `git check-ignore -v` sobre 8 rutas (verificado que `media/images/test.png`, `media/videos/clip.mp4`, `media/extra.txt`, `media/images/sub/deep.png` y `profiles/privado/media/images/a.png` se ignoran, mientras que `media/*/.gitkeep` y `profiles/default/media/images/a.png` no).

  * **No probado:** `node tools/check.js` (Node.js no está instalado/en `PATH` → **no verificado**); aviso en la interfaz y vinculación de carpetas en navegador real.

* [x] **T-013 · Alinear comprobación de `#mg-bg-pick` en Mapas con `MediaStore.putFile`** — `2026-12-21 · v.2.9.1 · Antigravity`

  * **Qué hace:** en `js/maps.js` (línea 3093), `#mg-bg-pick` comprueba `ImageStore.isAvailable() || MediaStore.isFolderConnected()` y añade el `title` explicativo cuando ambos no están disponibles, igual que en `js/entries.js`.

  * **Probado:** revisión manual del diff; verificados `MediaStore.putFile` (`js/media.js:518-538`, prioriza `mediaDirHandle`) y todas las llamadas a `isAvailable` / `putFile` / `isFolderConnected` en `js/maps.js`.

  * **No probado:** `node tools/check.js` (Node.js no está instalado/en `PATH` → **no verificado**); subida de imagen base en Mapas en navegador real sin IndexedDB.

* [x] **T-012 · Evento de muestra con enlace roto (`entryId` vs `card`)** — `2026-12-21 · v.2.9.1 · Antigravity`

  * **Qué hace:** `normalizeDB` (`js/state.js:169`) acepta `"entryId"` como alias heredado cuando `ev.card` falta o está vacío; `profiles/default/data/timelines.json` y `profiles/default/bundle.js` sustituyen `"entryId"` por `"card"` en los dos eventos de muestra (manteniendo intactos los `"entryId"` de los nodos del árbol).

  * **Probado:** `timelines.json` parseado con PowerShell `ConvertFrom-Json` (`card` = `demo_loc_1`, `demo_char_1`, sin `entryId`); verificada la presencia de ambos `"card"` y la conservación de los `"entryId"` de nodos de árbol en `bundle.js`.

  * **No probado:** `node tools/check.js` (Node.js no está instalado/en `PATH` → **no verificado**); comprobación visual del enlace en cronología en navegador real.

* [x] **T-011 · Pasar `paneIndex` al quitar portada en editor dividido** — `2026-12-21 · v.2.9.1 · Antigravity`

  * **Qué hace:** en `js/entries.js` (línea 1318), `#img-del` ahora llama a `renderEntryEditor(v, e, paneIndex)`, evitando que el panel derecho de pantalla dividida se re-renderice con `paneIndex = 0`.

  * **Probado:** revisión manual del diff y comprobación de todas las llamadas a `renderEntryEditor(` en `js/entries.js` (era la única que omitía `paneIndex`).

  * **No probado:** `node tools/check.js` (Node.js no está instalado/en `PATH` → **no verificado**); prueba visual en pantalla dividida en navegador real.

* [x] **T-010 · Limpiar estado de deshacer y selección al cambiar de perfil** — `2026-12-21 · v.2.9.1 · Antigravity`

  * **Qué hace:** extrae `resetTransientViewState()` en `js/main.js` reutilizando el bloque de limpieza de la importación (`navHistory`, `treeUndo`, `treeSelectedEdge`, `treeSelectedNodes`, `treeConnectDrag`, `tlTv`, `tlPopId`, `tlUndo`, `tlUndoForId`, `tlListOpen`) y lo invoca desde `onProfileSwitched`. Sube `APP_VERSION` y `#app-version` a `v.2.9.1` y registra la entrada en `README.md`.

  * **Probado:** revisión manual del diff y verificación de que `resetTransientViewState` es un identificador global único y todas las variables limpiadas existen en `js/state.js`.

  * **No probado:** `node tools/check.js` (Node.js no está instalado/en `PATH` en este entorno → **no verificado**); cambio de perfil y `Ctrl+Z` en navegador real.

* [x] **T-002 · Script de verificación automática (`tools/check.js`)** — `2026-12-20 · v.2.9 [mantenimiento] · Claude`

  * **Qué hace:** `node tools/check.js` comprueba `index.html` [sin módulos ni recursos externos, scripts existentes], la sintaxis de `js/*.js`, las declaraciones globales duplicadas [incluidas `async function` y `var`, sin falsos positivos con GLSL], la ausencia de `prompt()` y el arranque simulado en el orden de `index.html` [globales esperados y `normalizeDB(emptyDB())`]. Sale con código 1 si hay errores. Opciones: `--deps` y `--verbose`.

  * **Probado:** contra el proyecto `v.2.9` y contra cinco errores introducidos a propósito [sintaxis, `async function` duplicada, `prompt()`, fallo al cargar un script, script inexistente + CDN en `index.html`]; todos detectados. Ejecutado con Node 22 en Linux.

  * **No probado:** Windows / PowerShell ni versiones de Node anteriores a 16. No prueba WebGL, interfaz ni rendimiento.

*El historial de versiones anteriores está en `README.md`.*