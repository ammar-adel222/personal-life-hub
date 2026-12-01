"""Pure-Python multi-turn tool-calling agent for Personal Life Hub."""

from __future__ import annotations

import json
import re
from datetime import datetime, timedelta
from typing import Any

import httpx

from app import ai, db, tools, watchlist
from app.config import ALLOWED_GROQ_MODELS, load_settings

GROQ_BASE_URL = "https://api.groq.com/openai/v1"
FALLBACK_CHAT_MODEL = "openai/gpt-oss-20b"
MAX_TOOL_ROUNDS = 12


def _build_calendar_context() -> str:
    now = datetime.now()
    rows = [f"Today: {now.strftime('%A, %Y-%m-%d')}"]
    upcoming = []
    for delta in (1, 2, 3, 4, 5, 6, 7, 10, 14):
        dt = now + timedelta(days=delta)
        upcoming.append(f"+{delta}d={dt.strftime('%a %Y-%m-%d')}")
    rows.append("Upcoming: " + ", ".join(upcoming))
    return "\n".join(rows)


_WORD_NUM_MAP: dict[str, float] = {
    "a": 1.0,
    "an": 1.0,
    "one": 1.0,
    "two": 2.0,
    "three": 3.0,
    "four": 4.0,
    "five": 5.0,
    "six": 6.0,
    "seven": 7.0,
    "eight": 8.0,
    "nine": 9.0,
    "ten": 10.0,
    "eleven": 11.0,
    "twelve": 12.0,
    "fifteen": 15.0,
    "twenty": 20.0,
    "twenty-five": 25.0,
    "thirty": 30.0,
    "thirty-five": 35.0,
    "forty": 40.0,
    "forty-five": 45.0,
    "fifty": 50.0,
    "fifty-five": 55.0,
    "sixty": 60.0,
    "seventy": 70.0,
    "seventy-five": 75.0,
    "eighty": 80.0,
    "ninety": 90.0,
    "hundred": 100.0,
}
_TENS_MAP = {
    "twenty": 20.0,
    "thirty": 30.0,
    "forty": 40.0,
    "fifty": 50.0,
    "sixty": 60.0,
    "seventy": 70.0,
    "eighty": 80.0,
    "ninety": 90.0,
}
_ONES_MAP = {
    "one": 1.0,
    "two": 2.0,
    "three": 3.0,
    "four": 4.0,
    "five": 5.0,
    "six": 6.0,
    "seven": 7.0,
    "eight": 8.0,
    "nine": 9.0,
}
_NUM_WORD_PATTERN = (
    r"(?:(?:one|a)[\s-]+hundred(?:[\s-]+(?:and[\s-]+)?"
    r"(?:(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)(?:[\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?"
    r"|eleven|twelve|fifteen|ten|one|two|three|four|five|six|seven|eight|nine))?"
    r"|(?:twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[\s-]+(?:one|two|three|four|five|six|seven|eight|nine)"
    r"|twenty-five|thirty-five|forty-five|fifty-five|seventy-five"
    r"|fifteen|eleven|twelve|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred"
    r"|one|two|three|four|five|six|seven|eight|nine|ten|an|a)"
)


def _parse_num_token(tok: str) -> float | None:
    clean = re.sub(r"\s+", " ", (tok or "").strip().lower())
    if not clean:
        return None
    try:
        return float(clean)
    except ValueError:
        pass
    if clean in _WORD_NUM_MAP:
        return _WORD_NUM_MAP[clean]
    if clean in ("a hundred", "one hundred"):
        return 100.0
    m_h = re.match(r"^(?:one\s+|a\s+)?hundred(?:\s+and)?[\s-]+(.+)$", clean)
    if m_h:
        sub = _parse_num_token(m_h.group(1))
        if sub is not None:
            return 100.0 + sub
    parts = re.split(r"[\s-]+", clean)
    if len(parts) == 2 and parts[0] in _TENS_MAP and parts[1] in _ONES_MAP:
        return _TENS_MAP[parts[0]] + _ONES_MAP[parts[1]]
    return None


def parse_duration_minutes(text: str) -> float | None:
    """Parse spoken or typed durations ('60-minute', 'one hour', 'half an hour', '1h 30m') into minutes."""
    lower = (text or "").lower()
    if not lower.strip():
        return None

    m_and_half = re.search(
        r"\b(\d+(?:\.\d+)?|one|two|three|four|an?)[\s-]+and[\s-]+a[\s-]+half[\s-]+(?:hours?|hrs?|hr)\b",
        lower,
    )
    if m_and_half:
        base = _parse_num_token(m_and_half.group(1))
        if base is not None and base > 0:
            return round((base + 0.5) * 60.0, 2)

    m_combo = re.search(
        r"\b(\d+(?:\.\d+)?|one|two|three|four|an?)[\s-]+(?:hours?|hrs?|hr|h)[\s,]+(?:and[\s,]+)?(\d+(?:\.\d+)?|thirty|fifteen|forty[\s-]+five|twenty[\s-]+five)[\s-]+(?:minutes?|mins?|min|m)\b",
        lower,
    )
    if m_combo:
        hrs = _parse_num_token(m_combo.group(1))
        mins = _parse_num_token(m_combo.group(2))
        if hrs is not None and mins is not None:
            total = hrs * 60.0 + mins
            if total > 0:
                return round(total, 2)

    if re.search(r"\bhalf[\s-]+(?:an[\s-]+)?hour\b", lower):
        return 30.0
    if re.search(r"\bthree[\s-]+quarters?[\s-]+(?:of[\s-]+an[\s-]+)?hour\b", lower):
        return 45.0
    if re.search(r"\bquarter[\s-]+(?:of[\s-]+an[\s-]+)?hour\b", lower):
        return 15.0

    m_digits = re.search(
        r"\b(\d+(?:\.\d+)?)[\s-]*(hours?|hrs?|hr|h|minutes?|mins?|min|m)\b",
        lower,
    )
    if m_digits:
        val = float(m_digits.group(1))
        total = val * 60.0 if m_digits.group(2).startswith("h") else val
        if total > 0:
            return round(total, 2)

    m_words = re.search(
        rf"\b({_NUM_WORD_PATTERN})[\s-]+(hours?|hrs?|hr|minutes?|mins?|min)\b",
        lower,
    )
    if m_words:
        word_tok = m_words.group(1).strip().lower()
        unit = m_words.group(2).strip().lower()
        # Avoid false positives like "wait a minute" -> only allow "a"/"an" for hours
        if not (word_tok in ("a", "an") and not unit.startswith("h")):
            val = _parse_num_token(word_tok)
            if val is not None and val > 0:
                total = val * 60.0 if unit.startswith("h") else val
                return round(total, 2)

    # Common Whisper phonetic slip for "one hour timer" ("on our timer")
    if re.search(r"\b(?:one|an|a|on)[\s-]+our[\s-]+timer\b", lower):
        return 60.0

    return None


def _compact_task_for_llm(t: dict[str, Any], include_steps: bool = True) -> dict[str, Any]:
    out: dict[str, Any] = {
        "id": t["id"],
        "title": t["title"],
        "list_type": t["list_type"],
        "status": t["status"],
        "is_today_task": t.get("is_today_task", False),
    }
    for k in (
        "due_date",
        "timeline",
        "frequency",
        "parent_task_id",
        "parent_task_title",
        "is_recurring",
        "target_days",
        "days_completed",
        "done_today",
        "daily_target_minutes",
        "effective_progress_mode",
        "progress_percent",
        "note_id",
        "note_title",
        "study_seconds_today",
    ):
        v = t.get(k)
        if v not in (None, "", 0, False):
            out[k] = v
    if include_steps and t.get("checklist_items"):
        out["checklist_items"] = [
            {"id": c["id"], "text": c["text"], "done": c["done"]}
            for c in t["checklist_items"][:20]
        ]
    return out


def _compact_tool_result_for_llm(tool_name: str, result: dict[str, Any]) -> dict[str, Any]:
    """Shrink verbose DB payloads before feeding back to Groq (keeps tool output under TPM caps)."""
    if not isinstance(result, dict):
        return result

    if tool_name == "get_today_overview":
        st = result.get("study") or {}
        dp = result.get("daily_plan") or {}
        t_cur = result.get("timer") or result.get("active_timer") or {}
        out: dict[str, Any] = {
            "today": result.get("today"),
            "gym": result.get("gym"),
            "art": result.get("art"),
            "timer": {
                k: t_cur.get(k)
                for k in ("active", "paused", "mode", "phase", "subject", "topic", "task_id", "note_id", "target_seconds", "elapsed_seconds")
                if t_cur.get(k) not in (None, "", 0, False)
            },
            "study": {
                k: st.get(k)
                for k in ("today_minutes", "week_hours", "streak_days", "today_sessions_count")
                if st.get(k) is not None
            },
            "daily_tasks": [_compact_task_for_llm(t) for t in (result.get("daily_tasks") or [])[:10]],
            "want_to_do": [
                {"id": w["id"], "title": w["title"]}
                for w in (result.get("want_to_do") or [])[:6]
            ],
            "daily_plan": {
                "stale_tasks": [_compact_task_for_llm(t, False) for t in (dp.get("stale_tasks") or [])[:6]],
                "available_habits": [_compact_task_for_llm(t, False) for t in (dp.get("available_habits") or [])[:6]],
            },
            "recent_notes": [
                {
                    "id": n["id"],
                    "title": n["title"],
                    "folder": n.get("folder", ""),
                    "summary": (n.get("summary") or "")[:120],
                    "tags": n.get("tags") or [],
                }
                for n in (result.get("recent_notes") or [])[:6]
            ],
            "playing_games": [
                {"id": g["id"], "title": g["title"], "status": g["status"]}
                for g in (result.get("playing_games") or [])[:5]
            ],
            "art_wips": [
                {"id": a["id"], "title": a["title"], "status": a["status"]}
                for a in (result.get("art_wips") or [])[:5]
            ],
        }
        if len(json.dumps(out, ensure_ascii=False)) > 3400:
            out["daily_tasks"] = [_compact_task_for_llm(t, False) for t in (result.get("daily_tasks") or [])[:6]]
            out.pop("want_to_do", None)
            out.pop("daily_plan", None)
        if len(json.dumps(out, ensure_ascii=False)) > 3400:
            out["recent_notes"] = out.get("recent_notes", [])[:3]
        return out

    out = {}
    for k, v in result.items():
        if k == "tasks" and isinstance(v, list):
            out[k] = [_compact_task_for_llm(t) for t in v[:20]]
        elif k == "task" and isinstance(v, dict):
            out[k] = _compact_task_for_llm(v)
        elif k == "note" and isinstance(v, dict):
            nc = dict(v)
            if isinstance(nc.get("content"), str) and len(nc["content"]) > 1200:
                nc["content"] = nc["content"][:1200] + "…"
            out[k] = nc
        elif k == "notes" and isinstance(v, list):
            trimmed_notes = []
            for n in v[:15]:
                if isinstance(n, dict):
                    nc = dict(n)
                    if isinstance(nc.get("content"), str) and len(nc["content"]) > 1200:
                        nc["content"] = nc["content"][:1200] + "…"
                    trimmed_notes.append(nc)
            out[k] = trimmed_notes
        elif k == "recent_sessions" and isinstance(v, list):
            out[k] = [
                {
                    "id": s.get("id"),
                    "subject": s.get("subject"),
                    "topic": (s.get("topic") or "")[:60],
                    "duration_minutes": s.get("duration_minutes"),
                    "date": s.get("date"),
                    "task_id": s.get("task_id"),
                }
                for s in v[:8]
            ]
        elif k == "stats" and isinstance(v, dict):
            out[k] = {
                sk: v.get(sk)
                for sk in ("today_minutes", "today_seconds", "week_hours", "streak_days", "today_sessions_count")
                if v.get(sk) is not None
            }
        else:
            out[k] = v

    if "tasks" in out and isinstance(out["tasks"], list):
        if len(json.dumps(out, ensure_ascii=False)) > 3400:
            out["tasks"] = [_compact_task_for_llm(t, False) for t in result["tasks"][:15]]
        if len(json.dumps(out, ensure_ascii=False)) > 3400:
            out["tasks"] = out["tasks"][:10]
    return out


def _format_active_focus_context(timer_state: dict[str, Any]) -> str:
    if not timer_state or not timer_state.get("active"):
        return ""
    elapsed_mins = round(int(timer_state.get("elapsed_seconds") or 0) / 60.0, 1)
    lines = [
        "[ACTIVE FOCUS SESSION — LIVE RIGHT NOW]",
        f"- Phase: {timer_state.get('phase', 'focus')} ({timer_state.get('mode', 'countdown')}, {elapsed_mins:g}m elapsed)",
        f"- Subject: {timer_state.get('subject') or 'Study'}"
        + (f" | Topic: {timer_state['topic']}" if timer_state.get("topic") else ""),
    ]
    if timer_state.get("task_id") is not None:
        lines.append(
            f"- Linked Task: task_id={timer_state['task_id']} ('{timer_state.get('task_title') or ''}')"
        )
    if timer_state.get("note_id") is not None:
        lines.append(
            f"- Linked Note: note_id={timer_state['note_id']} ('{timer_state.get('note_title') or ''}')"
        )
    elif timer_state.get("task_id") is not None:
        lines.append(
            f"- Linked Note: none yet — calling append_to_note(task_id={timer_state['task_id']}, ...) will auto-create and link it."
        )
    return "\n".join(lines)


def _wants_explicit_separate_note(user_text: str) -> bool:
    return bool(
        re.search(
            r"\b(?:new|separate|standalone|independent)\s+note\b",
            (user_text or "").lower(),
        )
    )


async def _call_groq_agent_step(
    messages: list[dict[str, Any]],
    api_key: str,
    model: str,
    use_tools: bool = True,
) -> tuple[dict[str, Any], str]:
    """Execute one Groq chat-completions step with fallback and dynamic model discovery."""
    candidates: list[str] = []
    for m in (model, *ALLOWED_GROQ_MODELS, FALLBACK_CHAT_MODEL):
        if m and m not in candidates:
            candidates.append(m)

    tried: set[str] = set()
    last_error = "Unknown Groq error"
    async with httpx.AsyncClient(timeout=35.0) as client:
        idx = 0
        discovered = False
        while idx < len(candidates):
            candidate = candidates[idx]
            idx += 1
            if candidate in tried:
                continue
            tried.add(candidate)

            body: dict[str, Any] = {
                "model": candidate,
                "messages": messages,
                "temperature": 0.15,
            }
            if use_tools:
                body["tools"] = tools.TOOL_SCHEMAS
                body["tool_choice"] = "auto"

            resp = await client.post(
                f"{GROQ_BASE_URL}/chat/completions",
                headers={
                    "Authorization": f"Bearer {api_key}",
                    "Content-Type": "application/json",
                },
                json=body,
            )
            if resp.status_code == 200:
                data = resp.json()
                msg = data["choices"][0]["message"]
                return msg, candidate

            last_error = f"HTTP {resp.status_code}: {resp.text[:260]}"
            if resp.status_code == 404 and not discovered:
                discovered = True
                for live_model in await ai.discover_live_chat_models(client, api_key):
                    if live_model not in tried and live_model not in candidates:
                        candidates.append(live_model)
            if resp.status_code in (400, 404, 413, 429, 500, 502, 503) and idx < len(candidates):
                continue
            raise ai.AIError(last_error)

    raise ai.AIError(last_error)


def _offline_agent_fallback(
    user_text: str, default_unit: str = "kg"
) -> tuple[str, list[dict[str, Any]], str | None]:
    """Deterministic fallback when no Groq API key is configured or network is down."""
    text = user_text.strip()
    lower = text.lower()
    actions_taken: list[dict[str, Any]] = []

    steps_match = re.search(
        r"(?:with\s+)?(?:steps|checklist)\s*:\s*(.+)$", text, flags=re.IGNORECASE
    )
    if steps_match:
        raw_steps = [
            s.strip(" .")
            for s in re.split(r"[,;]+", steps_match.group(1))
            if s.strip(" .")
        ]
        prefix_title = text[: steps_match.start()].strip(" :-")
        prefix_title = re.sub(
            r"^(?:create|make|add)\s+(?:a\s+)?(?:task|checklist)\s*(?:to|for)?\s*",
            "",
            prefix_title,
            flags=re.IGNORECASE,
        ).strip()
        if raw_steps and prefix_title:
            res = tools.execute_tool(
                "create_task",
                {"title": prefix_title, "checklist_items": raw_steps},
            )
            if res["action_badge"]:
                actions_taken.append(res["action_badge"])
            return (
                f"Created task '{prefix_title}' with {len(raw_steps)} checklist items (offline mode).",
                actions_taken,
                None,
            )

    # Only save as a lecture note if the user isn't explicitly asking for a task list / timeline
    is_task_plan = bool(
        re.search(
            r"\b(?:today'?s?\s+tasks?|for\s+today|task\s+list|make\s+(?:a|the)\s+tasks?|create\s+(?:a|the)\s+tasks?|add\s+(?:a\s+|the\s+)?tasks?|tasks?\s+for\b|for\s+the\s+next\s+\d*\s*(?:days?|weeks?))\b",
            lower,
        )
        or "next 10 days" in lower
    )
    is_timer_cmd = bool(
        re.search(r"\b(timer|pomodoro|stopwatch)\b", lower)
        or re.search(r"\b(?:on|one|an)[\s-]+our\b", lower)
    )
    studied_m = re.search(r"\bstudied\b", lower)
    studied_mins = parse_duration_minutes(text) if studied_m else None
    active_timer = db.get_timer_state()
    has_active_link = bool(
        active_timer.get("active")
        and (active_timer.get("task_id") is not None or active_timer.get("note_id") is not None)
    )
    is_active_note_remark = bool(
        "note:" in lower
        or "tags:" in lower
        or re.search(r"\bnotes?\s+(?:for|about|on)\b", lower)
        or ("lecture" in lower and "watch" not in lower)
        or re.search(
            r"\b(?:remember\s+to|look\s+up|research|check\s+how|review\s+later|takeaway|question\s*:)\b",
            lower,
        )
    )
    if (
        has_active_link
        and not is_task_plan
        and not is_timer_cmd
        and not studied_m
        and not watchlist.has_explicit_watchlist_intent(text)
        and not _wants_explicit_separate_note(text)
        and is_active_note_remark
    ):
        tags_match = re.search(
            r"tags?\s*[:\-]?\s*([a-zA-Z0-9,\s_-]+)$", text, flags=re.IGNORECASE
        )
        tags = (
            [t.strip() for t in re.split(r"[\s,]+", tags_match.group(1)) if t.strip()]
            if tags_match
            else []
        )
        clean_item = re.sub(
            r"^(?:okay|so|hey)?\s*(?:note|notes|question|takeaway)\s*:\s*",
            "",
            text,
            flags=re.IGNORECASE,
        ).strip()
        is_chk = bool(
            re.search(
                r"\b(?:remember\s+to|look\s+up|research|check\s+how|review\s+later)\b",
                lower,
            )
        )
        append_payload: dict[str, Any] = {"add_tags": tags}
        if active_timer.get("task_id") is not None:
            append_payload["task_id"] = int(active_timer["task_id"])
        else:
            append_payload["note_id"] = int(active_timer["note_id"])
        if is_chk:
            clean_chk = (
                re.sub(
                    r"^(?:okay|so|hey)?\s*remember\s+to\s+",
                    "",
                    clean_item,
                    flags=re.IGNORECASE,
                ).strip()
                or clean_item
            )
            append_payload["checklist_items"] = [clean_chk]
        else:
            append_payload["text"] = clean_item or text
        res = tools.execute_tool("append_to_note", append_payload)
        if res["action_badge"]:
            actions_taken.append(res["action_badge"])
        note_obj = (res.get("result") or {}).get("note") or {}
        return (
            f"Added to active task note '{note_obj.get('title', 'Task Note')}' (offline mode).",
            actions_taken,
            None,
        )

    if not is_task_plan and (
        "note:" in lower
        or "tags:" in lower
        or re.search(r"\bnotes?\s+(?:for|about|on)\b", lower)
        or ("lecture" in lower and "watch" not in lower)
    ):
        tags_match = re.search(
            r"tags?\s*[:\-]?\s*([a-zA-Z0-9,\s_-]+)$", text, flags=re.IGNORECASE
        )
        tags = (
            [t.strip() for t in re.split(r"[\s,]+", tags_match.group(1)) if t.strip()]
            if tags_match
            else ["lecture"]
        )
        res = tools.execute_tool(
            "create_note",
            {"title": text[:65], "content": text, "tags": tags},
        )
        if res["action_badge"]:
            actions_taken.append(res["action_badge"])
        return (
            f"Saved note '{res['result']['note']['title']}' (offline mode).",
            actions_taken,
            None,
        )

    # Offline study timer controls & past-session logging
    if is_timer_cmd:
        if re.search(r"\b(pause)\b", lower):
            res = tools.execute_tool("control_study_timer", {"action": "pause"})
            if res["action_badge"]:
                actions_taken.append(res["action_badge"])
            return ("Paused your focus timer (offline mode).", actions_taken, None)
        if re.search(r"\b(resume|continue)\b", lower):
            res = tools.execute_tool("control_study_timer", {"action": "resume"})
            if res["action_badge"]:
                actions_taken.append(res["action_badge"])
            return ("Resumed your focus timer (offline mode).", actions_taken, None)
        if re.search(r"\b(stop|finish|end)\b", lower):
            res = tools.execute_tool("control_study_timer", {"action": "stop", "save_session": True})
            if res["action_badge"]:
                actions_taken.append(res["action_badge"])
            return (f"{res['action_badge']['label']} (offline mode).", actions_taken, None)
        mins = parse_duration_minutes(text) or 25.0
        mode = "stopwatch" if "stopwatch" in lower else "countdown"
        res = tools.execute_tool(
            "control_study_timer",
            {
                "action": "start",
                "mode": mode,
                "duration_minutes": mins,
                "subject": "Study",
                "topic": text[:80],
                "open_timer_view": True,
            },
        )
        if res["action_badge"]:
            actions_taken.append(res["action_badge"])
        return (
            f"{res['action_badge']['label']} (offline mode).",
            actions_taken,
            res.get("navigate_to"),
        )

    if studied_m and studied_mins and studied_mins > 0:
        mins = studied_mins
        res = tools.execute_tool(
            "log_study_session",
            {"subject": "Study", "topic": text[:80], "duration_minutes": mins},
        )
        if res["action_badge"]:
            actions_taken.append(res["action_badge"])
        return (f"Logged {mins:g} minutes of study (offline mode).", actions_taken, None)

    if watchlist.has_explicit_watchlist_intent(text):
        url_m = re.search(r"https?://[^\s]+", text)
        clean_url = url_m.group(0).rstrip(".,);") if url_m else ""
        title_part = re.sub(
            r"^(?:(?:please\s+)?(?:add|save|put)\s+(?:this\s+)?(?:to|in|into|on)\s+(?:my\s+)?(?:watchlist|watch\s+list|playlist\s+tab|playlists?)\s*:?|(?:watchlist|playlist)\s*:|save\s+playlist\s*:?)",
            "",
            text,
            flags=re.IGNORECASE,
        ).strip()
        if clean_url:
            title_part = title_part.replace(clean_url, "").strip(" -—:")
        res = tools.execute_tool(
            "upsert_watchlist_item",
            {"title": title_part or clean_url, "url": clean_url},
        )
        if res["action_badge"]:
            actions_taken.append(res["action_badge"])
            return (f"{res['action_badge']['label']} (offline mode).", actions_taken, None)

    if is_task_plan:
        tl_m = re.search(r"\b(?:for\s+the\s+)?(next\s+\d+\s+(?:days?|weeks?)|today|tonight|this\s+week)\b", lower)
        timeline_val = tl_m.group(1).title() if tl_m else ("Today" if "today" in lower else "")
        days_m = re.search(r"next\s+(\d+)\s+days?", lower)
        target_days = int(days_m.group(1)) if days_m else 0
        is_rec = bool(re.search(r"\b(daily|every\s+day)\b", lower))
        due_val = db.today_str() if ("today" in lower or "tonight" in lower) and not days_m else None
        clean_title = re.sub(
            r"^(?:okay|so|well|for\s+(?:the\s+)?next\s+\d+\s+(?:days?|weeks?)|for\s+today'?s?\s+tasks?|today'?s?\s+tasks?)\s*[,:-]*\s*",
            "",
            text,
            flags=re.IGNORECASE,
        ).strip()
        clean_title = re.sub(
            r"^(?:i\s+(?:want\s+to|need\s+to|should)\s+)?(?:make|create|add)\s+(?:a\s+|the\s+)?tasks?\s*(?:to|for)?\s*",
            "",
            clean_title,
            flags=re.IGNORECASE,
        ).strip() or text[:80]
        res = tools.execute_tool(
            "create_task",
            {
                "title": clean_title[:120],
                "list_type": "daily",
                "due_date": due_val,
                "timeline": timeline_val,
                "is_recurring": is_rec,
                "target_days": target_days,
            },
        )
        if res["action_badge"]:
            actions_taken.append(res["action_badge"])
            return (f"{res['action_badge']['label']} (offline mode).", actions_taken, None)

    parsed = ai._fallback_parse(text, db.today_str(), default_unit)
    executed = ai.execute_actions(parsed.get("actions", []), default_unit=default_unit)
    for ex in executed:
        domain = (
            "gym"
            if ex["type"].startswith("gym")
            else ("art" if ex["type"].startswith("art") else ex["type"])
        )
        item = ex.get("item") if isinstance(ex.get("item"), dict) else {}
        actions_taken.append(
            {
                "tool": "offline_fallback",
                "domain": domain,
                "item_id": item.get("id"),
                "label": ex["label"],
            }
        )
    reply = " · ".join(a["label"] for a in actions_taken) if actions_taken else "Saved note."
    return (
        f"{reply} (offline mode — add your Groq API key in Settings for full agentic AI).",
        actions_taken,
        None,
    )


def _parse_tool_args(raw: Any) -> dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            return parsed if isinstance(parsed, dict) else {}
        except json.JSONDecodeError:
            return {}
    return {}


async def run_agent_turn(
    user_text: str,
    session_id: int | None = None,
    source: str = "text",
) -> dict[str, Any]:
    """Run a multi-turn pure-Python tool-calling agent step and persist memory."""
    clean = (user_text or "").strip()
    if not clean:
        raise ValueError("Message cannot be empty.")

    session = db.get_or_create_active_session(session_id)
    sid = int(session["id"])
    detail = db.get_agent_session_detail(sid, message_limit=14)
    prior_messages = detail["messages"] if detail else []

    db.add_agent_message(sid, "user", clean, source=source)

    if session["title"] in ("Voice Session", "New Session") and not prior_messages:
        short_title = clean[:52] + ("…" if len(clean) > 52 else "")
        db.update_agent_session_title(sid, short_title)
        session["title"] = short_title

    settings = load_settings()
    api_key = settings.get("groq_api_key", "").strip()
    model = settings.get("groq_model", "openai/gpt-oss-120b")
    default_unit = settings.get("weight_unit", "kg")
    calendar_ctx = _build_calendar_context()
    active_timer = db.get_timer_state()
    active_focus_ctx = _format_active_focus_context(active_timer)
    focus_block = f"{active_focus_ctx}\n" if active_focus_ctx else ""

    system_prompt = (
        "You are the voice-first personal AI agent inside Personal Life Hub.\n"
        f"{calendar_ctx}\n"
        f"{focus_block}"
        f"Default gym weight unit: {default_unit}.\n\n"
        "CRITICAL RULES:\n"
        "1. **Clean up voice/Whisper typos**: Spoken transcripts may contain phonetic mistakes "
        "(e.g. 'Stanford Asian Tech AI' or 'agent a key I' -> 'Stanford Agentic AI Course', "
        "'publishing hardness' -> 'Publishing Harness', 'EREXO' -> 'Ericsson'). Always use clean, accurate titles.\n"
        "2. **Check goals first & decompose multi-item plans cleanly**: Before creating Today's to-do tasks, ALWAYS call `list_tasks` so you see existing larger/recurring goals and link today's items using `parent_task_id` (or let `create_task` auto-link high-confidence matches). "
        "Whenever the user gives a to-do list for today or a multi-item plan, use `create_tasks_batch` with `list_type='daily'` (for today's tasks, set `due_date=today`, `timeline='Today'` — NEVER dump them into `want_to_do`). "
        "NEVER merge unrelated goals into one task, and NEVER dump a spoken task list as a raw note. Watching/studying lectures as part of a to-do plan is a TASK, NOT a note.\n"
        "3. **Progress modes (`days` vs `percent` vs `checklist`), completion rollup & linked task notes**:\n"
        "   - Use `progress_mode='days'` for countable daily habits (e.g. LeetCode 1h/day for next 10 days: set `is_recurring=true`, `target_days=10`, `daily_target_minutes=60`, `timeline='Next 10 days'`, `frequency='1 hour / day'`).\n"
        "   - Use `progress_mode='percent'` (a progress bar) for NON-countable ongoing projects/goals (e.g. Graduation Project Surveys, research, polishing an engine) instead of inventing artificial checklists.\n"
        "   - Use `progress_mode='checklist'` with `checklist_items` when steps are explicitly countable (e.g. Lectures 1-5, Artwork 1-3).\n"
        "   - When the user reports progress/improvements on a non-countable task (*'I made progress on my graduation project surveys, finished the draft questions, about 40% done'*), call `update_task(task_id=..., progress_percent=40, progress_update='Finished the draft questions')`.\n"
        "   - When the user wants to record a note connected to a task, call `update_task(task_id=..., task_note='...')` (or `append_to_note(task_id=..., ...)`).\n"
        "   - If `create_task` / `create_tasks_batch` returns `possible_parents` (uncertain parent link), ask a short question (*\"Do you want to put '<task>' under '<parent title>' or keep it separate?\"*).\n"
        "   - When the user says they finished today's portion of a daily goal (*'I did today's LeetCode'*), mark the matching today task `status='completed'` OR call `update_task(task_id=..., mark_done_today=true)` on the recurring goal.\n"
        "   - Reserve `list_type='want_to_do'` strictly for unscheduled someday ideas with no timeline.\n"
        "4. **Auto-structure notes & active-focus attachment**: Whenever saving or updating a note (`create_note`, `append_to_note`, `update_note`), "
        "NEVER dump raw unformatted voice transcripts. Format `content` in clean Markdown (`##` headings, concise bullet points, "
        "**bold** key terms, `> [!NOTE]` callout for key takeaways, and `- [ ]` research/action items), write a concise 1-2 sentence `summary`, "
        "pick an appropriate `folder` (`Lectures`, `Projects`, `Study`, `Personal`, `Ideas`), and include relevant `tags`. "
        "When an `[ACTIVE FOCUS SESSION]` is running with a linked task or note, and the user dictates a note, takeaway, reminder, or research question (e.g. 'remember to check backpropagation math', 'note: ...', 'look up X') without asking for a new/separate note, ALWAYS call `append_to_note(task_id=<linked_task_id>, ...)` (or `note_id=<linked_note_id>`), putting follow-ups in `checklist_items` (`- [ ]`). "
        "When the user asks to organize or clean up an existing note, fetch it with `get_note` or `search_notes` and update it via `update_note`.\n"
        "5. **Focus / Study Timer & Daily Study Counting**: Every focus timer (countdown or stopwatch) counts automatically toward today's studying time (and starting a new timer auto-saves any prior running focus timer). Always pass the exact requested `duration_minutes` (e.g. `60` for '1 hour'/'one hour'/'60-minute', `90` for '1.5 hours', `30` for 'half an hour'); only default to `25` when no duration was specified. Look up matching active tasks via `list_tasks` and link `task_id` (`open_timer_view=true` when starting a live timer). Reaching a daily habit's target minutes marks it Done Today automatically.\n"
        "6. **Watchlist & Playlists (STRICT OPT-IN)**: **NEVER** call `upsert_watchlist_item` just because the user says they will watch, want to watch, or plan to watch a lecture, video, course, movie, or show. "
        "**ONLY** call `upsert_watchlist_item` when the user **explicitly asks** to add, save, put, or update something in their **Watchlist / Playlists** tab (or pastes a URL to save). "
        "If they mention watching lectures/videos/courses as part of today's plan or a multi-day goal, create a Task (`create_task` / `create_tasks_batch`) instead; if ambiguous, ask briefly before adding to Playlists/Watchlist. "
        "Omit optional tool parameters instead of passing null unless needed.\n"
        "7. **Update hobby trackers too**: If the user mentions games (e.g. Elden Ring) or art projects, ALSO call `upsert_game` / `upsert_art` alongside creating any sprint tasks.\n"
        "8. **Check existing records first**: When updating/checking off an existing task or lecture note without its ID in recent history, call `list_tasks` or `search_notes` first.\n"
        "9. **Delete safety**: Never delete without explicit confirmation (`confirmed=false` first).\n"
        "10. **Concise replies**: Confirm clearly what was created/updated in 1-3 short, friendly sentences. Ask a brief clarifying question only if genuinely ambiguous."
    )

    messages: list[dict[str, Any]] = [{"role": "system", "content": system_prompt}]
    for msg in prior_messages[-6:]:
        content = str(msg["content"] or "")
        if len(content) > 320:
            content = content[:320] + "…"
        if msg["role"] == "assistant" and msg.get("actions") and "(offline mode" not in content:
            act_notes = "; ".join(
                f"{a.get('domain', '')} #{a.get('item_id')}: {a.get('label', '')}"
                if a.get("item_id") is not None
                else str(a.get("label", ""))
                for a in msg["actions"]
            )
            content = f"{content}\n[Executed actions: {act_notes}]"
        messages.append({"role": msg["role"], "content": content})
    messages.append({"role": "user", "content": clean})

    actions_taken: list[dict[str, Any]] = []
    navigate_target: str | None = None
    ai_used = False
    model_used: str | None = None
    warning: str | None = None
    assistant_reply = ""

    if api_key:
        try:
            for _round in range(MAX_TOOL_ROUNDS):
                msg_dict, model_used = await _call_groq_agent_step(
                    messages=messages,
                    api_key=api_key,
                    model=model,
                    use_tools=True,
                )
                ai_used = True
                tool_calls = msg_dict.get("tool_calls") or []
                if tool_calls:
                    messages.append(
                        {
                            "role": "assistant",
                            "content": msg_dict.get("content") or "",
                            "tool_calls": tool_calls,
                        }
                    )
                    for tc in tool_calls:
                        fn = tc.get("function") or {}
                        fn_name = str(fn.get("name") or "")
                        fn_args = _parse_tool_args(fn.get("arguments"))
                        if fn_name == "upsert_watchlist_item" and not watchlist.has_explicit_watchlist_intent(
                            clean, prior_messages
                        ):
                            out = {
                                "result": {
                                    "blocked": True,
                                    "error": (
                                        "Blocked: Do NOT add or modify items in the Watchlist/Playlists tab unless "
                                        "the user explicitly asked to put it in their playlist or watchlist (or provided "
                                        "a link to save). If they plan to watch a lecture/video/course, create a Task "
                                        "instead or ask the user how they want to track it."
                                    ),
                                },
                                "action_badge": None,
                                "navigate_to": None,
                            }
                        elif (
                            fn_name == "create_note"
                            and active_timer.get("active")
                            and (
                                active_timer.get("task_id") is not None
                                or active_timer.get("note_id") is not None
                            )
                            and not _wants_explicit_separate_note(clean)
                        ):
                            out = tools.execute_tool(
                                "append_to_note",
                                {
                                    "task_id": active_timer.get("task_id"),
                                    "note_id": (
                                        None
                                        if active_timer.get("task_id") is not None
                                        else active_timer.get("note_id")
                                    ),
                                    "heading": str(fn_args.get("title") or "").strip(),
                                    "text": str(fn_args.get("content") or "").strip(),
                                    "checklist_items": fn_args.get("checklist_items") or [],
                                    "add_tags": fn_args.get("tags") or [],
                                },
                            )
                        else:
                            if (
                                fn_name == "control_study_timer"
                                and str(fn_args.get("action") or "").strip().lower() == "start"
                            ):
                                explicit_mins = parse_duration_minutes(clean)
                                if explicit_mins is not None and abs(explicit_mins - 25.0) > 0.01:
                                    raw_dm = fn_args.get("duration_minutes")
                                    try:
                                        dm_val = (
                                            float(raw_dm)
                                            if raw_dm is not None and str(raw_dm).lower() != "null"
                                            else None
                                        )
                                    except (TypeError, ValueError):
                                        dm_val = None
                                    if dm_val is None or abs(dm_val - 25.0) < 0.01:
                                        fn_args["duration_minutes"] = explicit_mins
                            out = tools.execute_tool(fn_name, fn_args)
                        if fn_name in ("control_study_timer", "append_to_note", "create_note", "update_task"):
                            active_timer = db.get_timer_state()
                        if out.get("action_badges"):
                            actions_taken.extend(out["action_badges"])
                        elif out.get("action_badge"):
                            actions_taken.append(out["action_badge"])
                        if out.get("navigate_to"):
                            navigate_target = out["navigate_to"]
                        compact_res = _compact_tool_result_for_llm(fn_name, out["result"])
                        messages.append(
                            {
                                "role": "tool",
                                "tool_call_id": str(tc.get("id") or fn_name),
                                "content": json.dumps(compact_res, ensure_ascii=False),
                            }
                        )
                    continue

                assistant_reply = str(msg_dict.get("content") or "").strip()
                break

            if not assistant_reply:
                if actions_taken:
                    assistant_reply = "Done: " + " · ".join(a["label"] for a in actions_taken) + "."
                else:
                    assistant_reply = "Got it."
        except Exception as exc:
            warning = f"Groq agent unavailable ({exc}); used offline fallback."
            assistant_reply, actions_taken, navigate_target = _offline_agent_fallback(clean, default_unit)
            ai_used = False
            model_used = None
    else:
        assistant_reply, actions_taken, navigate_target = _offline_agent_fallback(clean, default_unit)

    saved_msg = db.add_agent_message(
        sid,
        "assistant",
        assistant_reply,
        actions=actions_taken,
        source=source,
    )
    if actions_taken:
        db.record_capture(
            raw_text=clean,
            source=source,
            summary=assistant_reply[:240],
            actions=actions_taken,
        )

    return {
        "session_id": sid,
        "session_title": session["title"],
        "message_id": saved_msg["id"],
        "can_undo": any(isinstance(a, dict) and a.get("undo") for a in actions_taken),
        "reply": assistant_reply,
        "is_question": "?" in assistant_reply,
        "actions": actions_taken,
        "navigate_to": navigate_target,
        "ai_used": ai_used,
        "model": model_used,
        "warning": warning,
    }
