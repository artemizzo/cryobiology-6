// ⋯ Меню «Ще» у шапці (2026-12-14, рішення мейнтейнера): рідковживані функції, щоб не займали
// місце в шапці. Зараз там 🛒 Магазин. Нова функція = ще одна <button class="more__item"> у
// #moreMenuList (index.html) зі своїм onclick — меню саме закриється після кліку по пункту.
import { $ } from "./util.js";

export function initMoreMenu() {
  const btn = $("#btnMore"), list = $("#moreMenuList");
  if (!btn || !list) return;
  const setOpen = (open) => { list.hidden = !open; btn.setAttribute("aria-expanded", String(open)); };
  btn.addEventListener("click", (e) => { e.stopPropagation(); setOpen(list.hidden); });
  list.addEventListener("click", (e) => { if (e.target.closest(".more__item")) setOpen(false); });
  document.addEventListener("click", (e) => { if (!list.hidden && !e.target.closest("#moreMenu")) setOpen(false); });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !list.hidden) setOpen(false); }, true);
}
