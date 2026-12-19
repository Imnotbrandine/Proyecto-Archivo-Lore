/* =====================================================================
   11. GESTOR DE TIPOS PERSONALIZADOS [ICONOS, EMOJIS, SVG Y CONTRASTE]
   ===================================================================== */
const SUGGESTED_TYPE_TEMPLATES = {
  personaje: {
    templateBody: "",
    templateBlocks: [
      { type: "table", title: "Ficha rápida", rows: [["Facción", ""], ["Rol / Rango", ""], ["Especie", ""], ["Estado", ""]] },
      { type: "text", title: "Historia y trasfondo", text: "" },
      { type: "text", title: "Personalidad y rasgos", text: "" },
      { type: "gallery", title: "Referencias visuales" }
    ]
  },
  lugar: {
    templateBody: "",
    templateBlocks: [
      { type: "table", title: "Datos geográficos", rows: [["Sistema / Región", ""], ["Clima / Entorno", ""], ["Facción dominante", ""], ["Población", ""]] },
      { type: "text", title: "Historia y geografía", text: "" },
      { type: "text", title: "Puntos de interés", text: "" },
      { type: "gallery", title: "Vistas y paisajes" }
    ]
  },
  nave: {
    templateBody: "",
    templateBlocks: [
      { type: "table", title: "Especificaciones técnicas", rows: [["Clase", ""], ["Astillero / Facción", ""], ["Eslora", ""], ["Tripulación", ""], ["Armamento", ""]] },
      { type: "text", title: "Historial de servicio", text: "" },
      { type: "image", title: "Plano o perfil" }
    ]
  },
  faccion: {
    templateBody: "",
    templateBlocks: [
      { type: "table", title: "Estructura", rows: [["Liderazgo", ""], ["Sede / Capital", ""], ["Ideología", ""], ["Aliados / Rivales", ""]] },
      { type: "text", title: "Origen y doctrina", text: "" },
      { type: "quote", title: "Lema o proclama", text: "", source: "" }
    ]
  },
  tecnologia: {
    templateBody: "",
    templateBlocks: [
      { type: "table", title: "Ficha técnica", rows: [["Origen", ""], ["Nivel / Era", ""], ["Uso principal", ""], ["Limitaciones", ""]] },
      { type: "text", title: "Funcionamiento", text: "" },
      { type: "text", title: "Impacto en el universo", text: "" }
    ]
  },
  especie: {
    templateBody: "",
    templateBlocks: [
      { type: "table", title: "Biología y cultura", rows: [["Mundo natal", ""], ["Esperanza de vida", ""], ["Rasgo distintivo", ""], ["Idioma", ""]] },
      { type: "text", title: "Fisiología y evolución", text: "" },
      { type: "text", title: "Sociedad y costumbres", text: "" }
    ]
  },
  evento: {
    templateBody: "",
    templateBlocks: [
      { type: "table", title: "Resumen histórico", rows: [["Fecha / Era", ""], ["Ubicación", ""], ["Bandos implicados", ""], ["Resultado", ""]] },
      { type: "text", title: "Desarrollo de los hechos", text: "" },
      { type: "text", title: "Consecuencias", text: "" }
    ]
  }
};

function openTypesManagerModal() {
  const existing = document.querySelector(".modal-bg");
  if (existing) existing.remove();

  const bg = document.createElement("div");
  bg.className = "modal-bg";

  const draw = () => {
    const types = getSortedTypes();
    const rows = types.map((t, idx) => {
      const cnt = db.entries.filter(e => e.typeId === t.id).length;
      const isOtro = t.id === "otro";
      return `
        <div class="type-mgr-row">
          <span class="type-mgr-badge" style="background:${esc(t.iconColor)};color:${badgeFg(t.iconColor)}">${renderTypeIcon(t, 15)}</span>
          <span class="type-mgr-name" style="color:${esc(typeTextColor(t))}">${esc(t.label)}</span>
          <span class="type-mgr-cnt">${cnt} ficha${cnt === 1 ? "" : "s"}${Array.isArray(t.templateBlocks) && t.templateBlocks.length ? ` · plantilla [${t.templateBlocks.length}]` : ""}</span>
          <div class="type-mgr-acts">
            <button type="button" class="ghost" data-tm-up="${esc(t.id)}"${idx === 0 ? " disabled" : ""} title="Subir">↑</button>
            <button type="button" class="ghost" data-tm-dn="${esc(t.id)}"${idx === types.length - 1 ? " disabled" : ""} title="Bajar">↓</button>
            <button type="button" class="ghost" data-tm-ed="${esc(t.id)}" title="Editar tipo">✎</button>
            <button type="button" class="ghost" data-tm-del="${esc(t.id)}"${isOtro ? " disabled" : ""} title="Eliminar tipo">×</button>
          </div>
        </div>`;
    }).join("");

    bg.innerHTML = `
      <div class="modal-box wide" role="dialog" aria-modal="true" aria-label="Gestionar tipos de ficha">
        <h3>Tipos de ficha</h3>
        <p class="meta" style="margin:0 0 8px">Personaliza iconos, emojis o SVG propio y los colores de cada tipo sobre el tema oscuro.</p>
        <div class="type-mgr-list">${rows}</div>
        <div class="row" style="justify-content:space-between;margin-top:12px">
          <button type="button" class="ghost" id="tm-reset">Restablecer 8 base</button>
          <div class="row" style="margin-top:0">
            <button type="button" id="tm-new">+ Nuevo tipo</button>
            <button type="button" class="ghost" id="tm-close">Cerrar</button>
          </div>
        </div>
      </div>`;

    bg.querySelector("#tm-close").onclick = () => bg.remove();
    bg.querySelector("#tm-new").onclick = () => {
      bg.remove();
      openTypeEditorModal(null, () => openTypesManagerModal());
    };
    bg.querySelector("#tm-reset").onclick = () => {
      if (!confirm("¿Restablecer los 8 tipos base a sus iconos y colores por defecto? Tus tipos personalizados se mantendrán.")) return;
      DEFAULT_ENTRY_TYPES.forEach(def => {
        const hit = db.entryTypes.find(x => x.id === def.id);
        if (hit) Object.assign(hit, { ...def });
        else db.entryTypes.push({ ...def });
      });
      db.entryTypes.sort((a, b) => a.order - b.order);
      db.entries.forEach(e => { e.type = typeLabel(e); });
      scheduleSave(true);
      refreshTypeFilterSelect();
      render();
      draw();
      showToast("Tipos base restablecidos");
    };

    bg.querySelectorAll("[data-tm-up]").forEach(btn => {
      btn.onclick = () => {
        const list = getSortedTypes();
        const i = list.findIndex(x => x.id === btn.dataset.tmUp);
        if (i > 0) {
          const tmp = list[i - 1]; list[i - 1] = list[i]; list[i] = tmp;
          list.forEach((x, idx) => { x.order = idx * 10; });
          db.entryTypes = list;
          scheduleSave();
          refreshTypeFilterSelect();
          render();
          draw();
        }
      };
    });
    bg.querySelectorAll("[data-tm-dn]").forEach(btn => {
      btn.onclick = () => {
        const list = getSortedTypes();
        const i = list.findIndex(x => x.id === btn.dataset.tmDn);
        if (i !== -1 && i < list.length - 1) {
          const tmp = list[i + 1]; list[i + 1] = list[i]; list[i] = tmp;
          list.forEach((x, idx) => { x.order = idx * 10; });
          db.entryTypes = list;
          scheduleSave();
          refreshTypeFilterSelect();
          render();
          draw();
        }
      };
    });
    bg.querySelectorAll("[data-tm-ed]").forEach(btn => {
      btn.onclick = () => {
        const t = getType(btn.dataset.tmEd);
        bg.remove();
        openTypeEditorModal(t, () => openTypesManagerModal());
      };
    });
    bg.querySelectorAll("[data-tm-del]").forEach(btn => {
      btn.onclick = () => {
        const target = getType(btn.dataset.tmDel);
        if (target.id === "otro") return;
        const used = db.entries.filter(e => e.typeId === target.id);
        if (!used.length) {
          if (!confirm(`¿Eliminar el tipo «${target.label}»?`)) return;
          db.entryTypes = db.entryTypes.filter(x => x.id !== target.id);
          scheduleSave(true);
          refreshTypeFilterSelect();
          render();
          draw();
          showToast("Tipo eliminado");
          return;
        }
        const others = getSortedTypes().filter(x => x.id !== target.id);
        bg.innerHTML = `
          <div class="modal-box" role="dialog" aria-modal="true" aria-label="Reasignar fichas">
            <h3>Reasignar fichas antes de eliminar</h3>
            <p class="meta" style="margin:0 0 10px">Hay <strong>${used.length}</strong> ficha${used.length === 1 ? "" : "s"} usando «${esc(target.label)}». Elige a qué tipo pasarlas:</p>
            <label for="tr-reassign">Nuevo tipo</label>
            <select id="tr-reassign">${others.map(o => `<option value="${esc(o.id)}"${o.id === "otro" ? " selected" : ""}>${esc(o.label)}</option>`).join("")}</select>
            <div class="row" style="margin-top:16px;justify-content:flex-end">
              <button type="button" class="ghost" id="tr-cancel">Cancelar</button>
              <button type="button" class="danger" id="tr-confirm">Reasignar y eliminar</button>
            </div>
          </div>`;
        bg.querySelector("#tr-cancel").onclick = draw;
        bg.querySelector("#tr-confirm").onclick = () => {
          const destId = bg.querySelector("#tr-reassign").value || "otro";
          const dest = getType(destId);
          used.forEach(e => { e.typeId = dest.id; e.type = dest.label; });
          db.entryTypes = db.entryTypes.filter(x => x.id !== target.id);
          scheduleSave(true);
          refreshTypeFilterSelect();
          render();
          draw();
          showToast(`Fichas movidas a «${dest.label}»`);
        };
      };
    });
  };

  bg.onclick = ev => { if (ev.target === bg) bg.remove(); };
  document.body.appendChild(bg);
  draw();
}

function openTypeEditorModal(existingType, onDone) {
  const isNew = !existingType;
  const draft = existingType ? {
    ...existingType,
    templateBody: existingType.templateBody || "",
    templateBlocks: Array.isArray(existingType.templateBlocks)
      ? JSON.parse(JSON.stringify(existingType.templateBlocks))
      : []
  } : {
    id: "tipo_" + uid(),
    label: "",
    iconKind: "svg",
    iconValue: "Planeta",
    iconColor: "#38bdf8",
    textColor: "#38bdf8",
    linkColors: true,
    order: (getSortedTypes().reduce((m, x) => Math.max(m, x.order || 0), -10)) + 10,
    isBase: false,
    templateBody: "",
    templateBlocks: []
  };

  const bg = document.createElement("div");
  bg.className = "modal-bg";
  let iconSearch = "";

  const drawEditor = () => {
    const filteredIcons = ICON_LIBRARY.filter(ic =>
      !iconSearch || normFold(ic.key + " " + ic.tags).includes(normFold(iconSearch))
    );

    const iconTabBody = draft.iconKind === "svg" ? `
      <input id="te-ic-search" type="search" value="${esc(iconSearch)}" placeholder="Buscar icono [planeta, arma, libro…]">
      <div class="icon-grid">
        ${filteredIcons.map(ic => `
          <button type="button" class="icon-pick-btn${draft.iconValue === ic.key ? " on" : ""}" data-ic-key="${esc(ic.key)}" title="${esc(ic.key)}">
            ${icon(ic.key, 19)}
          </button>`).join("") || '<span class="meta" style="grid-column:1/-1;padding:6px">Sin coincidencias</span>'}
      </div>` : draft.iconKind === "emoji" ? `
      <input id="te-emoji" value="${esc(draft.iconValue)}" placeholder="Pega un emoji, ej. 🪐" maxlength="8">
      <div class="emoji-presets">
        ${EMOJI_PRESETS.map(em => `<button type="button" data-em="${esc(em)}">${em}</button>`).join("")}
      </div>
      <div class="emoji-note">Los emojis conservan el color fijo del sistema; el color de icono solo afecta al fondo del badge y los subrayados.</div>` : `
      <textarea id="te-svg" style="min-height:92px;font-family:ui-monospace,Menlo,monospace;font-size:12px" placeholder='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="8"/></svg>'>${esc(draft.iconValue.startsWith("<svg") ? draft.iconValue : "")}</textarea>
      <div class="emoji-note">El SVG se sanitiza automáticamente al guardar [sin scripts ni atributos inseguros].</div>`;

    const effectiveText = draft.linkColors ? draft.iconColor : draft.textColor;
    const ratio = contrastRatio(effectiveText, "#171428");
    const cCls = ratio >= 4.5 ? "ok" : (ratio >= 3 ? "warn" : "bad");
    const cLabel = ratio >= 4.5 ? `Contraste ${ratio.toFixed(2)}:1 [AA]` : `Contraste ${ratio.toFixed(2)}:1 [bajo]`;

    bg.innerHTML = `
      <div class="modal-box wide" role="dialog" aria-modal="true" aria-label="${isNew ? "Nuevo tipo" : "Editar tipo"}">
        <h3>${isNew ? "Nuevo tipo de ficha" : "Editar tipo"}</h3>
        <label for="te-label">Nombre del tipo</label>
        <input id="te-label" value="${esc(draft.label)}" placeholder="Ej. Artefacto, Organización, Planeta…">

        <label style="margin-top:12px">Icono</label>
        <div class="tp-tabs">
          <button type="button" class="${draft.iconKind === "svg" ? "on" : ""}" data-tab-k="svg">Iconos SVG</button>
          <button type="button" class="${draft.iconKind === "emoji" ? "on" : ""}" data-tab-k="emoji">Emoji</button>
          <button type="button" class="${draft.iconKind === "custom" ? "on" : ""}" data-tab-k="custom">SVG propio</button>
        </div>
        ${iconTabBody}

        <label class="field-check" style="margin-top:12px">
          <input id="te-link" type="checkbox"${draft.linkColors ? " checked" : ""}>
          <span>Vincular color de icono y nombre</span>
        </label>
        <div class="color-pair">
          <div>
            <label for="te-ic-col" style="margin:4px 0">Color de icono</label>
            <div class="color-box">
              <input id="te-ic-col" type="color" value="${esc(draft.iconColor)}">
              <input id="te-ic-hex" type="text" value="${esc(draft.iconColor)}" maxlength="7">
            </div>
          </div>
          <div>
            <label for="te-tx-col" style="margin:4px 0">Color de nombre</label>
            <div class="color-box">
              <input id="te-tx-col" type="color" value="${esc(effectiveText)}"${draft.linkColors ? " disabled" : ""}>
              <input id="te-tx-hex" type="text" value="${esc(effectiveText)}" maxlength="7"${draft.linkColors ? " disabled" : ""}>
            </div>
          </div>
        </div>

        <div class="type-preview" id="te-preview">
          <div class="type-preview-left">
            <span class="type-mgr-badge" id="te-prev-badge" style="background:${esc(draft.iconColor)};color:${badgeFg(draft.iconColor)}">${renderTypeIcon(draft, 16)}</span>
            <span id="te-prev-name" style="color:${esc(effectiveText)}">${esc(draft.label || "Vista previa")}</span>
          </div>
          <span class="contrast-pill ${cCls}" id="te-prev-contrast">${cLabel}</span>
        </div>

        <div class="type-tpl-section">
          <div class="type-tpl-head">
            <div>
              <strong>Plantilla de ficha [opcional]</strong>
              <div class="emoji-note" style="margin-top:2px">Se aplica automáticamente al crear o elegir este tipo en una ficha vacía.</div>
            </div>
            ${SUGGESTED_TYPE_TEMPLATES[draft.id] ? '<button type="button" class="ghost" id="te-tpl-suggest" style="padding:4px 9px;font-size:11.5px">Cargar sugerida</button>' : ""}
          </div>
          <label for="te-tpl-body" style="margin-top:8px">Texto inicial de descripción [opcional]</label>
          <textarea id="te-tpl-body" style="min-height:54px;font-size:13px" placeholder="Ej. Resumen breve o estructura guía para la descripción…">${esc(draft.templateBody || "")}</textarea>
          <label style="margin-top:8px">Bloques de plantilla [${draft.templateBlocks.length}]</label>
          <div class="type-tpl-list">
            ${draft.templateBlocks.length ? draft.templateBlocks.map((tb, idx) => `
              <div class="type-tpl-row">
                <select data-tpl-type="${idx}" aria-label="Tipo de bloque">
                  <option value="text"${tb.type === "text" ? " selected" : ""}>Texto</option>
                  <option value="table"${tb.type === "table" ? " selected" : ""}>Tabla</option>
                  <option value="image"${tb.type === "image" ? " selected" : ""}>Imagen</option>
                  <option value="gallery"${tb.type === "gallery" ? " selected" : ""}>Galería</option>
                  <option value="video"${tb.type === "video" ? " selected" : ""}>Vídeo</option>
                  <option value="audio"${tb.type === "audio" ? " selected" : ""}>Audio</option>
                  <option value="model3d"${tb.type === "model3d" ? " selected" : ""}>Modelo 3D</option>
                  <option value="quote"${tb.type === "quote" ? " selected" : ""}>Cita</option>
                </select>
                <input data-tpl-title="${idx}" value="${esc(tb.title || "")}" placeholder="Título del bloque [ej. Historia, Especificaciones…]">
                <button type="button" class="ghost" data-tpl-up="${idx}"${idx === 0 ? " disabled" : ""} title="Subir">↑</button>
                <button type="button" class="ghost" data-tpl-dn="${idx}"${idx === draft.templateBlocks.length - 1 ? " disabled" : ""} title="Bajar">↓</button>
                <button type="button" class="ghost danger-text" data-tpl-del="${idx}" title="Quitar bloque">×</button>
              </div>`).join("") : '<div class="emoji-note">Sin bloques predefinidos todavía.</div>'}
          </div>
          <div class="row" style="margin-top:6px">
            <button type="button" class="ghost" id="te-tpl-add" style="padding:5px 10px;font-size:12px">+ Añadir bloque</button>
            ${draft.templateBlocks.length ? '<button type="button" class="ghost danger-text" id="te-tpl-clear" style="padding:5px 10px;font-size:12px">Vaciar plantilla</button>' : ""}
          </div>
        </div>

        <div class="row" style="margin-top:16px;justify-content:flex-end">
          <button type="button" class="ghost" id="te-cancel">Cancelar</button>
          <button type="button" id="te-save">${isNew ? "Crear tipo" : "Guardar cambios"}</button>
        </div>
      </div>`;

    const updatePreviewOnly = () => {
      const eff = draft.linkColors ? draft.iconColor : draft.textColor;
      const badge = bg.querySelector("#te-prev-badge");
      const nameEl = bg.querySelector("#te-prev-name");
      const cp = bg.querySelector("#te-prev-contrast");
      if (badge) {
        badge.style.background = draft.iconColor;
        badge.style.color = badgeFg(draft.iconColor);
        badge.innerHTML = renderTypeIcon(draft, 16);
      }
      if (nameEl) {
        nameEl.textContent = draft.label || "Vista previa";
        nameEl.style.color = eff;
      }
      if (cp) {
        const r = contrastRatio(eff, "#171428");
        cp.className = "contrast-pill " + (r >= 4.5 ? "ok" : (r >= 3 ? "warn" : "bad"));
        cp.textContent = r >= 4.5 ? `Contraste ${r.toFixed(2)}:1 [AA]` : `Contraste ${r.toFixed(2)}:1 [bajo]`;
      }
    };

    bg.querySelector("#te-label").oninput = ev => { draft.label = ev.target.value; updatePreviewOnly(); };
    bg.querySelectorAll("[data-tab-k]").forEach(b => {
      b.onclick = () => {
        draft.iconKind = b.dataset.tabK;
        if (draft.iconKind === "svg" && !PATH[draft.iconValue]) draft.iconValue = "Planeta";
        if (draft.iconKind === "emoji" && draft.iconValue.length > 8) draft.iconValue = "🪐";
        drawEditor();
      };
    });

    const icSearch = bg.querySelector("#te-ic-search");
    if (icSearch) {
      icSearch.oninput = ev => {
        iconSearch = ev.target.value;
        const grid = bg.querySelector(".icon-grid");
        const hits = ICON_LIBRARY.filter(ic => !iconSearch || normFold(ic.key + " " + ic.tags).includes(normFold(iconSearch)));
        grid.innerHTML = hits.map(ic => `
          <button type="button" class="icon-pick-btn${draft.iconValue === ic.key ? " on" : ""}" data-ic-key="${esc(ic.key)}" title="${esc(ic.key)}">
            ${icon(ic.key, 19)}
          </button>`).join("") || '<span class="meta" style="grid-column:1/-1;padding:6px">Sin coincidencias</span>';
        grid.querySelectorAll("[data-ic-key]").forEach(btn => {
          btn.onclick = () => {
            draft.iconValue = btn.dataset.icKey;
            grid.querySelectorAll(".icon-pick-btn").forEach(x => x.classList.toggle("on", x === btn));
            updatePreviewOnly();
          };
        });
      };
    }
    bg.querySelectorAll("[data-ic-key]").forEach(btn => {
      btn.onclick = () => {
        draft.iconValue = btn.dataset.icKey;
        bg.querySelectorAll(".icon-pick-btn").forEach(x => x.classList.toggle("on", x === btn));
        updatePreviewOnly();
      };
    });
    const emInp = bg.querySelector("#te-emoji");
    if (emInp) {
      emInp.oninput = ev => { draft.iconValue = ev.target.value; updatePreviewOnly(); };
      bg.querySelectorAll("[data-em]").forEach(btn => {
        btn.onclick = () => { draft.iconValue = btn.dataset.em; emInp.value = draft.iconValue; updatePreviewOnly(); };
      });
    }
    const svgInp = bg.querySelector("#te-svg");
    if (svgInp) {
      svgInp.oninput = ev => { draft.iconValue = ev.target.value; updatePreviewOnly(); };
    }

    bg.querySelector("#te-link").onchange = ev => {
      draft.linkColors = ev.target.checked;
      if (draft.linkColors) draft.textColor = draft.iconColor;
      drawEditor();
    };

    const icCol = bg.querySelector("#te-ic-col");
    const icHex = bg.querySelector("#te-ic-hex");
    const txCol = bg.querySelector("#te-tx-col");
    const txHex = bg.querySelector("#te-tx-hex");

    icCol.oninput = () => {
      draft.iconColor = icCol.value;
      icHex.value = draft.iconColor;
      if (draft.linkColors) { draft.textColor = draft.iconColor; txCol.value = draft.iconColor; txHex.value = draft.iconColor; }
      updatePreviewOnly();
    };
    icHex.oninput = () => {
      if (isValidHex(icHex.value)) {
        draft.iconColor = icHex.value;
        icCol.value = draft.iconColor;
        if (draft.linkColors) { draft.textColor = draft.iconColor; txCol.value = draft.iconColor; txHex.value = draft.iconColor; }
        updatePreviewOnly();
      }
    };
    txCol.oninput = () => {
      draft.textColor = txCol.value;
      txHex.value = draft.textColor;
      updatePreviewOnly();
    };
    txHex.oninput = () => {
      if (isValidHex(txHex.value)) {
        draft.textColor = txHex.value;
        txCol.value = draft.textColor;
        updatePreviewOnly();
      }
    };

    const tplBodyEl = bg.querySelector("#te-tpl-body");
    if (tplBodyEl) tplBodyEl.oninput = ev => { draft.templateBody = ev.target.value.slice(0, 1200); };
    bg.querySelectorAll("[data-tpl-type]").forEach(sel => {
      sel.onchange = () => {
        const i = Number(sel.dataset.tplType);
        draft.templateBlocks[i].type = sel.value;
        if (sel.value === "table" && !Array.isArray(draft.templateBlocks[i].rows)) {
          draft.templateBlocks[i].rows = [["Propiedad", "Valor"], ["", ""]];
        }
      };
    });
    bg.querySelectorAll("[data-tpl-title]").forEach(inp => {
      inp.oninput = () => { draft.templateBlocks[Number(inp.dataset.tplTitle)].title = inp.value.slice(0, 80); };
    });
    bg.querySelectorAll("[data-tpl-up]").forEach(btn => {
      btn.onclick = () => {
        const i = Number(btn.dataset.tplUp);
        if (i <= 0) return;
        [draft.templateBlocks[i - 1], draft.templateBlocks[i]] = [draft.templateBlocks[i], draft.templateBlocks[i - 1]];
        drawEditor();
      };
    });
    bg.querySelectorAll("[data-tpl-dn]").forEach(btn => {
      btn.onclick = () => {
        const i = Number(btn.dataset.tplDn);
        if (i >= draft.templateBlocks.length - 1) return;
        [draft.templateBlocks[i + 1], draft.templateBlocks[i]] = [draft.templateBlocks[i], draft.templateBlocks[i + 1]];
        drawEditor();
      };
    });
    bg.querySelectorAll("[data-tpl-del]").forEach(btn => {
      btn.onclick = () => {
        draft.templateBlocks.splice(Number(btn.dataset.tplDel), 1);
        drawEditor();
      };
    });
    bg.querySelector("#te-tpl-add")?.addEventListener("click", () => {
      draft.templateBlocks.push({ type: "text", title: "", text: "" });
      drawEditor();
    });
    bg.querySelector("#te-tpl-clear")?.addEventListener("click", () => {
      draft.templateBlocks = [];
      draft.templateBody = "";
      drawEditor();
    });
    bg.querySelector("#te-tpl-suggest")?.addEventListener("click", () => {
      const sug = SUGGESTED_TYPE_TEMPLATES[draft.id];
      if (!sug) return;
      draft.templateBody = sug.templateBody || "";
      draft.templateBlocks = JSON.parse(JSON.stringify(sug.templateBlocks));
      drawEditor();
      showToast("Plantilla sugerida cargada");
    });

    bg.querySelector("#te-cancel").onclick = () => { bg.remove(); onDone && onDone(); };
    bg.querySelector("#te-save").onclick = () => {
      const cleanName = draft.label.trim();
      if (!cleanName) { bg.querySelector("#te-label").focus(); return; }
      draft.label = cleanName;
      if (draft.iconKind === "custom") {
        draft.iconValue = sanitizeCustomSvg(draft.iconValue) || "";
        if (!draft.iconValue) {
          draft.iconKind = "svg";
          draft.iconValue = "Otro";
        }
      }
      if (draft.linkColors) draft.textColor = draft.iconColor;
      if (isNew) {
        db.entryTypes.push(draft);
      } else {
        Object.assign(existingType, draft);
        db.entries.forEach(e => { if (e.typeId === existingType.id) e.type = existingType.label; });
      }
      scheduleSave(true);
      refreshTypeFilterSelect();
      render();
      bg.remove();
      onDone && onDone();
      showToast(isNew ? `Tipo «${draft.label}» creado` : `Tipo «${draft.label}» guardado`);
    };
  };

  bg.onclick = ev => { if (ev.target === bg) { bg.remove(); onDone && onDone(); } };
  document.body.appendChild(bg);
  drawEditor();
}

