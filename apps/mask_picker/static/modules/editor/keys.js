/**
 * keysMixin — клавіатурні обробники модалки редактора. Делегуються з
 * `keyboard.js` коли `editor.state.open === true`.
 *
 * Spacebar має подвійну роль (close-draft у polygons-draw, інакше pan-mode),
 * O — hold-original-preview, Tab — перемикання табів, цифри 1-9 — active label
 * у polygons. Решта — тулзи / undo/redo / save / esc / delete.
 */

import { usableLabels } from "../state.js";
import { setActiveLabel } from "../labels.js";
import { openMultiSeedModal } from "../multiseed.js";

export const keysMixin = {
  onKey(e) {
    const ctrl = e.ctrlKey || e.metaKey;
    // Сеанс розриву полігона (repair.js) перехоплює Esc/Enter/Delete/Backspace/Ctrl+Z.
    if (this.state.activeTab === "polygons" && this._repairOnKey(e)) return;
    // Spacebar: у polygons + draw + draft з ≥3 точками закриває draft,
    // інакше — pan mode (як було, спільне для обох табів).
    if (e.code === "Space") {
      if (this.state.activeTab === "polygons") {
        const pg = this.state.polygons;
        if (pg.tool === "draw" && pg.draft && pg.draft.points.length >= 3) {
          e.preventDefault();
          this._polyCloseDraft();
          return;
        }
      }
      e.preventDefault();
      this.state.spaceDown = true;
      this._wrap().classList.add("can-pan");
      return;
    }
    if (e.code === "Digit0" || e.code === "Numpad0") { e.preventDefault(); this.resetZoom(); return; }
    // PageUp / PageDown — попереднє / наступне фото (як ◀ / ▶ у шапці редактора).
    if (e.key === "PageUp" || e.key === "PageDown") {
      e.preventDefault();
      if (!e.repeat) this.gotoPhoto(e.key === "PageUp" ? -1 : 1);
      return;
    }
    // Alt+Q / Alt+W — попередній / наступний ключовий кадр обраного треку (timeline.js).
    if (!ctrl && e.altKey && !e.shiftKey && (e.code === "KeyQ" || e.code === "KeyW")) {
      e.preventDefault();
      if (!e.repeat) this._tlJumpKey(e.code === "KeyQ" ? -1 : 1);
      return;
    }
    // Shift+Q / Shift+W — фон сусіднього кадру, полігони лишаються (zoompan._bgPeekStep).
    if (!ctrl && !e.altKey && e.shiftKey && (e.code === "KeyQ" || e.code === "KeyW")) {
      e.preventDefault();
      if (!e.repeat) this._holdStart(e.code, e.code === "KeyQ" ? -1 : 1, "peek");   // тримати — з прискоренням (hold.js)
      return;
    }
    // Q / W — те саме лівою рукою (права зазвичай на мишці).
    if (!ctrl && !e.altKey && (e.code === "KeyQ" || e.code === "KeyW")) {
      e.preventDefault();
      if (!e.repeat) this._holdStart(e.code, e.code === "KeyQ" ? -1 : 1, "nav");    // тримати — перемотка (hold.js)
      return;
    }
    // F — 🎥 камера біля краю екрана (як у Dota), увімк. / вимк.
    if (!ctrl && !e.altKey && !e.shiftKey && e.code === "KeyF") {
      e.preventDefault();
      if (!e.repeat) this._followToggle();
      return;
    }
    if (!ctrl && e.altKey && e.shiftKey && e.code === "KeyF") {   // 🌀 пасхалка, ніде не документована для юзера
      e.preventDefault();
      if (!e.repeat) this._followEasterEgg();
      return;
    }
    if (e.code === "KeyO") {
      if (e.repeat) { e.preventDefault(); return; }
      e.preventDefault();
      this._oHeld = true;      // фізично затиснуто — переживає перехід між кадрами (open)
      this._holdOrigApply();
      return;
    }
    // Tab — сховати / показати нижню панель інструментів (більше місця для фото);
    // Shift+Tab — наступна вкладка Cleanup → Polygons → Groups (раніше це був просто Tab).
    if (e.code === "Tab" && !e.shiftKey) {
      e.preventDefault();
      if (!e.repeat) this._toggleCompact();
      return;
    }
    if (e.code === "Tab") {
      e.preventDefault();
      const order = ["cleanup", "polygons", "groups"];
      const cur = order.indexOf(this.state.activeTab);
      const next = order[(cur + 1) % order.length] || "cleanup";
      this.switchTab(next);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (this._bgPeekClear()) return;   // спершу — повернути свій фон (Shift+Q/W)
      const pg = this.state.polygons;
      if (this.state.activeTab === "groups" && this.state.groups.lasso) {
        this._onGroupsLassoCancel();
        return;
      }
      if (this.state.activeTab === "polygons" && pg.draft) {
        this._polyCancelDraft();
        return;
      }
      if (this.state.activeTab === "polygons" && (pg.selectedShape >= 0 || pg.selectedVertices.size)) {
        pg.selectedShape = -1;
        pg.selectedVertices.clear();
        this._polyUpdateButtons();
        this._polyRedraw();
        return;
      }
      this.close();
      return;
    }
    // Undo/Redo — ГЛОБАЛЬНИЙ хронологічний стек (historyMixin). Один стек на
    // всі 3 домени: Ctrl+Z знімає глобально-останню дію (автоперемикає таб),
    // Ctrl+Shift+Z / Ctrl+Y — навпаки. Не залежить від activeTab.
    if (ctrl && !e.shiftKey && e.code === "KeyZ") {
      e.preventDefault();
      this._historyUndo();
      return;
    }
    if (ctrl && e.shiftKey && e.code === "KeyZ") {
      e.preventDefault();
      this._historyRedo();
      return;
    }
    if (ctrl && e.code === "KeyY") {
      e.preventDefault();
      this._historyRedo();
      return;
    }

    if (this.state.activeTab === "cleanup") {
      if (e.key === "Enter") { e.preventDefault(); this._cleanupExportSave(false, true); return; }
      if (e.code === "KeyR") { e.preventDefault(); this._setCleanupTool("reject"); return; }
      if (e.code === "KeyM") { e.preventDefault(); this._setCleanupTool("marker"); return; }
      return;
    }

    if (this.state.activeTab === "groups") {
      // Hold-I: підсвітити «Необведені» (peek), механіка як hold-O. Тримай —
      // показує вільні instance; відпусти — гасне (onKeyUp). Дублює hold-кнопку
      // #groupsPeekUngrouped (events.js); спільна логіка у _setPeek.
      if (!ctrl && e.code === "KeyI") { e.preventDefault(); if (!e.repeat) this._setPeek(true); return; }
      if (e.key === "Enter") { e.preventDefault(); this._groupsSave(true); return; }
      if (e.code === "KeyN") { e.preventDefault(); this._groupsNew(); return; }
      if (e.code === "KeyA") { e.preventDefault(); this._groupsSetTool("edit"); return; }
      if (e.code === "KeyL") { e.preventDefault(); this._groupsSetTool("edit"); return; }
      if (e.code === "KeyG") { e.preventDefault(); this._groupsSetTool("picker"); return; }
      if (e.key === "Delete") { e.preventDefault(); this._groupsDeleteActive(); return; }
      return;
    }

    // polygons
    if (e.key === "Enter") {
      e.preventDefault();
      const pg = this.state.polygons;
      if (pg.tool === "draw" && pg.draft && pg.draft.points.length >= 3) {
        this._polyCloseDraft();
      } else {
        this._polySave(false).then(() => this.close(true));
      }
      return;
    }
    if (e.key === "Backspace") {
      e.preventDefault();
      if (this.state.polygons.tool === "draw") this._polyPopDraftVertex();
      return;
    }
    if (e.key === "Delete") {
      e.preventDefault();
      this._polyDeleteSelectedVertices();
      return;
    }
    // Стрілки: зсунути вибрані (ласо) точки або весь обраний полігон на 1 px, Shift — на 10 px.
    const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };
    const pgK = this.state.polygons;
    if (ARROWS[e.key] && pgK.tool === null && (pgK.selectedVertices.size || pgK.selectedShape >= 0)) {
      e.preventDefault();
      const k = e.shiftKey ? 10 : 1;
      this._polyNudgeSelected(ARROWS[e.key][0] * k, ARROWS[e.key][1] * k);
      return;
    }
    if (e.code === "KeyD") { e.preventDefault(); this._setPolyTool("draw"); return; }
    if (e.code === "KeyE") { e.preventDefault(); this._setPolyTool(null); return; }
    if (e.code === "KeyP") { e.preventDefault(); this._setPolyTool("pick"); return; }
    if (e.code === "KeyB") { e.preventDefault(); this._setPolyTool("break"); return; }
    if (e.code === "KeyG") { e.preventDefault(); this._setPolyTool("pick"); return; }   // колишнє «З тіні» — тепер у Pick
    // Day 3c′: S = Seed all (одна модель), Shift+S = Multi-seed (cross-model).
    if (e.code === "KeyS" && !ctrl) {
      e.preventDefault();
      const mt = this._polyMaskTools();          // у ручній розмітці — без масок нема що сідувати
      if (e.shiftKey) { if (mt.multi) openMultiSeedModal(); }
      else if (mt.seed) this._polySeedFromMask();
      return;
    }
    // 1-9: перемикання активного класу
    const digitMatch = e.code.match(/^Digit([1-9])$/);
    if (digitMatch) {
      e.preventDefault();
      const n = parseInt(digitMatch[1], 10);
      const list = usableLabels(this.state.stem);   // лише класи набору цього фото
      const lbl = list.find((l) => l.shortcut === String(n)) || list[n - 1];
      if (lbl) setActiveLabel(lbl.name);
      return;
    }
  },

  // O затиснуто: фон — оригінал, розмітка схована. Викликається на keydown O і після
  // кожного open() (Q/W / повзунок / перемотка під час O — кадр змінюється, O лишається).
  _holdOrigApply() {
    if (!this._oHeld || !this.state.open) return;
    if (this.state.bgPreviewPrev === null) {
      this.state.bgPreviewPrev = this._currentBgSource();
      this.setBgSource("original");
    }
    this._wrap().classList.add("hold-orig");
  },

  onKeyUp(e) {
    // Відпустив Q / W — кінець перемотки (відкрити кадр, на якому зупинився).
    if ((e.code === "KeyQ" || e.code === "KeyW") && this._hold && this._hold.code === e.code) {
      this._holdStop(true);
      return;
    }
    if (e.code === "Space") {
      this.state.spaceDown = false;
      this._wrap().classList.remove("can-pan");
      return;
    }
    if (e.code === "KeyO") {
      this._oHeld = false;
      this._wrap().classList.remove("hold-orig");   // завжди: навіть якщо кадр змінився під час O
      if (this.state.bgPreviewPrev !== null) {
        this.setBgSource(this.state.bgPreviewPrev);
        this.state.bgPreviewPrev = null;
      }
      return;
    }
    // Hold-I release: гасимо peek «Необведені» (no-op якщо вже вимкнено).
    if (e.code === "KeyI") { this._setPeek(false); }
  },
};
