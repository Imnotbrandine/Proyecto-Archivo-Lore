/* =====================================================================
   10. ORQUESTACION, EVENTOS DE INTERFAZ, DRAG & DROP, EXPORT/IMPORT
       Y ARRANQUE DE LA APLICACION
   ===================================================================== */
const APP_VERSION = "v.2.9.6";
let editorTabs = [];
let editorEditIds = new Set();
let editorActiveId = null;
let editorSplitMode = null; // null | vertical | horizontal
let editorPaneIds = [null, null];
let editorActivePane = 0;
let editorSplitRatio = 50;

function applyFocusMode(enabled) {
  const on = Boolean(enabled);
  document.body.classList.toggle("focus-mode", on);
  const btn = $("#focus-toggle");
  if (btn) {
    btn.classList.toggle("active", on);
    btn.setAttribute("aria-pressed", on ? "true" : "false");
    btn.title = on
      ? "Salir del modo foco y mostrar barra lateral [Ctrl+\]"
      : "Modo foco: ocultar barra lateral [Ctrl+\]";
  }
  requestAnimationFrame(() => {
    moveInd();
    if (tab === "timeline" && $("#tline")) tlRender();
    if (tab === "graph" && $("#net")) updNet();
    if (tab === "maps" && typeof resizeMapCanvas === "function") resizeMapCanvas();
  });
}

function toggleFocusMode() {
  const next = !document.body.classList.contains("focus-mode");
  db.settings.focusMode = next;
  applyFocusMode(next);
  scheduleSave();
  showToast(next ? "Modo foco activado [Ctrl+\ para salir]" : "Barra lateral visible");
}

function applyTheme(themeName) {
  const next = themeName === "cosmic" ? "cosmic" : "editorial";
  document.documentElement.dataset.theme = next;
  const lbl = $("#theme-toggle-lbl");
  const btn = $("#theme-toggle");
  if (lbl) lbl.textContent = next === "editorial" ? "Editorial Dorado" : "Cósmico Violeta";
  if (btn) {
    btn.classList.toggle("is-editorial", next === "editorial");
    btn.title = next === "editorial"
      ? "Estilo actual: Editorial Dorado · Clic para comparar con Cósmico Violeta"
      : "Estilo actual: Cósmico Violeta · Clic para cambiar a Editorial Dorado";
  }
}

function toggleAppTheme() {
  const next = isEditorialTheme() ? "cosmic" : "editorial";
  db.settings.theme = next;
  applyTheme(next);
  scheduleSave();
  render();
  requestAnimationFrame(() => moveInd());
  showToast(next === "editorial" ? "Estilo Editorial Dorado activado" : "Estilo Cósmico Violeta activado");
}

function updateHeaderTitle() {
  const titleEl = $("#app-title");
  const versionEl = $("#app-version");
  if (titleEl) titleEl.textContent = db.settings?.appTitle || "Archivo";
  if (versionEl) versionEl.textContent = APP_VERSION;
}

function beginHeaderTitleEdit() {
  const current = $("#app-title");
  if (!current || current.dataset.editing === "true") return;
  const value = db.settings?.appTitle || "Archivo";
  const input = document.createElement("input");
  input.type = "text";
  input.value = value;
  input.maxLength = 48;
  input.className = "app-title-input";
  input.setAttribute("aria-label", "Nombre de la aplicación");
  input.dataset.headerTitleInput = "true";
  current.replaceWith(input);
  input.focus();
  input.select();
  let cancelled = false;
  let finished = false;
  const finish = save => {
    if (finished || !input.isConnected) return;
    finished = true;
    if (save && !cancelled) {
      const next = input.value.trim().slice(0, 48);
      db.settings.appTitle = next || "Archivo";
      scheduleSave(true);
    }
    const span = document.createElement("span");
    span.id = "app-title";
    span.className = "app-title";
    span.setAttribute("role", "button");
    span.tabIndex = 0;
    span.title = "Haz clic para cambiar el nombre";
    span.textContent = db.settings?.appTitle || "Archivo";
    bindHeaderTitleEvents(span);
    input.replaceWith(span);
  };
  input.addEventListener("keydown", ev => {
    if (ev.key === "Enter") { ev.preventDefault(); finish(true); }
    if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); cancelled = true; finish(false); }
  });
  input.addEventListener("blur", () => finish(true), { once: true });
}

function bindHeaderTitleEvents(el) {
  if (!el) return;
  el.addEventListener("click", beginHeaderTitleEdit);
  el.addEventListener("keydown", ev => {
    if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); beginHeaderTitleEdit(); }
  });
}
bindHeaderTitleEvents($("#app-title"));

function render() {
  updateHeaderTitle();
  renderList();
  renderMain();
}

function ensureEditorTab(id) {
  if (!byId(id)) return;
  if (!editorTabs.includes(id)) editorTabs.push(id);
}

function focusEntryEditorField() {
  const pane = editorActivePane === 1 ? "1" : "0";
  const field = document.querySelector(`.editor-pane[data-pane="${pane}"] [data-editor-field="f-name"]`);
  field?.focus();
}

function openEntry(id, startEditing = false, clearHistory = true) {
  if (!byId(id)) return;
  if (clearHistory) navHistory = [];
  cur = id;
  ensureEditorTab(id);
  if (editorSplitMode) {
    const otherPane = 1 - editorActivePane;
    if (editorPaneIds[otherPane] === id) {
      const previousId = editorPaneIds[editorActivePane];
      editorPaneIds[editorActivePane] = id;
      editorPaneIds[otherPane] = previousId;
    } else {
      editorPaneIds[editorActivePane] = id;
    }
  } else {
    editorPaneIds = [id, null];
  }
  editorActiveId = id;
  if (startEditing) editorEditIds.add(id);
  else editorEditIds.delete(id);
  edit = editorEditIds.has(id);

  if (tab === "entries") {
    render();
    const activePaneEl = document.querySelector(`.editor-pane[data-pane="${editorActivePane}"] .entry-pane-content`);
    if (activePaneEl) activePaneEl.scrollTop = 0;
    else $("#main").scrollTop = 0;
    if (startEditing) focusEntryEditorField();
  } else {
    go("entries", () => {
      const activePaneEl = document.querySelector(`.editor-pane[data-pane="${editorActivePane}"] .entry-pane-content`);
      if (activePaneEl) activePaneEl.scrollTop = 0;
      else $("#main").scrollTop = 0;
      if (startEditing) focusEntryEditorField();
    });
  }
}

function openTl(id) {
  if (curTl !== id) {
    curTl = id;
    tlTv = null;
    tlPopId = null;
    tlUndo = [];
    tlUndoForId = id;
  }
  if (tab === "timeline") render();
  else go("timeline");
}

function createEntry(folder = "", initialTypeId = "") {
  navHistory = [];
  const filterType = $("#tf")?.value || "";
  const chosenTypeId = initialTypeId || (filterType && filterType !== "__timeline__" ? filterType : "otro");
  const tObj = getType(chosenTypeId);
  const e = {
    id: uid(),
    name: "",
    typeId: tObj.id,
    type: tObj.label,
    year: "",
    tags: "",
    aliases: "",
    autoMention: true,
    body: "",
    folder,
    img: "",
    imgPos: 25,
    imgCaption: "",
    order: nextOrderIn(folder)
  };
  applyTypeTemplateToEntry(e, tObj, false);
  db.entries.push(e);
  scheduleSave();
  cur = e.id;
  editorEditIds.add(e.id);
  edit = true;
  ensureEditorTab(e.id);
  editorActiveId = e.id;
  if (editorSplitMode) editorPaneIds[editorActivePane] = e.id;
  else editorPaneIds = [e.id, null];
  if (tab === "entries") {
    render();
    focusEntryEditorField();
  } else {
    go("entries", focusEntryEditorField);
  }
}

function createTimeline() {
  const tl = { id: uid(), name: "Nueva línea temporal", from: -1000, to: 1000, folder: "", events: [], order: nextOrderIn("") };
  db.timelines.push(tl);
  scheduleSave();
  openTl(tl.id);
}

/* =====================================================================
   10. EVENTOS DE INTERFAZ, ARRASTRAR Y SOLTAR UNIFICADO, EXPORTAR/IMPORTAR
   ===================================================================== */
$("#q").oninput = renderList;
$("#tf").onchange = renderList;
$("#new").onclick = () => createEntry("");
$("#newt").onclick = createTimeline;
$("#newf").onclick = () => {
  $("#q").value = "";
  $("#tf").value = "";
  const f = { id: uid(), name: "Nueva carpeta", open: true, order: nextOrderIn("") };
  db.folders.push(f);
  renaming = f.id;
  scheduleSave();
  renderList();
};

$("#main").addEventListener("scroll", hideWikiTip);

[["t1", "entries"], ["t2", "timeline"], ["t3", "graph"], ["t4", "tree"], ["t5", "maps"]].forEach(([id, key]) => {
  $("#" + id).onclick = () => go(key);
});

const LST = $("#list");

LST.onclick = ev => {
  if (ev.target.closest(".fin")) return;

  const delItemBtn = ev.target.closest("[data-del-item]");
  if (delItemBtn) {
    ev.stopPropagation();
    if (delItemBtn.dataset.delKind === "t") confirmDeleteTimeline(delItemBtn.dataset.delItem);
    else confirmDeleteEntry(delItemBtn.dataset.delItem);
    return;
  }

  const addBtn = ev.target.closest("[data-add]");
  if (addBtn) {
    ev.stopPropagation();
    const f = folderById(addBtn.dataset.add);
    if (f) { f.open = true; createEntry(f.id); }
    return;
  }

  const delBtn = ev.target.closest("[data-del]");
  if (delBtn) {
    ev.stopPropagation();
    const f = folderById(delBtn.dataset.del);
    if (!f) return;
    const parentFid = f.parentId || "";
    const parentObj = parentFid ? folderById(parentFid) : null;
    const subFolders = db.folders.filter(sf => (sf.parentId || "") === f.id);
    const inside = getFolderItemRefs(f.id);
    const count = inside.length;
    const destLabel = parentObj ? `la carpeta «${parentObj.name}»` : "la raíz";
    const msg = count
      ? `¿Eliminar la carpeta «${f.name}»? Sus ${count} elementos pasarán a ${destLabel}.`
      : `¿Eliminar la carpeta vacía «${f.name}»?`;
    if (confirm(msg)) {
      let nextOrd = nextOrderIn(parentFid);
      subFolders.forEach(sf => { sf.parentId = parentFid; sf.order = nextOrd; nextOrd += 10; });
      inside.forEach(r => {
        if (r.kind === "f") {
          r.obj.parentId = parentFid;
        } else {
          r.obj.folder = parentFid;
        }
        r.obj.order = nextOrd;
        nextOrd += 10;
      });
      db.folders = db.folders.filter(x => x !== f);
      scheduleSave(true);
      refreshTypeFilterSelect();
      render();
      showToast("Carpeta eliminada");
    }
    return;
  }

  const fh = ev.target.closest(".fh");
  if (fh) {
    const li = fh.parentElement;
    const f = folderById(li.dataset.f);
    if (!f) return;
    f.open = f.open === false;
    li.classList.toggle("shut", f.open === false);
    scheduleSave();
    return;
  }

  const item = ev.target.closest("li.it");
  if (item) {
    if (item.dataset.k === "t") openTl(item.dataset.id);
    else openEntry(item.dataset.id, false, true);
  }
};

LST.ondblclick = ev => {
  const fn = ev.target.closest(".fn");
  if (fn) {
    renaming = fn.closest(".fold").dataset.f;
    renderList();
    return;
  }
  const item = ev.target.closest("li.it");
  if (item && item.dataset.k === "e") {
    openEntry(item.dataset.id, true, true);
  }
};

LST.addEventListener("focusout", ev => {
  if (!ev.target.classList.contains("fin") || !renaming) return;
  const f = folderById(renaming);
  renaming = null;
  if (f && ev.target.value.trim()) f.name = ev.target.value.trim();
  scheduleSave();
  render();
});

LST.addEventListener("keydown", ev => {
  if (!ev.target.classList.contains("fin")) return;
  if (ev.key === "Enter") ev.target.blur();
  if (ev.key === "Escape") { renaming = null; renderList(); }
});

function clearDragMarkers() {
  LST.classList.remove("rootover");
  LST.querySelectorAll(".over, .drop-before, .drop-after").forEach(el => {
    el.classList.remove("over", "drop-before", "drop-after");
  });
}

function getParentFolderIdOfElement(el) {
  const outerFold = el?.parentElement?.closest(".fold");
  return outerFold ? (outerFold.dataset.f || "") : "";
}

function computeDropPlan(ev, info) {
  if (!info) return null;

  const it = ev.target.closest("li.it");
  if (it) {
    if (info.kind === it.dataset.k && info.id === it.dataset.id) return null;
    const parentFold = it.closest(".fold");
    const containerFolderId = parentFold ? (parentFold.dataset.f || "") : "";
    if (info.kind === "f" && isFolderOrDescendant(info.id, containerFolderId)) return null;
    const rect = it.getBoundingClientRect();
    const before = ev.clientY < rect.top + rect.height / 2;
    return {
      mode: before ? "before" : "after",
      targetKind: it.dataset.k,
      targetId: it.dataset.id,
      containerFolderId,
      el: it,
      cls: before ? "drop-before" : "drop-after"
    };
  }

  const fh = ev.target.closest(".fh");
  if (fh) {
    const fold = fh.parentElement;
    const fid = fold.dataset.f;
    if (info.kind === "f" && info.id === fid) return null;
    const rect = fh.getBoundingClientRect();
    const relY = (ev.clientY - rect.top) / Math.max(1, rect.height);
    const parentOfFold = getParentFolderIdOfElement(fold);

    if (info.kind === "f") {
      if (isFolderOrDescendant(info.id, fid)) return null;
      // Zona central/inferior -> anidar carpeta dentro de la carpeta destino
      if (relY >= 0.25 && relY <= 0.85) {
        return { mode: "into", folderId: fid, el: fold, cls: "over" };
      }
      const before = relY < 0.25;
      return {
        mode: before ? "before" : "after",
        targetKind: "f",
        targetId: fid,
        containerFolderId: parentOfFold,
        el: fold,
        cls: before ? "drop-before" : "drop-after"
      };
    }

    const isOpen = !fold.classList.contains("shut");
    if (relY < 0.22) {
      return {
        mode: "before",
        targetKind: "f",
        targetId: fid,
        containerFolderId: parentOfFold,
        el: fold,
        cls: "drop-before"
      };
    }
    if (!isOpen && relY > 0.78) {
      return {
        mode: "after",
        targetKind: "f",
        targetId: fid,
        containerFolderId: parentOfFold,
        el: fold,
        cls: "drop-after"
      };
    }
    return { mode: "into", folderId: fid, el: fold, cls: "over" };
  }

  const fold = ev.target.closest(".fold");
  if (fold) {
    const fid = fold.dataset.f;
    const rect = fold.getBoundingClientRect();
    const parentOfFold = getParentFolderIdOfElement(fold);
    if (info.kind === "f") {
      if (info.id === fid || isFolderOrDescendant(info.id, fid)) return null;
      if (rect.bottom - ev.clientY <= 10) {
        return {
          mode: "after",
          targetKind: "f",
          targetId: fid,
          containerFolderId: parentOfFold,
          el: fold,
          cls: "drop-after"
        };
      }
      return { mode: "into", folderId: fid, el: fold, cls: "over" };
    }
    if (rect.bottom - ev.clientY <= 10) {
      return {
        mode: "after",
        targetKind: "f",
        targetId: fid,
        containerFolderId: parentOfFold,
        el: fold,
        cls: "drop-after"
      };
    }
    return { mode: "into", folderId: fid, el: fold, cls: "over" };
  }

  // Soltar en espacio vacio de la lista lateral -> mover al nivel raiz
  const topRows = Array.from(LST.querySelectorAll(":scope > li.it, :scope > li.fold"));
  if (!topRows.length) return { mode: "root-end", el: LST, cls: "rootover" };

  for (const row of topRows) {
    const r = row.getBoundingClientRect();
    if (ev.clientY < r.top + Math.min(8, r.height * 0.25)) {
      const targetKind = row.classList.contains("fold") ? "f" : row.dataset.k;
      const targetId = row.classList.contains("fold") ? row.dataset.f : row.dataset.id;
      if (info.kind === "f" && info.id === targetId) return null;
      return {
        mode: "before",
        targetKind,
        targetId,
        containerFolderId: "",
        el: row,
        cls: "drop-before"
      };
    }
  }
  const lastRow = topRows[topRows.length - 1];
  const targetKind = lastRow.classList.contains("fold") ? "f" : lastRow.dataset.k;
  const targetId = lastRow.classList.contains("fold") ? lastRow.dataset.f : lastRow.dataset.id;
  if (info.kind === "f" && info.id === targetId) return null;
  return {
    mode: "root-end",
    targetKind,
    targetId,
    containerFolderId: "",
    el: LST,
    cls: "rootover"
  };
}

function applyDropPlan(info, plan) {
  if (!info || !plan) return false;

  if (info.kind === "f") {
    const fObj = folderById(info.id);
    if (!fObj) return false;

    if (plan.mode === "into") {
      const targetFolder = folderById(plan.folderId);
      if (!targetFolder || isFolderOrDescendant(fObj.id, targetFolder.id)) return false;
      fObj.parentId = targetFolder.id;
      targetFolder.open = true;
      const refs = getFolderItemRefs(targetFolder.id).filter(r => !(r.kind === "f" && r.id === fObj.id));
      refs.push({ kind: "f", id: fObj.id, obj: fObj });
      reindexRefs(refs);
      return true;
    }

    const destParentId = (plan.mode === "root-start" || plan.mode === "root-end")
      ? ""
      : (plan.containerFolderId && folderById(plan.containerFolderId) ? plan.containerFolderId : "");

    if (destParentId && isFolderOrDescendant(fObj.id, destParentId)) return false;

    fObj.parentId = destParentId;
    if (destParentId) {
      const pFolder = folderById(destParentId);
      if (pFolder) pFolder.open = true;
    }

    const destRefs = (destParentId ? getFolderItemRefs(destParentId) : getRootRefs())
      .filter(r => !(r.kind === "f" && r.id === fObj.id));
    const draggedRef = { kind: "f", id: fObj.id, obj: fObj };

    if (plan.mode === "root-start") destRefs.unshift(draggedRef);
    else if (plan.mode === "root-end") destRefs.push(draggedRef);
    else {
      const idx = destRefs.findIndex(r => r.kind === plan.targetKind && r.id === plan.targetId);
      if (idx === -1) destRefs.push(draggedRef);
      else destRefs.splice(plan.mode === "before" ? idx : idx + 1, 0, draggedRef);
    }
    reindexRefs(destRefs);
    return true;
  }

  const item = anyItem(info.id);
  if (!item) return false;
  const draggedRef = { kind: info.kind, id: item.id, obj: item };

  if (plan.mode === "into") {
    const folder = folderById(plan.folderId);
    if (!folder) return false;
    item.folder = folder.id;
    folder.open = true;
    const refs = getFolderItemRefs(folder.id).filter(r => !(r.kind === info.kind && r.id === info.id));
    refs.push(draggedRef);
    reindexRefs(refs);
    return true;
  }

  const destFolderId = (plan.mode === "root-start" || plan.mode === "root-end")
    ? ""
    : (plan.containerFolderId && folderById(plan.containerFolderId) ? plan.containerFolderId : "");

  item.folder = destFolderId;
  if (destFolderId) {
    const folder = folderById(destFolderId);
    if (folder) folder.open = true;
  }

  const destRefs = (destFolderId ? getFolderItemRefs(destFolderId) : getRootRefs())
    .filter(r => !(r.kind === info.kind && r.id === info.id));

  if (plan.mode === "root-start") destRefs.unshift(draggedRef);
  else if (plan.mode === "root-end") destRefs.push(draggedRef);
  else {
    const idx = destRefs.findIndex(r => r.kind === plan.targetKind && r.id === plan.targetId);
    if (idx === -1) destRefs.push(draggedRef);
    else destRefs.splice(plan.mode === "before" ? idx : idx + 1, 0, draggedRef);
  }
  reindexRefs(destRefs);
  return true;
}

LST.addEventListener("dragstart", ev => {
  if (ev.target.closest(".fin, button")) {
    ev.preventDefault();
    return;
  }
  const it = ev.target.closest("li.it");
  if (it) {
    dragInfo = { kind: it.dataset.k, id: it.dataset.id };
    ev.dataTransfer.setData("text/plain", `${dragInfo.kind}:${dragInfo.id}`);
    ev.dataTransfer.effectAllowed = "copyMove";
    requestAnimationFrame(() => it.classList.add("drag"));
    return;
  }
  const fh = ev.target.closest(".fh");
  if (fh && renaming !== fh.parentElement.dataset.f) {
    const fold = fh.parentElement;
    dragInfo = { kind: "f", id: fold.dataset.f };
    ev.dataTransfer.setData("text/plain", `${dragInfo.kind}:${dragInfo.id}`);
    ev.dataTransfer.effectAllowed = "copyMove";
    requestAnimationFrame(() => fold.classList.add("drag"));
  }
});

LST.addEventListener("dragend", () => {
  dragInfo = null;
  currentDropPlan = null;
  clearDragMarkers();
  document.querySelector("#tree-vp")?.classList.remove("tree-drop-over");
  document.querySelector("#tree-drop-badge")?.classList.remove("show");
  document.querySelector("#map-stage")?.classList.remove("map-drop-over");
  document.querySelector("#map-drop-badge")?.classList.remove("show");
  LST.querySelectorAll(".drag").forEach(el => el.classList.remove("drag"));
  renderList();
});

LST.addEventListener("dragover", ev => {
  if (!dragInfo) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = "move";
  const plan = computeDropPlan(ev, dragInfo);
  currentDropPlan = plan;
  clearDragMarkers();
  if (plan && plan.el) plan.el.classList.add(plan.cls);
});

LST.addEventListener("dragleave", ev => {
  if (!LST.contains(ev.relatedTarget)) clearDragMarkers();
});

LST.addEventListener("drop", ev => {
  if (!dragInfo) return;
  ev.preventDefault();
  const plan = computeDropPlan(ev, dragInfo) || currentDropPlan;
  const changed = applyDropPlan(dragInfo, plan);
  dragInfo = null;
  currentDropPlan = null;
  clearDragMarkers();
  if (changed) scheduleSave();
  render();
});

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportRawJsonBackup() {
  const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
  downloadBlob(blob, "archivo-lore-copia-" + new Date().toISOString().slice(0, 10) + ".json");
}

/* Modal de migración de imágenes base64 antiguas */
let legacyPromptDismissed = false;

function promptLegacyMigrationIfNeeded(force = false) {
  if (!force && legacyPromptDismissed) return;
  if (!ImageStore.isAvailable()) return;
  const legacyCount = ImageStore.countLegacy(db);
  if (!legacyCount) return;

  const existing = document.querySelector(".modal-bg");
  if (existing) existing.remove();

  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-label="Migrar imágenes antiguas">
      <h3>Actualizar formato de imágenes</h3>
      <p class="modal-desc">Se han encontrado <strong>${legacyCount}</strong> imágen${legacyCount === 1 ? "" : "es"} en el formato antiguo. Se recomienda convertirlas para que el proyecto vaya más rápido y ocupe menos.</p>
      <div class="mig-progress" id="mig-prog" hidden>
        <div class="mig-bar"><span id="mig-bar-fill"></span></div>
        <div class="mig-txt" id="mig-txt">Preparando…</div>
      </div>
      <div class="row modal-actions" id="mig-actions">
        <button type="button" id="mig-backup-go">Exportar copia y convertir</button>
        <button type="button" class="ghost" id="mig-go">Convertir</button>
        <button type="button" class="ghost" id="mig-later">Ahora no</button>
      </div>
    </div>`;

  const runConversion = async withBackup => {
    if (withBackup) exportRawJsonBackup();
    const prog = bg.querySelector("#mig-prog");
    const fill = bg.querySelector("#mig-bar-fill");
    const txt = bg.querySelector("#mig-txt");
    const acts = bg.querySelector("#mig-actions");
    bg.dataset.locked = "1";
    prog.hidden = false;
    acts.querySelectorAll("button").forEach(b => { b.disabled = true; });
    try {
      const res = await ImageStore.migrateLegacy(db, (done, total) => {
        const pct = Math.round((done / Math.max(1, total)) * 100);
        fill.style.width = `${pct}%`;
        txt.textContent = `Convirtiendo ${done} de ${total}…`;
      });
      if (res.converted > 0) await scheduleSave(true);
      bg.remove();
      render();
      if (res.failed) {
        showToast(`Convertidas ${res.converted}; ${res.failed} no se pudieron migrar y se conservaron sin cambios`);
      } else {
        showToast(`${res.converted} imagen${res.converted === 1 ? "" : "es"} migrada${res.converted === 1 ? "" : "s"} correctamente`);
      }
    } catch (err) {
      delete bg.dataset.locked;
      showToast("No se pudo completar la migración; los datos originales se mantienen intactos");
      acts.querySelectorAll("button").forEach(b => { b.disabled = false; });
    }
  };

  bg.querySelector("#mig-backup-go").onclick = () => runConversion(true);
  bg.querySelector("#mig-go").onclick = () => runConversion(false);
  bg.querySelector("#mig-later").onclick = () => {
    legacyPromptDismissed = true;
    bg.remove();
  };
  bg.addEventListener("click", ev => {
    if (ev.target === bg && bg.dataset.locked !== "1") {
      legacyPromptDismissed = true;
      bg.remove();
    }
  });
  document.body.appendChild(bg);
}

/* Modal Exportar [3 opciones] */
async function openExportModal() {
  const existing = document.querySelector(".modal-bg");
  if (existing) existing.remove();

  const estBytes = await ImageStore.estimateEmbeddedSize(db);
  const bigWarn = estBytes > 50 * 1024 * 1024;
  const dateStr = new Date().toISOString().slice(0, 10);

  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-label="Exportar proyecto">
      <h3>Exportar proyecto</h3>
      <div class="exp-options">
        <button type="button" class="exp-opt exp-opt-featured" id="exp-pdf">
          <strong>Códice maquetado [.pdf / imprimible]</strong>
          <span>Elige alcance [ficha, carpeta o proyecto], orden [barra lateral, tipo o cronológico] y estilo claro u oscuro listo para guardar en PDF.</span>
        </button>
        <button type="button" class="exp-opt" id="exp-profile-zip">
          <strong>Carpeta de perfil segmentado [.zip para Git / profiles/]</strong>
          <span>Exporta <code>profiles/&lt;id&gt;/data/</code> dividido por categorías [personajes, facciones, lugares…] + <code>bundle.js</code> + <code>media/</code> listo para tu repositorio.</span>
        </button>
        <button type="button" class="exp-opt" id="exp-zip">
          <strong>Proyecto completo [.zip]</strong>
          <span>Incluye datos, manifiesto y todas las imágenes usadas sin recodificar.</span>
        </button>
        <button type="button" class="exp-opt" id="exp-light">
          <strong>Solo datos [.json ligero]</strong>
          <span>Archivo ligero solo con referencias. Aviso: las imágenes no viajan en este archivo.</span>
        </button>
        <button type="button" class="exp-opt" id="exp-compat">
          <strong>JSON con imágenes incrustadas [compatible]</strong>
          <span>Formato clásico en base64, recomendable solo para proyectos pequeños [${ImageStore.formatBytes(estBytes)} aprox.].${bigWarn ? " Aviso: supera los 50 MB estimados." : ""}</span>
        </button>
      </div>
      <div class="row" style="margin-top:12px;justify-content:flex-end">
        <button type="button" class="ghost" id="exp-close">Cerrar</button>
      </div>
    </div>`;

  bg.addEventListener("click", ev => { if (ev.target === bg) bg.remove(); });
  bg.querySelector("#exp-close").onclick = () => bg.remove();

  bg.querySelector("#exp-pdf").onclick = () => {
    bg.remove();
    if (typeof openPdfExportModal === "function") openPdfExportModal();
  };

  bg.querySelector("#exp-profile-zip").onclick = async () => {
    const pid = typeof ProfileStore !== "undefined" ? ProfileStore.getActiveProfileId() : "default";
    showToast(`Empaquetando perfil segmentado «${pid}»…`);
    try {
      const blob = await ProfileStore.exportProfileZip(pid);
      downloadBlob(blob, `profile-${pid}-${dateStr}.zip`);
      showToast(`Perfil «${pid}» exportado con archivos segmentados`);
      bg.remove();
    } catch (e) {
      showToast(e?.code === "ZIP_LIMIT_EXCEEDED" ? e.message : "No se pudo generar el .zip del perfil");
    }
  };

  bg.querySelector("#exp-zip").onclick = async () => {
    showToast("Empaquetando .zip…");
    try {
      const blob = await ImageStore.exportZip(db, { light: false });
      downloadBlob(blob, `archivo-lore-${dateStr}.zip`);
      showToast("Proyecto .zip exportado");
      bg.remove();
    } catch (e) {
      showToast(e?.code === "ZIP_LIMIT_EXCEEDED" ? e.message : "No se pudo generar el archivo .zip");
    }
  };

  bg.querySelector("#exp-light").onclick = () => {
    const blob = new Blob([JSON.stringify(db, null, 2)], { type: "application/json" });
    downloadBlob(blob, `archivo-lore-datos-${dateStr}.json`);
    showToast("JSON ligero exportado [sin imágenes]");
    bg.remove();
  };

  bg.querySelector("#exp-compat").onclick = async () => {
    if (bigWarn && !confirm(`El JSON con imágenes incrustadas superará los 50 MB [${ImageStore.formatBytes(estBytes)} estimados] y puede tardar o agotar memoria. ¿Continuar de todos modos?`)) {
      return;
    }
    showToast("Generando JSON compatible…");
    try {
      const blob = await ImageStore.exportEmbeddedJson(db);
      downloadBlob(blob, `archivo-lore-compatible-${dateStr}.json`);
      showToast("JSON compatible exportado");
      bg.remove();
    } catch (e) {
      showToast("Error generando el JSON compatible");
    }
  };

  document.body.appendChild(bg);
}

/* Panel modal «Imágenes» */
async function openImagesPanelModal() {
  const existing = document.querySelector(".modal-bg");
  if (existing) existing.remove();

  const stats = await ImageStore.stats();
  let quotaText = "No disponible en este navegador";
  if (navigator.storage && typeof navigator.storage.estimate === "function") {
    try {
      const est = await navigator.storage.estimate();
      if (Number.isFinite(est.usage) && Number.isFinite(est.quota)) {
        quotaText = `Usado ${ImageStore.formatBytes(est.usage)} de ${ImageStore.formatBytes(est.quota)}`;
      }
    } catch (e) {}
  }

  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-label="Gestión de imágenes">
      <h3>Imágenes del proyecto</h3>
      ${!ImageStore.isAvailable() ? '<p class="img-warn-banner">Sin IndexedDB no se pueden guardar imágenes en este navegador.</p>' : ""}
      <div class="img-stats-grid">
        <div class="img-stat"><span>Imágenes guardadas</span><strong>${stats.count}</strong></div>
        <div class="img-stat"><span>Espacio total</span><strong>${ImageStore.formatBytes(stats.bytes)}</strong></div>
        <div class="img-stat"><span>Miniaturas</span><strong>${ImageStore.formatBytes(stats.thumbBytes)}</strong></div>
        <div class="img-stat"><span>Medianas</span><strong>${ImageStore.formatBytes(stats.medBytes)}</strong></div>
        <div class="img-stat"><span>Originales</span><strong>${ImageStore.formatBytes(stats.origBytes)}</strong></div>
        <div class="img-stat"><span>Cuota del navegador</span><strong>${esc(quotaText)}</strong></div>
      </div>

      <div class="img-settings-box">
        <label class="field-check">
          <input type="checkbox" id="img-keep-orig"${db.settings.keepOriginals ? " checked" : ""}>
          <span>Conservar originales [solo afecta a imágenes nuevas]</span>
        </label>
        <div class="img-med-row">
          <label for="img-med-px">Tamaño de versión mediana [imágenes nuevas]</label>
          <select id="img-med-px">
            <option value="960"${db.settings.mediumPx === 960 ? " selected" : ""}>960 px</option>
            <option value="1200"${db.settings.mediumPx === 1200 ? " selected" : ""}>1200 px [recomendado]</option>
            <option value="1600"${db.settings.mediumPx === 1600 ? " selected" : ""}>1600 px</option>
          </select>
        </div>
      </div>

      <div class="row" style="margin-top:14px;justify-content:space-between">
        <button type="button" class="danger" id="img-gc-btn"${ImageStore.isAvailable() ? "" : " disabled"}>Quitar imágenes sin uso</button>
        <button type="button" class="ghost" id="img-panel-close">Cerrar</button>
      </div>
    </div>`;

  bg.addEventListener("click", ev => { if (ev.target === bg) bg.remove(); });
  bg.querySelector("#img-panel-close").onclick = () => bg.remove();

  bg.querySelector("#img-keep-orig").onchange = ev => {
    db.settings.keepOriginals = ev.target.checked;
    scheduleSave(true);
  };
  bg.querySelector("#img-med-px").onchange = ev => {
    db.settings.mediumPx = Number(ev.target.value) || 1200;
    scheduleSave(true);
  };
  bg.querySelector("#img-gc-btn").onclick = async () => {
    if (!confirm("¿Eliminar del almacén local las imágenes que no se usan en ninguna ficha ni evento?")) return;
    const res = await ImageStore.gc(db);
    if (res.removed) {
      showToast(`Eliminadas ${res.removed} imagen${res.removed === 1 ? "" : "es"} sin uso [${ImageStore.formatBytes(res.freedBytes)} liberados]`);
    } else {
      showToast("No hay imágenes sin uso que limpiar");
    }
    openImagesPanelModal();
  };

  document.body.appendChild(bg);
}

$("#exp").onclick = openExportModal;
$("#imgs-btn").onclick = () => { if (typeof openMediaHubModal === "function") openMediaHubModal(); else openImagesPanelModal(); };

/* Importar respaldo .zip o .json [referencias o base64 heredado] */
$("#imp").onclick = () => $("#file").click();
$("#file").onchange = async ev => {
  const file = ev.target.files[0];
  if (!file) return;
  try {
    const isZip = /\.zip$/i.test(file.name) || file.type === "application/zip" || file.type === "application/x-zip-compressed";
    let preloadedZip = null;
    let next;
    if (isZip) {
      preloadedZip = await ImageStore.peekZip(file);
      next = preloadedZip.normalized;
    } else {
      const parsed = JSON.parse(await file.text());
      if (!parsed || !Array.isArray(parsed.entries)) throw new Error("Formato inválido");
      next = normalizeDB(parsed);
    }

    const ok = confirm(
      `Esto reemplaza tus ${db.entries.length} fichas actuales por ${next.entries.length} fichas y ${next.timelines.length} líneas temporales del archivo. ¿Continuar?`
    );
    if (ok) {
      if (isZip) {
        next = await ImageStore.importZip(file, preloadedZip);
      }
      db = next;
      cur = null;
      curTl = null;
      edit = false;
      editorTabs = [];
      editorEditIds.clear();
      editorActiveId = null;
      editorSplitMode = null;
      editorPaneIds = [null, null];
      editorActivePane = 0;
      resetTransientViewState();
      stopNetLoops();
      if (typeof stopMapLoops === "function") stopMapLoops();
      netSel = null;
      netVtReady = false;
      G = {};
      await scheduleSave(true);
      applyTheme(db.settings.theme);
      applyFocusMode(db.settings.focusMode);
      refreshTypeFilterSelect();
      render();

      const missing = await ImageStore.countMissingRefs(db);
      if (missing > 0) {
        showToast(`Importado: faltan ${missing} imagen${missing === 1 ? "" : "es"} en este equipo [se mostrará marcador]`);
      } else {
        showToast("Proyecto importado correctamente");
      }
      promptLegacyMigrationIfNeeded(true);
    }
  } catch (e) {
    showToast("El archivo seleccionado no es una copia válida [.zip o .json] de Archivo");
  }
  ev.target.value = "";
};

/* Atajos rapidos de escritorio */
addEventListener("keydown", ev => {
  const activeEl = document.activeElement;
  const inField = ["INPUT", "TEXTAREA", "SELECT"].includes(activeEl?.tagName || "") || Boolean(activeEl?.isContentEditable);
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "k") {
    ev.preventDefault();
    if (typeof openGlobalSearchModal === "function") openGlobalSearchModal();
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && (ev.key === "\\" || ev.code === "Backslash")) {
    ev.preventDefault();
    toggleFocusMode();
    return;
  }
  if (!inField && !ev.ctrlKey && !ev.metaKey && !ev.altKey && ev.key.toLowerCase() === "e") {
    if (tab === "entries" && cur && byId(cur) && !editorEditIds.has(cur) && !document.querySelector(".modal-bg, .img-lightbox")) {
      ev.preventDefault();
      openEntry(cur, true, false);
      return;
    }
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "s") {
    ev.preventDefault();
    scheduleSave(true);
    return;
  }
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === "z" && !ev.shiftKey && !inField) {
    if (tab === "tree") {
      ev.preventDefault();
      performTreeUndo();
      return;
    }
    if (tab === "timeline") {
      ev.preventDefault();
      performTlUndo();
      return;
    }
    if (tab === "maps" && typeof performMapUndo === "function") {
      ev.preventDefault();
      performMapUndo();
      return;
    }
  }
  if (tab === "timeline" && !inField && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) {
    const T = tlById(curTl);
    if (T && tlTv) {
      ev.preventDefault();
      const shift = (tlTv.x1 - tlTv.x0) * (ev.key === "ArrowLeft" ? -0.1 : 0.1);
      tlTv.x0 += shift;
      tlTv.x1 += shift;
      clampTlTv(T);
      tlRender();
    }
    return;
  }
  if (ev.key === "Escape") {
    if (acState.open) { closeAutocomplete(); return; }
    const modal = document.querySelector(".modal-bg");
    if (modal) { if (modal.dataset.locked !== "1") modal.remove(); return; }
    if (tab === "timeline") {
      if (tlPopId) { closeTlPop(true); return; }
      if (tlListOpen) {
        tlListOpen = false;
        renderTlDrawer();
        return;
      }
    }
    if (tab === "graph") {
      const netAc = $("#net-ac");
      if (netAc && !netAc.hidden) { netAc.hidden = true; return; }
      if (netSel) { selectNetNode(null, false); return; }
    }
    if (tab === "tree" && (treeConnectDrag || treeSelectedEdge || treeSelectedNodes.size)) {
      treeConnectDrag = null;
      treeSelectedEdge = null;
      treeSelectedNodes.clear();
      renderTreeView($("#view"));
      return;
    }
    if (tab === "maps" && typeof handleMapEscape === "function") {
      if (handleMapEscape()) return;
    }
    if (tab === "entries" && cur && editorEditIds.has(cur)) {
      editorEditIds.delete(cur);
      edit = false;
      renderMain();
    }
  }
});



/* Redimensionado de ventana */
addEventListener("resize", () => {
  moveInd();
  hideWikiTip();
  if (acState.open) renderAutocomplete();
  if (tab === "timeline" && $("#tline")) {
    tlRender();
    const T = tlById(curTl);
    const ev = T && tlPopId ? T.events.find(x => x.id === tlPopId) : null;
    if (ev) positionTlPop(ev);
  }
  if (tab === "graph" && $("#net")) {
    updNet();
  }
  if (tab === "maps" && typeof resizeMapCanvas === "function") {
    resizeMapCanvas();
  }
});


function resetTransientViewState() {
  navHistory = [];
  treeUndo = [];
  treeSelectedEdge = null;
  treeSelectedNodes = new Set();
  treeConnectDrag = null;
  tlTv = null;
  tlPopId = null;
  tlUndo = [];
  tlUndoForId = null;
  tlListOpen = false;
}

function onProfileSwitched(nextId) {
  cur = db.entries[0]?.id || null;
  curTl = db.timelines[0]?.id || null;
  edit = false;
  resetTransientViewState();
  editorTabs = cur ? [cur] : [];
  editorEditIds.clear();
  editorActiveId = cur;
  editorSplitMode = null;
  editorPaneIds = [cur, null];
  editorActivePane = 0;
  netSel = null;
  if (typeof stopMapLoops === "function") stopMapLoops();
  applyTheme(db.settings.theme);
  applyFocusMode(db.settings.focusMode);
  refreshProfileSelect();
  refreshTypeFilterSelect();
  render();
}

/* Botones de perfiles, tipos, tema, foco y buscador */
$("#manage-types").onclick = openTypesManagerModal;
const manageProfilesBtn = $("#manage-profiles");
if (manageProfilesBtn) manageProfilesBtn.onclick = () => { if (typeof openProfilesModal === "function") openProfilesModal(); };
const profileSel = $("#profile-select");
if (profileSel) {
  profileSel.onchange = async ev => {
    if (typeof ProfileStore !== "undefined") {
      await ProfileStore.switchProfile(ev.target.value);
    }
  };
}
const themeBtn = $("#theme-toggle");
if (themeBtn) themeBtn.onclick = toggleAppTheme;
const focusBtn = $("#focus-toggle");
if (focusBtn) focusBtn.onclick = toggleFocusMode;
const searchBtn = $("#global-search-btn");
if (searchBtn) searchBtn.onclick = () => { if (typeof openGlobalSearchModal === "function") openGlobalSearchModal(); };
applyTheme("editorial");
applyFocusMode(false);

/* Arranque multiperfil */
refreshTypeFilterSelect();
(async () => {
  if (typeof ProfileStore !== "undefined") {
    db = normalizeDB(await ProfileStore.init());
    refreshProfileSelect();
  } else {
    db = normalizeDB(await loadState() || emptyDB());
  }
  applyTheme(db.settings.theme);
  applyFocusMode(db.settings.focusMode);
  refreshTypeFilterSelect();
  render();
  promptLegacyMigrationIfNeeded(false);
})();
