"""Архів наборів фото (archive.py): список, «📦 В архів», «♻ Повернути», видалення, папка."""
from __future__ import annotations

import os
import shutil
import zipfile
from datetime import datetime
from pathlib import Path, PurePosixPath, PureWindowsPath

from flask import Blueprint, current_app, jsonify, request

import archive as A
from state import Config, StateStore
from catalog import CatalogService
from .api_workspace import _normalize_flat_source, _scan_stems_in_dir
from state import IMAGE_EXTS


def _host_path(cfg: Config) -> str:
    """Шлях до папки архівів НА ПК користувача. У Docker дані змонтовані як /app/data, а
    справжній шлях (напр. D:\\cryobiology-6\\data) передає ярлик через MP_HOST_DATA."""
    p = A.archive_dir(cfg)
    host = (os.environ.get("MP_HOST_DATA") or "").strip()
    if host:
        try:
            rel = p.resolve().relative_to(Path("/app/data"))
        except ValueError:
            rel = None
        if rel is not None:
            win = "\\" in host or (len(host) > 1 and host[1] == ":")
            base = PureWindowsPath(host) if win else PurePosixPath(host)
            return str(base.joinpath(*rel.parts))
    return str(p)


def make_blueprint(cfg: Config, state: StateStore, catalog: CatalogService) -> Blueprint:
    bp = Blueprint("api_archive", __name__)

    def _need_ws():
        if cfg.workspace_dir is None:
            return jsonify({"error": "Не в workspace-режимі."}), 400
        return None

    @bp.route("/api/archive", methods=["GET"])
    def api_archive_get():
        if (r := _need_ws()):
            return r
        return jsonify({"ok": True, "sets": A.series_sets(cfg, state),
                        "archives": A.list_archives(cfg), "dir": _host_path(cfg),
                        "can_open": os.name == "nt"})

    @bp.route("/api/archive/create", methods=["POST"])
    def api_archive_create():
        """{stems: [...], label: "seq_001_t"} → ZIP у _archive_sets/ + прибрати фото з датасету.
        ZIP робить той самий експорт, що й «Експорт + 📷 Додати фото»; фото видаляються лише
        якщо ZIP записано й у ньому є всі фото набору."""
        if (r := _need_ws()):
            return r
        body = request.get_json(silent=True) or {}
        stems = sorted({str(s) for s in (body.get("stems") or []) if s})
        if not stems:
            return jsonify({"error": "Не обрано жодного фото."}), 400
        resp = current_app.test_client().get(
            "/api/workspace/export", query_string={"stems": ",".join(stems), "images": "1"})
        if resp.status_code != 200 or not resp.data[:2] == b"PK":
            err = resp.get_json(silent=True) or {}
            return jsonify({"error": f"Не вдалося запакувати набір: {err.get('error') or resp.status_code}"}), 500
        out = A.new_archive_path(cfg, body.get("label") or stems[0])
        tmp = out.with_suffix(".zip.tmp")
        tmp.write_bytes(resp.data)
        try:
            with zipfile.ZipFile(tmp) as zf:
                imgs = {Path(n).stem for n in zf.namelist()
                        if n.startswith("images/") and Path(n).suffix.lower() in IMAGE_EXTS}
                bad = zf.testzip()
        except zipfile.BadZipFile as e:
            tmp.unlink(missing_ok=True)
            return jsonify({"error": f"Архів пошкоджений: {e}"}), 500
        missing = [s for s in stems if s not in imgs]
        if bad or missing:
            tmp.unlink(missing_ok=True)
            return jsonify({"error": "Архів неповний — фото НЕ прибрано: "
                                     + (", ".join(missing[:5]) or bad)}), 500
        tmp.replace(out)
        removed = A.remove_stems(cfg, state, stems)
        catalog.invalidate()
        return jsonify({"ok": True, "name": out.name, "photos": len(stems),
                        "size": out.stat().st_size, "files_removed": removed})

    @bp.route("/api/archive/restore", methods=["POST"])
    def api_archive_restore():
        """{name} → розпакувати як джерело імпорту; далі фронт показує звичайне вікно імпорту
        (import-apply) і вікно класів. Сам архів лишається (видалити — окремо)."""
        if (r := _need_ws()):
            return r
        name = (request.get_json(silent=True) or {}).get("name") or ""
        try:
            zp = A.resolve(cfg, name)
        except FileNotFoundError:
            return jsonify({"error": f"Архів «{name}» не знайдено"}), 404
        scan_id = datetime.now().strftime("%Y%m%d%H%M%S%f")
        scan_root = cfg.workspace_dir / "_tmp" / f"import_scan_{scan_id}"
        src = scan_root / "src0"
        src.mkdir(parents=True, exist_ok=True)
        try:
            A.extract_for_import(zp, src)
        except zipfile.BadZipFile as e:
            shutil.rmtree(scan_root, ignore_errors=True)
            return jsonify({"error": f"пошкоджений ZIP: {e}"}), 400
        _normalize_flat_source(src)
        stems = _scan_stems_in_dir(src)
        return jsonify({"ok": True, "scan_id": scan_id,
                        "sources": [{"idx": 0, "name": zp.name, "stems": stems, "count": len(stems)}]})

    @bp.route("/api/archive/delete", methods=["POST"])
    def api_archive_delete():
        if (r := _need_ws()):
            return r
        name = (request.get_json(silent=True) or {}).get("name") or ""
        try:
            A.resolve(cfg, name).unlink()
        except FileNotFoundError:
            return jsonify({"error": f"Архів «{name}» не знайдено"}), 404
        return jsonify({"ok": True})

    @bp.route("/api/archive/open-folder", methods=["POST"])
    def api_archive_open_folder():
        """Відкрити папку архівів у провіднику — можливо лише коли сервер працює прямо на
        Windows (не в Docker). Інакше фронт показує / копіює шлях."""
        if (r := _need_ws()):
            return r
        d = A.archive_dir(cfg)
        d.mkdir(parents=True, exist_ok=True)
        if os.name == "nt":
            try:
                os.startfile(str(d))   # type: ignore[attr-defined]
                return jsonify({"ok": True, "opened": True})
            except OSError as e:
                return jsonify({"ok": False, "path": _host_path(cfg), "error": str(e)})
        return jsonify({"ok": False, "path": _host_path(cfg)})

    return bp
