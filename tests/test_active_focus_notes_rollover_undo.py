"""Tests for Task-Linked Timer <-> Note Sync, Active-Session Voice Routing, Daily Rollover, and Agent Undo."""

from __future__ import annotations

import asyncio
import json
from datetime import timedelta

from fastapi.testclient import TestClient

from app import agent, ai, db, tools
from app.config import save_settings
from app.server import app


def _isolate_env(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("LIFEHUB_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LIFEHUB_DISABLE_AUTO_SYNC", "1")
    db._initialized_db_paths.clear()
    db.init_db()


def test_timer_auto_links_task_note_and_quick_note_sync(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)

    with TestClient(app) as client:
        # Create a daily task without a connected note yet
        t_res = client.post(
            "/api/tasks",
            json={
                "title": "Stanford AI Lecture 1",
                "list_type": "daily",
                "category": "Lectures",
                "daily_target_minutes": 30,
                "due_date": db.today_str(),
                "timeline": "Today",
            },
        )
        assert t_res.status_code == 201
        task = t_res.json()["item"]
        assert task["note_id"] is None

        # Start Focus Timer linked to that task
        st1 = client.post(
            "/api/timer/control",
            json={
                "action": "start",
                "mode": "countdown",
                "duration_minutes": 30,
                "subject": "Lectures",
                "topic": task["title"],
                "task_id": task["id"],
            },
        )
        assert st1.status_code == 200
        assert st1.json()["state"]["active"] is True
        assert st1.json()["state"]["task_id"] == task["id"]
        assert st1.json()["state"]["note_id"] is None

        # Quick-note from Timer view auto-creates connected note AND syncs active_timer.note_id
        qn1 = client.post(
            "/api/timer/quick-note",
            json={"text": "Backprop applies chain rule layer by layer", "as_checklist": False},
        )
        assert qn1.status_code == 200
        note = qn1.json()["note"]
        assert qn1.json()["task"]["note_id"] == note["id"]
        assert qn1.json()["state"]["note_id"] == note["id"]
        assert "Backprop applies chain rule" in note["content"]

        # Quick-note as research checklist item appends `- [ ] ...`
        qn2 = client.post(
            "/api/timer/quick-note",
            json={"text": "Verify Jacobian dimensions", "as_checklist": True},
        )
        assert qn2.status_code == 200
        assert "- [ ] Verify Jacobian dimensions" in qn2.json()["note"]["content"]

        # Backdate active_timer so elapsed_seconds >= 1 before stopping
        with db.get_conn() as conn:
            conn.execute("UPDATE active_timer SET started_at_epoch = started_at_epoch - 120 WHERE id = 1")

        # Stopping & restarting timer for the same task automatically pre-links note_id!
        client.post("/api/timer/control", json={"action": "stop", "save_session": True})
        sessions = client.get("/api/study/sessions").json()["items"]
        assert len(sessions) == 1
        assert sessions[0]["note_id"] == note["id"]

        st2 = client.post(
            "/api/timer/control",
            json={"action": "start", "mode": "countdown", "duration_minutes": 30, "task_id": task["id"]},
        )
        assert st2.status_code == 200
        assert st2.json()["state"]["note_id"] == note["id"]
        assert st2.json()["state"]["note_title"] == note["title"]


def test_active_focus_voice_agent_and_offline_route_notes_to_active_task(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)
    save_settings({"groq_api_key": "gsk_testkey123456", "groq_model": "openai/gpt-oss-120b"})

    task_a = db.create_task(
        title="Watch Stanford Agentic AI Lecture 2",
        list_type="daily",
        category="Lectures",
        due_date=db.today_str(),
        timeline="Today",
    )
    db.start_timer_and_autosave(
        mode="countdown",
        duration_minutes=45,
        subject="Lectures",
        topic=task_a["title"],
        task_id=task_a["id"],
    )

    # 1) Online agent: system prompt includes [ACTIVE FOCUS SESSION], and accidental create_note is bridged to task_a
    seen_system_prompts: list[str] = []
    round_state = {"calls": 0}

    async def fake_step_active(messages, api_key, model, use_tools=True):
        round_state["calls"] += 1
        if round_state["calls"] == 1:
            seen_system_prompts.append(messages[0]["content"])
            return (
                {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_create_orphan",
                            "function": {
                                "name": "create_note",
                                "arguments": json.dumps(
                                    {
                                        "title": "Backprop question",
                                        "content": "Review matrix calculus.",
                                        "checklist_items": ["Check backpropagation math"],
                                    }
                                ),
                            },
                        }
                    ],
                },
                model,
            )
        return (
            {"role": "assistant", "content": "Added to your active task's note.", "tool_calls": []},
            model,
        )

    monkeypatch.setattr(agent, "_call_groq_agent_step", fake_step_active)
    res1 = asyncio.run(agent.run_agent_turn("remember to check backpropagation math"))
    assert "[ACTIVE FOCUS SESSION" in seen_system_prompts[0]
    assert f"task_id={task_a['id']}" in seen_system_prompts[0]
    assert res1["can_undo"] is True

    refreshed_task = db.get_task(task_a["id"])
    assert refreshed_task["note_id"] is not None
    assert db.get_timer_state()["note_id"] == refreshed_task["note_id"]
    linked_note = db.get_note(refreshed_task["note_id"])
    assert "- [ ] Check backpropagation math" in linked_note["content"]
    assert len(db.list_notes()) == 1

    # 2) Offline agent fallback while focus timer is active appends `- [ ]` to active task's connected note
    reply_off, actions_off, _ = agent._offline_agent_fallback("remember to derive the chain rule")
    assert linked_note["title"] in reply_off
    assert any(a["domain"] == "note" for a in actions_off)
    assert "- [ ] derive the chain rule" in db.get_note(refreshed_task["note_id"])["content"]
    assert len(db.list_notes()) == 1

    # 3) Smart capture (mode="auto") while focus timer is active routes note into task_a's connected note
    async def fake_capture_chat(messages, api_key, model, json_mode=False, temperature=0.2):
        return (
            json.dumps(
                {
                    "summary": "Saved lecture takeaway",
                    "actions": [
                        {
                            "type": "note",
                            "title": "Residual Connections",
                            "content": "Residual connections prevent vanishing gradients.",
                        }
                    ],
                }
            ),
            model,
        )

    monkeypatch.setattr(ai, "_call_groq_chat", fake_capture_chat)
    asyncio.run(
        ai.smart_capture("Key takeaway: residual connections prevent vanishing gradients", mode="auto")
    )
    assert "Residual connections prevent vanishing gradients." in db.get_note(refreshed_task["note_id"])["content"]
    assert len(db.list_notes()) == 1

    # 4) Explicit "create a new note ..." DOES create a separate standalone note
    explicit_state = {"calls": 0}

    async def fake_step_separate(messages, api_key, model, use_tools=True):
        explicit_state["calls"] += 1
        if explicit_state["calls"] == 1:
            return (
                {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_sep_note",
                            "function": {
                                "name": "create_note",
                                "arguments": json.dumps(
                                    {"title": "Art Color Ideas", "content": "Warm ochre shadows", "folder": "Ideas"}
                                ),
                            },
                        }
                    ],
                },
                model,
            )
        return ({"role": "assistant", "content": "Created separate note.", "tool_calls": []}, model)

    monkeypatch.setattr(agent, "_call_groq_agent_step", fake_step_separate)
    asyncio.run(agent.run_agent_turn("create a new note about art color ideas"))
    assert len(db.list_notes()) == 2


def test_daily_rollover_and_idempotent_habit_pull(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)
    today = db.today_str()
    yesterday = (db.dt_date.fromisoformat(today) - timedelta(days=1)).isoformat()

    overdue = db.create_task(
        title="Submit lab form",
        list_type="daily",
        due_date=yesterday,
        timeline="Yesterday",
    )
    habit = db.create_task(
        title="SQL LeetCode practice",
        list_type="daily",
        category="Coding",
        is_recurring=True,
        target_days=10,
        daily_target_minutes=30,
        progress_mode="days",
        timeline="Next 10 days",
    )

    with TestClient(app) as client:
        plan_res = client.get("/api/tasks/daily-plan")
        assert plan_res.status_code == 200
        plan = plan_res.json()
        assert any(t["id"] == overdue["id"] for t in plan["stale_tasks"])
        assert any(t["id"] == habit["id"] for t in plan["available_habits"])

        roll = client.post(
            "/api/tasks/rollover",
            json={"move_to_today_ids": [overdue["id"]], "pull_habit_ids": [habit["id"]]},
        )
        assert roll.status_code == 200
        body = roll.json()
        assert len(body["moved"]) == 1
        assert body["moved"][0]["due_date"] == today
        assert len(body["pulled"]) == 1
        pulled = body["pulled"][0]
        assert pulled["parent_task_id"] == habit["id"]
        assert pulled["daily_target_minutes"] == 30
        assert pulled["due_date"] == today
        assert pulled["is_today_task"] is True

        # Second pull on same day is idempotent -> no duplicate child created
        roll2 = client.post("/api/tasks/rollover", json={"pull_habit_ids": [habit["id"]]})
        assert roll2.status_code == 200
        assert roll2.json()["pulled"] == []
        today_children = [
            t for t in db.list_tasks(list_type="daily") if t.get("parent_task_id") == habit["id"]
        ]
        assert len(today_children) == 1
        assert body["daily_plan"]["stale_tasks"] == []
        assert body["daily_plan"]["available_habits"] == []


def test_agent_message_undo_reverts_created_and_appended_items(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)
    save_settings({"groq_api_key": "gsk_testkey123456", "groq_model": "openai/gpt-oss-120b"})

    existing_note = db.create_note(
        title="Research Scratchpad",
        content="## Initial\nOriginal baseline.",
        folder="Study",
    )

    calls = {"n": 0}

    async def fake_step_undo(messages, api_key, model, use_tools=True):
        calls["n"] += 1
        if calls["n"] == 1:
            return (
                {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "c_task",
                            "function": {
                                "name": "create_task",
                                "arguments": json.dumps({"title": "Accidental Voice Task", "list_type": "daily"}),
                            },
                        },
                        {
                            "id": "c_note",
                            "function": {
                                "name": "append_to_note",
                                "arguments": json.dumps(
                                    {"note_id": existing_note["id"], "text": "Unwanted appended line"}
                                ),
                            },
                        },
                    ],
                },
                model,
            )
        return ({"role": "assistant", "content": "Created task and updated note.", "tool_calls": []}, model)

    monkeypatch.setattr(agent, "_call_groq_agent_step", fake_step_undo)
    turn = asyncio.run(agent.run_agent_turn("Add accidental task and update Research Scratchpad"))
    assert turn["can_undo"] is True
    msg_id = turn["message_id"]
    assert len(db.list_tasks()) == 1
    assert "Unwanted appended line" in db.get_note(existing_note["id"])["content"]

    with TestClient(app) as client:
        u1 = client.post(f"/api/agent/messages/{msg_id}/undo")
        assert u1.status_code == 200
        assert u1.json()["reverted_count"] == 2
        assert all(a.get("undone") is True for a in u1.json()["actions"])
        assert db.list_tasks() == []
        assert db.get_note(existing_note["id"])["content"] == "## Initial\nOriginal baseline."

        # Calling undo again is a clean no-op
        u2 = client.post(f"/api/agent/messages/{msg_id}/undo")
        assert u2.status_code == 200
        assert u2.json()["reverted_count"] == 0
