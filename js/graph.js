/* =====================================================================
   8C. FASE 4: GRAFO INTERACTIVO [SVG + FISICAS DE CUERDA + PANEL + ONDA]
   ===================================================================== */
const netShort = n => {
  const s = String(n || "Sin nombre");
  return s.length > 18 ? s.slice(0, 17) + "…" : s;
};
const netPillW = n => Math.max(38, netShort(n).length * 6.8 + 18);
const prefersReducedMotion = () =>
  window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function stopNetLoops() {
  if (netRaf) { cancelAnimationFrame(netRaf); netRaf = 0; }
  if (netCamRaf) { cancelAnimationFrame(netCamRaf); netCamRaf = 0; }
  clearTimeout(netEdgeTimer);
  netEdgeTimer = null;
  if (netResizeObs) { netResizeObs.disconnect(); netResizeObs = null; }
}

function netIconInnerSVG(tObj, fg) {
  if (tObj.iconKind === "emoji") {
    return `<text class="ico ico-emoji" x="0" y="1" text-anchor="middle" dominant-baseline="central" font-size="18" style="pointer-events:none;user-select:none">${esc(tObj.iconValue || "◆")}</text>`;
  }
  if (tObj.iconKind === "custom") {
    const clean = sanitizeCustomSvg(tObj.iconValue);
    if (clean) {
      try {
        const doc = new DOMParser().parseFromString(clean, "image/svg+xml");
        const svgEl = doc.querySelector("svg");
        if (svgEl) {
          svgEl.setAttribute("class", "ico");
          svgEl.setAttribute("x", "-11");
          svgEl.setAttribute("y", "-11");
          svgEl.setAttribute("width", "22");
          svgEl.setAttribute("height", "22");
          svgEl.setAttribute("style", `color:${fg};pointer-events:none`);
          return svgEl.outerHTML;
        }
      } catch (err) {
        /* fallback al icono SVG base */
      }
    }
  }
  return `<svg class="ico" x="-11" y="-11" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="${esc(fg)}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" style="color:${esc(fg)};pointer-events:none">${PATH[tObj.iconValue] || PATH.Otro}</svg>`;
}

function netNodeHTML(e) {
  const tObj = getType(e);
  const col = tObj.iconColor || "#9aa3bd";
  const fg = badgeFg(col);
  const w = netPillW(e.name);
  return `<g class="n${e.pinned ? " pinned" : ""}" data-id="${esc(e.id)}" role="button" tabindex="0" aria-label="${esc(e.name || "Sin nombre")}">
    <circle class="pin-ring" r="29"/>
    <circle class="main-c" r="24" fill="${esc(col)}"/>
    <g class="ico-wrap">${netIconInnerSVG(tObj, fg)}</g>
    <g class="pin-badge" transform="translate(17,-17)" aria-hidden="true">
      <circle r="8.5" fill="var(--bg)" stroke="var(--amber)" stroke-width="1.5"/>
      <path d="M-2.2 -3.1h4.4l-.6 2.7 1.4 1.4H-3l1.4-1.4zM0 1v3.2" fill="none" stroke="var(--amber)" stroke-width="1.35" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
    <rect class="pill" x="${-w / 2}" y="31" width="${w}" height="20" rx="10"/>
    <text class="lb" y="45">${esc(netShort(e.name))}</text>
  </g>`;
}

function setNetNodeLabel(g, name) {
  if (!g) return;
  const w = netPillW(name);
  const r = g.querySelector(".pill");
  if (r) {
    r.setAttribute("x", -w / 2);
    r.setAttribute("width", w);
  }
  const lb = g.querySelector(".lb");
  if (lb) lb.textContent = netShort(name);
  g.setAttribute("aria-label", name || "Sin nombre");
}

function setNetNodeVisual(g, entry) {
  if (!g || !entry) return;
  const tObj = getType(entry);
  const col = tObj.iconColor || "#9aa3bd";
  const fg = badgeFg(col);
  const c = g.querySelector("circle.main-c");
  if (c) c.setAttribute("fill", col);
  const iw = g.querySelector(".ico-wrap");
  if (iw) iw.innerHTML = netIconInnerSVG(tObj, fg);
  setNetNodeLabel(g, entry.name);
  g.classList.toggle("pinned", Boolean(entry.pinned));
}

function collectEntryRelations(entry, idx = buildLinkIndex()) {
  const out = [];
  const seen = new Set();
  const entryById = new Map(db.entries.map(x => [x.id, x]));
  const push = (target, label, color, source, dir) => {
    if (!target || target.id === entry.id) return;
    const key = `${target.id}|${normFold(label)}|${dir}|${source}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ target, label: label || "vinculada con", color: color || "#c084fc", source, dir });
  };

  /* Relaciones directas salientes en e.rels */
  (entry.rels || []).forEach(r => {
    const lbl = (r.label || "").trim() || "vinculada con";
    if (r.to && entryById.has(r.to)) {
      push(entryById.get(r.to), lbl, "#c084fc", "direct", "out");
    } else if (r.to) {
      String(r.to).split(",").map(s => s.trim()).filter(Boolean).forEach(nm => {
        const hit = resolveTarget(nm, idx);
        if (hit) push(hit, lbl, "#c084fc", "direct", "out");
      });
    }
  });

  /* Relaciones directas entrantes desde otras fichas */
  db.entries.forEach(other => {
    if (other.id === entry.id) return;
    (other.rels || []).forEach(r => {
      const lbl = (r.label || "").trim() || "vinculada con";
      let matches = r.to === entry.id;
      if (!matches && r.to && !entryById.has(r.to)) {
        matches = String(r.to).split(",").map(s => s.trim()).filter(Boolean)
          .some(nm => {
            const hit = resolveTarget(nm, idx);
            return hit && hit.id === entry.id;
          });
      }
      if (matches) push(other, lbl, "#c084fc", "direct", "in");
    });
  });

  /* Relaciones del arbol genealogico entre fichas vinculadas */
  const treeNodeById = new Map(db.tree.nodes.map(n => [n.id, n]));
  db.tree.edges.forEach(edge => {
    const na = treeNodeById.get(edge.from);
    const nb = treeNodeById.get(edge.to);
    if (!na || !nb || !na.entryId || !nb.entryId) return;
    if (na.entryId === entry.id && entryById.has(nb.entryId)) {
      push(entryById.get(nb.entryId), (edge.label || "").trim() || relMeta(edge.type).label, relColor(edge.type), "tree", "out");
    } else if (nb.entryId === entry.id && entryById.has(na.entryId)) {
      push(entryById.get(na.entryId), (edge.label || "").trim() || relMeta(edge.type).label, relColor(edge.type), "tree", "in");
    }
  });

  return out;
}

/* Construye la red unificada desde las 4 fuentes con precedencia sin duplicar trazos */
function buildNetGraphModel() {
  const idx = buildLinkIndex();
  const entryById = new Map(db.entries.map(e => [e.id, e]));
  const pairMap = new Map();

  const getPair = (a, b) => {
    if (!a || !b || a.id === b.id) return null;
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    let o = pairMap.get(key);
    if (!o) {
      o = {
        key,
        a: a.id < b.id ? a : b,
        b: a.id < b.id ? b : a,
        hasRel: false,
        relLabels: [],
        relColors: new Set(),
        hasExplicit: false,
        hasAuto: false,
        tlLabels: [],
        tlEvents: []
      };
      pairMap.set(key, o);
    }
    return o;
  };

  /* 1 y 2. Enlaces [[Nombre]] y menciones automaticas [descripcion y bloques de texto] */
  db.entries.forEach(e => {
    const sections = getEntryLinkSections(e, idx, true);
    sections.forEach(section => {
      section.tokens.forEach(tok => {
        if (tok.kind === "explicit") {
          const o = getPair(e, tok.target);
          if (o) o.hasExplicit = true;
        } else if (tok.kind === "auto") {
          const o = getPair(e, tok.target);
          if (o) o.hasAuto = true;
        }
      });
    });
  });

  /* 3a. Relaciones explicitas directas en e.rels */
  db.entries.forEach(e => {
    (e.rels || []).forEach(r => {
      const lbl = (r.label || "").trim();
      const addRel = target => {
        const o = getPair(e, target);
        if (!o) return;
        o.hasRel = true;
        o.relColors.add("#c084fc");
        if (lbl && !o.relLabels.includes(lbl)) o.relLabels.push(lbl);
      };
      if (r.to && entryById.has(r.to)) {
        addRel(entryById.get(r.to));
      } else if (r.to) {
        String(r.to).split(",").map(s => s.trim()).filter(Boolean).forEach(nm => {
          const hit = resolveTarget(nm, idx);
          if (hit) addRel(hit);
        });
      }
    });
  });

  /* 3b. Relaciones del arbol genealogico entre nodos vinculados a fichas */
  const treeNodeById = new Map(db.tree.nodes.map(n => [n.id, n]));
  db.tree.edges.forEach(edge => {
    const na = treeNodeById.get(edge.from);
    const nb = treeNodeById.get(edge.to);
    if (!na || !nb || !na.entryId || !nb.entryId) return;
    const ea = entryById.get(na.entryId);
    const eb = entryById.get(nb.entryId);
    const o = getPair(ea, eb);
    if (!o) return;
    o.hasRel = true;
    o.relColors.add(relColor(edge.type));
    const lbl = (edge.label || "").trim() || relMeta(edge.type).label;
    if (lbl && !o.relLabels.includes(lbl)) o.relLabels.push(lbl);
  });

  /* 4. Vinculos de cronologia [ficha vinculada y menciones/enlaces en descripcion del evento] */
  db.timelines.forEach(tl => {
    (tl.events || []).forEach(ev => {
      const anchor = ev.card && entryById.has(ev.card) ? entryById.get(ev.card) : null;
      const mentioned = new Map();
      if (ev.desc) {
        tokenizeBody(ev.desc, null, idx, true).forEach(tok => {
          if (tok.kind === "explicit" || tok.kind === "auto") {
            const prev = mentioned.get(tok.target.id);
            mentioned.set(tok.target.id, {
              entry: tok.target,
              isExp: Boolean((prev && prev.isExp) || tok.kind === "explicit")
            });
          }
        });
      }
      const evLbl = shortStr(evTitle(ev), 26);
      const pushTl = (ea, eb) => {
        const o = getPair(ea, eb);
        if (!o) return;
        if (!o.tlLabels.includes(evLbl)) o.tlLabels.push(evLbl);
        if (!o.tlEvents.some(x => x.tlId === tl.id && x.evId === ev.id)) {
          o.tlEvents.push({ tlId: tl.id, evId: ev.id, title: evTitle(ev) });
        }
      };

      if (anchor) {
        mentioned.forEach(m => {
          if (m.entry.id !== anchor.id) pushTl(anchor, m.entry);
        });
      } else {
        let group = Array.from(mentioned.values());
        if (group.length > 8) group = group.filter(m => m.isExp);
        if (group.length >= 2 && group.length <= 8) {
          for (let i = 0; i < group.length; i++) {
            for (let j = i + 1; j < group.length; j++) {
              pushTl(group[i].entry, group[j].entry);
            }
          }
        }
      }
    });
  });

  /* Resolucion visual con precedencia: rel > explicit > timeline > auto */
  const edges = [];
  pairMap.forEach(o => {
    let kind = "auto";
    let stroke = "";
    let label = "";
    let labelIsTl = false;

    if (o.hasRel) {
      kind = "rel";
      stroke = o.relColors.size === 1 ? [...o.relColors][0] : "#c084fc";
      if (o.relLabels.length) {
        label = o.relLabels.slice(0, 3).join(" / ") + (o.relLabels.length > 3 ? ` +${o.relLabels.length - 3}` : "");
      }
    } else if (o.hasExplicit) {
      kind = "explicit";
      if (o.tlLabels.length) {
        label = o.tlLabels.slice(0, 2).join(" / ") + (o.tlLabels.length > 2 ? ` +${o.tlLabels.length - 2}` : "");
        labelIsTl = true;
      }
    } else if (o.tlLabels.length) {
      kind = "timeline";
      label = o.tlLabels.slice(0, 2).join(" / ") + (o.tlLabels.length > 2 ? ` +${o.tlLabels.length - 2}` : "");
      labelIsTl = true;
    } else {
      kind = "auto";
    }

    edges.push({
      key: o.key,
      a: o.a,
      b: o.b,
      kind,
      stroke,
      label,
      labelIsTl,
      hasRel: o.hasRel,
      hasExplicit: o.hasExplicit,
      hasAuto: o.hasAuto,
      tlCount: o.tlEvents.length
    });
  });

  return { nodes: db.entries, edges, idx };
}

/* Colocacion inicial estatica identica a la base de Claude */
function placeNetNodes(ns, es) {
  const need = ns.filter(e => typeof e.gx !== "number" || !Number.isFinite(e.gx) || typeof e.gy !== "number" || !Number.isFinite(e.gy));
  if (!need.length) return;
  need.forEach((e, i) => {
    const a = i * 2.4;
    const r = 60 + 14 * Math.sqrt(i) * 6;
    e.gx = Math.cos(a) * r;
    e.gy = Math.sin(a) * r;
  });
  for (let it = 0; it < 250; it++) {
    need.forEach(a => {
      if (a.pinned) return;
      let fx = -a.gx * 0.002;
      let fy = -a.gy * 0.002;
      ns.forEach(b => {
        if (b === a) return;
        const dx = a.gx - b.gx;
        const dy = a.gy - b.gy;
        const d = Math.hypot(dx, dy) || 1;
        if (d < 260) {
          const f = 2200 / (d * d);
          fx += (dx / d) * f;
          fy += (dy / d) * f;
        }
      });
      es.forEach(ed => {
        const o = ed.a === a ? ed.b : (ed.b === a ? ed.a : null);
        if (!o) return;
        const dx = o.gx - a.gx;
        const dy = o.gy - a.gy;
        const d = Math.hypot(dx, dy) || 1;
        const f = (d - 110) * 0.02;
        fx += (dx / d) * f;
        fy += (dy / d) * f;
      });
      a.gx += Math.max(-8, Math.min(8, fx * 3));
      a.gy += Math.max(-8, Math.min(8, fy * 3));
    });
  }
  scheduleSave();
}

const NET_MIN_ZOOM = 0.3;
const NET_MAX_ZOOM = 3;

function updateNetZoomUI() {
  const lbl = $("#net-zoom-reset");
  if (lbl) lbl.textContent = `${Math.round(netVt.k * 100)}%`;
  const outBtn = $("#net-out");
  const inBtn = $("#net-in");
  if (outBtn) outBtn.disabled = netVt.k <= NET_MIN_ZOOM + 0.001;
  if (inBtn) inBtn.disabled = netVt.k >= NET_MAX_ZOOM - 0.001;
}

function zoomNetAt(mx, my, factor, animate = false) {
  if (!G.svg) return;
  const nextK = Math.max(NET_MIN_ZOOM, Math.min(NET_MAX_ZOOM, netVt.k * factor));
  if (Math.abs(nextK - netVt.k) < 0.0005) return;
  const tx = mx - ((mx - netVt.x) / netVt.k) * nextK;
  const ty = my - ((my - netVt.y) / netVt.k) * nextK;
  if (animate) {
    animateNetVt(tx, ty, nextK, 160);
  } else {
    if (netCamRaf) { cancelAnimationFrame(netCamRaf); netCamRaf = 0; }
    netVt.x = tx;
    netVt.y = ty;
    netVt.k = nextK;
    netVtReady = true;
    updNet();
  }
}

function zoomNetCenter(factor) {
  if (!G.svg) return;
  const W = G.svg.clientWidth || 800;
  const H = G.svg.clientHeight || 540;
  const panelW = netSel && W > 780 ? 392 : 0;
  zoomNetAt((W - panelW) / 2, H / 2, factor, true);
}

function resetNetZoom() {
  if (!G.svg) return;
  const W = G.svg.clientWidth || 800;
  const H = G.svg.clientHeight || 540;
  const panelW = netSel && W > 780 ? 392 : 0;
  zoomNetAt((W - panelW) / 2, H / 2, 1 / netVt.k, true);
}

function updNet() {
  if (!G.svg || !G.vp) return;
  G.vp.setAttribute("transform", `translate(${netVt.x},${netVt.y}) scale(${netVt.k})`);
  G.svg.style.backgroundSize = `${24 * netVt.k}px ${24 * netVt.k}px`;
  G.svg.style.backgroundPosition = `${netVt.x}px ${netVt.y}px`;

  G.es.forEach((ed, i) => {
    const x1 = ed.a.gx;
    const y1 = ed.a.gy;
    const x2 = ed.b.gx;
    const y2 = ed.b.gy;
    const dx = x2 - x1;
    const dy = y2 - y1;
    const d = Math.hypot(dx, dy) || 1;
    const o = Math.max(0, 120 - d) * 0.45;
    const cx = (x1 + x2) / 2 - (dy / d) * o;
    const cy = (y1 + y2) / 2 + (dx / d) * o;
    G.L[i].setAttribute("d", `M${x1},${y1}Q${cx},${cy} ${x2},${y2}`);
    const t = G.TL[i];
    if (t) {
      t.setAttribute("x", (x1 + x2) / 4 + cx / 2);
      t.setAttribute("y", (y1 + y2) / 4 + cy / 2 - 7);
    }
  });

  G.N.forEach((g, i) => {
    const e = G.ns[i];
    if (e) g.setAttribute("transform", `translate(${e.gx},${e.gy})`);
  });
  updateNetZoomUI();
}

function applyNetSel() {
  if (!G.es || !G.N) return;
  const nb = new Set();
  G.es.forEach((ed, i) => {
    const on = Boolean(netSel && (ed.a.id === netSel || ed.b.id === netSel));
    G.ED[i].classList.toggle("hot", on);
    G.ED[i].classList.toggle("dim", Boolean(netSel && !on));
    if (on) { nb.add(ed.a.id); nb.add(ed.b.id); }
  });
  G.N.forEach((g, i) => {
    const id = G.ns[i].id;
    g.classList.toggle("sel", id === netSel);
    g.classList.toggle("dim", Boolean(netSel && id !== netSel && !nb.has(id)));
  });
}

function spawnNetRipple(entry, colorOverride = "") {
  if (!entry || !G.ripples || prefersReducedMotion()) return;
  const col = colorOverride || typeIconColor(entry);
  const g = document.createElementNS("http://www.w3.org/2000/svg", "g");
  g.setAttribute("transform", `translate(${entry.gx},${entry.gy})`);
  g.innerHTML =
    `<circle class="net-ripple" cx="0" cy="0" r="24" stroke="${esc(col)}"/>` +
    `<circle class="net-ripple soft" cx="0" cy="0" r="24" stroke="${esc(col)}"/>`;
  G.ripples.appendChild(g);
  setTimeout(() => g.remove(), 820);
}

function animateNetVt(tx, ty, tk, ms = 450) {
  if (netCamRaf) { cancelAnimationFrame(netCamRaf); netCamRaf = 0; }
  if (!G.svg) return;
  if (prefersReducedMotion()) {
    netVt.x = tx;
    netVt.y = ty;
    netVt.k = tk;
    netVtReady = true;
    updNet();
    return;
  }
  const sx = netVt.x;
  const sy = netVt.y;
  const sk = netVt.k;
  const t0 = performance.now();
  const frame = now => {
    if (tab !== "graph" || !G.svg) { netCamRaf = 0; return; }
    const raw = Math.min(1, (now - t0) / ms);
    const p = 1 - Math.pow(1 - raw, 3);
    netVt.x = sx + (tx - sx) * p;
    netVt.y = sy + (ty - sy) * p;
    netVt.k = sk + (tk - sk) * p;
    netVtReady = true;
    updNet();
    if (raw < 1) netCamRaf = requestAnimationFrame(frame);
    else netCamRaf = 0;
  };
  netCamRaf = requestAnimationFrame(frame);
}

function fitNetView(animate = false) {
  if (!G.svg || !G.ns || !G.ns.length) return;
  const W = G.svg.clientWidth || 800;
  const H = G.svg.clientHeight || 540;
  const panelOpen = Boolean(netSel && W > 780);
  const availW = Math.max(220, W - (panelOpen ? 392 : 0));

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  G.ns.forEach(e => {
    minX = Math.min(minX, e.gx - 56);
    maxX = Math.max(maxX, e.gx + 56);
    minY = Math.min(minY, e.gy - 56);
    maxY = Math.max(maxY, e.gy + 68);
  });
  const bw = Math.max(180, maxX - minX);
  const bh = Math.max(180, maxY - minY);
  const tk = Math.max(0.35, Math.min(1.25, Math.min((availW - 48) / bw, (H - 64) / bh)));
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const tx = availW / 2 - cx * tk;
  const ty = H / 2 - cy * tk;
  if (animate) animateNetVt(tx, ty, tk, 420);
  else {
    netVt.x = tx;
    netVt.y = ty;
    netVt.k = tk;
    netVtReady = true;
    updNet();
  }
}

function focusNetNode(id, doRipple = true) {
  const e = G.byIdMap ? G.byIdMap.get(id) : byId(id);
  if (!e || !G.svg) return;
  netSel = id;
  applyNetSel();
  showNetPanel();
  if (doRipple) spawnNetRipple(e);
  const W = G.svg.clientWidth || 800;
  const H = G.svg.clientHeight || 540;
  const panelW = W > 780 ? 392 : 0;
  const tk = Math.max(1.05, Math.min(1.65, netVt.k < 0.95 ? 1.18 : netVt.k));
  const tx = (W - panelW) / 2 - e.gx * tk;
  const ty = H / 2 - e.gy * tk;
  animateNetVt(tx, ty, tk, 460);
}

function selectNetNode(id, doRipple = false) {
  closeAutocomplete();
  netSel = id;
  applyNetSel();
  showNetPanel();
  if (doRipple && id) {
    const e = G.byIdMap ? G.byIdMap.get(id) : byId(id);
    if (e) spawnNetRipple(e);
  }
}

function toggleNetPin(id) {
  const e = G.byIdMap ? G.byIdMap.get(id) : byId(id);
  if (!e) return;
  e.pinned = !e.pinned;
  if (e.pinned && G.vel) {
    const v = G.vel.get(e);
    if (v) { v[0] = 0; v[1] = 0; }
  }
  const g = G.nodeElMap ? G.nodeElMap.get(e.id) : null;
  if (g) g.classList.toggle("pinned", e.pinned);
  spawnNetRipple(e, "#f0884f");
  const pinBtn = $("#np-pin");
  if (pinBtn && netSel === e.id) {
    pinBtn.classList.toggle("active", e.pinned);
    pinBtn.setAttribute("aria-pressed", e.pinned ? "true" : "false");
    pinBtn.title = e.pinned ? "Liberar nodo [clic derecho en el nodo]" : "Fijar nodo [clic derecho en el nodo]";
  }
  scheduleSave();
  showToast(e.pinned ? `«${e.name || "Nodo"}» fijado` : `«${e.name || "Nodo"}» liberado`);
}

function stepNet() {
  netRaf = 0;
  if (tab !== "graph" || !G.svg || !G.ns) return;
  const { ns, es, vel, deg, drag } = G;
  const REST = 120;
  const MIN = 70;
  const K = 0.02;
  const C = 0.05;
  const F = new Map(ns.map(e => [e, [0, 0]]));

  es.forEach(ed => {
    const a = ed.a;
    const b = ed.b;
    const dx = b.gx - a.gx;
    const dy = b.gy - a.gy;
    const d = Math.hypot(dx, dy) || 1;
    const ux = dx / d;
    const uy = dy / d;
    const va = vel.get(a);
    const vb = vel.get(b);
    const st = d - REST;
    const f = (st > 0 ? K * st : K * 0.12 * st) + C * ((vb[0] - va[0]) * ux + (vb[1] - va[1]) * uy);
    const fa = F.get(a);
    const fb = F.get(b);
    fa[0] += ux * f;
    fa[1] += uy * f;
    fb[0] -= ux * f;
    fb[1] -= uy * f;
  });

  for (let i = 0; i < ns.length; i++) {
    for (let j = i + 1; j < ns.length; j++) {
      const a = ns[i];
      const b = ns[j];
      const dx = b.gx - a.gx;
      const dy = b.gy - a.gy;
      const d = Math.hypot(dx, dy) || 1;
      if (d < MIN) {
        const f = (MIN - d) * 0.05;
        const fx = (dx / d) * f;
        const fy = (dy / d) * f;
        const fa = F.get(a);
        const fb = F.get(b);
        fa[0] -= fx;
        fa[1] -= fy;
        fb[0] += fx;
        fb[1] += fy;
      }
    }
  }

  let m = 0;
  ns.forEach(e => {
    const v = vel.get(e);
    if (e.pinned || (drag && drag.e === e)) {
      v[0] = 0;
      v[1] = 0;
      return;
    }
    const mass = 1 + 0.4 * (deg.get(e) || 0);
    const f = F.get(e);
    v[0] = (v[0] + f[0] / mass) * 0.93;
    v[1] = (v[1] + f[1] / mass) * 0.93;
    const sp = Math.hypot(v[0], v[1]);
    if (sp > 28) {
      v[0] *= 28 / sp;
      v[1] *= 28 / sp;
    }
    e.gx += v[0];
    e.gy += v[1];
    m += sp;
  });

  updNet();
  if (G.drag || m > 0.2) netRaf = requestAnimationFrame(stepNet);
  else scheduleSave();
}

function kickNet() {
  if (!netRaf && tab === "graph" && G.svg) {
    netRaf = requestAnimationFrame(stepNet);
  }
}

function updateNetStatsBar() {
  const st = $("#net-stats");
  if (!st || !G.ns || !G.es) return;
  st.textContent = `${G.ns.length} ficha${G.ns.length === 1 ? "" : "s"} · ${G.es.length} vínculo${G.es.length === 1 ? "" : "s"}`;
}

function rebuildNetEdgesLayer(edges) {
  if (!G.edgesG) return;
  G.edgesG.innerHTML = edges.map(ed => {
    const strokeAttr = ed.stroke ? ` style="stroke:${esc(ed.stroke)}"` : "";
    const lblHTML = ed.label
      ? `<text class="el${ed.labelIsTl ? " el-tl" : ""}">${esc(ed.label)}</text>`
      : "";
    return `<g class="ed src-${ed.kind}"><path${strokeAttr}/>${lblHTML}</g>`;
  }).join("");
  G.es = edges;
  G.ED = Array.from(G.edgesG.querySelectorAll(".ed"));
  G.L = G.ED.map(g => g.querySelector("path"));
  G.TL = G.ED.map(g => g.querySelector("text.el"));
  const deg = new Map(G.ns.map(e => [e, 0]));
  edges.forEach(ed => {
    deg.set(ed.a, (deg.get(ed.a) || 0) + 1);
    deg.set(ed.b, (deg.get(ed.b) || 0) + 1);
  });
  G.deg = deg;
  updateNetStatsBar();
}

function refreshNetEdgesOnly() {
  if (tab !== "graph" || !G.edgesG) return;
  const model = buildNetGraphModel();
  rebuildNetEdgesLayer(model.edges);
  updNet();
  applyNetSel();
  const selEntry = netSel ? G.byIdMap.get(netSel) : null;
  if (selEntry && !$("#panel")?.hidden) {
    renderNetPanelConnections(selEntry, model.idx);
  }
}

function scheduleNetEdgeRefresh() {
  clearTimeout(netEdgeTimer);
  netEdgeTimer = setTimeout(refreshNetEdgesOnly, 280);
}

function renderNetPanelConnections(entry, idx = buildLinkIndex()) {
  const relsBox = $("#np-rels-list");
  if (relsBox) {
    const direct = Array.isArray(entry.rels) ? entry.rels : [];
    const entryById = new Map(db.entries.map(x => [x.id, x]));
    if (!direct.length) {
      relsBox.innerHTML = `<div style="font-size:12px;color:var(--mute)">Sin relaciones directas en esta ficha.</div>`;
    } else {
      relsBox.innerHTML = direct.map((r, i) => {
        const target = entryById.get(r.to) || resolveTarget(r.to, idx);
        const targetLabel = target ? (target.name || "Sin nombre") : (r.to || "?");
        return `<div class="np-rel-item">
          <span class="np-rel-lbl">${esc(r.label || "vinculada con")} →</span>
          ${target
            ? `<button type="button" class="np-rel-link" data-np-jump="${esc(target.id)}" title="Enfocar nodo">${esc(targetLabel)}</button>`
            : `<span style="flex:1;color:var(--mute);font-size:12px">${esc(targetLabel)}</span>`}
          <button type="button" class="np-rel-del" data-np-rel-del="${i}" aria-label="Quitar relación">×</button>
        </div>`;
      }).join("");
      relsBox.querySelectorAll("[data-np-jump]").forEach(b => {
        b.onclick = () => focusNetNode(b.dataset.npJump);
      });
      relsBox.querySelectorAll("[data-np-rel-del]").forEach(b => {
        b.onclick = () => {
          entry.rels.splice(Number(b.dataset.npRelDel), 1);
          scheduleSave();
          refreshNetEdgesOnly();
          kickNet();
        };
      });
    }
  }

  const connsBox = $("#np-conns");
  if (!connsBox) return;

  const conns = computeConnectionsForEntry(entry, idx);
  const treeRels = collectEntryRelations(entry, idx).filter(r => r.source === "tree");
  const incomingDirect = collectEntryRelations(entry, idx).filter(r => r.source === "direct" && r.dir === "in");
  const tlHits = findTimelineEventsForEntry(entry.id, idx);

  const chipFor = (target, extra = "") =>
    `<button type="button" class="conn-chip" data-np-jump="${esc(target.id)}">
      <span class="ic" style="color:${esc(typeIconColor(target))}">${renderTypeIcon(target, 12)}</span>
      <span>${esc(target.name || "Sin nombre")}</span>
      ${extra ? `<span class="chip-tag">${esc(extra)}</span>` : ""}
    </button>`;

  const expSet = new Map();
  const autoSet = new Map();
  conns.outgoing.forEach(o => {
    if (o.explicit) expSet.set(o.entry.id, o.entry);
    else autoSet.set(o.entry.id, o.entry);
  });
  conns.backlinks.forEach(bl => {
    if (bl.explicit) expSet.set(bl.entry.id, bl.entry);
    else if (!expSet.has(bl.entry.id)) autoSet.set(bl.entry.id, bl.entry);
  });

  const groups = [];
  if (treeRels.length || incomingDirect.length) {
    const items = [...incomingDirect, ...treeRels];
    groups.push(`<div class="np-conn-grp">
      <div class="np-conn-lbl">Relaciones [árbol / entrantes]</div>
      <div class="conn-chips">${items.map(r => chipFor(r.target, r.label)).join("")}</div>
    </div>`);
  }
  if (expSet.size) {
    groups.push(`<div class="np-conn-grp">
      <div class="np-conn-lbl">Enlaces [[ ]]</div>
      <div class="conn-chips">${Array.from(expSet.values()).map(t => chipFor(t)).join("")}</div>
    </div>`);
  }
  if (autoSet.size) {
    groups.push(`<div class="np-conn-grp">
      <div class="np-conn-lbl">Menciones automáticas</div>
      <div class="conn-chips">${Array.from(autoSet.values()).map(t => chipFor(t)).join("")}</div>
    </div>`);
  }
  if (tlHits.length) {
    groups.push(`<div class="np-conn-grp">
      <div class="np-conn-lbl">Cronología</div>
      <div class="conn-chips">${tlHits.map(h => `
        <button type="button" class="conn-chip" data-np-tl="${esc(h.tl.id)}" data-np-ev="${esc(h.ev.id)}">
          <span class="ic" style="color:var(--amber)">${icon("Línea temporal", 12)}</span>
          <span>${esc(evTitle(h.ev))}</span>
          <span class="chip-tag">${esc(formatYearFull(h.ev.a))}</span>
        </button>`).join("")}</div>
    </div>`);
  }

  connsBox.innerHTML = groups.length
    ? groups.join("")
    : `<div style="font-size:12.5px;color:var(--mute)">Sin otras conexiones detectadas todavía.</div>`;

  connsBox.querySelectorAll("[data-np-jump]").forEach(b => {
    b.onclick = () => focusNetNode(b.dataset.npJump);
  });
  connsBox.querySelectorAll("[data-np-tl]").forEach(b => {
    b.onclick = () => jumpToTimelineEvent(b.dataset.npTl, b.dataset.npEv);
  });
}

function showNetPanel() {
  const P = $("#panel");
  if (!P) return;
  closeAutocomplete();
  const e = netSel ? (G.byIdMap ? G.byIdMap.get(netSel) : byId(netSel)) : null;
  if (!e) {
    P.hidden = true;
    P.innerHTML = "";
    return;
  }

  const tObj = getType(e);
  const col = tObj.iconColor || "#9aa3bd";
  const folderOptions =
    `<option value="">Raíz [sin carpeta]</option>` +
    db.folders.map(f => `<option value="${esc(f.id)}"${e.folder === f.id ? " selected" : ""}>${esc(f.name)}</option>`).join("");
  const relTargetOptions =
    `<option value="">Elegir ficha…</option>` +
    db.entries
      .filter(x => x.id !== e.id)
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "es"))
      .map(x => `<option value="${esc(x.id)}">${esc(x.name || "Sin nombre")}</option>`)
      .join("");

  P.hidden = false;
  P.innerHTML = `
    <div class="np-head">
      <span class="np-badge" id="np-badge" style="background:${esc(col)};color:${badgeFg(col)}">${renderTypeIcon(tObj, 15)}</span>
      <span class="np-title" id="np-title">${esc(e.name || "Sin nombre")}</span>
      <button type="button" class="ghost${e.pinned ? " active" : ""}" id="np-pin" aria-pressed="${e.pinned ? "true" : "false"}" title="${e.pinned ? "Liberar nodo [clic derecho en el nodo]" : "Fijar nodo [clic derecho en el nodo]"}">${icon("Pin", 14)}</button>
      <button type="button" class="ghost" id="np-close" aria-label="Cerrar panel">×</button>
    </div>
    <div class="np-body">
      <div class="row" style="margin-top:0;margin-bottom:8px">
        <button type="button" id="np-full" style="flex:1;padding:7px 12px;font-size:13px">Abrir ficha completa</button>
        <button type="button" class="danger" id="np-del" style="padding:7px 12px;font-size:13px">Eliminar</button>
      </div>

      <label for="np-name">Nombre</label>
      <input id="np-name" value="${esc(e.name || "")}" placeholder="Nombre de la ficha">

      <label>Tipo</label>
      <div class="np-types" id="np-types">
        ${getSortedTypes().map(t => `
          <button type="button" class="tp${t.id === e.typeId ? " on" : ""}" data-np-t="${esc(t.id)}">
            <span style="display:inline-flex;color:${t.id === e.typeId ? "#fff" : esc(t.iconColor)}">${renderTypeIcon(t, 13)}</span><span>${esc(t.label)}</span>
          </button>`).join("")}
      </div>

      <div class="grid-2">
        <div>
          <label for="np-year">Año</label>
          <input id="np-year" type="number" value="${e.year ?? ""}" placeholder="Opcional">
        </div>
        <div>
          <label for="np-folder">Carpeta</label>
          <select id="np-folder">${folderOptions}</select>
        </div>
      </div>

      <label for="np-aliases">Alias [separados por comas]</label>
      <input id="np-aliases" value="${esc(e.aliases || "")}" placeholder="Apodos, plurales…">
      <label class="field-check" style="margin-top:6px">
        <input id="np-auto" type="checkbox"${e.autoMention !== false ? " checked" : ""}>
        <span>Mención automática en otras fichas</span>
      </label>

      <label for="np-tags">Etiquetas</label>
      <input id="np-tags" value="${esc(e.tags || "")}" placeholder="Separadas por comas">

      <div class="lbl-row" style="margin:10px 0 4px">
        <label for="np-body">Descripción</label>
        <button type="button" class="ghost" id="np-ins-link" style="padding:3px 9px;font-size:11.5px">+ [[</button>
      </div>
      <textarea id="np-body" placeholder="Escribe [[ para enlazar fichas…">${esc(e.body || "")}</textarea>

      <div class="np-sec">
        <div class="np-sec-title">Relaciones explícitas</div>
        <div class="np-rels-list" id="np-rels-list"></div>
        <div class="np-rel-add">
          <select id="np-rel-to" aria-label="Ficha destino">${relTargetOptions}</select>
          <input id="np-rel-lbl" placeholder="aliado de, rival…">
          <button type="button" class="ghost" id="np-rel-add">+ Añadir</button>
        </div>
      </div>

      <div class="np-sec">
        <div class="np-sec-title">Conexiones en red</div>
        <div id="np-conns"></div>
      </div>
    </div>`;

  const syncPanelFields = (refreshEdges = false) => {
    e.name = $("#np-name").value;
    e.year = $("#np-year").value === "" ? "" : Number($("#np-year").value);
    const nextFolder = $("#np-folder").value;
    if (nextFolder !== e.folder) {
      e.folder = nextFolder;
      e.order = nextOrderIn(nextFolder);
    }
    e.aliases = $("#np-aliases").value;
    e.autoMention = $("#np-auto").checked;
    e.tags = $("#np-tags").value;
    e.body = $("#np-body").value;

    const titleEl = $("#np-title");
    if (titleEl) titleEl.textContent = e.name || "Sin nombre";
    const g = G.nodeElMap ? G.nodeElMap.get(e.id) : null;
    if (g) setNetNodeLabel(g, e.name);
    scheduleSave();
    renderList();
    if (refreshEdges) scheduleNetEdgeRefresh();
  };

  $("#np-name").oninput = () => syncPanelFields(true);
  $("#np-year").oninput = () => syncPanelFields(false);
  $("#np-folder").onchange = () => syncPanelFields(false);
  $("#np-aliases").oninput = () => syncPanelFields(true);
  $("#np-auto").onchange = () => syncPanelFields(true);
  $("#np-tags").oninput = () => syncPanelFields(false);

  const bodyEl = $("#np-body");
  bodyEl.addEventListener("input", () => {
    syncPanelFields(true);
    updateAutocomplete(bodyEl, e.id);
  });
  bodyEl.addEventListener("click", () => updateAutocomplete(bodyEl, e.id));
  bodyEl.addEventListener("scroll", () => { if (acState.open) renderAutocomplete(); });
  bodyEl.addEventListener("blur", () => {
    setTimeout(() => { if (document.activeElement !== bodyEl) closeAutocomplete(); }, 120);
  });
  bodyEl.addEventListener("keydown", ev => {
    if (!acState.open) return;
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

  $("#np-ins-link").onclick = () => {
    const start = bodyEl.selectionStart;
    const end = bodyEl.selectionEnd;
    const sel = bodyEl.value.slice(start, end);
    const val = bodyEl.value;
    if (sel) {
      bodyEl.value = val.slice(0, start) + `[[${sel}]]` + val.slice(end);
      bodyEl.selectionStart = bodyEl.selectionEnd = start + sel.length + 4;
    } else {
      bodyEl.value = val.slice(0, start) + "[[" + val.slice(end);
      bodyEl.selectionStart = bodyEl.selectionEnd = start + 2;
    }
    bodyEl.focus();
    bodyEl.dispatchEvent(new Event("input", { bubbles: true }));
    if (!sel) updateAutocomplete(bodyEl, e.id);
  };

  P.querySelectorAll("[data-np-t]").forEach(btn => {
    btn.onclick = () => {
      const nextT = getType(btn.dataset.npT);
      e.typeId = nextT.id;
      e.type = nextT.label;
      P.querySelectorAll("[data-np-t]").forEach(b => {
        const active = b === btn;
        b.classList.toggle("on", active);
        const icSpan = b.querySelector("span");
        if (icSpan) icSpan.style.color = active ? "#fff" : getType(b.dataset.npT).iconColor;
      });
      const badge = $("#np-badge");
      if (badge) {
        badge.style.background = nextT.iconColor;
        badge.style.color = badgeFg(nextT.iconColor);
        badge.innerHTML = renderTypeIcon(nextT, 15);
      }
      const g = G.nodeElMap ? G.nodeElMap.get(e.id) : null;
      if (g) setNetNodeVisual(g, e);
      scheduleSave();
      renderList();
    };
  });

  $("#np-pin").onclick = () => toggleNetPin(e.id);
  $("#np-close").onclick = () => selectNetNode(null, false);
  $("#np-full").onclick = () => openEntry(e.id, false, true);
  $("#np-del").onclick = () => confirmDeleteEntry(e.id);

  $("#np-rel-add").onclick = () => {
    const toId = $("#np-rel-to").value;
    const lbl = $("#np-rel-lbl").value.trim() || "vinculada con";
    if (!toId) { $("#np-rel-to").focus(); return; }
    if (!Array.isArray(e.rels)) e.rels = [];
    e.rels.push({ to: toId, label: lbl });
    $("#np-rel-lbl").value = "";
    $("#np-rel-to").value = "";
    scheduleSave();
    refreshNetEdgesOnly();
    kickNet();
    showToast("Relación añadida");
  };

  renderNetPanelConnections(e);
}

function bindNetCanvas(svg) {
  svg.onpointerdown = ev => {
    if (ev.button === 2) return;
    if (ev.button !== 0 && ev.button !== 1) return;
    if (netCamRaf) { cancelAnimationFrame(netCamRaf); netCamRaf = 0; }
    const ac = $("#net-ac");
    if (ac) ac.hidden = true;
    const g = ev.target.closest(".n");
    const entry = g && ev.button === 0 ? G.byIdMap.get(g.dataset.id) : null;
    svg.setPointerCapture(ev.pointerId);
    G.drag = {
      e: entry || null,
      x: ev.clientX,
      y: ev.clientY,
      sx: ev.clientX,
      sy: ev.clientY,
      moved: false
    };
  };

  svg.onpointermove = ev => {
    const d = G.drag;
    if (!d) return;
    const dx = ev.clientX - d.x;
    const dy = ev.clientY - d.y;
    d.x = ev.clientX;
    d.y = ev.clientY;
    if (!d.moved && Math.hypot(ev.clientX - d.sx, ev.clientY - d.sy) < 4) return;
    d.moved = true;
    if (d.e) {
      svg.classList.add("dragging-node");
      d.e.gx += dx / netVt.k;
      d.e.gy += dy / netVt.k;
      updNet();
      kickNet();
    } else {
      svg.classList.add("panning");
      netVt.x += dx;
      netVt.y += dy;
      netVtReady = true;
      updNet();
    }
  };

  const endDrag = () => {
    const d = G.drag;
    G.drag = null;
    svg.classList.remove("panning", "dragging-node");
    if (!d) return;
    if (d.moved) {
      scheduleSave();
      kickNet();
    } else if (d.e) {
      selectNetNode(d.e.id, true);
    } else {
      selectNetNode(null, false);
    }
  };

  svg.onpointerup = endDrag;
  svg.onpointercancel = endDrag;

  svg.addEventListener("contextmenu", ev => {
    const g = ev.target.closest(".n");
    if (!g) return;
    ev.preventDefault();
    toggleNetPin(g.dataset.id);
  });

  svg.onwheel = ev => {
    ev.preventDefault();
    const r = svg.getBoundingClientRect();
    zoomNetAt(ev.clientX - r.left, ev.clientY - r.top, ev.deltaY < 0 ? 1.1 : 0.9, false);
  };
}

function bindNetSearch() {
  const inp = $("#net-q");
  const list = $("#net-ac");
  if (!inp || !list) return;

  const renderAc = () => {
    const qFold = normFold(inp.value.trim());
    const scored = [];
    db.entries.forEach(e => {
      const nm = e.name || "";
      const nmFold = normFold(nm);
      const tLbl = typeLabel(e);
      const alFold = normFold(e.aliases || "");
      let score = -1;
      if (!qFold) score = 0;
      else if (nmFold.startsWith(qFold)) score = 3;
      else if (nmFold.includes(qFold)) score = 2;
      else if (alFold.includes(qFold) || normFold(tLbl).includes(qFold)) score = 1;
      if (score >= 0) scored.push({ e, score });
    });
    scored.sort((a, b) => b.score - a.score || (a.e.name || "").localeCompare(b.e.name || "", "es"));
    netAcItems = scored.slice(0, 10).map(x => x.e);
    if (netAcIdx >= netAcItems.length) netAcIdx = 0;

    if (!netAcItems.length) {
      list.innerHTML = `<li class="net-ac-empty">Sin fichas coincidentes</li>`;
    } else {
      list.innerHTML = netAcItems.map((e, i) => {
        const tObj = getType(e);
        const col = tObj.iconColor || "#9aa3bd";
        return `<li class="net-ac-item${i === netAcIdx ? " on" : ""}" role="option" data-net-ac="${i}">
          <span class="net-ac-ic" style="background:${esc(col)};color:${badgeFg(col)}">${renderTypeIcon(tObj, 12)}</span>
          <div class="net-ac-main">
            <div class="net-ac-nm">${esc(e.name || "Sin nombre")}</div>
            <div class="net-ac-sub">${esc(tObj.label)}${e.aliases ? ` · ${esc(e.aliases)}` : ""}</div>
          </div>
          ${e.pinned ? `<span class="net-ac-pin" title="Nodo fijado">fijado</span>` : ""}
        </li>`;
      }).join("");
    }
    list.hidden = false;
  };

  const pick = index => {
    const target = netAcItems[index];
    if (!target) return;
    inp.value = target.name || "";
    list.hidden = true;
    inp.blur();
    focusNetNode(target.id, true);
  };

  inp.onfocus = renderAc;
  inp.oninput = () => { netAcIdx = 0; renderAc(); };
  inp.onkeydown = ev => {
    if (list.hidden && (ev.key === "ArrowDown" || ev.key === "Enter")) {
      renderAc();
    }
    if (ev.key === "ArrowDown") {
      ev.preventDefault();
      if (netAcItems.length) { netAcIdx = (netAcIdx + 1) % netAcItems.length; renderAc(); }
    } else if (ev.key === "ArrowUp") {
      ev.preventDefault();
      if (netAcItems.length) { netAcIdx = (netAcIdx - 1 + netAcItems.length) % netAcItems.length; renderAc(); }
    } else if (ev.key === "Enter") {
      if (netAcItems.length) { ev.preventDefault(); pick(netAcIdx); }
    } else if (ev.key === "Escape") {
      list.hidden = true;
      inp.blur();
    }
  };
  inp.onblur = () => setTimeout(() => { list.hidden = true; }, 140);

  list.addEventListener("mousedown", ev => {
    const li = ev.target.closest("[data-net-ac]");
    if (!li) return;
    ev.preventDefault();
    pick(Number(li.dataset.netAc));
  });
}

function renderGraphView(v) {
  stopNetLoops();

  if (!db.entries.length) {
    netSel = null;
    netVtReady = false;
    G = {};
    v.innerHTML = `
      <div class="stub-card">
        <h3>Grafo</h3>
        <p>Todavía no hay fichas en tu archivo. Crea fichas y enlázalas con <strong>[[Nombre]]</strong>, menciones automáticas, relaciones explícitas o eventos de cronología para ver aquí la red interactiva.</p>
        <div class="row" style="margin-top:16px">
          <button type="button" id="net-empty-new">+ Crear primera ficha</button>
        </div>
      </div>`;
    $("#net-empty-new").onclick = () => createEntry("");
    return;
  }

  const model = buildNetGraphModel();
  placeNetNodes(model.nodes, model.edges);

  v.innerHTML = `
    <div class="net-shell">
      <div class="net-bar">
        <div class="net-search">
          <input id="net-q" type="search" placeholder="Buscar y enfocar nodo…" autocomplete="off" aria-label="Buscar y enfocar ficha en el grafo">
          <ul id="net-ac" class="net-ac" role="listbox" hidden></ul>
        </div>
        <span class="net-spacer"></span>
        <span id="net-stats" class="net-stats"></span>
        <div class="net-zoom" role="group" aria-label="Controles de zoom">
          <button type="button" id="net-out" title="Alejar" aria-label="Alejar">−</button>
          <button type="button" id="net-zoom-reset" title="Restablecer zoom al 100%" aria-label="Restablecer zoom al 100%">100%</button>
          <button type="button" id="net-in" title="Acercar" aria-label="Acercar">+</button>
        </div>
        <button type="button" class="ghost" id="net-fit" title="Encuadrar todo el grafo">Ajustar</button>
        <span class="net-sep"></span>
        <button type="button" class="ghost" id="net-rl" title="Liberar todos los pines y recalcular la distribución del grafo">Reorganizar</button>
      </div>
      <div class="net-wrap" id="net-wrap">
        <svg id="net" role="img" aria-label="Grafo interactivo de fichas y relaciones">
          <g id="vp">
            <g id="net-edges"></g>
            <g id="net-ripples"></g>
            <g id="net-nodes"></g>
          </g>
        </svg>
        <div class="net-legend" aria-label="Leyenda de tipos de conexión">
          <span><i class="nl-sw rel"></i>Relación</span>
          <span><i class="nl-sw exp"></i>[[Enlace]]</span>
          <span><i class="nl-sw tl"></i>Cronología</span>
          <span><i class="nl-sw auto"></i>Mención auto</span>
        </div>
        <aside id="panel" hidden aria-label="Panel de edición del nodo"></aside>
      </div>
      <div class="net-help">
        <span>Arrastra un círculo para tirar de las cuerdas · Clic para editar y ver conexiones · Clic derecho para fijar o liberar</span>
        <span>Rueda o botones −/+: zoom · Arrastra el fondo: desplazar · Reorganizar libera todos los pines</span>
      </div>
    </div>`;

  const svg = $("#net");
  const vp = $("#vp");
  const edgesG = $("#net-edges");
  const ripplesG = $("#net-ripples");
  const nodesG = $("#net-nodes");

  nodesG.innerHTML = model.nodes.map(netNodeHTML).join("");
  const nodeEls = Array.from(nodesG.querySelectorAll(".n"));

  G = {
    ns: model.nodes,
    es: [],
    svg,
    vp,
    edgesG,
    ripples: ripplesG,
    nodesG,
    N: nodeEls,
    ED: [],
    L: [],
    TL: [],
    byIdMap: new Map(model.nodes.map(e => [e.id, e])),
    nodeElMap: new Map(nodeEls.map((el, i) => [model.nodes[i].id, el])),
    vel: new Map(model.nodes.map(e => [e, [0, 0]])),
    deg: new Map(),
    drag: null
  };

  rebuildNetEdgesLayer(model.edges);

  if (!G.byIdMap.has(netSel)) netSel = null;
  if (!netVtReady) fitNetView(false);
  else updNet();
  applyNetSel();
  showNetPanel();
  bindNetCanvas(svg);
  bindNetSearch();

  $("#net-out").onclick = () => zoomNetCenter(0.8);
  $("#net-in").onclick = () => zoomNetCenter(1.25);
  $("#net-zoom-reset").onclick = () => resetNetZoom();
  $("#net-fit").onclick = () => fitNetView(true);
  updateNetZoomUI();

  $("#net-rl").onclick = () => {
    stopNetLoops();
    db.entries.forEach(e => {
      e.pinned = false;
      delete e.gx;
      delete e.gy;
    });
    const freshModel = buildNetGraphModel();
    placeNetNodes(freshModel.nodes, freshModel.edges);
    G.ns = freshModel.nodes;
    G.byIdMap = new Map(freshModel.nodes.map(e => [e.id, e]));
    G.vel = new Map(freshModel.nodes.map(e => [e, [0, 0]]));
    G.N.forEach(el => el.classList.remove("pinned"));
    rebuildNetEdgesLayer(freshModel.edges);
    applyNetSel();
    const pinBtn = $("#np-pin");
    if (pinBtn) {
      pinBtn.classList.remove("active");
      pinBtn.setAttribute("aria-pressed", "false");
      pinBtn.title = "Fijar nodo [clic derecho en el nodo]";
    }
    fitNetView(true);
    scheduleSave(true);
    showToast("Grafo reorganizado [pines liberados]");
  };

  if ("ResizeObserver" in window) {
    netResizeObs = new ResizeObserver(() => {
      if (tab === "graph" && $("#net")) updNet();
    });
    netResizeObs.observe($("#net-wrap"));
  }
}

