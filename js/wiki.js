/* =====================================================================
   4. MOTOR DE ENLACES WIKI [[Nombre]], MENCIONES AUTOMATICAS Y BACKLINKS
   Base de Fase 2 preparada para alimentar el Grafo de Fase 4.
   ===================================================================== */
const WORD_CHAR_RE = /[\p{L}\p{N}_]/u;
const EXPLICIT_LINK_RE = /\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g;
const MIN_AUTO_TERM_LEN = 3;

function parseAliases(entry) {
  if (!entry || !entry.aliases) return [];
  return String(entry.aliases)
    .split(",")
    .map(s => s.trim())
    .filter(Boolean);
}

/* Construye indices rapidos para resolver [[Nombre]] y detectar menciones */
function buildLinkIndex() {
  const exactName = new Map();
  const exactAlias = new Map();
  const foldName = new Map();
  const foldAlias = new Map();
  const autoMap = new Map(); // lowerTerm -> { term, entry, isName }

  db.entries.forEach(entry => {
    const nm = (entry.name || "").trim();
    if (nm) {
      const nk = normKey(nm);
      const nf = normFold(nm);
      if (!exactName.has(nk)) exactName.set(nk, entry);
      if (!foldName.has(nf)) foldName.set(nf, entry);

      if (entry.autoMention !== false && nm.length >= MIN_AUTO_TERM_LEN) {
        autoMap.set(nk, { term: nm, entry, isName: true });
      }
    }

    parseAliases(entry).forEach(al => {
      const ak = normKey(al);
      const af = normFold(al);
      if (!exactAlias.has(ak)) exactAlias.set(ak, entry);
      if (!foldAlias.has(af)) foldAlias.set(af, entry);

      if (entry.autoMention !== false && al.length >= MIN_AUTO_TERM_LEN) {
        const prev = autoMap.get(ak);
        if (!prev || !prev.isName) {
          autoMap.set(ak, { term: al, entry, isName: false });
        }
      }
    });
  });

  const autoTerms = Array.from(autoMap.values())
    .sort((a, b) => b.term.length - a.term.length || (b.isName ? 1 : 0) - (a.isName ? 1 : 0));

  const autoRegex = autoTerms.length
    ? new RegExp(autoTerms.map(x => escRe(x.term)).join("|"), "giu")
    : null;

  return { exactName, exactAlias, foldName, foldAlias, autoMap, autoRegex };
}

function resolveTarget(rawTarget, idx) {
  const k = normKey(rawTarget);
  if (!k) return null;
  if (idx.exactName.has(k)) return idx.exactName.get(k);
  if (idx.exactAlias.has(k)) return idx.exactAlias.get(k);
  const f = normFold(rawTarget);
  if (idx.foldName.has(f)) return idx.foldName.get(f);
  if (idx.foldAlias.has(f)) return idx.foldAlias.get(f);
  return null;
}

/* Convierte un fragmento de texto plano en tokens [text | auto] */
function tokenizeAutoMentions(segment, currentEntryId, idx, useAuto) {
  if (!segment || !useAuto || !idx.autoRegex) {
    return segment ? [{ kind: "text", raw: segment }] : [];
  }
  const tokens = [];
  const re = new RegExp(idx.autoRegex.source, "giu");
  let last = 0;
  let m;

  while ((m = re.exec(segment)) !== null) {
    const matched = m[0];
    const start = m.index;
    const end = start + matched.length;
    const info = idx.autoMap.get(normKey(matched));

    if (!info || info.entry.id === currentEntryId) {
      re.lastIndex = start + 1;
      continue;
    }

    const needLeft = WORD_CHAR_RE.test(matched[0]);
    const needRight = WORD_CHAR_RE.test(matched[matched.length - 1]);
    const okLeft = !needLeft || start === 0 || !WORD_CHAR_RE.test(segment[start - 1]);
    const okRight = !needRight || end === segment.length || !WORD_CHAR_RE.test(segment[end]);

    if (!okLeft || !okRight) {
      re.lastIndex = start + 1;
      continue;
    }

    if (start > last) tokens.push({ kind: "text", raw: segment.slice(last, start) });
    tokens.push({
      kind: "auto",
      raw: matched,
      display: matched,
      target: info.entry
    });
    last = end;
  }

  if (last < segment.length) tokens.push({ kind: "text", raw: segment.slice(last) });
  return tokens;
}

/* Parsea la descripcion completa respetando primero [[...]] y luego menciones automaticas */
function tokenizeBody(body, currentEntryId, idx = buildLinkIndex(), useAuto = true) {
  const text = String(body ?? "");
  if (!text) return [];
  const tokens = [];
  const re = new RegExp(EXPLICIT_LINK_RE.source, "g");
  let last = 0;
  let m;

  while ((m = re.exec(text)) !== null) {
    if (m.index > last) {
      tokens.push(...tokenizeAutoMentions(text.slice(last, m.index), currentEntryId, idx, useAuto));
    }
    const targetName = m[1].trim();
    const displayText = (m[2] !== undefined ? m[2] : m[1]).trim() || targetName;
    const target = resolveTarget(targetName, idx);

    if (!target) {
      tokens.push({ kind: "broken", raw: m[0], targetName, display: displayText });
    } else if (target.id === currentEntryId) {
      tokens.push({ kind: "self", raw: m[0], targetName, display: displayText, target });
    } else {
      tokens.push({ kind: "explicit", raw: m[0], targetName, display: displayText, target });
    }
    last = re.lastIndex;
  }

  if (last < text.length) {
    tokens.push(...tokenizeAutoMentions(text.slice(last), currentEntryId, idx, useAuto));
  }
  return tokens;
}

/* Renderiza el cuerpo seguro en HTML con enlaces interactivos */
function renderLinkedBodyHTML(entry, idx, showAuto) {
  const tokens = tokenizeBody(entry.body || "", entry.id, idx, showAuto);
  if (!tokens.length) return '<span style="color:var(--mute)">Sin descripción todavía.</span>';

  return tokens.map(tok => {
    if (tok.kind === "text") return esc(tok.raw);
    if (tok.kind === "broken") {
      return `<span class="wl wl-broken" role="button" tabindex="0" data-create-name="${esc(tok.targetName)}">${esc(tok.display)}</span>`;
    }
    if (tok.kind === "self") {
      return `<span class="wl wl-self" title="Esta misma ficha">${esc(tok.display)}</span>`;
    }
    const col = typeIconColor(tok.target);
    if (tok.kind === "explicit") {
      return `<span class="wl wl-explicit" role="button" tabindex="0" data-open-id="${esc(tok.target.id)}" data-link-kind="explicit" style="--lc:${esc(col)}"><span class="wl-dot" style="background:${esc(col)}"></span>${esc(tok.display)}</span>`;
    }
    return `<span class="wl wl-auto" role="button" tabindex="0" data-open-id="${esc(tok.target.id)}" data-link-kind="auto" style="--lc:${esc(col)}">${esc(tok.display)}</span>`;
  }).join("");
}

/* Extrae texto limpio sin sintaxis [[a|b]] para vistas previas y snippets */
function cleanWikiText(raw) {
  return String(raw ?? "").replace(EXPLICIT_LINK_RE, (_, t, label) => (label || t).trim());
}

/* Construye un extracto HTML centrado alrededor del primer match hacia targetId */
function buildSnippetHTML(tokens, targetId) {
  const matchIdx = tokens.findIndex(t => (t.kind === "explicit" || t.kind === "auto") && t.target.id === targetId);
  if (matchIdx === -1) return "";

  const flatten = tok => tok.kind === "text" ? tok.raw : tok.display;
  let before = "";
  for (let i = matchIdx - 1; i >= 0 && before.length < 68; i--) {
    before = flatten(tokens[i]) + before;
  }
  let after = "";
  for (let i = matchIdx + 1; i < tokens.length && after.length < 95; i++) {
    after += flatten(tokens[i]);
  }
  before = before.replace(/\s+/g, " ");
  after = after.replace(/\s+/g, " ");

  let prefix = "";
  if (before.length > 58) {
    before = before.slice(-58).replace(/^\S*\s/, "");
    prefix = "…";
  }
  let suffix = "";
  if (after.length > 82) {
    after = after.slice(0, 82).replace(/\s\S*$/, "");
    suffix = "…";
  }
  const hit = tokens[matchIdx].display;
  return `${prefix}${esc(before)}<mark class="conn-hl">${esc(hit)}</mark>${esc(after)}${suffix}`;
}

/* Devuelve los fragmentos de una ficha que participan en enlaces y menciones wiki. */
function getEntryLinkSections(entry, idx = buildLinkIndex(), useAuto = true) {
  if (!entry) return [];
  const sections = [];
  const addSection = (label, text) => {
    const value = String(text || "");
    if (!value.trim()) return;
    sections.push({ label, tokens: tokenizeBody(value, entry.id, idx, useAuto) });
  };

  addSection("Descripción", entry.body || "");
  (Array.isArray(entry.contentBlocks) ? entry.contentBlocks : []).forEach((block, blockIndex) => {
    if (!block || block.type !== "text") return;
    if (block.title) addSection(`Bloque ${blockIndex + 1}`, block.title);
    const template = document.createElement("template");
    template.innerHTML = String(block.text || "");
    addSection(`Bloque ${blockIndex + 1}`, template.content.textContent || "");
  });
  return sections;
}

/* Calcula salientes, rotos y backlinks de una ficha */
function computeConnectionsForEntry(entry, idx = buildLinkIndex()) {
  const outMap = new Map();     // targetId -> { entry, explicit, auto }
  const brokenMap = new Map();  // lowerTarget -> { name, count }

  const mySections = getEntryLinkSections(entry, idx, true);
  const myTokens = mySections.flatMap(section => section.tokens);
  myTokens.forEach(tok => {
    if (tok.kind === "explicit" || tok.kind === "auto") {
      const prev = outMap.get(tok.target.id) || { entry: tok.target, explicit: false, auto: false };
      if (tok.kind === "explicit") prev.explicit = true;
      else prev.auto = true;
      outMap.set(tok.target.id, prev);
    } else if (tok.kind === "broken") {
      const k = normKey(tok.targetName);
      const prev = brokenMap.get(k) || { name: tok.targetName, count: 0 };
      prev.count += 1;
      brokenMap.set(k, prev);
    }
  });

  const backlinks = [];
  db.entries.forEach(other => {
    if (other.id === entry.id) return;
    const otherSections = getEntryLinkSections(other, idx, true);
    let hasExp = false;
    let hasAuto = false;
    let matchedTokens = null;
    otherSections.forEach(section => {
      section.tokens.forEach(tok => {
        if ((tok.kind === "explicit" || tok.kind === "auto") && tok.target.id === entry.id) {
          if (tok.kind === "explicit") hasExp = true;
          else hasAuto = true;
          if (!matchedTokens) matchedTokens = section.tokens;
        }
      });
    });
    if (hasExp || hasAuto) {
      backlinks.push({
        entry: other,
        explicit: hasExp,
        auto: hasAuto,
        kind: hasExp && hasAuto ? "both" : (hasExp ? "explicit" : "auto"),
        snippetHTML: buildSnippetHTML(matchedTokens || [], entry.id)
      });
    }
  });

  backlinks.sort((a, b) => {
    const rank = k => k === "both" ? 0 : (k === "explicit" ? 1 : 2);
    return rank(a.kind) - rank(b.kind) || (a.entry.name || "").localeCompare(b.entry.name || "", "es");
  });

  const outgoing = Array.from(outMap.values())
    .sort((a, b) => (a.entry.name || "").localeCompare(b.entry.name || "", "es"));
  const broken = Array.from(brokenMap.values())
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  return { outgoing, broken, backlinks };
}

/* Resumen global de la red de conexiones [listo para alimentar Fase 4] */
function buildGraphData() {
  const idx = buildLinkIndex();
  const edgesMap = new Map();
  let explicitCount = 0;
  let autoCount = 0;
  const brokenSet = new Set();

  db.entries.forEach(entry => {
    const tokens = getEntryLinkSections(entry, idx, true).flatMap(section => section.tokens);
    tokens.forEach(tok => {
      if (tok.kind === "explicit" || tok.kind === "auto") {
        const key = `${entry.id}->${tok.target.id}`;
        const prev = edgesMap.get(key) || { from: entry.id, to: tok.target.id, explicit: 0, auto: 0 };
        if (tok.kind === "explicit") { prev.explicit += 1; explicitCount += 1; }
        else { prev.auto += 1; autoCount += 1; }
        edgesMap.set(key, prev);
      } else if (tok.kind === "broken") {
        brokenSet.add(normKey(tok.targetName));
      }
    });
  });

  return {
    nodeCount: db.entries.length,
    edges: Array.from(edgesMap.values()),
    explicitCount,
    autoCount,
    brokenCount: brokenSet.size
  };
}

/* Busca cuantas fichas contienen [[oldName]] y ofrece actualizarlas al renombrar */
function countExplicitRefsByName(oldName, excludeId) {
  const oldFold = normFold(oldName);
  if (!oldFold) return { entries: 0, refs: 0 };
  let entries = 0;
  let refs = 0;
  db.entries.forEach(entry => {
    if (entry.id === excludeId) return;
    let found = 0;
    const scan = raw => String(raw || "").replace(EXPLICIT_LINK_RE, (full, target) => {
      if (normFold(target) === oldFold) found += 1;
      return full;
    });
    scan(entry.body);
    (Array.isArray(entry.contentBlocks) ? entry.contentBlocks : []).forEach(block => {
      if (block?.type === "text") { scan(block.title); scan(block.text); }
    });
    if (found) { entries += 1; refs += found; }
  });
  return { entries, refs };
}

function replaceExplicitRefsByName(oldName, newName, excludeId) {
  const oldFold = normFold(oldName);
  if (!oldFold || !newName.trim()) return 0;
  let changed = 0;
  db.entries.forEach(entry => {
    if (entry.id === excludeId) return;
    const replaceRefs = raw => String(raw || "").replace(EXPLICIT_LINK_RE, (full, target, label) => {
      if (normFold(target) !== oldFold) return full;
      changed += 1;
      return label !== undefined ? `[[${newName.trim()}|${label}]]` : `[[${newName.trim()}]]`;
    });
    const nextBody = replaceRefs(entry.body);
    if (nextBody !== (entry.body || "")) entry.body = nextBody;
    (Array.isArray(entry.contentBlocks) ? entry.contentBlocks : []).forEach(block => {
      if (block?.type !== "text") return;
      block.title = replaceRefs(block.title);
      block.text = replaceRefs(block.text);
    });
  });
  return changed;
}

/* Tooltip flotante para previsualizar enlaces wiki */
const wikiTipEl = $("#wiki-tip");

function hideWikiTip() {
  if (!wikiTipEl) return;
  wikiTipEl.classList.remove("show");
  wikiTipEl.setAttribute("aria-hidden", "true");
}

function positionFloat(el, anchorRect, prefHeight = 140) {
  const margin = 12;
  const w = el.offsetWidth || 310;
  const h = el.offsetHeight || prefHeight;
  let left = anchorRect.left;
  if (left + w > window.innerWidth - margin) left = window.innerWidth - w - margin;
  if (left < margin) left = margin;

  let top = anchorRect.bottom + 8;
  if (top + h > window.innerHeight - margin) {
    top = anchorRect.top - h - 8;
  }
  if (top < margin) top = margin;

  el.style.left = Math.round(left) + "px";
  el.style.top = Math.round(top) + "px";
}

function showWikiTipForLink(linkEl) {
  const openId = linkEl.dataset.openId;
  const createName = linkEl.dataset.createName;
  const linkKind = linkEl.dataset.linkKind;

  if (createName) {
    wikiTipEl.className = "wiki-tip broken";
    wikiTipEl.innerHTML = `
      <div class="wiki-tip-top">
        <span class="wiki-tip-badge" style="background:var(--amber)">+</span>
        <span class="wiki-tip-title">${esc(createName)}</span>
      </div>
      <div class="wiki-tip-meta">Enlace pendiente · ficha no creada</div>
      <div class="wiki-tip-foot"><span>[[${esc(createName)}]]</span><span>Clic para crear</span></div>`;
  } else if (openId) {
    const target = byId(openId);
    if (!target) return hideWikiTip();
    const tObj = getType(target);
    const col = tObj.iconColor;
    const meta = [tObj.label];
    if (target.year !== "" && target.year != null) meta.push("año " + target.year);
    const aliases = parseAliases(target);
    if (aliases.length) meta.push("alias: " + aliases.slice(0, 2).join(", "));
    const preview = cleanWikiText(target.body || "").trim().replace(/\s+/g, " ");
    const footLabel = linkKind === "auto" ? "Mención automática" : "Enlace [[ ]]";

    wikiTipEl.className = "wiki-tip";
    wikiTipEl.innerHTML = `
      <div class="wiki-tip-top">
        <span class="wiki-tip-badge" style="background:${esc(col)};color:${badgeFg(col)}">${renderTypeIcon(tObj, 13)}</span>
        <span class="wiki-tip-title">${esc(target.name || "Sin nombre")}</span>
      </div>
      <div class="wiki-tip-meta">${esc(meta.join(" · "))}</div>
      ${preview ? `<div class="wiki-tip-body">${esc(preview.slice(0, 170))}${preview.length > 170 ? "…" : ""}</div>` : ""}
      <div class="wiki-tip-foot"><span>${footLabel}</span><span>Clic para abrir</span></div>`;
  } else {
    return hideWikiTip();
  }

  wikiTipEl.setAttribute("aria-hidden", "false");
  wikiTipEl.classList.add("show");
  positionFloat(wikiTipEl, linkEl.getBoundingClientRect());
}

/* Modal rapido para crear una ficha a partir de un enlace roto [[Nombre]] */
function openCreateMissingModal(initialName) {
  hideWikiTip();
  const existing = document.querySelector(".modal-bg");
  if (existing) existing.remove();

  const typeOpts = getSortedTypes().map(t => `<option value="${esc(t.id)}">${esc(t.label)}</option>`).join("");
  const folderOpts =
    `<option value="">Raíz [sin carpeta]</option>` +
    db.folders.map(f => `<option value="${esc(f.id)}">${esc(f.name)}</option>`).join("");

  const bg = document.createElement("div");
  bg.className = "modal-bg";
  bg.innerHTML = `
    <div class="modal-box" role="dialog" aria-modal="true" aria-label="Crear ficha desde enlace">
      <h3>Crear ficha pendiente</h3>
      <p class="meta" style="margin:0 0 10px">Este enlace [[${esc(initialName)}]] todavía no apuntaba a ninguna ficha.</p>
      <label for="cm-name">Nombre</label>
      <input id="cm-name" value="${esc(initialName)}">
      <div class="grid-2">
        <div>
          <label for="cm-type">Tipo</label>
          <select id="cm-type">${typeOpts}</select>
        </div>
        <div>
          <label for="cm-folder">Carpeta</label>
          <select id="cm-folder">${folderOpts}</select>
        </div>
      </div>
      <div class="row" style="margin-top:18px;justify-content:flex-end">
        <button type="button" class="ghost" id="cm-cancel">Cancelar</button>
        <button type="button" class="ghost" id="cm-only">Solo crear</button>
        <button type="button" id="cm-open">Crear y editar</button>
      </div>
    </div>`;
  document.body.appendChild(bg);

  const doCreate = openAfter => {
    const nm = bg.querySelector("#cm-name").value.trim() || initialName;
    const typeId = bg.querySelector("#cm-type").value;
    const tObj = getType(typeId);
    const folder = bg.querySelector("#cm-folder").value;
    const newEntry = {
      id: uid(),
      name: nm,
      typeId: tObj.id,
      type: tObj.label,
      year: "",
      tags: "",
      aliases: "",
      autoMention: true,
      body: "",
      folder,
      img: "",
      order: nextOrderIn(folder)
    };
    db.entries.push(newEntry);
    scheduleSave(true);
    bg.remove();
    if (openAfter) {
      if (cur && cur !== newEntry.id) navHistory.push(cur);
      openEntry(newEntry.id, true);
      showToast(`Ficha «${nm}» creada`);
    } else {
      if (tab === "timeline" && tlPopId) {
        renderList();
        const linksEl = $("#pe-links");
        const T = tlById(curTl);
        const evObj = T ? T.events.find(x => x.id === tlPopId) : null;
        if (evObj && linksEl) renderTlPopWikiChips(evObj, linksEl);
        tlRender();
      } else {
        render();
      }
      showToast(`Ficha «${nm}» creada y enlazada`);
    }
  };

  bg.onclick = ev => { if (ev.target === bg) bg.remove(); };
  bg.querySelector("#cm-cancel").onclick = () => bg.remove();
  bg.querySelector("#cm-only").onclick = () => doCreate(false);
  bg.querySelector("#cm-open").onclick = () => doCreate(true);
  bg.querySelector("#cm-name").focus();
}

/* Autocompletado de enlaces [[...]] con posicionamiento exacto junto al cursor */
const acPopEl = $("#ac-pop");

function closeAutocomplete() {
  acState.open = false;
  acState.items = [];
  acState.activeIdx = 0;
  if (acPopEl) {
    acPopEl.classList.remove("open");
    acPopEl.innerHTML = "";
  }
}

function getCaretClientRect(textarea, pos) {
  const mirror = document.createElement("div");
  const cs = getComputedStyle(textarea);
  const props = [
    "boxSizing", "width", "height", "overflowX", "overflowY",
    "borderTopWidth", "borderRightWidth", "borderBottomWidth", "borderLeftWidth",
    "paddingTop", "paddingRight", "paddingBottom", "paddingLeft",
    "fontStyle", "fontVariant", "fontWeight", "fontStretch",
    "fontSize", "fontSizeAdjust", "lineHeight", "fontFamily",
    "textAlign", "textTransform", "textIndent", "textDecoration",
    "letterSpacing", "wordSpacing", "tabSize"
  ];
  props.forEach(p => { mirror.style[p] = cs[p]; });
  mirror.style.position = "fixed";
  mirror.style.visibility = "hidden";
  mirror.style.whiteSpace = "pre-wrap";
  mirror.style.wordWrap = "break-word";
  mirror.style.top = "0";
  mirror.style.left = "-9999px";

  mirror.textContent = textarea.value.slice(0, pos);
  const marker = document.createElement("span");
  marker.textContent = textarea.value.slice(pos, pos + 1) || ".";
  mirror.appendChild(marker);
  document.body.appendChild(mirror);

  const taRect = textarea.getBoundingClientRect();
  const mr = marker.getBoundingClientRect();
  const mRect = mirror.getBoundingClientRect();
  const left = taRect.left + (mr.left - mRect.left) - textarea.scrollLeft;
  const top = taRect.top + (mr.top - mRect.top) - textarea.scrollTop;
  const lineH = parseFloat(cs.lineHeight) || 24;
  document.body.removeChild(mirror);

  return {
    left: Math.min(Math.max(left, taRect.left + 8), taRect.right - 20),
    top: Math.min(Math.max(top, taRect.top + 8), taRect.bottom - lineH),
    bottom: Math.min(Math.max(top + lineH, taRect.top + lineH), taRect.bottom)
  };
}

function renderAutocomplete() {
  if (!acState.open || !acState.items.length) {
    closeAutocomplete();
    return;
  }

  const rowsHTML = acState.items.map((item, i) => {
    const active = i === acState.activeIdx ? " on" : "";
    if (item.kind === "create") {
      return `<li class="ac-item create${active}" role="option" data-ac-idx="${i}">
        <span class="ac-ic" style="background:var(--amber)">+</span>
        <div class="ac-main">
          <div class="ac-nm">Crear enlace pendiente [[${esc(item.name)}]]</div>
          <div class="ac-sub">Quedará marcado en ámbar hasta que crees la ficha</div>
        </div>
      </li>`;
    }
    const e = item.entry;
    const tObj = getType(e);
    const col = tObj.iconColor;
    const subParts = [tObj.label];
    if (item.matchedAlias) subParts.push(`alias: ${item.matchedAlias}`);
    return `<li class="ac-item${active}" role="option" data-ac-idx="${i}">
      <span class="ac-ic" style="background:${esc(col)};color:${badgeFg(col)}">${renderTypeIcon(tObj, 12)}</span>
      <div class="ac-main">
        <div class="ac-nm">${esc(e.name || "Sin nombre")}</div>
        <div class="ac-sub">${esc(subParts.join(" · "))}</div>
      </div>
    </li>`;
  }).join("");

  acPopEl.innerHTML = `
    <ul class="ac-list">${rowsHTML}</ul>
    <div class="ac-foot">↑↓ mover · Enter insertar · Esc cerrar</div>`;
  acPopEl.classList.add("open");

  const caretRect = getCaretClientRect(acState.textarea, acState.startIdx + 2);
  positionFloat(acPopEl, caretRect, 180);

  const activeEl = acPopEl.querySelector(".ac-item.on");
  if (activeEl) activeEl.scrollIntoView({ block: "nearest" });
}

function applyAutocompleteSelection(index) {
  const item = acState.items[index];
  const ta = acState.textarea;
  if (!item || !ta) return closeAutocomplete();

  const val = ta.value;
  const label = item.kind === "create" ? item.name : (item.entry.name || "Sin nombre");
  const insertion = `[[${label}]]`;
  const nextVal = val.slice(0, acState.startIdx) + insertion + val.slice(acState.endIdx);
  const newCaret = acState.startIdx + insertion.length;

  ta.value = nextVal;
  ta.selectionStart = ta.selectionEnd = newCaret;
  ta.focus();
  ta.dispatchEvent(new Event("input", { bubbles: true }));
  closeAutocomplete();
}

function updateAutocomplete(textarea, currentEntryId) {
  if (!textarea || document.activeElement !== textarea) return closeAutocomplete();
  const caret = textarea.selectionStart;
  if (caret !== textarea.selectionEnd) return closeAutocomplete();

  const before = textarea.value.slice(0, caret);
  const openPos = before.lastIndexOf("[[");
  if (openPos === -1) return closeAutocomplete();

  const between = before.slice(openPos + 2);
  if (between.includes("]") || between.includes("\n") || between.includes("|")) {
    return closeAutocomplete();
  }

  const qRaw = between;
  const qFold = normFold(qRaw);
  const matches = [];

  db.entries.forEach(entry => {
    if (entry.id === currentEntryId) return;
    const nm = (entry.name || "").trim();
    if (!nm) return;
    const aliases = parseAliases(entry);
    const nmFold = normFold(nm);

    let score = -1;
    let matchedAlias = "";
    if (!qFold) score = 0;
    else if (nmFold.startsWith(qFold)) score = 3;
    else if (nmFold.includes(qFold)) score = 2;
    else {
      const hitAlias = aliases.find(a => normFold(a).includes(qFold));
      if (hitAlias) {
        score = normFold(hitAlias).startsWith(qFold) ? 2 : 1;
        matchedAlias = hitAlias;
      }
    }
    if (score >= 0) matches.push({ kind: "entry", entry, score, matchedAlias });
  });

  matches.sort((a, b) => b.score - a.score || (a.entry.name || "").localeCompare(b.entry.name || "", "es"));
  const items = matches.slice(0, 9);

  const exactExists = matches.some(m =>
    normFold(m.entry.name) === qFold || parseAliases(m.entry).some(a => normFold(a) === qFold)
  );
  if (qRaw.trim() && !exactExists) {
    items.push({ kind: "create", name: qRaw.trim() });
  }

  if (!items.length) return closeAutocomplete();

  acState = {
    open: true,
    textarea,
    entryId: currentEntryId,
    startIdx: openPos,
    endIdx: caret,
    query: qRaw,
    items,
    activeIdx: 0
  };
  renderAutocomplete();
}

acPopEl.addEventListener("mousedown", ev => {
  const row = ev.target.closest("[data-ac-idx]");
  if (!row) return;
  ev.preventDefault();
  applyAutocompleteSelection(Number(row.dataset.acIdx));
});

