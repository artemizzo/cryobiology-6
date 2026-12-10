// 🛒 Магазин і рахунок анотатора (бекенд rewards.py / routes/api_rewards.py).
//
// Метрики на ім'я з поля «Хто розмічає»: полігони (рахує сервер при збереженні кадру) і
// час, поки вкладка відкрита на екрані (рахує цей модуль: кожні 15 с, якщо вкладка видима,
// відправка раз на 30 с і при закритті вкладки). 1 полігон = 1 🪙, 1 хвилина = 1 🪙.
// Товари — лише косметика: тема (клас body.theme-*), контури (body.polys-*), значок біля
// імені, конфеті й звук «хедшот» при замиканні полігона, пасхалка. Рішення мейнтейнера: без захисту від
// накрутки.
import { $, showToast } from "./util.js";
import { api } from "./api.js";
import { state } from "./state.js";

const TICK = 15;          // с
const FLUSH_EVERY = 30;   // с
let pending = 0;
let lastView = null;

function userName() { return state.user || "anonymous"; }

// ── Лічильник часу ──────────────────────────────────────────────────────────
function flushTime(useBeacon = false) {
  if (pending <= 0) return;
  const seconds = pending;
  pending = 0;
  const body = JSON.stringify({ seconds, user: userName() });
  if (useBeacon && navigator.sendBeacon) {
    navigator.sendBeacon("/api/rewards/time", new Blob([body], { type: "application/json" }));
    return;
  }
  api("/api/rewards/time", { method: "POST", body }).catch(() => { pending += seconds; });
}

export function startTimeTracking() {
  let sinceFlush = 0;
  setInterval(() => {
    if (document.visibilityState !== "visible") return;
    pending += TICK;
    sinceFlush += TICK;
    if (sinceFlush >= FLUSH_EVERY) { sinceFlush = 0; flushTime(); }
  }, TICK * 1000);
  window.addEventListener("pagehide", () => flushTime(true));
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") flushTime(true); });
}

// ── Застосувати «вдягнене» ──────────────────────────────────────────────────
export function applyEquipped(view) {
  const eq = (view && view.equipped) || {};
  const body = document.body;
  [...body.classList].filter((c) => /^(theme|polys|deco|cursor)-/.test(c)).forEach((c) => body.classList.remove(c));
  if (eq.theme) body.classList.add(eq.theme.replace("theme_", "theme-"));
  if (eq.polys) body.classList.add(eq.polys.replace("poly_", "polys-"));
  if (eq.deco) body.classList.add(eq.deco.replace("deco_", "deco-"));          // 🎄 гірлянда
  if (eq.cursor) body.classList.add(eq.cursor.replace("cursor_", "cursor-"));  // курсори
  // Значок замінює іконку 👤 біля імені (кнопка «Призначити анотатора діапазону фото» лишається).
  const it = view && eq.badge && view.items.find((i) => i.id === eq.badge);
  const bu = $("#btnBulkUser");
  if (bu) {
    bu.textContent = it ? it.title.split(" ")[0] : "👤";
    bu.title = (it ? `${it.title.replace(/^\S+\s+/, "")} · ` : "") + "Призначити анотатора діапазону фото";
  }
  const bi = $("#bulkUserIcon");                       // і у вікні «Анотатор діапазону»
  if (bi) bi.textContent = it ? it.title.split(" ")[0] : "👤";
  const badge = $("#userBadge");
  if (badge) badge.textContent = "";
  window.__mpConfetti = eq.fx === "fx_confetti";
  window.__mpHeadshot = eq.sound === "sfx_headshot";
}

export async function refreshShop() {
  try {
    lastView = await api("/api/rewards");
    applyEquipped(lastView);
    _renderCoins();
  } catch { /* старий бекенд */ }
  return lastView;
}

function _renderCoins() {
  const b = $("#btnShop");
  if (b && lastView) b.textContent = `🛒 ${lastView.balance}🪙`;
}

// ── Вікно магазину ──────────────────────────────────────────────────────────
const SLOT_TITLES = { theme: "Теми", polys: "Контури полігонів", deco: "Новий рік", cursor: "Курсори",
  badge: "Значки", fx: "Ефекти", secret: "???" };
// Слот ≠ розділ: звук — окремий слот (можна разом з конфеті), але показується в «Ефектах».
const SECTION_OF = { sound: "fx" };
const fmtTime = (s) => { const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60); return h ? `${h} год ${m} хв` : `${m} хв`; };

// Чит-код: набрати «money» (будь-де, поки відкрите вікно магазину) → +1000 🪙 (для тестування).
let _typed = "";
document.addEventListener("keydown", async (e) => {
  if (!document.querySelector("#shopModal.open") || e.key.length !== 1) return;
  _typed = (_typed + e.key.toLowerCase()).slice(-12);
  if (!_typed.endsWith("money")) return;
  _typed = "";
  try {
    lastView = await api("/api/rewards/cheat", { method: "POST", body: JSON.stringify({ code: "money", user: userName() }) });
    applyEquipped(lastView); _renderCoins(); _renderShop();
    showToast("💰 +1000 🪙", "ok", 2500);
  } catch { /* старий бекенд */ }
});

export async function openShop() {
  flushTime();
  $("#shopModal").classList.add("open");
  await refreshShop();
  _renderShop();
}

function _renderShop() {
  const v = lastView;
  if (!v) { $("#shopBody").textContent = "Магазин недоступний."; return; }
  const owned = new Set(v.owned);
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const bySlot = {};
  v.items.forEach((it) => { const sec = SECTION_OF[it.slot] || it.slot; (bySlot[sec] = bySlot[sec] || []).push(it); });
  let html = `<div class="shop__stats">
      <div><b>${esc(v.user)}</b></div>
      <div>✏️ Полігонів: <b>${v.polygons}</b></div>
      <div>⏱ Час у програмі: <b>${fmtTime(v.seconds)}</b></div>
      <div class="shop__balance">🪙 <b>${v.balance}</b> <span class="muted">(1 полігон = 1🪙, 1 хв = 1🪙)</span></div>
    </div>`;
  for (const [section, items] of Object.entries(bySlot)) {
    html += `<h3>${SLOT_TITLES[section] || section}</h3><div class="shop__grid">`;
    for (const it of items) {
      const slot = it.slot;
      const has = owned.has(it.id);
      const on = v.equipped[slot] === it.id;
      let btn;
      if (!has) btn = `<button class="btn btn--sm ${v.balance >= it.price ? "btn--primary" : ""}" data-buy="${it.id}" ${v.balance >= it.price ? "" : "disabled"}>${it.price}🪙</button>`;
      else if (slot === "secret") btn = `<span class="muted">куплено</span>`;
      else btn = `<button class="btn btn--sm ${on ? "btn--mini-active" : ""}" data-equip="${it.id}" data-slot="${slot}">${on ? "✓ вдягнено" : "вдягнути"}</button>`;
      const desc = !has ? it.desc
        : it.id === "secret_cam" ? "Alt+Shift+F у редакторі (при наближенні) — «п'яна» камера. Ще раз — вимкнути."
        : it.id === "secret_cheese" ? "Вітаю, тепер у тебе є рівно нічого. Мишоловка клацнула. 🪤"
        : it.desc;
      html += `<div class="shop__item ${on ? "shop__item--on" : ""}"><div class="shop__title">${esc(it.title)}</div>
        <div class="muted shop__desc">${esc(desc)}</div>${btn}</div>`;
    }
    html += `</div>`;
  }
  $("#shopBody").innerHTML = html;
  $("#shopBody").querySelectorAll("[data-buy]").forEach((b) => { b.onclick = () => _buy(b.dataset.buy); });
  $("#shopBody").querySelectorAll("[data-equip]").forEach((b) => {
    b.onclick = () => _equip(b.dataset.slot, v.equipped[b.dataset.slot] === b.dataset.equip ? null : b.dataset.equip);
  });
}

async function _buy(item) {
  try {
    lastView = await api("/api/rewards/buy", { method: "POST", body: JSON.stringify({ item, user: userName() }) });
    applyEquipped(lastView); _renderCoins(); _renderShop();
    const it = lastView.items.find((i) => i.id === item);
    showToast(`🛒 Куплено: ${it ? it.title : item}`, "ok", 3000);
    if (item === "secret_cam") showToast("🌀 Alt+Shift+F у редакторі при наближенні…", "ok", 6000);
    if (item === "secret_cheese") showToast("🪤 Клац! Сир був у мишоловці.", "ok", 4000);
    if (item === "sfx_headshot") headshot();
  } catch (e) { showToast(`Магазин: ${e.message}`, "err", 4000); }
}

async function _equip(slot, item) {
  try {
    lastView = await api("/api/rewards/equip", { method: "POST", body: JSON.stringify({ slot, item, user: userName() }) });
    applyEquipped(lastView); _renderShop();
  } catch (e) { showToast(`Магазин: ${e.message}`, "err", 4000); }
}

// ── 🔊 «Хедшот» (товар sfx_headshot): свій файл, якщо покладено, інакше синтезоване «дзиньк» ──
let _ac = null;
// Свій звук: файл static/sounds/headshot.(mp3|wav|ogg) (не в git — кожен кладе свій, README.txt там же).
let _ownSound;                      // undefined — ще не шукали; null — нема; рядок — URL
async function _findOwnSound() {
  if (_ownSound !== undefined) return _ownSound;
  _ownSound = null;
  for (const ext of ["mp3", "wav", "ogg"]) {
    try {
      const r = await fetch(`/static/sounds/headshot.${ext}`, { method: "HEAD" });
      if (r.ok) { _ownSound = `/static/sounds/headshot.${ext}`; break; }
    } catch { /* нема */ }
  }
  return _ownSound;
}
export async function headshot() {
  const own = await _findOwnSound();
  if (own) { const a = new Audio(own); a.volume = 0.6; a.play().catch(() => {}); return; }
  _synthHeadshot();
}
function _synthHeadshot() {
  try {
    _ac = _ac || new (window.AudioContext || window.webkitAudioContext)();
    const t = _ac.currentTime, out = _ac.createGain();
    out.gain.value = 0.35; out.connect(_ac.destination);
    // дзвінкі неспівмірні частоти = «метал»; швидке згасання
    for (const [f, a, d] of [[1870, 0.55, 0.55], [2960, 0.35, 0.4], [4410, 0.22, 0.25], [6150, 0.12, 0.15]]) {
      const o = _ac.createOscillator(), g = _ac.createGain();
      o.type = "sine"; o.frequency.setValueAtTime(f * 1.02, t); o.frequency.exponentialRampToValueAtTime(f, t + 0.05);
      g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + d + 0.02);
    }
    // короткий «клац» на початку
    const n = _ac.createBuffer(1, Math.floor(_ac.sampleRate * 0.02), _ac.sampleRate), ch = n.getChannelData(0);
    for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length) ** 3;
    const ns = _ac.createBufferSource(), hp = _ac.createBiquadFilter();
    hp.type = "highpass"; hp.frequency.value = 3000; ns.buffer = n;
    ns.connect(hp); hp.connect(out); ns.start(t);
  } catch { /* без звуку — не біда */ }
}

// ── 🎉 Конфеті (товар fx_confetti) і 🔊 хедшот — при замиканні полігона ─────────
export function confettiAt(x, y) {
  if (window.__mpHeadshot) headshot();
  if (!window.__mpConfetti) return;
  const colors = ["#ff6b6b", "#ffd24a", "#5ad18b", "#6ea8ff", "#cc44ff", "#ff8844"];
  for (let i = 0; i < 28; i++) {
    const d = document.createElement("div");
    d.className = "confetti";
    const ang = Math.random() * Math.PI * 2, dist = 40 + Math.random() * 90;
    d.style.left = `${x}px`; d.style.top = `${y}px`;
    d.style.background = colors[i % colors.length];
    d.style.setProperty("--dx", `${Math.cos(ang) * dist}px`);
    d.style.setProperty("--dy", `${Math.sin(ang) * dist - 40}px`);
    d.style.setProperty("--rot", `${Math.random() * 720 - 360}deg`);
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 1000);
  }
}
