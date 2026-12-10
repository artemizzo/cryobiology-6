"""
Архів наборів фото (2026-12-10, запит мейнтейнера).

Сценарій: людина розмітила серію, експортувала, імпортувала нову — у Mask Picker лишаються
обидві. «📦 В архів» пакує набір (серію) в ОДИН ZIP у `<workspace>/_archive_sets/` і прибирає
його з робочого датасету. ZIP — той самий формат, що й «Експорт + 📷 Додати фото», тож
«♻ Повернути» = звичайний імпорт цього ZIP (вікно імпорту → вікно класів).

Що прибирається з датасету для кожного stem (усе, що належить фото):
- images/<stem>.* (і «Копия <stem>»);
- polygons/, groups/, selected/<model>/ — файли stem-а та їхні _backups/<stem>/;
- skipped/<stem>.skipped.txt;
- output/manual/* (псевдо-модель Mask Picker — відтворюється з фото при поверненні);
- стан у selections.json, набір класів (label_sets.json), ключові кадри в tracks.json
  (трек без ключових кадрів видаляється).
НЕ чіпається: output/<справжня модель>/ — сирий вихід сегментації read-only (правило проєкту);
у ZIP він потрапляє (як в експорті з фото), на диску лишається як був.
"""
from __future__ import annotations

import io
import re
import shutil
import zipfile
from datetime import datetime
from pathlib import Path
from typing import Iterable

from state import IMAGE_EXTS, Config, ManualModelSource, StateStore

DIR_NAME = "_archive_sets"


def archive_dir(cfg: Config) -> Path:
    return cfg.workspace_dir / DIR_NAME


def _safe_name(name: str) -> str:
    name = re.sub(r"[^\w\-. ]+", "_", str(name or "").strip(), flags=re.UNICODE).strip(" ._")
    return name[:60] or "set"


def list_archives(cfg: Config) -> list[dict]:
    d = archive_dir(cfg)
    if not d.exists():
        return []
    out = []
    for p in sorted(d.glob("*.zip"), key=lambda x: x.stat().st_mtime, reverse=True):
        photos = 0
        try:
            with zipfile.ZipFile(p) as zf:
                photos = sum(1 for n in zf.namelist()
                             if n.startswith("images/") and Path(n).suffix.lower() in IMAGE_EXTS)
        except zipfile.BadZipFile:
            photos = -1
        st = p.stat()
        out.append({"name": p.name, "size": st.st_size, "photos": photos,
                    "created": datetime.fromtimestamp(st.st_mtime).strftime("%Y-%m-%d %H:%M")})
    return out


def new_archive_path(cfg: Config, label: str) -> Path:
    d = archive_dir(cfg)
    d.mkdir(parents=True, exist_ok=True)
    base = f"{_safe_name(label)}_{datetime.now():%Y-%m-%d_%H%M}"
    p = d / f"{base}.zip"
    k = 2
    while p.exists():
        p = d / f"{base}_{k}.zip"
        k += 1
    return p


def resolve(cfg: Config, name: str) -> Path:
    """Шлях до архіву за ім'ям (лише файли всередині _archive_sets, без ../)."""
    p = archive_dir(cfg) / Path(str(name)).name
    if p.suffix.lower() != ".zip" or not p.is_file():
        raise FileNotFoundError(name)
    return p


def _unlink(p: Path) -> int:
    try:
        p.unlink()
        return 1
    except OSError:
        return 0


def remove_stems(cfg: Config, state: StateStore, stems: Iterable[str]) -> int:
    """Прибрати всі файли й записи фото з робочого датасету. Повертає к-сть видалених файлів."""
    import label_sets as LS
    import tracks as T

    stems = sorted({str(s) for s in stems if s})
    wanted = set(stems) | {f"Копия {s}" for s in stems}
    n = 0
    if cfg.images_dir and cfg.images_dir.exists():
        for p in list(cfg.images_dir.iterdir()):
            if p.is_file() and p.suffix.lower() in IMAGE_EXTS and p.stem in wanted:
                n += _unlink(p)
    for root in (cfg.polygons_dir, cfg.groups_dir, cfg.selected_dir):
        if not root or not root.exists():
            continue
        for p in list(root.rglob("*")):
            if not p.is_file():
                continue
            parts = p.relative_to(root).parts
            in_backup = "_backups" in parts and parts.index("_backups") + 1 < len(parts) \
                and parts[parts.index("_backups") + 1] in wanted
            if p.stem in wanted or in_backup:
                n += _unlink(p)
        for bdir in list(root.rglob("_backups")):
            for s in wanted:
                if (bdir / s).is_dir():
                    shutil.rmtree(bdir / s, ignore_errors=True)
    if cfg.skipped_dir:
        for s in stems:
            n += _unlink(cfg.skipped_dir / f"{s}.skipped.txt") if (cfg.skipped_dir / f"{s}.skipped.txt").exists() else 0
    for m in cfg.models:
        if not isinstance(m, ManualModelSource):
            continue                      # сирий вихід справжніх моделей — read-only
        for d in (m.overlay_dir, m.npy_dir, m.png_dir, m.yolo_dir):
            if d and d.exists():
                for p in list(d.iterdir()):
                    if p.is_file() and p.stem in wanted:
                        n += _unlink(p)
    for s in stems:
        if state.get(s):
            state.remove(s)
    LS.remove(cfg, stems)
    T.forget_stems(cfg, stems)
    return n


def series_sets(cfg: Config, state: StateStore) -> list[dict]:
    """Набори фото в роботі = серії (tracks.series_of): к-сть фото, розмічених, прев'ю-імена."""
    import tracks as T

    groups: dict[str, list[str]] = {}
    if cfg.images_dir and cfg.images_dir.exists():
        for p in cfg.images_dir.iterdir():
            if p.is_file() and p.suffix.lower() in IMAGE_EXTS and not p.stem.startswith("Копия "):
                groups.setdefault(T.series_of(p.stem)[0], []).append(p.stem)
    out = []
    for series, stems in groups.items():
        stems.sort(key=lambda s: (T.series_of(s)[1], s))
        done = 0
        for s in stems:
            st = state.get(s) or {}
            poly = cfg.polygons_dir / f"{s}.json" if cfg.polygons_dir else None
            if st.get("status") in ("selected", "skipped") or (poly is not None and poly.exists()):
                done += 1
        out.append({"series": series, "count": len(stems), "annotated": done,
                    "first": stems[0], "last": stems[-1], "stems": stems})
    out.sort(key=lambda x: x["series"])
    return out


def extract_for_import(zip_path: Path, dst: Path) -> None:
    with zipfile.ZipFile(zip_path) as zf:
        zf.extractall(dst)


def zip_bytes_ok(data: bytes) -> bool:
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as zf:
            return zf.testzip() is None
    except zipfile.BadZipFile:
        return False
