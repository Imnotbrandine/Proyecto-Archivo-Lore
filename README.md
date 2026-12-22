# Archivo — Wiki local de lore [v.2.9.6]

Aplicación 100 % local de worldbuilding de ciencia ficción [fichas modulares con enlaces `[[Nombre]]`, cronología interactiva, grafo, árbol de relaciones, mapas 2D/3D, perfiles, imágenes y multimedia, buscador global y exportación a PDF] sin servidor, sin frameworks ni dependencias externas.

## Cómo abrirlo

- **Doble clic en `index.html`** [`file://`]: funciona sin servidor. Se recomienda un navegador basado en Chromium [Chrome, Edge, Brave]: es el único que ofrece la File System Access API para vincular carpetas y sincronizar perfiles con el disco. En Firefox o Safari la app funciona con IndexedDB y con exportación/importación `.zip`.
- **Servidor local o GitHub Pages:** los perfiles se leen directamente de `profiles/<id>/data/*.json`. En `file://` se leen del espejo autogenerado `bundle.js` [si editas un JSON a mano, regenéralo desde el gestor de **Perfiles** o con `node tools/sync-bundles.js`]. Apertura directa por URL con `?profile=<id>`.
  - **Fuente única de verdad en disco:** `profiles/<id>/profile.json` + `profiles/<id>/data/*.json` [e `profiles/index.json` para el índice]. `bundle.js` e `index.js` son espejos de solo lectura generados siempre en una dirección [`JSON → JS`].
  - **Sin File System Access API [Firefox / Safari]:** el gestor de **Perfiles** ofrece directamente **Exportar perfil .zip** e **Importar .zip / .json** como alternativa a vincular la carpeta del repositorio.
- **Mapas 3D** y **visor de modelos 3D:** necesitan WebGL 2 [los mapas tienen respaldo en Canvas 2D]. Los modelos de `media/models/` requieren vincular la carpeta o abrir la app en `localhost` / GitHub Pages.
- **Electron:** base lista [`main.js`, `preload.js` y `package.json`, tarea `T-005`]; ver sección *Aplicación de escritorio [Electron]*. Pendiente de instalar Node.js y probar en local.

## Verificación y trabajo con IA

- **`node tools/check.js`** [Node 16 o superior, sin dependencias]: comprueba `index.html`, la sintaxis de `js/*.js`, las declaraciones globales duplicadas, que no queda ningún `prompt()` y que los scripts cargan en orden con un DOM simulado. `--deps` mide qué scripts necesita cada módulo al cargar. No prueba WebGL, interfaz ni rendimiento.
- **`node tools/check-migracion.js`** [tarea `T-007`]: reutiliza el entorno simulado de `tools/check.js` para normalizar y migrar `tools/fixtures/proyecto-v1.9.json`, verificando que no queda ninguna cadena `data:image/`, la deduplicación por hash y la conservación de datos.
- **`node tools/sync-bundles.js`** [tarea `T-003`]: comprueba [`--check`] o regenera en una sola dirección [`JSON → JS`] los espejos `profiles/index.js` y `profiles/<id>/bundle.js` a partir de la fuente de verdad en JSON.
- **`node tools/check-grafo.js`** [tarea `T-018`]: comprueba que `buildNetGraphModel()` incluye enlaces explícitos y menciones automáticas de los bloques de texto reutilizando `getEntryLinkSections()`.
- **`node tools/check-zip-limites.js`** [tarea `T-019`]: comprueba que `buildStoreZip()` rechaza más de `65.000` entradas o `4.000.000.000` bytes sin reservar memoria real y mantiene válidos los ZIP normales.
- **`AGENTS.md`:** reglas de trabajo para cualquier agente de IA [Gemini, ChatGPT/Codex, Claude, Cursor…]: orden de carga, mapa de módulos, privacidad, verificaciones y trabajo con varios agentes.
- **`TODO.md`:** tareas futuras, en curso y hechas. Solo el usuario decide las prioridades.

## Estructura

Archivos de la raíz:

- `index.html`: esqueleto HTML y carga ordenada de `styles.css` y de los 18 scripts clásicos de `js/`.
- `styles.css`: hojas de estilo completas [temas Editorial Dorado y Cósmico Violeta, barra lateral, fichas, enlaces wiki, árbol, gestor de tipos, cronología, grafo, mapas, visor ampliado, panel de imágenes, perfiles y exportación].
- `AGENTS.md`, `TODO.md`: guía para agentes de IA y lista de tareas [ver arriba].
- `tools/check.js`: verificación automática [ver arriba].
- `tools/check-migracion.js`, `tools/fixtures/proyecto-v1.9.json`: test automático de migración de respaldos antiguos `v.1.9` con imágenes base64.
- `tools/sync-bundles.js`: comprobador y regenerador unidireccional de espejos `index.js` y `bundle.js` desde los JSON de `profiles/`.
- `tools/check-grafo.js`: comprobación automática de enlaces de bloques de texto en el grafo.
- `tools/check-zip-limites.js`: comprobación automática de límites del formato ZIP (entradas y tamaño).
- `main.js`, `preload.js`, `package.json`: empaquetado opcional de escritorio con Electron [ver *Aplicación de escritorio [Electron]*].
- `profiles/`: `index.json` / `index.js` [índice de perfiles] y `profiles/<id>/` con `profile.json`, `data/*.json`, `bundle.js` y `media/`. Solo se versiona `profiles/default/`.
- `media/`: carpeta heredada [legado], ignorada en Git salvo los `.gitkeep` de `images/`, `videos/`, `audio/` y `models/`. La ruta multimedia oficial es `profiles/<id>/media/`.
- `.gitignore`, `.gitattributes`: reglas de Git [ver *Qué se sube a GitHub y qué no*].

Módulos de `js/`, en el orden de carga de `index.html`:

- `js/types.js`: tipos por defecto, colores, relaciones, biblioteca de iconos SVG/emoji, utilidades de contraste WCAG y saneado de SVG.
- `js/storage.js`: IndexedDB v3 [almacenes `state`, `images` y `media`] con respaldo en `localStorage`, control de cuota, barra de estado y notificaciones `toast`.
- `js/images.js`: capa `ImageStore` [deduplicación por SHA-256 con alternativa `cyrb53`, WebP 0,82, GIF animado sin recodificar, caché LRU de 300 ObjectURLs, hidratación diferida con `IntersectionObserver`, exportación/importación `.zip` nativa, migración de base64 y GC], visor ampliado [lightbox] y modal `askText`.
- `js/media.js`: capa `MediaStore` para trabajar con la carpeta `media/` [rutas relativas, vinculación directa con File System Access API, respaldo IndexedDB v3, migración IndexedDB → `media/`] y visor 3D WebGL 2 nativo para `.glb` y `.obj`.
- `js/state.js`: normalización y estado global [`db`, `cur`, `curTl`, `tlTv`, `treeUndo`, `netVt`, `G`, `acState`], validación de referencias de imagen y orden unificado.
- `js/profiles.js`: `ProfileStore` [perfiles en `profiles/<id>/`, datos segmentados en `data/*.json`, espejo `bundle.js`, índice de perfiles, auto-sincronización al disco y modal de perfiles].
- `js/wiki.js`: motor de enlaces `[[Nombre]]`, menciones automáticas, backlinks, tooltips, modal de ficha pendiente y autocompletado.
- `js/sidebar.js`: navegación entre pestañas [`moveInd`, `markTab`, `go`], renderizado de la barra lateral y borrado con confirmación.
- `js/entries.js`: vista de lectura wiki, visor ampliado, conexiones/backlinks y editor modular con drag & drop, pegado desde portapapeles y reordenado en galería.
- `js/timeline.js`: cronología interactiva, miniaturas por caché sin base64 en el SVG, popover, lista lateral y deshacer.
- `js/graph.js`: grafo interactivo unificado desde 4 fuentes, físicas de cuerda, onda de clic, búsqueda y panel lateral.
- `js/tree.js`: lienzo de relaciones, esquemas independientes, avatares hidratados, arrastrar desde barra lateral, inspector, filtros, zoom y creación/renombrado sin `prompt`.
- `js/maps-gl.js`: motor WebGL 2 nativo [sin librerías externas] con shaders GLSL ES 3.00 para nebulosas volumétricas, campo estelar 3D, esferas planetarias/estelares raytrazadas por píxel, globo planetario 3D con relieve normal-mapped, atmósfera Fresnel, nubes y anillos, y maqueta arquitectónica 3D de ciudad.
- `js/maps.js`: orquestación del visor y editor de mapas multiescala, capa HUD 2D nítida, proyección esférica 3D/2D sincronizada, transición continua de zoom infinito, pines vinculados a fichas e imagen base vía `ImageStore`.
- `js/types-manager.js`: gestor modal de tipos personalizados [iconos, emojis, SVG, contraste y plantillas de bloques por tipo].
- `js/global-search.js`: buscador global y paleta de comandos [`Ctrl+K`] sobre fichas, cronología, árbol de relaciones y mapas 2D/3D.
- `js/pdf-export.js`: exportador de Códice maquetado a PDF / HTML imprimible [alcance, 3 modos de orden, estilo oscuro o claro y apéndice cronológico].
- `js/main.js`: orquestación, pestañas, pantalla dividida, exportación en 3 modos, importación `.zip`/`.json`, migración al arranque, panel «Imágenes» y atajos.

## Qué se sube a GitHub y qué no

La ruta multimedia **oficial** de cada mundo es **`profiles/<id>/media/`** [`images/`, `videos/`, `audio/`, `models/`]. La carpeta **`media/` de la raíz** queda como **legado** de solo compatibilidad [las rutas relativas `media/...` ya guardadas siguen resolviéndose con respaldo automático hacia la raíz, sin necesidad de migrarlas].

**Sí se sube a GitHub:**
- Código fuente y documentación: `index.html`, `styles.css`, `js/`, `tools/`, `README.md`, `AGENTS.md`, `TODO.md`, `.gitignore` y `.gitattributes`.
- Índice y perfil público de demostración: `profiles/index.json`, `profiles/index.js` y `profiles/default/` [incluidos sus archivos en `profiles/default/media/`].
- Solo la estructura vacía [archivos `.gitkeep`] de `media/{images,videos,audio,models}/`.

**No se sube a GitHub [ignorado en `.gitignore`]:**
- Todos los perfiles privados dentro de `profiles/*` [salvo `default`], incluidos sus datos JSON, `bundle.js` y `profiles/<id>/media/`.
- Cualquier archivo dentro de la carpeta raíz `media/` salvo los marcadores `.gitkeep`.
- Respaldos `archivo-lore-copia-*.json`, archivos del sistema [`.DS_Store`, `Thumbs.db`, `desktop.ini`…] y carpetas de editores [`.vscode/`, `.idea/`].

**Git LFS:** `.gitattributes` normaliza saltos de línea a LF y aplica Git LFS a vídeo, audio, modelos 3D e imágenes `.png`/`.jpg`/`.jpeg`/`.webp`/`.gif` en `profiles/**/media/` [y mantiene la regla en `media/` raíz como salvaguarda para archivos legados ya rastreados].

> Para publicar otro perfil además de `default`, añade manualmente `!profiles/<id>/` en `.gitignore`. Mientras tanto, todo lo que guardes dentro de un perfil privado permanece fuera del repositorio público.

## Aplicación de escritorio [Electron]

Base de escritorio incluida sin modificar el frontend [`js/`, `styles.css`, `index.html`] ni añadir librerías de red. `npm` se usa **únicamente** para instalar `electron` y `electron-builder` en desarrollo.

### Ejecutar y empaquetar
Requiere Node.js 18+ y npm:

```bash
npm install      # instala electron y electron-builder [devDependencies]
npm run check    # ejecuta node tools/check.js
npm run check:migracion  # ejecuta node tools/check-migracion.js
npm start        # abre Archivo en una ventana propia de Electron
npm run pack     # genera carpeta desempaquetada en dist/
npm run dist     # genera instalador/portable en dist/ [Windows: NSIS + portable; macOS: DMG; Linux: AppImage]
```

> `electron-builder` está configurado con `productName: "Archivo Lore"` [portable `Archivo Lore.exe`, instalador `Archivo Lore Setup <versión>.exe`, `win.signAndEditExecutable: false`] y empaqueta únicamente `index.html`, `styles.css`, `js/`, `main.js`, `preload.js`, `profiles/index.json`, `profiles/index.js` y `profiles/default/`. Los perfiles privados, `.obsidian/`, `tools/` y el contenido de `media/` raíz quedan excluidos del paquete.
>
> **Nota para Windows 11 con Control de aplicaciones inteligentes activo:** `electron-builder` modifica los recursos internos del `.exe` y usa `makensis.exe` sin firma, lo que puede ser bloqueado. En ese caso, un acceso directo que lance directamente `node_modules\electron\dist\electron.exe` con la carpeta del proyecto abre Archivo Lore como app de escritorio sin bloqueos y siempre actualizado.

### Seguridad, PDF y compatibilidad
- **Aislamiento:** `contextIsolation: true`, `nodeIntegration: false` y `sandbox: true`. `preload.js` expone solo metadatos de solo lectura en `window.archivoDesktop`.
- **Exportación a PDF:** `js/pdf-export.js` usa `window.open("", "_blank")`; `main.js` autoriza únicamente ventanas `about:blank` mediante `setWindowOpenHandler` y bloquea cualquier URL externa o navegación fuera de `index.html`.
- **File System Access API:** en Electron, `window.showDirectoryPicker` puede comportarse de forma distinta a Chrome en la persistencia de permisos entre sesiones; IndexedDB y la exportación/importación `.zip` funcionan siempre.

### Dónde se guardan los datos
Sin vinculación a carpeta, IndexedDB v3 [`archivo-lore-v1-idb`: almacenes `state`, `images` y `media`] se guarda dentro del directorio de datos de usuario de Electron:
- **Windows:** `%APPDATA%\archivo-lore\`
- **macOS:** `~/Library/Application Support/archivo-lore/`
- **Linux:** `~/.config/archivo-lore/`

### Valoración del modo «proyecto como carpeta» [`datos.json` + `imagenes/` + `media/`]
**Recomendable como fase posterior**, reutilizando las capas existentes sin tocar el modelo de datos:
- **Por qué conviene:** evita límites de cuota y permisos volátiles de navegador, y hace el respaldo trivial [copiar carpeta, Git o sincronización en la nube].
- **Cómo integrarlo con `ImageStore` y `MediaStore`:** añadir en `main.js` / `preload.js` un puente IPC mínimo basado en `dialog.showOpenDialog` y `fs.promises` [validando siempre que las rutas resueltas permanezcan dentro de la carpeta elegida]. Cuando `window.archivoDesktop` exponga ese puente, `ImageStore` leería/escribiría blobs por hash en `imagenes/` y `MediaStore` sustituiría `mediaDirHandle` por llamadas IPC sobre `media/`, conservando deduplicación, recolección de basura y formatos actuales.
- **Formato a elegir antes de implementarlo:** valorar si el modo de carpeta escritorio usará el formato simple `datos.json` + `imagenes/` + `media/` o el formato segmentado actual `profiles/<id>/` [`data/*.json` + `media/`].

## Historial de cambios

> Las entradas anteriores a `2026-12-20` no indican agente ni fecha [son históricas]. Las nuevas siguen el formato `### v.X.Y · agente · AAAA-MM-DD`; si solo cambian documentación o herramientas se añade la marca `[mantenimiento]` y no se sube `APP_VERSION`.

### v.2.9.6 · Antigravity · 2026-12-22
- **T-019 · Control de límites del formato ZIP en exportación** (`js/images.js`, `js/main.js`, `js/profiles.js`, `tools/check-zip-limites.js`, `index.html`, `package.json`, `README.md`): añadida validación `assertZipLimits()` en `buildStoreZip()` y control temprano en `exportZip()` (`65.000` archivos y `4.000.000.000` bytes incluyendo cabeceras locales, centrales y EOCD). Si se supera, aborta sin descargar nada y muestra el aviso en español en todos los flujos de exportación `.zip` (`ZIP_LIMIT_EXCEEDED`). Sin ZIP64 ni cambios de formato o IndexedDB.

### v.2.9.5 · Antigravity · 2026-12-22
- **T-018 · Enlaces de bloques de texto incluidos en el grafo** (`js/graph.js`, `tools/check-grafo.js`, `js/main.js`, `index.html`, `package.json`, `README.md`): `buildNetGraphModel()` reutiliza ahora `getEntryLinkSections(e, idx, true)` con un único índice `idx`, incluyendo enlaces `[[Nombre]]` y menciones automáticas de los bloques `text` (título y contenido), manteniendo intactos `e.rels`, cronología, árbol y la deduplicación por par (`hasExplicit` / `hasAuto`). Perfil de muestra `profiles/default/`: sin cambios (3 nodos, 3 aristas).

### v.2.9.4 · Antigravity · 2026-12-22
- **T-003 · Perfiles: fuente única de verdad y detección de espejos desfasados** (`js/profiles.js`, `tools/sync-bundles.js`, `profiles/default/bundle.js`, `js/main.js`, `index.html`, `package.json`, `README.md`, `AGENTS.md`):
  - Establecidos `profiles/<id>/profile.json` + `profiles/<id>/data/*.json` [e `profiles/index.json`] como única fuente de verdad en disco; `bundle.js` e `index.js` son espejos autogenerados de solo lectura [`JSON → JS`].
  - `ProfileStore` incorpora `checkBundleStatus()` y `regenerateBundleFromDisk()` [sin modificar JSON ni IndexedDB]. El modal **Perfiles** avisa con badge y banner si algún `bundle.js` falta o está desfasado y permite regenerarlo tras confirmación.
  - En navegadores sin File System Access API [Firefox/Safari], el modal sustituye el botón deshabilitado por una explicación clara y los botones **Exportar perfil .zip** e **Importar .zip / .json** [también visibles en el resto de navegadores].
  - Nuevo script sin dependencias `tools/sync-bundles.js` [`npm run check:bundles` / `npm run sync:bundles`] y regeneración de `profiles/default/bundle.js` para dejarlo canónicamente alineado con `data/*.json`.

### v.2.9.3 · Antigravity · 2026-12-21
- **T-006 · WebP sin recodificar y exportación ZIP con memoria acotada** (`js/images.js`, `js/main.js`, `index.html`, `package.json`): ambos puntos heredados de `v.2.0` seguían vigentes en `v.2.9.2`. Ahora: (a) `ImageStore.put()` conserva el `rawBlob` sin recodificar en `med` cuando la fuente ya es WebP y no supera `medPx` [y también en `thumb` si no supera `THUMB_PX`]; (b) los registros nuevos e importados guardan `crc: { thumb, med, orig }` y `buildStoreZip()` acepta `{ name, blob, crc, size }` para componer el ZIP con referencias `Blob` sin materializar todas las imágenes a la vez en el heap JS [con respaldo automático para registros antiguos sin `crc` y compatibilidad total con `ImageStore.buildZip(entries)`].

### v.2.9.2 · Antigravity · 2026-12-21
- **T-004 · Política definitiva de `media/` y privacidad en Git** (`.gitignore`, `.gitattributes`, `js/media.js`, `js/main.js`, `index.html`, `README.md`, `AGENTS.md`): establecida **`profiles/<id>/media/`** como ruta multimedia oficial; la carpeta raíz `media/` queda como legado ignorada en Git salvo `.gitkeep`, manteniendo el respaldo de lectura para rutas `media/...` ya guardadas sin migración. Añadido aviso al vincular directamente `media/` en `MediaStore.connectFolder()` y actualizado el texto del Centro Multimedia. Sustituida la sección provisional de privacidad del README por *Qué se sube a GitHub y qué no*.
- **T-005 · Base de empaquetado con Electron** (`main.js`, `preload.js`, `package.json`, `.gitignore`, `README.md`): añadidos el proceso principal seguro [aislamiento estricto, `setWindowOpenHandler` limitado a `about:blank` para exportación PDF, bloqueo de navegación externa], `preload.js` de solo lectura y configuración de `electron-builder` sin tocar `js/`, `styles.css` ni `index.html`. Documentados comandos de ejecución/empaquetado, ruta de datos y valoración del modo «proyecto como carpeta». *Verificado posteriormente el arranque real de `electron@35.7.5` en Windows con Node `v26.15.1` (`Archivo — Lore Sci-Fi`, respondiendo).*
- **T-007 · Test automático de migración `v.1.9` [mantenimiento]** (`tools/check.js`, `tools/check-migracion.js`, `tools/fixtures/proyecto-v1.9.json`, `package.json`, `README.md`): reutiliza `crearEntorno`/`cargarScripts` de `tools/check.js` con un IndexedDB en memoria para verificar `normalizeDB` (`type` → `typeId`, `entryId` → `card`, `nodes`/`edges` → `boards`) e `ImageStore.migrateLegacy()` (5 referencias `data:image/` convertidas a `img:<hash>`, 0 `data:image/` restantes, deduplicación 5 → 2 registros únicos y re-normalización intacta). Sin cambios en `js/`, `styles.css` ni `index.html`.
- **Ajuste de empaquetado `Archivo Lore` [mantenimiento]** (`package.json`, `README.md`): `productName` cambiado a `"Archivo Lore"`, nombres de salida `Archivo Lore.exe` / `Archivo Lore Setup ${version}.exe` y `win.signAndEditExecutable: false` para evitar el fallo de enlaces simbólicos de `winCodeSign` en Windows. Documentada la nota sobre *Control de aplicaciones inteligentes* en Windows 11.

### v.2.9.1 · Antigravity · 2026-12-21
- **T-010 · Limpieza de deshacer y selección al cambiar de perfil** (`js/main.js`): extraído `resetTransientViewState()` reutilizando el bloque de limpieza de la importación (`navHistory`, `treeUndo`, `treeSelectedEdge`, `treeSelectedNodes`, `treeConnectDrag`, `tlTv`, `tlPopId`, `tlUndo`, `tlUndoForId`, `tlListOpen`) e invocado también desde `onProfileSwitched`. Evita que `Ctrl+Z` en el árbol tras cambiar de perfil sobrescriba el árbol nuevo con el del perfil anterior.
- **T-011 · Pasar `paneIndex` al quitar portada en pantalla dividida** (`js/entries.js`): en el manejador `#img-del` se pasa `paneIndex` a `renderEntryEditor(v, e, paneIndex)`, igual que en las demás llamadas del editor.
- **T-012 · Compatibilidad `entryId` → `card` en eventos de cronología** (`js/state.js`, `profiles/default/data/timelines.json`, `profiles/default/bundle.js`): `normalizeDB` ahora acepta `ev.entryId` como alias heredado cuando `ev.card` está vacío, y los dos eventos de muestra del perfil `default` se actualizaron a `"card"` de forma coherente en JSON y `bundle.js`.
- **T-013 · Habilitación de imagen base en Mapas con carpeta `media/`** (`js/maps.js`): `#mg-bg-pick` ahora comprueba `ImageStore.isAvailable() || MediaStore.isFolderConnected()`, alineado con `MediaStore.putFile` y `js/entries.js` (con `title` explicativo cuando está deshabilitado).

### v.2.9 · Claude · 2026-12-20 [mantenimiento]
- **Nuevo `tools/check.js`** [tarea `T-002`]: verificación automática con `node tools/check.js` [sintaxis, duplicados globales, `prompt()`, `index.html` y arranque simulado en el orden real de carga]; opciones `--deps` y `--verbose`.
- **Nuevos `AGENTS.md` y `TODO.md`**: reglas de trabajo para agentes de IA [orden de carga, mapa de módulos, privacidad, verificaciones, trabajo con varios agentes] y lista viva de tareas futuras.
- **README actualizado**: corregida la descripción de `js/storage.js` [IndexedDB v3 con almacenes `state`, `images` y `media`], añadido `js/profiles.js` y los archivos de la raíz, y nuevas secciones *Cómo abrirlo*, *Verificación y trabajo con IA* y *Git y privacidad*. Sin cambios en el código de la aplicación.

### v.2.9
- **Arquitectura multiperfil en `profiles/` separando herramienta pública y mundos privados**:
  - `.gitignore` ignora `profiles/*` salvo `!profiles/default/`, `!profiles/index.json` y `!profiles/index.js`. Así puedes subir la herramienta a GitHub con un perfil `default` de demostración mientras gestionas cuantos universos locales privados quieras.
  - Cada perfil tiene su propia carpeta `profiles/<id>/media/` [`images/`, `videos/`, `audio/`, `models/`] y su clave aislada en IndexedDB [`profile:<id>`], manteniendo compatibilidad y migración automática de tu almacén previo `main` hacia un perfil local.
- **Datos segmentados por archivos JSON dentro de cada perfil**: al sincronizar o exportar un perfil, sus datos se dividen limpiamente en `profiles/<id>/profile.json`, `data/meta.json`, un JSON independiente por categoría de ficha [`data/personajes.json`, `data/facciones.json`, `data/lugares.json`, `data/naves.json`, `data/tecnologias.json`, `data/especies.json`, `data/eventos.json`, `data/otros.json` y cualquier tipo personalizado], más `data/timelines.json`, `data/tree.json` y `data/maps.json`.
- **Carga automática en GitHub Pages y doble clic en `file://`**: en GitHub Pages / `localhost` la app lee directamente los JSON segmentados mediante `fetch`; en apertura local sin servidor [`file://`] lee el espejo `bundle.js` autogenerado sin errores CORS. Admite apertura directa por URL con `?profile=<id>`.
- **Gestor de Perfiles y auto-sincronización al disco**: selector rápido en la barra lateral y botón **Perfiles** para vincular tu repositorio local, auto-sincronizar cambios en disco, crear/duplicar/renombrar perfiles, elegir cuáles aparecen en `profiles/index.json` y exportar paquetes `.zip` segmentados.

### v.2.8
- **Arquitectura preparada para repositorio GitHub y carpeta `media/`**: subcarpetas organizadas `media/images/`, `media/videos/`, `media/audio/` y `media/models/` con `.gitkeep`, más `.gitignore` y `.gitattributes` [Git LFS para binarios pesados].
- **Soporte nativo de multimedia completa en fichas**: nuevos bloques **Vídeo** [MP4/WebM/OGV/MOV], **Audio** [MP3/WAV/OGG/M4A/FLAC] y **Modelo 3D** [.GLB / .OBJ con visor interactivo WebGL 2 nativo de órbita 360°, zoom, autorrotación y vista de malla, sin librerías externas].
- **Rutas relativas `media/...` y vinculación directa de carpeta**: todas las portadas, bloques, galerías, cronologías y mapas aceptan rutas relativas `media/...`. Desde el nuevo botón **Media** [pie de barra lateral] puedes vincular tu carpeta `Proyecto-Archivo-Lore` o `media/` para que las subidas se escriban directamente en disco en la subcarpeta correspondiente, migrar imágenes de IndexedDB a `media/` en un clic y guardar `datos.json` en la raíz del repositorio.
- **Compatibilidad total sin romper nada anterior**: si no vinculas la carpeta, las subidas siguen funcionando con respaldo automático en IndexedDB v3 [almacenes `images` y `media`], y la exportación/importación `.zip` empaqueta y restaura la estructura `media/` junto con copias antiguas.

### v.2.7.1
- **Corrección de especificidad en la barra superior Editorial**: la regla del botón primario dorado pasa a `:where([data-theme="editorial"]) button` para no pisar las pestañas superiores ni los controles especializados; las pestañas inactivas se muestran limpias sobre fondo oscuro y la pestaña activa luce el degradado dorado vertical desde el filete inferior.
- **Scrollbars oscuros estilizados**: barras de desplazamiento finas acordes al tema en toda la aplicación [barra lateral, fichas, paneles y modales].
- **Coherencia tipográfica y contraste**: unificación serif en las negritas de la pantalla vacía [`.empty strong`] y mayor legibilidad en placeholders y el indicador `Ctrl+K`.

### v.2.7
- **Degradado dorado vertical en pestaña activa**: la barra superior en modo **Editorial Dorado** incorpora el resplandor vertical dorado desde el filete inferior de la pestaña activa.
- **Modo foco [icono de ojo + `Ctrl+\`]**: oculta o muestra la barra lateral al instante para leer, editar o explorar mapas y grafos a pantalla completa.
- **Buscador global [`Ctrl+K`]**: paleta flotante con filtros por módulo [`Todo`, `Fichas`, `Cronología`, `Árbol`, `Mapas`], salto directo a eventos, tarjetas del árbol y pines 2D/3D, `Mayús+Enter` para abrir fichas en edición y acciones rápidas.
- **Plantillas por tipo de ficha**: configurables desde el Gestor de Tipos [con botón «Cargar sugerida» para tipos base]; se aplican automáticamente al crear o cambiar de tipo una ficha vacía, y pueden insertarse manualmente con «+ Aplicar plantilla del tipo».
- **Pestañas y pantalla dividida también en modo lectura**: el espacio multipanel funciona tanto en lectura como en edición, con estado independiente por ficha para leer dos fichas lado a lado o leer en un panel mientras editas en el otro.
- **Exportador de Códice maquetado a PDF**: accesible desde **Exportar** y `Ctrl+K`; permite elegir alcance [proyecto completo, carpeta o ficha actual], orden [mismo orden que la barra lateral por capítulos, agrupado por tipo o cronológico], estilo [Editorial oscuro o Editorial claro imprimible], salto de página por ficha, portada/índice, conexiones y apéndice cronológico.

### v.2.6
- **Lectura por defecto y accesos rápidos junto al título**: clicar cualquier ficha en la barra lateral la abre en modo visualización; junto al título aparecen al instante los botones **Editar** [icono lápiz, atajo `E`], **Duplicar** [icono doble hoja], salto directo a **N Conexiones** y el interruptor **Menciones auto**, sin tener que bajar al final de la ficha.
- **Barra superior arquitectónica con iconos**: las pestañas principales [`Fichas`, `Cronología`, `Grafo`, `Árbol de relaciones`, `Mapas`] incorporan iconos SVG nítidos; en modo **Editorial Dorado** adoptan una cabecera plana con filete inferior y subrayado deslizante dorado.
- **Barra fija superior en el editor y atajos**: al editar una ficha aparece una barra fija arriba con **Ver ficha**, **Duplicar** y **Eliminar** para no tener que bajar por debajo de galerías largas; hacer doble clic sobre una ficha en la barra lateral abre directamente el editor.
- **Índice rápido de secciones y ornamento editorial**: en fichas con 2 o más bloques con título se muestra un índice horizontal clickable para saltar a cada sección, y el separador dorado incorpora un remate central `◆`.

### v.2.5
- **Nueva estética Editorial Dorada + alternador en vivo para comparar estilos**: botón en la barra superior para cambiar al instante entre **Editorial Dorado** [carbón sepia, oro antiguo, marfil y tipografía serif de códice] y **Cósmico Violeta** [tema clásico de `v.2.4`], guardado en `db.settings.theme`.
- **Portada degradada de fondo en fichas**: en modo Editorial, la imagen de portada de cada ficha ocupa la cabecera completa fundiéndose con un degradado oscuro hacia el texto, con marca superior en versalitas, año espaciado en dorado, título serif marfil, subtítulo dorado, separador fino dorado, crédito opcional de fondo [`e.imgCaption`] y todos los bloques adicionales [imágenes, galerías, citas y tablas] debajo.
- **Editor interactivo de encuadre de portada**: vista previa en vivo dentro del editor de ficha con arrastre vertical directo, accesos rápidos [`Arriba`, `Centro`, `Abajo`], deslizador fino `0–100 %` [`e.imgPos`] y campo opcional de crédito de portada.
- **Tarjetas editoriales en el Árbol de relaciones**: al activar el modo Editorial, las tarjetas del árbol adoptan la estética de códice con portada superior degradada [respetando el encuadre `imgPos` de la ficha], año y subtítulo dorados y tipografía serif; al cambiar al tema Cósmico recuperan el estilo clásico de `v.2.4`.

### v.2.4
- **Horneado de planeta en GPU a FBO 2048×1024 con mipmaps trilineales [fin definitivo del Z-fighting / popping al hacer zoom]**:
  - La superficie del planeta [albedo + máscara oceánica, mapa de normales 3D en espacio objeto + emisión y capa de nubes] se hornea en GPU una sola vez por configuración y se muestrea con `textureLod` analítico y `LINEAR_MIPMAP_LINEAR` tanto en **3D Globo** como en **2D Cenital**.
  - **Gradientes 3D libres de coordenadas**: sustituye la base tangente con salto de signo en `sp.z = 0` por diferencias centrales simétricas 3D proyectadas al plano tangente, eliminando cualquier costura o inversión de luz entre cara frontal y trasera tanto en Escala 2 como en las esferas 3D de Galaxia.
  - **Rendimiento multiplicado**: al hacer zoom u orbitar un planeta ya no se recalculan octavas de ruido 3D por píxel, manteniendo 60+ fps constantes y evitando realocaciones innecesarias del lienzo al variar el porcentaje de zoom.

### v.2.3
- **Corrección de Z-fighting y carga mucho más rápida en Mapas WebGL 2**:
  - Compilación diferida de shaders por escala [solo se compila el programa activo] y eliminación de texturas CPU innecesarias al generar pines.
  - Ruido procedural *band-limited* adaptado al tamaño de píxel, normal mapping sin singularidad polar [base ortogonal Frisvad], anti-aliasing de silueta por píxel, `gl.clear` explícito, `preserveDrawingBuffer: false` con captura síncrona en transiciones y corrección del doble dibujado en anillos.
- **8 tipos de planeta diferenciados**: Terrestre / Oceánico, Desierto / Dunas [patrón de dunas y cañones], Lava / Volcánico [fisuras de magma con emisión nocturna real], Gigante gaseoso [bandas turbulentas y gran tormenta ovalada], Gigante helado [bandas cobalto/turquesa y cirros], Helado / Glaciar, Mundo oceánico y Tóxico / Alienígena.
- **Anillos planetarios 3D con sombras mutuas**: control directo en la barra superior de Planeta [`◎ Anillos 3D` y selector rápido de tipo], panel de generador [inclinación 3D, anchura, densidad y color] e inspector de pines en Galaxia. Los anillos proyectan sombra real sobre la superficie del planeta y reciben sombra geométrica del planeta.

### v.2.2
- **Salto a motor WebGL 2 nativo [sin dependencias externas]**: nuevo módulo `js/maps-gl.js` en GLSL ES 3.00 manteniendo respaldo automático en Canvas 2D.
- **Planetas como esferas 3D reales en Escala 1 y Escala 2**:
  - En **Galaxias · Sistemas**: cada planeta o sistema se renderiza como esfera 3D raytrazada por píxel [cero aristas *low poly*] con relieve, atmósfera, nubes, anillos opcionales o plasma estelar; si un pin tiene un planeta hijo vinculado, refleja su bioma, semilla, nubes y anillos.
  - En **Planeta · Regiones**: en vista 3D se renderiza como un **globo planetario esférico real** con relieve *normal-mapped* por píxel, reflejo especular oceánico, terminador día/noche, dispersión atmosférica Fresnel, capa de nubes con sombras, anillos opcionales y rutas en arco de gran círculo; en **2D Cenital** se despliega exactamente el mismo terreno en mapa cartográfico plano de alta nitidez.
- **Ciudad arquitectónica 3D en GPU**: edificios escalonados [podio, cuerpo, corona y aguja], fachadas con ventanas iluminadas generadas por píxel, oclusión ambiental en la base, río reflectante animado, muralla 3D con torreones y niebla atmosférica.
- **Controles nuevos en el generador planetario**: interruptor de nubes atmosféricas, interruptor de anillos planetarios y deslizador de intensidad de atmósfera Fresnel.

### v.2.1
- **Generador y visor de mapas 2D/3D multiescala [nueva pestaña «Mapas»]**: tres escalas anidadas de mayor a menor — **Galaxias · Sistemas** [espiral, barrada, anillo, cúmulo, estrellas, nebulosas, altura Z con líneas al plano], **Planeta · Regiones** [terreno procedural por ruido FBM, 5 paletas de bioma, mapa cartográfico 2D y malla topográfica 3D en relieve] y **Terreno · Ciudad** [trazado radial, retícula u orgánico, río, muralla y edificios/bloques extruidos en 3D].
- **Transición continua de zoom infinito**: girar la rueda acercando sobre un pin con submapa vinculado [o hacer doble clic] dispara una transición suave de zoom-in hacia la siguiente escala; alejar el zoom al máximo vuelve suavemente a la escala superior con migas de pan.
- **Cámara 2D cenital ↔ 3D picada / frontal**: cambio animado desde la barra superior u órbita libre con clic derecho / Mayús + arrastrar.
- **Integración completa con Archivo**: arrastrar fichas o carpetas desde la barra lateral directamente al mapa para crear pines vinculados, inspector lateral con altura Z, rutas, zonas/bloques 3D, imagen base opcional vía `ImageStore` [incluida en `.zip` y GC] y deshacer con `Ctrl+Z`.

### v.2.0
- **Almacenamiento separado de imágenes**: los binarios pasan al almacén `images` de IndexedDB v2 y el objeto `db` guarda únicamente referencias `img:<id>` [hash SHA-256 truncado a 32 caracteres hex] con deduplicación automática.
- **Procesamiento y variantes**: genera `thumb` [320 px] y `med` [960 / 1200 / 1600 px] en WebP calidad 0,82 conservando transparencia y sin ampliar imágenes pequeñas; los GIF animados se conservan sin recodificar en `med`. Concurrencia máxima de 2 archivos con progreso en toast.
- **Hidratación y rendimiento**: caché LRU de 300 ObjectURLs con revocación al expulsar, carga diferida con `IntersectionObserver` y actualización puntual de `<image>` en el SVG de cronología mediante `urlSync` sin redibujar el lienzo.
- **Migración automática de v.1.9**: detecta cadenas `data:image/` al arrancar o al importar un `.json` antiguo y ofrece «Exportar copia y convertir», «Convertir» o «Ahora no» con barra de progreso idempotente.
- **Exportar en 3 modos e importar `.zip`/`.json`**:
  - Proyecto completo [`.zip`] generado sin librerías externas [modo *store* con CRC32]: `datos.json`, `manifest.json` y carpeta `imagenes/`.
  - Solo datos [`.json` ligero] con aviso de que las imágenes no viajan en el archivo.
  - JSON compatible con imágenes incrustadas y aviso si supera 50 MB estimados.
  - Importación compatible con `.zip` [*store* y *deflate* vía `DecompressionStream`], `.json` de referencias [con marcador «Imagen no disponible» si falta alguna] y `.json` heredado en base64.
- **Panel «Imágenes»**: estadísticas por variante, cuota del navegador [`navigator.storage.estimate`], interruptor «Conservar originales», selector de tamaño mediano, solicitud de `navigator.storage.persist` en la primera subida y limpieza manual «Quitar imágenes sin uso» [GC con confirmación].
- **Carga masiva y visor ampliado**: arrastrar y soltar en portada y bloques de imagen/galería, pegar con `Ctrl+V`, reordenar miniaturas de galería con `←`/`→` sin recodificar y visor lightbox accesible por teclado.
- **Arrastrar fichas al Árbol de relaciones**: al estar en la pestaña Árbol de relaciones, puedes arrastrar fichas [o carpetas completas] directamente desde la barra lateral al lienzo y se colocarán en la posición exacta donde las sueltes, manteniendo el resto de controles [selector `+ Desde ficha…`, reordenado en la barra lateral y deshacer con `Ctrl+Z`].
- **Correcciones rápidas**: sustitución de `prompt` en `tree.js` por el modal reutilizable `askText`, referencias compartidas sin copia al crear ficha desde un evento, normalización estricta de campos de imagen, manejo de bloqueo de versión en IndexedDB y actualización de `APP_VERSION` a `v.2.0`.

### v.1.9
- El editor de contenido modular adopta un diseño limpio sin tarjetas ni recuadros permanentes alrededor de cada bloque, con herramientas discretas y barra inferior de inserción [texto, imagen, galería, cita y tabla].
- Al añadir una imagen o galería se abre directamente el selector de archivos.
- Los bloques de texto enriquecido reconocen menciones automáticas y enlaces explícitos `[[Nombre]]` preservando formato, se incluyen en backlinks y grafo, y se actualizan al renombrar fichas.

### v.1.5
- El antiguo árbol pasa a esquemas de relaciones independientes [migración automática desde `v.1.4`], con cuatro tiradores `+`, tipos de relación ampliados/personalizados, inspector lateral, búsqueda, filtros, selección múltiple, zoom, organización automática y deshacer.

## Decisiones de diseño y compatibilidad

1. **Scripts clásicos**: se mantienen `<script src="js/...">` en orden [sin `type="module"`] para abrir `index.html` directamente desde disco [`file://`] y en Electron.
2. **Hash alternativo sin `crypto.subtle`**: si un entorno `file://` restringe `crypto.subtle`, `js/images.js` usa `cyrb53` con dos semillas más la longitud del archivo hasta completar 32 caracteres hex [suficiente para deduplicación local, con menor resistencia criptográfica a colisiones que SHA-256].
3. **Importación segura de `.zip`**: antes de confirmar la sustitución del proyecto, `ImageStore.peekZip` lee solo `datos.json` para mostrar el resumen; si el usuario cancela, no se escribe ninguna imagen en IndexedDB.
4. **Reordenado en galería**: se han añadido botones `←` y `→` por miniatura en edición para cambiar el orden de las referencias sin recodificar ni interferir con el arrastre de archivos externos.

## Preparación para Electron [diseño futuro]

Toda lectura y escritura de binarios de imagen pasa exclusivamente por `ImageStore` en `js/images.js`. Ningún otro módulo accede al almacén `images` de IndexedDB. Cuando la app se empaquete con Electron [tarea `T-005` en `TODO.md`], bastará con añadir una implementación alternativa de `ImageStore` respaldada por una carpeta de proyecto [`datos.json` + `imagenes/`] mediante un puente seguro `preload` + IPC, sin tocar las vistas ni la lógica de negocio.
