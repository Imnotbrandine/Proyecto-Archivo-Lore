/* =====================================================================
   9. LIENZO DE RELACIONES [v.1.5]
   Esquemas independientes, conexiones por tiradores, inspector, filtros,
   zoom, organización automática/manual y compatibilidad con árboles legacy.
   ===================================================================== */
const TREE_CANVAS_W = 2600;
const TREE_CANVAS_H = 1800;

function treeCanvasSize(board = getActiveTreeBoard()) {
  const maxX = board.nodes.reduce((max, node) => Math.max(max, Number(node.x) + 260), TREE_CANVAS_W);
  const maxY = board.nodes.reduce((max, node) => Math.max(max, Number(node.y) + 170), TREE_CANVAS_H);
  return { width: Math.ceil(maxX + 80), height: Math.ceil(maxY + 80) };
}

function getActiveTreeBoard() {
  if (!db.tree || typeof db.tree !== "object") db.tree = emptyTree();
  if (!Array.isArray(db.tree.boards)) db.tree.boards = [];
  if (!db.tree.boards.length) {
    const legacyNodes = Array.isArray(db.tree.nodes) ? db.tree.nodes : [];
    const legacyEdges = Array.isArray(db.tree.edges) ? db.tree.edges : [];
    const board = { id: uid(), name: "Esquema principal", nodes: legacyNodes, edges: legacyEdges, zoom: 1 };
    db.tree.boards.push(board);
    db.tree.activeBoardId = board.id;
  }
  let board = db.tree.boards.find(b => b.id === db.tree.activeBoardId);
  if (!board) {
    board = db.tree.boards[0];
    db.tree.activeBoardId = board.id;
  }
  if (!Array.isArray(board.nodes)) board.nodes = [];
  if (!Array.isArray(board.edges)) board.edges = [];
  return board;
}

function syncLegacyTreeFields() {
  const board = getActiveTreeBoard();
  db.tree.nodes = board.nodes;
  db.tree.edges = board.edges;
}

function treeRelationTypes() {
  const custom = Array.isArray(db.tree?.customRelations) ? db.tree.customRelations : [];
  return [...RELATION_TYPES, ...custom];
}

function treeRelMeta(key) {
  return treeRelationTypes().find(r => r.key === key) || RELATION_TYPES.find(r => r.key === "libre");
}

function relColor(typeKey) {
  const meta = treeRelMeta(typeKey);
  return db.relationColors?.[typeKey] || meta.defaultColor || "#908cab";
}

function treeEdgeColor(edge) {
  return isValidHex(edge.color) ? edge.color : relColor(edge.type);
}

function snapTree() {
  syncLegacyTreeFields();
  return JSON.stringify(db.tree);
}

function pushTreeUndo(snapshotStr = snapTree()) {
  if (treeUndo.length && treeUndo[treeUndo.length - 1] === snapshotStr) return;
  treeUndo.push(snapshotStr);
  if (treeUndo.length > MAX_UNDO) treeUndo.shift();
}

function performTreeUndo() {
  if (!treeUndo.length) {
    showToast("Nada que deshacer");
    return;
  }
  try {
    db.tree = JSON.parse(treeUndo.pop());
    getActiveTreeBoard();
    syncLegacyTreeFields();
  } catch (err) {
    showToast("No se pudo restaurar esta acción");
    return;
  }
  treeSelectedEdge = null;
  treeSelectedNodes = new Set();
  treeConnectDrag = null;
  scheduleSave();
  if (tab === "tree") renderTreeView($("#view"));
  showToast("Acción deshecha");
}

function resolveNodeData(n) {
  const linked = n.entryId ? byId(n.entryId) : null;
  const rawPos = linked ? Number(linked.imgPos) : 25;
  return {
    title: linked ? (linked.name || n.label || "Sin nombre") : (n.label || "Sin nombre"),
    sub: linked ? (n.sub || typeLabel(linked)) : (n.sub || ""),
    img: linked && linked.img ? linked.img : "",
    imgPos: Number.isFinite(rawPos) ? Math.max(0, Math.min(100, Math.round(rawPos))) : 25,
    year: linked && linked.year !== "" && linked.year != null ? String(linked.year) : "",
    color: linked ? typeIconColor(linked) : (n.color || "#7c6cf0"),
    typeObj: linked ? getType(linked) : getType("personaje"),
    linked
  };
}

function treePortPoint(rect, port) {
  if (port === "top") return { x: rect.x + rect.w / 2, y: rect.y };
  if (port === "bottom") return { x: rect.x + rect.w / 2, y: rect.y + rect.h };
  if (port === "left") return { x: rect.x, y: rect.y + rect.h / 2 };
  return { x: rect.x + rect.w, y: rect.y + rect.h / 2 };
}

function treeEdgeGeometry(aRect, bRect, fromPort = "right", toPort = "left") {
  const a = treePortPoint(aRect, fromPort);
  const b = treePortPoint(bRect, toPort);
  let d = "";
  let lx = (a.x + b.x) / 2;
  let ly = (a.y + b.y) / 2;
  if (["left", "right"].includes(fromPort) && ["left", "right"].includes(toPort)) {
    const midX = (a.x + b.x) / 2;
    d = `M ${a.x} ${a.y} C ${midX} ${a.y}, ${midX} ${b.y}, ${b.x} ${b.y}`;
    lx = midX;
  } else if (["top", "bottom"].includes(fromPort) && ["top", "bottom"].includes(toPort)) {
    const midY = (a.y + b.y) / 2;
    d = `M ${a.x} ${a.y} C ${a.x} ${midY}, ${b.x} ${midY}, ${b.x} ${b.y}`;
    ly = midY;
  } else {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const bend = Math.max(34, Math.min(110, Math.abs(dx + dy) * 0.22));
    const c1 = { x: a.x + (fromPort === "right" ? bend : fromPort === "left" ? -bend : 0), y: a.y + (fromPort === "bottom" ? bend : fromPort === "top" ? -bend : 0) };
    const c2 = { x: b.x + (toPort === "right" ? bend : toPort === "left" ? -bend : 0), y: b.y + (toPort === "bottom" ? bend : toPort === "top" ? -bend : 0) };
    d = `M ${a.x} ${a.y} C ${c1.x} ${c1.y}, ${c2.x} ${c2.y}, ${b.x} ${b.y}`;
  }
  return { d, from: a, to: b, lx, ly };
}

function treeIsEdgeVisible(edge, visibleIds) {
  if (treeRelationFilter && edge.type !== treeRelationFilter) return false;
  return visibleIds.has(edge.from) && visibleIds.has(edge.to);
}

function renderTreeEdges(canvas) {
  const svg = canvas.querySelector("#tree-edges");
  if (!svg) return;
  const board = getActiveTreeBoard();
  const rects = new Map();
  const visibleIds = new Set();
  board.nodes.forEach(n => {
    const el = canvas.querySelector(`.tr-card[data-nid="${CSS.escape(n.id)}"]`);
    if (!el || el.classList.contains("filtered-out")) return;
    visibleIds.add(n.id);
    rects.set(n.id, { x: n.x, y: n.y, w: el.offsetWidth || 204, h: el.offsetHeight || 78 });
  });

  const markers = [];
  const paths = board.edges.map(edge => {
    if (!treeIsEdgeVisible(edge, visibleIds)) return "";
    const a = rects.get(edge.from);
    const b = rects.get(edge.to);
    if (!a || !b) return "";
    const meta = treeRelMeta(edge.type);
    const color = treeEdgeColor(edge);
    const geom = treeEdgeGeometry(a, b, edge.fromPort || "right", edge.toPort || "left");
    const selected = treeSelectedEdge === edge.id;
    const dash = edge.dash !== undefined ? edge.dash : meta.dash;
    const dashAttr = dash ? ` stroke-dasharray="${esc(dash)}"` : "";
    const direction = edge.direction || (meta.arrow ? "forward" : "none");
    const markerBase = `tree-arr-${esc(edge.id)}`;
    const markerStart = direction === "both" ? ` marker-start="url(#${markerBase})"` : "";
    const markerEnd = direction === "forward" || direction === "both" ? ` marker-end="url(#${markerBase})"` : "";
    const marker = direction !== "none" ? `<marker id="${markerBase}" markerWidth="9" markerHeight="9" refX="7" refY="4.5" orient="auto-start-reverse" markerUnits="userSpaceOnUse"><path d="M 1 1 L 8 4.5 L 1 8 z" fill="${esc(color)}"/></marker>` : "";
    if (marker) markers.push(marker);
    const label = edge.label ? `<rect class="tree-edge-pill" x="${geom.lx - Math.max(28, edge.label.length * 3.4 + 8)}" y="${geom.ly - 10}" width="${Math.max(56, edge.label.length * 6.8 + 16)}" height="20" rx="10"/><text class="tree-edge-lbl" x="${geom.lx}" y="${geom.ly + 4}">${esc(edge.label)}</text>` : "";
    return `<g class="tree-edge-group${selected ? " selected" : ""}" data-eid="${esc(edge.id)}"><path class="tree-edge-hit" d="${geom.d}" data-eid="${esc(edge.id)}"/><path class="tree-edge-line" d="${geom.d}" stroke="${esc(color)}" stroke-width="${selected ? 3.5 : 2.4}"${dashAttr}${markerStart}${markerEnd}/>${label}</g>`;
  }).join("");

  let preview = "";
  if (treeConnectDrag) {
    const drag = treeConnectDrag;
    let fixedNode = null;
    let fixedPort = "right";
    if (drag.mode === "new") {
      fixedNode = board.nodes.find(n => n.id === drag.from);
      fixedPort = drag.fromPort;
    } else {
      const edge = board.edges.find(e => e.id === drag.edgeId);
      if (edge) {
        const fixedId = drag.end === "to" ? edge.from : edge.to;
        fixedNode = board.nodes.find(n => n.id === fixedId);
        fixedPort = drag.end === "to" ? (edge.fromPort || "right") : (edge.toPort || "left");
      }
    }
    if (fixedNode) {
      const r = rects.get(fixedNode.id) || { x: fixedNode.x, y: fixedNode.y, w: 204, h: 78 };
      const p = treePortPoint(r, fixedPort);
      const q = { x: drag.worldX, y: drag.worldY };
      const midX = (p.x + q.x) / 2;
      preview = `<path class="tree-edge-preview" d="M ${p.x} ${p.y} C ${midX} ${p.y}, ${midX} ${q.y}, ${q.x} ${q.y}"/>`;
    }
  }
  svg.innerHTML = `<defs>${markers.join("")}</defs>${paths}${preview}`;
  renderTreeEdgeEndpointButtons(canvas, board, visibleIds);
  svg.querySelectorAll(".tree-edge-hit").forEach(hit => {
    hit.addEventListener("click", ev => {
      ev.stopPropagation();
      treeSelectedEdge = hit.dataset.eid;
      treeSelectedNodes = new Set();
      const treeRoot = $("#view");
      renderTreeView(treeRoot);
      treeRoot?.focus?.();
    });
  });
  svg.querySelectorAll("[data-rewire-edge]").forEach(handle => {
    handle.addEventListener("pointerdown", ev => beginTreeRewire(ev, handle.dataset.rewireEdge, handle.dataset.rewireEnd));
  });
}

function renderTreeEdgeEndpointButtons(canvas, board, visibleIds) {
  canvas.querySelectorAll(".tree-edge-endpoint-html").forEach(el => el.remove());
  const edge = treeSelectedEdge ? board.edges.find(e => e.id === treeSelectedEdge) : null;
  if (!edge || !visibleIds.has(edge.from) || !visibleIds.has(edge.to)) return;
  const fromEl = canvas.querySelector(`.tr-card[data-nid="${CSS.escape(edge.from)}"]`);
  const toEl = canvas.querySelector(`.tr-card[data-nid="${CSS.escape(edge.to)}"]`);
  if (!fromEl || !toEl) return;
  const fromNode = board.nodes.find(n => n.id === edge.from);
  const toNode = board.nodes.find(n => n.id === edge.to);
  const a = { x: fromNode.x, y: fromNode.y, w: fromEl.offsetWidth, h: fromEl.offsetHeight };
  const b = { x: toNode.x, y: toNode.y, w: toEl.offsetWidth, h: toEl.offsetHeight };
  const geom = treeEdgeGeometry(a, b, edge.fromPort || "right", edge.toPort || "left");
  [["from", geom.from], ["to", geom.to]].forEach(([end, point]) => {
    const handle = document.createElement("button");
    handle.type = "button";
    handle.className = "tree-edge-endpoint-html";
    handle.dataset.rewireEdge = edge.id;
    handle.dataset.rewireEnd = end;
    handle.title = end === "from" ? "Arrastra para cambiar el origen" : "Arrastra para cambiar el destino";
    handle.setAttribute("aria-label", handle.title);
    handle.style.left = `${point.x - 8}px`;
    handle.style.top = `${point.y - 8}px`;
    handle.addEventListener("pointerdown", ev => beginTreeRewire(ev, edge.id, end));
    canvas.appendChild(handle);
  });
}

function openCardModal(node) {
  const existing = document.querySelector(".modal-bg");
  if (existing) existing.remove();
  const entryOpts = `<option value="">Sin vincular [tarjeta libre]</option>` +
    db.entries.map(e => `<option value="${esc(e.id)}"${node.entryId === e.id ? " selected" : ""}>${esc(e.name || "Sin nombre")} [${esc(typeLabel(e))}]</option>`).join("");
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-label="Editar tarjeta">
      <h3>Editar tarjeta</h3>
      <label for="m-entry">Vincular a ficha existente</label>
      <select id="m-entry">${entryOpts}</select>
      <label for="m-lbl">Nombre visible [opcional si está vinculada]</label>
      <input id="m-lbl" value="${esc(node.label || "")}" placeholder="Ej. Casa Vestigium">
      <label for="m-sub">Subtítulo / Rol [opcional]</label>
      <input id="m-sub" value="${esc(node.sub || "")}" placeholder="Ej. Patriarca, Año 1400…">
      <div class="row" style="margin-top:18px;justify-content:flex-end">
        <button type="button" class="ghost" id="m-cancel">Cancelar</button>
        <button type="button" id="m-save">Guardar</button>
      </div>
    </div>`;
  document.body.appendChild(bg);
  bg.onclick = ev => { if (ev.target === bg) bg.remove(); };
  bg.querySelector("#m-cancel").onclick = () => bg.remove();
  bg.querySelector("#m-save").onclick = () => {
    const before = snapTree();
    node.entryId = bg.querySelector("#m-entry").value;
    node.label = bg.querySelector("#m-lbl").value.trim() || (node.entryId ? "" : "Sin nombre");
    node.sub = bg.querySelector("#m-sub").value.trim();
    pushTreeUndo(before);
    syncLegacyTreeFields();
    scheduleSave();
    bg.remove();
    renderTreeView($("#view"));
  };
  bg.querySelector("#m-lbl").focus();
}

function treeApplyFilters(canvas) {
  const board = getActiveTreeBoard();
  const query = normFold(treeSearch);
  const visible = new Set();
  board.nodes.forEach(node => {
    const data = resolveNodeData(node);
    const matches = !query || normFold(`${data.title} ${data.sub}`).includes(query);
    const card = canvas.querySelector(`.tr-card[data-nid="${CSS.escape(node.id)}"]`);
    if (card) card.classList.toggle("filtered-out", !matches);
    if (matches) visible.add(node.id);
  });
  if (treeRelationFilter) {
    const relationNodes = new Set();
    board.edges.filter(e => e.type === treeRelationFilter).forEach(e => { relationNodes.add(e.from); relationNodes.add(e.to); });
    board.nodes.forEach(node => {
      if (!relationNodes.has(node.id)) {
        visible.delete(node.id);
        const card = canvas.querySelector(`.tr-card[data-nid="${CSS.escape(node.id)}"]`);
        if (card) card.classList.add("filtered-out");
      }
    });
  }
  renderTreeEdges(canvas);
}

function renderTreeInspector(v, board) {
  const panel = v.querySelector("#tree-inspector");
  if (!panel) return;
  const edge = treeSelectedEdge ? board.edges.find(e => e.id === treeSelectedEdge) : null;
  const selected = board.nodes.filter(n => treeSelectedNodes.has(n.id));
  const relationOpts = treeRelationTypes().map(rt => `<option value="${esc(rt.key)}"${edge?.type === rt.key ? " selected" : ""}>${esc(rt.label)}</option>`).join("");
  if (edge) {
    const from = board.nodes.find(n => n.id === edge.from);
    const to = board.nodes.find(n => n.id === edge.to);
    const fromName = from ? resolveNodeData(from).title : "Ficha desconocida";
    const toName = to ? resolveNodeData(to).title : "Ficha desconocida";
    const meta = treeRelMeta(edge.type);
    const direction = edge.direction || (meta.arrow ? "forward" : "none");
    panel.innerHTML = `
      <div class="tree-inspector-head"><span class="eyebrow">INSPECTOR</span><strong>Editar relación</strong><button type="button" class="icon-btn ghost" id="tree-inspector-close" title="Cerrar inspector">×</button></div>
      <div class="tree-inspector-route"><span>${esc(fromName)}</span><b>→</b><span>${esc(toName)}</span></div>
      <label for="ti-type">Tipo de relación</label><select id="ti-type">${relationOpts}</select>
      <label for="ti-direction">Dirección</label><select id="ti-direction"><option value="forward"${direction === "forward" ? " selected" : ""}>A → B</option><option value="both"${direction === "both" ? " selected" : ""}>A ↔ B</option><option value="none"${direction === "none" ? " selected" : ""}>Sin dirección</option></select>
      <label for="ti-label">Etiqueta visible</label><input id="ti-label" value="${esc(edge.label || "")}" placeholder="Ej. Antiguos aliados">
      <label for="ti-desc">Contexto / descripción</label><textarea id="ti-desc" rows="4" placeholder="Explica esta relación…">${esc(edge.description || "")}</textarea>
      <label for="ti-color">Color de esta conexión</label><input id="ti-color" type="color" value="${esc(treeEdgeColor(edge))}">
      <div class="tree-inspector-dates"><div><label for="ti-start">Desde</label><input id="ti-start" value="${esc(edge.startDate || "")}" placeholder="Año / fecha"></div><div><label for="ti-end">Hasta</label><input id="ti-end" value="${esc(edge.endDate || "")}" placeholder="Año / fecha"></div></div>
      <div class="tree-inspector-actions"><button type="button" class="danger" id="ti-delete">Eliminar relación</button></div>
      <p class="tree-inspector-note">Puedes arrastrar cualquiera de los dos extremos de la línea para cambiar la tarjeta conectada.</p>`;
    wireTreeInspectorEdge(panel, edge, board);
    panel.querySelector("#tree-inspector-close").onclick = () => { treeSelectedEdge = null; renderTreeView(v); };
    return;
  }
  if (selected.length > 1) {
    panel.innerHTML = `<div class="tree-inspector-head"><span class="eyebrow">INSPECTOR</span><strong>${selected.length} tarjetas seleccionadas</strong></div><p>Arrastra cualquiera de ellas para mover el grupo completo. Mantén Mayús y haz clic en otras tarjetas para añadirlas o quitarlas de la selección.</p><button type="button" class="ghost" id="ti-clear-selection">Quitar selección</button>`;
    panel.querySelector("#ti-clear-selection").onclick = () => { treeSelectedNodes.clear(); renderTreeView(v); };
    return;
  }
  if (selected.length === 1) {
    const node = selected[0];
    const data = resolveNodeData(node);
    const linked = data.linked;
    panel.innerHTML = `<div class="tree-inspector-head"><span class="eyebrow">INSPECTOR</span><strong>Tarjeta</strong></div>
      <div class="tree-inspector-node"><span class="tree-inspector-avatar" style="background:${esc(data.color)}">${renderTypeIcon(data.typeObj, 18)}</span><div><strong>${esc(data.title)}</strong><small>${esc(data.sub || (linked ? typeLabel(linked) : "Tarjeta libre"))}</small></div></div>
      ${linked ? `<p class="tree-inspector-muted">Vinculada a una ficha de la wiki.</p>` : `<p class="tree-inspector-muted">Tarjeta independiente. Puedes vincularla a una ficha existente desde Editar.</p>`}
      <button type="button" id="ti-edit-node">Editar tarjeta</button>
      ${linked ? `<button type="button" class="ghost" id="ti-open-entry">Abrir ficha en la wiki</button>` : ""}
      <button type="button" class="danger" id="ti-delete-node">Eliminar del esquema</button>`;
    panel.querySelector("#ti-edit-node").onclick = () => openCardModal(node);
    panel.querySelector("#ti-open-entry")?.addEventListener("click", () => openEntry(linked.id, false));
    panel.querySelector("#ti-delete-node").onclick = () => deleteTreeNode(node, v);
    return;
  }
  panel.innerHTML = `<div class="tree-inspector-head"><span class="eyebrow">INSPECTOR</span><strong>Esquema de relaciones</strong></div>
    <p>Selecciona una tarjeta o una conexión para consultar y editar sus propiedades.</p>
    <div class="tree-inspector-tip"><strong>Crear una relación</strong><span>Arrastra uno de los puntos <b>+</b> de una tarjeta hasta otra. Puedes elegir el tipo de relación en la barra superior.</span></div>
    <div class="tree-inspector-tip"><strong>Selección múltiple</strong><span>Mantén pulsada la tecla Mayús y haz clic en varias tarjetas para moverlas como grupo.</span></div>
    <div class="tree-inspector-tip"><strong>Mover el lienzo</strong><span>Mantén Mayús y arrastra desde un espacio vacío para desplazar el esquema. También puedes usar las barras de desplazamiento.</span></div>`;
}

function wireTreeInspectorEdge(panel, edge, board) {
  const bind = (selector, property, transform = v => v) => {
    const el = panel.querySelector(selector);
    if (!el) return;
    el.addEventListener("change", () => {
      const next = transform(el.value);
      if (edge[property] === next) return;
      const before = snapTree();
      edge[property] = next;
      if (property === "type") edge.direction = treeRelMeta(next).arrow ? "forward" : "none";
      pushTreeUndo(before);
      syncLegacyTreeFields();
      scheduleSave();
      renderTreeEdges($("#tree-canvas"));
      if (property === "type") renderTreeInspector($("#view"), board);
    });
  };
  bind("#ti-type", "type", String);
  bind("#ti-direction", "direction", String);
  bind("#ti-label", "label", String);
  bind("#ti-desc", "description", String);
  bind("#ti-color", "color", String);
  bind("#ti-start", "startDate", String);
  bind("#ti-end", "endDate", String);
  panel.querySelector("#ti-delete").onclick = () => {
    if (!confirm("¿Eliminar esta relación?")) return;
    const before = snapTree();
    board.edges = board.edges.filter(e => e.id !== edge.id);
    pushTreeUndo(before);
    treeSelectedEdge = null;
    syncLegacyTreeFields();
    scheduleSave();
    renderTreeView($("#view"));
    showToast("Relación eliminada");
  };
}

function deleteTreeNode(node, view) {
  const board = getActiveTreeBoard();
  const data = resolveNodeData(node);
  if (!confirm(`¿Eliminar la tarjeta «${data.title}» y sus conexiones de este esquema?`)) return;
  const before = snapTree();
  board.nodes = board.nodes.filter(n => n.id !== node.id);
  board.edges = board.edges.filter(e => e.from !== node.id && e.to !== node.id);
  pushTreeUndo(before);
  treeSelectedNodes.delete(node.id);
  if (treeSelectedEdge && !board.edges.some(e => e.id === treeSelectedEdge)) treeSelectedEdge = null;
  syncLegacyTreeFields();
  scheduleSave();
  renderTreeView(view);
  showToast("Tarjeta eliminada del esquema");
}

async function createTreeBoard() {
  const name = await askText({
    title: "Nuevo esquema de relaciones",
    label: "Nombre del nuevo esquema",
    value: `Esquema ${db.tree.boards.length + 1}`,
    confirmText: "Crear"
  });
  if (name === null) return;
  const clean = name.trim().slice(0, 64);
  if (!clean) { showToast("El esquema necesita un nombre"); return; }
  const before = snapTree();
  const board = { id: uid(), name: clean, nodes: [], edges: [], zoom: 1 };
  db.tree.boards.push(board);
  db.tree.activeBoardId = board.id;
  pushTreeUndo(before);
  treeSelectedNodes.clear();
  treeSelectedEdge = null;
  syncLegacyTreeFields();
  scheduleSave();
  renderTreeView($("#view"));
}

async function renameTreeBoard() {
  const board = getActiveTreeBoard();
  const name = await askText({
    title: "Renombrar esquema",
    label: "Nombre del esquema",
    value: board.name,
    confirmText: "Guardar"
  });
  if (name === null) return;
  const clean = name.trim().slice(0, 64);
  if (!clean || clean === board.name) return;
  const before = snapTree();
  board.name = clean;
  pushTreeUndo(before);
  scheduleSave();
  renderTreeView($("#view"));
}

function deleteTreeBoard() {
  const board = getActiveTreeBoard();
  if (db.tree.boards.length <= 1) {
    showToast("Debe existir al menos un esquema");
    return;
  }
  if (!confirm(`¿Eliminar el esquema «${board.name}» y todas sus tarjetas y relaciones?`)) return;
  const before = snapTree();
  db.tree.boards = db.tree.boards.filter(b => b.id !== board.id);
  db.tree.activeBoardId = db.tree.boards[0].id;
  pushTreeUndo(before);
  treeSelectedNodes.clear();
  treeSelectedEdge = null;
  syncLegacyTreeFields();
  scheduleSave();
  renderTreeView($("#view"));
}

function openTreeRelationsManager() {
  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `<div class="modal-box tree-rel-modal" role="dialog" aria-modal="true" aria-label="Gestionar tipos de relación">
    <div class="tree-modal-title"><div><span class="eyebrow">CONFIGURACIÓN</span><h3>Tipos de relación</h3></div><button type="button" class="ghost" id="trm-close">×</button></div>
    <p class="tree-modal-copy">Archivo incluye relaciones familiares, políticas y de dependencia. Aquí puedes crear tus propios tipos y definir su color, estilo y dirección.</p>
    <div class="tree-rel-list" id="trm-list"></div>
    <div class="tree-rel-form">
      <strong id="trm-form-title">Nueva relación personalizada</strong>
      <label for="trm-name">Nombre</label><input id="trm-name" maxlength="40" placeholder="Ej. Mentor de">
      <div class="tree-rel-form-row"><div><label for="trm-color">Color</label><input id="trm-color" type="color" value="#8c79e8"></div><div><label for="trm-style">Estilo de línea</label><select id="trm-style"><option value="">Continua</option><option value="6 4">Discontinua</option><option value="3 4">Punteada</option></select></div><div class="tree-rel-arrow"><label><input id="trm-arrow" type="checkbox" checked> Con dirección</label></div></div>
      <div class="row" style="justify-content:flex-end;margin-top:12px"><button type="button" class="ghost" id="trm-cancel-edit" hidden>Cancelar edición</button><button type="button" id="trm-save">Crear relación</button></div>
    </div>
  </div>`;
  document.body.appendChild(bg);
  const list = bg.querySelector("#trm-list");
  const formTitle = bg.querySelector("#trm-form-title");
  const saveBtn = bg.querySelector("#trm-save");
  const cancelEdit = bg.querySelector("#trm-cancel-edit");
  let editingKey = "";
  const resetForm = () => {
    editingKey = "";
    formTitle.textContent = "Nueva relación personalizada";
    saveBtn.textContent = "Crear relación";
    cancelEdit.hidden = true;
    bg.querySelector("#trm-name").value = "";
    bg.querySelector("#trm-color").value = "#8c79e8";
    bg.querySelector("#trm-style").value = "";
    bg.querySelector("#trm-arrow").checked = true;
  };
  const refreshList = () => {
    const builtins = RELATION_TYPES.map(rt => `<div class="tree-rel-item"><span class="tree-rel-dot" style="background:${esc(relColor(rt.key))}"></span><span>${esc(rt.label)}</span><small>${esc(rt.group || "Incluida")}</small></div>`).join("");
    const custom = (db.tree.customRelations || []).map(rt => {
      const inUse = db.tree.boards.some(b => b.edges.some(e => e.type === rt.key));
      return `<div class="tree-rel-item"><span class="tree-rel-dot" style="background:${esc(relColor(rt.key))}"></span><span>${esc(rt.label)}</span><small>Personalizada</small><button type="button" class="ghost" data-edit-rel="${esc(rt.key)}">Editar</button><button type="button" class="ghost danger-text" data-delete-rel="${esc(rt.key)}"${inUse ? " disabled title=\"Esta relación está en uso\"" : ""}>×</button></div>`;
    }).join("");
    list.innerHTML = `<div class="tree-rel-section-label">RELACIONES INCLUIDAS</div>${builtins}<div class="tree-rel-section-label">TUS RELACIONES</div>${custom || `<p class="tree-rel-empty">Todavía no has creado relaciones personalizadas.</p>`}`;
    list.querySelectorAll("[data-edit-rel]").forEach(btn => btn.onclick = () => {
      const rel = db.tree.customRelations.find(r => r.key === btn.dataset.editRel);
      if (!rel) return;
      editingKey = rel.key;
      formTitle.textContent = `Editar: ${rel.label}`;
      saveBtn.textContent = "Guardar cambios";
      cancelEdit.hidden = false;
      bg.querySelector("#trm-name").value = rel.label;
      bg.querySelector("#trm-color").value = relColor(rel.key);
      bg.querySelector("#trm-style").value = rel.dash || "";
      bg.querySelector("#trm-arrow").checked = Boolean(rel.arrow);
      bg.querySelector("#trm-name").focus();
    });
    list.querySelectorAll("[data-delete-rel]").forEach(btn => btn.onclick = () => {
      const key = btn.dataset.deleteRel;
      const inUse = db.tree.boards.some(b => b.edges.some(e => e.type === key));
      if (inUse) { showToast("No puedes eliminar un tipo que esté en uso"); return; }
      if (!confirm("¿Eliminar este tipo de relación personalizado?")) return;
      const before = snapTree();
      db.tree.customRelations = db.tree.customRelations.filter(r => r.key !== key);
      delete db.relationColors[key];
      if (treeConnectType === key) treeConnectType = "libre";
      if (treeRelationFilter === key) treeRelationFilter = "";
      pushTreeUndo(before);
      scheduleSave();
      resetForm();
      refreshList();
    });
  };
  bg.querySelector("#trm-close").onclick = () => { bg.remove(); renderTreeView($("#view")); };
  bg.onclick = ev => { if (ev.target === bg) bg.remove(); };
  cancelEdit.onclick = resetForm;
  saveBtn.onclick = () => {
    const label = bg.querySelector("#trm-name").value.trim().slice(0, 40);
    if (!label) { showToast("Escribe un nombre para la relación"); return; }
    const before = snapTree();
    const relation = {
      key: editingKey || `custom_${uid()}`,
      label,
      group: "Personalizadas",
      defaultColor: bg.querySelector("#trm-color").value,
      dash: bg.querySelector("#trm-style").value,
      arrow: bg.querySelector("#trm-arrow").checked
    };
    if (editingKey) {
      const idx = db.tree.customRelations.findIndex(r => r.key === editingKey);
      if (idx >= 0) db.tree.customRelations[idx] = relation;
    } else {
      db.tree.customRelations.push(relation);
    }
    db.relationColors[relation.key] = relation.defaultColor;
    pushTreeUndo(before);
    syncLegacyTreeFields();
    scheduleSave();
    resetForm();
    refreshList();
  };
  refreshList();
}

function treeNearestPort(rect, x, y) {
  const candidates = [
    { key: "top", x: rect.x + rect.w / 2, y: rect.y },
    { key: "right", x: rect.x + rect.w, y: rect.y + rect.h / 2 },
    { key: "bottom", x: rect.x + rect.w / 2, y: rect.y + rect.h },
    { key: "left", x: rect.x, y: rect.y + rect.h / 2 }
  ];
  return candidates.sort((a, b) => Math.hypot(a.x - x, a.y - y) - Math.hypot(b.x - x, b.y - y))[0].key;
}

function treePointerWorld(canvas, clientX, clientY, zoom) {
  const rect = canvas.getBoundingClientRect();
  return { x: (clientX - rect.left) / zoom, y: (clientY - rect.top) / zoom };
}

function beginTreeConnection(ev, nodeId, port) {
  ev.preventDefault();
  ev.stopPropagation();
  const canvas = $("#tree-canvas");
  const board = getActiveTreeBoard();
  const point = treePointerWorld(canvas, ev.clientX, ev.clientY, board.zoom || 1);
  treeSelectedEdge = null;
  treeSelectedNodes = new Set([nodeId]);
  treeConnectDrag = { mode: "new", from: nodeId, fromPort: port, worldX: point.x, worldY: point.y };
  canvas.classList.add("is-connecting");
  renderTreeInspector($("#view"), board);
  renderTreeEdges(canvas);
  const move = moveEv => {
    if (!treeConnectDrag) return;
    const p = treePointerWorld(canvas, moveEv.clientX, moveEv.clientY, board.zoom || 1);
    treeConnectDrag.worldX = p.x;
    treeConnectDrag.worldY = p.y;
    renderTreeEdges(canvas);
  };
  const up = upEv => finishTreeConnection(upEv, move, up);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up, { once: true });
  window.addEventListener("pointercancel", up, { once: true });
}

function beginTreeRewire(ev, edgeId, end) {
  ev.preventDefault();
  ev.stopPropagation();
  const canvas = $("#tree-canvas");
  const board = getActiveTreeBoard();
  const p = treePointerWorld(canvas, ev.clientX, ev.clientY, board.zoom || 1);
  treeSelectedEdge = edgeId;
  treeSelectedNodes.clear();
  treeConnectDrag = { mode: "rewire", edgeId, end, worldX: p.x, worldY: p.y };
  canvas.classList.add("is-connecting");
  renderTreeEdges(canvas);
  const move = moveEv => {
    if (!treeConnectDrag) return;
    const next = treePointerWorld(canvas, moveEv.clientX, moveEv.clientY, board.zoom || 1);
    treeConnectDrag.worldX = next.x;
    treeConnectDrag.worldY = next.y;
    renderTreeEdges(canvas);
  };
  const up = upEv => finishTreeConnection(upEv, move, up);
  window.addEventListener("pointermove", move);
  window.addEventListener("pointerup", up, { once: true });
  window.addEventListener("pointercancel", up, { once: true });
}

function finishTreeConnection(ev, moveHandler, upHandler) {
  window.removeEventListener("pointermove", moveHandler);
  window.removeEventListener("pointerup", upHandler);
  window.removeEventListener("pointercancel", upHandler);
  const drag = treeConnectDrag;
  treeConnectDrag = null;
  const canvas = $("#tree-canvas");
  canvas?.classList.remove("is-connecting");
  if (!drag || !canvas) return;
  const targetEl = document.elementFromPoint(ev.clientX, ev.clientY);
  const targetPort = targetEl?.closest?.(".tr-port");
  const targetCard = targetEl?.closest?.(".tr-card");
  const targetNodeId = targetPort?.dataset.nodeId || targetCard?.dataset.nid || "";
  const board = getActiveTreeBoard();
  if (!targetNodeId) { renderTreeEdges(canvas); return; }
  const targetNode = board.nodes.find(n => n.id === targetNodeId);
  if (!targetNode) { renderTreeEdges(canvas); return; }
  const targetCardEl = canvas.querySelector(`.tr-card[data-nid="${CSS.escape(targetNodeId)}"]`);
  const targetRect = targetCardEl ? { x: targetNode.x, y: targetNode.y, w: targetCardEl.offsetWidth, h: targetCardEl.offsetHeight } : null;
  const pointer = treePointerWorld(canvas, ev.clientX, ev.clientY, board.zoom || 1);
  const destPort = targetPort?.dataset.port || (targetRect ? treeNearestPort(targetRect, pointer.x, pointer.y) : "left");

  if (drag.mode === "new") {
    if (targetNodeId === drag.from) { renderTreeEdges(canvas); return; }
    const before = snapTree();
    const meta = treeRelMeta(treeConnectType);
    const edge = {
      id: uid(), from: drag.from, to: targetNodeId,
      type: treeConnectType || "libre", label: "", description: "",
      direction: meta.arrow ? "forward" : "none",
      fromPort: drag.fromPort, toPort: destPort
    };
    board.edges.push(edge);
    pushTreeUndo(before);
    treeSelectedEdge = edge.id;
    treeSelectedNodes.clear();
    syncLegacyTreeFields();
    scheduleSave();
    renderTreeView($("#view"));
    showToast("Relación creada");
    return;
  }

  const edge = board.edges.find(e => e.id === drag.edgeId);
  if (!edge) { renderTreeEdges(canvas); return; }
  const fixedId = drag.end === "to" ? edge.from : edge.to;
  if (targetNodeId === fixedId) { renderTreeEdges(canvas); return; }
  const before = snapTree();
  if (drag.end === "to") {
    edge.to = targetNodeId;
    edge.toPort = destPort;
  } else {
    edge.from = targetNodeId;
    edge.fromPort = destPort;
  }
  pushTreeUndo(before);
  syncLegacyTreeFields();
  scheduleSave();
  renderTreeView($("#view"));
  showToast("Extremo de la relación actualizado");
}

function organizeActiveTree() {
  const board = getActiveTreeBoard();
  if (board.nodes.length < 2) { showToast("Necesitas al menos dos tarjetas para organizar el esquema"); return; }
  const before = snapTree();
  const byId = new Map(board.nodes.map(n => [n.id, n]));
  const degree = new Map(board.nodes.map(n => [n.id, 0]));
  const incoming = new Map(board.nodes.map(n => [n.id, 0]));
  const adjacency = new Map(board.nodes.map(n => [n.id, []]));
  board.edges.forEach(edge => {
    if (!byId.has(edge.from) || !byId.has(edge.to)) return;
    adjacency.get(edge.from).push(edge.to);
    adjacency.get(edge.to).push(edge.from);
    degree.set(edge.from, degree.get(edge.from) + 1);
    degree.set(edge.to, degree.get(edge.to) + 1);
    const meta = treeRelMeta(edge.type);
    const direction = edge.direction || (meta.arrow ? "forward" : "none");
    if (direction === "forward" || direction === "both") incoming.set(edge.to, incoming.get(edge.to) + 1);
    if (direction === "both") incoming.set(edge.from, incoming.get(edge.from) + 1);
  });
  const unvisited = new Set(board.nodes.map(n => n.id));
  const layers = new Map();
  const roots = board.nodes.filter(n => (incoming.get(n.id) || 0) === 0).sort((a, b) => (degree.get(b.id) || 0) - (degree.get(a.id) || 0));
  const queueRoots = [...roots.map(n => n.id)];
  while (unvisited.size) {
    if (!queueRoots.length) {
      const next = [...unvisited].sort((a, b) => (degree.get(b) || 0) - (degree.get(a) || 0))[0];
      queueRoots.push(next);
    }
    const root = queueRoots.shift();
    if (!unvisited.has(root)) continue;
    const queue = [{ id: root, depth: 0 }];
    while (queue.length) {
      const item = queue.shift();
      if (!unvisited.has(item.id)) continue;
      unvisited.delete(item.id);
      const currentDepth = Math.max(layers.get(item.id) ?? 0, item.depth);
      layers.set(item.id, currentDepth);
      (adjacency.get(item.id) || []).forEach(next => {
        if (unvisited.has(next)) queue.push({ id: next, depth: currentDepth + 1 });
      });
    }
  }
  const groups = new Map();
  board.nodes.forEach(node => {
    const depth = layers.get(node.id) || 0;
    if (!groups.has(depth)) groups.set(depth, []);
    groups.get(depth).push(node);
  });
  [...groups.entries()].sort((a, b) => a[0] - b[0]).forEach(([depth, nodes]) => {
    nodes.sort((a, b) => resolveNodeData(a).title.localeCompare(resolveNodeData(b).title, "es"));
    nodes.forEach((node, index) => {
      node.x = 100 + depth * 350;
      node.y = 110 + index * 160;
    });
  });
  board.layoutMode = "auto";
  pushTreeUndo(before);
  syncLegacyTreeFields();
  scheduleSave();
  renderTreeView($("#view"));
  centerTreeCanvas();
  showToast("Esquema organizado automáticamente");
}

function setTreeZoom(nextZoom) {
  const board = getActiveTreeBoard();
  const vp = $("#tree-vp");
  if (!vp) return;
  const oldZoom = board.zoom || 1;
  const centerX = vp.scrollLeft + vp.clientWidth / 2;
  const centerY = vp.scrollTop + vp.clientHeight / 2;
  board.zoom = Math.max(0.35, Math.min(1.8, Math.round(nextZoom * 100) / 100));
  syncLegacyTreeFields();
  scheduleSave();
  renderTreeView($("#view"));
  const newVp = $("#tree-vp");
  const ratio = board.zoom / oldZoom;
  newVp.scrollLeft = centerX * ratio - newVp.clientWidth / 2;
  newVp.scrollTop = centerY * ratio - newVp.clientHeight / 2;
}

function centerTreeCanvas() {
  const board = getActiveTreeBoard();
  const vp = $("#tree-vp");
  if (!vp) return;
  if (!board.nodes.length) {
    vp.scrollLeft = 0;
    vp.scrollTop = 0;
    return;
  }
  const minX = Math.min(...board.nodes.map(n => n.x));
  const minY = Math.min(...board.nodes.map(n => n.y));
  const maxX = Math.max(...board.nodes.map(n => n.x + 210));
  const maxY = Math.max(...board.nodes.map(n => n.y + 100));
  const boundsW = maxX - minX + 160;
  const boundsH = maxY - minY + 160;
  const zoom = Math.min(1.8, Math.max(0.35, Math.min((vp.clientWidth - 60) / boundsW, (vp.clientHeight - 60) / boundsH)));
  board.zoom = Math.round(zoom * 100) / 100;
  syncLegacyTreeFields();
  scheduleSave();
  renderTreeView($("#view"));
  const newVp = $("#tree-vp");
  newVp.scrollLeft = Math.max(0, (minX + maxX) / 2 * board.zoom - newVp.clientWidth / 2);
  newVp.scrollTop = Math.max(0, (minY + maxY) / 2 * board.zoom - newVp.clientHeight / 2);
}

function collectFolderEntriesForTree(folderId, visited = new Set()) {
  if (!folderId || visited.has(folderId)) return [];
  visited.add(folderId);
  const entries = [];
  const refs = getFolderItemRefs(folderId);
  refs.forEach(r => {
    if (r.kind === "e" && r.obj) entries.push(r.obj);
    else if (r.kind === "f") entries.push(...collectFolderEntriesForTree(r.id, visited));
  });
  return entries;
}

function resolveTreeDropInfo(ev) {
  if (dragInfo && (dragInfo.kind === "e" || dragInfo.kind === "f")) return dragInfo;
  try {
    const raw = ev.dataTransfer?.getData("text/plain") || "";
    const m = /^([ef]):(.+)$/.exec(raw.trim());
    if (m) return { kind: m[1], id: m[2] };
  } catch (e) {}
  return null;
}

function scrollTreeToNode(vp, node, zoom = 1) {
  if (!vp || !node) return;
  const cx = (node.x + 102) * zoom;
  const cy = (node.y + 38) * zoom;
  vp.scrollTo({
    left: Math.max(0, Math.round(cx - vp.clientWidth / 2)),
    top: Math.max(0, Math.round(cy - vp.clientHeight / 2)),
    behavior: "smooth"
  });
}

function dropSidebarItemOnTree(info, clientX, clientY, v, vp, canvas) {
  if (!info || (info.kind !== "e" && info.kind !== "f")) return;
  const board = getActiveTreeBoard();
  const zoom = board.zoom || 1;
  const point = treePointerWorld(canvas, clientX, clientY, zoom);
  const startX = Math.max(12, Math.round(point.x - 102));
  const startY = Math.max(12, Math.round(point.y - 38));

  if (info.kind === "e") {
    const entry = byId(info.id);
    if (!entry) return;
    const existing = board.nodes.find(n => n.entryId === entry.id);
    if (existing) {
      treeSelectedNodes = new Set([existing.id]);
      treeSelectedEdge = null;
      renderTreeView(v);
      scrollTreeToNode($("#tree-vp"), existing, board.zoom || 1);
      showToast("Esa ficha ya está en este esquema");
      return;
    }
    const before = snapTree();
    const node = {
      id: uid(),
      entryId: entry.id,
      label: entry.name || "",
      sub: typeLabel(entry),
      color: typeIconColor(entry),
      x: startX,
      y: startY
    };
    board.nodes.push(node);
    board.layoutMode = "manual";
    pushTreeUndo(before);
    treeSelectedNodes = new Set([node.id]);
    treeSelectedEdge = null;
    syncLegacyTreeFields();
    scheduleSave();
    renderTreeView(v);
    showToast(`«${entry.name || "Sin nombre"}» añadida al esquema`);
    return;
  }

  if (info.kind === "f") {
    const allEntries = collectFolderEntriesForTree(info.id);
    if (!allEntries.length) {
      showToast("Esa carpeta no contiene fichas");
      return;
    }
    const existingByEntry = new Map(board.nodes.filter(n => n.entryId).map(n => [n.entryId, n]));
    const toAdd = allEntries.filter(en => !existingByEntry.has(en.id));
    if (!toAdd.length) {
      const existingIds = allEntries.map(en => existingByEntry.get(en.id)?.id).filter(Boolean);
      treeSelectedNodes = new Set(existingIds);
      treeSelectedEdge = null;
      renderTreeView(v);
      showToast("Las fichas de esa carpeta ya están en este esquema");
      return;
    }
    const before = snapTree();
    const cols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(toAdd.length))));
    const addedIds = [];
    toAdd.forEach((entry, idx) => {
      const node = {
        id: uid(),
        entryId: entry.id,
        label: entry.name || "",
        sub: typeLabel(entry),
        color: typeIconColor(entry),
        x: startX + (idx % cols) * 236,
        y: startY + Math.floor(idx / cols) * 118
      };
      board.nodes.push(node);
      addedIds.push(node.id);
    });
    board.layoutMode = "manual";
    pushTreeUndo(before);
    treeSelectedNodes = new Set(addedIds);
    treeSelectedEdge = null;
    syncLegacyTreeFields();
    scheduleSave();
    renderTreeView(v);
    const skipped = allEntries.length - toAdd.length;
    const suffix = skipped ? ` [${skipped} ya estaban]` : "";
    showToast(`${addedIds.length} ficha${addedIds.length === 1 ? "" : "s"} añadida${addedIds.length === 1 ? "" : "s"} al esquema${suffix}`);
  }
}

function jumpToTreeNode(boardId, nodeId = "") {
  const targetBoard = db.tree?.boards?.find(b => b.id === boardId);
  if (targetBoard) {
    db.tree.activeBoardId = targetBoard.id;
    syncLegacyTreeFields();
  }
  treeSelectedEdge = null;
  treeSelectedNodes = nodeId ? new Set([nodeId]) : new Set();
  const focusNode = () => {
    if (!nodeId) return;
    const board = getActiveTreeBoard();
    const node = board.nodes.find(n => n.id === nodeId);
    const vp = $("#tree-vp");
    if (node && vp) scrollTreeToNode(vp, node, board.zoom || 1);
  };
  if (tab === "tree") {
    renderTreeView($("#view"));
    requestAnimationFrame(focusNode);
  } else {
    go("tree", () => requestAnimationFrame(focusNode));
  }
}

function renderTreeView(v) {
  if (!v) return;
  const previousVp = v.querySelector(".tree-viewport");
  const keepX = previousVp ? previousVp.scrollLeft : 0;
  const keepY = previousVp ? previousVp.scrollTop : 0;
  const previousZoom = getActiveTreeBoard()?.zoom || 1;
  const board = getActiveTreeBoard();
  if (!treeRelationTypes().some(rt => rt.key === treeConnectType)) treeConnectType = "libre";
  const canvasSize = treeCanvasSize(board);
  syncLegacyTreeFields();
  if (!board.nodes.some(n => treeSelectedNodes.has(n.id))) treeSelectedNodes = new Set();
  if (!board.edges.some(e => e.id === treeSelectedEdge)) treeSelectedEdge = null;

  const boardOptions = db.tree.boards.map(b => `<option value="${esc(b.id)}"${b.id === board.id ? " selected" : ""}>${esc(b.name)}</option>`).join("");
  const entryPickOptions = `<option value="">+ Desde ficha…</option>` + db.entries.map(e => `<option value="${esc(e.id)}">${esc(e.name || "Sin nombre")}</option>`).join("");
  const relTypeOpts = treeRelationTypes().map(rt => `<option value="${esc(rt.key)}"${treeConnectType === rt.key ? " selected" : ""}>${esc(rt.label)}</option>`).join("");
  const colorControls = treeRelationTypes().map(rt => {
    const color = relColor(rt.key);
    const dash = rt.dash ? ` stroke-dasharray="${esc(rt.dash)}"` : "";
    return `<div class="rel-cfg"><input type="color" data-rel-color="${esc(rt.key)}" value="${esc(color)}" aria-label="Color para ${esc(rt.label)}"><span>${esc(rt.label)}</span><svg class="rel-swatch" viewBox="0 0 28 12"><line x1="1" y1="6" x2="27" y2="6" stroke="${esc(color)}" stroke-width="2.5"${dash}/>${rt.arrow ? `<path d="M 21 3 L 26 6 L 21 9" fill="none" stroke="${esc(color)}" stroke-width="2"/>` : ""}</svg></div>`;
  }).join("");
  const relationFilterOpts = `<option value="">Todas las relaciones</option>` + treeRelationTypes().map(rt => `<option value="${esc(rt.key)}"${treeRelationFilter === rt.key ? " selected" : ""}>${esc(rt.label)}</option>`).join("");
  const editorial = isEditorialTheme();
  const cardsHTML = board.nodes.map(node => {
    const data = resolveNodeData(node);
    const selected = treeSelectedNodes.has(node.id);
    const searchMatches = !treeSearch || normFold(`${data.title} ${data.sub}`).includes(normFold(treeSearch));
    const portsHTML = `
      <button type="button" class="tr-port top" data-node-id="${esc(node.id)}" data-port="top" aria-label="Crear relación desde arriba">+</button>
      <button type="button" class="tr-port right" data-node-id="${esc(node.id)}" data-port="right" aria-label="Crear relación desde la derecha">+</button>
      <button type="button" class="tr-port bottom" data-node-id="${esc(node.id)}" data-port="bottom" aria-label="Crear relación desde abajo">+</button>
      <button type="button" class="tr-port left" data-node-id="${esc(node.id)}" data-port="left" aria-label="Crear relación desde la izquierda">+</button>`;
    const actionsHTML = `<div class="tr-card-actions"><button type="button" class="tr-card-btn" data-edit-node="${esc(node.id)}" title="Editar tarjeta" aria-label="Editar tarjeta">✎</button><button type="button" class="tr-card-btn del" data-del-node="${esc(node.id)}" title="Eliminar tarjeta" aria-label="Eliminar tarjeta">×</button></div>`;

    if (editorial) {
      const cls = ["tr-card", "tr-card-editorial", data.img ? "has-cover" : "no-cover", selected ? "selected" : "", !searchMatches ? "filtered-out" : ""].filter(Boolean).join(" ");
      if (data.img) {
        return `<div class="${cls}" data-nid="${esc(node.id)}" style="left:${node.x}px;top:${node.y}px">
          ${portsHTML}
          <div class="tr-ed-hero">
            ${renderImgTag(data.img, "thumb", { className: "tr-ed-img", alt: "", style: `object-position:50% ${data.imgPos}%` })}
            <div class="tr-ed-grad" aria-hidden="true"></div>
            ${actionsHTML}
          </div>
          <div class="tr-ed-body">
            ${data.year ? `<div class="tr-ed-year">${esc(data.year)}</div>` : ""}
            <div class="tr-card-title" title="${esc(data.title)}">${esc(data.title)}</div>
            ${data.sub ? `<div class="tr-card-sub">${esc(data.sub)}</div>` : ""}
            ${data.linked ? `<div class="tr-ed-foot"><span class="tr-ed-ic" style="color:${esc(data.color)}">${renderTypeIcon(data.typeObj, 12)}</span><span class="tr-card-kind">${esc(typeLabel(data.linked))}</span></div>` : ""}
          </div>
        </div>`;
      }
      return `<div class="${cls}" data-nid="${esc(node.id)}" style="left:${node.x}px;top:${node.y}px">
        ${portsHTML}
        <div class="tr-ed-body">
          <div class="tr-card-top">
            <span class="tr-ed-seal" style="color:${esc(data.color)}">${renderTypeIcon(data.typeObj, 15)}</span>
            <div class="tr-ed-head-txt">
              ${data.year ? `<div class="tr-ed-year">${esc(data.year)}</div>` : ""}
              <span class="tr-card-title" title="${esc(data.title)}">${esc(data.title)}</span>
            </div>
            ${actionsHTML}
          </div>
          ${data.sub ? `<div class="tr-card-sub">${esc(data.sub)}</div>` : ""}
          ${data.linked ? `<div class="tr-ed-foot"><span class="tr-card-kind">${esc(typeLabel(data.linked))}</span></div>` : ""}
        </div>
      </div>`;
    }

    const avatar = data.img ? renderImgTag(data.img, "thumb", { className: "tr-avatar", alt: "" }) : `<span class="tr-avatar" style="background:${esc(data.color)};color:${badgeFg(data.color)}">${renderTypeIcon(data.typeObj, 17)}</span>`;
    const cls = ["tr-card", selected ? "selected" : "", !searchMatches ? "filtered-out" : ""].filter(Boolean).join(" ");
    return `<div class="${cls}" data-nid="${esc(node.id)}" style="left:${node.x}px;top:${node.y}px">
      ${portsHTML}
      <div class="tr-card-top">${avatar}<span class="tr-card-title" title="${esc(data.title)}">${esc(data.title)}</span>${actionsHTML}</div>
      ${data.sub ? `<div class="tr-card-sub">${esc(data.sub)}</div>` : ""}
      ${data.linked ? `<div class="tr-card-kind">${esc(typeLabel(data.linked))}</div>` : ""}
    </div>`;
  }).join("");
  const emptyHint = !board.nodes.length ? `<div class="tr-hint"><strong>Tu esquema está vacío</strong><br>Arrastra fichas o carpetas desde la barra lateral hasta aquí, añade una tarjeta libre o usa <b>+ Desde ficha…</b>. Para conectarlas, arrastra un punto <b>+</b> de una tarjeta hasta otra.</div>` : "";

  v.innerHTML = `<div class="tree-shell">
    <div class="tree-bar">
      <div class="tree-board-controls"><select id="tr-board-select" aria-label="Esquemas">${boardOptions}</select><button type="button" class="ghost" id="tr-board-add" title="Crear esquema">＋</button><button type="button" class="ghost" id="tr-board-rename" title="Renombrar esquema">✎</button><button type="button" class="ghost" id="tr-board-delete" title="Eliminar esquema"${db.tree.boards.length <= 1 ? " disabled" : ""}>×</button></div>
      <span class="tree-sep"></span>
      <button type="button" id="tr-add">+ Tarjeta</button><select id="tr-add-entry" aria-label="Añadir tarjeta desde ficha">${entryPickOptions}</select>
      <span class="tree-sep"></span><select id="tr-rel-type" aria-label="Tipo de nueva relación">${relTypeOpts}</select><button type="button" class="ghost" id="tr-rel-manager">Relaciones</button><button type="button" class="ghost" id="tr-colors-btn">Colores</button>
      <span class="tree-sep"></span><input id="tr-search" class="tree-search" type="search" value="${esc(treeSearch)}" placeholder="Buscar tarjeta…" aria-label="Buscar en el esquema"><select id="tr-rel-filter" aria-label="Filtrar por relación">${relationFilterOpts}</select>
      <span class="tree-sep"></span><button type="button" class="ghost" id="tr-layout" title="Organizar tarjetas automáticamente">Organizar</button><button type="button" class="ghost" id="tr-center" title="Centrar todo el esquema">Centrar</button>
      <div class="tree-zoom"><button type="button" class="ghost" id="tr-zoom-out" title="Alejar">−</button><span id="tr-zoom-label">${Math.round((board.zoom || 1) * 100)}%</span><button type="button" class="ghost" id="tr-zoom-in" title="Acercar">＋</button></div>
      <button type="button" class="ghost" id="tr-undo"${treeUndo.length ? "" : " disabled"} title="Deshacer [Ctrl+Z]">↶${treeUndo.length ? ` ${treeUndo.length}` : ""}</button>
    </div>
    <div class="tree-colors" id="tr-colors-panel"${treeShowColors ? "" : " hidden"}>${colorControls}<button type="button" class="ghost" id="tr-colors-reset">Restaurar colores</button></div>
    <div class="tree-workspace">
      <div class="tree-viewport" id="tree-vp"><div class="tree-world" id="tree-world" style="width:${canvasSize.width * (board.zoom || 1)}px;height:${canvasSize.height * (board.zoom || 1)}px"><div class="tree-canvas" id="tree-canvas" style="width:${canvasSize.width}px;height:${canvasSize.height}px;transform:scale(${board.zoom || 1})"><svg class="tree-edges" id="tree-edges" viewBox="0 0 ${canvasSize.width} ${canvasSize.height}" style="width:${canvasSize.width}px;height:${canvasSize.height}px"></svg>${cardsHTML}${emptyHint}</div></div></div>
      <div class="tree-drop-badge" id="tree-drop-badge" aria-hidden="true">Suelta aquí para añadir al esquema</div>
      <aside class="tree-inspector" id="tree-inspector"></aside>
    </div>
  </div>`;

  hydrateImages(v);
  v.tabIndex = -1;
  v.onkeydown = ev => {
    if (!(ev.key === "Delete" || ev.key === "Backspace") || !treeSelectedEdge) return;
    const target = ev.target;
    if (target && (target.matches?.("input, textarea, select, [contenteditable='true']") || target.closest?.("input, textarea, select, [contenteditable='true']"))) return;
    const activeBoard = getActiveTreeBoard();
    const edge = activeBoard.edges.find(item => item.id === treeSelectedEdge);
    if (!edge) return;
    ev.preventDefault();
    const before = snapTree();
    activeBoard.edges = activeBoard.edges.filter(item => item.id !== edge.id);
    pushTreeUndo(before);
    treeSelectedEdge = null;
    syncLegacyTreeFields();
    scheduleSave();
    renderTreeView(v);
    showToast("Relación eliminada");
  };
  const vp = v.querySelector("#tree-vp");
  const world = v.querySelector("#tree-world");
  const canvas = v.querySelector("#tree-canvas");
  vp.scrollLeft = keepX * ((board.zoom || 1) / previousZoom);
  vp.scrollTop = keepY * ((board.zoom || 1) / previousZoom);
  renderTreeEdges(canvas);
  treeApplyFilters(canvas);
  renderTreeInspector(v, board);

  v.querySelector("#tr-board-select").onchange = ev => {
    const before = snapTree();
    db.tree.activeBoardId = ev.target.value;
    pushTreeUndo(before);
    treeSelectedNodes.clear(); treeSelectedEdge = null;
    syncLegacyTreeFields(); scheduleSave(); renderTreeView(v);
  };
  v.querySelector("#tr-board-add").onclick = createTreeBoard;
  v.querySelector("#tr-board-rename").onclick = renameTreeBoard;
  v.querySelector("#tr-board-delete").onclick = deleteTreeBoard;
  v.querySelector("#tr-add").onclick = () => {
    const before = snapTree();
    const count = board.nodes.length;
    const baseX = Math.max(40, Math.round(vp.scrollLeft / (board.zoom || 1) + 70));
    const baseY = Math.max(40, Math.round(vp.scrollTop / (board.zoom || 1) + 70));
    const pos = { x: baseX + (count % 5) * 250, y: baseY + Math.floor(count / 5) * 155 };
    const size = treeCanvasSize(board);
    const node = { id: uid(), entryId: "", label: "Nueva tarjeta", sub: "", color: "#7c6cf0", x: Math.min(size.width - 240, pos.x), y: Math.min(size.height - 120, pos.y) };
    board.nodes.push(node);
    pushTreeUndo(before); treeSelectedNodes = new Set([node.id]); treeSelectedEdge = null;
    syncLegacyTreeFields(); scheduleSave(); renderTreeView(v); openCardModal(node);
  };
  v.querySelector("#tr-add-entry").onchange = ev => {
    const entryId = ev.target.value; ev.target.value = "";
    if (!entryId) return;
    const existing = board.nodes.find(n => n.entryId === entryId);
    if (existing) { treeSelectedNodes = new Set([existing.id]); treeSelectedEdge = null; renderTreeView(v); showToast("Esa ficha ya está en este esquema"); return; }
    const entry = byId(entryId); if (!entry) return;
    const before = snapTree();
    const count = board.nodes.length;
    const baseX = Math.max(40, Math.round(vp.scrollLeft / (board.zoom || 1) + 90));
    const baseY = Math.max(40, Math.round(vp.scrollTop / (board.zoom || 1) + 90));
    const pos = { x: baseX + (count % 5) * 250, y: baseY + Math.floor(count / 5) * 155 };
    const size = treeCanvasSize(board);
    board.nodes.push({ id: uid(), entryId: entry.id, label: entry.name || "", sub: typeLabel(entry), color: typeIconColor(entry), x: Math.min(size.width - 240, pos.x), y: Math.min(size.height - 120, pos.y) });
    pushTreeUndo(before); syncLegacyTreeFields(); scheduleSave(); renderTreeView(v);
  };
  v.querySelector("#tr-rel-type").onchange = ev => { treeConnectType = ev.target.value; };
  v.querySelector("#tr-rel-manager").onclick = openTreeRelationsManager;
  v.querySelector("#tr-colors-btn").onclick = () => { treeShowColors = !treeShowColors; renderTreeView(v); };
  v.querySelectorAll("[data-rel-color]").forEach(input => input.onchange = () => {
    const before = snapTree();
    db.relationColors[input.dataset.relColor] = input.value;
    pushTreeUndo(before); syncLegacyTreeFields(); scheduleSave(); renderTreeEdges(canvas);
  });
  v.querySelector("#tr-colors-reset").onclick = () => {
    const before = snapTree();
    db.relationColors = { ...DEFAULT_REL_COLORS, ...Object.fromEntries((db.tree.customRelations || []).map(r => [r.key, r.defaultColor])) };
    pushTreeUndo(before); syncLegacyTreeFields(); scheduleSave(); renderTreeView(v); showToast("Colores restaurados");
  };
  v.querySelector("#tr-search").oninput = ev => { treeSearch = ev.target.value; treeApplyFilters(canvas); };
  v.querySelector("#tr-rel-filter").onchange = ev => { treeRelationFilter = ev.target.value; treeApplyFilters(canvas); };
  v.querySelector("#tr-layout").onclick = organizeActiveTree;
  v.querySelector("#tr-center").onclick = centerTreeCanvas;
  v.querySelector("#tr-zoom-out").onclick = () => setTreeZoom((board.zoom || 1) - 0.1);
  v.querySelector("#tr-zoom-in").onclick = () => setTreeZoom((board.zoom || 1) + 0.1);
  v.querySelector("#tr-undo").onclick = performTreeUndo;

  v.querySelectorAll("[data-rel-color]").forEach(input => input.title = `Cambiar color: ${input.dataset.relColor}`);
  v.querySelectorAll("[data-edit-node]").forEach(btn => btn.onclick = ev => {
    ev.stopPropagation(); const node = board.nodes.find(n => n.id === btn.dataset.editNode); if (node) openCardModal(node);
  });
  v.querySelectorAll("[data-del-node]").forEach(btn => btn.onclick = ev => {
    ev.stopPropagation(); const node = board.nodes.find(n => n.id === btn.dataset.delNode); if (node) deleteTreeNode(node, v);
  });
  v.querySelectorAll(".tr-port").forEach(port => port.addEventListener("pointerdown", ev => beginTreeConnection(ev, port.dataset.nodeId, port.dataset.port)));
  v.querySelectorAll(".tr-card").forEach(card => {
    card.addEventListener("click", ev => {
      if (Date.now() < treeSuppressClickUntil || ev.target.closest("button")) return;
      ev.stopPropagation();
      const nodeId = card.dataset.nid;
      if (ev.shiftKey) {
        if (treeSelectedNodes.has(nodeId)) treeSelectedNodes.delete(nodeId); else treeSelectedNodes.add(nodeId);
      } else {
        treeSelectedNodes = new Set([nodeId]);
      }
      treeSelectedEdge = null;
      canvas.querySelectorAll(".tr-card").forEach(el => el.classList.toggle("selected", treeSelectedNodes.has(el.dataset.nid)));
      renderTreeInspector(v, board);
    });
    card.addEventListener("pointerdown", ev => {
      if (ev.button !== 0 || ev.target.closest("button")) return;
      const nodeId = card.dataset.nid;
      const shiftAdded = Boolean(ev.shiftKey && !treeSelectedNodes.has(nodeId));
      if (ev.shiftKey) {
        if (shiftAdded) treeSelectedNodes.add(nodeId);
      } else if (!treeSelectedNodes.has(nodeId)) {
        treeSelectedNodes = new Set([nodeId]);
      }
      treeSelectedEdge = null;
      canvas.querySelectorAll(".tr-card").forEach(el => el.classList.toggle("selected", treeSelectedNodes.has(el.dataset.nid)));
      renderTreeInspector(v, board);
      const point = treePointerWorld(canvas, ev.clientX, ev.clientY, board.zoom || 1);
      const moving = board.nodes.filter(n => treeSelectedNodes.has(n.id));
      treeDrag = {
        nodes: moving.map(n => ({ node: n, x: n.x, y: n.y })),
        offsetX: point.x,
        offsetY: point.y,
        beforeSnap: snapTree(),
        moved: false,
        shiftAdded,
        pointerId: ev.pointerId
      };
      card.setPointerCapture?.(ev.pointerId);
    });
  });
  canvas.addEventListener("pointermove", ev => {
    if (!treeDrag) return;
    const point = treePointerWorld(canvas, ev.clientX, ev.clientY, board.zoom || 1);
    const dx = point.x - treeDrag.offsetX;
    const dy = point.y - treeDrag.offsetY;
    if (Math.abs(dx) + Math.abs(dy) > 2) treeDrag.moved = true;
    const size = treeCanvasSize(board);
    treeDrag.nodes.forEach(item => {
      item.node.x = Math.max(12, Math.min(size.width + 300, Math.round(item.x + dx)));
      item.node.y = Math.max(12, Math.min(size.height + 300, Math.round(item.y + dy)));
      const element = canvas.querySelector(`.tr-card[data-nid="${CSS.escape(item.node.id)}"]`);
      if (element) { element.style.left = item.node.x + "px"; element.style.top = item.node.y + "px"; }
    });
    if (treeDrag.moved) {
      board.layoutMode = "manual";
      const expanded = treeCanvasSize(board);
      const scaled = expanded;
      const worldEl = canvas.parentElement;
      worldEl.style.width = `${scaled.width * (board.zoom || 1)}px`;
      worldEl.style.height = `${scaled.height * (board.zoom || 1)}px`;
      canvas.style.width = `${scaled.width}px`;
      canvas.style.height = `${scaled.height}px`;
      const svg = canvas.querySelector("#tree-edges");
      if (svg) { svg.setAttribute("viewBox", `0 0 ${scaled.width} ${scaled.height}`); svg.style.width = `${scaled.width}px`; svg.style.height = `${scaled.height}px`; }
      renderTreeEdges(canvas);
    }
  });
  const finishMove = ev => {
    if (!treeDrag || (ev.pointerId !== undefined && treeDrag.pointerId !== ev.pointerId)) return;
    const drag = treeDrag; treeDrag = null;
    if (drag.moved) {
      pushTreeUndo(drag.beforeSnap); syncLegacyTreeFields(); scheduleSave(); treeSuppressClickUntil = Date.now() + 220;
      const undoBtn = v.querySelector("#tr-undo"); if (undoBtn) { undoBtn.disabled = false; undoBtn.textContent = `↶ ${treeUndo.length}`; }
      renderTreeEdges(canvas);
    } else if (drag.shiftAdded) {
      treeSuppressClickUntil = Date.now() + 220;
    }
  };
  canvas.addEventListener("pointerup", finishMove);
  canvas.addEventListener("pointercancel", finishMove);

  vp.addEventListener("pointerdown", ev => {
    const blank = ev.target === vp || ev.target === world || ev.target === canvas || ev.target.id === "tree-edges";
    if (!blank || !(ev.button === 1 || (ev.button === 0 && ev.shiftKey))) return;
    ev.preventDefault();
    treePanDrag = { x: ev.clientX, y: ev.clientY, left: vp.scrollLeft, top: vp.scrollTop, pointerId: ev.pointerId };
    vp.setPointerCapture?.(ev.pointerId);
  });
  vp.addEventListener("pointermove", ev => {
    if (!treePanDrag) return;
    vp.scrollLeft = treePanDrag.left - (ev.clientX - treePanDrag.x);
    vp.scrollTop = treePanDrag.top - (ev.clientY - treePanDrag.y);
  });
  const endPan = ev => { if (treePanDrag && (ev.pointerId === undefined || treePanDrag.pointerId === ev.pointerId)) treePanDrag = null; };
  vp.addEventListener("pointerup", endPan);
  vp.addEventListener("pointercancel", endPan);

  world.addEventListener("click", ev => {
    if (ev.target === world || ev.target === canvas || ev.target.id === "tree-edges") {
      treeSelectedEdge = null; treeSelectedNodes.clear();
      canvas.querySelectorAll(".tr-card").forEach(el => el.classList.remove("selected"));
      renderTreeInspector(v, board);
      renderTreeEdges(canvas);
    }
  });

  const dropBadge = v.querySelector("#tree-drop-badge");
  const setTreeDropActive = active => {
    vp.classList.toggle("tree-drop-over", active);
    dropBadge?.classList.toggle("show", active);
  };

  vp.addEventListener("dragover", ev => {
    const info = resolveTreeDropInfo(ev);
    if (!info) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "copy";
    if (dropBadge) {
      dropBadge.textContent = info.kind === "f"
        ? "Suelta aquí para añadir las fichas de esta carpeta"
        : "Suelta aquí para añadir esta ficha al esquema";
    }
    setTreeDropActive(true);
  });

  vp.addEventListener("dragleave", ev => {
    if (!vp.contains(ev.relatedTarget)) setTreeDropActive(false);
  });

  vp.addEventListener("drop", ev => {
    const info = resolveTreeDropInfo(ev);
    setTreeDropActive(false);
    if (!info) return;
    ev.preventDefault();
    dragInfo = null;
    currentDropPlan = null;
    if (typeof clearDragMarkers === "function") clearDragMarkers();
    dropSidebarItemOnTree(info, ev.clientX, ev.clientY, v, vp, canvas);
  });
}
