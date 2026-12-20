/* =====================================================================
   8. PANEL PRINCIPAL: VISTA DE LECTURA WIKI, BACKLINKS Y EDITOR
   ===================================================================== */
/* =====================================================================
   ESPACIO DE TRABAJO: PESTAÑAS DE FICHAS Y PANTALLA DIVIDIDA [v.1.4]
   ===================================================================== */
function refreshEditorTabLabels() {
  document.querySelectorAll("[data-entry-tab]").forEach(el => {
    const entry = byId(el.dataset.entryTab);
    const label = el.querySelector(".entry-tab-label");
    if (label) label.textContent = entry?.name?.trim() || "Sin nombre";
  });
  document.querySelectorAll("[data-pane-title]").forEach(el => {
    const entry = byId(el.dataset.paneTitle);
    el.textContent = entry?.name?.trim() || "Sin nombre";
  });
}

function renderEntryWorkspace(v) {
  editorTabs = editorTabs.filter(id => Boolean(byId(id)));
  editorEditIds.forEach(id => { if (!byId(id)) editorEditIds.delete(id); });
  if (!editorTabs.length) {
    const fallback = byId(cur);
    if (fallback) editorTabs.push(fallback.id);
  }
  if (!editorTabs.includes(editorActiveId)) editorActiveId = editorTabs[0] || null;

  if (editorSplitMode) {
    if (!editorPaneIds[0] || !editorTabs.includes(editorPaneIds[0])) editorPaneIds[0] = editorActiveId;
    if (editorPaneIds[1] && !editorTabs.includes(editorPaneIds[1])) editorPaneIds[1] = null;
    if (!editorPaneIds[1]) editorPaneIds[1] = editorTabs.find(id => id !== editorPaneIds[0]) || null;
    if (editorPaneIds[0] === editorPaneIds[1]) editorPaneIds[1] = editorTabs.find(id => id !== editorPaneIds[0]) || null;
  } else {
    editorPaneIds = [editorActiveId, null];
  }
  cur = editorPaneIds[editorActivePane] || editorPaneIds[0] || editorActiveId;
  edit = Boolean(cur && editorEditIds.has(cur));

  const tabHTML = editorTabs.map(id => {
    const entry = byId(id);
    const paneMark = editorSplitMode
      ? (editorPaneIds[0] === id ? '<span class="entry-tab-pane-mark">A</span>' : (editorPaneIds[1] === id ? '<span class="entry-tab-pane-mark">B</span>' : ''))
      : '';
    const isEd = editorEditIds.has(id);
    const editMark = isEd ? `<span class="entry-tab-edit-mark" title="En edición">${icon("Edit", 11)}</span>` : "";
    const active = editorPaneIds[editorActivePane] === id || (!editorSplitMode && editorActiveId === id);
    return `<div class="entry-tab-wrap${active ? " active" : ""}">
      <button type="button" class="entry-tab${active ? " active" : ""}" data-entry-tab="${esc(id)}" title="${esc(entry?.name || "Sin nombre")}${isEd ? " [editando]" : " [lectura]"}">
        ${paneMark}${editMark}<span class="entry-tab-label">${esc(entry?.name?.trim() || "Sin nombre")}</span>
      </button>
      <button type="button" class="entry-tab-close" data-close-entry-tab="${esc(id)}" aria-label="Cerrar pestaña" title="Cerrar pestaña">×</button>
    </div>`;
  }).join("");

  const splitClass = editorSplitMode ? ` split ${editorSplitMode}` : " single";
  const firstId = editorPaneIds[0];
  const secondId = editorPaneIds[1];
  const firstEditing = Boolean(firstId && editorEditIds.has(firstId));
  const secondEditing = Boolean(secondId && editorEditIds.has(secondId));

  v.innerHTML = `
    <div class="editor-workspace${editorSplitMode ? " is-split" : " is-single"}">
      <div class="editor-workspace-top">
        <div class="entry-tabs-strip" role="tablist" aria-label="Fichas abiertas">${tabHTML || '<span class="entry-tabs-empty">No hay fichas abiertas</span>'}</div>
        <div class="editor-workspace-tools">
          <span class="workspace-hint">${editorTabs.length} abierta${editorTabs.length === 1 ? "" : "s"}</span>
          <button type="button" class="ghost workspace-tool${editorSplitMode === "vertical" ? " active" : ""}" data-split="vertical" title="Dividir en dos columnas">Dividir ↔</button>
          <button type="button" class="ghost workspace-tool${editorSplitMode === "horizontal" ? " active" : ""}" data-split="horizontal" title="Dividir en dos filas">Dividir ↕</button>
          ${editorSplitMode ? '<button type="button" class="ghost workspace-tool" data-split="none" title="Cerrar pantalla dividida">Cerrar división</button>' : ""}
        </div>
      </div>
      <div class="editor-panes${splitClass}" style="--split-ratio:${editorSplitRatio}%">
        <section class="editor-pane${editorActivePane === 0 ? " focused" : ""}${firstEditing ? " mode-edit" : " mode-read"}" data-pane="0" data-pane-focus="0" aria-label="Panel A">
          ${editorSplitMode ? `<header class="editor-pane-head"><span class="pane-letter">A</span><span data-pane-title="${esc(firstId || "")}">${esc(byId(firstId)?.name?.trim() || "Sin nombre")}</span><span class="pane-mode-tag">${firstEditing ? "Edición" : "Lectura"}</span><span class="pane-focus-label">${editorActivePane === 0 ? "Activo" : ""}</span></header>` : ""}
          <div class="entry-pane-content" id="entry-pane-a"></div>
        </section>
        ${editorSplitMode ? `
          <div class="pane-resizer" role="separator" tabindex="0" aria-label="Redimensionar paneles" aria-orientation="${editorSplitMode === "vertical" ? "vertical" : "horizontal"}"></div>
          <section class="editor-pane${editorActivePane === 1 ? " focused" : ""}${secondEditing ? " mode-edit" : " mode-read"}" data-pane="1" data-pane-focus="1" aria-label="Panel B">
            <header class="editor-pane-head"><span class="pane-letter">B</span><span data-pane-title="${esc(secondId || "")}">${esc(byId(secondId)?.name?.trim() || "Selecciona otra ficha")}</span>${secondId ? `<span class="pane-mode-tag">${secondEditing ? "Edición" : "Lectura"}</span>` : ""}<span class="pane-focus-label">${editorActivePane === 1 ? "Activo" : ""}</span></header>
            <div class="entry-pane-content" id="entry-pane-b"></div>
          </section>` : ""}
      </div>
    </div>`;

  const paneA = v.querySelector("#entry-pane-a");
  const entryA = byId(firstId);
  if (entryA) {
    paneA.dataset.editorPrefix = "pane-a";
    if (firstEditing) renderEntryEditor(paneA, entryA, 0);
    else renderEntryReadView(paneA, entryA, 0);
  } else {
    paneA.innerHTML = '<p class="empty">Selecciona una ficha en la barra lateral.</p>';
  }

  if (editorSplitMode) {
    const paneB = v.querySelector("#entry-pane-b");
    const entryB = byId(secondId);
    if (entryB) {
      paneB.dataset.editorPrefix = "pane-b";
      if (secondEditing) renderEntryEditor(paneB, entryB, 1);
      else renderEntryReadView(paneB, entryB, 1);
    } else {
      paneB.innerHTML = '<div class="split-empty"><strong>Segundo panel vacío</strong><span>Haz clic en otra ficha de la barra lateral o elige una pestaña mientras el panel B está activo para leer o editar dos fichas a la vez.</span></div>';
    }
  }

  v.querySelectorAll("[data-entry-tab]").forEach(btn => {
    btn.addEventListener("click", ev => {
      if (ev.target.closest("[data-close-entry-tab]")) return;
      const id = btn.dataset.entryTab;
      if (!byId(id)) return;
      if (editorSplitMode) {
        const other = 1 - editorActivePane;
        if (editorPaneIds[other] === id) {
          const previous = editorPaneIds[editorActivePane];
          editorPaneIds[editorActivePane] = id;
          editorPaneIds[other] = previous;
        } else {
          editorPaneIds[editorActivePane] = id;
        }
      } else {
        editorActiveId = id;
        editorPaneIds[0] = id;
      }
      editorActiveId = id;
      cur = id;
      edit = editorEditIds.has(id);
      render();
    });
  });

  v.querySelectorAll("[data-close-entry-tab]").forEach(closeBtn => {
    closeBtn.addEventListener("click", ev => {
      ev.stopPropagation();
      closeEditorTab(closeBtn.dataset.closeEntryTab);
    });
  });

  v.querySelectorAll("[data-split]").forEach(btn => {
    btn.addEventListener("click", () => setEditorSplitMode(btn.dataset.split));
  });

  v.querySelectorAll("[data-pane-focus]").forEach(pane => {
    pane.addEventListener("pointerdown", () => {
      const index = Number(pane.dataset.paneFocus);
      if (editorActivePane !== index) setActiveEditorPane(index);
    });
  });

  if (editorSplitMode) attachPaneResizer(v.querySelector(".pane-resizer"), v.querySelector(".editor-panes"));
}

function setActiveEditorPane(index) {
  editorActivePane = index === 1 && editorSplitMode ? 1 : 0;
  cur = editorPaneIds[editorActivePane] || editorPaneIds[0] || editorActiveId;
  editorActiveId = cur;
  edit = Boolean(cur && editorEditIds.has(cur));
  const workspace = $("#view .editor-workspace");
  if (!workspace) return;
  workspace.querySelectorAll(".editor-pane").forEach(pane => {
    const active = Number(pane.dataset.pane) === editorActivePane;
    pane.classList.toggle("focused", active);
    const label = pane.querySelector(".pane-focus-label");
    if (label) label.textContent = active ? "Activo" : "";
  });
  workspace.querySelectorAll(".entry-tab").forEach(btn => {
    const id = btn.dataset.entryTab;
    const active = editorPaneIds[editorActivePane] === id;
    btn.classList.toggle("active", active);
    btn.parentElement?.classList.toggle("active", active);
  });
  renderList();
}

function setEditorSplitMode(mode) {
  if (mode === "none") {
    editorSplitMode = null;
    editorPaneIds = [editorPaneIds[editorActivePane] || editorActiveId, null];
    editorActivePane = 0;
    editorActiveId = editorPaneIds[0];
    cur = editorActiveId;
  } else {
    editorSplitMode = mode === "horizontal" ? "horizontal" : "vertical";
    const first = editorPaneIds[0] || editorActiveId || editorTabs[0] || cur || null;
    if (first) ensureEditorTab(first);
    let second = editorPaneIds[1];
    if (!second || second === first) second = editorTabs.find(id => id !== first) || null;
    editorPaneIds = [first, second];
    editorActivePane = second ? 1 : 0;
    editorActiveId = editorPaneIds[editorActivePane] || first;
    cur = editorActiveId;
  }
  edit = Boolean(cur && editorEditIds.has(cur));
  render();
}

function attachPaneResizer(resizer, panes) {
  if (!resizer || !panes) return;
  const updateFromPointer = ev => {
    const rect = panes.getBoundingClientRect();
    const raw = editorSplitMode === "vertical"
      ? ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100
      : ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100;
    editorSplitRatio = Math.max(24, Math.min(76, raw));
    panes.style.setProperty("--split-ratio", `${editorSplitRatio}%`);
  };
  resizer.addEventListener("pointerdown", ev => {
    ev.preventDefault();
    resizer.setPointerCapture(ev.pointerId);
    updateFromPointer(ev);
  });
  resizer.addEventListener("pointermove", ev => {
    if (resizer.hasPointerCapture(ev.pointerId)) updateFromPointer(ev);
  });
  resizer.addEventListener("pointerup", ev => {
    if (resizer.hasPointerCapture(ev.pointerId)) resizer.releasePointerCapture(ev.pointerId);
  });
  resizer.addEventListener("keydown", ev => {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight" && ev.key !== "ArrowUp" && ev.key !== "ArrowDown") return;
    ev.preventDefault();
    const towardStart = ev.key === "ArrowLeft" || ev.key === "ArrowUp";
    editorSplitRatio = Math.max(24, Math.min(76, editorSplitRatio + (towardStart ? -3 : 3)));
    panes.style.setProperty("--split-ratio", `${editorSplitRatio}%`);
  });
}

function closeEditorTab(id) {
  if (!id) return;
  editorEditIds.delete(id);
  editorTabs = editorTabs.filter(tabId => tabId !== id);
  editorPaneIds = editorPaneIds.map(paneId => paneId === id ? null : paneId);
  if (!editorTabs.length) {
    editorActiveId = null;
    editorPaneIds = [null, null];
    editorSplitMode = null;
    editorActivePane = 0;
    edit = false;
    cur = null;
    render();
    return;
  }
  const replacement = editorTabs[editorTabs.length - 1];
  if (!editorPaneIds[0]) editorPaneIds[0] = editorTabs.find(x => x !== editorPaneIds[1]) || replacement;
  if (editorSplitMode && !editorPaneIds[1]) editorPaneIds[1] = editorTabs.find(x => x !== editorPaneIds[0]) || null;
  if (!editorTabs.includes(editorActiveId) || editorActiveId === id) {
    editorActiveId = editorPaneIds[editorActivePane] || editorPaneIds[0] || replacement;
    cur = editorActiveId;
  }
  if (!editorPaneIds[editorActivePane]) editorActivePane = 0;
  edit = Boolean(cur && editorEditIds.has(cur));
  render();
}

function renderMain() {
  hideWikiTip();
  closeAutocomplete();
  markTab();
  const v = $("#view");
  if (tab === "entries" && cur && byId(cur) && !editorTabs.includes(cur)) {
    ensureEditorTab(cur);
    editorActiveId = cur;
    if (editorSplitMode) editorPaneIds[editorActivePane] = cur;
    else editorPaneIds = [cur, null];
  }
  const workspaceActive = tab === "entries" && editorTabs.length > 0;
  $("#main").classList.toggle("editor-workspace-mode", workspaceActive);

  if (tab === "timeline") return renderTimelineView(v);
  if (tab === "graph") return renderGraphView(v);
  if (tab === "tree") return renderTreeView(v);
  if (tab === "maps") return renderMapsView(v);
  if (workspaceActive) return renderEntryWorkspace(v);

  const e = byId(cur);
  if (!e) {
    v.innerHTML = `<p class="empty">Elige una ficha de la lista o crea la primera con <strong>+ Ficha</strong>. Al escribir el nombre de una ficha dentro de la descripción de otra se <strong>subrayará automáticamente</strong> para abrirla al clicar; también puedes usar <strong>[[Nombre]]</strong> con autocompletado, abrir el buscador global con <strong>Ctrl+K</strong> y dividir la pantalla en modo lectura o edición.</p>`;
    return;
  }

  if (edit) {
    renderEntryEditor(v, e, 0);
    return;
  }
  renderEntryReadView(v, e, 0);
}

function renderEntryReadView(v, e, paneIndex = 0) {
  const idx = buildLinkIndex();
  const showAuto = db.settings.showAutoMentions !== false;
  const conns = computeConnectionsForEntry(e, idx);
  const aliases = parseAliases(e);

  const curType = getType(e);
  const metaParts = [curType.label];
  if (e.year !== "" && e.year != null) metaParts.push("año " + e.year);
  if (aliases.length) metaParts.push("alias: " + aliases.join(", "));
  if (e.tags) metaParts.push(e.tags);

  /* Boton para volver atras si navegaste desde otra ficha */
  const prevId = navHistory.length ? navHistory[navHistory.length - 1] : null;
  const prevEntry = prevId ? byId(prevId) : null;
  const backHTML = prevEntry && paneIndex === editorActivePane
    ? `<button type="button" class="ghost back-pill" data-read-act="go-back">← Volver a «${esc(prevEntry.name || "Sin nombre")}»</button>`
    : "";

  const bodyHTML = renderLinkedBodyHTML(e, idx, showAuto);
  const contentBlocksHTML = renderContentBlocksRead(e.contentBlocks || [], idx, showAuto, e.id);

  const kindLabel = k => k === "both" ? "[[ ]] + Auto" : (k === "explicit" ? "Enlace [[ ]]" : "Mención auto");

  const backlinksHTML = conns.backlinks.length
    ? `<div class="bl-list">${conns.backlinks.map(bl => `
        <button type="button" class="bl-card" data-open-id="${esc(bl.entry.id)}">
          <div class="bl-top">
            <span class="ic" style="color:${esc(typeIconColor(bl.entry))}">${renderTypeIcon(bl.entry, 15)}</span>
            <span class="bl-title">${esc(bl.entry.name || "Sin nombre")}</span>
            <span class="bl-kind ${bl.kind}">${kindLabel(bl.kind)}</span>
          </div>
          ${bl.snippetHTML ? `<div class="bl-snip">${bl.snippetHTML}</div>` : ""}
        </button>`).join("")}</div>`
    : `<div class="conn-empty">Ninguna otra ficha menciona o enlaza a «${esc(e.name || "esta ficha")}» todavía.</div>`;

  const outgoingHTML = conns.outgoing.length
    ? `<div class="conn-block">
        <div class="conn-sub">Menciona a <span class="c-num">${conns.outgoing.length}</span></div>
        <div class="conn-chips">${conns.outgoing.map(o => `
          <button type="button" class="conn-chip" data-open-id="${esc(o.entry.id)}">
            <span class="ic" style="color:${esc(typeIconColor(o.entry))}">${renderTypeIcon(o.entry, 14)}</span>
            <span>${esc(o.entry.name || "Sin nombre")}</span>
            <span class="chip-tag">${o.explicit && o.auto ? "[[ ]] + auto" : (o.explicit ? "[[ ]]" : "auto")}</span>
          </button>`).join("")}</div>
      </div>`
    : "";

  const tlHits = findTimelineEventsForEntry(e.id, idx);
  const tlEventsHTML = tlHits.length
    ? `<div class="conn-block">
        <div class="conn-sub">En cronologías <span class="c-num">${tlHits.length}</span></div>
        <div class="conn-chips">${tlHits.map(h => `
          <button type="button" class="conn-chip" data-jump-tl="${esc(h.tl.id)}" data-jump-ev="${esc(h.ev.id)}">
            <span class="ic" style="color:${COL["Línea temporal"]}">${icon("Línea temporal", 14)}</span>
            <span>${esc(h.ev.title || "Evento sin título")}</span>
            <span class="chip-tag">${esc(h.tl.name || "Línea")} · ${esc(h.ev.t === "m" ? `${formatYearFull(h.ev.a)}–${formatYearFull(h.ev.b)}` : formatYearFull(h.ev.a))}${h.reason === "card" ? "" : " · mención"}</span>
          </button>`).join("")}</div>
      </div>`
    : "";

  const entryRels = collectEntryRelations(e, idx);
  const relsHTML = entryRels.length
    ? `<div class="conn-block">
        <div class="conn-sub">Relaciones explícitas <span class="c-num">${entryRels.length}</span></div>
        <div class="conn-chips">${entryRels.map(r => `
          <button type="button" class="conn-chip" data-open-id="${esc(r.target.id)}">
            <span class="ic" style="color:${esc(r.color || "#c084fc")}">${renderTypeIcon(r.target, 14)}</span>
            <span>${esc(r.target.name || "Sin nombre")}</span>
            <span class="chip-tag">${esc(r.label || "vinculada con")}</span>
          </button>`).join("")}</div>
      </div>`
    : "";

  const brokenHTML = conns.broken.length
    ? `<div class="conn-block">
        <div class="conn-sub">Enlaces pendientes [sin ficha] <span class="c-num">${conns.broken.length}</span></div>
        <div class="conn-chips">${conns.broken.map(b => `
          <button type="button" class="conn-chip broken" data-create-name="${esc(b.name)}">
            <span>+ ${esc(b.name)}</span>
            ${b.count > 1 ? `<span class="chip-tag">×${b.count}</span>` : ""}
          </button>`).join("")}</div>
      </div>`
    : "";

  const editorial = isEditorialTheme();
  const imgPos = Number.isFinite(Number(e.imgPos)) ? Math.max(0, Math.min(100, Math.round(Number(e.imgPos)))) : 25;
  const tagList = String(e.tags || "").split(",").map(s => s.trim()).filter(Boolean);
  const subParts = [curType.label];
  if (aliases.length) subParts.push(aliases.join(", "));
  const brandKicker = `${db.settings?.appTitle || "Archivo"} · ${curType.label}`;
  const totalConns = conns.backlinks.length + entryRels.length + conns.outgoing.length + tlHits.length;

  const titledBlocks = (e.contentBlocks || [])
    .map((b, idxB) => ({ title: (b?.title || "").trim(), idx: idxB }))
    .filter(x => x.title);
  const tocHTML = titledBlocks.length >= 2
    ? `<nav class="doc-toc" aria-label="Secciones de la ficha">${titledBlocks.map(s => `<button type="button" class="doc-toc-pill" data-jump-block="${s.idx}">${esc(s.title)}</button>`).join("")}</nav>`
    : "";

  const headerActionsHTML = `
      <div class="doc-head-actions" role="toolbar" aria-label="Acciones rápidas de la ficha">
        <button type="button" class="doc-act doc-act-primary" data-read-act="ed" title="Editar ficha [tecla E]" aria-label="Editar ficha">${icon("Edit", 14)}<span>Editar</span></button>
        <button type="button" class="doc-act" data-read-act="dup" title="Duplicar ficha" aria-label="Duplicar ficha">${icon("Copy", 14)}<span>Duplicar</span></button>
        <button type="button" class="doc-act" data-read-act="jump-conns" title="Ir a Conexiones y Backlinks" aria-label="Ir a Conexiones">${icon("Link", 14)}<span>${totalConns} ${totalConns === 1 ? "Conexión" : "Conexiones"}</span></button>
        <button type="button" class="doc-act${showAuto ? " active" : ""}" data-read-act="tgl-auto" title="Mostrar u ocultar menciones automáticas en lectura" aria-pressed="${showAuto ? "true" : "false"}">${icon("Sparkle", 14)}<span>Menciones auto</span></button>
      </div>`;

  const connSectionHTML = `
      <section class="conn-panel" data-conn-panel="1" aria-label="Conexiones y backlinks">
        <div class="conn-head">
          <h3>Conexiones y Backlinks <span class="c-num">${totalConns}</span></h3>
          <div class="conn-legend">
            <span><i class="lg-exp"></i>[[Enlace]]</span>
            <span><i class="lg-auto"></i>Mención auto</span>
            <span><i class="lg-brk"></i>Sin ficha</span>
          </div>
        </div>
        <div class="conn-block">
          <div class="conn-sub">Mencionada en [Backlinks] <span class="c-num">${conns.backlinks.length}</span></div>
          ${backlinksHTML}
        </div>
        ${relsHTML}
        ${outgoingHTML}
        ${brokenHTML}
        ${tlEventsHTML}
      </section>`;

  if (editorial) {
    v.innerHTML = `
      <div class="doc-editorial-wrap">
        ${backHTML}
        <article class="doc doc-editorial">
          <header class="doc-hero${e.img ? " has-img" : " no-img"}">
            ${e.img ? renderImgTag(e.img, "med", {
              className: "doc-hero-img",
              alt: e.name || "",
              style: `object-position:50% ${imgPos}%`,
              extra: ` data-lb-single="${esc(e.img)}" data-lb-cap="${esc(e.imgCaption || e.name || "")}" tabindex="0" role="button"`
            }) : ""}
            <div class="doc-hero-grad" aria-hidden="true"></div>
            <div class="doc-hero-top">
              <span class="doc-hero-kicker">${esc(brandKicker)}</span>
              ${e.img ? `<button type="button" class="doc-hero-zoom" data-lb-single="${esc(e.img)}" data-lb-cap="${esc(e.imgCaption || e.name || "")}" title="Ampliar imagen de portada" aria-label="Ampliar imagen de portada">⤢</button>` : ""}
            </div>
            <div class="doc-hero-head">
              ${e.year !== "" && e.year != null ? `<div class="doc-hero-year">${esc(String(e.year))}</div>` : ""}
              <div class="doc-hero-title-row">
                <h2 class="doc-hero-title">${esc(e.name || "Sin nombre")}</h2>
                ${headerActionsHTML}
              </div>
              <div class="doc-hero-sub">
                <span class="doc-hero-type-ic" style="color:${esc(curType.iconColor)}">${renderTypeIcon(curType, 16)}</span>
                <span>${esc(subParts.join(" · "))}</span>
              </div>
              ${tagList.length ? `<div class="doc-hero-tags">${tagList.map(t => `<span class="doc-hero-tag">${esc(t)}</span>`).join("")}</div>` : ""}
            </div>
          </header>
          <div class="doc-editorial-body">
            ${tocHTML}
            <div class="body doc-lead" id="doc-body">${bodyHTML}</div>
            ${contentBlocksHTML ? `<div class="doc-gold-rule" aria-hidden="true"></div>${contentBlocksHTML}` : ""}
            ${e.img && e.imgCaption ? `<p class="doc-hero-credit"><strong>Fondo:</strong> ${esc(e.imgCaption)}</p>` : ""}
            <div class="doc-gold-rule doc-gold-rule-soft" aria-hidden="true"></div>
            ${connSectionHTML}
          </div>
        </article>
      </div>`;
  } else {
    v.innerHTML = `
      <article class="doc">
        ${backHTML}
        <div class="doc-classic-head-row">
          <h2>
            <span class="badge" style="background:${esc(curType.iconColor)};color:${badgeFg(curType.iconColor)}">${renderTypeIcon(curType, 19)}</span>
            <span>${esc(e.name || "Sin nombre")}</span>
          </h2>
          ${headerActionsHTML}
        </div>
        <div class="meta">${esc(metaParts.join(" · "))}</div>
        ${e.img ? renderImgTag(e.img, "med", { className: "pic", alt: e.name || "", style: `object-position:50% ${imgPos}%`, extra: ` data-lb-single="${esc(e.img)}" data-lb-cap="${esc(e.imgCaption || e.name || "")}" tabindex="0" role="button"` }) : ""}
        ${tocHTML}
        <div class="body" id="doc-body">${bodyHTML}</div>
        ${contentBlocksHTML}
        ${e.img && e.imgCaption ? `<p class="doc-hero-credit"><strong>Fondo:</strong> ${esc(e.imgCaption)}</p>` : ""}
        ${connSectionHTML}
      </article>`;
  }

  const backBtn = v.querySelector('[data-read-act="go-back"]');
  if (backBtn) {
    backBtn.onclick = () => {
      const target = navHistory.pop();
      if (target && byId(target)) {
        editorActivePane = editorSplitMode ? paneIndex : 0;
        openEntry(target, false, false);
      }
    };
  }

  v.querySelector('[data-read-act="ed"]').onclick = () => {
    if (editorSplitMode) editorActivePane = paneIndex;
    openEntry(e.id, true, false);
  };
  v.querySelector('[data-read-act="dup"]').onclick = () => {
    if (editorSplitMode) editorActivePane = paneIndex;
    duplicateEntryObj(e);
  };
  v.querySelector('[data-read-act="jump-conns"]').onclick = () => {
    const panel = v.querySelector('[data-conn-panel="1"]');
    if (panel) {
      panel.scrollIntoView({ behavior: "smooth", block: "start" });
      panel.classList.add("conn-flash");
      setTimeout(() => panel.classList.remove("conn-flash"), 900);
    }
  };
  v.querySelector('[data-read-act="tgl-auto"]').onclick = () => {
    db.settings.showAutoMentions = !showAuto;
    scheduleSave();
    renderMain();
  };
  v.querySelectorAll("[data-jump-block]").forEach(btn => {
    btn.onclick = () => {
      const target = v.querySelector(`[data-read-block="${btn.dataset.jumpBlock}"]`);
      target?.scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });

  /* Clic y hover en enlaces dentro de la descripcion y del panel de conexiones */
  const navigateWiki = targetId => {
    if (!targetId || targetId === e.id || !byId(targetId)) return;
    if (editorSplitMode) editorActivePane = paneIndex;
    navHistory.push(e.id);
    if (navHistory.length > 30) navHistory.shift();
    openEntry(targetId, false, false);
  };

  v.querySelectorAll("[data-open-id]").forEach(el => {
    el.addEventListener("click", () => navigateWiki(el.dataset.openId));
    if (el.classList.contains("wl")) {
      el.addEventListener("keydown", ev => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          navigateWiki(el.dataset.openId);
        }
      });
      el.addEventListener("mouseenter", () => showWikiTipForLink(el));
      el.addEventListener("mouseleave", hideWikiTip);
      el.addEventListener("focus", () => showWikiTipForLink(el));
      el.addEventListener("blur", hideWikiTip);
    }
  });

  v.querySelectorAll("[data-create-name]").forEach(el => {
    el.addEventListener("click", () => openCreateMissingModal(el.dataset.createName));
    if (el.classList.contains("wl")) {
      el.addEventListener("keydown", ev => {
        if (ev.key === "Enter" || ev.key === " ") {
          ev.preventDefault();
          openCreateMissingModal(el.dataset.createName);
        }
      });
      el.addEventListener("mouseenter", () => showWikiTipForLink(el));
      el.addEventListener("mouseleave", hideWikiTip);
      el.addEventListener("focus", () => showWikiTipForLink(el));
      el.addEventListener("blur", hideWikiTip);
    }
  });

  v.querySelectorAll("[data-jump-tl]").forEach(el => {
    el.addEventListener("click", () => jumpToTimelineEvent(el.dataset.jumpTl, el.dataset.jumpEv));
  });

  hydrateImages(v);
  if (typeof hydrateMediaBlocks === "function") hydrateMediaBlocks(v);

  const openBlockLightbox = el => {
    const singleRef = el.dataset.lbSingle;
    if (singleRef) {
      openImageLightbox([{ ref: singleRef, caption: el.dataset.lbCap || "", alt: el.alt || "" }], 0);
      return;
    }
    const bIdx = Number(el.dataset.lbBlock);
    const iIdx = Number(el.dataset.lbIdx || 0);
    const blk = (e.contentBlocks || [])[bIdx];
    if (!blk) return;
    if (blk.type === "image" && blk.src) {
      openImageLightbox([{ ref: blk.src, caption: blk.caption || blk.title || "", alt: blk.alt || "" }], 0);
    } else if (blk.type === "gallery" && Array.isArray(blk.images) && blk.images.length) {
      openImageLightbox(blk.images.map(im => ({ ref: im.src, caption: im.caption || "", alt: im.alt || "" })), iIdx);
    }
  };

  v.querySelectorAll("[data-lb-block], [data-lb-single]").forEach(el => {
    el.addEventListener("click", () => openBlockLightbox(el));
    el.addEventListener("keydown", ev => {
      if (ev.key === "Enter" || ev.key === " ") {
        ev.preventDefault();
        openBlockLightbox(el);
      }
    });
  });
}

function duplicateEntryObj(e) {
  if (!e) return;
  const copy = {
    ...e,
    id: uid(),
    name: (e.name || "Ficha") + " [copia]",
    pinned: false,
    rels: Array.isArray(e.rels) ? e.rels.map(r => ({ ...r })) : [],
    contentBlocks: Array.isArray(e.contentBlocks) ? JSON.parse(JSON.stringify(e.contentBlocks)) : [],
    order: nextOrderIn(e.folder || "")
  };
  delete copy.gx;
  delete copy.gy;
  db.entries.push(copy);
  scheduleSave();
  openEntry(copy.id, true, false);
  showToast(`Ficha duplicada como «${copy.name}»`);
}

function renderContentBlocksRead(blocks, idx, showAuto, entryId) {
  if (!Array.isArray(blocks) || !blocks.length) return "";
  return `<section class="wiki-content-blocks">${blocks.map((b, i) => {
    const title = b.title ? `<h3>${renderRichBlockWithWikiMentions(b.title, entryId, idx, showAuto)}</h3>` : "";
    let content = "";
    if (b.type === "text") content = `<div class="wiki-block-text">${renderRichBlockWithWikiMentions(b.text || "", entryId, idx, showAuto)}</div>`;
    else if (b.type === "image") content = b.src ? `<figure>${renderImgTag(b.src, "med", { alt: b.alt || b.title || "", extra: ` data-lb-block="${i}" data-lb-idx="0" tabindex="0" role="button"` })}${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>` : "";
    else if (b.type === "gallery") content = `<div class="wiki-gallery">${(b.images || []).map((im, j) => `<figure>${renderImgTag(im.src, "thumb", { alt: im.alt || "", extra: ` data-lb-block="${i}" data-lb-idx="${j}" tabindex="0" role="button"` })}${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ""}</figure>`).join("")}</div>`;
    else if (b.type === "video") {
      if (b.src) {
        const syncSrc = MediaStore.resolveUrlSync(b.src);
        content = `<figure class="wiki-media-fig"><video class="wiki-video" controls playsinline preload="metadata"${b.loop ? " loop" : ""}${b.muted ? " muted" : ""}${syncSrc ? ` src="${esc(syncSrc)}"` : ""} data-media-src="${esc(b.src)}"></video>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>`;
      }
    }
    else if (b.type === "audio") {
      if (b.src) {
        const syncSrc = MediaStore.resolveUrlSync(b.src);
        const fileLabel = MediaStore.isMediaPath(b.src) ? b.src.split("/").pop() : "Pista de audio";
        content = `<div class="wiki-audio-card"><div class="wiki-audio-head"><span class="wiki-audio-ic">${icon("Audio", 16)}</span><span class="wiki-audio-name">${esc(b.caption || fileLabel)}</span>${MediaStore.isMediaPath(b.src) ? `<code class="wiki-media-path">${esc(b.src)}</code>` : ""}</div><audio class="wiki-audio" controls preload="metadata"${b.loop ? " loop" : ""}${syncSrc ? ` src="${esc(syncSrc)}"` : ""} data-media-src="${esc(b.src)}"></audio></div>`;
      }
    }
    else if (b.type === "model3d") {
      if (b.src) {
        content = `<figure class="wiki-model3d-fig"><div class="model3d-stage" data-model3d-host="${esc(b.src)}"><canvas class="model3d-canvas"></canvas><div class="model3d-status">Cargando modelo 3D…</div><div class="model3d-hud"><button type="button" class="ghost active" data-m3d="rot" title="Rotación automática">↻ Girar</button><button type="button" class="ghost" data-m3d="wire" title="Vista de malla">Malla</button><button type="button" class="ghost" data-m3d="reset" title="Restablecer cámara">Centrar</button></div></div>${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>`;
      }
    }
    else if (b.type === "quote") content = `<blockquote class="wiki-quote">${esc(b.text || "")}${b.source ? `<cite>${esc(b.source)}</cite>` : ""}</blockquote>`;
    else if (b.type === "table") content = `<div class="wiki-table-wrap"><table class="wiki-table"><tbody>${(b.rows || []).map(row => `<tr>${(row || []).map(cell => `<td>${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
    return `${i ? '<hr class="wiki-block-separator">' : ""}<section class="wiki-content-block wiki-block-${esc(b.type)}" data-read-block="${i}">${title}${content}</section>`;
  }).join("")}</section>`;
}

/* Aplica enlaces wiki y menciones automáticas a texto enriquecido sin perder su formato. */
function renderRichBlockWithWikiMentions(raw, entryId, idx, showAuto) {
  const template = document.createElement("template");
  template.innerHTML = sanitizeRichBlockHTML(raw);

  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT);
  const textNodes = [];
  let current;
  while ((current = walker.nextNode())) textNodes.push(current);

  textNodes.forEach(textNode => {
    const value = textNode.nodeValue || "";
    if (!value.trim()) return;
    const tokens = tokenizeBody(value, entryId, idx, showAuto);
    if (!tokens.some(token => token.kind !== "text")) return;

    const fragment = document.createDocumentFragment();
    tokens.forEach(token => {
      if (token.kind === "text") {
        fragment.appendChild(document.createTextNode(token.raw));
        return;
      }

      const link = document.createElement("span");
      link.className = "wl";
      link.setAttribute("role", "button");
      link.setAttribute("tabindex", "0");

      if (token.kind === "broken") {
        link.classList.add("wl-broken");
        link.dataset.createName = token.targetName;
        link.textContent = token.display;
      } else if (token.kind === "self") {
        link.classList.add("wl-self");
        link.title = "Esta misma ficha";
        link.removeAttribute("role");
        link.removeAttribute("tabindex");
        link.textContent = token.display;
      } else {
        const color = typeIconColor(token.target);
        link.classList.add(token.kind === "explicit" ? "wl-explicit" : "wl-auto");
        link.dataset.openId = token.target.id;
        link.dataset.linkKind = token.kind;
        link.style.setProperty("--lc", color);
        if (token.kind === "explicit") {
          const dot = document.createElement("span");
          dot.className = "wl-dot";
          dot.style.background = color;
          link.appendChild(dot);
        }
        link.appendChild(document.createTextNode(token.display));
      }
      fragment.appendChild(link);
    });
    textNode.parentNode.replaceChild(fragment, textNode);
  });

  return template.innerHTML;
}

function sanitizeRichBlockHTML(raw) {
  const template = document.createElement("template");
  const source = String(raw || "");
  // El contenido histórico era texto plano: escaparlo antes de tratarlo como HTML.
  template.innerHTML = /<\/?(b|strong|i|em|u|s|strike|ul|ol|li|p|br)(\s|>|\/)/i.test(source) ? source : esc(source).replace(/\n/g, "<br>");
  const allowed = new Set(["B", "STRONG", "I", "EM", "U", "S", "STRIKE", "UL", "OL", "LI", "P", "BR"]);
  const clean = node => {
    [...node.childNodes].forEach(child => {
      if (child.nodeType === Node.ELEMENT_NODE) {
        if (!allowed.has(child.tagName)) {
          child.replaceWith(document.createTextNode(child.textContent || ""));
        } else {
          [...child.attributes].forEach(attr => child.removeAttribute(attr.name));
          clean(child);
        }
      } else if (child.nodeType !== Node.TEXT_NODE) child.remove();
    });
  };
  clean(template.content);
  return template.innerHTML;
}

function ensureContentBlocks(entry) {
  if (!Array.isArray(entry.contentBlocks)) entry.contentBlocks = [];
  return entry.contentBlocks;
}

function renderContentBlocksEditor(v, entry, prefix) {
  const blocks = ensureContentBlocks(entry);
  const host = v.querySelector("[data-content-blocks]");
  if (!host) return;
  const typeNames = { text: "Texto", image: "Imagen", gallery: "Galería", video: "Vídeo", audio: "Audio", model3d: "Modelo 3D", quote: "Cita", table: "Tabla" };
  const actionButton = (label, glyph, attr, disabled = false) =>
    `<button type="button" class="content-block-action" ${attr} ${disabled ? "disabled" : ""} title="${label}" aria-label="${label}">${glyph}</button>`;

  host.innerHTML = blocks.map((b, i) => `<section class="content-block-editor content-block-${esc(b.type)}" data-block-index="${i}">
    <div class="content-block-tools">
      <span class="content-block-kind">${icon(({text:"Texto",image:"Imagen",gallery:"Galeria",video:"Video",audio:"Audio",model3d:"Model3D",quote:"Cita",table:"Tabla"})[b.type] || "Libro", 14)} ${typeNames[b.type] || "Bloque"}</span>
      <div class="content-block-actions">
        ${actionButton("Subir bloque", "↑", `data-block-up="${i}"`, i === 0)}
        ${actionButton("Bajar bloque", "↓", `data-block-down="${i}"`, i === blocks.length - 1)}
        ${actionButton("Eliminar bloque", "×", `data-block-remove="${i}"`)}
      </div>
    </div>
    <input class="content-block-title" data-block-title="${i}" value="${esc(b.title || "")}" placeholder="Título del bloque (opcional)" aria-label="Título del bloque">
    ${b.type === "text" ? `<div class="rich-text-tools" role="toolbar" aria-label="Formato de texto"><button type="button" data-rich-command="bold" title="Negrita"><b>B</b></button><button type="button" data-rich-command="italic" title="Cursiva"><i>I</i></button><button type="button" data-rich-command="underline" title="Subrayado"><u>U</u></button><button type="button" data-rich-command="strikeThrough" title="Tachado"><s>S</s></button><span></span><button type="button" data-rich-command="insertUnorderedList" title="Lista con viñetas">☷</button><button type="button" data-rich-command="insertOrderedList" title="Lista numerada">1.</button></div><div class="content-block-text rich-text-editor" data-rich-text="${i}" contenteditable="true" role="textbox" aria-multiline="true" data-placeholder="Escribe aquí…">${sanitizeRichBlockHTML(b.text || "")}</div>` : ""}
    ${b.type === "image" ? `<div class="content-image-editor" data-drop-image="${i}" tabindex="0">${b.src ? renderImgTag(b.src, "med", { className: "content-image-preview", alt: b.alt || b.title || "" }) : `<div class="content-image-empty">${icon("Imagen", 22)}<span>Sin imagen seleccionada · Arrastra aquí, pega con Ctrl+V o elige en media/</span></div>`}${b.src && MediaStore.isMediaPath(b.src) ? `<code class="media-ref-pill">${esc(b.src)}</code>` : ""}<div class="content-image-tools"><button type="button" class="ghost" data-block-image="${i}"${ImageStore.isAvailable() || MediaStore.isFolderConnected() ? "" : ' disabled title="Sin IndexedDB ni carpeta media/ vinculada"'}>${icon("Imagen", 14)} ${b.src ? "Subir otra" : "Subir imagen"}</button><button type="button" class="ghost" data-block-media-pick="${i}:image">${icon("FolderMedia", 14)} Desde media/</button>${b.src ? actionButton("Quitar imagen", "×", `data-block-image-remove="${i}"`) : ""}<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden data-block-file="${i}"></div></div><input class="content-block-caption" data-block-caption="${i}" value="${esc(b.caption || "")}" placeholder="Pie de imagen [opcional]" aria-label="Pie de imagen">` : ""}
    ${b.type === "gallery" ? `<div class="content-gallery-dropzone" data-drop-gallery="${i}" tabindex="0"><div class="content-gallery-editor">${(b.images || []).map((im,j)=>`<figure class="content-gallery-item">${renderImgTag(im.src, "thumb", { className: "content-gallery-thumb", alt: im.alt || "" })}<div class="content-gallery-caption-wrap"><input data-gallery-caption="${i}:${j}" value="${esc(im.caption || "")}" placeholder="Pie de foto [opcional]" aria-label="Pie de foto"></div><div class="content-gallery-controls"><button type="button" class="content-block-action" data-gallery-left="${i}:${j}" ${j === 0 ? "disabled" : ""} title="Mover a la izquierda" aria-label="Mover a la izquierda">←</button><button type="button" class="content-block-action" data-gallery-right="${i}:${j}" ${j === (b.images.length - 1) ? "disabled" : ""} title="Mover a la derecha" aria-label="Mover a la derecha">→</button><button type="button" class="content-block-action" data-gallery-remove="${i}:${j}" title="Quitar imagen" aria-label="Quitar imagen">×</button></div></figure>`).join("")}</div><div class="content-gallery-add"><input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple hidden data-gallery-files="${i}"><button type="button" class="ghost" data-gallery-add="${i}"${ImageStore.isAvailable() || MediaStore.isFolderConnected() ? "" : ' disabled'}>${icon("Imagen", 14)} Subir imágenes</button><button type="button" class="ghost" data-gallery-media-pick="${i}">${icon("FolderMedia", 14)} Desde media/</button><span class="content-editor-hint">Arrastra varias imágenes aquí o pega con Ctrl+V</span></div></div>` : ""}
    ${b.type === "video" ? `<div class="content-media-editor" data-drop-media="${i}:video">${b.src ? `<video class="content-video-preview" controls playsinline preload="metadata"${b.loop ? " loop" : ""}${b.muted ? " muted" : ""} data-media-src="${esc(b.src)}"></video><code class="media-ref-pill">${esc(b.src)}</code>` : `<div class="content-image-empty">${icon("Video", 22)}<span>Sin vídeo · Sube MP4/WebM o elige desde <code>media/videos/</code></span></div>`}<div class="content-image-tools"><button type="button" class="ghost" data-media-upload="${i}:video">${icon("Video", 14)} ${b.src ? "Cambiar vídeo" : "Subir vídeo"}</button><button type="button" class="ghost" data-block-media-pick="${i}:video">${icon("FolderMedia", 14)} Desde media/</button>${b.src ? actionButton("Quitar vídeo", "×", `data-block-image-remove="${i}"`) : ""}<input type="file" accept="video/mp4,video/webm,video/ogg,.mov" hidden data-media-file="${i}:video"></div><div class="row" style="margin-top:4px"><label class="field-check" style="margin:0"><input type="checkbox" data-media-loop="${i}"${b.loop ? " checked" : ""}><span>Bucle</span></label><label class="field-check" style="margin:0"><input type="checkbox" data-media-muted="${i}"${b.muted ? " checked" : ""}><span>Silenciado al iniciar</span></label></div></div><input class="content-block-caption" data-block-caption="${i}" value="${esc(b.caption || "")}" placeholder="Pie del vídeo [opcional]" aria-label="Pie del vídeo">` : ""}
    ${b.type === "audio" ? `<div class="content-media-editor" data-drop-media="${i}:audio">${b.src ? `<audio class="wiki-audio" controls preload="metadata"${b.loop ? " loop" : ""} data-media-src="${esc(b.src)}"></audio><code class="media-ref-pill">${esc(b.src)}</code>` : `<div class="content-image-empty">${icon("Audio", 22)}<span>Sin sonido · Sube MP3/WAV/OGG o elige desde <code>media/audio/</code></span></div>`}<div class="content-image-tools"><button type="button" class="ghost" data-media-upload="${i}:audio">${icon("Audio", 14)} ${b.src ? "Cambiar audio" : "Subir audio"}</button><button type="button" class="ghost" data-block-media-pick="${i}:audio">${icon("FolderMedia", 14)} Desde media/</button>${b.src ? actionButton("Quitar audio", "×", `data-block-image-remove="${i}"`) : ""}<input type="file" accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/flac,.m4a,.mp3,.wav,.ogg" hidden data-media-file="${i}:audio"></div><div class="row" style="margin-top:4px"><label class="field-check" style="margin:0"><input type="checkbox" data-media-loop="${i}"${b.loop ? " checked" : ""}><span>Reproducir en bucle</span></label></div></div><input class="content-block-caption" data-block-caption="${i}" value="${esc(b.caption || "")}" placeholder="Título o nota de la pista [opcional]" aria-label="Nota del audio">` : ""}
    ${b.type === "model3d" ? `<div class="content-media-editor" data-drop-media="${i}:model3d">${b.src ? `<div class="model3d-stage model3d-stage-sm" data-model3d-host="${esc(b.src)}"><canvas class="model3d-canvas"></canvas><div class="model3d-status">Cargando modelo 3D…</div><div class="model3d-hud"><button type="button" class="ghost active" data-m3d="rot">↻</button><button type="button" class="ghost" data-m3d="wire">Malla</button><button type="button" class="ghost" data-m3d="reset">Centrar</button></div></div><code class="media-ref-pill">${esc(b.src)}</code>` : `<div class="content-image-empty">${icon("Model3D", 22)}<span>Sin modelo 3D · Sube .GLB o .OBJ o elige desde <code>media/models/</code></span></div>`}<div class="content-image-tools"><button type="button" class="ghost" data-media-upload="${i}:model3d">${icon("Model3D", 14)} ${b.src ? "Cambiar modelo" : "Subir .GLB / .OBJ"}</button><button type="button" class="ghost" data-block-media-pick="${i}:model3d">${icon("FolderMedia", 14)} Desde media/</button>${b.src ? actionButton("Quitar modelo", "×", `data-block-image-remove="${i}"`) : ""}<input type="file" accept=".glb,.obj,model/gltf-binary" hidden data-media-file="${i}:model3d"></div></div><input class="content-block-caption" data-block-caption="${i}" value="${esc(b.caption || "")}" placeholder="Pie del modelo 3D [opcional]" aria-label="Pie del modelo 3D">` : ""}
    ${b.type === "quote" ? `<textarea class="content-block-text content-block-quote" data-block-text="${i}" rows="3" placeholder="Escribe la cita…" aria-label="Cita">${esc(b.text || "")}</textarea><input class="content-block-caption" data-block-source="${i}" value="${esc(b.source || "")}" placeholder="Fuente o autor (opcional)" aria-label="Fuente o autor">` : ""}
    ${b.type === "table" ? `<textarea class="content-block-text content-block-table" data-block-table="${i}" rows="4" placeholder="Encabezado 1 | Encabezado 2\nDato 1 | Dato 2" aria-label="Contenido de tabla">${(b.rows || []).map(r=>r.join(" | ")).join("\n")}</textarea><small class="content-editor-hint">Una fila por línea; separa las celdas con |</small>` : ""}
  </section>`).join('<hr class="wiki-block-separator editor-block-separator">');

  host.querySelectorAll("[data-block-title]").forEach(el => el.oninput = () => { blocks[+el.dataset.blockTitle].title = el.value; scheduleSave(); });
  host.querySelectorAll("[data-rich-text]").forEach(el => el.addEventListener("input", () => { blocks[+el.dataset.richText].text = el.innerHTML; scheduleSave(); }));
  host.querySelectorAll("[data-rich-command]").forEach(btn => btn.addEventListener("mousedown", ev => ev.preventDefault()));
  host.querySelectorAll("[data-rich-command]").forEach(btn => btn.addEventListener("click", () => {
    const editor = btn.closest(".content-block-editor")?.querySelector("[data-rich-text]");
    if (!editor) return;
    editor.focus();
    document.execCommand(btn.dataset.richCommand, false, null);
    blocks[+editor.dataset.richText].text = editor.innerHTML;
    scheduleSave();
  }));
  host.querySelectorAll("[data-block-text]").forEach(el => el.oninput = () => { blocks[+el.dataset.blockText].text = el.value; scheduleSave(); });
  host.querySelectorAll("[data-block-caption]").forEach(el => el.oninput = () => { blocks[+el.dataset.blockCaption].caption = el.value; scheduleSave(); });
  host.querySelectorAll("[data-block-source]").forEach(el => el.oninput = () => { blocks[+el.dataset.blockSource].source = el.value; scheduleSave(); });
  host.querySelectorAll("[data-block-table]").forEach(el => el.oninput = () => { blocks[+el.dataset.blockTable].rows = el.value.split("\n").filter(Boolean).map(r=>r.split("|").map(c=>c.trim())); scheduleSave(); });
  const addFilesToGallery = async (blockIdx, files) => {
    const res = await MediaStore.putManyImages(files);
    if (!res.refs.length) return;
    if (!Array.isArray(blocks[blockIdx].images)) blocks[blockIdx].images = [];
    res.refs.forEach(ref => blocks[blockIdx].images.push({ src: ref, caption: "" }));
    scheduleSave();
    renderContentBlocksEditor(v, entry, prefix);
  };

  const setBlockImageFile = async (blockIdx, file) => {
    if (!file) return;
    try {
      const ref = await MediaStore.putFile(file, "image");
      blocks[blockIdx].src = ref;
      scheduleSave();
      renderContentBlocksEditor(v, entry, prefix);
    } catch (err) {
      showToast(err?.message || "No se pudo guardar la imagen");
    }
  };

  const setBlockMediaFile = async (blockIdx, kind, file) => {
    if (!file) return;
    try {
      showToast("Guardando archivo multimedia…");
      const ref = await MediaStore.putFile(file, kind);
      blocks[blockIdx].src = ref;
      scheduleSave();
      renderContentBlocksEditor(v, entry, prefix);
      showToast(MediaStore.isMediaPath(ref) ? `Guardado en ${ref}` : "Archivo multimedia guardado");
    } catch (err) {
      showToast(err?.message || "No se pudo guardar el archivo");
    }
  };

  host.querySelectorAll("[data-block-image]").forEach(btn => btn.onclick = () => host.querySelector(`[data-block-file="${btn.dataset.blockImage}"]`).click());
  host.querySelectorAll("[data-block-file]").forEach(inp => inp.onchange = async () => {
    const f = inp.files[0];
    if (f) await setBlockImageFile(+inp.dataset.blockFile, f);
    inp.value = "";
  });
  host.querySelectorAll("[data-block-image-remove]").forEach(btn => btn.onclick = () => {
    blocks[+btn.dataset.blockImageRemove].src = "";
    scheduleSave();
    renderContentBlocksEditor(v, entry, prefix);
  });
  host.querySelectorAll("[data-gallery-add]").forEach(btn => btn.onclick = () => host.querySelector(`[data-gallery-files="${btn.dataset.galleryAdd}"]`).click());
  host.querySelectorAll("[data-gallery-files]").forEach(inp => inp.onchange = async () => {
    if (inp.files?.length) await addFilesToGallery(+inp.dataset.galleryFiles, inp.files);
    inp.value = "";
  });
  host.querySelectorAll("[data-gallery-caption]").forEach(el => el.oninput = () => {
    const [i, j] = el.dataset.galleryCaption.split(":").map(Number);
    blocks[i].images[j].caption = el.value;
    scheduleSave();
  });
  host.querySelectorAll("[data-gallery-left]").forEach(btn => btn.onclick = () => {
    const [i, j] = btn.dataset.galleryLeft.split(":").map(Number);
    if (j <= 0) return;
    const arr = blocks[i].images;
    [arr[j - 1], arr[j]] = [arr[j], arr[j - 1]];
    scheduleSave();
    renderContentBlocksEditor(v, entry, prefix);
  });
  host.querySelectorAll("[data-gallery-right]").forEach(btn => btn.onclick = () => {
    const [i, j] = btn.dataset.galleryRight.split(":").map(Number);
    const arr = blocks[i].images;
    if (j >= arr.length - 1) return;
    [arr[j + 1], arr[j]] = [arr[j], arr[j + 1]];
    scheduleSave();
    renderContentBlocksEditor(v, entry, prefix);
  });
  host.querySelectorAll("[data-gallery-remove]").forEach(btn => btn.onclick = () => {
    const [i, j] = btn.dataset.galleryRemove.split(":").map(Number);
    blocks[i].images.splice(j, 1);
    scheduleSave();
    renderContentBlocksEditor(v, entry, prefix);
  });
  host.querySelectorAll("[data-block-remove]").forEach(btn => btn.onclick = () => { blocks.splice(+btn.dataset.blockRemove, 1); scheduleSave(); renderContentBlocksEditor(v, entry, prefix); });
  host.querySelectorAll("[data-block-up]").forEach(btn => btn.onclick = () => { const i = +btn.dataset.blockUp; [blocks[i - 1], blocks[i]] = [blocks[i], blocks[i - 1]]; scheduleSave(); renderContentBlocksEditor(v, entry, prefix); });
  host.querySelectorAll("[data-block-down]").forEach(btn => btn.onclick = () => { const i = +btn.dataset.blockDown; [blocks[i + 1], blocks[i]] = [blocks[i], blocks[i + 1]]; scheduleSave(); renderContentBlocksEditor(v, entry, prefix); });

  host.querySelectorAll("[data-drop-image]").forEach(zone => {
    const i = +zone.dataset.dropImage;
    zone.addEventListener("dragover", ev => { ev.preventDefault(); zone.classList.add("drop-active"); });
    zone.addEventListener("dragleave", ev => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("drop-active"); });
    zone.addEventListener("drop", async ev => {
      ev.preventDefault();
      zone.classList.remove("drop-active");
      const file = Array.from(ev.dataTransfer?.files || []).find(f => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(f.name || ""));
      if (file) await setBlockImageFile(i, file);
    });
    zone.addEventListener("paste", async ev => {
      const files = Array.from(ev.clipboardData?.items || [])
        .filter(it => it.kind === "file" && it.type.startsWith("image/"))
        .map(it => it.getAsFile())
        .filter(Boolean);
      if (files.length) {
        ev.preventDefault();
        await setBlockImageFile(i, files[0]);
      }
    });
  });

  host.querySelectorAll("[data-drop-gallery]").forEach(zone => {
    const i = +zone.dataset.dropGallery;
    zone.addEventListener("dragover", ev => { ev.preventDefault(); zone.classList.add("drop-active"); });
    zone.addEventListener("dragleave", ev => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("drop-active"); });
    zone.addEventListener("drop", async ev => {
      ev.preventDefault();
      zone.classList.remove("drop-active");
      const files = Array.from(ev.dataTransfer?.files || []).filter(f => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(f.name || ""));
      if (files.length) await addFilesToGallery(i, files);
    });
    zone.addEventListener("paste", async ev => {
      const files = Array.from(ev.clipboardData?.items || [])
        .filter(it => it.kind === "file" && it.type.startsWith("image/"))
        .map(it => it.getAsFile())
        .filter(Boolean);
      if (files.length) {
        ev.preventDefault();
        await addFilesToGallery(i, files);
      }
    });
  });

  host.querySelectorAll("[data-media-upload]").forEach(btn => {
    btn.onclick = () => host.querySelector(`[data-media-file="${btn.dataset.mediaUpload}"]`)?.click();
  });
  host.querySelectorAll("[data-media-file]").forEach(inp => {
    inp.onchange = async () => {
      const [idxStr, kind] = inp.dataset.mediaFile.split(":");
      const f = inp.files[0];
      if (f) await setBlockMediaFile(+idxStr, kind, f);
      inp.value = "";
    };
  });
  host.querySelectorAll("[data-block-media-pick]").forEach(btn => {
    btn.onclick = () => {
      const [idxStr, kind] = btn.dataset.blockMediaPick.split(":");
      const i = +idxStr;
      openMediaPickerModal({
        kind,
        currentRef: blocks[i]?.src || "",
        onSelect: ref => {
          blocks[i].src = ref;
          scheduleSave();
          renderContentBlocksEditor(v, entry, prefix);
        }
      });
    };
  });
  host.querySelectorAll("[data-gallery-media-pick]").forEach(btn => {
    btn.onclick = () => {
      const i = +btn.dataset.galleryMediaPick;
      openMediaPickerModal({
        kind: "image",
        currentRef: "",
        onSelect: ref => {
          if (!Array.isArray(blocks[i].images)) blocks[i].images = [];
          blocks[i].images.push({ src: ref, caption: "" });
          scheduleSave();
          renderContentBlocksEditor(v, entry, prefix);
        }
      });
    };
  });
  host.querySelectorAll("[data-media-loop]").forEach(cb => {
    cb.onchange = () => { blocks[+cb.dataset.mediaLoop].loop = cb.checked; scheduleSave(); };
  });
  host.querySelectorAll("[data-media-muted]").forEach(cb => {
    cb.onchange = () => { blocks[+cb.dataset.mediaMuted].muted = cb.checked; scheduleSave(); };
  });
  host.querySelectorAll("[data-drop-media]").forEach(zone => {
    const [idxStr, kind] = zone.dataset.dropMedia.split(":");
    const i = +idxStr;
    zone.addEventListener("dragover", ev => { ev.preventDefault(); zone.classList.add("drop-active"); });
    zone.addEventListener("dragleave", ev => { if (!zone.contains(ev.relatedTarget)) zone.classList.remove("drop-active"); });
    zone.addEventListener("drop", async ev => {
      ev.preventDefault();
      zone.classList.remove("drop-active");
      const file = ev.dataTransfer?.files?.[0];
      if (file) await setBlockMediaFile(i, kind, file);
    });
  });

  hydrateImages(host);
  if (typeof hydrateMediaBlocks === "function") hydrateMediaBlocks(host);
}

function updateEditorStats(entry, statsEl) {
  if (!statsEl) return;
  const idx = buildLinkIndex();
  const tokens = getEntryLinkSections(entry, idx, true).flatMap(section => section.tokens);
  const expTargets = new Set();
  const autoTargets = new Set();
  const brokenNames = new Set();

  tokens.forEach(tok => {
    if (tok.kind === "explicit") expTargets.add(tok.target.id);
    else if (tok.kind === "auto") autoTargets.add(tok.target.id);
    else if (tok.kind === "broken") brokenNames.add(normKey(tok.targetName));
  });

  const parts = [];
  parts.push(`<span class="st-chip ok">[[ ]] ${expTargets.size} enlace${expTargets.size === 1 ? "" : "s"}</span>`);
  parts.push(`<span class="st-chip auto">Auto ${autoTargets.size} mención${autoTargets.size === 1 ? "" : "es"}</span>`);
  if (brokenNames.size) {
    parts.push(`<span class="st-chip warn">Sin ficha: ${brokenNames.size}</span>`);
  }
  parts.push(`<span>Escribe <strong>[[</strong> para autocompletar o pon el nombre directo para mención automática</span>`);
  statsEl.innerHTML = parts.join("");
}

function renderEntryEditor(v, e, paneIndex = 0) {
  const origName = (e.name || "").trim();
  const folderOptions =
    `<option value="">Raíz [sin carpeta]</option>` +
    db.folders.map(f => `<option value="${esc(f.id)}"${e.folder === f.id ? " selected" : ""}>${esc(f.name)}</option>`).join("");

  v.innerHTML = `
    <div class="doc doc-editor-form">
      <div class="editor-sticky-bar">
        <div class="editor-sticky-left">
          <span class="editor-mode-pill">Editando</span>
          <strong class="editor-sticky-title" id="ed-live-title">${esc(e.name || "Sin nombre")}</strong>
        </div>
        <div class="editor-sticky-acts">
          <button type="button" id="done-top" title="Guardar y volver al modo lectura [Esc]">${icon("Ojo", 14)}<span>Ver ficha</span></button>
          <button type="button" class="ghost" id="dup-top" title="Duplicar esta ficha" aria-label="Duplicar ficha">${icon("Copy", 14)}</button>
          <button type="button" class="ghost danger-text" id="del-top" title="Eliminar ficha" aria-label="Eliminar ficha">${icon("Trash", 14)}</button>
        </div>
      </div>

      <label for="f-name">Nombre</label>
      <input id="f-name" value="${esc(e.name || "")}" placeholder="Ej. Marcus, Nave Aurora, Umbralis…">

      <label>Tipo · <strong id="tpn" style="color:${esc(typeTextColor(e))}">${esc(typeLabel(e))}</strong></label>
      <div class="types">
        ${getSortedTypes().map(t => `
          <button type="button" class="tp${t.id === e.typeId ? " on" : ""}" data-t="${esc(t.id)}" title="${esc(t.label)}">
            <span style="display:inline-flex;color:${t.id === e.typeId ? "#fff" : esc(t.iconColor)}">${renderTypeIcon(t, 16)}</span><span>${esc(t.label)}</span>
          </button>`).join("")}
        <button type="button" class="tp tp-add" id="tp-manage-inline" title="Añadir, editar u ordenar tipos e iconos" aria-label="Gestionar tipos e iconos">+</button>
      </div>

      <div class="grid-2">
        <div>
          <label for="f-year">Año [opcional]</label>
          <input id="f-year" type="number" value="${e.year ?? ""}" placeholder="Ej. 2450">
        </div>
        <div>
          <label for="f-folder">Carpeta</label>
          <select id="f-folder">${folderOptions}</select>
        </div>
      </div>

      <label for="f-aliases">Alias / Apodos / Plurales [separados por comas]</label>
      <input id="f-aliases" value="${esc(e.aliases || "")}" placeholder="Ej. Imperio Umbralis, los Umbralis, UM">
      <label class="field-check">
        <input id="f-auto" type="checkbox"${e.autoMention !== false ? " checked" : ""}>
        <span>Detectar automáticamente este nombre y sus alias en otras descripciones [mín. 3 letras]</span>
      </label>

      <label for="f-tags">Etiquetas [separadas por comas]</label>
      <input id="f-tags" value="${esc(e.tags || "")}" placeholder="Ej. imperial, piloto, tecnología prohibida">

      <label>Imagen de portada / fondo [opcional]</label>
      <div class="cover-editor-box cover-dropzone" id="cover-drop">
        ${e.img ? `
          <div class="cover-pos-preview" id="cover-pos-preview" title="Arrastra verticalmente para encuadrar la portada">
            ${renderImgTag(e.img, "med", { className: "cover-pos-img", alt: e.name || "", style: `object-position:50% ${Number.isFinite(Number(e.imgPos)) ? Math.max(0, Math.min(100, Math.round(Number(e.imgPos)))) : 25}%` })}
            <div class="cover-pos-grad" aria-hidden="true"></div>
            <span class="cover-pos-drag-hint">↕ Arrastra para encuadrar</span>
            <div class="cover-pos-overlay">
              ${e.year !== "" && e.year != null ? `<span class="cover-pos-year">${esc(String(e.year))}</span>` : ""}
              <strong class="cover-pos-title" id="cover-pos-title">${esc(e.name || "Vista previa del título")}</strong>
            </div>
          </div>
          <div class="cover-pos-controls">
            <div class="cover-pos-presets" role="group" aria-label="Encuadre rápido">
              <button type="button" class="ghost${(e.imgPos ?? 25) <= 22 ? " active" : ""}" data-img-preset="15">Arriba</button>
              <button type="button" class="ghost${(e.imgPos ?? 25) > 22 && (e.imgPos ?? 25) < 75 ? " active" : ""}" data-img-preset="50">Centro</button>
              <button type="button" class="ghost${(e.imgPos ?? 25) >= 75 ? " active" : ""}" data-img-preset="85">Abajo</button>
            </div>
            <div class="cover-pos-slider-wrap">
              <label for="img-pos" class="cover-pos-lbl">Posición vertical: <strong id="img-pos-val">${Number.isFinite(Number(e.imgPos)) ? Math.max(0, Math.min(100, Math.round(Number(e.imgPos)))) : 25}%</strong></label>
              <input id="img-pos" type="range" min="0" max="100" step="1" value="${Number.isFinite(Number(e.imgPos)) ? Math.max(0, Math.min(100, Math.round(Number(e.imgPos)))) : 25}">
            </div>
          </div>
          <input id="img-caption" class="cover-caption-input" value="${esc(e.imgCaption || "")}" placeholder="Crédito o nota de la portada [opcional, ej. Ilustración de…]" aria-label="Crédito o nota de la portada">` : ""}
        <div class="row" style="margin-top:${e.img ? "8px" : "0"}">
          ${!e.img ? `<span class="thumb ph" style="color:${esc(typeIconColor(e))}">${renderTypeIcon(e, 22)}</span>` : ""}
          <button type="button" class="ghost" id="img-pick"${ImageStore.isAvailable() || MediaStore.isFolderConnected() ? "" : ' disabled title="Sin IndexedDB ni carpeta media/ vinculada"'}>${e.img ? "Cambiar imagen" : "Subir imagen"}</button>
          <button type="button" class="ghost" id="img-media-pick">${icon("FolderMedia", 14)} Desde media/</button>
          ${e.img ? `<button type="button" class="ghost" id="img-del">Quitar</button>` : ""}
          <input id="img-file" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
        </div>
      </div>

      <div class="lbl-row">
        <label for="f-body">Descripción</label>
        <button type="button" class="ghost" id="ins-link" title="Insertar enlace interno [[Nombre]]">+ Enlace [[</button>
      </div>
      <textarea id="f-body" placeholder="Escribe la historia, rasgos y notas. Pon el nombre de otra ficha para mención automática o escribe [[ para autocompletar…">${esc(e.body || "")}</textarea>
      <div id="ed-stats" class="editor-link-stats"></div>
      <section class="content-blocks-editor"><div class="content-blocks-head-row"><h3 class="content-blocks-heading">Contenido adicional</h3><button type="button" class="ghost" id="apply-tpl-btn" style="padding:3px 9px;font-size:11.5px"${(getType(e).templateBlocks?.length || (getType(e).templateBody || "").trim()) ? "" : " hidden"} title="Insertar los bloques de la plantilla configurada para este tipo">+ Aplicar plantilla del tipo</button></div><div data-content-blocks></div><nav class="content-insert-toolbar" aria-label="Añadir contenido">
        <span class="content-insert-label">Añadir</span>
        <button type="button" data-content-add="text" title="Añadir texto">${icon("Texto",16)}<span>Texto</span></button>
        <button type="button" data-content-add="image" title="Añadir imagen">${icon("Imagen",16)}<span>Imagen</span></button>
        <button type="button" data-content-add="gallery" title="Añadir galería">${icon("Galeria",16)}<span>Galería</span></button>
        <button type="button" data-content-add="video" title="Añadir vídeo [media/videos/]">${icon("Video",16)}<span>Vídeo</span></button>
        <button type="button" data-content-add="audio" title="Añadir audio o sonido [media/audio/]">${icon("Audio",16)}<span>Audio</span></button>
        <button type="button" data-content-add="model3d" title="Añadir modelo 3D .GLB/.OBJ [media/models/]">${icon("Model3D",16)}<span>Modelo 3D</span></button>
        <button type="button" data-content-add="quote" title="Añadir cita">${icon("Cita",16)}<span>Cita</span></button>
        <button type="button" data-content-add="table" title="Añadir tabla">${icon("Tabla",16)}<span>Tabla</span></button>
      </nav></section>

      <div class="row" style="margin-top:16px">
        <button id="done">Terminar edición</button>
        <button class="danger" id="del">Eliminar ficha</button>
      </div>
    </div>`;

  const instancePrefix = v.dataset.editorPrefix || `editor-${String(e.id).replace(/[^a-zA-Z0-9_-]/g, "")}`;
  v.querySelectorAll("[id]").forEach(el => {
    const originalId = el.id;
    el.dataset.editorField = originalId;
    el.id = `${instancePrefix}-${originalId}`;
  });
  v.querySelectorAll("label[for]").forEach(label => {
    label.htmlFor = `${instancePrefix}-${label.htmlFor}`;
  });
  const $in = id => v.querySelector(`[data-editor-field="${id}"]`);
  const bodyEl = $in("f-body");
  renderContentBlocksEditor(v, e, instancePrefix);
  v.querySelectorAll("[data-content-add]").forEach(btn => btn.onclick = () => {
    const type = btn.dataset.contentAdd;
    const block = { id: uid(), type, title: "" };
    if (type === "text" || type === "quote") block.text = "";
    if (type === "image" || type === "video" || type === "audio" || type === "model3d") block.src = "";
    if (type === "gallery") block.images = [];
    if (type === "table") block.rows = [["", ""], ["", ""]];
    ensureContentBlocks(e).push(block);
    scheduleSave();
    renderContentBlocksEditor(v, e, instancePrefix);
    const index = e.contentBlocks.length - 1;
    if (type === "image") {
      if (ImageStore.isAvailable() || MediaStore.isFolderConnected()) requestAnimationFrame(() => v.querySelector(`[data-block-file="${index}"]`)?.click());
      else showToast("Sin IndexedDB ni carpeta media/ vinculada");
    }
    if (type === "gallery") {
      if (ImageStore.isAvailable() || MediaStore.isFolderConnected()) requestAnimationFrame(() => v.querySelector(`[data-gallery-files="${index}"]`)?.click());
      else showToast("Sin IndexedDB ni carpeta media/ vinculada");
    }
    if (type === "video" || type === "audio" || type === "model3d") {
      requestAnimationFrame(() => v.querySelector(`[data-media-file="${index}:${type}"]`)?.click());
    }
    if (type === "text") requestAnimationFrame(() => v.querySelector(`[data-rich-text="${index}"]`)?.focus());
    if (type === "quote") requestAnimationFrame(() => v.querySelector(`[data-block-text="${index}"]`)?.focus());
  });
  const statsEl = $in("ed-stats");
  let statsTimer = null;

  const refreshStatsSoon = () => {
    clearTimeout(statsTimer);
    statsTimer = setTimeout(() => updateEditorStats(e, statsEl), 120);
  };

  const syncFields = () => {
    e.name = $in("f-name").value;
    const prevTitle = $in("cover-pos-title");
    if (prevTitle) prevTitle.textContent = e.name || "Vista previa del título";
    const liveTitle = $in("ed-live-title");
    if (liveTitle) liveTitle.textContent = e.name.trim() || "Sin nombre";
    e.year = $in("f-year").value === "" ? "" : Number($in("f-year").value);
    const nextFolder = $in("f-folder").value;
    if (nextFolder !== e.folder) {
      e.folder = nextFolder;
      e.order = nextOrderIn(nextFolder);
    }
    e.aliases = $in("f-aliases").value;
    e.autoMention = $in("f-auto").checked;
    e.tags = $in("f-tags").value;
    e.body = bodyEl.value;
    scheduleSave();
    renderList();
    refreshEditorTabLabels();
    refreshStatsSoon();
  };

  $in("f-name").oninput = syncFields;
  $in("f-year").oninput = syncFields;
  $in("f-aliases").oninput = syncFields;
  $in("f-auto").onchange = syncFields;
  $in("f-tags").oninput = syncFields;
  $in("f-folder").onchange = syncFields;

  bodyEl.addEventListener("input", () => {
    syncFields();
    updateAutocomplete(bodyEl, e.id);
  });
  bodyEl.addEventListener("click", () => updateAutocomplete(bodyEl, e.id));
  bodyEl.addEventListener("scroll", () => {
    if (acState.open) renderAutocomplete();
  });
  bodyEl.addEventListener("blur", () => {
    setTimeout(() => {
      if (document.activeElement !== bodyEl) closeAutocomplete();
    }, 120);
  });
  bodyEl.addEventListener("keydown", ev => {
    if (!acState.open) {
      if (ev.key === "ArrowLeft" || ev.key === "ArrowRight") {
        setTimeout(() => updateAutocomplete(bodyEl, e.id), 0);
      }
      return;
    }
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      acState.activeIdx = (acState.activeIdx + 1) % acState.items.length;
      renderAutocomplete();
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      acState.activeIdx = (acState.activeIdx - 1 + acState.items.length) % acState.items.length;
      renderAutocomplete();
    } else if (ev.key === "Enter" || ev.key === "Tab") {
      ev.preventDefault();
      applyAutocompleteSelection(acState.activeIdx);
    } else if (ev.key === "Escape") {
      ev.preventDefault();
      ev.stopPropagation();
      closeAutocomplete();
    }
  });

  $in("ins-link").onclick = () => {
    const start = bodyEl.selectionStart;
    const end = bodyEl.selectionEnd;
    const selected = bodyEl.value.slice(start, end);
    const val = bodyEl.value;
    if (selected) {
      bodyEl.value = val.slice(0, start) + `[[${selected}]]` + val.slice(end);
      bodyEl.selectionStart = bodyEl.selectionEnd = start + selected.length + 4;
      bodyEl.focus();
      syncFields();
    } else {
      bodyEl.value = val.slice(0, start) + "[[" + val.slice(end);
      bodyEl.selectionStart = bodyEl.selectionEnd = start + 2;
      bodyEl.focus();
      syncFields();
      updateAutocomplete(bodyEl, e.id);
    }
  };

  const syncApplyTplBtn = tObj => {
    const tplBtn = $in("apply-tpl-btn");
    if (!tplBtn) return;
    const hasTpl = Boolean((tObj.templateBody || "").trim() || (Array.isArray(tObj.templateBlocks) && tObj.templateBlocks.length));
    tplBtn.hidden = !hasTpl;
  };
  const applyTplBtn = $in("apply-tpl-btn");
  if (applyTplBtn) {
    applyTplBtn.onclick = () => {
      const tObj = getType(e);
      if (applyTypeTemplateToEntry(e, tObj, true)) {
        bodyEl.value = e.body || "";
        scheduleSave();
        renderContentBlocksEditor(v, e, instancePrefix);
        showToast(`Plantilla de «${tObj.label}» aplicada`);
      }
    };
  }

  v.querySelectorAll(".tp[data-t]").forEach(btn => {
    btn.onclick = () => {
      const tObj = getType(btn.dataset.t);
      e.typeId = tObj.id;
      e.type = tObj.label;
      v.querySelectorAll(".tp[data-t]").forEach(b => b.classList.toggle("on", b === btn));
      const tpn = $in("tpn");
      if (tpn) {
        tpn.textContent = tObj.label;
        tpn.style.color = typeTextColor(tObj);
      }
      syncApplyTplBtn(tObj);
      if (applyTypeTemplateToEntry(e, tObj, false)) {
        bodyEl.value = e.body || "";
        renderContentBlocksEditor(v, e, instancePrefix);
        showToast(`Plantilla de «${tObj.label}» aplicada`);
      }
      scheduleSave();
      renderList();
    };
  });

  const addTypeBtn = $in("tp-manage-inline");
  if (addTypeBtn) {
    addTypeBtn.onclick = () => openTypesManagerModal();
  }

  const applyCoverFile = async file => {
    if (!file) return;
    try {
      const ref = await MediaStore.putFile(file, "image");
      e.img = ref;
      scheduleSave();
      renderEntryEditor(v, e, paneIndex);
    } catch (err) {
      showToast(err?.message || "No se pudo guardar la imagen");
    }
  };
  $in("img-pick").onclick = () => $in("img-file").click();
  $in("img-media-pick").onclick = () => {
    openMediaPickerModal({
      kind: "image",
      currentRef: e.img || "",
      onSelect: ref => {
        e.img = ref;
        scheduleSave();
        renderEntryEditor(v, e, paneIndex);
      }
    });
  };
  $in("img-file").onchange = async ev => {
    await applyCoverFile(ev.target.files[0]);
    ev.target.value = "";
  };
  const coverDrop = $in("cover-drop");
  if (coverDrop) {
    coverDrop.addEventListener("dragover", ev => { ev.preventDefault(); coverDrop.classList.add("drop-active"); });
    coverDrop.addEventListener("dragleave", ev => { if (!coverDrop.contains(ev.relatedTarget)) coverDrop.classList.remove("drop-active"); });
    coverDrop.addEventListener("drop", async ev => {
      ev.preventDefault();
      coverDrop.classList.remove("drop-active");
      const file = Array.from(ev.dataTransfer?.files || []).find(f => f.type.startsWith("image/") || /\.(jpe?g|png|webp|gif)$/i.test(f.name || ""));
      if (file) await applyCoverFile(file);
    });
  }
  const imgDel = $in("img-del");
  if (imgDel) {
    imgDel.onclick = () => {
      e.img = "";
      e.imgCaption = "";
      scheduleSave();
      renderEntryEditor(v, e, paneIndex);
    };
  }

  const posSlider = $in("img-pos");
  const posValEl = $in("img-pos-val");
  const posPreview = $in("cover-pos-preview");
  const applyImgPos = nextPos => {
    const clamped = Math.max(0, Math.min(100, Math.round(Number(nextPos) || 0)));
    e.imgPos = clamped;
    if (posSlider) posSlider.value = String(clamped);
    if (posValEl) posValEl.textContent = `${clamped}%`;
    const previewImg = posPreview?.querySelector(".cover-pos-img");
    if (previewImg) previewImg.style.objectPosition = `50% ${clamped}%`;
    v.querySelectorAll("[data-img-preset]").forEach(btn => {
      const target = Number(btn.dataset.imgPreset);
      const isMatch = (target === 15 && clamped <= 22) || (target === 50 && clamped > 22 && clamped < 75) || (target === 85 && clamped >= 75);
      btn.classList.toggle("active", isMatch);
    });
    scheduleSave();
  };
  if (posSlider) {
    posSlider.oninput = ev => applyImgPos(ev.target.value);
  }
  v.querySelectorAll("[data-img-preset]").forEach(btn => {
    btn.onclick = () => applyImgPos(Number(btn.dataset.imgPreset));
  });
  if (posPreview) {
    let dragPos = null;
    posPreview.addEventListener("pointerdown", ev => {
      if (ev.button !== 0) return;
      ev.preventDefault();
      posPreview.setPointerCapture?.(ev.pointerId);
      dragPos = { startY: ev.clientY, startPos: Number.isFinite(Number(e.imgPos)) ? Number(e.imgPos) : 25, pointerId: ev.pointerId };
      posPreview.classList.add("dragging");
    });
    posPreview.addEventListener("pointermove", ev => {
      if (!dragPos || dragPos.pointerId !== ev.pointerId) return;
      const deltaY = ev.clientY - dragPos.startY;
      const height = Math.max(120, posPreview.clientHeight || 200);
      applyImgPos(dragPos.startPos - (deltaY / height) * 100);
    });
    const endPosDrag = ev => {
      if (dragPos && (ev.pointerId === undefined || dragPos.pointerId === ev.pointerId)) {
        dragPos = null;
        posPreview.classList.remove("dragging");
      }
    };
    posPreview.addEventListener("pointerup", endPosDrag);
    posPreview.addEventListener("pointercancel", endPosDrag);
  }
  const imgCaptionEl = $in("img-caption");
  if (imgCaptionEl) {
    imgCaptionEl.oninput = () => {
      e.imgCaption = imgCaptionEl.value.slice(0, 220);
      scheduleSave();
    };
  }
  hydrateImages(v);

  const finishEditing = () => {
    closeAutocomplete();
    const newName = (e.name || "").trim();
    if (origName && newName && normFold(origName) !== normFold(newName)) {
      const refInfo = countExplicitRefsByName(origName, e.id);
      if (refInfo.refs > 0) {
        const update = confirm(
          `Has renombrado «${origName}» a «${newName}». ¿Actualizar también ${refInfo.refs} enlace${refInfo.refs === 1 ? "" : "s"} explícito${refInfo.refs === 1 ? "" : "s"} [[${origName}]] en ${refInfo.entries} ficha${refInfo.entries === 1 ? "" : "s"}?`
        );
        if (update) {
          const updatedCount = replaceExplicitRefsByName(origName, newName, e.id);
          scheduleSave(true);
          showToast(`${updatedCount} enlace${updatedCount === 1 ? "" : "s"} actualizado${updatedCount === 1 ? "" : "s"}`);
        }
      }
    }
    editorEditIds.delete(e.id);
    if (editorSplitMode) editorActivePane = paneIndex;
    edit = Boolean(cur && editorEditIds.has(cur));
    renderMain();
  };
  $in("done").onclick = finishEditing;
  $in("done-top").onclick = finishEditing;
  $in("dup-top").onclick = () => duplicateEntryObj(e);
  $in("del").onclick = () => confirmDeleteEntry(e.id);
  $in("del-top").onclick = () => confirmDeleteEntry(e.id);

  updateEditorStats(e, statsEl);
}

