"""
Магазин і рахунок анотатора (2026-12-11, «приколи» мейнтейнера).

Дві метрики на кожне ім'я з поля «Хто розмічає»:
  - polygons — скільки полігонів додано (сервер рахує при кожному збереженні кадру:
    на скільки полігонів стало більше, ніж було у файлі; видалення не віднімаються);
  - seconds  — скільки часу вкладка з програмою відкрита на екрані (рахує браузер).
Валюта: 1 полігон = 1 🪙, 1 хвилина = 1 🪙. Рішення мейнтейнера: захисту від накрутки
НЕ робимо («хай накручують, я не гру з балансом роблю»).

За монетки — лише косметика (теми, стиль контурів, курсори, значок біля імені, конфеті,
пасхалка). На розмітку / запікання / експорт нічого не впливає.

SoT: `<workspace>/rewards.json` = {"version": 1, "users": {"<ім'я>": {"polygons", "seconds",
"spent", "owned": [id…], "equipped": {слот: id}}}}. Лише локально, ні в експорт, ні в архів.
"""
from __future__ import annotations

import json
import threading
from pathlib import Path

from state import Config, _atomic_write_json

FILE_NAME = "rewards.json"
_LOCK = threading.RLock()
MAX_TIME_CHUNK = 120          # с за один запит від браузера (той шле кожні ~30 с)

# id: (слот, ціна, назва, опис). Слот = що одночасно може бути «вдягнуте» одне.
ITEMS: dict[str, tuple[str, int, str, str]] = {
    "theme_ocean":  ("theme", 30, "🌊 «Океан»", "Розмічай клітини так, ніби ти на дні Маріанської западини. Тільки без тиску."),
    "theme_forest": ("theme", 30, "🌲 «Ліс»", "Зелено, спокійно, пахне хвоєю. Клітини теж ростуть, просто повільніше."),
    "theme_sunset": ("theme", 60, "🌅 «Захід сонця»", "Для тих, хто розмічає, поки за вікном сідає сонце. А потім ще й вночі."),
    "theme_neon":   ("theme", 100, "💜 «Неон»", "Кіберпанк-лабораторія 2077. Мікроскоп той самий, вайб — інший."),
    "poly_thick":   ("polys", 20, "✏️ Товсті", "Контури вдвічі товщі. Видно навіть з другого кінця аудиторії."),
    "poly_glow":    ("polys", 80, "✨ Сяючі", "Неонове світіння, що пульсує. Клітини почуваються зірками."),
    "deco_garland": ("deco", 70, "🎄 Гірлянда", "Лампочки звисають з верхньої панелі, як ліани. Свято на кожному кадрі."),
    "cursor_tree":  ("cursor", 40, "🎄 Ялинка", "Ялинка з іграшками й мішурою, клікає зіркою на верхівці. Хо-хо-хо, ще 40 кадрів."),
    "cursor_blohaj": ("cursor", 40, "🦈 Блохай", "Синя плюшева акулка: носиком показує, куди клікнеш, хвостик обережно підібгала. Обійми, а не курсор."),
    "cursor_awp":   ("cursor", 120, "🎯 Приціл AWP", "Снайперський приціл. Завжди. Скрізь. Навіть на кнопці «Зберегти». One shot — one polygon."),
    "cursor_s1mple": ("cursor", 160, "➕ Приціл S1mple", "Зелений хрестик, як у профі. Кажуть, з ним не промахуються. Кажуть."),
    "badge_micro":  ("badge", 10, "🔬 «Мікроскопіст»", "Замість 👤 біля імені. Перший крок до Нобелівки."),
    "badge_master": ("badge", 150, "🧬 «Майстер ядер»", "Замість 👤 біля імені. Ядра бояться і поважають."),
    "badge_king":   ("badge", 500, "👑 «Король клітин»", "Замість 👤 біля імені. Усі мітохондрії схиляються перед тобою."),
    "fx_confetti":  ("fx", 50, "🎉 Конфеті", "Щоразу, як замикаєш полігон, — маленьке свято. Бо кожна клітина важлива."),
    "secret_cam":   ("secret", 200, "🌀 ???", "Ніхто не знає, що там. Купи — дізнаєшся. Повернення коштів не передбачено."),
    "secret_cheese": ("secret", 0, "🧀 Нічого", "Безкоштовний сир буває тільки в мишоловці."),
}


def _path(cfg: Config) -> Path:
    return cfg.workspace_dir / FILE_NAME


def _load(cfg: Config) -> dict:
    try:
        data = json.loads(_path(cfg).read_text(encoding="utf-8"))
        if isinstance(data, dict) and isinstance(data.get("users"), dict):
            return data
    except Exception:
        pass
    return {"version": 1, "users": {}}


def _user(data: dict, name: str) -> dict:
    u = data["users"].setdefault(name or "anonymous", {})
    u.setdefault("polygons", 0)
    u.setdefault("seconds", 0)
    u.setdefault("spent", 0)
    u.setdefault("bonus", 0)              # чит-код (cheat) — для тестування магазину
    u.setdefault("owned", [])
    u.setdefault("equipped", {})
    # 🦟 «Блоха» (2026-12-11) перероблена на 🦈 «Блохай» — куплене не губиться.
    if "cursor_flea" in u["owned"]:
        u["owned"] = ["cursor_blohaj" if i == "cursor_flea" else i for i in u["owned"]]
    if u["equipped"].get("cursor") == "cursor_flea":
        u["equipped"]["cursor"] = "cursor_blohaj"
    # 🔊 «Хедшот» прибрано з магазину (рішення мейнтейнера) — хто купив, тому монетки повертаються.
    if "sfx_headshot" in u["owned"]:
        u["owned"].remove("sfx_headshot")
        u["spent"] = max(0, int(u["spent"]) - 90)
    u["equipped"].pop("sound", None)
    return u


def balance(u: dict) -> int:
    return int(u["polygons"]) + int(u["seconds"]) // 60 + int(u.get("bonus", 0)) - int(u["spent"])


CHEAT_CODE = "money"     # набрати у відкритому вікні магазину → +1000 🪙 (не документується для команди)
CHEAT_AMOUNT = 1000


def cheat(cfg: Config, name: str, code: str) -> dict:
    if str(code).strip().lower() != CHEAT_CODE:
        raise ValueError("невірний код")
    with _LOCK:
        data = _load(cfg)
        u = _user(data, name)
        u["bonus"] += CHEAT_AMOUNT
        _atomic_write_json(_path(cfg), data)
    return view(cfg, name)


def view(cfg: Config, name: str) -> dict:
    with _LOCK:
        u = _user(_load(cfg), name)
    return {"user": name or "anonymous", "polygons": u["polygons"], "seconds": u["seconds"],
            "spent": u["spent"], "balance": balance(u), "owned": u["owned"], "equipped": u["equipped"],
            "items": [{"id": k, "slot": s, "price": p, "title": t, "desc": d} for k, (s, p, t, d) in ITEMS.items()]}


def add(cfg: Config, name: str, polygons: int = 0, seconds: int = 0) -> None:
    if cfg.workspace_dir is None or (polygons <= 0 and seconds <= 0):
        return
    with _LOCK:
        data = _load(cfg)
        u = _user(data, name)
        u["polygons"] += max(0, int(polygons))
        u["seconds"] += max(0, min(MAX_TIME_CHUNK, int(seconds)))
        _atomic_write_json(_path(cfg), data)


def buy(cfg: Config, name: str, item: str) -> dict:
    if item not in ITEMS:
        raise KeyError(f"нема товару {item}")
    with _LOCK:
        data = _load(cfg)
        u = _user(data, name)
        if item in u["owned"]:
            raise ValueError("уже куплено")
        price = ITEMS[item][1]
        if balance(u) < price:
            raise ValueError(f"не вистачає монеток: треба {price}, є {balance(u)}")
        u["spent"] += price
        u["owned"].append(item)
        slot = ITEMS[item][0]
        if slot != "secret":
            u["equipped"][slot] = item            # купив — одразу вдягнути
        _atomic_write_json(_path(cfg), data)
    return view(cfg, name)


def equip(cfg: Config, name: str, slot: str, item) -> dict:
    with _LOCK:
        data = _load(cfg)
        u = _user(data, name)
        if item:
            if item not in u["owned"] or ITEMS.get(item, ("",))[0] != slot:
                raise ValueError("цей товар не куплено")
            u["equipped"][slot] = item
        else:
            u["equipped"].pop(slot, None)          # зняти
        _atomic_write_json(_path(cfg), data)
    return view(cfg, name)
