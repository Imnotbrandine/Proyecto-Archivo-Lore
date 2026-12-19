/* =====================================================================
   8B. FASE 3: CRONOLOGIA INTERACTIVA CON ZOOM, ARRASTRE, POPOVER Y WIKI
   ===================================================================== */
function trimDec(val, dec) {
  return val.toFixed(dec).replace(/\.0+$/, "").replace(/(\.\d*?)0+$/, "$1").replace(".", ",");
}

function formatYearFull(y) {
  const n = Math.round(Number(y) || 0);
  if (Math.abs(n) < 10000) return String(n);
  return n.toLocaleString("es-ES");
}

function formatYearTick(y, step) {
  const ay = Math.abs(y);
  if (ay === 0 || (step > 0 && ay < step * 1e-6)) return "0";
  if (ay < 1e4) return String(Math.round(y));
  if (ay < 1e5 && step < 1e3) return Math.round(y).toLocaleString("es-ES");
  const units = [
    { scale: 1e12, suf: " bill." },
    { scale: 1e9,  suf: " mil M" },
    { scale: 1e6,  suf: " M" },
    { scale: 1e3,  suf: "k" }
  ];
  for (const u of units) {
    if (ay >= u.scale) {
      const dec = step >= u.scale ? 0 : (step >= u.scale / 10 ? 1 : 2);
      return trimDec(y / u.scale, dec) + u.suf;
    }
  }
  return Math.round(y).toLocaleString("es-ES");
}

function formatDuration(diff) {
  const d = Math.max(0, Math.round(Number(diff) || 0));
  if (d === 1) return "1 año";
  if (d < 1e4) return `${d} años`;
  if (d < 1e6) return `${d.toLocaleString("es-ES")} años`;
  if (d < 1e9) return `${trimDec(d / 1e6, 2)} M años`;
  if (d < 1e12) return `${trimDec(d / 1e9, 2)} mil M años`;
  return `${trimDec(d / 1e12, 2)} bill. años`;
}

function shortStr(t, n) {
  const s = String(t || "");
  return s.length > n ? s.slice(0, Math.max(1, n - 1)) + "…" : s;
}

function evTitle(ev) {
  return (ev.title || "").trim() || "Sin título";
}

function evColor(ev, idx = 0) {
  if (ev.color && isValidHex(ev.color)) return ev.color;
  const linked = ev.card ? byId(ev.card) : null;
  if (linked) return typeIconColor(linked);
  return ev.t === "m" ? TL_PAL[idx % TL_PAL.length] : "#ebe9f7";
}

function evIsOutOfRange(ev, T) {
  return ev.t === "m" ? (ev.b < T.from || ev.a > T.to) : (ev.a < T.from || ev.a > T.to);
}

function findTimelineEventsForEntry(entryId, idx = buildLinkIndex()) {
  const hits = [];
  db.timelines.forEach(tl => {
    tl.events.forEach(ev => {
      if (ev.card === entryId) {
        hits.push({ tl, ev, reason: "card" });
      } else if (ev.desc) {
        const toks = tokenizeBody(ev.desc, null, idx, true);
        if (toks.some(t => (t.kind === "explicit" || t.kind === "auto") && t.target.id === entryId)) {
          hits.push({ tl, ev, reason: "mention" });
        }
      }
    });
  });
  hits.sort((a, b) => a.ev.a - b.ev.a || (a.ev.title || "").localeCompare(b.ev.title || "", "es"));
  return hits;
}

function ensureTlUndoScope(T) {
  if (tlUndoForId !== T.id) {
    tlUndo = [];
    tlUndoForId = T.id;
  }
}

function snapTl(T) {
  return JSON.stringify({ from: T.from, to: T.to, events: T.events });
}

function pushTlUndo(T, snap = snapTl(T)) {
  ensureTlUndoScope(T);
  if (tlUndo.length && tlUndo[tlUndo.length - 1] === snap) return;
  tlUndo.push(snap);
  if (tlUndo.length > MAX_TL_UNDO) tlUndo.shift();
  updateTlUndoBtn();
}

function updateTlUndoBtn() {
  const btn = $("#tl-undo");
  if (!btn) return;
  btn.disabled = !tlUndo.length;
  btn.textContent = tlUndo.length ? `↶ Deshacer [${tlUndo.length}]` : "↶ Deshacer";
}

function performTlUndo() {
  const T = tlById(curTl);
  if (!T || !tlUndo.length) {
    showToast("Nada que deshacer");
    return;
  }
  ensureTlUndoScope(T);
  const prev = tlUndo.pop();
  try {
    const parsed = JSON.parse(prev);
    T.from = Number.isFinite(Number(parsed.from)) ? Math.round(Number(parsed.from)) : T.from;
    T.to = Number.isFinite(Number(parsed.to)) ? Math.round(Number(parsed.to)) : T.to;
    if (T.to <= T.from) T.to = T.from + 1;
    T.events = Array.isArray(parsed.events) ? parsed.events : T.events;
  } catch (err) {
    return;
  }
  if (tlPopId && !T.events.some(x => x.id === tlPopId)) tlPopId = null;
  const fInp = $("#tl-from");
  const tInp = $("#tl-to");
  if (fInp) fInp.value = T.from;
  if (tInp) tInp.value = T.to;
  clampTlTv(T);
  scheduleSave();
  updateTlUndoBtn();
  renderTlListCount();
  if (tlListOpen) renderTlDrawer();
  if (tlPopId) openTlPop(tlPopId, false);
  else closeTlPop(false);
  tlRender();
  showToast("Acción deshecha");
}

function fitTlTv(T) {
  const span = Math.max(1, T.to - T.from);
  const pad = span * 0.05;
  tlTv = { x0: T.from - pad, x1: T.to + pad };
}

function clampTlTv(T) {
  if (!tlTv) { fitTlTv(T); return; }
  const span = Math.max(1, T.to - T.from);
  const pad = span * 0.05;
  const lo = T.from - pad;
  const hi = T.to + pad;
  const full = Math.max(1, hi - lo);
  const minSpan = Math.min(full, Math.max(1, full / 5000));
  const curSpan = Math.min(full, Math.max(minSpan, tlTv.x1 - tlTv.x0));
  const mid = (tlTv.x0 + tlTv.x1) / 2;
  tlTv.x0 = mid - curSpan / 2;
  tlTv.x1 = mid + curSpan / 2;
  if (tlTv.x0 < lo) {
    tlTv.x1 = Math.min(hi, tlTv.x1 + (lo - tlTv.x0));
    tlTv.x0 = lo;
  }
  if (tlTv.x1 > hi) {
    tlTv.x0 = Math.max(lo, tlTv.x0 - (tlTv.x1 - hi));
    tlTv.x1 = hi;
  }
}

function tlZoomAt(T, centerYear, factor) {
  if (!tlTv) fitTlTv(T);
  tlTv.x0 = centerYear - (centerYear - tlTv.x0) * factor;
  tlTv.x1 = centerYear + (tlTv.x1 - centerYear) * factor;
  clampTlTv(T);
  tlRender();
}

function centerOnEvent(T, ev) {
  const baseSpan = Math.max(1, T.to - T.from);
  if (ev.t === "m") {
    const evSpan = Math.max(1, ev.b - ev.a);
    const viewSpan = Math.min(baseSpan * 1.1, Math.max(evSpan * 2.2, baseSpan * 0.12, 4));
    const mid = (ev.a + ev.b) / 2;
    tlTv = { x0: mid - viewSpan / 2, x1: mid + viewSpan / 2 };
  } else {
    const curSpan = tlTv ? Math.max(2, tlTv.x1 - tlTv.x0) : baseSpan * 0.35;
    const viewSpan = Math.min(baseSpan * 1.1, curSpan);
    tlTv = { x0: ev.a - viewSpan / 2, x1: ev.a + viewSpan / 2 };
  }
  clampTlTv(T);
}

function jumpToTimelineEvent(tlId, eventId) {
  const T = tlById(tlId);
  if (!T) return;
  const ev = T.events.find(x => x.id === eventId);
  if (curTl !== T.id) {
    curTl = T.id;
    tlTv = null;
    ensureTlUndoScope(T);
  }
  if (ev) {
    if (evIsOutOfRange(ev, T)) {
      T.from = Math.min(T.from, ev.a);
      T.to = Math.max(T.to, ev.b);
      scheduleSave();
    }
    centerOnEvent(T, ev);
    tlPopId = ev.id;
  }
  if (tab === "timeline") {
    renderTimelineView($("#view"));
  } else {
    go("timeline");
  }
}

function renderTlListCount() {
  const T = tlById(curTl);
  const btn = $("#tl-list-btn");
  if (!T || !btn) return;
  btn.textContent = `Lista [${T.events.length}]`;
}

function positionTlPop(evObj) {
  const P = $("#tl-pop");
  if (!P || !evObj || !TL.W) return;
  const popW = Math.min(340, Math.max(240, TL.W - 24));
  const anchorX = evObj.t === "m" ? TL.X((evObj.a + evObj.b) / 2) : TL.X(evObj.a);
  if (TL.W < 640) {
    P.style.left = "12px";
    P.style.right = "auto";
    return;
  }
  const drawerOffset = tlListOpen ? 320 : 12;
  if (anchorX > TL.W / 2) {
    P.style.left = "12px";
    P.style.right = "auto";
  } else {
    const rightSpace = TL.W - drawerOffset;
    if (rightSpace >= popW + 24) {
      P.style.left = Math.max(12, rightSpace - popW) + "px";
      P.style.right = "auto";
    } else {
      P.style.left = "12px";
      P.style.right = "auto";
    }
  }
}

function renderTlPopWikiChips(ev, container) {
  if (!container) return;
  const desc = ev.desc || "";
  if (!desc.trim()) {
    container.innerHTML = "";
    return;
  }
  const idx = buildLinkIndex();
  const toks = tokenizeBody(desc, null, idx, true);
  const seen = new Map();
  const broken = new Map();
  toks.forEach(tok => {
    if (tok.kind === "explicit" || tok.kind === "auto") {
      if (!seen.has(tok.target.id)) seen.set(tok.target.id, tok);
    } else if (tok.kind === "broken") {
      const k = normKey(tok.targetName);
      if (!broken.has(k)) broken.set(k, tok.targetName);
    }
  });
  const chips = [];
  seen.forEach(tok => {
    chips.push(`<button type="button" class="conn-chip" data-tl-open-entry="${esc(tok.target.id)}"><span class="ic" style="color:${esc(typeIconColor(tok.target))}">${renderTypeIcon(tok.target, 12)}</span><span>${esc(tok.target.name || "Sin nombre")}</span></button>`);
  });
  broken.forEach(nm => {
    chips.push(`<button type="button" class="conn-chip broken" data-tl-create-entry="${esc(nm)}"><span>+ ${esc(nm)}</span></button>`);
  });
  container.innerHTML = chips.join("");
  container.querySelectorAll("[data-tl-open-entry]").forEach(btn => {
    btn.onclick = () => {
      closeTlPop(false);
      openEntry(btn.dataset.tlOpenEntry, false, true);
    };
  });
  container.querySelectorAll("[data-tl-create-entry]").forEach(btn => {
    btn.onclick = () => openCreateMissingModal(btn.dataset.tlCreateEntry);
  });
}

function showTlHoverTip(evObj, anchorRect) {
  if (!wikiTipEl || tlDrag) return;
  const T = tlById(curTl);
  const idx = T ? T.events.indexOf(evObj) : 0;
  const col = evColor(evObj, Math.max(0, idx));
  const linked = evObj.card ? byId(evObj.card) : null;
  const meta = evObj.t === "m"
    ? `${formatYearFull(evObj.a)} → ${formatYearFull(evObj.b)} · ${formatDuration(evObj.b - evObj.a)}`
    : `Año ${formatYearFull(evObj.a)}`;
  const preview = cleanWikiText(evObj.desc || "").trim().replace(/\s+/g, " ");
  wikiTipEl.className = "wiki-tip";
  wikiTipEl.innerHTML = `
    <div class="wiki-tip-top">
      <span class="wiki-tip-badge" style="background:${esc(col)};color:${badgeFg(col)}">${linked ? renderTypeIcon(linked, 13) : icon("Evento", 13)}</span>
      <span class="wiki-tip-title">${esc(evTitle(evObj))}</span>
    </div>
    <div class="wiki-tip-meta">${esc(meta)}${linked ? ` · ficha: ${esc(linked.name || "Sin nombre")}` : ""}</div>
    ${preview ? `<div class="wiki-tip-body">${esc(preview.slice(0, 150))}${preview.length > 150 ? "…" : ""}</div>` : ""}
    <div class="wiki-tip-foot"><span>${evObj.t === "m" ? "Periodo · arrastra o redimensiona" : "Evento · arrastra para mover"}</span><span>Clic para editar</span></div>`;
  wikiTipEl.setAttribute("aria-hidden", "false");
  wikiTipEl.classList.add("show");
  positionFloat(wikiTipEl, anchorRect);
}

function renderTlDrawer() {
  const drawer = $("#tl-drawer");
  const T = tlById(curTl);
  if (!drawer || !T) return;
  drawer.hidden = !tlListOpen;
  const btn = $("#tl-list-btn");
  if (btn) btn.classList.toggle("active", tlListOpen);
  if (!tlListOpen) return;

  const qFold = normFold(tlListQuery);
  const filtered = [...T.events]
    .filter(ev => {
      if (tlListKind !== "all" && ev.t !== tlListKind) return false;
      if (!qFold) return true;
      const linked = ev.card ? byId(ev.card) : null;
      return normFold(`${ev.title} ${ev.desc} ${linked ? linked.name : ""}`).includes(qFold);
    })
    .sort((a, b) => a.a - b.a || a.b - b.b || evTitle(a).localeCompare(evTitle(b), "es"));

  const rowsHTML = filtered.length
    ? filtered.map(ev => {
        const col = evColor(ev, T.events.indexOf(ev));
        const oob = evIsOutOfRange(ev, T);
        const spanTxt = ev.t === "m"
          ? `${formatYearFull(ev.a)} – ${formatYearFull(ev.b)}`
          : formatYearFull(ev.a);
        return `<button type="button" class="tl-ev-row${ev.id === tlPopId ? " sel" : ""}" data-dl-id="${esc(ev.id)}">
          <div class="tl-ev-top">
            <span class="tl-ev-dot${ev.t === "m" ? " bar" : ""}" style="background:${esc(col)}"></span>
            <span class="tl-ev-title">${esc(evTitle(ev))}</span>
          </div>
          <div class="tl-ev-meta">
            <span>${esc(spanTxt)}</span>
            ${oob ? '<span class="tl-oob">fuera de rango</span>' : (ev.card && byId(ev.card) ? "<span>ficha vinculada</span>" : "")}
          </div>
        </button>`;
      }).join("")
    : `<div class="conn-empty">${T.events.length ? "Sin coincidencias." : "No hay eventos todavía."}</div>`;

  drawer.innerHTML = `
    <div class="tl-drawer-head">
      <h4>Eventos [${T.events.length}]</h4>
      <button type="button" class="ghost" id="tl-dr-close" style="padding:4px 9px;font-size:13px" aria-label="Cerrar lista">×</button>
    </div>
    <input id="tl-dr-q" type="search" value="${esc(tlListQuery)}" placeholder="Filtrar eventos…" style="padding:6px 10px;font-size:13px">
    <div class="tl-kind-toggle" style="margin-top:0">
      <button type="button" class="${tlListKind === "all" ? "on" : ""}" data-dk="all">Todos</button>
      <button type="button" class="${tlListKind === "p" ? "on" : ""}" data-dk="p">Precisos</button>
      <button type="button" class="${tlListKind === "m" ? "on" : ""}" data-dk="m">Periodos</button>
    </div>
    <div class="tl-drawer-list">${rowsHTML}</div>`;

  drawer.querySelector("#tl-dr-close").onclick = () => {
    tlListOpen = false;
    renderTlDrawer();
    if (tlPopId) positionTlPop(T.events.find(x => x.id === tlPopId));
  };
  const qInp = drawer.querySelector("#tl-dr-q");
  qInp.oninput = () => {
    tlListQuery = qInp.value;
    const caret = qInp.selectionStart;
    renderTlDrawer();
    const nextQ = drawer.querySelector("#tl-dr-q");
    if (nextQ) { nextQ.focus(); nextQ.setSelectionRange(caret, caret); }
  };
  drawer.querySelectorAll("[data-dk]").forEach(b => {
    b.onclick = () => { tlListKind = b.dataset.dk; renderTlDrawer(); };
  });
  drawer.querySelectorAll("[data-dl-id]").forEach(row => {
    row.onclick = () => {
      const ev = T.events.find(x => x.id === row.dataset.dlId);
      if (!ev) return;
      if (evIsOutOfRange(ev, T)) {
        if (confirm(`«${evTitle(ev)}» está fuera del rango [${formatYearFull(T.from)} – ${formatYearFull(T.to)}]. ¿Ampliar el rango para mostrarlo?`)) {
          pushTlUndo(T);
          T.from = Math.min(T.from, ev.a);
          T.to = Math.max(T.to, ev.b);
          const fInp = $("#tl-from");
          const tInp = $("#tl-to");
          if (fInp) fInp.value = T.from;
          if (tInp) tInp.value = T.to;
          scheduleSave();
        } else {
          return;
        }
      }
      centerOnEvent(T, ev);
      openTlPop(ev.id, false);
    };
  });
}

function tlRender() {
  const T = tlById(curTl);
  const svg = $("#tline");
  if (!T || !svg) return;
  if (!tlTv) fitTlTv(T);
  clampTlTv(T);

  const W = svg.clientWidth;
  const H = svg.clientHeight;
  if (!W || !H) return;

  const ay = Math.round(H * 0.56);
  const P = Math.min(48, Math.max(26, Math.round(W * 0.04)));
  const span = Math.max(1e-6, tlTv.x1 - tlTv.x0);
  const innerW = Math.max(1, W - 2 * P);
  const X = y => P + ((y - tlTv.x0) / span) * innerW;
  const Y = x => tlTv.x0 + ((x - P) / innerW) * span;
  TL = { T, W, H, ay, P, X, Y };

  /* Calculo adaptativo de marcas en el eje */
  const rawStep = Math.max(1, span / Math.max(5, Math.floor(innerW / 108)));
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep)));
  const step = [1, 2, 2.5, 5, 10].map(m => m * mag).find(m => m >= rawStep) || (mag * 10);

  const axX1 = Math.max(0, X(T.from));
  const axX2 = Math.min(W, X(T.to));

  let defs = "";
  let clipCount = 0;
  let h = "";

  /* Guias suaves de zona */
  h += `<text class="tl-zone-lbl" x="14" y="20">Eventos precisos ↑</text>`;
  h += `<text class="tl-zone-lbl" x="14" y="${H - 12}">Periodos / Eras ↓</text>`;

  /* Linea vertical en año 0 si entra en pantalla */
  if (0 >= tlTv.x0 && 0 <= tlTv.x1 && T.from <= 0 && T.to >= 0) {
    const zx = X(0);
    h += `<line class="tl-zero" x1="${zx}" x2="${zx}" y1="24" y2="${H - 24}"/>`;
  }

  /* Eje principal */
  h += `<line class="tl-axis" x1="${axX1}" y1="${ay}" x2="${axX2}" y2="${ay}"/>`;

  /* Marcas mayores y texto */
  const tMin = Math.max(tlTv.x0, T.from);
  const tMax = Math.min(tlTv.x1, T.to);
  let t = Math.ceil(tMin / step) * step;
  if (Object.is(t, -0)) t = 0;
  let guard = 0;
  while (t <= tMax + step * 1e-6 && guard++ < 80) {
    const tx = X(t);
    if (tx >= 12 && tx <= W - 12) {
      h += `<line class="tl-tick" x1="${tx}" x2="${tx}" y1="${ay - 4}" y2="${ay + 7}"/>`;
      h += `<text class="tl-tk" x="${tx}" y="${ay + 21}">${esc(formatYearTick(t, step))}</text>`;
    }
    t += step;
    if (Math.abs(t) < step * 1e-9) t = 0;
  }

  /* Extremos exactos del rango */
  [T.from, T.to].forEach((yr, i) => {
    if (yr >= tlTv.x0 && yr <= tlTv.x1) {
      const ex = X(yr);
      h += `<circle class="tl-endd" cx="${ex}" cy="${ay}" r="4"/>`;
      h += `<text class="tl-endlbl" x="${ex}" y="${ay - 10}" text-anchor="${i === 0 ? "start" : "end"}">${esc(formatYearTick(yr, step))}</text>`;
    }
  });

  /* Eventos precisos encima del eje con empaquetado de carriles dinamico */
  const maxPLanes = Math.max(2, Math.floor((ay - 64) / 31));
  const pLanes = [];
  const pOver = [];
  T.events
    .filter(ev => ev.t === "p" && ev.a >= tlTv.x0 - span * 0.05 && ev.a <= tlTv.x1 + span * 0.05)
    .sort((a, b) => a.a - b.a)
    .forEach(ev => {
      const idx = T.events.indexOf(ev);
      const col = evColor(ev, idx);
      const hasCustom = Boolean(ev.color || (ev.card && byId(ev.card)));
      const titleTxt = shortStr(evTitle(ev), 28);
      const extraImg = ev.img ? 22 : 0;
      const w = Math.max(54, Math.min(240, titleTxt.length * 6.9 + extraImg + 22));
      const x = X(ev.a);
      let k = pLanes.findIndex(r => r < x - w / 2 - 4);
      if (k < 0) {
        if (pLanes.length < maxPLanes) {
          k = pLanes.length;
          pLanes.push(-Infinity);
        } else {
          pOver.push(ev);
          return;
        }
      }
      pLanes[k] = x + w / 2 + 6;
      const py = ay - 46 - k * 31;
      let imgTag = "";
      if (ev.img) {
        const cid = `tlc-${clipCount++}`;
        const cached = ImageStore.urlSync(ev.img, "thumb");
        defs += `<clipPath id="${cid}"><rect x="${x - w / 2 + 5}" y="${py + 3}" width="16" height="16" rx="4"/></clipPath>`;
        imgTag = `<image ${cached ? `href="${esc(cached)}"` : `data-svg-img="${esc(ev.img)}" data-svg-v="thumb"`} x="${x - w / 2 + 5}" y="${py + 3}" width="16" height="16" preserveAspectRatio="xMidYMid slice" clip-path="url(#${cid})"/>`;
      }
      h += `<g class="tl-te tl-te-p${ev.id === tlPopId ? " sel" : ""}" data-ev-id="${esc(ev.id)}" data-ev-kind="p">
        <line class="tl-stem" x1="${x}" x2="${x}" y1="${ay}" y2="${py + 22}"/>
        <circle class="tl-dot" cx="${x}" cy="${ay}" r="5" style="fill:${esc(col)}"/>
        <rect class="tl-tp" x="${x - w / 2}" y="${py}" width="${w}" height="22" rx="11"${hasCustom ? ` style="stroke:${esc(col)}"` : ""}/>
        ${imgTag}
        <text class="tl-tt" x="${x - w / 2 + (ev.img ? 26 : 11)}" y="${py + 15}">${esc(titleTxt)}</text>
      </g>`;
    });

  if (pOver.length) {
    const ox = X(pOver[0].a);
    const oy = Math.max(24, ay - 46 - maxPLanes * 31 + 4);
    h += `<g class="tl-more" data-zoom-a="${pOver[0].a}">
      <rect x="${ox - 20}" y="${oy}" width="40" height="22" rx="11"/>
      <text x="${ox}" y="${oy + 15}">+${pOver.length}</text>
    </g>`;
  }

  /* Periodos / Eras debajo del eje con grips de redimension */
  const maxMLanes = Math.max(2, Math.floor((H - ay - 62) / 31));
  const mLanes = [];
  const mOver = [];
  T.events
    .filter(ev => ev.t === "m" && ev.b >= tlTv.x0 && ev.a <= tlTv.x1)
    .sort((a, b) => a.a - b.a || (b.b - b.a) - (a.b - a.a))
    .forEach(ev => {
      const idx = T.events.indexOf(ev);
      const col = evColor(ev, idx);
      const rawX1 = X(ev.a);
      const rawX2 = X(ev.b);
      const x1 = Math.max(-20, rawX1);
      const x2Vis = Math.min(W + 20, Math.max(rawX2, rawX1 + 44));
      const w = Math.max(44, x2Vis - x1);
      let k = mLanes.findIndex(r => r < x1 - 4);
      if (k < 0) {
        if (mLanes.length < maxMLanes) {
          k = mLanes.length;
          mLanes.push(-Infinity);
        } else {
          mOver.push(ev);
          return;
        }
      }
      mLanes[k] = x1 + w;
      const my = ay + 36 + k * 31;
      const maxChars = Math.max(1, Math.floor((w - (ev.img ? 38 : 24)) / 6.8));
      const label = w >= 52 ? shortStr(evTitle(ev), maxChars) : "";
      let imgTag = "";
      if (ev.img && w >= 34) {
        const cid = `tlc-${clipCount++}`;
        const cached = ImageStore.urlSync(ev.img, "thumb");
        defs += `<clipPath id="${cid}"><rect x="${x1 + 6}" y="${my + 4}" width="16" height="16" rx="4"/></clipPath>`;
        imgTag = `<image ${cached ? `href="${esc(cached)}"` : `data-svg-img="${esc(ev.img)}" data-svg-v="thumb"`} x="${x1 + 6}" y="${my + 4}" width="16" height="16" preserveAspectRatio="xMidYMid slice" clip-path="url(#${cid})"/>`;
      }
      const gripL = rawX1 >= -8 && rawX1 <= W + 8
        ? `<rect class="tl-grip-vis" x="${x1 + 3}" y="${my + 6}" width="3" height="12" rx="1.5"/>
           <rect class="tl-grip" data-resize="l" data-ev-id="${esc(ev.id)}" x="${x1 - 5}" y="${my}" width="12" height="24"/>`
        : "";
      const gripR = rawX2 >= -8 && rawX2 <= W + 8
        ? `<rect class="tl-grip-vis" x="${x1 + w - 6}" y="${my + 6}" width="3" height="12" rx="1.5"/>
           <rect class="tl-grip" data-resize="r" data-ev-id="${esc(ev.id)}" x="${x1 + w - 7}" y="${my}" width="12" height="24"/>`
        : "";
      h += `<g class="tl-te tl-te-m${ev.id === tlPopId ? " sel" : ""}" data-ev-id="${esc(ev.id)}" data-ev-kind="m">
        <rect class="tl-tm" x="${x1}" y="${my}" width="${w}" height="24" rx="12" style="stroke:${esc(col)};fill:color-mix(in srgb,${esc(col)} 18%,transparent)"/>
        ${imgTag}
        ${label ? `<text class="tl-tt" style="fill:${esc(col)}" x="${x1 + (ev.img ? 27 : 12)}" y="${my + 16}">${esc(label)}</text>` : ""}
        ${gripL}${gripR}
      </g>`;
    });

  if (mOver.length) {
    const ox = Math.min(W - 44, Math.max(44, X(mOver[0].a)));
    const oy = Math.min(H - 28, ay + 36 + maxMLanes * 31);
    h += `<g class="tl-more" data-zoom-a="${mOver[0].a}">
      <rect x="${ox - 20}" y="${oy}" width="40" height="22" rx="11"/>
      <text x="${ox}" y="${oy + 15}">+${mOver.length}</text>
    </g>`;
  }

  svg.innerHTML = `<defs>${defs}</defs>${h}<g id="tl-ghost"></g>`;
  svg.style.backgroundPosition = `${Math.round(X(0))}px 0px`;
  hydrateSvgImages(svg);
}

function setTlGhostP(x, text) {
  const g = $("#tl-ghost");
  if (!g || !TL.ay) return;
  const label = text || `+ Evento preciso · año ${formatYearFull(Math.round(TL.Y(x)))}`;
  const pw = Math.max(120, label.length * 6.6 + 18);
  const lx = Math.min(TL.W - pw / 2 - 8, Math.max(pw / 2 + 8, x));
  const ly = Math.max(26, TL.ay - 122);
  g.innerHTML = `
    <line class="tl-gl" x1="${x}" x2="${x}" y1="${ly + 14}" y2="${TL.ay}"/>
    <circle class="tl-gd" cx="${x}" cy="${TL.ay}" r="5"/>
    <rect class="tl-gt-bg" x="${lx - pw / 2}" y="${ly - 11}" width="${pw}" height="22" rx="11"/>
    <text class="tl-gt" x="${lx}" y="${ly + 4}">${esc(label)}</text>`;
}

function setTlGhostM(x1, x2, text) {
  const g = $("#tl-ghost");
  if (!g || !TL.ay) return;
  const left = Math.min(x1, x2);
  const width = Math.max(14, Math.abs(x2 - x1));
  const label = text || `+ Periodo · ${formatYearFull(Math.round(TL.Y(left)))}`;
  const pw = Math.max(120, label.length * 6.5 + 18);
  const cx = Math.min(TL.W - pw / 2 - 8, Math.max(pw / 2 + 8, left + width / 2));
  g.innerHTML = `
    <rect class="tl-gm" x="${left}" y="${TL.ay + 36}" width="${width}" height="24" rx="12"/>
    <rect class="tl-gt-bg" x="${cx - pw / 2}" y="${TL.ay + 66}" width="${pw}" height="21" rx="10.5"/>
    <text class="tl-gt" x="${cx}" y="${TL.ay + 80}">${esc(label)}</text>`;
}

function clearTlGhost() {
  const g = $("#tl-ghost");
  if (g) g.innerHTML = "";
}

function createTlEvent(kind, a, b) {
  const T = tlById(curTl);
  if (!T) return;
  pushTlUndo(T);
  const safeA = Math.round(a);
  const safeB = kind === "m"
    ? Math.max(safeA + 1, Math.round(b))
    : safeA;
  const ev = {
    id: uid(),
    t: kind,
    a: safeA,
    b: safeB,
    title: "",
    desc: "",
    color: kind === "m" ? TL_PAL[T.events.filter(x => x.t === "m").length % TL_PAL.length] : "",
    img: "",
    card: ""
  };
  T.events.push(ev);
  scheduleSave();
  renderTlListCount();
  if (tlListOpen) renderTlDrawer();
  openTlPop(ev.id, true);
}

function closeTlPop(redraw = true) {
  closeAutocomplete();
  tlPopId = null;
  const P = $("#tl-pop");
  if (P) {
    P.hidden = true;
    P.innerHTML = "";
  }
  if (tlListOpen) renderTlDrawer();
  if (redraw) tlRender();
}

function openTlPop(id, focusTitle = false) {
  const T = tlById(curTl);
  if (!T) return;
  const ev = T.events.find(x => x.id === id);
  if (!ev) return;

  hideWikiTip();
  closeAutocomplete();
  tlPopId = id;
  tlRender();
  if (tlListOpen) renderTlDrawer();

  const P = $("#tl-pop");
  if (!P) return;
  const linked = ev.card ? byId(ev.card) : null;
  const cardOpts = `<option value="">Sin vincular</option>` +
    db.entries.map(en => `<option value="${esc(en.id)}"${ev.card === en.id ? " selected" : ""}>${esc(en.name || "Sin nombre")} [${esc(typeLabel(en))}]</option>`).join("");

  P.innerHTML = `
    <div class="tl-pop-head">
      <input id="pe-title" placeholder="Título del evento" value="${esc(ev.title)}">
      <button type="button" class="ghost" id="pe-x" aria-label="Cerrar">×</button>
    </div>
    <div class="tl-kind-toggle" role="group" aria-label="Tipo de evento">
      <button type="button" class="${ev.t === "p" ? "on" : ""}" data-pk="p">Preciso</button>
      <button type="button" class="${ev.t === "m" ? "on" : ""}" data-pk="m">Periodo</button>
    </div>
    <div class="row" style="margin-top:4px;flex-wrap:nowrap">
      <div style="flex:1">
        <label for="pe-a">${ev.t === "m" ? "Desde [año]" : "Año"}</label>
        <input id="pe-a" type="number" step="1" value="${ev.a}">
      </div>
      ${ev.t === "m" ? `
      <div style="flex:1">
        <label for="pe-b">Hasta [año]</label>
        <input id="pe-b" type="number" step="1" value="${ev.b}">
      </div>` : ""}
    </div>
    ${ev.t === "m" ? `<div class="tl-dur" id="pe-dur">Duración: ${esc(formatDuration(ev.b - ev.a))}</div>` : ""}
    <div class="lbl-row" style="margin:10px 0 4px">
      <label for="pe-desc">Descripción</label>
      <button type="button" class="ghost" id="pe-ins-link" title="Insertar enlace wiki [[Nombre]]">+ [[</button>
    </div>
    <textarea id="pe-desc" placeholder="Describe qué ocurrió. Escribe [[ para enlazar fichas…">${esc(ev.desc)}</textarea>
    <div class="tl-pop-links" id="pe-links"></div>

    <label>Imagen [opcional]</label>
    <div class="row" style="margin-top:2px">
      ${ev.img ? renderImgTag(ev.img, "thumb", { className: "thumb", style: "width:48px;height:48px", alt: "" }) : `<span class="thumb ph" style="width:48px;height:48px">${icon("Evento", 18)}</span>`}
      <button type="button" class="ghost" id="pe-img" style="padding:5px 10px;font-size:12px"${ImageStore.isAvailable() ? "" : ' disabled title="Sin IndexedDB no se pueden guardar imágenes"'}>${ev.img ? "Cambiar" : "Añadir"}</button>
      ${ev.img ? `<button type="button" class="ghost" id="pe-imgx" style="padding:5px 10px;font-size:12px">Quitar</button>` : ""}
      <input type="file" id="pe-file" accept="image/jpeg,image/png,image/webp,image/gif" hidden>
    </div>

    <label>Color</label>
    <div class="tl-sws">
      <button type="button" class="tl-sw auto${!ev.color ? " on" : ""}" data-c="" title="Automático [color de la ficha o defecto]">A</button>
      ${TL_PAL.map(c => `<button type="button" class="tl-sw${ev.color === c ? " on" : ""}" data-c="${c}" style="background:${c}" aria-label="${c}"></button>`).join("")}
      <input type="color" id="pe-col" value="${ev.color || evColor(ev, 0)}" aria-label="Color personalizado">
    </div>

    <label for="pe-card-sel">Ficha vinculada</label>
    <select id="pe-card-sel" style="font-size:13px;padding:6px 9px">${cardOpts}</select>

    <div class="row" style="margin-top:12px;justify-content:space-between">
      <div class="row" style="margin-top:0">
        ${linked
          ? `<button type="button" id="pe-open" style="padding:6px 11px;font-size:12.5px">Abrir ficha</button>`
          : `<button type="button" id="pe-create-card" style="padding:6px 11px;font-size:12.5px">Crear ficha</button>`}
        <button type="button" class="ghost" id="pe-dup" style="padding:6px 10px;font-size:12.5px">Duplicar</button>
      </div>
      <button type="button" class="danger" id="pe-del" style="padding:6px 11px;font-size:12.5px">Eliminar</button>
    </div>`;

  P.hidden = false;
  hydrateImages(P);
  positionTlPop(ev);

  const descEl = P.querySelector("#pe-desc");
  const linksEl = P.querySelector("#pe-links");
  const durEl = P.querySelector("#pe-dur");
  let linkTimer = null;
  let editSnapPushed = false;
  const ensureUndoOnce = () => {
    if (!editSnapPushed) {
      pushTlUndo(T);
      editSnapPushed = true;
    }
  };
  const refreshLinksSoon = () => {
    clearTimeout(linkTimer);
    linkTimer = setTimeout(() => renderTlPopWikiChips(ev, linksEl), 120);
  };
  renderTlPopWikiChips(ev, linksEl);

  P.querySelector("#pe-title").oninput = e2 => {
    ensureUndoOnce();
    ev.title = e2.target.value;
    scheduleSave();
    tlRender();
    if (tlListOpen) renderTlDrawer();
  };
  P.querySelector("#pe-a").oninput = e2 => {
    const val = Number(e2.target.value);
    if (!Number.isFinite(val)) return;
    ensureUndoOnce();
    ev.a = Math.round(val);
    if (ev.t === "p" || ev.b < ev.a) {
      ev.b = ev.t === "m" ? ev.a : ev.a;
      const bInp = P.querySelector("#pe-b");
      if (bInp) bInp.value = ev.b;
    }
    if (durEl) durEl.textContent = `Duración: ${formatDuration(ev.b - ev.a)}`;
    scheduleSave();
    tlRender();
    if (tlListOpen) renderTlDrawer();
  };
  const bInp = P.querySelector("#pe-b");
  if (bInp) {
    bInp.oninput = e2 => {
      const val = Number(e2.target.value);
      if (!Number.isFinite(val)) return;
      ensureUndoOnce();
      ev.b = Math.max(ev.a, Math.round(val));
      if (durEl) durEl.textContent = `Duración: ${formatDuration(ev.b - ev.a)}`;
      scheduleSave();
      tlRender();
      if (tlListOpen) renderTlDrawer();
    };
  }

  descEl.addEventListener("input", () => {
    ensureUndoOnce();
    ev.desc = descEl.value;
    scheduleSave();
    updateAutocomplete(descEl, null);
    refreshLinksSoon();
  });
  descEl.addEventListener("click", () => updateAutocomplete(descEl, null));
  descEl.addEventListener("scroll", () => { if (acState.open) renderAutocomplete(); });
  descEl.addEventListener("blur", () => {
    setTimeout(() => { if (document.activeElement !== descEl) closeAutocomplete(); }, 120);
  });
  descEl.addEventListener("keydown", e2 => {
    if (!acState.open) return;
    if (e2.key === "ArrowDown") {
      e2.preventDefault();
      acState.activeIdx = (acState.activeIdx + 1) % acState.items.length;
      renderAutocomplete();
    } else if (e2.key === "ArrowUp") {
      e2.preventDefault();
      acState.activeIdx = (acState.activeIdx - 1 + acState.items.length) % acState.items.length;
      renderAutocomplete();
    } else if (e2.key === "Enter" || e2.key === "Tab") {
      e2.preventDefault();
      applyAutocompleteSelection(acState.activeIdx);
    } else if (e2.key === "Escape") {
      e2.preventDefault();
      e2.stopPropagation();
      closeAutocomplete();
    }
  });

  P.querySelector("#pe-ins-link").onclick = () => {
    const start = descEl.selectionStart;
    const end = descEl.selectionEnd;
    const sel = descEl.value.slice(start, end);
    const val = descEl.value;
    if (sel) {
      descEl.value = val.slice(0, start) + `[[${sel}]]` + val.slice(end);
      descEl.selectionStart = descEl.selectionEnd = start + sel.length + 4;
    } else {
      descEl.value = val.slice(0, start) + "[[" + val.slice(end);
      descEl.selectionStart = descEl.selectionEnd = start + 2;
    }
    descEl.focus();
    descEl.dispatchEvent(new Event("input", { bubbles: true }));
    if (!sel) updateAutocomplete(descEl, null);
  };

  P.querySelector("#pe-x").onclick = () => closeTlPop(true);

  P.querySelectorAll("[data-pk]").forEach(btn => {
    btn.onclick = () => {
      const nextK = btn.dataset.pk;
      if (nextK === ev.t) return;
      pushTlUndo(T);
      ev.t = nextK;
      if (nextK === "m") {
        const defaultLen = Math.max(1, Math.round((T.to - T.from) * 0.06));
        ev.b = Math.max(ev.a + 1, ev.a + defaultLen);
        if (!ev.color) ev.color = TL_PAL[T.events.filter(x => x.t === "m").length % TL_PAL.length];
      } else {
        ev.b = ev.a;
      }
      scheduleSave();
      openTlPop(ev.id, false);
    };
  });

  P.querySelectorAll(".tl-sw").forEach(btn => {
    btn.onclick = () => {
      pushTlUndo(T);
      ev.color = btn.dataset.c;
      scheduleSave();
      tlRender();
      if (tlListOpen) renderTlDrawer();
      P.querySelectorAll(".tl-sw").forEach(x => x.classList.toggle("on", x === btn));
    };
  });
  P.querySelector("#pe-col").oninput = e2 => {
    ensureUndoOnce();
    ev.color = e2.target.value;
    P.querySelectorAll(".tl-sw").forEach(x => x.classList.remove("on"));
    scheduleSave();
    tlRender();
    if (tlListOpen) renderTlDrawer();
  };

  P.querySelector("#pe-img").onclick = () => P.querySelector("#pe-file").click();
  P.querySelector("#pe-file").onchange = async e2 => {
    const file = e2.target.files[0];
    if (!file) return;
    try {
      const ref = await MediaStore.putFile(file, "image");
      pushTlUndo(T);
      ev.img = ref;
      scheduleSave();
      openTlPop(ev.id, false);
    } catch (err) {
      showToast(err?.message || "No se pudo guardar la imagen");
    }
    e2.target.value = "";
  };
  const imgX = P.querySelector("#pe-imgx");
  if (imgX) {
    imgX.onclick = () => {
      pushTlUndo(T);
      ev.img = "";
      scheduleSave();
      openTlPop(ev.id, false);
    };
  }

  P.querySelector("#pe-card-sel").onchange = e2 => {
    pushTlUndo(T);
    ev.card = e2.target.value;
    scheduleSave();
    openTlPop(ev.id, false);
  };

  const openBtn = P.querySelector("#pe-open");
  if (openBtn && linked) {
    openBtn.onclick = () => {
      closeTlPop(false);
      openEntry(linked.id, false, true);
    };
  }
  const createBtn = P.querySelector("#pe-create-card");
  if (createBtn) {
    createBtn.onclick = () => {
      pushTlUndo(T);
      const tObj = getType("evento");
      const entry = {
        id: uid(),
        name: evTitle(ev),
        typeId: tObj.id,
        type: tObj.label,
        year: ev.a,
        tags: "",
        aliases: "",
        autoMention: true,
        body: ev.desc || "",
        folder: T.folder || "",
        img: ev.img || "",
        order: nextOrderIn(T.folder || "")
      };
      db.entries.push(entry);
      ev.card = entry.id;
      scheduleSave(true);
      renderList();
      openTlPop(ev.id, false);
      showToast(`Ficha «${entry.name}» creada y vinculada`);
    };
  }

  P.querySelector("#pe-dup").onclick = () => {
    pushTlUndo(T);
    const offset = Math.max(1, Math.round((T.to - T.from) * 0.02));
    const copy = {
      ...ev,
      id: uid(),
      a: ev.a + offset,
      b: ev.t === "m" ? ev.b + offset : ev.a + offset,
      title: evTitle(ev) + " [copia]"
    };
    T.events.push(copy);
    scheduleSave();
    renderTlListCount();
    openTlPop(copy.id, true);
    showToast("Evento duplicado");
  };

  P.querySelector("#pe-del").onclick = () => {
    if (!confirm(`¿Eliminar «${evTitle(ev)}»?`)) return;
    pushTlUndo(T);
    T.events = T.events.filter(x => x.id !== ev.id);
    scheduleSave();
    renderTlListCount();
    closeTlPop(true);
    showToast("Evento eliminado");
  };

  if (focusTitle) {
    const ti = P.querySelector("#pe-title");
    if (ti) { ti.focus(); ti.select(); }
  }
}

function bindTlCanvas(svg) {
  const pos = e2 => {
    const r = svg.getBoundingClientRect();
    return [e2.clientX - r.left, e2.clientY - r.top];
  };

  svg.onpointerdown = e2 => {
    const T = tlById(curTl);
    if (!T || !TL.W) return;
    if (e2.button !== 0 && e2.button !== 1) return;
    const [x, y] = pos(e2);
    svg.setPointerCapture(e2.pointerId);
    hideWikiTip();

    const resizeEl = e2.target.closest(".tl-grip");
    if (resizeEl && e2.button === 0) {
      const evObj = T.events.find(q => q.id === resizeEl.dataset.evId);
      if (evObj) {
        tlDrag = {
          mode: resizeEl.dataset.resize === "l" ? "resize-l" : "resize-r",
          evId: evObj.id,
          sx: x, sy: y,
          origA: evObj.a, origB: evObj.b,
          beforeSnap: snapTl(T),
          moved: false
        };
        svg.classList.add("dragging");
        return;
      }
    }

    const moreEl = e2.target.closest(".tl-more");
    if (moreEl && e2.button === 0) {
      tlDrag = { mode: "more", zoomA: Number(moreEl.dataset.zoomA), sx: x, sy: y, moved: false };
      return;
    }

    const teEl = e2.target.closest(".tl-te");
    if (teEl && e2.button === 0) {
      const evObj = T.events.find(q => q.id === teEl.dataset.evId);
      if (evObj) {
        tlDrag = {
          mode: evObj.t === "m" ? "move-m" : "move-p",
          evId: evObj.id,
          sx: x, sy: y,
          startYear: TL.Y(x),
          origA: evObj.a, origB: evObj.b,
          beforeSnap: snapTl(T),
          moved: false
        };
        return;
      }
    }

    if (e2.button === 1 || y < TL.ay) {
      tlDrag = {
        mode: "pan",
        sx: x, sy: y,
        x0: tlTv.x0, x1: tlTv.x1,
        moved: false
      };
    } else {
      tlDrag = {
        mode: "create-m",
        sx: x, sy: y,
        startYear: TL.Y(x),
        moved: false
      };
    }
  };

  svg.onpointermove = e2 => {
    const T = tlById(curTl);
    if (!T || !TL.W) return;
    const [x, y] = pos(e2);

    if (tlDrag) {
      if (!tlDrag.moved && Math.hypot(x - tlDrag.sx, y - tlDrag.sy) < 5) return;
      tlDrag.moved = true;

      if (tlDrag.mode === "pan") {
        svg.classList.add("panning");
        const dy = ((tlDrag.sx - x) / Math.max(1, TL.W - 2 * TL.P)) * (tlDrag.x1 - tlDrag.x0);
        tlTv.x0 = tlDrag.x0 + dy;
        tlTv.x1 = tlDrag.x1 + dy;
        clampTlTv(T);
        tlRender();
        return;
      }
      if (tlDrag.mode === "create-m") {
        const a = Math.round(tlDrag.startYear);
        const b = Math.round(TL.Y(x));
        const lo = Math.min(a, b);
        const hi = Math.max(a, b);
        setTlGhostM(TL.X(lo), TL.X(hi), `+ Periodo · ${formatYearFull(lo)} → ${formatYearFull(hi)}`);
        return;
      }
      const evObj = T.events.find(q => q.id === tlDrag.evId);
      if (!evObj) return;
      svg.classList.add("dragging");

      if (tlDrag.mode === "move-p") {
        const nextA = Math.round(tlDrag.origA + (TL.Y(x) - tlDrag.startYear));
        if (nextA !== evObj.a) {
          evObj.a = nextA;
          evObj.b = nextA;
          tlRender();
          setTlGhostP(TL.X(evObj.a), `Año ${formatYearFull(evObj.a)}`);
        }
      } else if (tlDrag.mode === "move-m") {
        const dur = tlDrag.origB - tlDrag.origA;
        const delta = Math.round(TL.Y(x) - tlDrag.startYear);
        const nextA = tlDrag.origA + delta;
        if (nextA !== evObj.a) {
          evObj.a = nextA;
          evObj.b = nextA + dur;
          tlRender();
          setTlGhostM(TL.X(evObj.a), TL.X(evObj.b), `${formatYearFull(evObj.a)} → ${formatYearFull(evObj.b)}`);
        }
      } else if (tlDrag.mode === "resize-l") {
        const nextA = Math.min(tlDrag.origB - 1, Math.round(TL.Y(x)));
        if (nextA !== evObj.a) {
          evObj.a = nextA;
          tlRender();
          setTlGhostM(TL.X(evObj.a), TL.X(evObj.b), `Inicio: ${formatYearFull(evObj.a)} · ${formatDuration(evObj.b - evObj.a)}`);
        }
      } else if (tlDrag.mode === "resize-r") {
        const nextB = Math.max(tlDrag.origA + 1, Math.round(TL.Y(x)));
        if (nextB !== evObj.b) {
          evObj.b = nextB;
          tlRender();
          setTlGhostM(TL.X(evObj.a), TL.X(evObj.b), `Fin: ${formatYearFull(evObj.b)} · ${formatDuration(evObj.b - evObj.a)}`);
        }
      }
      return;
    }

    /* Hover sin arrastre */
    const teEl = e2.target.closest(".tl-te");
    const moreEl = e2.target.closest(".tl-more");
    if (teEl) {
      clearTlGhost();
      const evObj = T.events.find(q => q.id === teEl.dataset.evId);
      if (evObj && (!tlPopId || tlPopId !== evObj.id)) {
        showTlHoverTip(evObj, teEl.getBoundingClientRect());
      } else {
        hideWikiTip();
      }
      return;
    }
    hideWikiTip();
    if (moreEl || tlPopId) {
      clearTlGhost();
      return;
    }
    if (y < TL.ay) setTlGhostP(x);
    else setTlGhostM(x - 45, x + 45);
  };

  svg.onpointerup = e2 => {
    const dd = tlDrag;
    tlDrag = null;
    svg.classList.remove("panning", "dragging");
    if (!dd) return;
    const T = tlById(curTl);
    if (!T) return;
    const [x] = pos(e2);

    if (dd.mode === "more") {
      if (!dd.moved) tlZoomAt(T, dd.zoomA, 0.35);
      return;
    }
    if (dd.mode === "move-p" || dd.mode === "move-m" || dd.mode === "resize-l" || dd.mode === "resize-r") {
      if (dd.moved) {
        pushTlUndo(T, dd.beforeSnap);
        scheduleSave();
        clearTlGhost();
        if (tlPopId === dd.evId) openTlPop(dd.evId, false);
        else if (tlListOpen) renderTlDrawer();
      } else {
        openTlPop(dd.evId, false);
      }
      return;
    }
    if (dd.mode === "pan") {
      if (!dd.moved) {
        if (tlPopId) closeTlPop(true);
        else createTlEvent("p", Math.round(TL.Y(x)), Math.round(TL.Y(x)));
      }
      return;
    }
    if (dd.mode === "create-m") {
      if (!dd.moved && tlPopId) {
        closeTlPop(true);
        return;
      }
      let a = dd.startYear;
      let b = dd.moved ? TL.Y(x) : a + Math.max(1, (tlTv.x1 - tlTv.x0) * 0.06);
      if (b < a) [a, b] = [b, a];
      createTlEvent("m", Math.round(a), Math.max(Math.round(a) + 1, Math.round(b)));
    }
  };

  svg.onpointerleave = () => {
    hideWikiTip();
    if (!tlDrag) clearTlGhost();
  };

  svg.onwheel = e2 => {
    const T = tlById(curTl);
    if (!T || !TL.W) return;
    e2.preventDefault();
    hideWikiTip();
    const [x] = pos(e2);
    if (e2.shiftKey || (Math.abs(e2.deltaX) > Math.abs(e2.deltaY) && Math.abs(e2.deltaX) > 2)) {
      const delta = e2.shiftKey ? e2.deltaY : e2.deltaX;
      const shiftY = (delta / Math.max(1, TL.W - 2 * TL.P)) * (tlTv.x1 - tlTv.x0);
      tlTv.x0 += shiftY;
      tlTv.x1 += shiftY;
      clampTlTv(T);
      tlRender();
    } else {
      tlZoomAt(T, TL.Y(x), e2.deltaY < 0 ? 0.84 : 1 / 0.84);
    }
  };
}

function renderTimelineView(v) {
  if (!tlById(curTl)) curTl = db.timelines[0] ? db.timelines[0].id : null;
  const T = tlById(curTl);
  if (tlResizeObs) { tlResizeObs.disconnect(); tlResizeObs = null; }

  if (!T) {
    v.innerHTML = `
      <div class="stub-card">
        <h3>Cronología</h3>
        <p>Aún no tienes ninguna línea temporal. Crea una para colocar eventos precisos por encima del eje y periodos o eras por debajo, con zoom, arrastre y enlaces a tus fichas.</p>
        <div class="row" style="margin-top:16px">
          <button type="button" id="tl-empty-new">+ Crear línea temporal</button>
        </div>
      </div>`;
    $("#tl-empty-new").onclick = createTimeline;
    return;
  }

  ensureTlUndoScope(T);
  if (!tlTv) fitTlTv(T);
  clampTlTv(T);

  v.innerHTML = `
    <div class="tl-shell">
      <div class="tl-bar">
        <input id="tl-name" value="${esc(T.name)}" aria-label="Nombre de la línea temporal">
        <label class="tl-inl">Desde<input id="tl-from" type="number" step="1" value="${T.from}"></label>
        <label class="tl-inl">Hasta<input id="tl-to" type="number" step="1" value="${T.to}"></label>
        <span class="tl-sep"></span>
        <button type="button" id="tl-add-p" title="Crear evento preciso en el centro">+ Evento</button>
        <button type="button" class="ghost" id="tl-add-m" title="Crear periodo en el centro">+ Periodo</button>
        <span class="tl-sep"></span>
        <button type="button" class="ghost" id="tl-out" title="Alejar" aria-label="Alejar">−</button>
        <button type="button" class="ghost" id="tl-in" title="Acercar" aria-label="Acercar">+</button>
        <button type="button" class="ghost" id="tl-fit" title="Encuadrar rango completo">Ajustar</button>
        <button type="button" class="ghost" id="tl-imp" title="Importar fichas que tengan un año dentro de este rango">Traer fichas</button>
        <button type="button" class="ghost${tlListOpen ? " active" : ""}" id="tl-list-btn">Lista [${T.events.length}]</button>
        <button type="button" class="ghost" id="tl-undo"${tlUndo.length ? "" : " disabled"} title="Deshacer cambio en cronología [Ctrl+Z]">${tlUndo.length ? `↶ Deshacer [${tlUndo.length}]` : "↶ Deshacer"}</button>
        <button type="button" class="danger" id="tl-del" title="Eliminar línea temporal">Eliminar</button>
      </div>
      <div class="tl-wrap" id="tl-wrap">
        <svg id="tline" role="img" aria-label="Línea temporal interactiva"></svg>
        <div id="tl-pop" hidden></div>
        <aside class="tl-drawer" id="tl-drawer"${tlListOpen ? "" : " hidden"} aria-label="Lista de eventos"></aside>
      </div>
      <div class="tl-help">
        <span>Arriba: clic crea evento preciso, arrastra para moverte · Abajo: clic o arrastra para crear periodo · Arrastra eventos o bordes para recolocar</span>
        <span>Rueda: zoom · Mayús+rueda: desplazar · Ctrl+Z: deshacer</span>
      </div>
    </div>`;

  const svg = $("#tline");
  bindTlCanvas(svg);
  tlRender();
  if (tlListOpen) renderTlDrawer();
  if (tlPopId && T.events.some(x => x.id === tlPopId)) openTlPop(tlPopId, false);
  else tlPopId = null;

  if ("ResizeObserver" in window) {
    tlResizeObs = new ResizeObserver(() => {
      if (tab === "timeline" && $("#tline")) {
        tlRender();
        if (tlPopId) {
          const ev = T.events.find(x => x.id === tlPopId);
          if (ev) positionTlPop(ev);
        }
      }
    });
    tlResizeObs.observe($("#tl-wrap"));
  }

  $("#tl-name").oninput = e2 => {
    T.name = e2.target.value;
    scheduleSave();
    renderList();
  };

  const applyRange = () => {
    const nf = Number($("#tl-from").value);
    const nt = Number($("#tl-to").value);
    if (!Number.isFinite(nf) || !Number.isFinite(nt)) return;
    pushTlUndo(T);
    T.from = Math.round(nf);
    T.to = Math.round(nt);
    if (T.to <= T.from) T.to = T.from + 1;
    $("#tl-from").value = T.from;
    $("#tl-to").value = T.to;
    fitTlTv(T);
    scheduleSave();
    tlRender();
    if (tlListOpen) renderTlDrawer();
  };
  $("#tl-from").onchange = applyRange;
  $("#tl-to").onchange = applyRange;

  const mid = () => (tlTv.x0 + tlTv.x1) / 2;
  $("#tl-add-p").onclick = () => createTlEvent("p", Math.round(mid()), Math.round(mid()));
  $("#tl-add-m").onclick = () => {
    const len = Math.max(1, Math.round((tlTv.x1 - tlTv.x0) * 0.08));
    createTlEvent("m", Math.round(mid() - len / 2), Math.round(mid() + len / 2));
  };
  $("#tl-in").onclick = () => tlZoomAt(T, mid(), 0.6);
  $("#tl-out").onclick = () => tlZoomAt(T, mid(), 1 / 0.6);
  $("#tl-fit").onclick = () => { fitTlTv(T); tlRender(); };

  $("#tl-imp").onclick = () => {
    const toAdd = db.entries.filter(en =>
      typeof en.year === "number" &&
      Number.isFinite(en.year) &&
      en.year >= T.from &&
      en.year <= T.to &&
      !T.events.some(x => x.card === en.id)
    );
    if (!toAdd.length) {
      showToast("No hay fichas nuevas con año en este rango");
      return;
    }
    pushTlUndo(T);
    toAdd.forEach(en => {
      T.events.push({
        id: uid(),
        t: "p",
        a: Math.round(en.year),
        b: Math.round(en.year),
        title: en.name || "Sin nombre",
        desc: "",
        color: "",
        img: en.img || "",
        card: en.id
      });
    });
    scheduleSave();
    renderTlListCount();
    if (tlListOpen) renderTlDrawer();
    tlRender();
    showToast(`+${toAdd.length} ficha${toAdd.length === 1 ? "" : "s"} añadida${toAdd.length === 1 ? "" : "s"}`);
  };

  $("#tl-list-btn").onclick = () => {
    tlListOpen = !tlListOpen;
    renderTlDrawer();
    if (tlPopId) {
      const ev = T.events.find(x => x.id === tlPopId);
      if (ev) positionTlPop(ev);
    }
  };
  $("#tl-undo").onclick = performTlUndo;
  $("#tl-del").onclick = () => confirmDeleteTimeline(T.id);
}

