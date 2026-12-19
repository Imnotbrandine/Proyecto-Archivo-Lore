/* =====================================================================
   11C. EXPORTADOR DE CÓDICE MAQUETADO A PDF / HTML IMPRIMIBLE [v.2.7]
   Genera un códice editorial autocontenido respetando orden, capítulos,
   portadas degradadas con encuadre imgPos, bloques, galerías y cronología.
   ===================================================================== */
(() => {
  function blobToDataUrl(blob) {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = () => reject(r.error || new Error("Error leyendo imagen"));
      r.readAsDataURL(blob);
    });
  }

  function toRoman(num) {
    const map = [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]];
    let n = Math.max(1, Math.floor(num));
    let out = "";
    for (const [v, s] of map) {
      while (n >= v) { out += s; n -= v; }
    }
    return out;
  }

  function collectFolderEntriesInOrder(folderId, visited = new Set()) {
    if (!folderId || visited.has(folderId)) return [];
    visited.add(folderId);
    const out = [];
    const refs = getFolderItemRefs(folderId);
    refs.forEach(r => {
      if (r.kind === "e" && r.obj) out.push(r.obj);
      else if (r.kind === "f") out.push(...collectFolderEntriesInOrder(r.id, visited));
    });
    return out;
  }

  function buildFolderTreeList() {
    const out = [];
    const walk = (parentId, depth, visited = new Set()) => {
      const folders = getSubfolders(parentId);
      folders.forEach(f => {
        if (visited.has(f.id)) return;
        visited.add(f.id);
        out.push({ id: f.id, name: f.name || "Carpeta", depth });
        walk(f.id, depth + 1, visited);
      });
    };
    walk("", 0);
    return out;
  }

  /* Construye capítulos y fichas según alcance y orden elegido */
  function collectCodexChapters(scope, folderId, orderMode) {
    let pool = [];
    if (scope === "current") {
      const e = byId(cur);
      if (e) return [{ title: "", subtitle: "", entries: [e] }];
      return [];
    }

    if (scope === "folder" && folderId && folderById(folderId)) {
      const f = folderById(folderId);
      if (orderMode === "sidebar") {
        const chapters = [];
        const direct = [];
        getFolderItemRefs(f.id).forEach(r => {
          if (r.kind === "e" && r.obj) direct.push(r.obj);
          else if (r.kind === "f" && r.obj) {
            const subEntries = collectFolderEntriesInOrder(r.id);
            if (subEntries.length) {
              chapters.push({ title: r.obj.name || "Subcarpeta", subtitle: f.name || "", entries: subEntries });
            }
          }
        });
        if (direct.length) chapters.unshift({ title: f.name || "Carpeta", subtitle: "", entries: direct });
        return chapters;
      }
      pool = collectFolderEntriesInOrder(f.id);
    } else {
      if (orderMode === "sidebar") {
        const chapters = [];
        const loose = [];
        getRootRefs().forEach(r => {
          if (r.kind === "e" && r.obj) loose.push(r.obj);
          else if (r.kind === "f" && r.obj) {
            const inside = collectFolderEntriesInOrder(r.id);
            if (inside.length) {
              chapters.push({ title: r.obj.name || "Carpeta", subtitle: "", entries: inside });
            }
          }
        });
        if (loose.length) chapters.unshift({ title: "Entradas generales", subtitle: "", entries: loose });
        return chapters;
      }
      pool = [...(db.entries || [])];
    }

    if (!pool.length) return [];

    if (orderMode === "type") {
      const types = getSortedTypes();
      const chapters = [];
      types.forEach(t => {
        const group = pool
          .filter(e => e.typeId === t.id)
          .sort((a, b) => (a.name || "").localeCompare(b.name || "", "es"));
        if (group.length) chapters.push({ title: t.label, subtitle: `${group.length} ficha${group.length === 1 ? "" : "s"}`, entries: group });
      });
      return chapters;
    }

    // orderMode === "year" [cronológico]
    const withYear = pool
      .filter(e => typeof e.year === "number" && Number.isFinite(e.year))
      .sort((a, b) => a.year - b.year || (a.name || "").localeCompare(b.name || "", "es"));
    const withoutYear = pool
      .filter(e => !(typeof e.year === "number" && Number.isFinite(e.year)))
      .sort((a, b) => (a.name || "").localeCompare(b.name || "", "es"));
    const chapters = [];
    if (withYear.length) chapters.push({ title: "Registro cronológico", subtitle: `${withYear.length} ficha${withYear.length === 1 ? "" : "s"} fechadas`, entries: withYear });
    if (withoutYear.length) chapters.push({ title: "Entradas sin fecha", subtitle: `${withoutYear.length} ficha${withoutYear.length === 1 ? "" : "s"}`, entries: withoutYear });
    return chapters;
  }

  /* Resuelve todas las imágenes usadas a data URLs para que el códice sea 100 % autónomo */
  async function resolveCodexImages(chapters) {
    const refs = new Set();
    chapters.forEach(ch => {
      ch.entries.forEach(e => {
        if (e.img) refs.add(e.img);
        (e.contentBlocks || []).forEach(b => {
          if (b?.type === "image" && b.src) refs.add(b.src);
          if (b?.type === "gallery" && Array.isArray(b.images)) {
            b.images.forEach(im => { if (im?.src) refs.add(im.src); });
          }
        });
      });
    });

    const map = new Map();
    const list = Array.from(refs);
    let done = 0;
    for (const ref of list) {
      if (ImageStore.isLegacy(ref)) {
        map.set(ref, ref);
      } else {
        try {
          const blob = await ImageStore.getBlob(ref, "med");
          if (blob) map.set(ref, await blobToDataUrl(blob));
        } catch (e) {}
      }
      done++;
      if (list.length > 6 && done % 4 === 0) showToast(`Preparando imágenes del códice ${done}/${list.length}…`);
    }
    return map;
  }

  function renderCleanBodyForPrint(raw) {
    return esc(cleanWikiText(raw || "")).replace(/\n/g, "<br>");
  }

  function renderCleanRichForPrint(raw) {
    const clean = sanitizeRichBlockHTML(raw || "");
    return clean.replace(/\[\[([^\]|\n]+)(?:\|([^\]\n]+))?\]\]/g, (_, target, label) => esc((label || target).trim()));
  }

  function buildCodexHtml(chapters, imgMap, opts) {
    const appTitle = db.settings?.appTitle || "Archivo";
    const dateLong = new Date().toLocaleDateString("es-ES", { year: "numeric", month: "long", day: "numeric" });
    const totalEntries = chapters.reduce((s, c) => s + c.entries.length, 0);
    const isDark = opts.style === "dark";
    const idx = opts.includeConns ? buildLinkIndex() : null;
    const isSingle = opts.scope === "current" && totalEntries === 1;

    const paletteCss = isDark ? `
      --p-bg: #14110e;
      --p-card: #1c1814;
      --p-card2: #26211b;
      --p-ink: #f1eadc;
      --p-body: #e8e0d0;
      --p-mute: #a89c88;
      --p-gold: #d7b770;
      --p-line: #3a3126;
      --p-grad-end: #1c1814;
      --p-quote-bg: rgba(201, 166, 94, 0.08);
    ` : `
      --p-bg: #f6f1e7;
      --p-card: #fcf9f2;
      --p-card2: #f1e9da;
      --p-ink: #1e1914;
      --p-body: #2c251d;
      --p-mute: #6d6150;
      --p-gold: #8c6928;
      --p-line: #d9ccb4;
      --p-grad-end: #fcf9f2;
      --p-quote-bg: rgba(140, 105, 40, 0.08);
    `;

    // Portada e Índice general
    let coverAndTocHtml = "";
    if (opts.coverToc && !isSingle) {
      const tocRows = chapters.map((ch, cIdx) => {
        const roman = toRoman(cIdx + 1);
        const chHead = ch.title ? `<div class="toc-ch"><span class="toc-rom">${roman}</span><strong>${esc(ch.title)}</strong></div>` : "";
        const entryLinks = ch.entries.map(e => `
          <a class="toc-entry" href="#entry-${esc(e.id)}">
            <span>${esc(e.name || "Sin nombre")}</span>
            <span class="toc-meta">${esc(typeLabel(e))}${e.year !== "" && e.year != null ? ` · ${esc(String(e.year))}` : ""}</span>
          </a>`).join("");
        return `<div class="toc-grp">${chHead}${entryLinks}</div>`;
      }).join("");

      const orderNames = { sidebar: "Orden de archivo [carpetas]", type: "Agrupado por tipo", year: "Orden cronológico" };
      coverAndTocHtml = `
        <section class="codex-cover">
          <div class="cover-kicker">CÓDICE DE ARCHIVO · ${esc(dateLong.toUpperCase())}</div>
          <h1>${esc(appTitle)}</h1>
          <div class="cover-rule">◆</div>
          <p class="cover-sub">${totalEntries} ficha${totalEntries === 1 ? "" : "s"} · ${chapters.length} ${chapters.length === 1 ? "sección" : "capítulos"} · ${esc(orderNames[opts.order] || "")}</p>
        </section>
        <section class="codex-toc">
          <h2>Índice general</h2>
          ${tocRows}
        </section>`;
    }

    // Capítulos y fichas
    const bodySections = chapters.map((ch, cIdx) => {
      const roman = toRoman(cIdx + 1);
      const chapterBanner = (!isSingle && ch.title) ? `
        <section class="chapter-divider">
          <div class="chapter-num">CAPÍTULO ${roman}</div>
          <h2>${esc(ch.title)}</h2>
          ${ch.subtitle ? `<p>${esc(ch.subtitle)}</p>` : ""}
          <div class="gold-rule"></div>
        </section>` : "";

      const entriesHtml = ch.entries.map(e => {
        const tObj = getType(e);
        const imgUrl = e.img ? (imgMap.get(e.img) || "") : "";
        const imgPos = Number.isFinite(Number(e.imgPos)) ? Math.max(0, Math.min(100, Math.round(Number(e.imgPos)))) : 25;
        const aliases = parseAliases(e);
        const subParts = [tObj.label];
        if (aliases.length) subParts.push(aliases.join(", "));
        const tags = String(e.tags || "").split(",").map(s => s.trim()).filter(Boolean);

        const blocksHtml = (e.contentBlocks || []).map(b => {
          if (!b) return "";
          const bTitle = b.title ? `<h3>${renderCleanRichForPrint(b.title)}</h3>` : "";
          let inner = "";
          if (b.type === "text") {
            inner = `<div class="blk-text">${renderCleanRichForPrint(b.text || "")}</div>`;
          } else if (b.type === "image") {
            const src = b.src ? (imgMap.get(b.src) || "") : "";
            inner = src ? `<figure class="blk-fig"><img src="${src}" alt="${esc(b.alt || b.title || "")}">${b.caption ? `<figcaption>${esc(b.caption)}</figcaption>` : ""}</figure>` : "";
          } else if (b.type === "gallery") {
            const imgs = (b.images || []).map(im => {
              const src = im?.src ? (imgMap.get(im.src) || "") : "";
              return src ? `<figure><img src="${src}" alt="${esc(im.alt || "")}">${im.caption ? `<figcaption>${esc(im.caption)}</figcaption>` : ""}</figure>` : "";
            }).filter(Boolean).join("");
            inner = imgs ? `<div class="blk-gallery">${imgs}</div>` : "";
          } else if (b.type === "video" || b.type === "audio" || b.type === "model3d") {
            const labels = { video: "Vídeo adjunto", audio: "Pista de audio", model3d: "Modelo 3D interactivo" };
            inner = b.src ? `<div class="blk-media-note"><strong>${labels[b.type]}:</strong> <code>${esc(b.src)}</code>${b.caption ? ` — ${esc(b.caption)}` : ""}</div>` : "";
          } else if (b.type === "quote") {
            inner = `<blockquote class="blk-quote">${esc(b.text || "")}${b.source ? `<cite>— ${esc(b.source)}</cite>` : ""}</blockquote>`;
          } else if (b.type === "table") {
            const rows = (b.rows || []).map((row, rIdx) => `<tr>${(row || []).map(c => rIdx === 0 ? `<th>${esc(c)}</th>` : `<td>${esc(c)}</td>`).join("")}</tr>`).join("");
            inner = rows ? `<table class="blk-table"><tbody>${rows}</tbody></table>` : "";
          }
          if (!bTitle && !inner) return "";
          return `<section class="codex-block">${bTitle}${inner}</section>`;
        }).filter(Boolean).join("");

        let connsHtml = "";
        if (opts.includeConns && idx) {
          const conns = computeConnectionsForEntry(e, idx);
          const rels = collectEntryRelations(e, idx);
          const parts = [];
          if (conns.backlinks.length) parts.push(`<strong>Mencionada en:</strong> ${conns.backlinks.map(x => esc(x.entry.name || "Sin nombre")).join(", ")}`);
          if (rels.length) parts.push(`<strong>Relaciones:</strong> ${rels.map(r => `${esc(r.target.name || "Sin nombre")} [${esc(r.label)}]`).join(", ")}`);
          if (conns.outgoing.length) parts.push(`<strong>Referencias:</strong> ${conns.outgoing.map(o => esc(o.entry.name || "Sin nombre")).join(", ")}`);
          if (parts.length) {
            connsHtml = `<footer class="entry-conns">${parts.map(p => `<div>${p}</div>`).join("")}</footer>`;
          }
        }

        return `
          <article class="codex-entry${opts.pageBreak ? " page-break" : ""}" id="entry-${esc(e.id)}">
            <header class="entry-hero${imgUrl ? " has-img" : ""}">
              ${imgUrl ? `<img class="entry-hero-img" src="${imgUrl}" alt="" style="object-position:50% ${imgPos}%"><div class="entry-hero-grad"></div>` : ""}
              <div class="entry-hero-kicker">${esc(appTitle)} · ${esc(tObj.label)}</div>
              <div class="entry-hero-head">
                ${e.year !== "" && e.year != null ? `<div class="entry-year">${esc(String(e.year))}</div>` : ""}
                <h2 class="entry-title">${esc(e.name || "Sin nombre")}</h2>
                <div class="entry-sub">${esc(subParts.join(" · "))}</div>
                ${tags.length ? `<div class="entry-tags">${tags.map(t => `<span>${esc(t)}</span>`).join("")}</div>` : ""}
              </div>
            </header>
            <div class="entry-body-wrap">
              ${(e.body || "").trim() ? `<div class="entry-body">${renderCleanBodyForPrint(e.body)}</div>` : ""}
              ${blocksHtml ? `<div class="gold-rule"></div>${blocksHtml}` : ""}
              ${imgUrl && e.imgCaption ? `<p class="entry-credit"><strong>Fondo:</strong> ${esc(e.imgCaption)}</p>` : ""}
              ${connsHtml}
            </div>
          </article>`;
      }).join("");

      return chapterBanner + entriesHtml;
    }).join("");

    // Apéndice de cronología opcional
    let timelineAppendix = "";
    if (opts.includeTimelines && Array.isArray(db.timelines) && db.timelines.length) {
      const tlsHtml = db.timelines.map(tl => {
        const sorted = [...(tl.events || [])].sort((a, b) => a.a - b.a || a.b - b.b);
        if (!sorted.length) return "";
        const rows = sorted.map(ev => {
          const span = ev.t === "m" ? `${formatYearFull(ev.a)} – ${formatYearFull(ev.b)}` : formatYearFull(ev.a);
          return `<tr><td class="tl-yr">${esc(span)}</td><td><strong>${esc(ev.title || "Sin título")}</strong>${ev.desc ? `<div class="tl-desc">${renderCleanBodyForPrint(ev.desc)}</div>` : ""}</td></tr>`;
        }).join("");
        return `
          <div class="tl-block">
            <h3>${esc(tl.name || "Línea temporal")} <span>[${esc(formatYearFull(tl.from))} – ${esc(formatYearFull(tl.to))}]</span></h3>
            <table class="blk-table"><tbody>${rows}</tbody></table>
          </div>`;
      }).filter(Boolean).join("");
      if (tlsHtml) {
        timelineAppendix = `
          <section class="codex-appendix page-break">
            <div class="chapter-num">APÉNDICE</div>
            <h2>Cronología del universo</h2>
            <div class="gold-rule"></div>
            ${tlsHtml}
          </section>`;
      }
    }

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>${esc(appTitle)} — Códice</title>
<style>
  :root { ${paletteCss} }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
  @page { size: A4; margin: 14mm 14mm 16mm; }
  body {
    margin: 0;
    background: var(--p-bg);
    color: var(--p-ink);
    font: 15.5px/1.72 "Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif;
  }
  .print-bar {
    position: sticky; top: 0; z-index: 50;
    display: flex; align-items: center; justify-content: space-between; gap: 12px;
    padding: 10px 20px;
    background: #171410; color: #f1eadc; border-bottom: 1px solid #3a3126;
    font-family: Bahnschrift, "Segoe UI", Arial, sans-serif; font-size: 13px;
  }
  .print-bar-acts { display: flex; gap: 8px; }
  .print-bar button {
    cursor: pointer; border-radius: 999px; padding: 7px 15px; font: 600 13px Bahnschrift, "Segoe UI", Arial, sans-serif;
    border: 1px solid #4a3f2f; background: transparent; color: #f1eadc;
  }
  .print-bar button.primary { background: linear-gradient(180deg, #e0c27c, #c49e52); color: #16120d; border-color: #e6cb8b; }
  .codex-sheet { max-width: 820px; margin: 24px auto 60px; padding: 0 20px; }
  .codex-cover {
    text-align: center; padding: 90px 28px 70px;
    border: 1px solid var(--p-line); border-radius: 16px; background: var(--p-card);
    margin-bottom: 28px; page-break-after: always; break-after: page;
  }
  .cover-kicker { font-size: 11.5px; letter-spacing: 0.26em; color: var(--p-gold); margin-bottom: 14px; }
  .codex-cover h1 { margin: 0; font-size: 46px; line-height: 1.12; font-weight: 600; }
  .cover-rule { margin: 22px 0; color: var(--p-gold); font-size: 13px; letter-spacing: 0.5em; }
  .cover-sub { margin: 0; color: var(--p-mute); font-size: 15px; }
  .codex-toc {
    padding: 28px 34px; border: 1px solid var(--p-line); border-radius: 16px; background: var(--p-card);
    margin-bottom: 28px; page-break-after: always; break-after: page;
  }
  .codex-toc h2 { margin: 0 0 18px; font-size: 26px; color: var(--p-gold); border-bottom: 1px solid var(--p-line); padding-bottom: 8px; }
  .toc-grp { margin-bottom: 16px; }
  .toc-ch { display: flex; align-items: baseline; gap: 10px; margin-bottom: 6px; color: var(--p-gold); font-size: 15px; }
  .toc-rom { font-size: 12px; letter-spacing: 0.14em; opacity: 0.8; }
  .toc-entry {
    display: flex; justify-content: space-between; gap: 12px; padding: 4px 0 4px 20px;
    color: var(--p-ink); text-decoration: none; border-bottom: 1px dotted var(--p-line); font-size: 14px;
  }
  .toc-meta { color: var(--p-mute); font-size: 12px; white-space: nowrap; }
  .chapter-divider {
    text-align: center; padding: 42px 24px 26px; margin: 28px 0 20px;
    page-break-before: always; break-before: page;
  }
  .chapter-num { font-size: 11.5px; letter-spacing: 0.28em; color: var(--p-gold); margin-bottom: 6px; }
  .chapter-divider h2, .codex-appendix h2 { margin: 0; font-size: 32px; font-weight: 600; }
  .chapter-divider p { margin: 6px 0 0; color: var(--p-mute); font-style: italic; }
  .gold-rule {
    height: 1px; margin: 22px 0;
    background: linear-gradient(to right, transparent, var(--p-gold) 20%, var(--p-gold) 80%, transparent);
    opacity: 0.55;
  }
  .codex-entry {
    background: var(--p-card); border: 1px solid var(--p-line); border-radius: 16px;
    overflow: hidden; margin-bottom: 26px;
  }
  .page-break { page-break-before: always; break-before: page; }
  .codex-entry:first-of-type { page-break-before: auto; break-before: auto; }
  .entry-hero { position: relative; min-height: 120px; display: flex; flex-direction: column; justify-content: space-between; overflow: hidden; }
  .entry-hero.has-img { min-height: 310px; }
  .entry-hero-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
  .entry-hero-grad {
    position: absolute; inset: 0;
    background: linear-gradient(to bottom, rgba(20,17,14,0.30) 0%, rgba(20,17,14,0.06) 28%, rgba(28,24,20,0.72) 74%, var(--p-grad-end) 100%);
  }
  .entry-hero-kicker {
    position: relative; z-index: 2; padding: 16px 32px 0;
    font-size: 10.5px; letter-spacing: 0.24em; text-transform: uppercase;
    color: ${isDark ? "rgba(235,217,176,0.82)" : "var(--p-gold)"};
    ${isDark ? "text-shadow: 0 1px 8px rgba(0,0,0,0.8);" : ""}
  }
  .entry-hero.has-img .entry-hero-kicker { color: rgba(242,226,188,0.92); text-shadow: 0 1px 8px rgba(0,0,0,0.8); }
  .entry-hero-head { position: relative; z-index: 2; padding: 42px 32px 14px; }
  .entry-hero.has-img .entry-hero-head { padding-top: 84px; }
  .entry-year { font-size: 13.5px; letter-spacing: 0.26em; color: var(--p-gold); margin-bottom: 4px; }
  .entry-hero.has-img .entry-year { color: #e8cf90; text-shadow: 0 1px 8px rgba(0,0,0,0.8); }
  .entry-title { margin: 0 0 6px; font-size: 32px; line-height: 1.12; font-weight: 600; color: var(--p-ink); }
  .entry-hero.has-img .entry-title { color: ${isDark ? "#f6f0e4" : "#1e1914"}; ${isDark ? "text-shadow: 0 2px 14px rgba(0,0,0,0.8);" : "text-shadow: 0 1px 12px rgba(252,249,242,0.9);"} }
  .entry-sub { font-size: 16px; color: var(--p-gold); }
  .entry-tags { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 8px; }
  .entry-tags span {
    font-family: Bahnschrift, "Segoe UI", Arial, sans-serif; font-size: 10.5px;
    padding: 2px 8px; border-radius: 999px; border: 1px solid var(--p-line); color: var(--p-mute); background: var(--p-card2);
  }
  .entry-body-wrap { padding: 10px 32px 28px; }
  .entry-body { color: var(--p-body); font-size: 15.5px; line-height: 1.74; }
  .codex-block { margin: 18px 0; break-inside: avoid; }
  .codex-block h3 { margin: 0 0 8px; font-size: 19px; color: var(--p-gold); font-weight: 600; }
  .blk-text { color: var(--p-body); }
  .blk-fig { margin: 0; }
  .blk-fig img { display: block; max-width: 100%; max-height: 440px; object-fit: contain; border-radius: 8px; border: 1px solid var(--p-line); }
  .blk-fig figcaption, .blk-gallery figcaption { margin-top: 5px; font-size: 12.5px; color: var(--p-mute); font-style: italic; }
  .blk-gallery { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; }
  .blk-gallery figure { margin: 0; break-inside: avoid; }
  .blk-gallery img { display: block; width: 100%; height: 180px; object-fit: cover; border-radius: 8px; border: 1px solid var(--p-line); }
  .blk-media-note { padding: 10px 14px; border: 1px dashed var(--p-line); border-radius: 8px; background: var(--p-card2); font-size: 13px; color: var(--p-mute); }
  .blk-media-note code { color: var(--p-gold); font-size: 12px; }
  .blk-quote { margin: 0; padding: 12px 16px; border-left: 3px solid var(--p-gold); background: var(--p-quote-bg); font-style: italic; border-radius: 0 8px 8px 0; }
  .blk-quote cite { display: block; margin-top: 6px; font-style: normal; font-size: 13px; color: var(--p-mute); }
  .blk-table { width: 100%; border-collapse: collapse; font-size: 13.5px; }
  .blk-table th, .blk-table td { border: 1px solid var(--p-line); padding: 7px 10px; text-align: left; vertical-align: top; }
  .blk-table th { background: var(--p-card2); color: var(--p-gold); font-weight: 600; }
  .entry-credit { margin: 14px 0 4px; font-size: 12.5px; font-style: italic; color: var(--p-mute); }
  .entry-conns { margin-top: 16px; padding-top: 12px; border-top: 1px solid var(--p-line); font-size: 12.5px; color: var(--p-mute); display: flex; flex-direction: column; gap: 4px; }
  .codex-appendix { padding: 10px 0; }
  .tl-block { margin-bottom: 22px; }
  .tl-block h3 { margin: 0 0 8px; font-size: 20px; color: var(--p-gold); }
  .tl-block h3 span { font-size: 13px; color: var(--p-mute); font-weight: 400; }
  .tl-yr { width: 120px; white-space: nowrap; color: var(--p-gold); font-weight: 600; }
  .tl-desc { margin-top: 3px; font-size: 13px; color: var(--p-mute); }
  @media print {
    .print-bar { display: none !important; }
    .codex-sheet { max-width: none; margin: 0; padding: 0; }
    .codex-entry, .codex-cover, .codex-toc { border-radius: 10px; }
  }
</style>
</head>
<body>
  <div class="print-bar">
    <span><strong>${esc(appTitle)}</strong> · Vista previa de Códice [${totalEntries} ficha${totalEntries === 1 ? "" : "s"}]</span>
    <div class="print-bar-acts">
      <button type="button" id="codex-dl">Descargar HTML</button>
      <button type="button" class="primary" onclick="window.print()">Imprimir / Guardar PDF</button>
    </div>
  </div>
  <main class="codex-sheet">
    ${coverAndTocHtml}
    ${bodySections}
    ${timelineAppendix}
  </main>
  <script>
    document.getElementById("codex-dl")?.addEventListener("click", function() {
      const html = "<!doctype html>\\n" + document.documentElement.outerHTML;
      const blob = new Blob([html], { type: "text/html;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = ${JSON.stringify((appTitle.toLowerCase().replace(/[^a-z0-9]+/gi, "-") || "archivo") + "-codice.html")};
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    });
  <\/script>
</body>
</html>`;
  }

  function openPdfExportModal() {
    const existing = document.querySelector(".modal-bg");
    if (existing) existing.remove();

    const curEntry = byId(cur);
    const folders = buildFolderTreeList();
    const hasTimelines = Array.isArray(db.timelines) && db.timelines.some(t => (t.events || []).length > 0);

    const bg = document.createElement("div");
    bg.className = "modal-bg";
    bg.innerHTML = `
      <div class="modal-box wide pdf-modal" role="dialog" aria-modal="true" aria-label="Exportar Códice a PDF">
        <h3>Exportar Códice a PDF</h3>
        <p class="modal-desc" style="margin-bottom:10px">Genera un documento maquetado listo para guardar como PDF [con portadas degradadas, encuadre y galerías].</p>

        <label for="pdf-scope">Alcance</label>
        <select id="pdf-scope">
          <option value="all">Proyecto completo [${db.entries.length} ficha${db.entries.length === 1 ? "" : "s"}]</option>
          ${folders.length ? `<option value="folder">Una carpeta específica [con subcarpetas]</option>` : ""}
          ${curEntry ? `<option value="current">Solo la ficha actual [«${esc(curEntry.name || "Sin nombre")}»]</option>` : ""}
        </select>

        <div id="pdf-folder-wrap" hidden>
          <label for="pdf-folder">Carpeta a exportar</label>
          <select id="pdf-folder">
            ${folders.map(f => `<option value="${esc(f.id)}">${"— ".repeat(f.depth)}${esc(f.name)}</option>`).join("")}
          </select>
        </div>

        <div class="grid-2" style="margin-top:4px">
          <div>
            <label for="pdf-order">Orden del contenido</label>
            <select id="pdf-order">
              <option value="sidebar">Mismo orden que la barra lateral [capítulos]</option>
              <option value="type">Agrupado por tipo de ficha</option>
              <option value="year">Orden cronológico [por año]</option>
            </select>
          </div>
          <div>
            <label for="pdf-style">Estilo visual del PDF</label>
            <select id="pdf-style">
              <option value="dark">Editorial oscuro [lectura en pantalla]</option>
              <option value="light">Editorial claro [ahorro de tinta]</option>
            </select>
          </div>
        </div>

        <div class="pdf-checks">
          <label class="field-check"><input type="checkbox" id="pdf-break" checked><span>Cada ficha empieza en página nueva</span></label>
          <label class="field-check"><input type="checkbox" id="pdf-toc" checked><span>Incluir portada general e índice de capítulos</span></label>
          <label class="field-check"><input type="checkbox" id="pdf-conns" checked><span>Mostrar conexiones y backlinks al pie de cada ficha</span></label>
          ${hasTimelines ? '<label class="field-check"><input type="checkbox" id="pdf-tl" checked><span>Añadir apéndice cronológico al final</span></label>' : ""}
        </div>

        <div class="row" style="margin-top:16px;justify-content:flex-end">
          <button type="button" class="ghost" id="pdf-cancel">Cancelar</button>
          <button type="button" id="pdf-go">Generar vista previa PDF</button>
        </div>
      </div>`;

    const scopeSel = bg.querySelector("#pdf-scope");
    const folderWrap = bg.querySelector("#pdf-folder-wrap");
    const orderSel = bg.querySelector("#pdf-order");
    const syncUi = () => {
      folderWrap.hidden = scopeSel.value !== "folder";
      orderSel.disabled = scopeSel.value === "current";
    };
    scopeSel.onchange = syncUi;
    syncUi();

    bg.addEventListener("click", ev => { if (ev.target === bg) bg.remove(); });
    bg.querySelector("#pdf-cancel").onclick = () => bg.remove();
    bg.querySelector("#pdf-go").onclick = async () => {
      const goBtn = bg.querySelector("#pdf-go");
      goBtn.disabled = true;
      goBtn.textContent = "Maquetando códice…";
      const opts = {
        scope: scopeSel.value,
        folderId: bg.querySelector("#pdf-folder")?.value || "",
        order: orderSel.value,
        style: bg.querySelector("#pdf-style").value,
        pageBreak: bg.querySelector("#pdf-break").checked,
        coverToc: bg.querySelector("#pdf-toc").checked,
        includeConns: bg.querySelector("#pdf-conns").checked,
        includeTimelines: Boolean(bg.querySelector("#pdf-tl")?.checked) && scopeSel.value !== "current"
      };
      try {
        const chapters = collectCodexChapters(opts.scope, opts.folderId, opts.order);
        const total = chapters.reduce((s, c) => s + c.entries.length, 0);
        if (!total) {
          showToast("No hay fichas en el alcance seleccionado");
          goBtn.disabled = false;
          goBtn.textContent = "Generar vista previa PDF";
          return;
        }
        const imgMap = await resolveCodexImages(chapters);
        const html = buildCodexHtml(chapters, imgMap, opts);
        bg.remove();

        const win = window.open("", "_blank");
        if (win) {
          win.document.open();
          win.document.write(html);
          win.document.close();
          showToast("Códice listo · Pulsa «Imprimir / Guardar PDF»");
        } else {
          // Respaldo automático si el navegador bloquea ventanas emergentes
          const blob = new Blob([html], { type: "text/html;charset=utf-8" });
          const dateStr = new Date().toISOString().slice(0, 10);
          downloadBlob(blob, `archivo-codice-${dateStr}.html`);
          showToast("Códice descargado en .html [ábrelo y pulsa Ctrl+P → Guardar como PDF]");
        }
      } catch (err) {
        showToast("Error generando el códice PDF");
        goBtn.disabled = false;
        goBtn.textContent = "Generar vista previa PDF";
      }
    };

    document.body.appendChild(bg);
  }

  window.openPdfExportModal = openPdfExportModal;
})();
