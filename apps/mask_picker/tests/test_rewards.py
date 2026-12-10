"""🛒 Магазин (rewards.py): полігони рахуються при збереженні кадру на ім'я з X-MP-User,
час — від браузера (обмеження на запит), купівля / вдягання, окремі рахунки на ім'я."""
from __future__ import annotations

import json
import sys
from pathlib import Path
from urllib.parse import quote

import pytest
from PIL import Image

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from app import create_app  # noqa: E402
from state import Config, StateStore, _discover_models  # noqa: E402


@pytest.fixture
def ws(tmp_path):
    (tmp_path / "images").mkdir()
    for s in ("f_001", "f_002"):
        Image.new("RGB", (50, 50)).save(tmp_path / "images" / f"{s}.jpg")
    cfg = Config(images_dir=tmp_path / "images", output_root=tmp_path / "output",
                 selected_dir=tmp_path / "selected", skipped_dir=tmp_path / "skipped",
                 polygons_dir=tmp_path / "polygons", groups_dir=tmp_path / "groups",
                 workspace_dir=tmp_path, labels_file=tmp_path / "labels.json",
                 group_classes_file=tmp_path / "gc.json")
    for d in (cfg.output_root, cfg.selected_dir, cfg.skipped_dir, cfg.polygons_dir, cfg.groups_dir):
        d.mkdir()
    cfg.models = _discover_models(cfg.output_root, cfg.images_dir)
    return create_app(cfg, StateStore(tmp_path / "selections.json")).test_client(), cfg


def SH(n):
    return [{"label": "nucleus", "points": [[1 + i, 1], [5 + i, 1], [5 + i, 5]], "shape_type": "polygon",
             "group_id": None, "flags": {}} for i in range(n)]


def save(c, stem, n, user):
    r = c.post(f"/api/polygons/{stem}", json={"shapes": SH(n), "imageHeight": 50, "imageWidth": 50},
               headers={"X-MP-User": quote(user)})
    assert r.status_code == 200


def view(c, user):
    return c.get("/api/rewards", headers={"X-MP-User": quote(user)}).get_json()


def test_polygons_and_time_per_user(ws):
    c, cfg = ws
    save(c, "f_001", 3, "Артем")
    save(c, "f_001", 5, "Артем")          # +2
    save(c, "f_001", 1, "Артем")          # видалення не віднімаються
    save(c, "f_002", 4, "Оля")
    assert view(c, "Артем")["polygons"] == 5 and view(c, "Оля")["polygons"] == 4
    c.post("/api/rewards/time", json={"seconds": 90, "user": "Артем"})
    c.post("/api/rewards/time", json={"seconds": 99999, "user": "Артем"})   # обмеження 120 с за запит
    v = view(c, "Артем")
    assert v["seconds"] == 210 and v["balance"] == 5 + 3
    assert json.loads((cfg.workspace_dir / "rewards.json").read_text())["users"]["Оля"]["polygons"] == 4


def test_buy_and_equip(ws):
    c, cfg = ws
    save(c, "f_001", 40, "A")
    r = c.post("/api/rewards/buy", json={"item": "theme_neon", "user": "A"})
    assert r.status_code == 400 and "не вистачає" in r.get_json()["error"]
    v = c.post("/api/rewards/buy", json={"item": "theme_ocean", "user": "A"}).get_json()
    assert v["balance"] == 10 and v["equipped"]["theme"] == "theme_ocean" and "theme_ocean" in v["owned"]
    assert c.post("/api/rewards/buy", json={"item": "theme_ocean", "user": "A"}).status_code == 400   # вдруге
    v = c.post("/api/rewards/equip", json={"slot": "theme", "item": None, "user": "A"}).get_json()
    assert "theme" not in v["equipped"]
    assert c.post("/api/rewards/equip", json={"slot": "theme", "item": "theme_forest", "user": "A"}).status_code == 400
    assert c.post("/api/rewards/buy", json={"item": "nope", "user": "A"}).status_code == 404


def test_cheat_code(ws):
    c, cfg = ws
    assert c.post("/api/rewards/cheat", json={"code": "nope", "user": "A"}).status_code == 400
    v = c.post("/api/rewards/cheat", json={"code": "money", "user": "A"}).get_json()
    assert v["balance"] == 1000
    v = c.post("/api/rewards/buy", json={"item": "badge_king", "user": "A"}).get_json()
    assert v["balance"] == 500 and v["equipped"]["badge"] == "badge_king"
