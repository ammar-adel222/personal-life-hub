"""Regression tests for custom timer duration parsing, runtime safeguard, and Groq payload budget."""

from __future__ import annotations

import asyncio
import json

from app import agent, db, tools
from app.config import save_settings


def _isolate_env(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("LIFEHUB_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LIFEHUB_DISABLE_AUTO_SYNC", "1")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    db._initialized_db_paths.clear()
    db.init_db()


def test_parse_duration_minutes_handles_hyphens_words_and_whisper_slips():
    assert agent.parse_duration_minutes("Start a 60-minute timer for reading surveys") == 60.0
    assert agent.parse_duration_minutes("Start a 45 minute focus timer") == 45.0
    assert agent.parse_duration_minutes("Start a 90m timer") == 90.0
    assert agent.parse_duration_minutes("Start one hour timer for LeetCode") == 60.0
    assert agent.parse_duration_minutes("Start an hour timer for studying") == 60.0
    assert agent.parse_duration_minutes("open on our timer for surveys") == 60.0
    assert agent.parse_duration_minutes("start half an hour timer") == 30.0
    assert agent.parse_duration_minutes("one and a half hours focus") == 90.0
    assert agent.parse_duration_minutes("1 hour 30 minutes timer") == 90.0
    assert agent.parse_duration_minutes("forty-five minutes timer") == 45.0
    assert agent.parse_duration_minutes("sixty-minute timer for graduation project") == 60.0
    assert agent.parse_duration_minutes("two hours deep work") == 120.0
    assert agent.parse_duration_minutes("Start a timer for studying") is None


def test_offline_fallback_starts_exact_60m_and_one_hour_timers(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)
    save_settings({"groq_api_key": ""})

    reply_60, actions_60, _ = agent._offline_agent_fallback(
        "Start a 60-minute timer for reading surveys for our graduation project."
    )
    assert "60" in reply_60
    assert any(a.get("domain") == "timer" for a in actions_60)
    assert db.get_timer_state()["target_seconds"] == 3600

    tools.execute_tool("control_study_timer", {"action": "reset"})
    _, actions_1h, _ = agent._offline_agent_fallback("Start one hour timer for LeetCode")
    assert any(a.get("domain") == "timer" for a in actions_1h)
    assert db.get_timer_state()["target_seconds"] == 3600

    tools.execute_tool("control_study_timer", {"action": "reset"})
    _, actions_slip, _ = agent._offline_agent_fallback("open on our timer for surveys")
    assert any(a.get("domain") == "timer" for a in actions_slip)
    assert db.get_timer_state()["target_seconds"] == 3600

    tools.execute_tool("control_study_timer", {"action": "reset"})
    agent._offline_agent_fallback("start half an hour timer")
    assert db.get_timer_state()["target_seconds"] == 1800


def test_online_agent_overrides_default_25m_when_user_asked_for_60m(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)
    save_settings({"groq_api_key": "gsk_testkey123456", "groq_model": "openai/gpt-oss-120b"})

    calls_default_25 = {"n": 0}

    async def fake_step_default_25(messages, api_key, model, use_tools=True):
        calls_default_25["n"] += 1
        if calls_default_25["n"] == 1:
            return (
                {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_timer_1",
                            "function": {
                                "name": "control_study_timer",
                                "arguments": json.dumps(
                                    {
                                        "action": "start",
                                        "duration_minutes": 25,
                                        "subject": "Graduation Project",
                                    }
                                ),
                            },
                        }
                    ],
                },
                model,
            )
        tool_result = json.loads(messages[-1]["content"])
        assert tool_result["timer"]["target_seconds"] == 3600
        return (
            {"role": "assistant", "content": "Started a 60-minute timer for Graduation Project.", "tool_calls": []},
            model,
        )

    monkeypatch.setattr(agent, "_call_groq_agent_step", fake_step_default_25)
    res1 = asyncio.run(agent.run_agent_turn("Start a 60-minute timer for reading surveys."))
    assert res1["ai_used"] is True
    assert db.get_timer_state()["target_seconds"] == 3600

    tools.execute_tool("control_study_timer", {"action": "reset"})
    calls_omitted = {"n": 0}

    async def fake_step_omitted(messages, api_key, model, use_tools=True):
        calls_omitted["n"] += 1
        if calls_omitted["n"] == 1:
            return (
                {
                    "role": "assistant",
                    "content": "",
                    "tool_calls": [
                        {
                            "id": "call_timer_2",
                            "function": {
                                "name": "control_study_timer",
                                "arguments": json.dumps({"action": "start", "subject": "LeetCode"}),
                            },
                        }
                    ],
                },
                model,
            )
        return (
            {"role": "assistant", "content": "Started a 60-minute timer for LeetCode.", "tool_calls": []},
            model,
        )

    monkeypatch.setattr(agent, "_call_groq_agent_step", fake_step_omitted)
    res2 = asyncio.run(agent.run_agent_turn("Start one hour timer for LeetCode."))
    assert res2["ai_used"] is True
    assert db.get_timer_state()["target_seconds"] == 3600


def test_compact_tool_results_and_schema_budget_stay_under_groq_limits(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)

    schema_chars = len(json.dumps(tools.TOOL_SCHEMAS))
    assert len(tools.TOOL_SCHEMAS) == 24
    assert schema_chars < 12500

    for i in range(30):
        db.create_task(
            title=f"Survey Reading Part {i + 1} - Graduation Project Research",
            list_type="daily" if i % 2 == 0 else "want_to_do",
            priority="high" if i % 3 == 0 else "normal",
            category="Graduation",
            progress_note="Detailed long note " + ("x" * 180),
            checklist_items=[f"Substep A {i}", f"Substep B {i}", f"Substep C {i}"],
        )
        tools.execute_tool(
            "create_note",
            {
                "title": f"Study Note {i + 1}",
                "folder": "Graduation",
                "summary": "Long summary " + ("y" * 120),
                "content": "Long note body " + ("z" * 400),
            },
        )

    raw_tasks = tools.execute_tool("list_tasks", {})["result"]
    raw_tasks_chars = len(json.dumps(raw_tasks))
    assert raw_tasks_chars > 6000
    assert len(raw_tasks["tasks"]) == 30

    compact_tasks = agent._compact_tool_result_for_llm("list_tasks", raw_tasks)
    compact_tasks_chars = len(json.dumps(compact_tasks))
    assert compact_tasks_chars <= 3500
    assert len(raw_tasks["tasks"]) == 30

    raw_overview = tools.execute_tool("get_today_overview", {})["result"]
    assert len(json.dumps(raw_overview)) > 6000
    compact_overview = agent._compact_tool_result_for_llm("get_today_overview", raw_overview)
    compact_overview_chars = len(json.dumps(compact_overview))
    assert compact_overview_chars <= 3500
    assert compact_overview["today"] == raw_overview["today"]
