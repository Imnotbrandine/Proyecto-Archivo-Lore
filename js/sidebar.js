/* =====================================================================
   5. NAVEGACION POR PESTANAS
   ===================================================================== */
function moveInd() {
  const active = document.querySelector(".tabs button.on");
  const ind = document.querySelector(".tabs .ind");
  if (active && ind) {
    ind.style.width = active.offsetWidth + "px";
    ind.style.transform = `translateX(${active.offsetLeft}px)`;
  }
}

function markTab() {
  [["t1", "entries"], ["t2", "timeline"], ["t3", "graph"], ["t4", "tree"], ["t5", "maps"]].forEach(([id, key]) => {
    $("#" + id).classList.toggle("on", tab === key);
  });
  $("#main").classList.toggle("tree-mode", tab === "tree");
  $("#main").classList.toggle("tl-mode", tab === "timeline");
  $("#main").classList.toggle("graph-mode", tab === "graph");
  $("#main").classList.toggle("map-mode", tab === "maps");
  moveInd();
}

function go(nextTab, after) {
  hideWikiTip();
  closeAutocomplete();
  if (nextTab === tab) { after && after(); return; }
  if (tab === "graph") stopNetLoops();
  if (tab === "maps" && typeof stopMapLoops === "function") stopMapLoops();
  tab = nextTab;
  markTab();
  const view = $("#view");
  view.classList.add("out");
  setTimeout(() => {
    render();
    void view.offsetWidth;
    view.classList.remove("out");
    after && after();
  }, 140);
}


/* =====================================================================
   6. RENDER DE LA BARRA LATERAL: ORDEN UNIFICADO Y BORRADO RAPIDO
   ===================================================================== */
function entryMatches(e, q, filterType) {
  if (filterType && e.typeId !== filterType) return false;
  if (!q) return true;
  const qFold = normFold(q);
  const haystack = normFold(`${e.name || ""} ${e.aliases || ""} ${e.body || ""} ${e.tags || ""} ${typeLabel(e)}`);
  return haystack.includes(qFold);
}

function tlMatches(tl, q, filterType) {
  if (filterType && filterType !== "__timeline__") return false;
  if (!q) return true;
  return normFold(tl.name || "").includes(normFold(q)) || normFold("línea temporal").includes(normFold(q));
}

function renderList() {
  const q = $("#q").value.trim();
  const filterType = $("#tf").value;
  const filtering = Boolean(q || filterType);

  const renderEntryRow = e => {
    const active = tab === "entries" && e.id === cur;
    const opened = Array.isArray(editorTabs) && editorTabs.includes(e.id);
    return `
    <li class="it${active ? " on" : (opened ? " open-tab" : "")}" draggable="true" data-id="${esc(e.id)}" data-k="e">
      <span class="ic" style="color:${esc(typeIconColor(e))}">${renderTypeIcon(e)}</span>
      <span class="nm">${esc(e.name || "Sin nombre")}</span>
      <button type="button" class="x del-item" data-del-item="${esc(e.id)}" data-del-kind="e" title="Eliminar ficha" aria-label="Eliminar ficha">${icon("Trash", 14)}</button>
    </li>`;
  };

  const renderTlRow = tl => `
    <li class="it${tl.id === curTl && tab === "timeline" ? " on" : ""}" draggable="true" data-id="${esc(tl.id)}" data-k="t">
      <span class="ic" style="color:${COL["Línea temporal"]}">${icon("Línea temporal")}</span>
      <span class="nm">${esc(tl.name || "Sin nombre")}</span>
      <button type="button" class="x del-item" data-del-item="${esc(tl.id)}" data-del-kind="t" title="Eliminar línea temporal" aria-label="Eliminar línea temporal">${icon("Trash", 14)}</button>
    </li>`;

  const folderHasVisibleMatch = (folderId, visited = new Set()) => {
    if (!folderId || visited.has(folderId)) return false;
    visited.add(folderId);
    const inside = getFolderItemRefs(folderId);
    for (const r of inside) {
      if (r.kind === "e" && entryMatches(r.obj, q, filterType)) return true;
      if (r.kind === "t" && tlMatches(r.obj, q, filterType)) return true;
      if (r.kind === "f" && folderHasVisibleMatch(r.id, visited)) return true;
    }
    return false;
  };

  const countFolderDescendants = (folderId, visited = new Set()) => {
    if (!folderId || visited.has(folderId)) return 0;
    visited.add(folderId);
    const inside = getFolderItemRefs(folderId);
    let total = 0;
    for (const r of inside) {
      if (r.kind === "f") total += 1 + countFolderDescendants(r.id, visited);
      else total += 1;
    }
    return total;
  };

  const renderFolderNode = (f, visited = new Set()) => {
    if (!f || visited.has(f.id)) return "";
    const nextVisited = new Set(visited);
    nextVisited.add(f.id);

    const allInside = getFolderItemRefs(f.id);
    const visibleInside = allInside.filter(r => {
      if (r.kind === "e") return entryMatches(r.obj, q, filterType);
      if (r.kind === "t") return tlMatches(r.obj, q, filterType);
      if (r.kind === "f") return !filtering || folderHasVisibleMatch(r.id, new Set(nextVisited));
      return false;
    });

    if (filtering && !visibleInside.length) return "";

    const nameHTML = renaming === f.id
      ? `<input class="fin" value="${esc(f.name)}" aria-label="Nombre de la carpeta">`
      : `<span class="fn">${esc(f.name)}</span>`;

    const childrenHtml = visibleInside.map(r => {
      if (r.kind === "f") return renderFolderNode(r.obj, nextVisited);
      if (r.kind === "e") return renderEntryRow(r.obj);
      return renderTlRow(r.obj);
    }).join("");

    return `
      <li class="fold${f.open === false && !filtering ? " shut" : ""}" data-f="${esc(f.id)}" data-parent="${esc(f.parentId || "")}">
        <div class="fh" draggable="${renaming === f.id ? "false" : "true"}">
          <span class="chev">›</span>
          <span class="ic">${icon("Carpeta")}</span>
          ${nameHTML}
          <span class="cnt">${countFolderDescendants(f.id)}</span>
          <button type="button" class="x" data-add="${esc(f.id)}" title="Nueva ficha en esta carpeta" aria-label="Nueva ficha en la carpeta">+</button>
          <button type="button" class="x" data-del="${esc(f.id)}" title="Eliminar carpeta" aria-label="Eliminar carpeta">×</button>
        </div>
        <div class="kids">
          <ul>
            ${childrenHtml}
          </ul>
        </div>
      </li>`;
  };

  const rootRefs = getRootRefs();
  let html = "";

  rootRefs.forEach(ref => {
    if (ref.kind === "f") {
      html += renderFolderNode(ref.obj);
    } else if (ref.kind === "e") {
      if (entryMatches(ref.obj, q, filterType)) html += renderEntryRow(ref.obj);
    } else {
      if (tlMatches(ref.obj, q, filterType)) html += renderTlRow(ref.obj);
    }
  });

  $("#list").innerHTML = html || `<li class="none">${filtering ? "Sin resultados" : "Vacío todavía. Pulsa «+ Ficha» o «+ Carpeta»."}</li>`;

  const renameInput = $("#list .fin");
  if (renameInput) {
    renameInput.focus();
    renameInput.select();
  }
}

/* =====================================================================
   7. ELIMINACION CON CONFIRMACION [REUTILIZABLE EN SIDEBAR Y EDITOR]
   ===================================================================== */
function detachDeletedEntryFromTree(entryId) {
  const entry = byId(entryId);
  db.tree.nodes.forEach(n => {
    if (n.entryId === entryId) {
      if (!n.label && entry) n.label = entry.name || "Sin nombre";
      if (!n.sub && entry) n.sub = typeLabel(entry);
      n.entryId = "";
    }
  });
}

function confirmDeleteEntry(id) {
  const e = byId(id);
  if (!e) return;
  const conns = computeConnectionsForEntry(e);
  const blCount = conns.backlinks.length;
  const warn = blCount ? ` Otras ${blCount} ficha${blCount === 1 ? " la menciona o enlaza" : "s la mencionan o enlazan"}.` : "";
  if (!confirm(`¿Eliminar «${e.name || "Sin nombre"}»?${warn} No se puede deshacer.`)) return;
  hideWikiTip();
  closeAutocomplete();
  detachDeletedEntryFromTree(e.id);
  (db.maps?.items || []).forEach(m => {
    (m.pins || []).forEach(p => { if (p.entryId === e.id) p.entryId = ""; });
  });
  db.timelines.forEach(tl => {
    tl.events.forEach(ev => { if (ev.card === e.id) ev.card = ""; });
  });
  db.entries = db.entries.filter(x => x.id !== e.id);
  db.entries.forEach(other => {
    if (Array.isArray(other.rels)) {
      other.rels = other.rels.filter(r => r.to !== e.id);
    }
  });
  navHistory = navHistory.filter(x => x !== e.id);
  editorEditIds.delete(e.id);
  editorTabs = editorTabs.filter(id => id !== e.id);
  editorPaneIds = editorPaneIds.map(id => id === e.id ? null : id);
  if (!editorTabs.length) {
    editorActiveId = null;
    editorPaneIds = [null, null];
    editorSplitMode = null;
    editorActivePane = 0;
    if (cur === e.id) { cur = null; edit = false; }
  } else {
    if (!editorPaneIds[0]) editorPaneIds[0] = editorTabs.find(id => id !== editorPaneIds[1]) || editorTabs[0];
    if (editorSplitMode && !editorPaneIds[1]) editorPaneIds[1] = editorTabs.find(id => id !== editorPaneIds[0]) || null;
    if (editorActiveId === e.id) editorActiveId = editorPaneIds[editorActivePane] || editorPaneIds[0] || editorTabs[0];
    if (cur === e.id) cur = editorPaneIds[editorActivePane] || editorPaneIds[0] || editorTabs[0];
    edit = Boolean(cur && editorEditIds.has(cur));
  }
  if (netSel === e.id) netSel = null;
  if (tab === "graph") stopNetLoops();
  scheduleSave(true);
  render();
  showToast("Ficha eliminada");
}

function confirmDeleteTimeline(id) {
  const tl = tlById(id);
  if (!tl) return;
  const eventCount = Array.isArray(tl.events) ? tl.events.length : 0;
  if (!confirm(`¿Eliminar la línea temporal «${tl.name || "Sin nombre"}» y sus ${eventCount} eventos?`)) return;
  db.timelines = db.timelines.filter(x => x.id !== tl.id);
  if (curTl === tl.id) {
    curTl = null;
    tlTv = null;
    tlPopId = null;
    tlUndo = [];
    tlUndoForId = null;
  }
  scheduleSave(true);
  render();
  showToast("Línea temporal eliminada");
}

