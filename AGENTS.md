# AGENTS.md — Guía para agentes de IA en Proyecto-Archivo-Lore

Guía operativa para cualquier agente de IA [Gemini, ChatGPT/Codex, Claude, Cursor u otros] que trabaje sobre **Proyecto-Archivo-Lore** [versión base verificada: `v.2.9`].

> **En 60 segundos:** (1) lee `README.md` [*Historial de cambios*] y `TODO.md`; (2) reclama tu tarea en la sección **En curso**; (3) haz cambios mínimos y localizados; (4) ejecuta `node tools/check.js`: debe terminar en «todo correcto»; (5) entrega los archivos completos con informe, y actualiza `TODO.md` y `README.md`.

---

## 1. Resumen del proyecto y filosofía

**Archivo** [`Proyecto-Archivo-Lore`] es una wiki local de worldbuilding de ciencia ficción con fichas modulares, enlaces internos `[[Nombre]]`, menciones automáticas, backlinks, cronología interactiva, grafo de conexiones, árbol de relaciones, mapas multiescala 2D/3D con WebGL 2 nativo, gestor de perfiles segmentados, centro multimedia [imágenes, vídeo, audio y visor 3D `.glb`/`.obj`], buscador global `Ctrl+K` y exportación de códice a PDF/HTML imprimible.

Principios irrenunciables:
- **100 % local y privado:** debe abrirse con doble clic en `index.html` [`file://`] y funcionar sin servidor, sin conexión y, a futuro, empaquetada en Electron.
- **Cero dependencias externas:** sin frameworks, sin empaquetadores, sin CDN ni peticiones de red externas.
- **Datos bajo control del usuario:** almacenamiento local en IndexedDB v3 con sincronización opcional en disco dentro de `profiles/<id>/` y exportación portable en `.zip` / `.json` / PDF.

---

## 2. Mapa de módulos y orden de carga obligatorio

### Orden de carga obligatorio en `index.html`

1. `js/types.js`
2. `js/storage.js`
3. `js/images.js`
4. `js/media.js`
5. `js/state.js`
6. `js/profiles.js`
7. `js/wiki.js`
8. `js/sidebar.js`
9. `js/entries.js`
10. `js/timeline.js`
11. `js/graph.js`
12. `js/tree.js`
13. `js/maps-gl.js`
14. `js/maps.js`
15. `js/types-manager.js`
16. `js/global-search.js`
17. `js/pdf-export.js`
18. `js/main.js`

> **Advertencia crítica:** `js/images.js` y `js/media.js` cargan **ANTES** que `js/state.js`; `js/profiles.js` carga **DESPUÉS**. No reordenar scripts sin pasar las verificaciones del apartado 6.

### Tabla de módulos y dependencias

La columna **Necesita al cargar** refleja únicamente lo que se ejecuta de forma síncrona al evaluar el archivo [verificado en código y por prueba de omisión módulo a módulo en entorno simulado]. Si un módulo se modifica para consultar el DOM real al arrancar, esa prueba mínima no lo detectaría por sí sola. Que 15 de los 18 scripts no exijan nada al cargar da margen real al dividir archivos grandes como `js/maps.js` o `js/entries.js` [`T-001`].

| Orden | Archivo | Responsabilidad | Necesita al cargar | Usa en ejecución |
|---:|---|---|---|---|
| 1 | `js/types.js` | Tipos base, colores, relaciones, iconos SVG/emoji, contraste WCAG y saneado de SVG. | Nada | Nada |
| 2 | `js/storage.js` | IndexedDB v3 [almacenes `state`, `images`, `media`], respaldo `localStorage`, estado y `toast`. | Nada | `state.js`, `profiles.js` |
| 3 | `js/images.js` | `ImageStore` [deduplicación SHA-256/`cyrb53`, WebP, caché LRU, ZIP nativo, GC], visor lightbox y modal `askText`. | Nada | `storage.js`, `media.js`, `state.js`, `profiles.js` |
| 4 | `js/media.js` | `MediaStore` [carpeta `media/`, rutas relativas, File System Access API, respaldo IDB `media`] y visor 3D WebGL 2 [`.glb`/`.obj`]. | Nada | `types.js`, `storage.js`, `images.js`, `state.js`, `profiles.js`, `main.js` |
| 5 | `js/state.js` | Estado global [`db`, `cur`, `tab`, etc.], `emptyDB`, `normalizeDB`, helpers `$`, `esc`, `uid`, orden unificado y plantillas. | `types.js` [en `let db = emptyDB()`] | `types.js`, `media.js` |
| 6 | `js/profiles.js` | `ProfileStore`, segmentación por tipo en `profiles/<id>/data/*.json`, espejo `bundle.js`, auto-sincronización y modal de perfiles. | Nada | `types.js`, `storage.js`, `images.js`, `media.js`, `state.js`, `main.js` |
| 7 | `js/wiki.js` | Enlaces `[[Nombre]]`, menciones automáticas, backlinks, tooltips, modal de ficha pendiente y autocompletado. | `state.js` [directa: `$`], `types.js` [transitiva vía `state.js`*] | `types.js`, `storage.js`, `state.js`, `sidebar.js`, `timeline.js`, `main.js` |
| 8 | `js/sidebar.js` | Cambio de pestañas [`moveInd`, `markTab`, `go`], lista lateral y borrado con confirmación. | Nada | `types.js`, `storage.js`, `state.js`, `wiki.js`, `graph.js`, `maps.js`, `main.js` |
| 9 | `js/entries.js` | Lectura editorial/cósmica, pestañas, pantalla dividida, conexiones y editor modular con portada encuadrable. | Nada | `types.js`, `storage.js`, `images.js`, `media.js`, `state.js`, `wiki.js`, `sidebar.js`, `timeline.js`, `graph.js`, `tree.js`, `maps.js`, `types-manager.js`, `main.js` |
| 10 | `js/timeline.js` | Cronología interactiva SVG, popover de eventos, lista lateral y pila de deshacer. | Nada | `types.js`, `storage.js`, `images.js`, `media.js`, `state.js`, `wiki.js`, `sidebar.js`, `main.js` |
| 11 | `js/graph.js` | Grafo interactivo de 4 fuentes, física, búsqueda, panel lateral y animaciones. | Nada | `types.js`, `storage.js`, `state.js`, `wiki.js`, `sidebar.js`, `timeline.js`, `tree.js`, `main.js` |
| 12 | `js/tree.js` | Árbol de relaciones con tableros múltiples, tarjetas editoriales/clásicas, drag & drop, inspector y deshacer. | Nada | `types.js`, `storage.js`, `images.js`, `state.js`, `sidebar.js`, `main.js` |
| 13 | `js/maps-gl.js` | Motor WebGL 2 nativo [shaders GLSL ES 3.00] para galaxias, globo planetario FBO 2048×1024 con anillos 3D y ciudad 3D. | Nada | `types.js`, `images.js` |
| 14 | `js/maps.js` | Visor/editor multiescala [Galaxia → Planeta → Ciudad], proyección esférica, zoom infinito, HUD 2D y respaldo Canvas 2D. | Nada | `types.js`, `storage.js`, `images.js`, `media.js`, `state.js`, `sidebar.js`, `graph.js`, `maps-gl.js`, `main.js` |
| 15 | `js/types-manager.js` | Gestor modal de tipos personalizados, biblioteca de iconos/SVG y plantillas por tipo. | Nada | `types.js`, `storage.js`, `state.js`, `main.js` |
| 16 | `js/global-search.js` | Paleta de búsqueda global y acciones rápidas [`Ctrl+K`]. | Nada | `types.js`, `media.js`, `state.js`, `profiles.js`, `wiki.js`, `timeline.js`, `tree.js`, `maps.js`, `pdf-export.js`, `main.js` |
| 17 | `js/pdf-export.js` | Exportador de códice maquetado para PDF / HTML imprimible [alcance, orden, tema oscuro/claro, apéndice]. | Nada | `storage.js`, `images.js`, `state.js`, `wiki.js`, `sidebar.js`, `entries.js`, `timeline.js`, `graph.js`, `main.js` |
| 18 | `js/main.js` | Orquestación, eventos de interfaz, drag & drop lateral, tema, modo foco, exportar/importar y arranque multiperfil. | `types.js`, `state.js`, `wiki.js`, `sidebar.js`, `types-manager.js` [y en el arranque asíncrono inmediato: `profiles.js`, `storage.js`, `entries.js`, `images.js`] | `storage.js`, `images.js`, `media.js`, `state.js`, `profiles.js`, `sidebar.js`, `entries.js`, `timeline.js`, `graph.js`, `maps.js`, `pdf-export.js` |

*\*Nota sobre `js/wiki.js`:* en carga síncrona solo llama directamente a `$` [`js/state.js`, línea 521] en `#wiki-tip` y `#ac-pop`. Sin embargo, como `js/state.js` ejecuta `let db = emptyDB()` en la línea 458 antes de declarar `$`, omitir `js/types.js` interrumpe `js/state.js` y hace fallar `js/wiki.js` por dependencia transitiva. Además, `js/wiki.js` usa `badgeFg` de `js/types.js` en ejecución.

*Cómo se mantiene esta tabla:* la columna **Necesita al cargar** se puede regenerar y comprobar con `node tools/check.js --deps` [al verificarla coincidía con la tabla: solo `state.js`, `wiki.js` y `main.js` exigen algo al evaluarse]. La columna **Usa en ejecución** es orientativa y **no** se mide automáticamente. Si añades, divides o reordenas scripts, actualiza esta tabla y el orden de carga.

---

## 3. Reglas técnicas innegociables

1. **Scripts clásicos puros:** sin `type="module"`, sin librerías externas, sin CDN y sin peticiones de red externas.
2. **Idioma:** toda la interfaz, mensajes de error, toasts, documentación y comentarios de código van en español.
3. **Prohibiciones explícitas:**
   - Prohibido `prompt()`. Usa siempre `askText(...)` [`js/images.js`].
   - Prohibido añadir nuevos `alert()` bloqueantes. Usa `showToast(...)` o modales propios.
   - Prohibido guardar imágenes o archivos multimedia en `localStorage`.
4. **Aislamiento de IndexedDB:** `js/storage.js` gestiona la base `archivo-lore-v1-idb` [versión `3`] con los almacenes `state`, `images` y `media`.
   - Todo acceso al almacén `images` pasa exclusivamente por `ImageStore` [`js/images.js`].
   - Todo acceso al almacén `media` pasa exclusivamente por `MediaStore` [`js/media.js`].
   - Ningún otro módulo puede referenciar `IMAGES_STORE_NAME`, `MEDIA_STORE_NAME` ni abrir transacciones directas sobre esos almacenes.
5. **Versionado y migración de datos:** cualquier cambio en el esquema de IndexedDB o en la forma del objeto `db` obliga a subir `DB_VERSION` [si afecta a IndexedDB], normalizar en `normalizeDB` [`js/state.js`], escribir migración segura y conservar compatibilidad con respaldos antiguos [incluidos `v.1.9` con `data:image/`].
6. **Registro obligatorio de campos de imagen/multimedia:** todo campo nuevo que almacene una referencia de imagen **debe** añadirse a `visitImageFields` en `js/images.js` [y a `visitAllMediaFields` en `js/media.js` si acepta rutas `media/`], porque la recolección de basura [`ImageStore.gc` / `MediaStore.gc`] borra definitivamente cualquier archivo no visitado.

---

## 4. Privacidad y Git

- **Regla en `.gitignore`:** el repositorio ignora `profiles/*` con excepciones explícitas únicamente para `!profiles/index.json`, `!profiles/index.js` y `!profiles/default/`.
- **Prohibido subir material privado:** nunca incluir datos personales, fichas privadas de universos del usuario, imágenes privadas ni copias de seguridad [`.zip` o `.json` de respaldo] en el repositorio público.
- **Carpeta `.git/`:** al entregar paquetes `.zip` actualizados, no incluir ni sobrescribir `.git/`.
- **Copias de seguridad:** `.gitignore` ignora `archivo-lore-copia-*.json`; no renombrar un respaldo para saltarse esa regla.
- **Git LFS:** `.gitattributes` aplica LFS a vídeo, audio, modelos 3D e imágenes `.png`/`.jpg`/`.jpeg`/`.webp`/`.gif`, tanto en `media/` [raíz] como en `profiles/**/media/`.
- **Política oficial de `media/` frente a `profiles/<id>/media/` [`T-004` resuelta]:** la ruta multimedia oficial de cada mundo es `profiles/<id>/media/` [ignorada en Git salvo `default`]. La carpeta raíz `media/` queda como **legado**, ignorada en Git salvo los `.gitkeep` de `{images,videos,audio,models}/`, conservando las reglas Git LFS en `.gitattributes` como salvaguarda y el respaldo de lectura en `js/media.js` para no romper rutas relativas `media/...` ya guardadas sin migración. Al vincular directamente `media/`, la interfaz avisa al usuario de que es legado.

---

## 5. Protocolo de trabajo para cada tarea

1. **Leer primero** `README.md` [*Historial de cambios*] y `TODO.md` antes de proponer cambios.
2. **Proponer un plan corto** [archivos afectados, enfoque y riesgos] antes de editar nada.
3. **Cambios mínimos y localizados:** no refactorizar código ajeno a la tarea ni tocar módulos sin relación directa.
4. **Ejecutar las verificaciones** del apartado 6 antes de dar la tarea por terminada.
5. **Versionar y documentar**, según lo que se haya tocado:
   - **Si cambia `js/`, `styles.css` o `index.html`:** subir `APP_VERSION` en `js/main.js` y `#app-version` en `index.html`, y añadir en el historial del `README.md` una entrada `### v.X.Y · agente · AAAA-MM-DD`.
   - **Si solo cambia documentación o herramientas** [`README.md`, `AGENTS.md`, `TODO.md`, `tools/`]: **no** subir `APP_VERSION`; añadir la entrada con la versión vigente y la marca `[mantenimiento]`: `### v.X.Y · agente · AAAA-MM-DD [mantenimiento]`.
   - En ambos casos: el historial va de la versión más reciente a la más antigua, sin títulos repetidos, y la sección *Estructura* se actualiza si hay archivos nuevos. Las entradas anteriores al `2026-12-20` no indican agente ni fecha [son históricas].
6. **Entregar los archivos modificados completos**, nunca fragmentos ni parches incompletos.
7. **Actualizar `TODO.md`:** marcar la tarea `[x]` y moverla a **Hecho** con fecha, versión y agente.

---

## 6. Verificaciones obligatorias antes de entregar

Desde la raíz del proyecto, con Node 16 o superior:

```bash
node tools/check.js
```

Debe terminar con `RESULTADO: todo correcto` [código de salida 0]. Si hay errores, termina con código 1 e indica archivo y causa. **No se entrega nada con errores.**

**Qué comprueba:**

1. `index.html`: sin `type="module"`, sin recursos externos, y que cada `js/*.js` referenciado existe [avisa de los que existen y no se cargan].
2. Sintaxis de cada `js/*.js`.
3. Declaraciones globales duplicadas entre archivos [`const`, `let`, `var`, `class`, `function` y `async function`], sin falsos positivos con los shaders GLSL.
4. Que no queda ningún `prompt()`.
5. Arranque simulado: carga los scripts en el orden de `index.html` dentro de un entorno `vm` con DOM falso.
6. Que existen los globales esperados [`emptyDB`, `normalizeDB`, `ImageStore`, `MediaStore`, `ProfileStore`] y que `normalizeDB(emptyDB())` funciona.

**Opciones:** `--deps` [mide qué scripts necesita cada módulo al cargar] y `--verbose` [muestra la consola de la app simulada].

**Reglas de uso:**

- Un **aviso** [⚠] no bloquea la entrega, pero hay que citarlo en el informe.
- Si añades un módulo que expone un global nuevo, añádelo a `GLOBALES_ESPERADOS` al inicio de `tools/check.js`.
- Si añades, divides o reordenas scripts, ejecuta `node tools/check.js --deps` y actualiza la tabla del apartado 2.
- Si una comprobación da un falso positivo, **no la desactives ni la debilites**: explícalo en el informe y deja que decida el usuario.
- Modificar `tools/check.js` cuenta como cambio de herramientas [ver apartado 5.5].
- Si no se puede ejecutar Node, decláralo en el informe como **«no verificado»**; no lo des por bueno.
- Comprobación mínima de emergencia [solo sintaxis]: `for f in js/*.js; do node --check "$f" || exit 1; done`.

**Límites:** el arranque es simulado. `check.js` **no** prueba WebGL, la interfaz, la interacción ni el rendimiento; eso sigue siendo lo «no probado» del apartado 7.

---

## 7. Informe de entrega

Cada entrega debe cerrar con un resumen breve que incluya obligatoriamente:
1. **Cambios por archivo** [qué se añadió, corrigió o eliminó en cada archivo].
2. **Decisiones tomadas** ante cualquier ambigüedad encontrada.
3. **Lista honesta de lo no probado** [WebGL 2 en GPU real, interfaz visual en navegador, interacciones de ratón/táctil, rendimiento con proyectos grandes, File System Access API en varios navegadores]. Nunca afirmar que algo funciona en navegador si no se ha probado en uno.
4. **Resultado de `node tools/check.js`:** pegar la línea final `RESULTADO: ...` y los avisos, si los hubo.

---

## 8. Qué NO hacer

- No cambiar el diseño visual [colores, tipografía, disposición] salvo que se pida explícitamente.
- No añadir dependencias externas, `npm` en el frontend ni imports ES modules.
- No borrar datos del usuario [fichas, perfiles, imágenes, mapas] sin confirmación explícita.
- No dejar código muerto, funciones huérfanas ni `console.log` de depuración.
- No renombrar `id`s del DOM ni claves guardadas en `db` / IndexedDB / `profile.json` sin migración.

---

## 9. Notas de compatibilidad

- **WebGL 2:** necesario para el renderizado en GPU de Mapas [`js/maps-gl.js`] y el visor de modelos 3D [`js/media.js`]. Mapas cuenta con respaldo automático en Canvas 2D [`js/maps.js`]; el visor 3D muestra aviso si WebGL 2 no está disponible.
- **File System Access API [`showDirectoryPicker`]:** solo disponible en navegadores basados en Chromium [Chrome, Edge, Opera, Brave] y entornos Electron configurados; en Firefox o Safari el usuario puede seguir usando IndexedDB y exportar/importar `.zip`.
- **Apertura directa `file://`:** por restricciones CORS de los navegadores sobre `fetch()` en `file://`, los perfiles se cargan desde los espejos autogenerados `profiles/<id>/bundle.js` y `profiles/index.js`. La **única fuente de verdad en disco** son `profiles/<id>/profile.json` + `data/*.json` [e `profiles/index.json`]; tras editar JSON a mano, regenerar los espejos con el botón del modal **Perfiles** o con `node tools/sync-bundles.js`. Los modelos 3D en `media/models/` requieren vincular la carpeta o abrir la app en `localhost` / GitHub Pages.

---

## 10. Convenciones

- **Nombres:** `camelCase` para funciones y variables, `UPPER_SNAKE_CASE` para constantes globales, `kebab-case` para clases CSS, atributos `data-*` y slugs de perfiles/archivos.
- **Comentarios:** en español, claros y concisos; encabezados de sección homogéneos en `js/` y `styles.css`.
- **Accesibilidad:** todos los controles nuevos deben ser operables con teclado [`Tab`, `Enter`, `Espacio`, `Esc`], incluir `aria-label` o `<label for="...">` asociado y respetar contraste legible en ambos temas [Editorial Dorado y Cósmico Violeta].
- **Tamaño de funciones:** evitar crear funciones nuevas de más de ~80 líneas; dividir en helpers pequeños con una sola responsabilidad.

---

## 11. Trabajo con varios agentes

Este proyecto puede alternar entre varios agentes [Gemini, ChatGPT/Codex, Claude, Cursor u otros] en sesiones y días distintos:

1. **Punto de partida real:** cada sesión parte de la última versión entregada del proyecto [el `.zip` o copia de repositorio más reciente aportada por el usuario] y **nunca asume cambios que no vea en los archivos**.
2. **Lectura de contexto:** antes de tocar nada, el agente lee `README.md` [sección *Historial de cambios*] y `TODO.md` para conocer exactamente qué hizo el agente anterior.
3. **Verificación previa:** ningún agente da por bueno un «hecho» ajeno; ejecuta las verificaciones del apartado 6 antes de construir encima.
4. **Reclamar una tarea:** al iniciar una tarea de `TODO.md`, moverla a la sección **En curso** anotando agente y fecha. Si ya existe otra tarea en curso que toque los mismos archivos, **avisar al usuario antes de continuar**.
5. **Un archivo, un agente:** evitar ediciones concurrentes sobre el mismo archivo; si hay conflicto, el usuario decide qué versión prevalece.
6. **Trazabilidad en el historial:** cada nueva entrada en `README.md` indica versión, agente y fecha con el formato `### v.X.Y · agente · AAAA-MM-DD`.
7. **Nota de relevo:** al terminar una sesión, dejar en el informe de entrega una nota breve de relevo indicando qué queda a medias, qué no se pudo probar y qué decisiones se tomaron.
8. **Archivos de instrucciones específicos de cada herramienta:** `AGENTS.md` es la **fuente única de verdad**. Algunas herramientas buscan nombres de archivo propios [por ejemplo `CLAUDE.md` en Claude Code o `GEMINI.md` en Gemini CLI — *comprobar en la documentación oficial de cada herramienta*]. Para no duplicar reglas, la creación de archivos puente mínimos `CLAUDE.md` y `GEMINI.md` que únicamente remitan a `AGENTS.md` queda registrada como tarea `T-009` en `TODO.md`.
9. **Mantenimiento de estos documentos:** cualquier agente puede corregir en `AGENTS.md` y `README.md` datos que haya **verificado** en el código [indicando cómo lo verificó en el informe]. Las prioridades y el contenido de `TODO.md` solo los cambia el usuario; el agente únicamente mueve sus propias tareas entre **En curso** y **Hecho**.
