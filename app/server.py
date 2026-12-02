"""FastAPI backend server for Personal Life Hub."""

from __future__ import annotations

import asyncio
import os
import shutil
import uuid
import webbrowser
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from app import agent, ai, cloud_sync, db, desktop_host, dialogs, notes_sync, startup, tts, voice, watchlist
from app.config import (
    get_data_dir,
    get_media_dir,
    get_public_settings,
    load_settings,
    update_settings,
)

ALLOWED_IMAGE_EXTS = {".png", ".jpg", ".jpeg", ".webp", ".gif"}
STATIC_DIR = Path(__file__).resolve().parent / "static"


@asynccontextmanager
async def lifespan(_app: FastAPI):
    get_data_dir()
    db.init_db()
    notes_folder = load_settings().get("notes_folder", "").strip()
    if notes_folder:
        try:
            notes_sync.sync_notes_folder(notes_folder)
        except Exception:
            pass
    yield


app = FastAPI(title="Personal Life Hub", version="0.1.0", lifespan=lifespan)


# ---------------------------------------------------------------------------
# Request Models
# ---------------------------------------------------------------------------

class TaskCreate(BaseModel):
    title: str
    list_type: str = "daily"
    category: str = ""
    priority: str = "normal"
    start_date: str | None = None
    due_date: str | None = None
    timeline: str = ""
    frequency: str = ""
    status: str = "not_started"
    progress_note: str = ""
    checklist_items: list[str] = Field(default_factory=list)
    parent_task_id: int | None = None
    parent_item_id: int | None = None
    is_recurring: bool | None = None
    target_days: int | None = None
    daily_target_minutes: int | None = None
    progress_mode: str | None = None
    progress_percent: int | None = None
    note_id: int | None = None
    auto_link_parent: bool = True


class TaskUpdate(BaseModel):
    title: str | None = None
    list_type: str | None = None
    category: str | None = None
    priority: str | None = None
    start_date: str | None = None
    due_date: str | None = None
    timeline: str | None = None
    frequency: str | None = None
    parent_task_id: int | None = None
    parent_item_id: int | None = None
    is_recurring: bool | None = None
    target_days: int | None = None
    daily_target_minutes: int | None = None
    progress_mode: str | None = None
    progress_percent: int | None = None
    note_id: int | None = None
    done: bool | None = None
    status: str | None = None
    progress_note: str | None = None


class TaskDoneTodayPayload(BaseModel):
    done: bool | None = None
    date: str | None = None
    note: str = ""


class TaskProgressLogPayload(BaseModel):
    progress_percent: int | None = None
    delta_percent: int | None = None
    note: str = ""


class TaskNoteAppendPayload(BaseModel):
    text: str = ""
    heading: str = ""
    checklist_items: list[str] = Field(default_factory=list)
    add_tags: list[str] = Field(default_factory=list)


class DailyRolloverPayload(BaseModel):
    move_to_today_ids: list[int] = Field(default_factory=list)
    pull_habit_ids: list[int] = Field(default_factory=list)
    complete_ids: list[int] = Field(default_factory=list)


class TimerQuickNotePayload(BaseModel):
    text: str = ""
    as_checklist: bool = False
    heading: str = ""


class TaskItemCreate(BaseModel):
    text: str


class TaskItemUpdate(BaseModel):
    text: str | None = None
    done: bool | None = None


class NoteAppendPayload(BaseModel):
    text: str = ""
    heading: str = ""
    folder: str | None = None
    checklist_items: list[str] = Field(default_factory=list)
    add_tags: list[str] | str = Field(default_factory=list)


class NoteChecklistTogglePayload(BaseModel):
    item_index: int | None = None
    match_text: str | None = None
    done: bool | None = None


class NoteCreate(BaseModel):
    title: str = ""
    content: str = ""
    folder: str = ""
    summary: str = ""
    tags: list[str] | str = Field(default_factory=list)
    pinned: bool = False
    save_to_folder: bool = False
    auto_organize: bool = False


class NoteUpdate(BaseModel):
    title: str | None = None
    content: str | None = None
    folder: str | None = None
    summary: str | None = None
    tags: list[str] | str | None = None
    pinned: bool | None = None


class NoteOrganizePayload(BaseModel):
    style: str = "structured"
    apply: bool = True
    draft_content: str | None = None
    draft_title: str | None = None
    draft_folder: str | None = None
    draft_tags: list[str] | str | None = None


class NoteOrganizePreviewPayload(BaseModel):
    content: str = ""
    title: str = ""
    folder: str = ""
    tags: list[str] | str = Field(default_factory=list)
    style: str = "structured"


class ActivityDayPayload(BaseModel):
    domain: str
    date: str | None = None
    note: str = ""
    mode: str = "toggle"  # "toggle" or "set"


class GymLogCreate(BaseModel):
    exercise: str
    sets: int = 1
    reps: int = 0
    weight: float | None = None
    unit: str = "kg"
    notes: str = ""
    date: str | None = None


class GymLogUpdate(BaseModel):
    exercise: str | None = None
    sets: int | None = None
    reps: int | None = None
    weight: float | None = None
    unit: str | None = None
    notes: str | None = None
    date: str | None = None


class ArtItemCreate(BaseModel):
    title: str
    status: str = "idea"
    notes: str = ""


class ArtItemUpdate(BaseModel):
    title: str | None = None
    status: str | None = None
    notes: str | None = None


class LocalImagePayload(BaseModel):
    path: str


class GameCreate(BaseModel):
    title: str
    status: str = "want_to_play"
    platform: str = ""
    rating: int | None = None
    notes: str = ""


class GameUpdate(BaseModel):
    title: str | None = None
    status: str | None = None
    platform: str | None = None
    rating: int | None = None
    notes: str | None = None


class HobbyCreate(BaseModel):
    title: str
    category: str = "General"
    status: str = "active"
    rating: int | None = None
    meta: str = ""
    notes: str = ""


class HobbyUpdate(BaseModel):
    title: str | None = None
    category: str | None = None
    status: str | None = None
    rating: int | None = None
    meta: str | None = None
    notes: str | None = None


class TimerControlPayload(BaseModel):
    action: str
    mode: str = "countdown"
    duration_minutes: float = 25
    break_minutes: float = 5
    subject: str = "Study"
    topic: str = ""
    task_id: int | None = None
    note_id: int | None = None
    notes: str | None = None
    save_session: bool = True
    start_break: bool = True


class StudySessionCreate(BaseModel):
    subject: str = "Study"
    topic: str = ""
    duration_minutes: float | None = None
    duration_seconds: int | None = None
    mode: str = "manual"
    date: str | None = None
    task_id: int | None = None
    note_id: int | None = None
    notes: str = ""


class StudySessionUpdate(BaseModel):
    subject: str | None = None
    topic: str | None = None
    duration_minutes: float | None = None
    duration_seconds: int | None = None
    date: str | None = None
    task_id: int | None = None
    note_id: int | None = None
    notes: str | None = None


class SettingsUpdate(BaseModel):
    groq_api_key: str | None = None
    groq_model: str | None = None
    voice_mode: str | None = None
    mic_device: int | str | None = None
    notes_folder: str | None = None
    weight_unit: str | None = None
    tts_mode: str | None = None
    tts_provider: str | None = None
    tts_voice: str | None = None
    auto_silence: bool | None = None
    silence_seconds: float | None = None
    global_hotkey: str | None = None
    minimize_to_tray: bool | None = None
    floating_indicator: bool | None = None
    sound_feedback: bool | None = None
    launch_at_startup: bool | None = None
    start_minimized_on_boot: bool | None = None
    cloud_folder: str | None = None
    cloud_auto_sync: bool | None = None
    cloud_sync_notes: bool | None = None
    cloud_sync_watchlist: bool | None = None
    cloud_sync_backup: bool | None = None
    gdrive_folder_name: str | None = None


class WatchlistCreate(BaseModel):
    title: str = ""
    url: str = ""
    content_type: str = "playlist"
    source: str = ""
    category: str = ""
    status: str = "to_watch"
    progress_current: int = 0
    progress_total: int = 0
    tags: list[str] | str = Field(default_factory=list)
    notes: str = ""


class WatchlistUpdate(BaseModel):
    title: str | None = None
    url: str | None = None
    content_type: str | None = None
    source: str | None = None
    category: str | None = None
    status: str | None = None
    progress_current: int | None = None
    progress_total: int | None = None
    tags: list[str] | str | None = None
    notes: str | None = None


class WatchlistFetchMetaPayload(BaseModel):
    url: str


class CloudSyncFolderPayload(BaseModel):
    folder: str | None = None


class GDriveCredentialsPathPayload(BaseModel):
    path: str


class GDriveCredentialsRawPayload(BaseModel):
    credentials_json: str


class OpenUrlPayload(BaseModel):
    url: str


class CapturePayload(BaseModel):
    text: str
    mode: str = "auto"
    source: str = "text"


class AskPayload(BaseModel):
    question: str


class AgentSessionCreate(BaseModel):
    title: str = "Voice Session"


class AgentChatPayload(BaseModel):
    text: str
    session_id: int | None = None
    source: str = "text"


class TestGroqPayload(BaseModel):
    api_key: str | None = None


class NotesSyncPayload(BaseModel):
    folder: str | None = None


class VoiceStartPayload(BaseModel):
    auto_silence: bool | None = None
    silence_seconds: float | None = None


class VoiceStopPayload(BaseModel):
    voice_mode: str | None = None
    session_id: int | None = None
    use_agent: bool = False


class TTSPayload(BaseModel):
    text: str
    provider: str | None = None
    voice: str | None = None


# ---------------------------------------------------------------------------
# Health & Dashboard
# ---------------------------------------------------------------------------

@app.get("/api/health")
def health() -> dict[str, Any]:
    db.init_db()
    return {"status": "ok", "today": db.today_str()}


@app.get("/api/dashboard")
def dashboard() -> dict[str, Any]:
    db.init_db()
    return db.get_dashboard()


@app.get("/api/search")
def search(q: str = Query("", max_length=300), limit: int = 25) -> dict[str, Any]:
    return {"query": q, "results": db.search_everything(q, limit=limit)}


# ---------------------------------------------------------------------------
# Tasks & Want to Do
# ---------------------------------------------------------------------------

@app.get("/api/tasks")
def get_tasks(
    list_type: str | None = None,
    include_done: bool = True,
    status: str | None = None,
) -> dict[str, Any]:
    return {"items": db.list_tasks(list_type=list_type, include_done=include_done, status=status)}


@app.post("/api/tasks", status_code=201)
def post_task(payload: TaskCreate) -> dict[str, Any]:
    try:
        item = db.create_task(
            title=payload.title,
            list_type=payload.list_type,
            category=payload.category,
            priority=payload.priority,
            due_date=payload.due_date,
            status=payload.status,
            progress_note=payload.progress_note,
            checklist_items=payload.checklist_items,
            start_date=payload.start_date,
            timeline=payload.timeline,
            frequency=payload.frequency,
            parent_task_id=payload.parent_task_id,
            parent_item_id=payload.parent_item_id,
            is_recurring=payload.is_recurring,
            target_days=payload.target_days,
            daily_target_minutes=payload.daily_target_minutes,
            progress_mode=payload.progress_mode,
            progress_percent=payload.progress_percent,
            note_id=payload.note_id,
            auto_link_parent=payload.auto_link_parent,
        )
        return {"item": item}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/tasks/daily-plan")
def get_tasks_daily_plan() -> dict[str, Any]:
    return db.get_daily_plan_summary()


@app.post("/api/tasks/rollover")
def post_tasks_rollover(payload: DailyRolloverPayload) -> dict[str, Any]:
    return db.apply_daily_rollover(
        move_to_today_ids=payload.move_to_today_ids,
        pull_habit_ids=payload.pull_habit_ids,
        complete_ids=payload.complete_ids,
    )


@app.post("/api/tasks/auto-link")
def post_tasks_auto_link() -> dict[str, Any]:
    return db.auto_link_existing_tasks()


@app.post("/api/tasks/{task_id}/done-today")
def post_task_done_today(task_id: int, payload: TaskDoneTodayPayload | None = None) -> dict[str, Any]:
    try:
        item = db.toggle_task_done_today(
            task_id,
            day_date=payload.date if payload else None,
            done=payload.done if payload else None,
            note=payload.note if payload else "",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Task not found.")
    return {"item": item}


@app.post("/api/tasks/{task_id}/progress")
def post_task_progress(task_id: int, payload: TaskProgressLogPayload) -> dict[str, Any]:
    try:
        item = db.record_task_progress(
            task_id,
            progress_percent=payload.progress_percent,
            delta_percent=payload.delta_percent,
            note=payload.note,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Task not found.")
    return {"item": item}


@app.post("/api/tasks/{task_id}/open-note")
def post_task_open_note(task_id: int) -> dict[str, Any]:
    res = db.ensure_task_note(task_id)
    if not res:
        raise HTTPException(status_code=404, detail="Task not found.")
    if res.get("created"):
        cloud_sync.maybe_auto_sync_cloud_folder()
    return res


@app.post("/api/tasks/{task_id}/notes")
def post_task_note_append(task_id: int, payload: TaskNoteAppendPayload) -> dict[str, Any]:
    try:
        res = db.append_task_note(
            task_id,
            text=payload.text,
            heading=payload.heading,
            checklist_items=payload.checklist_items,
            add_tags=payload.add_tags,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not res:
        raise HTTPException(status_code=404, detail="Task not found.")
    cloud_sync.maybe_auto_sync_cloud_folder()
    return res


@app.patch("/api/tasks/{task_id}")
def patch_task(task_id: int, payload: TaskUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    try:
        item = db.update_task(task_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Task not found.")
    return {"item": item}


@app.delete("/api/tasks/{task_id}")
def remove_task(task_id: int) -> dict[str, Any]:
    if not db.delete_task(task_id):
        raise HTTPException(status_code=404, detail="Task not found.")
    return {"deleted": True}


@app.post("/api/tasks/{task_id}/items", status_code=201)
def post_task_item(task_id: int, payload: TaskItemCreate) -> dict[str, Any]:
    try:
        item = db.add_task_item(task_id, payload.text)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Task not found.")
    return {"item": item}


@app.patch("/api/tasks/{task_id}/items/{item_id}")
def patch_task_item(task_id: int, item_id: int, payload: TaskItemUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    try:
        item = db.update_task_item(task_id, item_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Task or checklist item not found.")
    return {"item": item}


@app.delete("/api/tasks/{task_id}/items/{item_id}")
def remove_task_item(task_id: int, item_id: int) -> dict[str, Any]:
    item = db.delete_task_item(task_id, item_id)
    if not item:
        raise HTTPException(status_code=404, detail="Task or checklist item not found.")
    return {"item": item}


# ---------------------------------------------------------------------------
# Notes
# ---------------------------------------------------------------------------

@app.get("/api/notes")
def get_notes(
    q: str = "",
    tag: str = "",
    folder: str = "",
    pinned_only: bool = False,
    sort: str = "updated",
) -> dict[str, Any]:
    return {
        "items": db.list_notes(
            query=q,
            tag=tag,
            folder=folder,
            pinned_only=pinned_only,
            sort=sort,
        ),
        "folders": db.list_note_folders(),
        "tags": db.list_note_tags(),
    }


@app.post("/api/notes", status_code=201)
async def post_note(payload: NoteCreate) -> dict[str, Any]:
    try:
        title = payload.title
        content = payload.content
        folder = payload.folder
        summary = payload.summary
        tags = payload.tags
        if payload.auto_organize:
            organized = await ai.organize_note_text(
                raw_content=content,
                current_title=title,
                current_folder=folder,
                current_tags=tags,
                style="structured",
            )
            title = organized["title"]
            content = organized["content"]
            folder = organized["folder"]
            summary = organized["summary"]
            tags = organized["tags"]
        item = db.create_note(
            title=title,
            content=content,
            tags=tags,
            pinned=payload.pinned,
            folder=folder,
            summary=summary,
        )
        if payload.save_to_folder:
            notes_dir = load_settings().get("notes_folder", "").strip()
            if not notes_dir:
                raise ValueError("Configure a local notes folder in Settings first.")
            item = notes_sync.save_new_note_to_folder(item, notes_dir)
    except (ValueError, FileNotFoundError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"item": item}


@app.post("/api/notes/organize-preview")
async def post_note_organize_preview(payload: NoteOrganizePreviewPayload) -> dict[str, Any]:
    try:
        return await ai.organize_note_text(
            raw_content=payload.content,
            current_title=payload.title,
            current_folder=payload.folder,
            current_tags=payload.tags,
            style=payload.style,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/notes/sync")
def sync_notes(payload: NotesSyncPayload | None = None) -> dict[str, Any]:
    folder = (payload.folder if payload and payload.folder else "") or load_settings().get("notes_folder", "")
    try:
        return notes_sync.sync_notes_folder(folder)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc


@app.patch("/api/notes/{note_id}")
def patch_note(note_id: int, payload: NoteUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    try:
        item = db.update_note(note_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Note not found.")
    if item.get("source_path") and any(k in patch for k in ("title", "content")):
        try:
            item = notes_sync.write_note_to_source(item)
        except OSError:
            pass
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"item": item}


@app.post("/api/notes/{note_id}/organize")
async def post_note_organize(note_id: int, payload: NoteOrganizePayload) -> dict[str, Any]:
    existing = db.get_note(note_id)
    if not existing:
        raise HTTPException(status_code=404, detail="Note not found.")
    raw_content = payload.draft_content if payload.draft_content is not None else existing["content"]
    raw_title = payload.draft_title if payload.draft_title is not None else existing["title"]
    raw_folder = payload.draft_folder if payload.draft_folder is not None else existing["folder"]
    raw_tags = payload.draft_tags if payload.draft_tags is not None else existing["tags"]
    try:
        org = await ai.organize_note_text(
            raw_content=raw_content,
            current_title=raw_title,
            current_folder=raw_folder,
            current_tags=raw_tags,
            style=payload.style,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    item = existing
    if payload.apply:
        updated = db.update_note(
            note_id,
            {
                "title": org["title"],
                "folder": org["folder"],
                "summary": org["summary"],
                "tags": org["tags"],
                "content": org["content"],
            },
        )
        if updated:
            item = updated
            if item.get("source_path"):
                try:
                    item = notes_sync.write_note_to_source(item)
                except OSError:
                    pass
        cloud_sync.maybe_auto_sync_cloud_folder()
    return {
        "item": item,
        "organized": org,
        "ai_used": org["ai_used"],
        "model": org["model"],
        "warning": org["warning"],
    }


@app.delete("/api/notes/{note_id}")
def remove_note(note_id: int) -> dict[str, Any]:
    if not db.delete_note(note_id):
        raise HTTPException(status_code=404, detail="Note not found.")
    return {"deleted": True}


@app.post("/api/notes/{note_id}/append")
def post_note_append(note_id: int, payload: NoteAppendPayload) -> dict[str, Any]:
    item = db.append_to_note(
        note_id=note_id,
        text=payload.text,
        checklist_items=payload.checklist_items,
        add_tags=payload.add_tags,
        heading=payload.heading,
        folder=payload.folder,
    )
    if not item:
        raise HTTPException(status_code=404, detail="Note not found.")
    if item.get("source_path"):
        try:
            item = notes_sync.write_note_to_source(item)
        except OSError:
            pass
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"item": item}


@app.post("/api/notes/{note_id}/checklist-toggle")
def post_note_checklist_toggle(
    note_id: int, payload: NoteChecklistTogglePayload
) -> dict[str, Any]:
    item = db.toggle_note_checklist_line(
        note_id=note_id,
        item_index=payload.item_index,
        match_text=payload.match_text,
        done=payload.done,
    )
    if not item:
        raise HTTPException(status_code=404, detail="Note not found.")
    if item.get("source_path"):
        try:
            item = notes_sync.write_note_to_source(item)
        except OSError:
            pass
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"item": item}


# ---------------------------------------------------------------------------
# Activity Days (Gym & Art consistency calendars)
# ---------------------------------------------------------------------------

@app.get("/api/activity-days")
def get_activity_days(
    domain: str = Query(..., pattern="^(gym|art)$"),
    month: str | None = None,
) -> dict[str, Any]:
    try:
        return db.get_activity_summary(domain=domain, month=month)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/activity-days")
def post_activity_day(payload: ActivityDayPayload) -> dict[str, Any]:
    try:
        if payload.mode == "set":
            summary = db.set_activity_day(
                domain=payload.domain, day_date=payload.date, note=payload.note
            )
            summary["active"] = True
            return summary
        return db.toggle_activity_day(
            domain=payload.domain, day_date=payload.date, note=payload.note
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/activity-days")
def remove_activity_day(
    domain: str = Query(..., pattern="^(gym|art)$"),
    date: str | None = None,
) -> dict[str, Any]:
    try:
        summary = db.delete_activity_day(domain=domain, day_date=date)
        summary["active"] = False
        return summary
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


# ---------------------------------------------------------------------------
# Gym Logs & Personal Bests
# ---------------------------------------------------------------------------

@app.get("/api/gym/logs")
def get_gym_logs(
    date: str | None = None,
    exercise: str | None = None,
    limit: int = 100,
) -> dict[str, Any]:
    return {"items": db.list_gym_logs(day_date=date, exercise=exercise, limit=limit)}


@app.post("/api/gym/logs", status_code=201)
def post_gym_log(payload: GymLogCreate) -> dict[str, Any]:
    try:
        item = db.create_gym_log(
            exercise=payload.exercise,
            sets=payload.sets,
            reps=payload.reps,
            weight=payload.weight,
            unit=payload.unit,
            notes=payload.notes,
            day_date=payload.date,
        )
        return {"item": item}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/gym/logs/{log_id}")
def patch_gym_log(log_id: int, payload: GymLogUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    try:
        item = db.update_gym_log(log_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Gym log not found.")
    return {"item": item}


@app.delete("/api/gym/logs/{log_id}")
def remove_gym_log(log_id: int) -> dict[str, Any]:
    if not db.delete_gym_log(log_id):
        raise HTTPException(status_code=404, detail="Gym log not found.")
    return {"deleted": True}


@app.get("/api/gym/exercises")
def get_gym_exercises() -> dict[str, Any]:
    return {"items": db.get_gym_exercise_stats()}


# ---------------------------------------------------------------------------
# Art Items & Reference Media
# ---------------------------------------------------------------------------

@app.get("/api/art")
def get_art(status: str | None = None) -> dict[str, Any]:
    return {"items": db.list_art_items(status=status)}


@app.post("/api/art", status_code=201)
def post_art(payload: ArtItemCreate) -> dict[str, Any]:
    try:
        item = db.create_art_item(
            title=payload.title, status=payload.status, notes=payload.notes
        )
        return {"item": item}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/art/{item_id}")
def patch_art(item_id: int, payload: ArtItemUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    try:
        item = db.update_art_item(item_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Art item not found.")
    return {"item": item}


@app.delete("/api/art/{item_id}")
def remove_art(item_id: int) -> dict[str, Any]:
    if not db.delete_art_item(item_id):
        raise HTTPException(status_code=404, detail="Art item not found.")
    return {"deleted": True}


@app.post("/api/art/{item_id}/image")
async def upload_art_image(item_id: int, file: UploadFile = File(...)) -> dict[str, Any]:
    if not db.get_art_item(item_id):
        raise HTTPException(status_code=404, detail="Art item not found.")
    ext = Path(file.filename or "").suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Use PNG, JPG, WEBP, or GIF.",
        )
    dest_name = f"{uuid.uuid4().hex[:12]}{ext}"
    dest_path = get_media_dir() / dest_name
    content = await file.read()
    if not content:
        raise HTTPException(status_code=400, detail="Uploaded image file is empty.")
    dest_path.write_bytes(content)
    updated = db.add_art_image(item_id, dest_name)
    return {"item": updated, "filename": dest_name}


@app.post("/api/art/{item_id}/image/local")
def attach_local_art_image(item_id: int, payload: LocalImagePayload) -> dict[str, Any]:
    if not db.get_art_item(item_id):
        raise HTTPException(status_code=404, detail="Art item not found.")
    src = Path(payload.path.strip())
    if not src.exists() or not src.is_file():
        raise HTTPException(status_code=404, detail="Selected image file was not found.")
    ext = src.suffix.lower()
    if ext not in ALLOWED_IMAGE_EXTS:
        raise HTTPException(
            status_code=400,
            detail="Unsupported image format. Use PNG, JPG, WEBP, or GIF.",
        )
    dest_name = f"{uuid.uuid4().hex[:12]}{ext}"
    dest_path = get_media_dir() / dest_name
    shutil.copy2(src, dest_path)
    updated = db.add_art_image(item_id, dest_name)
    return {"item": updated, "filename": dest_name}


@app.delete("/api/art/{item_id}/image/{filename}")
def delete_art_image(item_id: int, filename: str) -> dict[str, Any]:
    updated = db.remove_art_image(item_id, filename)
    if not updated:
        raise HTTPException(status_code=404, detail="Art item not found.")
    return {"item": updated}


@app.get("/api/media/{filename}")
def get_media_file(filename: str) -> FileResponse:
    media_dir = get_media_dir().resolve()
    safe_name = Path(filename).name
    target = (media_dir / safe_name).resolve()
    if target.parent != media_dir or not target.exists() or not target.is_file():
        raise HTTPException(status_code=404, detail="Media file not found.")
    return FileResponse(target)


# ---------------------------------------------------------------------------
# Games Tracker
# ---------------------------------------------------------------------------

@app.get("/api/games")
def get_games(status: str | None = None) -> dict[str, Any]:
    return {"items": db.list_games(status=status)}


@app.post("/api/games", status_code=201)
def post_game(payload: GameCreate) -> dict[str, Any]:
    try:
        item = db.create_game(
            title=payload.title,
            status=payload.status,
            platform=payload.platform,
            rating=payload.rating,
            notes=payload.notes,
        )
        return {"item": item}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/games/{game_id}")
def patch_game(game_id: int, payload: GameUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    try:
        item = db.update_game(game_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Game not found.")
    return {"item": item}


@app.delete("/api/games/{game_id}")
def remove_game(game_id: int) -> dict[str, Any]:
    if not db.delete_game(game_id):
        raise HTTPException(status_code=404, detail="Game not found.")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Unified Hobbies Tracker (Art + Gaming + Custom Categories)
# ---------------------------------------------------------------------------

_HOBBY_TO_ART_STATUS = {"idea": "idea", "active": "wip", "completed": "finished", "on_hold": "idea"}
_HOBBY_TO_GAME_STATUS = {
    "idea": "want_to_play",
    "active": "playing",
    "completed": "finished",
    "on_hold": "on_hold",
}


@app.get("/api/hobbies")
def get_hobbies(category: str | None = None, status: str | None = None) -> dict[str, Any]:
    return db.list_unified_hobbies(category=category, status=status)


@app.post("/api/hobbies", status_code=201)
def post_hobby(payload: HobbyCreate) -> dict[str, Any]:
    cat_clean = (payload.category or "").strip() or "General"
    cat_key = cat_clean.lower()
    st_clean = (payload.status or "active").strip().lower()
    if st_clean not in db.HOBBY_STATUSES:
        raise HTTPException(status_code=400, detail=f"Invalid hobby status: {payload.status}")
    try:
        if cat_key == "art":
            art_item = db.create_art_item(
                title=payload.title,
                status=_HOBBY_TO_ART_STATUS.get(st_clean, "idea"),
                notes=payload.notes,
            )
            return {"item": db.art_to_unified_hobby(art_item)}
        if cat_key in ("gaming", "game", "games"):
            game_item = db.create_game(
                title=payload.title,
                status=_HOBBY_TO_GAME_STATUS.get(st_clean, "want_to_play"),
                platform=payload.meta,
                rating=payload.rating,
                notes=payload.notes,
            )
            return {"item": db.game_to_unified_hobby(game_item)}
        hobby_item = db.create_hobby_item(
            title=payload.title,
            category=cat_clean,
            status=st_clean,
            rating=payload.rating,
            meta=payload.meta,
            notes=payload.notes,
        )
        return {"item": db.hobby_to_unified_hobby(hobby_item)}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/hobbies/{source}/{item_id}")
def patch_hobby(source: str, item_id: int, payload: HobbyUpdate) -> dict[str, Any]:
    src = source.strip().lower()
    patch = payload.model_dump(exclude_unset=True)
    if "status" in patch and patch["status"] is not None:
        st_val = str(patch["status"]).strip().lower()
        if st_val not in db.HOBBY_STATUSES:
            raise HTTPException(status_code=400, detail=f"Invalid hobby status: {patch['status']}")
        patch["status"] = st_val

    try:
        if src == "art":
            art_patch: dict[str, Any] = {}
            if "title" in patch:
                art_patch["title"] = patch["title"]
            if "status" in patch and patch["status"] is not None:
                art_patch["status"] = _HOBBY_TO_ART_STATUS.get(patch["status"], "idea")
            if "notes" in patch:
                art_patch["notes"] = patch["notes"]
            updated = db.update_art_item(item_id, art_patch)
            if not updated:
                raise HTTPException(status_code=404, detail="Hobby item not found.")
            return {"item": db.art_to_unified_hobby(updated)}

        if src == "game":
            game_patch: dict[str, Any] = {}
            if "title" in patch:
                game_patch["title"] = patch["title"]
            if "status" in patch and patch["status"] is not None:
                game_patch["status"] = _HOBBY_TO_GAME_STATUS.get(patch["status"], "want_to_play")
            if "meta" in patch:
                game_patch["platform"] = patch["meta"]
            if "rating" in patch:
                game_patch["rating"] = patch["rating"]
            if "notes" in patch:
                game_patch["notes"] = patch["notes"]
            updated = db.update_game(item_id, game_patch)
            if not updated:
                raise HTTPException(status_code=404, detail="Hobby item not found.")
            return {"item": db.game_to_unified_hobby(updated)}

        if src == "hobby":
            updated = db.update_hobby_item(item_id, patch)
            if not updated:
                raise HTTPException(status_code=404, detail="Hobby item not found.")
            return {"item": db.hobby_to_unified_hobby(updated)}

        raise HTTPException(status_code=400, detail=f"Unknown hobby source: {source}")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.delete("/api/hobbies/{source}/{item_id}")
def remove_hobby(source: str, item_id: int) -> dict[str, Any]:
    src = source.strip().lower()
    if src == "art":
        deleted = db.delete_art_item(item_id)
    elif src == "game":
        deleted = db.delete_game(item_id)
    elif src == "hobby":
        deleted = db.delete_hobby_item(item_id)
    else:
        raise HTTPException(status_code=400, detail=f"Unknown hobby source: {source}")
    if not deleted:
        raise HTTPException(status_code=404, detail="Hobby item not found.")
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Focus / Study Timer & Session History
# ---------------------------------------------------------------------------

@app.get("/api/timer")
def get_timer_overview() -> dict[str, Any]:
    return {
        "state": db.get_timer_state(),
        "stats": db.get_study_stats(),
        "sessions": db.list_study_sessions(limit=50),
    }


@app.get("/api/timer/state")
def get_live_timer_state() -> dict[str, Any]:
    return {"state": db.get_timer_state(), "stats": db.get_study_stats()}


@app.post("/api/timer/control")
def post_timer_control(payload: TimerControlPayload) -> dict[str, Any]:
    action = (payload.action or "").strip().lower()
    logged_session: dict[str, Any] | None = None
    try:
        if action == "start":
            started = db.start_timer_and_autosave(
                mode=payload.mode,
                duration_minutes=payload.duration_minutes,
                break_minutes=payload.break_minutes,
                subject=payload.subject,
                topic=payload.topic,
                task_id=payload.task_id,
                note_id=payload.note_id,
                notes=payload.notes or "",
            )
            state = started["state"]
            logged_session = started["previous_logged_session"]
        elif action == "pause":
            state = db.pause_timer()
        elif action == "resume":
            state = db.resume_timer()
        elif action == "stop":
            res = db.stop_timer(save_session=payload.save_session, notes=payload.notes)
            state = res["state"]
            logged_session = res["logged_session"]
        elif action in ("reset", "skip_break"):
            res = db.stop_timer(save_session=False)
            state = res["state"]
        elif action == "complete":
            res = db.complete_countdown_phase(start_break=payload.start_break)
            state = res["state"]
            logged_session = res["logged_session"]
        elif action == "update_meta":
            meta_patch = payload.model_dump(exclude_unset=True)
            state = db.update_active_timer_meta(meta_patch)
        else:
            raise HTTPException(status_code=400, detail=f"Unsupported timer action: {payload.action}")
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    return {
        "state": state,
        "logged_session": logged_session,
        "stats": db.get_study_stats(),
    }


@app.post("/api/timer/quick-note")
def post_timer_quick_note(payload: TimerQuickNotePayload) -> dict[str, Any]:
    clean_text = (payload.text or "").strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Note text cannot be empty.")
    t_state = db.get_timer_state()
    if not t_state.get("active") or (
        t_state.get("task_id") is None and t_state.get("note_id") is None
    ):
        raise HTTPException(
            status_code=400,
            detail="Start a Focus Timer linked to a task or note first.",
        )
    try:
        if t_state.get("task_id") is not None:
            res = db.append_task_note(
                int(t_state["task_id"]),
                text="" if payload.as_checklist else clean_text,
                heading=payload.heading,
                checklist_items=[clean_text] if payload.as_checklist else None,
            )
            if not res:
                raise HTTPException(status_code=404, detail="Linked task not found.")
            note_out = res["note"]
            task_out = res["task"]
        else:
            note_out = db.append_to_note(
                int(t_state["note_id"]),
                text="" if payload.as_checklist else clean_text,
                heading=payload.heading,
                checklist_items=[clean_text] if payload.as_checklist else None,
            )
            if not note_out:
                raise HTTPException(status_code=404, detail="Linked note not found.")
            task_out = None
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"note": note_out, "task": task_out, "state": db.get_timer_state()}


@app.get("/api/study/sessions")
def get_study_sessions(
    subject: str | None = None,
    date: str | None = None,
    task_id: int | None = None,
    note_id: int | None = None,
    limit: int = 100,
) -> dict[str, Any]:
    return {
        "items": db.list_study_sessions(
            subject=subject,
            day_date=date,
            task_id=task_id,
            note_id=note_id,
            limit=limit,
        ),
        "stats": db.get_study_stats(),
    }


@app.post("/api/study/sessions", status_code=201)
def post_study_session(payload: StudySessionCreate) -> dict[str, Any]:
    try:
        item = db.create_study_session(
            subject=payload.subject,
            topic=payload.topic,
            duration_seconds=payload.duration_seconds,
            duration_minutes=payload.duration_minutes,
            mode=payload.mode,
            day_date=payload.date,
            task_id=payload.task_id,
            note_id=payload.note_id,
            notes=payload.notes,
        )
        return {"item": item, "stats": db.get_study_stats()}
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.patch("/api/study/sessions/{session_id}")
def patch_study_session(session_id: int, payload: StudySessionUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    try:
        item = db.update_study_session(session_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Study session not found.")
    return {"item": item, "stats": db.get_study_stats()}


@app.delete("/api/study/sessions/{session_id}")
def remove_study_session(session_id: int) -> dict[str, Any]:
    if not db.delete_study_session(session_id):
        raise HTTPException(status_code=404, detail="Study session not found.")
    return {"deleted": True, "stats": db.get_study_stats()}


# ---------------------------------------------------------------------------
# Watchlist & Playlists
# ---------------------------------------------------------------------------

@app.get("/api/watchlist")
def get_watchlist(
    status: str | None = None,
    content_type: str | None = None,
    category: str = "",
    q: str = "",
) -> dict[str, Any]:
    return {
        "items": db.list_watchlist(
            status=status,
            content_type=content_type,
            category=category,
            query=q,
        )
    }


@app.post("/api/watchlist/fetch-meta")
async def post_watchlist_fetch_meta(payload: WatchlistFetchMetaPayload) -> dict[str, Any]:
    try:
        return await watchlist.fetch_url_metadata(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/watchlist", status_code=201)
async def post_watchlist(payload: WatchlistCreate) -> dict[str, Any]:
    title = payload.title.strip()
    url = payload.url.strip()
    content_type = payload.content_type
    source = payload.source.strip()
    if url and not watchlist.is_safe_http_url(url):
        raise HTTPException(status_code=400, detail="Please enter a valid public http:// or https:// URL.")
    if url and (not title or not source):
        try:
            meta = await watchlist.fetch_url_metadata(url)
            if not title:
                title = meta["title"]
            if not source:
                source = meta["source"]
            if content_type == "playlist" and meta.get("content_type"):
                content_type = meta["content_type"]
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    try:
        item = db.create_watchlist_item(
            title=title,
            url=url,
            content_type=content_type,
            source=source,
            category=payload.category,
            status=payload.status,
            progress_current=payload.progress_current,
            progress_total=payload.progress_total,
            tags=payload.tags,
            notes=payload.notes,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"item": item}


@app.patch("/api/watchlist/{item_id}")
def patch_watchlist(item_id: int, payload: WatchlistUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    if "url" in patch and patch["url"] and not watchlist.is_safe_http_url(str(patch["url"])):
        raise HTTPException(status_code=400, detail="Please enter a valid public http:// or https:// URL.")
    try:
        item = db.update_watchlist_item(item_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not item:
        raise HTTPException(status_code=404, detail="Watchlist item not found.")
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"item": item}


@app.post("/api/watchlist/{item_id}/open-note")
def post_watchlist_open_note(item_id: int) -> dict[str, Any]:
    res = db.ensure_watchlist_note(item_id)
    if not res:
        raise HTTPException(status_code=404, detail="Watchlist item not found.")
    if res.get("created"):
        cloud_sync.maybe_auto_sync_cloud_folder()
    return res


@app.delete("/api/watchlist/{item_id}")
def remove_watchlist(item_id: int) -> dict[str, Any]:
    if not db.delete_watchlist_item(item_id):
        raise HTTPException(status_code=404, detail="Watchlist item not found.")
    cloud_sync.maybe_auto_sync_cloud_folder()
    return {"deleted": True}


# ---------------------------------------------------------------------------
# Cloud Folder Sync & Direct Google Drive OAuth
# ---------------------------------------------------------------------------

@app.get("/api/cloud/status")
def get_cloud_status() -> dict[str, Any]:
    s = load_settings()
    return {
        "local_folder": s.get("cloud_folder", ""),
        "auto_sync": bool(s.get("cloud_auto_sync", False)),
        "sync_notes": bool(s.get("cloud_sync_notes", True)),
        "sync_watchlist": bool(s.get("cloud_sync_watchlist", True)),
        "sync_backup": bool(s.get("cloud_sync_backup", True)),
        "last_sync": s.get("cloud_last_sync", ""),
        "detected_folders": cloud_sync.detect_local_cloud_folders(),
        "gdrive": cloud_sync.get_gdrive_status(),
    }


@app.post("/api/cloud/sync-folder")
def post_cloud_sync_folder(payload: CloudSyncFolderPayload | None = None) -> dict[str, Any]:
    try:
        folder_arg = payload.folder if payload else None
        return cloud_sync.sync_to_cloud_folder(folder_arg)
    except (ValueError, OSError) as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/cloud/gdrive/credentials-file")
def post_gdrive_credentials_file(payload: GDriveCredentialsPathPayload) -> dict[str, Any]:
    try:
        return cloud_sync.import_gdrive_credentials_file(payload.path)
    except FileNotFoundError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/cloud/gdrive/credentials-raw")
def post_gdrive_credentials_raw(payload: GDriveCredentialsRawPayload) -> dict[str, Any]:
    try:
        return cloud_sync.save_gdrive_credentials_raw(payload.credentials_json)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/cloud/gdrive/connect")
async def post_gdrive_connect() -> dict[str, Any]:
    try:
        return await asyncio.to_thread(cloud_sync.connect_gdrive_oauth)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"Google Drive auth failed: {exc}") from exc


@app.post("/api/cloud/gdrive/disconnect")
def post_gdrive_disconnect() -> dict[str, Any]:
    return cloud_sync.disconnect_gdrive()


@app.post("/api/cloud/gdrive/sync")
async def post_gdrive_sync() -> dict[str, Any]:
    try:
        return await asyncio.to_thread(cloud_sync.sync_to_gdrive)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Google Drive sync failed: {exc}") from exc


# ---------------------------------------------------------------------------
# Smart Capture, AI Search & Voice Input
# ---------------------------------------------------------------------------

@app.post("/api/capture")
async def post_capture(payload: CapturePayload) -> dict[str, Any]:
    try:
        return await ai.smart_capture(
            raw_text=payload.text,
            source=payload.source,
            mode=payload.mode,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/captures")
def get_captures(limit: int = 20) -> dict[str, Any]:
    return {"items": db.list_captures(limit=limit)}


@app.post("/api/ai/ask")
async def post_ai_ask(payload: AskPayload) -> dict[str, Any]:
    try:
        return await ai.ask_my_life(payload.question)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.get("/api/agent/sessions")
def get_agent_sessions(limit: int = 20) -> dict[str, Any]:
    return {"sessions": db.list_agent_sessions(limit=limit)}


@app.post("/api/agent/sessions", status_code=201)
def post_agent_session(payload: AgentSessionCreate | None = None) -> dict[str, Any]:
    title = payload.title if payload else "Voice Session"
    session = db.create_agent_session(title=title)
    session["messages"] = []
    return {"session": session}


@app.get("/api/agent/sessions/{session_id}")
def get_agent_session(session_id: int) -> dict[str, Any]:
    detail = db.get_agent_session_detail(session_id)
    if not detail:
        raise HTTPException(status_code=404, detail="Agent session not found.")
    return {"session": detail}


@app.delete("/api/agent/sessions/{session_id}")
def remove_agent_session(session_id: int) -> dict[str, Any]:
    if not db.delete_agent_session(session_id):
        raise HTTPException(status_code=404, detail="Agent session not found.")
    return {"deleted": True}


@app.post("/api/agent/messages/{message_id}/undo")
def post_undo_agent_message(message_id: int) -> dict[str, Any]:
    res = db.undo_agent_message(message_id)
    if not res:
        raise HTTPException(status_code=404, detail="Agent message not found.")
    return res


@app.post("/api/agent/chat")
async def post_agent_chat(payload: AgentChatPayload) -> dict[str, Any]:
    try:
        return await agent.run_agent_turn(
            user_text=payload.text,
            session_id=payload.session_id,
            source=payload.source,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/settings/test-groq")
async def test_groq(payload: TestGroqPayload | None = None) -> dict[str, Any]:
    key = (payload.api_key if payload and payload.api_key else "") or load_settings().get("groq_api_key", "")
    try:
        return await ai.verify_groq_key(key)
    except ai.AIError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Network error contacting Groq: {exc}") from exc


@app.get("/api/voice/devices")
def get_voice_devices() -> dict[str, Any]:
    return {"devices": voice.list_microphones()}


@app.get("/api/voice/status")
def get_voice_status() -> dict[str, Any]:
    return voice.recorder.status()


@app.get("/api/voice/global-state")
def get_voice_global_state() -> dict[str, Any]:
    return desktop_host.get_global_voice_state()


@app.post("/api/voice/start")
def post_voice_start(payload: VoiceStartPayload | None = None) -> dict[str, Any]:
    settings = load_settings()
    auto_silence = (
        payload.auto_silence
        if payload and payload.auto_silence is not None
        else settings.get("auto_silence", True)
    )
    silence_seconds = (
        payload.silence_seconds
        if payload and payload.silence_seconds is not None
        else settings.get("silence_seconds", 1.8)
    )
    try:
        return voice.recorder.start(
            device=settings.get("mic_device"),
            auto_silence=bool(auto_silence),
            silence_seconds=float(silence_seconds),
        )
    except voice.VoiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


@app.post("/api/voice/stop")
async def post_voice_stop(payload: VoiceStopPayload | None = None) -> dict[str, Any]:
    settings = load_settings()
    api_key = settings.get("groq_api_key", "").strip()
    mode = (payload.voice_mode if payload and payload.voice_mode else "") or settings.get("voice_mode", "auto_ai")
    use_agent = bool(payload.use_agent) if payload else False
    session_id = payload.session_id if payload else None
    try:
        wav_bytes = voice.recorder.stop()
        transcript = await voice.transcribe_wav_groq(wav_bytes, api_key)
    except voice.VoiceError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"Whisper request failed: {exc}") from exc

    agent_result = None
    capture_result = None
    if mode == "auto_ai":
        if use_agent:
            agent_result = await agent.run_agent_turn(
                transcript, session_id=session_id, source="voice"
            )
        else:
            capture_result = await ai.smart_capture(transcript, source="voice", mode="auto")
    return {
        "transcript": transcript,
        "voice_mode": mode,
        "capture": capture_result,
        "agent": agent_result,
    }


@app.post("/api/voice/cancel")
def post_voice_cancel() -> dict[str, Any]:
    return voice.recorder.cancel()


@app.post("/api/voice/tts")
async def post_voice_tts(payload: TTSPayload) -> Response:
    res = await tts.synthesize_speech(
        text=payload.text,
        provider=payload.provider,
        voice=payload.voice,
    )
    if res.get("audio_bytes"):
        return Response(content=res["audio_bytes"], media_type="audio/wav")
    return JSONResponse(
        content={
            "fallback_local": True,
            "reason": res.get("reason", "Using built-in speech."),
        }
    )


# ---------------------------------------------------------------------------
# Settings & System Utilities
# ---------------------------------------------------------------------------

def _enriched_public_settings() -> dict[str, Any]:
    pub = get_public_settings()
    st = startup.get_startup_status()
    pub["launch_at_startup"] = st["enabled"]
    pub["startup_supported"] = st["supported"]
    pub["startup_shortcut_path"] = st["shortcut_path"]
    return pub


@app.get("/api/system/startup")
def get_system_startup() -> dict[str, Any]:
    return startup.get_startup_status()


@app.get("/api/settings")
def get_settings() -> dict[str, Any]:
    return _enriched_public_settings()


@app.patch("/api/settings")
def patch_settings(payload: SettingsUpdate) -> dict[str, Any]:
    patch = payload.model_dump(exclude_unset=True)
    # Only overwrite API key if a non-empty value is provided, or if explicitly cleared via ""
    if "groq_api_key" in patch and patch["groq_api_key"] is None:
        patch.pop("groq_api_key")
    if "global_hotkey" in patch and patch["global_hotkey"] is not None:
        hk = str(patch["global_hotkey"]).strip().lower()
        if hk:
            try:
                desktop_host.parse_hotkey(hk)
            except ValueError as exc:
                raise HTTPException(status_code=400, detail=str(exc)) from exc
        patch["global_hotkey"] = hk
    updated = update_settings(patch)
    if "global_hotkey" in patch:
        desktop_host.host.reload_hotkey(patch["global_hotkey"])
    if "launch_at_startup" in patch or (
        "start_minimized_on_boot" in patch and startup.is_startup_enabled()
    ):
        try:
            startup.set_startup_enabled(
                bool(updated["launch_at_startup"]),
                start_minimized=bool(updated.get("start_minimized_on_boot", True)),
            )
        except (ValueError, RuntimeError) as exc:
            raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _enriched_public_settings()


@app.post("/api/system/pick-folder")
def system_pick_folder() -> dict[str, Any]:
    selected = dialogs.pick_folder()
    return {"path": selected}


@app.post("/api/system/pick-image")
def system_pick_image() -> dict[str, Any]:
    selected = dialogs.pick_image_file()
    return {"path": selected}


@app.post("/api/system/pick-json")
def system_pick_json() -> dict[str, Any]:
    selected = dialogs.pick_json_file()
    return {"path": selected}


@app.post("/api/system/open-url")
def system_open_url(payload: OpenUrlPayload) -> dict[str, Any]:
    clean = (payload.url or "").strip()
    if not watchlist.is_safe_http_url(clean):
        raise HTTPException(status_code=400, detail="Only valid public http:// or https:// URLs can be opened.")
    webbrowser.open(clean)
    return {"opened": True, "url": clean}


@app.post("/api/system/open-data-dir")
def system_open_data_dir() -> dict[str, Any]:
    data_dir = get_data_dir()
    if hasattr(os, "startfile"):
        os.startfile(str(data_dir))
    return {"opened": True, "path": str(data_dir)}


@app.post("/api/system/focus")
def system_focus_window() -> dict[str, Any]:
    desktop_host.host.show_main_window()
    return {"focused": True}


@app.get("/api/system/export")
def system_export() -> JSONResponse:
    db.init_db()
    data = db.export_all_data()
    return JSONResponse(
        content=data,
        headers={
            "Content-Disposition": 'attachment; filename="personal-life-hub-backup.json"'
        },
    )


if STATIC_DIR.exists():
    app.mount("/", StaticFiles(directory=str(STATIC_DIR), html=True), name="static")
