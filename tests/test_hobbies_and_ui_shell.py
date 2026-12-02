"""Tests for unified Hobbies storage/API, navigate_ui('hobbies'), schema budget, and redesigned UI shell."""

from __future__ import annotations

import json

from fastapi.testclient import TestClient

from app import db, tools
from app.server import app


def _isolate(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("LIFEHUB_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LIFEHUB_DISABLE_AUTO_SYNC", "1")
    db._initialized_db_paths.clear()
    db.init_db()


def test_unified_hobbies_db_crud_and_filtering(monkeypatch, tmp_path):
    _isolate(monkeypatch, tmp_path)

    art = db.create_art_item("Charcoal Portrait", status="wip", notes="Values pass")
    game = db.create_game("Hollow Knight", status="playing", platform="PC", rating=9, notes="Greenpath")
    book = db.create_hobby_item(
        "Dune",
        category="Reading",
        status="active",
        rating=9,
        meta="Book 1",
        notes="Halfway through",
    )
    music = db.create_hobby_item(
        "Fingerstyle Acoustic",
        category="Music",
        status="idea",
        meta="Guitar",
    )

    unified = db.list_unified_hobbies()
    assert unified["total_count"] == 4
    cat_map = {c["name"]: c["count"] for c in unified["categories"]}
    assert cat_map == {"Art": 1, "Gaming": 1, "Music": 1, "Reading": 1}
    assert unified["counts"] == {"all": 4, "active": 3, "idea": 1, "on_hold": 0, "completed": 0}

    reading_only = db.list_unified_hobbies(category="reading")
    assert len(reading_only["items"]) == 1
    assert reading_only["items"][0]["id"] == book["id"]
    assert reading_only["items"][0]["source"] == "hobby"
    # Full category list stays intact while filtered
    assert len(reading_only["categories"]) == 4

    ideas_only = db.list_unified_hobbies(status="idea")
    assert [i["id"] for i in ideas_only["items"]] == [music["id"]]

    updated = db.update_hobby_item(
        book["id"],
        {"status": "completed", "rating": 10, "notes": "Finished!"},
    )
    assert updated is not None
    assert updated["status"] == "completed"
    assert updated["rating"] == 10

    search_hits = db.search_everything("Guitar")
    assert any(h["type"] == "hobby" and h["title"] == "Fingerstyle Acoustic" for h in search_hits)

    assert db.delete_hobby_item(music["id"]) is True
    assert db.get_hobby_item(music["id"]) is None
    assert db.get_art_item(art["id"]) is not None
    assert db.get_game(game["id"]) is not None


def test_hobbies_api_routing_and_dashboard(monkeypatch, tmp_path):
    monkeypatch.setenv("LIFEHUB_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LIFEHUB_DISABLE_AUTO_SYNC", "1")
    db._initialized_db_paths.clear()

    with TestClient(app) as client:
        r_art = client.post(
            "/api/hobbies",
            json={"title": "Ink Study", "category": "Art", "status": "active", "notes": "Brush pen"},
        )
        assert r_art.status_code == 201
        art_u = r_art.json()["item"]
        assert art_u["source"] == "art"
        assert art_u["category"] == "Art"
        assert len(client.get("/api/art").json()["items"]) == 1

        r_game = client.post(
            "/api/hobbies",
            json={
                "title": "Elden Ring",
                "category": "Gaming",
                "status": "active",
                "meta": "PC",
                "rating": 10,
                "notes": "Shadow Keep",
            },
        )
        assert r_game.status_code == 201
        game_u = r_game.json()["item"]
        assert game_u["source"] == "game"
        assert game_u["meta"] == "PC"
        assert len(client.get("/api/games").json()["items"]) == 1

        r_custom = client.post(
            "/api/hobbies",
            json={
                "title": "Designing Data-Intensive Apps",
                "category": "Reading",
                "status": "idea",
                "meta": "Book",
                "rating": 8,
            },
        )
        assert r_custom.status_code == 201
        custom_u = r_custom.json()["item"]
        assert custom_u["source"] == "hobby"
        assert custom_u["category"] == "Reading"

        listed = client.get("/api/hobbies", params={"category": "Reading"}).json()
        assert len(listed["items"]) == 1
        assert listed["items"][0]["title"] == "Designing Data-Intensive Apps"
        assert [c["name"] for c in listed["categories"]] == ["Art", "Gaming", "Reading"]

        p_game = client.patch(
            f"/api/hobbies/game/{game_u['id']}",
            json={"status": "completed", "meta": "PS5", "rating": 9},
        )
        assert p_game.status_code == 200
        assert p_game.json()["item"]["status"] == "completed"
        native_games = client.get("/api/games").json()["items"]
        assert native_games[0]["status"] == "finished"
        assert native_games[0]["platform"] == "PS5"

        p_custom = client.patch(
            f"/api/hobbies/hobby/{custom_u['id']}",
            json={"status": "active", "notes": "Chapter 4"},
        )
        assert p_custom.status_code == 200
        assert p_custom.json()["item"]["status"] == "active"

        dash = client.get("/api/dashboard").json()
        assert "art_wips" in dash and "playing_games" in dash
        active_titles = {h["title"] for h in dash["active_hobbies"]}
        assert {"Ink Study", "Designing Data-Intensive Apps"}.issubset(active_titles)

        assert client.delete(f"/api/hobbies/hobby/{custom_u['id']}").status_code == 200
        assert client.delete(f"/api/hobbies/art/{art_u['id']}").status_code == 200
        assert client.delete(f"/api/hobbies/game/{game_u['id']}").status_code == 200
        assert client.get("/api/hobbies").json()["total_count"] == 0


def test_navigate_ui_hobbies_and_schema_budget():
    assert len(tools.TOOL_SCHEMAS) == 24
    assert len(json.dumps(tools.TOOL_SCHEMAS)) < 12500

    res = tools.execute_tool("navigate_ui", {"view": "hobbies"})
    assert res["navigate_to"] == "hobbies"
    assert res["result"]["navigated_to"] == "hobbies"


def test_ui_shell_routes_and_structural_anchors(monkeypatch, tmp_path):
    monkeypatch.setenv("LIFEHUB_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LIFEHUB_DISABLE_AUTO_SYNC", "1")
    db._initialized_db_paths.clear()

    with TestClient(app) as client:
        html = client.get("/").text
        assert 'id="view-hobbies"' in html
        assert 'data-view="hobbies"' in html
        assert 'id="theme-toggle-btn"' in html
        assert 'id="capture-mode-select"' in html
        assert 'id="view-art"' not in html
        assert 'id="view-gaming"' not in html

        css = client.get("/styles.css").text
        assert '[data-theme="light"]' in css
        assert '[data-theme="dark"]' in css
        assert ".notes-shell" in css
        assert ".note-title-bare" in css
        assert ".note-body-bare" in css
        assert ".hobby-cat-bar" in css

        js = client.get("/app.js").text
        assert "function applyTheme" in js
        assert "function flushNoteAutoSave" in js
        assert "function scheduleNoteAutoSave" in js
        assert "async function renderHobbies" in js
