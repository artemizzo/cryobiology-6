"""🛒 Магазин і рахунок анотатора (rewards.py): GET стан, +час, купити, вдягнути."""
from __future__ import annotations

from urllib.parse import unquote

from flask import Blueprint, jsonify, request

import rewards as R
from state import Config, StateStore
from catalog import CatalogService


def request_user(body: dict | None = None) -> str:
    """Ім'я анотатора: заголовок X-MP-User (його ставить api.js; закодований — кирилиця),
    або поле user у тілі / query (sendBeacon заголовків не має)."""
    name = unquote(request.headers.get("X-MP-User") or "")
    if not name and body:
        name = str(body.get("user") or "")
    if not name:
        name = request.args.get("user") or ""
    return name.strip()[:60] or "anonymous"


def make_blueprint(cfg: Config, state: StateStore, catalog: CatalogService) -> Blueprint:
    bp = Blueprint("api_rewards", __name__)

    def _ws():
        if cfg.workspace_dir is None:
            return jsonify({"error": "Не в workspace-режимі."}), 400
        return None

    @bp.route("/api/rewards", methods=["GET"])
    def api_rewards_get():
        if (r := _ws()):
            return r
        return jsonify({"ok": True, **R.view(cfg, request_user())})

    @bp.route("/api/rewards/time", methods=["POST"])
    def api_rewards_time():
        if (r := _ws()):
            return r
        body = request.get_json(force=True, silent=True) or {}
        try:
            sec = int(body.get("seconds") or 0)
        except (TypeError, ValueError):
            sec = 0
        R.add(cfg, request_user(body), seconds=sec)
        return jsonify({"ok": True})

    @bp.route("/api/rewards/buy", methods=["POST"])
    def api_rewards_buy():
        if (r := _ws()):
            return r
        body = request.get_json(silent=True) or {}
        try:
            return jsonify({"ok": True, **R.buy(cfg, request_user(body), str(body.get("item") or ""))})
        except KeyError as e:
            return jsonify({"error": str(e).strip("'")}), 404
        except ValueError as e:
            return jsonify({"error": str(e)}), 400

    @bp.route("/api/rewards/cheat", methods=["POST"])
    def api_rewards_cheat():
        if (r := _ws()):
            return r
        body = request.get_json(silent=True) or {}
        try:
            return jsonify({"ok": True, **R.cheat(cfg, request_user(body), str(body.get("code") or ""))})
        except ValueError as e:
            return jsonify({"error": str(e)}), 400

    @bp.route("/api/rewards/equip", methods=["POST"])
    def api_rewards_equip():
        if (r := _ws()):
            return r
        body = request.get_json(silent=True) or {}
        try:
            return jsonify({"ok": True, **R.equip(cfg, request_user(body), str(body.get("slot") or ""),
                                                  body.get("item") or None)})
        except ValueError as e:
            return jsonify({"error": str(e)}), 400

    return bp
