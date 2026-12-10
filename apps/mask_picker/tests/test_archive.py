"""
Архів наборів фото (archive.py, routes/api_archive.py): «📦 В архів» пакує серію в ZIP
у _archive_sets/ і прибирає її з датасету (фото, полігони, групи, стан, набір класів,
треки); інша серія не чіпається; «♻ Повернути» = імпорт ZIP-а → усе на місці, включно з
треками; видалення архіву.
"""
from __future__ import annotations

import io
import json
import sys
import zipfile
from pathlib import Path

import pytest
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from app import create_app  # noqa: E402
from state import Config, StateStore, _discover_models  # noqa: E402
import label_sets as LS  # noqa: E402
import tracks as T  # noqa: E402

A = [f"a_{i:03d}" for i in range(1, 4)]
B = [f"b_{i:03d}" for i in range(1, 3)]


@pytest.fixture
def ws(tmp_path):
    root = tmp_path / "ws"
    (root / "images").mkdir(parents=True)
    for s in A + B:
        Image.new("RGB", (80, 60), (40, 50, 60)).save(root / "images" / f"{s}.jpg")
    cfg = Config(images_dir=root / "images", output_root=root / "output",
                 selected_dir=root / "selected", skipped_dir=root / "skipped",
                 polygons_dir=root / "polygons", groups_dir=root / "groups",
                 workspace_dir=root, labels_file=root / "labels.json",
                 group_classes_file=root / "group_classes.json")
    for d in (cfg.output_root, cfg.selected_dir, cfg.skipped_dir, cfg.polygons_dir, cfg.groups_dir):
        d.mkdir()
    cfg.models = _discover_models(cfg.output_root, cfg.images_dir)
    st = StateStore(root / "selections.json")
    return create_app(cfg, st).test_client(), cfg, st


def SQ(x, y, s=10):
    return [[x, y], [x + s, y], [x + s, y + s], [x, y + s]]


def annotate(client, stem, tid=None):
    assert client.post("/api/select", json={"stem": stem, "model": "manual"}).status_code == 200
    flags = {"track_id": tid} if tid else {}
    r = client.post(f"/api/polygons/{stem}", json={"shapes": [
        {"label": "nucleus", "points": SQ(5, 5), "shape_type": "polygon", "group_id": None, "flags": flags}],
        "imageHeight": 60, "imageWidth": 80})
    assert r.status_code == 200, r.get_json()


def test_archive_series_and_restore(ws):
    client, cfg, st = ws
    tid = client.post("/api/tracks/new", json={"stem": A[0]}).get_json()["track_id"]
    annotate(client, A[0], tid)
    annotate(client, B[0])
    LS.assign(cfg, A, ["mito"])
    LS.assign(cfg, B, ["junk"])

    info = client.get("/api/archive").get_json()
    sets = {s["series"]: s for s in info["sets"]}
    assert sets["a_"]["count"] == 3 and sets["a_"]["annotated"] >= 1 and sets["b_"]["count"] == 2
    assert info["archives"] == []

    r = client.post("/api/archive/create", json={"stems": A, "label": "a_"}).get_json()
    assert r["ok"] and r["photos"] == 3, r
    zp = cfg.workspace_dir / "_archive_sets" / r["name"]
    names = zipfile.ZipFile(zp).namelist()
    assert {f"images/{s}.jpg" for s in A} <= set(names) and "polygons/a_001.json" in names
    assert "tracks.json" in names and "label_sets.json" in names

    # набір a_ прибрано повністю, b_ — на місці
    assert not any((cfg.images_dir / f"{s}.jpg").exists() for s in A)
    assert all((cfg.images_dir / f"{s}.jpg").exists() for s in B)
    assert not (cfg.polygons_dir / "a_001.json").exists() and (cfg.polygons_dir / "b_001.json").exists()
    assert st.get(A[0]) is None and st.get(B[0]) is not None
    assert not any(s in LS.load(cfg)["stems"] for s in A) and LS.load(cfg)["stems"]["b_001"] == ["junk"]
    assert f"a_#{tid}" not in T.load_tracks(cfg)["tracks"]
    assert not any(p.stem in A for p in (cfg.output_root / "manual").rglob("*") if p.is_file())
    info = client.get("/api/archive").get_json()
    assert [s["series"] for s in info["sets"]] == ["b_"]
    assert info["archives"][0]["name"] == r["name"] and info["archives"][0]["photos"] == 3

    # ♻ Повернути = імпорт
    scan = client.post("/api/archive/restore", json={"name": r["name"]}).get_json()
    assert scan["ok"] and sorted(scan["sources"][0]["stems"]) == A
    ap = client.post("/api/workspace/import-apply", json={
        "scan_id": scan["scan_id"], "picks": [{"idx": 0, "stems": A}]}).get_json()
    assert ap["ok"] and sorted(ap["merged_stems"]) == A
    assert ap["archive_labels"] == ["mito"]
    assert all((cfg.images_dir / f"{s}.jpg").exists() for s in A)
    shapes = json.loads((cfg.polygons_dir / "a_001.json").read_text())["shapes"]
    assert shapes[0]["flags"]["track_id"] == tid
    assert f"a_#{tid}" in T.load_tracks(cfg)["tracks"]          # трек повернувся
    assert (st.get(A[0]) or {}).get("status") == "selected"

    # видалити архів
    assert client.post("/api/archive/delete", json={"name": r["name"]}).get_json()["ok"]
    assert not zp.exists()
    assert client.post("/api/archive/delete", json={"name": r["name"]}).status_code == 404
    # шлях за межі папки архівів не приймається
    assert client.post("/api/archive/delete", json={"name": "../selections.json"}).status_code == 404


def test_archive_refuses_empty_and_unknown(ws):
    client, cfg, st = ws
    assert client.post("/api/archive/create", json={"stems": []}).status_code == 400
    r = client.post("/api/archive/create", json={"stems": ["nope_1"]})
    assert r.status_code == 500 and "НЕ прибрано" in r.get_json()["error"]
    assert all((cfg.images_dir / f"{s}.jpg").exists() for s in A + B)


def test_host_path(ws, monkeypatch):
    from routes.api_archive import _host_path
    client, cfg, st = ws
    monkeypatch.setenv("MP_HOST_DATA", r"D:\cryobiology-6\data")
    # робочий датасет не під /app/data → показується як є
    assert _host_path(cfg) == str(cfg.workspace_dir / "_archive_sets")
