/* =====================================================================
   11B. BUSCADOR GLOBAL Y PALETA DE COMANDOS [Ctrl+K] [v.2.7]
   Busca en tiempo real en fichas, eventos de cronología, esquemas/tarjetas
   del árbol de relaciones y mapas/pines 2D-3D, más acciones rápidas.
   ===================================================================== */
(() => {
  const FILTERS = [
    { key: "all",      label: "Todo" },
    { key: "entry",    label: "Fichas" },
    { key: "timeline", label: "Cronología" },
    { key: "tree",     label: "Árbol" },
    { key: "map",      label: "Mapas" }
  ];

  function stripHtml(raw) {
    return String(raw || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  }

  function makeSnippet(text, qFold) {
    const clean = cleanWikiText(stripHtml(text));
    if (!clean) return "";
    if (!qFold) return clean.slice(0, 110) + (clean.length > 110 ? "…" : "");
    const fold = normFold(clean);
    const pos = fold.indexOf(qFold);
    if (pos < 0) return clean.slice(0, 100) + (clean.length > 100 ? "…" : "");
    const start = Math.max(0, pos - 36);
    const end = Math.min(clean.length, pos + qFold.length + 68);
    return (start > 0 ? "…" : "") + clean.slice(start, end) + (end < clean.length ? "…" : "");
  }

  function scoreMatch(qFold, primary, secondary = "", extra = "") {
    if (!qFold) return 1;
    const p = normFold(primary);
    if (p === qFold) return 100;
    if (p.startsWith(qFold)) return 80;
    if (p.includes(qFold)) return 60;
    const s = normFold(secondary);
    if (s.includes(qFold)) return 42;
    const x = normFold(extra);
    if (x.includes(qFold)) return 24;
    return -1;
  }

  function gatherResults(query, filter) {
    const qFold = normFold(query.trim());
    const out = [];

    // Acciones rápidas cuando no hay consulta o si coinciden
    if (filter === "all") {
      const quickActs = [
        { id: "act-new",   title: "+ Nueva ficha",           sub: "Crear una ficha nueva y abrir el editor",  keys: "nueva crear ficha",      run: () => createEntry("") },
        { id: "act-prof",  title: "Gestor de Perfiles [profiles/]", sub: "Cambiar perfil, vincular repo Git y ver archivos segmentados", keys: "perfiles profile proyecto git sincronizar github", run: () => { if (typeof openProfilesModal === "function") openProfilesModal(); } },
        { id: "act-media", title: "Centro Multimedia [media/]", sub: "Vincular carpeta media/, explorar o migrar archivos", keys: "media carpeta git videos audio modelos 3d", run: () => { if (typeof openMediaHubModal === "function") openMediaHubModal(); } },
        { id: "act-pdf",   title: "Exportar Códice a PDF",   sub: "Maquetar fichas y capítulos para PDF",     keys: "exportar pdf codice imprimir", run: () => { if (typeof openPdfExportModal === "function") openPdfExportModal(); } },
        { id: "act-focus", title: "Alternar Modo foco",      sub: "Ocultar o mostrar la barra lateral [Ctrl+\\]", keys: "modo foco pantalla completa", run: () => toggleFocusMode() },
        { id: "act-theme", title: "Cambiar estilo visual",   sub: "Alternar Editorial Dorado ↔ Cósmico",      keys: "tema estilo editorial cosmico dorado", run: () => toggleAppTheme() }
      ];
      quickActs.forEach(a => {
        if (!qFold) {
          out.push({ kind: "action", score: 5, badge: "Acción", color: "var(--blue)", iconHtml: icon("Sparkle", 14), title: a.title, sub: a.sub, snippet: "", run: a.run });
        } else {
          const sc = scoreMatch(qFold, a.title, a.keys, a.sub);
          if (sc >= 40) out.push({ kind: "action", score: sc - 10, badge: "Acción", color: "var(--blue)", iconHtml: icon("Sparkle", 14), title: a.title, sub: a.sub, snippet: "", run: a.run });
        }
      });
    }

    // 1. Fichas
    if (filter === "all" || filter === "entry") {
      (db.entries || []).forEach(e => {
        const blocksTxt = (e.contentBlocks || [])
          .map(b => `${b?.title || ""} ${b?.type === "text" ? stripHtml(b.text) : (b?.text || "")}`)
          .join(" ");
        const sc = scoreMatch(qFold, e.name || "", `${e.aliases || ""} ${e.tags || ""} ${typeLabel(e)}`, `${e.body || ""} ${blocksTxt}`);
        if (sc < 0) return;
        const folderObj = e.folder ? folderById(e.folder) : null;
        const meta = [typeLabel(e)];
        if (e.year !== "" && e.year != null) meta.push(`año ${e.year}`);
        if (folderObj) meta.push(folderObj.name);
        out.push({
          kind: "entry",
          score: qFold ? sc + 8 : 50,
          badge: typeLabel(e),
          color: typeIconColor(e),
          iconHtml: renderTypeIcon(e, 14),
          title: e.name || "Sin nombre",
          sub: meta.join(" · "),
          snippet: makeSnippet(`${e.body || ""} ${blocksTxt}`, qFold),
          run: shift => openEntry(e.id, Boolean(shift), true)
        });
      });
    }

    // 2. Cronologías y eventos
    if (filter === "all" || filter === "timeline") {
      (db.timelines || []).forEach(tl => {
        const scTl = scoreMatch(qFold, tl.name || "Línea temporal", "cronologia linea temporal");
        if (scTl >= 0) {
          out.push({
            kind: "timeline",
            score: qFold ? scTl + 2 : 30,
            badge: "Línea",
            color: COL["Línea temporal"] || "#d9622b",
            iconHtml: icon("Línea temporal", 14),
            title: tl.name || "Línea temporal",
            sub: `${tl.events?.length || 0} eventos · ${formatYearFull(tl.from)} – ${formatYearFull(tl.to)}`,
            snippet: "",
            run: () => openTl(tl.id)
          });
        }
        (tl.events || []).forEach(ev => {
          const yrTxt = ev.t === "m" ? `${ev.a} ${ev.b}` : String(ev.a);
          const sc = scoreMatch(qFold, ev.title || "Sin título", `${yrTxt} ${tl.name || ""}`, ev.desc || "");
          if (sc < 0 || (!qFold && out.length > 26)) return;
          const spanTxt = ev.t === "m" ? `${formatYearFull(ev.a)}–${formatYearFull(ev.b)}` : formatYearFull(ev.a);
          out.push({
            kind: "timeline",
            score: qFold ? sc : 22,
            badge: "Evento",
            color: ev.color || COL["Línea temporal"] || "#d9622b",
            iconHtml: icon("Evento", 14),
            title: ev.title || "Evento sin título",
            sub: `${tl.name || "Cronología"} · año ${spanTxt}`,
            snippet: makeSnippet(ev.desc || "", qFold),
            run: () => jumpToTimelineEvent(tl.id, ev.id)
          });
        });
      });
    }

    // 3. Árbol de relaciones [esquemas y tarjetas]
    if (filter === "all" || filter === "tree") {
      (db.tree?.boards || []).forEach(board => {
        const scB = scoreMatch(qFold, board.name || "Esquema", "arbol relaciones esquema");
        if (scB >= 0) {
          out.push({
            kind: "tree",
            score: qFold ? scB + 1 : 25,
            badge: "Esquema",
            color: "#7c6cf0",
            iconHtml: icon("Link", 14),
            title: board.name || "Esquema",
            sub: `Árbol de relaciones · ${board.nodes?.length || 0} tarjetas`,
            snippet: "",
            run: () => jumpToTreeNode(board.id, "")
          });
        }
        if (qFold) {
          (board.nodes || []).forEach(node => {
            const data = resolveNodeData(node);
            const sc = scoreMatch(qFold, data.title, `${data.sub} ${board.name}`);
            if (sc < 0) return;
            out.push({
              kind: "tree",
              score: sc - 2,
              badge: "Tarjeta árbol",
              color: data.color || "#7c6cf0",
              iconHtml: renderTypeIcon(data.typeObj, 14),
              title: data.title,
              sub: `En «${board.name}»${data.sub ? ` · ${data.sub}` : ""}`,
              snippet: "",
              run: () => jumpToTreeNode(board.id, node.id)
            });
          });
        }
      });
    }

    // 4. Mapas 2D/3D y pines
    if (filter === "all" || filter === "map") {
      const scaleLabels = { galaxy: "Galaxia", planet: "Planeta", city: "Ciudad" };
      (db.maps?.items || []).forEach(m => {
        const scM = scoreMatch(qFold, m.name || "Mapa", `mapa ${scaleLabels[m.scale] || ""}`);
        if (scM >= 0) {
          out.push({
            kind: "map",
            score: qFold ? scM + 2 : 26,
            badge: scaleLabels[m.scale] || "Mapa",
            color: "#38b89a",
            iconHtml: icon(m.scale === "galaxy" ? "Galaxia" : (m.scale === "planet" ? "Planeta" : "Ciudad"), 14),
            title: m.name || "Mapa",
            sub: `Mapa ${scaleLabels[m.scale] || ""} · ${m.pins?.length || 0} pines`,
            snippet: "",
            run: () => { if (typeof jumpToMapTarget === "function") jumpToMapTarget(m.id, ""); }
          });
        }
        if (qFold) {
          (m.pins || []).forEach(pin => {
            const sc = scoreMatch(qFold, pin.name || "Pin", `${m.name || ""} ${scaleLabels[m.scale] || ""}`, pin.notes || "");
            if (sc < 0) return;
            out.push({
              kind: "map",
              score: sc - 1,
              badge: "Pin mapa",
              color: pin.color || "#38b89a",
              iconHtml: icon("Lugar", 14),
              title: pin.name || "Pin",
              sub: `En mapa «${m.name}» [${scaleLabels[m.scale] || ""}]`,
              snippet: makeSnippet(pin.notes || "", qFold),
              run: () => { if (typeof jumpToMapTarget === "function") jumpToMapTarget(m.id, pin.id); }
            });
          });
        }
      });
    }

    out.sort((a, b) => b.score - a.score || (a.title || "").localeCompare(b.title || "", "es"));
    return out.slice(0, 32);
  }

  function openGlobalSearchModal() {
    const existing = document.querySelector(".modal-bg.gs-bg");
    if (existing) {
      existing.querySelector("#gs-input")?.focus();
      return;
    }
    const otherModal = document.querySelector(".modal-bg");
    if (otherModal && otherModal.dataset.locked !== "1") otherModal.remove();

    let activeFilter = "all";
    let items = [];
    let activeIdx = 0;

    const bg = document.createElement("div");
    bg.className = "modal-bg gs-bg";
    bg.innerHTML = `
      <div class="modal-box gs-box" role="dialog" aria-modal="true" aria-label="Buscador global">
        <div class="gs-top">
          <svg class="gs-ic" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <input id="gs-input" type="search" placeholder="Buscar fichas, eventos, tarjetas del árbol, mapas o acciones…" autocomplete="off" aria-label="Buscar en todo el proyecto">
          <button type="button" class="ghost gs-close" id="gs-close" aria-label="Cerrar">Esc</button>
        </div>
        <div class="gs-filters" role="tablist" aria-label="Filtrar resultados">
          ${FILTERS.map(f => `<button type="button" class="gs-filter${f.key === "all" ? " on" : ""}" data-gs-f="${f.key}">${f.label}</button>`).join("")}
        </div>
        <ul class="gs-list" id="gs-list" role="listbox" aria-label="Resultados"></ul>
        <div class="gs-foot">
          <span>↑↓ navegar · Enter abrir · Mayús+Enter editar ficha · Esc cerrar</span>
          <span id="gs-count"></span>
        </div>
      </div>`;

    const input = bg.querySelector("#gs-input");
    const listEl = bg.querySelector("#gs-list");
    const countEl = bg.querySelector("#gs-count");

    const close = () => {
      document.removeEventListener("keydown", onKey, true);
      bg.remove();
    };

    const pick = (idx, shift = false) => {
      const target = items[idx];
      if (!target) return;
      close();
      target.run(shift);
    };

    const renderResults = () => {
      items = gatherResults(input.value, activeFilter);
      if (activeIdx >= items.length) activeIdx = 0;
      countEl.textContent = `${items.length} resultado${items.length === 1 ? "" : "s"}`;

      if (!items.length) {
        listEl.innerHTML = `<li class="gs-empty">Sin coincidencias para «${esc(input.value.trim())}».</li>`;
        return;
      }

      listEl.innerHTML = items.map((it, i) => `
        <li class="gs-item${i === activeIdx ? " on" : ""}" role="option" data-gs-idx="${i}">
          <span class="gs-item-ic" style="color:${esc(it.color)}">${it.iconHtml}</span>
          <div class="gs-item-main">
            <div class="gs-item-row">
              <strong class="gs-item-title">${esc(it.title)}</strong>
              <span class="gs-badge">${esc(it.badge)}</span>
            </div>
            <div class="gs-item-sub">${esc(it.sub)}</div>
            ${it.snippet ? `<div class="gs-item-snip">${esc(it.snippet)}</div>` : ""}
          </div>
        </li>`).join("");

      const activeRow = listEl.querySelector(".gs-item.on");
      activeRow?.scrollIntoView({ block: "nearest" });
    };

    const onKey = ev => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        close();
      } else if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (items.length) { activeIdx = (activeIdx + 1) % items.length; renderResults(); }
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (items.length) { activeIdx = (activeIdx - 1 + items.length) % items.length; renderResults(); }
      } else if (ev.key === "Enter" && items.length) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
        pick(activeIdx, ev.shiftKey);
      }
    };

    input.oninput = () => { activeIdx = 0; renderResults(); };
    bg.querySelector("#gs-close").onclick = close;
    bg.addEventListener("click", ev => { if (ev.target === bg) close(); });
    bg.querySelectorAll("[data-gs-f]").forEach(btn => {
      btn.onclick = () => {
        activeFilter = btn.dataset.gsF;
        activeIdx = 0;
        bg.querySelectorAll("[data-gs-f]").forEach(b => b.classList.toggle("on", b === btn));
        renderResults();
        input.focus();
      };
    });
    listEl.addEventListener("click", ev => {
      const row = ev.target.closest("[data-gs-idx]");
      if (row) pick(Number(row.dataset.gsIdx), ev.shiftKey);
    });

    document.addEventListener("keydown", onKey, true);
    document.body.appendChild(bg);
    renderResults();
    requestAnimationFrame(() => input.focus());
  }

  window.openGlobalSearchModal = openGlobalSearchModal;
})();
