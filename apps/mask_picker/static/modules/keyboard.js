// Global keyboard shortcuts in catalog mode. Delegates to editor.onKey/onKeyUp
// when editor.state.open. Editor + catalog actions injected.

import { $, $$, closeModal } from "./util.js";
import { currentItem } from "./state.js";
import { showOriginalPreview } from "./holdo.js";
import { openZoom } from "./zoom_modal.js";
import { next, prev, skip, unset, hardReset, selectModel } from "./catalog.js";

let editorRef = null;
export function setEditor(ed) { editorRef = ed; }

// Клавіші належать редактору, поки його вікно на екрані — навіть у мить переходу між
// кадрами, коли старий кадр уже закрито (state.open=false), а новий ще відкривається
// (2026-12-11: інакше відпускання W губилось → перемотка «не зупинялась», а S/цифри могли
// спрацювати на головному екрані). Keydown у цю мить — лише Q/W, keyup — завжди.
function _editorOwnsKeys() {
  return !!editorRef && (editorRef.state.open || !!editorRef._hold
    || !!document.querySelector("#cleanupModal.open"));
}

export function bindEvents() {
  document.addEventListener("keydown", (e) => {
    if (e.target && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
    // Обов'язкове вікно (data-required, напр. класи після імпорту) — клавіші не діють.
    if (document.querySelector(".modal.open[data-required]")) return;
    // Відкрите вікно магазину: клавіші головного екрана не діють (там набирають чит-код), крім Esc.
    if (document.querySelector("#shopModal.open") && e.key !== "Escape") return;
    if (_editorOwnsKeys()) {
      // у мить переходу (open=false) — лише Q/W (перемотка/перехід накопичуються в gotoPhoto)
      if (editorRef.state.open || e.code === "KeyQ" || e.code === "KeyW") editorRef.onKey(e);
      return;
    }

    if (e.key === "ArrowRight") { e.preventDefault(); next(); return; }
    if (e.key === "ArrowLeft") { e.preventDefault(); prev(); return; }
    if (e.key === " " || e.code === "KeyS") { e.preventDefault(); skip(); return; }
    if (e.code === "KeyU" && e.shiftKey) { e.preventDefault(); hardReset(); return; }
    if (e.code === "KeyC") {
      e.preventDefault();
      const it = currentItem();
      const selModel = it && it.state && it.state.status === "selected" ? it.state.model : null;
      if (selModel && editorRef) editorRef.open(selModel, { tab: "cleanup" });
      return;
    }
    if (e.code === "KeyP") {
      e.preventDefault();
      const it = currentItem();
      if (!it) return;
      const selModel = it.state && it.state.status === "selected" ? it.state.model : null;
      if (editorRef) editorRef.open(selModel, { tab: "polygons" });
      return;
    }
    if (e.code === "KeyZ") { e.preventDefault(); openZoom(); return; }
    if (e.code === "KeyO") {
      if (e.repeat) { e.preventDefault(); return; }
      e.preventDefault();
      showOriginalPreview(true);
      return;
    }
    if (e.key === "?" || (e.shiftKey && e.key === "/")) { e.preventDefault(); $("#helpModal").classList.add("open"); return; }
    if (e.key === "Escape") { $$(".modal.open").forEach(closeModal); return; }

    const n = parseInt(e.key, 10);
    if (!isNaN(n) && n >= 1 && n <= 9) {
      const it = currentItem();
      if (!it) return;
      const m = it.available_models[n - 1];
      if (m) { e.preventDefault(); selectModel(m); }
    }
  });

  document.addEventListener("keyup", (e) => {
    if (e.target && ["INPUT", "TEXTAREA"].includes(e.target.tagName)) return;
    if (_editorOwnsKeys()) { editorRef.onKeyUp(e); return; }
    if (e.code === "KeyO") showOriginalPreview(false);
  });
}
