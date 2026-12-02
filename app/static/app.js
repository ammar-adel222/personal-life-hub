/* Personal Life Hub Frontend */

function localTodayStr() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function shiftMonth(monthStr, delta) {
  const [y, m] = monthStr.split("-").map(Number);
  const dt = new Date(y, m - 1 + delta, 1);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, "0")}`;
}

const state = {
  theme: document.documentElement.dataset.theme || "dark",
  view: "hub",
  captureMode: "auto",
  settings: null,
  voiceMode: "auto_ai",
  autoSilence: false,
  continuousVoice: false,
  recording: false,
  voiceBusy: false,
  voiceTimerId: null,
  voicePollId: null,
  currentAudio: null,
  dashboard: null,
  tasks: [],
  taskTab: "today",
  taskFilter: "all",
  expandedTaskNotes: {},
  notes: [],
  noteFolders: null,
  noteTags: [],
  notesFolder: "all",
  notesTag: "",
  notesSort: "updated",
  noteEditorMode: "write",
  noteOrganizeStyle: "structured",
  notePanelDetails: false,
  notePanelFormat: false,
  notePanelAi: false,
  notePanelFilters: false,
  noteDraft: null,
  noteSaveTimer: null,
  noteSaveInFlight: null,
  noteSavePending: false,
  noteSaveStatus: "",
  activeNoteId: null,
  notesQuery: "",
  gymMonth: localTodayStr().slice(0, 7),
  artMonth: localTodayStr().slice(0, 7),
  gymFilterExercise: "",
  hobbyCategory: "all",
  hobbyStatus: "all",
  hobbyShowCalendar: false,
  hobbiesData: null,
  activeSessionId: null,
  agentSessions: [],
  agentMessages: [],
  askQuery: "",
  askResult: null,
  timerState: null,
  timerClientSyncedAt: 0,
  timerTickId: null,
  timerCompleting: false,
  timerDraft: {
    mode: "countdown",
    focusMins: 25,
    breakMins: 5,
    subject: "Study",
    topic: "",
    taskId: "",
    noteId: "",
    notes: "",
  },
  studyData: null,
  studyLoggedTodaySeconds: 0,
  studyTodaySessionsCount: 0,
  watchlist: [],
  watchlistStatus: "all",
  watchlistType: "all",
  watchlistQuery: "",
  lastGlobalVoiceSeq: 0,
  globalVoicePollId: null,
};

function applyTheme(theme) {
  const next = theme === "light" ? "light" : "dark";
  state.theme = next;
  document.documentElement.dataset.theme = next;
  try {
    localStorage.setItem("lifehub_theme", next);
  } catch {
    // ignore storage restriction
  }
  const btn = document.getElementById("theme-toggle-btn");
  const iconEl = document.getElementById("theme-toggle-icon");
  const lblEl = document.getElementById("theme-toggle-label");
  if (lblEl) lblEl.textContent = next === "dark" ? "Light" : "Dark";
  if (btn) btn.title = next === "dark" ? "Switch to Light theme" : "Switch to Dark theme";
  if (iconEl) {
    iconEl.innerHTML =
      next === "dark"
        ? `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>`
        : `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/></svg>`;
  }
}

// ---------------------------------------------------------------------------
// Helpers & API
// ---------------------------------------------------------------------------

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function api(url, options = {}) {
  const opts = { ...options };
  if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === "object") {
    opts.headers = { "Content-Type": "application/json", ...(opts.headers || {}) };
    opts.body = JSON.stringify(opts.body);
  }
  const resp = await fetch(url, opts);
  const contentType = resp.headers.get("content-type") || "";
  const data = contentType.includes("application/json") ? await resp.json() : await resp.text();
  if (!resp.ok) {
    const msg = typeof data === "object" && data?.detail ? data.detail : String(data || resp.statusText);
    throw new Error(msg);
  }
  return data;
}

function toast(message, kind = "info", opts = {}) {
  const container = document.getElementById("toast-container");
  const el = document.createElement("div");
  el.className = `toast ${kind}`;
  const span = document.createElement("span");
  span.textContent = message;
  el.appendChild(span);
  if (opts && opts.actionLabel && typeof opts.onAction === "function") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "toast-action-btn";
    btn.textContent = opts.actionLabel;
    btn.addEventListener("click", async () => {
      btn.disabled = true;
      try {
        await opts.onAction();
      } finally {
        el.remove();
      }
    });
    el.appendChild(btn);
  }
  container.appendChild(el);
  const ms = opts && opts.durationMs ? opts.durationMs : (opts?.actionLabel ? 6500 : 4200);
  setTimeout(() => el.remove(), ms);
}

function isTypingInField(target) {
  if (!target) return false;
  const tag = (target.tagName || "").toUpperCase();
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target.isContentEditable;
}

function formatTodayLabel(isoDate) {
  try {
    const dt = new Date(`${isoDate}T12:00:00`);
    return dt.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  } catch {
    return isoDate;
  }
}

// ---------------------------------------------------------------------------
// Navigation & Shell
// ---------------------------------------------------------------------------

async function switchView(viewName) {
  if (state.view === "notes" && typeof flushNoteAutoSave === "function") {
    await flushNoteAutoSave();
  }
  let target = viewName === "agent" ? "ask" : viewName;
  if (target === "art") {
    state.hobbyCategory = "Art";
    target = "hobbies";
  } else if (target === "gaming") {
    state.hobbyCategory = "Gaming";
    target = "hobbies";
  }
  state.view = target;
  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.view === target);
  });
  document.querySelectorAll(".view").forEach((sec) => {
    sec.classList.toggle("active", sec.id === `view-${target}`);
  });
  document.querySelector(".view-container")?.classList.toggle("notes-mode", target === "notes");
  await renderCurrentView();
}

async function renderCurrentView() {
  try {
    if (state.view === "hub") await renderHub();
    else if (state.view === "tasks") await renderTasks();
    else if (state.view === "notes") await renderNotes();
    else if (state.view === "timer") await renderTimer();
    else if (state.view === "watchlist") await renderWatchlist();
    else if (state.view === "gym") await renderGym();
    else if (state.view === "hobbies") await renderHobbies();
    else if (state.view === "ask") await renderAsk();
    else if (state.view === "settings") await renderSettings();
  } catch (err) {
    toast(err.message || "Failed to load view", "error");
  }
}

async function refreshSettingsBadge() {
  try {
    const s = await api("/api/settings");
    state.settings = s;
    state.voiceMode = s.voice_mode || "auto_ai";
    state.autoSilence = s.auto_silence !== undefined ? Boolean(s.auto_silence) : false;
    updateVoiceModeLabel();
    const pill = document.getElementById("sidebar-ai-status");
    if (s.has_api_key) {
      pill.textContent = "AI Ready";
      pill.title = "Groq AI connected";
      pill.classList.add("ok");
    } else {
      pill.textContent = "Offline";
      pill.title = "Groq API key not set (offline mode)";
      pill.classList.remove("ok");
    }
  } catch {
    // ignore
  }
}

// ---------------------------------------------------------------------------
// Top Quick-Capture, Voice Agent Loop & TTS Playback
// ---------------------------------------------------------------------------

function updateVoiceModeLabel() {
  const btn = document.getElementById("voice-mode-toggle");
  btn.textContent = state.voiceMode === "auto_ai" ? "Auto-file" : "To text";
}

function stopCurrentSpeech() {
  if (state.currentAudio) {
    try {
      state.currentAudio.pause();
      state.currentAudio = null;
    } catch {
      // ignore
    }
  }
  if ("speechSynthesis" in window) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

function speakLocal(text) {
  return new Promise((resolve) => {
    if (!("speechSynthesis" in window)) {
      resolve();
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const utt = new SpeechSynthesisUtterance(text);
      utt.rate = 1.05;
      utt.onend = () => resolve();
      utt.onerror = () => resolve();
      window.speechSynthesis.speak(utt);
    } catch {
      resolve();
    }
  });
}

async function playAgentSpeech(text, isQuestion = false, forceSpeak = false) {
  if (!text) return;
  const ttsMode = state.settings?.tts_mode || "questions_only";
  if (!forceSpeak) {
    if (ttsMode === "off") return;
    if (ttsMode === "questions_only" && !isQuestion) return;
  }

  stopCurrentSpeech();
  try {
    const resp = await fetch("/api/voice/tts", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    const ctype = resp.headers.get("content-type") || "";
    if (resp.ok && ctype.includes("audio/")) {
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      await new Promise((resolve) => {
        const audio = new Audio(url);
        state.currentAudio = audio;
        const done = () => {
          URL.revokeObjectURL(url);
          if (state.currentAudio === audio) state.currentAudio = null;
          resolve();
        };
        audio.onended = done;
        audio.onerror = done;
        audio.play().catch(done);
      });
      return;
    }
    const data = await resp.json().catch(() => ({}));
    if (data && data.fallback_local) {
      if (forceSpeak && data.reason && String(data.reason).toLowerCase().includes("terms")) {
        toast("Using Windows speech (accept Orpheus terms in Groq Console for AI voice)", "info");
      }
      await speakLocal(text);
    }
  } catch {
    await speakLocal(text);
  }
}

function formatHotkeyTooltip(hotkey) {
  const parts = String(hotkey || "")
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  if (!parts.length) return "Disabled";
  return parts
    .map((p) =>
      p.length === 1 || /^f\d{1,2}$/i.test(p)
        ? p.toUpperCase()
        : p[0].toUpperCase() + p.slice(1).toLowerCase()
    )
    .join("+");
}

function syncVoiceBtnWithGlobalState(gv) {
  const btn = document.getElementById("voice-btn");
  const label = document.getElementById("voice-btn-label");
  const timer = document.getElementById("voice-timer");
  if (!btn || !label || !timer || !gv) return;

  const hkLabel = formatHotkeyTooltip(gv.hotkey);
  btn.title = gv.hotkey
    ? `Global Voice Capture (${hkLabel} anywhere · Alt+V in-app)`
    : "Voice Capture (Alt+V or Ctrl+Space in-app)";

  if (state.recording || state.voiceBusy) return;

  if (gv.phase === "recording") {
    btn.classList.add("recording");
    label.textContent = "Global Rec…";
    timer.classList.remove("hidden");
    timer.textContent = `${Number(gv.elapsed_seconds || 0).toFixed(1)}s`;
  } else {
    btn.classList.remove("recording");
    label.textContent = gv.phase === "processing" ? "Transcribing…" : "Speak";
    timer.classList.add("hidden");
  }
}

function setRecordingUI(active, elapsed = 0, speechDetected = false) {
  state.recording = active;
  const btn = document.getElementById("voice-btn");
  const label = document.getElementById("voice-btn-label");
  const timer = document.getElementById("voice-timer");
  const cancelBtn = document.getElementById("voice-cancel-btn");

  btn.classList.toggle("recording", active);
  cancelBtn.classList.toggle("hidden", !active);
  timer.classList.toggle("hidden", !active);
  label.textContent = active ? (speechDetected ? "Listening…" : "Stop & Send") : "Speak";
  timer.textContent = `${elapsed.toFixed(1)}s`;

  const agentBtn = document.getElementById("agent-voice-btn");
  if (agentBtn) {
    agentBtn.classList.toggle("recording", active);
    const agentLbl = document.getElementById("agent-voice-label");
    if (agentLbl) {
      agentLbl.textContent = active
        ? (speechDetected ? `Hearing speech… (${elapsed.toFixed(1)}s)` : `Listening… (${elapsed.toFixed(1)}s)`)
        : "Tap to Speak";
    }
  }

  if (state.voiceTimerId) {
    clearInterval(state.voiceTimerId);
    state.voiceTimerId = null;
  }
  if (active) {
    const started = performance.now() - elapsed * 1000;
    state.voiceTimerId = setInterval(() => {
      const sec = (performance.now() - started) / 1000;
      timer.textContent = `${sec.toFixed(1)}s`;
      const agentLbl = document.getElementById("agent-voice-label");
      if (agentLbl && state.recording) {
        agentLbl.textContent = `${speechDetected ? "Hearing speech" : "Listening"}… (${sec.toFixed(1)}s)`;
      }
    }, 100);
  }
}

function clearVoiceTimers() {
  if (state.voiceTimerId) {
    clearInterval(state.voiceTimerId);
    state.voiceTimerId = null;
  }
  if (state.voicePollId) {
    clearInterval(state.voicePollId);
    state.voicePollId = null;
  }
}

async function undoAgentMessageById(messageId) {
  const res = await api(`/api/agent/messages/${messageId}/undo`, { method: "POST" });
  if (res.reverted_count > 0) {
    toast(`Undid ${res.reverted_count} action${res.reverted_count === 1 ? "" : "s"}`, "info");
  } else {
    toast("Nothing left to undo", "info");
  }
  await syncTimerState();
  await renderCurrentView();
}

async function handleAgentResponse(res, transcriptPrefix = "") {
  if (res.session_id) {
    state.activeSessionId = res.session_id;
  }
  const msg = res.warning ? `${res.reply} (${res.warning})` : res.reply;
  const fullToast = transcriptPrefix ? `"${transcriptPrefix}" → ${msg}` : msg;
  const toastOpts = res.can_undo && res.message_id
    ? { actionLabel: "Undo", onAction: () => undoAgentMessageById(res.message_id) }
    : {};
  toast(fullToast || "Done!", res.warning ? "error" : "success", toastOpts);

  await syncTimerState();
  if (res.navigate_to && res.navigate_to !== state.view) {
    await switchView(res.navigate_to);
  } else {
    await renderCurrentView();
  }
  await playAgentSpeech(res.reply, Boolean(res.is_question));
}

async function submitCapture() {
  const input = document.getElementById("capture-input");
  const btn = document.getElementById("capture-submit-btn");
  const text = input.value.trim();
  if (!text) return;
  btn.disabled = true;
  btn.textContent = state.captureMode === "auto" ? "Thinking…" : "Saving…";
  try {
    if (state.captureMode === "auto") {
      const res = await api("/api/agent/chat", {
        method: "POST",
        body: { text, session_id: state.activeSessionId, source: "text" },
      });
      input.value = "";
      await handleAgentResponse(res);
    } else {
      const res = await api("/api/capture", {
        method: "POST",
        body: { text, mode: state.captureMode, source: "text" },
      });
      input.value = "";
      const msg = res.warning ? `${res.summary} (${res.warning})` : res.summary;
      toast(msg || "Saved", res.warning ? "info" : "success");
      await syncTimerState();
      await renderCurrentView();
    }
  } catch (err) {
    toast(err.message, "error");
  } finally {
    btn.disabled = false;
    btn.textContent = "Send";
  }
}

async function startVoiceRecording() {
  if (state.recording || state.voiceBusy) return;
  stopCurrentSpeech();
  try {
    await api("/api/voice/start", {
      method: "POST",
      body: {
        auto_silence: state.autoSilence,
        silence_seconds: state.settings?.silence_seconds ?? 1.8,
      },
    });
    setRecordingUI(true, 0, false);
    if (state.voicePollId) clearInterval(state.voicePollId);
    state.voicePollId = setInterval(async () => {
      if (!state.recording || state.voiceBusy) return;
      try {
        const st = await api("/api/voice/status");
        if (st.auto_stopped) {
          await stopAndProcessVoice();
        } else if (st.speech_detected) {
          const lbl = document.getElementById("voice-btn-label");
          if (lbl && state.recording) lbl.textContent = "Hearing…";
        }
      } catch {
        // ignore transient poll errors
      }
    }, 250);
  } catch (err) {
    setRecordingUI(false, 0, false);
    toast(err.message, "error");
  }
}

async function stopAndProcessVoice() {
  if (!state.recording || state.voiceBusy) return;
  state.voiceBusy = true;
  clearVoiceTimers();
  const btn = document.getElementById("voice-btn");
  btn.disabled = true;
  document.getElementById("voice-btn-label").textContent = "Transcribing…";
  const agentLbl = document.getElementById("agent-voice-label");
  if (agentLbl) agentLbl.textContent = "Transcribing & thinking…";

  try {
    const res = await api("/api/voice/stop", {
      method: "POST",
      body: {
        voice_mode: state.voiceMode,
        session_id: state.activeSessionId,
        use_agent: true,
      },
    });
    setRecordingUI(false, 0, false);
    if (res.voice_mode === "auto_ai" && res.agent) {
      await handleAgentResponse(res.agent, res.transcript);
      if (state.continuousVoice) {
        state.voiceBusy = false;
        btn.disabled = false;
        await startVoiceRecording();
        return;
      }
    } else if (res.voice_mode === "auto_ai" && res.capture) {
      toast(`"${res.transcript}" → ${res.capture.summary}`, "success");
      await renderCurrentView();
    } else {
      const input = document.getElementById("capture-input");
      input.value = res.transcript || "";
      input.focus();
      toast("Transcribed to input box", "info");
    }
  } catch (err) {
    setRecordingUI(false, 0, false);
    toast(err.message, "error");
  } finally {
    state.voiceBusy = false;
    btn.disabled = false;
  }
}

async function toggleVoiceRecording() {
  if (!state.recording) {
    await startVoiceRecording();
  } else {
    await stopAndProcessVoice();
  }
}

async function cancelVoiceRecording() {
  state.continuousVoice = false;
  const contCb = document.getElementById("agent-continuous-cb");
  if (contCb) contCb.checked = false;
  clearVoiceTimers();
  if (!state.recording) return;
  try {
    await api("/api/voice/cancel", { method: "POST" });
  } catch {
    // ignore
  }
  setRecordingUI(false, 0, false);
  toast("Voice recording cancelled", "info");
}

// ---------------------------------------------------------------------------
// View 1: Hub (Today Overview)
// ---------------------------------------------------------------------------

function nextTaskStatus(status) {
  if (status === "not_started") return "partially_completed";
  if (status === "partially_completed") return "completed";
  return "not_started";
}

function taskStatusIcon(status) {
  if (status === "completed") return "✓";
  if (status === "partially_completed") return "◐";
  return "○";
}

function taskStatusBadge(t) {
  if (t.status === "partially_completed") {
    return '<span class="badge badge-art">In progress</span>';
  }
  if (t.status === "completed") {
    return '<span class="badge badge-gym">Completed</span>';
  }
  return "";
}

function formatDueBadge(dueDate, done) {
  if (!dueDate) return "";
  if (done) return `<span class="badge">Due ${esc(dueDate)}</span>`;
  const [ty, tm, td] = localTodayStr().split("-").map(Number);
  const [dy, dm, dd] = dueDate.split("-").map(Number);
  if (!dy || !dm || !dd) return `<span class="badge">Due ${esc(dueDate)}</span>`;
  const diffDays = Math.round((new Date(dy, dm - 1, dd) - new Date(ty, tm - 1, td)) / 86400000);
  if (diffDays < 0) {
    return `<span class="badge badge-high">Due ${esc(dueDate)} (${Math.abs(diffDays)}d overdue)</span>`;
  }
  if (diffDays === 0) {
    return `<span class="badge badge-art">Due today</span>`;
  }
  return `<span class="badge">Due ${esc(dueDate)} · ${diffDays}d left</span>`;
}

function taskMetaBadges(t) {
  const studyTxt = t.study_seconds_today > 0
    ? `<span class="badge badge-accent">${esc(formatDurationHuman(t.study_seconds_today))} today</span>`
    : (t.study_seconds_total > 0 ? `<span class="badge">${esc(formatDurationHuman(t.study_seconds_total))} total</span>` : "");
  const dailyBadge = t.is_recurring
    ? `<span class="badge ${t.done_today ? "badge-done-today" : "badge-gym"}">${t.done_today ? "Done today · " : ""}${t.target_days ? `${t.days_completed}/${t.target_days} days` : `${t.days_completed}d done`}${t.daily_streak > 1 ? ` · ${t.daily_streak}d streak` : ""}</span>`
    : "";
  const parentBadge = t.parent_task_title
    ? `<span class="badge badge-parent">${esc(t.parent_task_title)}${t.parent_item_text ? ` · ${esc(t.parent_item_text)}` : ""}</span>`
    : "";
  const pctBadge = t.effective_progress_mode === "percent" && !t.is_today_task
    ? `<span class="badge badge-accent">${Number(t.progress_percent || 0)}%</span>`
    : "";
  const noteBadge = t.note_title
    ? `<span class="badge">Note: ${esc(t.note_title.slice(0, 26))}</span>`
    : "";
  return `
    ${taskStatusBadge(t)}
    ${parentBadge}
    ${dailyBadge}
    ${pctBadge}
    ${noteBadge}
    ${t.checklist_total ? `<span class="badge">${t.checklist_done}/${t.checklist_total} steps</span>` : ""}
    ${t.timeline ? `<span class="badge badge-accent">${esc(t.timeline)}</span>` : ""}
    ${t.frequency ? `<span class="badge badge-gym">${esc(t.frequency)}</span>` : ""}
    ${studyTxt}
    ${t.priority === "high" ? '<span class="badge badge-high">High</span>' : ""}
    ${t.category ? `<span class="badge">${esc(t.category)}</span>` : ""}
    ${formatDueBadge(t.due_date, t.done)}
    ${t.progress_note ? `<span class="text-art">Note: ${esc(t.progress_note)}</span>` : ""}
  `;
}

function inferTaskTimerMinutes(task) {
  if (!task) return null;
  let mins = Number(task.daily_target_minutes || 0);
  if (!mins) {
    const txt = `${task.frequency || ""} ${task.title || ""}`;
    const mHr = txt.match(/(\d+(?:\.\d+)?)[\s-]*(?:hours?|hrs?|hr|h)\b/i);
    const mMin = txt.match(/(\d+(?:\.\d+)?)[\s-]*(?:minutes?|mins?|min|m)\b/i);
    if (mHr) mins = Math.round(Number(mHr[1]) * 60);
    else if (mMin) mins = Math.round(Number(mMin[1]));
    else if (/\bhalf[\s-]+(?:an[\s-]+)?hour\b/i.test(txt)) mins = 30;
    else if (/\b(?:one|an?)[\s-]+hour\b/i.test(txt)) mins = 60;
  }
  return mins >= 5 ? mins : null;
}

function buildDailyRolloverHtml(plan, { compact = false } = {}) {
  const stale = plan?.stale_tasks || [];
  const habits = plan?.available_habits || [];
  if (!stale.length && !habits.length) return "";
  return `
    <div class="card daily-rollover-banner">
      <div class="card-header" style="margin-bottom:8px;">
        <h2 class="card-title">Start Your Day</h2>
        <div style="display:flex;gap:6px;flex-wrap:wrap;">
          ${stale.length ? `<button type="button" class="btn btn-xs btn-primary" data-rollover-move-all="1">Move all to today (${stale.length})</button>` : ""}
          ${habits.length ? `<button type="button" class="btn btn-xs btn-gym" data-rollover-pull-all="1">Pull habits (${habits.length})</button>` : ""}
        </div>
      </div>
      ${
        stale.length
          ? `<div style="margin-bottom:${habits.length ? "10px" : "0"};">
              <div style="font-size:12px;color:var(--muted);margin-bottom:5px;">Carried over from earlier days</div>
              <div class="item-list" style="gap:6px;">
                ${(compact ? stale.slice(0, 4) : stale)
                  .map(
                    (st) => `
                  <div class="rollover-row">
                    <div class="row-main">
                      <span style="font-size:13px;font-weight:600;">${esc(st.title)}</span>
                      <span class="badge" style="margin-left:6px;">Due ${esc(st.due_date)}</span>
                    </div>
                    <div class="row-actions">
                      <button type="button" class="btn btn-xs btn-ghost" data-rollover-move="${st.id}">To today</button>
                      <button type="button" class="btn btn-xs btn-gym" data-rollover-done="${st.id}" title="Mark completed">Done</button>
                    </div>
                  </div>`
                  )
                  .join("")}
              </div>
            </div>`
          : ""
      }
      ${
        habits.length
          ? `<div>
              <div style="font-size:12px;color:var(--muted);margin-bottom:6px;">Add recurring goals to today</div>
              <div class="habit-pull-pills">
                ${(compact ? habits.slice(0, 6) : habits)
                  .map((hb) => {
                    const m = inferTaskTimerMinutes(hb);
                    return `<button type="button" class="mode-pill" data-rollover-pull="${hb.id}">+ ${esc(hb.title)}${m ? ` (${m}m)` : ""}</button>`;
                  })
                  .join("")}
              </div>
            </div>`
          : ""
      }
    </div>
  `;
}

function bindDailyRolloverHandlers(containerEl, plan, onUpdated) {
  containerEl.querySelector("[data-rollover-move-all]")?.addEventListener("click", async () => {
    const ids = (plan?.stale_tasks || []).map((t) => t.id);
    if (!ids.length) return;
    await api("/api/tasks/rollover", { method: "POST", body: { move_to_today_ids: ids } });
    toast(`Moved ${ids.length} task${ids.length === 1 ? "" : "s"} to today`, "success");
    await onUpdated();
  });
  containerEl.querySelector("[data-rollover-pull-all]")?.addEventListener("click", async () => {
    const ids = (plan?.available_habits || []).map((t) => t.id);
    if (!ids.length) return;
    await api("/api/tasks/rollover", { method: "POST", body: { pull_habit_ids: ids } });
    toast(`Added ${ids.length} habit${ids.length === 1 ? "" : "s"} to today`, "success");
    await onUpdated();
  });
  containerEl.querySelectorAll("[data-rollover-move]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api("/api/tasks/rollover", { method: "POST", body: { move_to_today_ids: [Number(btn.dataset.rolloverMove)] } });
      toast("Moved to Today", "success");
      await onUpdated();
    });
  });
  containerEl.querySelectorAll("[data-rollover-done]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api("/api/tasks/rollover", { method: "POST", body: { complete_ids: [Number(btn.dataset.rolloverDone)] } });
      toast("Marked completed", "success");
      await onUpdated();
    });
  });
  containerEl.querySelectorAll("[data-rollover-pull]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api("/api/tasks/rollover", { method: "POST", body: { pull_habit_ids: [Number(btn.dataset.rolloverPull)] } });
      toast("Added to Today", "success");
      await onUpdated();
    });
  });
}

async function startTimerForTask(task) {
  if (!task) return;
  const mins = inferTaskTimerMinutes(task) || state.timerDraft.focusMins || 25;
  state.timerDraft.notes = "";

  const res = await api("/api/timer/control", {
    method: "POST",
    body: {
      action: "start",
      mode: "countdown",
      duration_minutes: mins,
      break_minutes: state.timerDraft.breakMins || 5,
      subject: task.category || "Study",
      topic: task.title,
      task_id: task.id,
      note_id: task.note_id ? Number(task.note_id) : null,
    },
  });
  setTimerState(res.state);
  if (res.stats) {
    state.studyLoggedTodaySeconds = Number(res.stats.today_logged_seconds ?? res.stats.today_seconds ?? 0);
    state.studyTodaySessionsCount = Number(res.stats.today_sessions_count || 0);
  }
  const extra = res.logged_session
    ? ` (saved prior ${res.logged_session.duration_minutes}m session)`
    : "";
  toast(`Started ${mins}m focus timer for "${task.title}"${extra}`, "success");
  await switchView("timer");
}

function hobbyCategoryBadgeClass(cat) {
  const key = String(cat || "").trim().toLowerCase();
  if (key === "art") return "badge-art";
  if (key === "gaming") return "badge-game";
  return "badge-accent";
}

async function renderHub() {
  const data = await api("/api/dashboard");
  state.dashboard = data;
  if (data.timer) setTimerState(data.timer);
  state.studyLoggedTodaySeconds = Number(data.study?.today_logged_seconds ?? data.study?.today_seconds ?? 0);
  state.studyTodaySessionsCount = Number(data.study?.today_sessions_count || 0);
  document.getElementById("sidebar-today").textContent = formatTodayLabel(data.today);

  const el = document.getElementById("view-hub");
  const dailyPlan = data.daily_plan || { stale_tasks: [], available_habits: [] };
  const showHubRollover =
    (dailyPlan.stale_tasks || []).length > 0 ||
    (data.daily_tasks.length === 0 && (dailyPlan.available_habits || []).length > 0);
  const hubRolloverHtml = showHubRollover ? buildDailyRolloverHtml(dailyPlan, { compact: true }) : "";

  const taskHtml = data.daily_tasks.length
    ? data.daily_tasks
        .map((t) => {
          const isFocusing = Boolean(
            state.timerState?.active &&
            state.timerState?.phase === "focus" &&
            Number(state.timerState?.task_id) === Number(t.id)
          );
          const mins = inferTaskTimerMinutes(t);
          const timerBtn = isFocusing
            ? `<button type="button" class="btn btn-xs btn-focusing" data-jump-active-timer="1" title="Open Focus Timer">Focusing</button>`
            : `<button type="button" class="btn btn-xs btn-ghost" data-hub-study="${t.id}" title="Start Focus Timer">${mins ? `${mins}m` : "Focus"}</button>`;
          return `
      <div class="list-row">
        <button type="button" class="status-btn ${esc(t.status)}" data-hub-cycle="${t.id}" data-cur="${esc(t.status)}" title="Cycle status">${taskStatusIcon(t.status)}</button>
        <div class="row-main">
          <div class="row-title">${esc(t.title)}</div>
          <div class="row-meta">${taskMetaBadges(t)}</div>
        </div>
        <div class="row-actions">${timerBtn}</div>
      </div>`;
        })
        .join("")
    : `<div class="empty-state">All caught up on today's tasks.</div>`;

  const wantHtml = data.want_to_do.length
    ? data.want_to_do
        .map(
          (w) => `
      <div class="list-row">
        <div class="row-main">
          <div class="row-title">${esc(w.title)}</div>
          ${w.category ? `<div class="row-meta"><span>${esc(w.category)}</span></div>` : ""}
        </div>
        <button class="btn btn-xs btn-ghost" data-hub-promote="${w.id}" title="Move to Active Tasks">To tasks</button>
      </div>`
        )
        .join("")
    : `<div class="empty-state">No someday items yet.</div>`;

  const notesHtml = data.recent_notes.length
    ? data.recent_notes
        .map(
          (n) => `
      <div class="note-list-item" data-jump-note="${n.id}">
        <div class="note-item-title-row">
          <span class="note-item-title-text">${esc(n.title)}</span>
          ${n.pinned ? `<span class="badge">Pinned</span>` : ""}
        </div>
        <div class="note-item-meta">
          ${n.folder ? `<span>${esc(n.folder)}</span>` : ""}
          <span>${esc(n.summary || stripMarkdownPreview(n.content, 80))}</span>
        </div>
      </div>`
        )
        .join("")
    : `<div class="empty-state">No notes saved yet.</div>`;

  const activeHobbies = data.active_hobbies || [];
  const hobbyHtml = `
    <div class="item-list">
      ${activeHobbies
        .map(
          (h) => `
        <div class="list-row" data-jump-hobby-cat="${esc(h.category)}" style="cursor:pointer">
          <span class="badge ${hobbyCategoryBadgeClass(h.category)}">${esc(h.category)}</span>
          <div class="row-main">
            <div class="row-title">${esc(h.title)}${h.meta ? ` <span class="badge">${esc(h.meta)}</span>` : ""}</div>
            ${h.notes ? `<div class="row-meta">${esc(h.notes.slice(0, 80))}</div>` : ""}
          </div>
        </div>`
        )
        .join("")}
      ${!activeHobbies.length ? '<div class="empty-state">No active hobbies right now.</div>' : ""}
    </div>`;

  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Today</h1>
        <p class="view-sub">${esc(formatTodayLabel(data.today))} · Daily overview and active focus</p>
      </div>
      <div style="display:flex; gap:8px; flex-wrap:wrap;">
        <button id="hub-gym-toggle" class="btn btn-gym ${data.gym.today_active ? "active" : ""}">
          ${data.gym.today_active ? "✓ Gym logged" : "Mark Gym today"}
        </button>
        <button id="hub-art-toggle" class="btn btn-art ${data.art.today_active ? "active" : ""}">
          ${data.art.today_active ? "✓ Art logged" : "Mark Art today"}
        </button>
      </div>
    </div>

    <div class="stat-strip">
      <div class="stat-card" data-jump-view="tasks" style="cursor:pointer">
        <span class="stat-label">Active Tasks</span>
        <span class="stat-value">${data.daily_open_count} open <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${data.daily_done_today_count} done)</span></span>
      </div>
      <div class="stat-card" data-jump-view="timer" style="cursor:pointer" title="Open Focus Timer (Alt+4)">
        <span class="stat-label">Study Today</span>
        <span id="hub-study-today-val" class="stat-value text-accent">${esc(formatDurationHuman(data.study?.today_seconds || 0))} <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${data.study?.week_hours || 0}h / 7d)</span></span>
      </div>
      <div class="stat-card" data-jump-view="gym" style="cursor:pointer">
        <span class="stat-label">Gym This Month</span>
        <span class="stat-value text-gym">${data.gym.month_count} days <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${data.gym.streak}d streak)</span></span>
      </div>
      <div class="stat-card" data-jump-view="hobbies" style="cursor:pointer">
        <span class="stat-label">Active Hobbies</span>
        <span class="stat-value text-art">${activeHobbies.length} active <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${data.art.month_count}d art)</span></span>
      </div>
    </div>

    ${hubRolloverHtml}

    <div class="grid-2">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Active Tasks</h2>
          <button class="btn btn-xs btn-ghost" data-jump-view="tasks">Open all</button>
        </div>
        <div class="item-list">${taskHtml}</div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Someday</h2>
          <button class="btn btn-xs btn-ghost" data-jump-view="tasks">Open all</button>
        </div>
        <div class="item-list">${wantHtml}</div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Recent Notes</h2>
          <button class="btn btn-xs btn-ghost" data-jump-view="notes">Open notes</button>
        </div>
        <div class="item-list">${notesHtml}</div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Active Hobbies</h2>
          <button class="btn btn-xs btn-ghost" data-jump-view="hobbies">Open all</button>
        </div>
        ${hobbyHtml}
      </div>
    </div>
  `;

  el.querySelector("#hub-gym-toggle").addEventListener("click", async () => {
    await api("/api/activity-days", { method: "POST", body: { domain: "gym" } });
    await renderHub();
  });
  el.querySelector("#hub-art-toggle").addEventListener("click", async () => {
    await api("/api/activity-days", { method: "POST", body: { domain: "art" } });
    await renderHub();
  });
  el.querySelectorAll("[data-hub-cycle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = nextTaskStatus(btn.dataset.cur);
      const res = await api(`/api/tasks/${btn.dataset.hubCycle}`, { method: "PATCH", body: { status: next } });
      for (const pu of res.item?.parent_updates || []) {
        const sfx = pu.target_days ? ` (${pu.days_completed}/${pu.target_days} days)` : "";
        toast(`Updated goal: ${pu.parent_title}${sfx}`, "success");
      }
      await renderHub();
    });
  });
  updateTimerDomInPlace();
  if (showHubRollover) {
    bindDailyRolloverHandlers(el, dailyPlan, renderHub);
  }
  el.querySelectorAll("[data-hub-study]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const taskObj = data.daily_tasks.find((x) => Number(x.id) === Number(btn.dataset.hubStudy));
      await startTimerForTask(taskObj);
    });
  });
  el.querySelectorAll("[data-jump-active-timer]").forEach((btn) => {
    btn.addEventListener("click", () => switchView("timer"));
  });
  el.querySelectorAll("[data-hub-promote]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/tasks/${btn.dataset.hubPromote}`, { method: "PATCH", body: { list_type: "daily" } });
      toast("Moved to Active Tasks", "success");
      await renderHub();
    });
  });
  el.querySelectorAll("[data-jump-view]").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.jumpView));
  });
  el.querySelectorAll("[data-jump-hobby-cat]").forEach((row) => {
    row.addEventListener("click", () => {
      state.hobbyCategory = row.dataset.jumpHobbyCat || "all";
      switchView("hobbies");
    });
  });
  el.querySelectorAll("[data-jump-note]").forEach((card) => {
    card.addEventListener("click", () => {
      state.notesFolder = "all";
      state.notesTag = "";
      state.notesQuery = "";
      state.noteDraft = null;
      state.activeNoteId = Number(card.dataset.jumpNote);
      state.noteEditorMode = "write";
      state.notePanelDetails = false;
      state.notePanelFormat = false;
      state.notePanelAi = false;
      switchView("notes");
    });
  });
}

// ---------------------------------------------------------------------------
// View 2: Tasks & Want to Do
// ---------------------------------------------------------------------------

async function renderTasks() {
  const [{ items }, timerData, dailyPlan] = await Promise.all([
    api("/api/tasks"),
    api("/api/timer"),
    api("/api/tasks/daily-plan"),
  ]);
  state.tasks = items;
  if (timerData?.state) setTimerState(timerData.state);
  const stats = timerData?.stats || {};
  state.studyLoggedTodaySeconds = Number(stats.today_logged_seconds ?? stats.today_seconds ?? 0);
  state.studyTodaySessionsCount = Number(stats.today_sessions_count || 0);
  ensureTimerTicker();

  const notifyParentRollup = (taskItem) => {
    for (const pu of taskItem?.parent_updates || []) {
      const sfx = pu.target_days
        ? ` (${pu.days_completed}/${pu.target_days} days)`
        : (pu.done_today ? ` (Done Today)` : "");
      toast(`Updated goal: ${pu.parent_title}${sfx}`, "success");
    }
  };

  const filterMatches = (t) =>
    state.taskFilter === "all" ? true : t.status === state.taskFilter;

  const allDaily = items.filter((t) => t.list_type === "daily");
  const allTodayAll = allDaily.filter((t) => t.is_today_task);
  const allGoalsAll = allDaily.filter((t) => !t.is_today_task);
  const parentCandidates = allGoalsAll.filter((t) => !t.done && t.parent_task_id == null);

  const todayTasks = allTodayAll.filter(filterMatches);
  const goalTasks = allGoalsAll.filter(filterMatches);
  const want = items.filter((t) => t.list_type === "want_to_do" && filterMatches(t));

  const todayDoneCnt = allTodayAll.filter((t) => t.done).length;
  const activeTabItems = state.taskTab === "today" ? allTodayAll : allGoalsAll;
  const counts = {
    all: activeTabItems.length,
    not_started: activeTabItems.filter((t) => t.status === "not_started").length,
    partially_completed: activeTabItems.filter((t) => t.status === "partially_completed").length,
    completed: activeTabItems.filter((t) => t.status === "completed").length,
  };

  const renderTaskRow = (t, { isWant = false, isToday = false, isGoal = false } = {}) => {
    const mode = t.effective_progress_mode || "percent";
    const stepPct = t.checklist_total ? Math.round((t.checklist_done / t.checklist_total) * 100) : 0;
    const daysPct = t.target_days > 0
      ? Math.min(100, Math.round((t.days_completed / t.target_days) * 100))
      : null;

    const parentSelectHtml = isToday && parentCandidates.length
      ? `<select class="parent-link-select" data-link-parent="${t.id}" title="Link to general task">
          <option value="">Independent task</option>
          ${parentCandidates
            .filter((p) => p.id !== t.id)
            .map(
              (p) =>
                `<option value="${p.id}" ${Number(t.parent_task_id) === Number(p.id) ? "selected" : ""}>${esc(p.title.slice(0, 34))}</option>`
            )
            .join("")}
        </select>`
      : "";

    const addTodayChildBtn = isGoal && !t.done
      ? `<button type="button" class="btn btn-xs btn-ghost" data-add-child="${t.id}" title="Add a to-do under this goal for today">+ Today</button>`
      : "";

    const isFocusingThis = Boolean(
      state.timerState?.active &&
      state.timerState?.phase === "focus" &&
      Number(state.timerState?.task_id) === Number(t.id)
    );
    const inferredMins = inferTaskTimerMinutes(t);
    const studyBtn = !isWant && !t.done
      ? (isFocusingThis
          ? `<button type="button" class="btn btn-xs btn-focusing" data-jump-active-timer="1" title="Open Focus Timer">Focusing</button>`
          : `<button type="button" class="btn btn-xs btn-ghost" data-study-task="${t.id}" title="Start Focus Timer linked to this task">${inferredMins ? `${inferredMins}m` : "Focus"}</button>`)
      : "";

    const hasLinkedNote = Boolean(t.note_id);
    const noteDrawerOpen = Boolean(state.expandedTaskNotes[t.id]);
    const noteToggleBtn = `<button type="button" class="btn btn-xs ${hasLinkedNote ? "btn-primary" : "btn-ghost"}" data-toggle-task-note="${t.id}" title="${hasLinkedNote ? `Connected note: ${esc(t.note_title)}` : "Record notes connected to this task"}">${hasLinkedNote ? "Note ✓" : "Note"}</button>`;

    const modeSwitcherHtml = isGoal
      ? `<div class="mode-mini-switch">
          <button type="button" class="mode-mini-btn ${mode === "percent" ? "active" : ""}" data-set-mode="${t.id}" data-mode="percent" title="Progress bar & log">Bar</button>
          <button type="button" class="mode-mini-btn ${mode === "days" ? "active" : ""}" data-set-mode="${t.id}" data-mode="days" title="Daily checkboxes">Days</button>
          <button type="button" class="mode-mini-btn ${mode === "checklist" ? "active" : ""}" data-set-mode="${t.id}" data-mode="checklist" title="Step checklist">Steps</button>
        </div>`
      : "";

    let trackingBodyHtml = "";
    if (isGoal || (!isWant && mode === "days")) {
      if (mode === "days") {
        const slots = t.day_slots || [];
        trackingBodyHtml = `
          ${daysPct !== null ? `<div class="progress-bar" title="${t.days_completed}/${t.target_days} days"><div class="progress-fill" style="width:${daysPct}%;background:var(--gym);"></div></div>` : ""}
          <div class="day-checks-grid">
            ${slots
              .map(
                (slot) => `
              <label class="day-check-pill ${slot.done ? "done" : ""} ${slot.is_today ? "is-today" : ""}" title="${esc(slot.date)}">
                <input type="checkbox" class="checkbox" data-day-slot-task="${t.id}" data-day-date="${esc(slot.date)}" ${slot.done ? "checked" : ""} />
                <span>D${slot.day_num} · ${esc(slot.label)}</span>
              </label>`
              )
              .join("")}
          </div>
          ${
            t.daily_target_minutes > 0
              ? `<div style="font-size:11.5px;color:var(--muted);margin-top:5px;">Daily study target: <strong style="color:var(--text);">${esc(formatDurationHuman(t.study_seconds_today))}</strong> / ${t.daily_target_minutes}m today</div>`
              : ""
          }`;
      } else if (mode === "percent") {
        const pctVal = Number(t.progress_percent || 0);
        const logs = (t.progress_logs || []).slice(0, 4);
        trackingBodyHtml = `
          <div class="progress-control-box">
            <div class="progress-slider-row">
              <strong class="text-accent" style="min-width:38px;">${pctVal}%</strong>
              <div class="progress-bar" style="flex:1;margin:0;min-width:120px;"><div class="progress-fill" style="width:${pctVal}%;"></div></div>
              <button type="button" class="btn btn-xs btn-ghost" data-prog-delta="${t.id}" data-delta="10">+10%</button>
              <button type="button" class="btn btn-xs btn-ghost" data-prog-delta="${t.id}" data-delta="25">+25%</button>
            </div>
            <div class="progress-slider-row">
              <input type="range" min="0" max="100" step="5" value="${pctVal}" class="progress-slider" data-prog-slider="${t.id}" />
            </div>
            <form class="inline-form" data-prog-form="${t.id}" style="margin:0;">
              <input class="input grow" name="prog_note" type="text" placeholder="Record improvement or milestone on this task…" />
              <input class="input" name="prog_pct" type="number" min="0" max="100" value="${pctVal}" style="width:70px;" title="Percent (0-100)" />
              <button type="submit" class="btn btn-xs btn-primary">Log Progress</button>
            </form>
            ${
              logs.length
                ? `<div class="progress-log-list">
                    ${logs
                      .map(
                        (lg) =>
                          `<div><span class="badge">${lg.progress_percent}%</span> <span>${esc((lg.created_at || "").slice(0, 10))}</span>${lg.note ? ` — <span style="color:var(--text);">${esc(lg.note)}</span>` : ""}</div>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
          </div>`;
      }
    }

    if (mode === "checklist" || (!isGoal && t.checklist_total > 0)) {
      trackingBodyHtml += `
        ${t.checklist_total ? `<div class="progress-bar"><div class="progress-fill" style="width:${stepPct}%"></div></div>` : ""}
        <div class="checklist-box">
          ${(t.checklist_items || [])
            .map(
              (sub) => `
            <div class="sub-item-row ${sub.done ? "done" : ""}">
              <input type="checkbox" class="checkbox" data-sub-toggle="${t.id}" data-sub-id="${sub.id}" ${sub.done ? "checked" : ""} />
              <span style="flex:1">${esc(sub.text)}</span>
              <button type="button" class="btn btn-xs btn-ghost" data-sub-del="${t.id}" data-sub-id="${sub.id}" title="Remove step">✕</button>
            </div>`
            )
            .join("")}
          <form class="sub-add-form" data-sub-add-form="${t.id}">
            <input class="input" type="text" placeholder="+ Add checklist step…" />
            <button type="submit" class="btn btn-xs btn-ghost">Add</button>
          </form>
        </div>`;
    }

    const noteDrawerHtml = noteDrawerOpen || hasLinkedNote
      ? `<div class="task-note-drawer" ${noteDrawerOpen ? "" : 'style="padding:7px 10px;"'}>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span style="font-size:12px;">
              ${
                hasLinkedNote
                  ? `<strong>Connected note:</strong> ${esc(t.note_title)}${t.note_preview ? ` <span style="color:var(--muted);">— ${esc(t.note_preview)}</span>` : ""}`
                  : `<span style="color:var(--muted);">No connected note yet — saving below creates one in Notes.</span>`
              }
            </span>
            <button type="button" class="btn btn-xs btn-ghost" data-open-task-note="${t.id}">Open in Notes</button>
          </div>
          ${
            noteDrawerOpen
              ? `<form class="inline-form" data-task-note-form="${t.id}" style="margin:0;">
                  <input class="input grow" name="task_note_text" type="text" placeholder="Write a quick note for this task…" required />
                  <button type="submit" class="btn btn-xs btn-primary">Save Note</button>
                </form>`
              : ""
          }
        </div>`
      : "";

    return `
    <div class="task-card ${esc(t.status)}">
      <div style="display:flex;align-items:flex-start;gap:10px;">
        <button type="button" class="status-btn ${esc(t.status)}" data-task-cycle="${t.id}" data-cur="${esc(t.status)}" title="Cycle status">
          ${taskStatusIcon(t.status)}
        </button>
        <div class="row-main">
          <div class="row-title">${esc(t.title)}</div>
          <div class="row-meta">${taskMetaBadges(t)}</div>
          ${modeSwitcherHtml}
          ${trackingBodyHtml}
          ${noteDrawerHtml}
        </div>
        <div class="row-actions" style="flex-wrap:wrap;justify-content:flex-end;">
          ${noteToggleBtn}
          ${studyBtn}
          ${addTodayChildBtn}
          ${parentSelectHtml}
          ${
            isWant
              ? `<button class="btn btn-xs btn-ghost" data-move-list="${t.id}" data-target="daily" title="Move to Tasks">To tasks</button>`
              : `<button class="btn btn-xs btn-ghost" data-move-list="${t.id}" data-target="want_to_do" title="Move to Someday">To someday</button>`
          }
          <button class="btn btn-xs btn-danger" data-del-task="${t.id}" title="Delete">✕</button>
        </div>
      </div>
    </div>`;
  };

  const tabs = [
    { key: "all", label: "All" },
    { key: "not_started", label: "Not Started" },
    { key: "partially_completed", label: "In Progress" },
    { key: "completed", label: "Completed" },
  ];

  const isTodayTab = state.taskTab === "today";
  const el = document.getElementById("view-tasks");
  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Tasks</h1>
        <p class="view-sub">Tasks for Today and Tasks in General, with daily check-ins, progress bars, and connected notes</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="tasks-auto-link-btn" type="button" class="btn btn-ghost btn-sm" title="Scan Today's tasks and connect them to matching General tasks">
          Auto-link Today's tasks
        </button>
      </div>
    </div>

    <div class="stat-strip">
      <div class="stat-card">
        <span class="stat-label">Tasks for Today</span>
        <span class="stat-value">${todayDoneCnt} / ${allTodayAll.length} <span class="text-muted" style="font-size:12.5px;font-weight:500;">done</span></span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Tasks in General</span>
        <span class="stat-value text-gym">${allGoalsAll.filter((t) => !t.done).length} <span class="text-muted" style="font-size:12.5px;font-weight:500;">active (${allGoalsAll.length} total)</span></span>
      </div>
      <div class="stat-card" id="tasks-study-card" style="cursor:pointer" title="Open Focus Timer (Alt+4)">
        <span class="stat-label">Studied Today</span>
        <span id="tasks-study-today-val" class="stat-value text-accent">${esc(formatDurationHuman(stats.today_seconds || 0))} <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${stats.today_sessions_count || 0} sessions)</span></span>
      </div>
    </div>

    <div class="task-primary-tabs">
      <button type="button" class="task-primary-tab ${isTodayTab ? "active" : ""}" data-task-tab="today">
        Tasks for Today <span class="badge badge-accent">${allTodayAll.length}</span>
      </button>
      <button type="button" class="task-primary-tab ${!isTodayTab ? "active" : ""}" data-task-tab="general">
        Tasks in General <span class="badge badge-gym">${allGoalsAll.length}</span>
      </button>
    </div>

    <div class="tab-bar">
      ${tabs
        .map(
          (tab) => `
        <button class="tab-btn ${state.taskFilter === tab.key ? "active" : ""}" data-task-filter="${tab.key}">
          ${tab.label} (${counts[tab.key]})
        </button>`
        )
        .join("")}
    </div>

    <div class="tasks-sections-wrap">
      ${
        isTodayTab
          ? `
            ${buildDailyRolloverHtml(dailyPlan)}
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Tasks for Today <span class="badge badge-accent">${todayTasks.filter((x) => !x.done).length} open</span></h2>
              </div>
              <form id="form-today-task" class="inline-form">
                <input id="today-title" class="input grow" type="text" placeholder="Today's task… e.g. LeetCode today (30m) — auto-links to general tasks" required />
                ${
                  parentCandidates.length
                    ? `<select id="today-parent-select">
                        <option value="">Auto-detect general task</option>
                        ${parentCandidates.map((p) => `<option value="${p.id}">${esc(p.title)}</option>`).join("")}
                      </select>`
                    : ""
                }
                <button type="submit" class="btn btn-primary btn-sm">+ Add for Today</button>
              </form>
              <div class="item-list">
                ${todayTasks.length ? todayTasks.map((t) => renderTaskRow(t, { isToday: true })).join("") : '<div class="empty-state">No tasks for today yet — add one above, or click + Today inside Tasks in General.</div>'}
              </div>
            </div>
          `
          : `
            <div class="card">
              <div class="card-header">
                <h2 class="card-title">Tasks in General <span class="badge badge-gym">${goalTasks.filter((x) => !x.done).length} active</span></h2>
              </div>
              <form id="form-general-task" class="inline-form">
                <input id="daily-title" class="input grow" type="text" placeholder="General task… e.g. 'Graduation Project Surveys' or 'LeetCode 1h daily for 10 days'" required />
                <select id="gen-mode" title="Progress style" style="width:155px;">
                  <option value="auto">Auto progress style</option>
                  <option value="percent">Progress bar</option>
                  <option value="days">Daily checkboxes</option>
                  <option value="checklist">Step checklist</option>
                </select>
                <input id="daily-timeline" class="input" type="text" placeholder="Timeline (e.g. Next 10 days)" style="width:155px" />
                <input id="daily-frequency" class="input" type="text" placeholder="Daily target / notes" style="width:145px" />
                <input id="daily-steps" class="input grow" type="text" placeholder="Steps (comma-separated, if checklist)" />
                <select id="daily-priority">
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                </select>
                <input id="daily-due" class="input" type="date" title="Due date" />
                <button type="submit" class="btn btn-primary btn-sm">+ Add General Task</button>
              </form>
              <div class="item-list">
                ${goalTasks.length ? goalTasks.map((t) => renderTaskRow(t, { isGoal: true })).join("") : '<div class="empty-state">No general tasks or ongoing projects yet.</div>'}
              </div>
            </div>

            <details class="card someday-details">
              <summary>Someday / Want to Do (${want.filter((x) => !x.done).length} open · ${want.length} total)</summary>
              <div style="margin-top:10px;display:flex;flex-direction:column;gap:10px;">
                <form id="form-want-task" class="inline-form">
                  <input id="want-title" class="input grow" type="text" placeholder="Thing you want to do someday…" required />
                  <input id="want-cat" class="input" type="text" placeholder="Tag" style="width:100px" />
                  <button type="submit" class="btn btn-primary btn-sm">Add</button>
                </form>
                <div class="item-list">
                  ${want.length ? want.map((t) => renderTaskRow(t, { isWant: true })).join("") : '<div class="empty-state">No someday items yet.</div>'}
                </div>
              </div>
            </details>
          `
      }
    </div>
  `;

  updateTimerDomInPlace();

  el.querySelector("#tasks-study-card")?.addEventListener("click", () => switchView("timer"));

  el.querySelectorAll("[data-task-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.taskTab = btn.dataset.taskTab;
      await renderTasks();
    });
  });

  el.querySelector("#tasks-auto-link-btn")?.addEventListener("click", async () => {
    const res = await api("/api/tasks/auto-link", { method: "POST" });
    if (res.count > 0) {
      toast(`Linked ${res.count} Today task${res.count === 1 ? "" : "s"} to general tasks`, "success");
    } else if (res.ambiguous?.length) {
      toast(`${res.ambiguous.length} task(s) had unsure matches — link via dropdown or ask Agent.`, "info");
    } else {
      toast("All Today tasks are already organized.", "info");
    }
    await renderTasks();
  });

  el.querySelectorAll("[data-task-filter]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.taskFilter = btn.dataset.taskFilter;
      await renderTasks();
    });
  });

  el.querySelector("#form-today-task")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = el.querySelector("#today-title").value.trim();
    if (!title) return;
    const selEl = el.querySelector("#today-parent-select");
    const pid = selEl && selEl.value ? Number(selEl.value) : null;
    const today = localTodayStr();
    const res = await api("/api/tasks", {
      method: "POST",
      body: {
        title,
        list_type: "daily",
        start_date: today,
        due_date: today,
        timeline: "Today",
        parent_task_id: pid,
      },
    });
    const created = res.item;
    if (created?.parent_task_title) {
      toast(`Linked "${created.title}" under "${created.parent_task_title}"`, "success");
    } else if (created?.possible_parents?.length) {
      toast(`Possible general task match: "${created.possible_parents[0].title}" — link via dropdown if related.`, "info");
    }
    await renderTasks();
  });

  el.querySelector("#form-general-task")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = el.querySelector("#daily-title").value.trim();
    if (!title) return;
    const pMode = el.querySelector("#gen-mode")?.value || "auto";
    const rawSteps = el.querySelector("#daily-steps").value;
    const checklistItems = rawSteps
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    await api("/api/tasks", {
      method: "POST",
      body: {
        title,
        list_type: "daily",
        progress_mode: pMode,
        is_recurring: pMode === "days" ? true : null,
        priority: el.querySelector("#daily-priority").value,
        due_date: el.querySelector("#daily-due").value || null,
        timeline: el.querySelector("#daily-timeline").value.trim(),
        frequency: el.querySelector("#daily-frequency").value.trim(),
        checklist_items: checklistItems,
        auto_link_parent: false,
      },
    });
    await renderTasks();
  });

  el.querySelector("#form-want-task")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = el.querySelector("#want-title").value.trim();
    if (!title) return;
    await api("/api/tasks", {
      method: "POST",
      body: {
        title,
        list_type: "want_to_do",
        category: el.querySelector("#want-cat")?.value.trim() || "",
      },
    });
    await renderTasks();
  });

  el.querySelectorAll("[data-set-mode]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/tasks/${btn.dataset.setMode}`, {
        method: "PATCH",
        body: { progress_mode: btn.dataset.mode },
      });
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-day-slot-task]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      await api(`/api/tasks/${cb.dataset.daySlotTask}/done-today`, {
        method: "POST",
        body: { date: cb.dataset.dayDate, done: cb.checked },
      });
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-prog-delta]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/tasks/${btn.dataset.progDelta}/progress`, {
        method: "POST",
        body: { delta_percent: Number(btn.dataset.delta || 10), note: "" },
      });
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-prog-slider]").forEach((slider) => {
    slider.addEventListener("change", async () => {
      await api(`/api/tasks/${slider.dataset.progSlider}/progress`, {
        method: "POST",
        body: { progress_percent: Number(slider.value || 0), note: "" },
      });
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-prog-form]").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const tid = form.dataset.progForm;
      const note = form.querySelector("[name=prog_note]").value.trim();
      const pctInput = form.querySelector("[name=prog_pct]").value;
      const res = await api(`/api/tasks/${tid}/progress`, {
        method: "POST",
        body: {
          progress_percent: pctInput !== "" ? Number(pctInput) : null,
          note,
        },
      });
      notifyParentRollup(res.item);
      toast(`Logged ${res.item.progress_percent}% progress`, "success");
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-toggle-task-note]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const tid = btn.dataset.toggleTaskNote;
      state.expandedTaskNotes[tid] = !state.expandedTaskNotes[tid];
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-open-task-note]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const res = await api(`/api/tasks/${btn.dataset.openTaskNote}/open-note`, { method: "POST" });
      if (res?.note) {
        state.notesFolder = "all";
        state.notesTag = "";
        state.notesQuery = "";
        state.noteDraft = null;
        state.activeNoteId = res.note.id;
        state.noteEditorMode = "write";
        state.notePanelDetails = false;
        state.notePanelFormat = false;
        state.notePanelAi = false;
        await switchView("notes");
      }
    });
  });

  el.querySelectorAll("[data-task-note-form]").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const tid = form.dataset.taskNoteForm;
      const inp = form.querySelector("[name=task_note_text]");
      const text = inp.value.trim();
      if (!text) return;
      await api(`/api/tasks/${tid}/notes`, { method: "POST", body: { text } });
      toast("Saved note connected to task!", "success");
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-link-parent]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      const pid = sel.value ? Number(sel.value) : 0;
      const res = await api(`/api/tasks/${sel.dataset.linkParent}`, {
        method: "PATCH",
        body: { parent_task_id: pid },
      });
      notifyParentRollup(res.item);
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-study-task]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const taskObj = items.find((x) => Number(x.id) === Number(btn.dataset.studyTask));
      await startTimerForTask(taskObj);
    });
  });

  el.querySelectorAll("[data-jump-active-timer]").forEach((btn) => {
    btn.addEventListener("click", () => switchView("timer"));
  });

  if (isTodayTab) {
    bindDailyRolloverHandlers(el, dailyPlan, renderTasks);
  }

  el.querySelectorAll("[data-add-child]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const parentObj = items.find((x) => Number(x.id) === Number(btn.dataset.addChild));
      if (!parentObj) return;
      const today = localTodayStr();
      await api("/api/tasks", {
        method: "POST",
        body: {
          title: `${parentObj.title} (Today)`,
          list_type: "daily",
          category: parentObj.category || "",
          start_date: today,
          due_date: today,
          timeline: "Today",
          parent_task_id: parentObj.id,
        },
      });
      toast(`Added to Tasks for Today under "${parentObj.title}"`, "success");
      state.taskTab = "today";
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-task-cycle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = nextTaskStatus(btn.dataset.cur);
      const res = await api(`/api/tasks/${btn.dataset.taskCycle}`, { method: "PATCH", body: { status: next } });
      notifyParentRollup(res.item);
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-sub-toggle]").forEach((cb) => {
    cb.addEventListener("change", async () => {
      const res = await api(`/api/tasks/${cb.dataset.subToggle}/items/${cb.dataset.subId}`, {
        method: "PATCH",
        body: { done: cb.checked },
      });
      notifyParentRollup(res.item);
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-sub-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/tasks/${btn.dataset.subDel}/items/${btn.dataset.subId}`, {
        method: "DELETE",
      });
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-sub-add-form]").forEach((form) => {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const input = form.querySelector("input");
      const text = input.value.trim();
      if (!text) return;
      await api(`/api/tasks/${form.dataset.subAddForm}/items`, {
        method: "POST",
        body: { text },
      });
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-move-list]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/tasks/${btn.dataset.moveList}`, {
        method: "PATCH",
        body: { list_type: btn.dataset.target },
      });
      await renderTasks();
    });
  });

  el.querySelectorAll("[data-del-task]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/tasks/${btn.dataset.delTask}`, { method: "DELETE" });
      await renderTasks();
    });
  });
}

// ---------------------------------------------------------------------------
// View 3: Structured Markdown Notes, Folders & AI Note Organizer
// ---------------------------------------------------------------------------

const FOLDER_ICONS = {
  Lectures: "🎓",
  Projects: "🚀",
  Study: "📖",
  Personal: "🏠",
  Ideas: "💡",
};

const NOTE_TEMPLATES = {
  lecture: {
    folder: "Lectures",
    tags: "lecture, study",
    content: [
      "## Overview",
      "Topic, instructor, or main theme of the session.",
      "",
      "## Core Concepts",
      "- Key idea or definition",
      "- Important mechanism or formula",
      "",
      "> [!IMPORTANT]",
      "> Core takeaway to remember from this lecture.",
      "",
      "## To Research / Review",
      "- [ ] Concept or paper to look into later",
      "- [ ] Practice exercise or follow-up question",
    ].join("\n"),
  },
  project: {
    folder: "Projects",
    tags: "project, planning",
    content: [
      "## Goal & Scope",
      "What this milestone aims to ship.",
      "",
      "## Architecture / Notes",
      "- Component or design decision",
      "- Constraints and trade-offs",
      "",
      "> [!NOTE]",
      "> Open risk, dependency, or blocker to watch.",
      "",
      "## Next Action Items",
      "- [ ] First deliverable",
      "- [ ] Second deliverable",
    ].join("\n"),
  },
  study: {
    folder: "Study",
    tags: "study, research",
    content: [
      "## Question / Hypothesis",
      "What I am trying to understand or solve.",
      "",
      "## Findings",
      "- Observation 1",
      "- Observation 2",
      "",
      "```python",
      "# Example or formula snippet",
      "```",
      "",
      "## Review Checklist",
      "- [ ] Summarize in own words",
    ].join("\n"),
  },
};

function stripMarkdownPreview(rawMd, maxLen = 110) {
  let s = String(rawMd || "");
  s = s.replace(/```[\s\S]*?```/g, " [code] ");
  s = s.replace(/`([^`]*)`/g, "$1");
  s = s.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1");
  s = s.replace(/^\s*>\s*\[!(?:NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*/gim, "");
  s = s.replace(/^\s{0,3}(?:#{1,6}|>|[-*]|\d+\.)\s+/gm, "");
  s = s.replace(/\[([ xX])\]\s+/g, "");
  s = s.replace(/[*_~=]+/g, "");
  s = s.replace(/\s+/g, " ").trim();
  if (s.length > maxLen) {
    return `${s.slice(0, maxLen - 1).trimEnd()}…`;
  }
  return s;
}

function formatInlineMd(rawText) {
  const inlineCodes = [];
  let text = String(rawText || "").replace(/`([^`\n]+)`/g, (_m, code) => {
    const idx = inlineCodes.length;
    inlineCodes.push(`<code class="md-inline-code">${esc(code)}</code>`);
    return `\u0000IC${idx}\u0000`;
  });

  text = esc(text);

  const links = [];
  text = text.replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, (full, label, hrefRaw) => {
    const decodedHref = hrefRaw.replaceAll("&amp;", "&").trim();
    if (!/^(https?:\/\/|mailto:|#)/i.test(decodedHref)) {
      return label;
    }
    const idx = links.length;
    links.push(
      `<a class="md-link" href="${esc(decodedHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`
    );
    return `\u0000LN${idx}\u0000`;
  });

  text = text.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
  text = text.replace(/==([^=\n]+)==/g, "<mark>$1</mark>");
  text = text.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  text = text.replace(/(^|[^\w*])\*([^*\n]+)\*(?!\*)/g, "$1<em>$2</em>");

  text = text.replace(/\u0000LN(\d+)\u0000/g, (_m, i) => links[Number(i)] || "");
  text = text.replace(/\u0000IC(\d+)\u0000/g, (_m, i) => inlineCodes[Number(i)] || "");
  return text;
}

function isTableDelimiterLine(line) {
  return /^\s*\|?(?:\s*:?-+:?\s*\|)+\s*:?-+:?\s*\|?\s*$/.test(line || "") && line.includes("-");
}

function splitTableCells(line) {
  let trimmed = String(line || "").trim();
  if (trimmed.startsWith("|")) trimmed = trimmed.slice(1);
  if (trimmed.endsWith("|")) trimmed = trimmed.slice(0, -1);
  return trimmed.split("|").map((c) => c.trim());
}

function renderMarkdown(rawMd) {
  const normalized = String(rawMd || "").replace(/\r\n/g, "\n");
  if (!normalized.trim()) {
    return '<div class="empty-state" style="padding:24px 8px;">Nothing in this note yet. Switch to <strong>Split</strong> or <strong>Edit</strong> to write, or pick a template.</div>';
  }

  const codeBlocks = [];
  const withSentinels = normalized.replace(
    /```([a-zA-Z0-9_+-]*)\n([\s\S]*?)```/g,
    (_m, lang, body) => {
      const idx = codeBlocks.length;
      const safeLang = esc((lang || "code").trim() || "code");
      const safeCode = esc(body.replace(/\n$/, ""));
      codeBlocks.push(
        `<pre class="md-code"><div class="md-code-header"><span>${safeLang}</span></div><code>${safeCode}</code></pre>`
      );
      return `\n@@LIFEHUB_CB_${idx}@@\n`;
    }
  );

  const lines = withSentinels.split("\n");
  const out = [];
  let i = 0;
  let chkCounter = 0;

  while (i < lines.length) {
    const line = lines[i];
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    const cbMatch = /^@@LIFEHUB_CB_(\d+)@@$/.exec(trimmed);
    if (cbMatch) {
      out.push(codeBlocks[Number(cbMatch[1])] || "");
      i += 1;
      continue;
    }

    if (/^(?:---+|___+|\*\*\*+)$/.test(trimmed)) {
      out.push('<hr class="md-hr" />');
      i += 1;
      continue;
    }

    const hMatch = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      out.push(`<h${level}>${formatInlineMd(hMatch[2])}</h${level}>`);
      i += 1;
      continue;
    }

    // GFM table
    if (line.includes("|") && i + 1 < lines.length && isTableDelimiterLine(lines[i + 1])) {
      const headers = splitTableCells(line);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].includes("|") && lines[i].trim() !== "") {
        bodyRows.push(splitTableCells(lines[i]));
        i += 1;
      }
      const thead = `<thead><tr>${headers.map((h) => `<th>${formatInlineMd(h)}</th>`).join("")}</tr></thead>`;
      const tbody = bodyRows.length
        ? `<tbody>${bodyRows
            .map(
              (cells) =>
                `<tr>${headers.map((_h, ci) => `<td>${formatInlineMd(cells[ci] || "")}</td>`).join("")}</tr>`
            )
            .join("")}</tbody>`
        : "";
      out.push(`<div class="md-table-wrap"><table class="md-table">${thead}${tbody}</table></div>`);
      continue;
    }

    // GitHub-style Callout or Blockquote
    if (/^\s*>\s?/.test(line)) {
      const quoteLines = [];
      while (i < lines.length && /^\s*>\s?/.test(lines[i])) {
        quoteLines.push(lines[i].replace(/^\s*>\s?/, ""));
        i += 1;
      }
      const calloutMatch = /^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i.exec(
        (quoteLines[0] || "").trim()
      );
      if (calloutMatch) {
        const kind = calloutMatch[1].toLowerCase();
        const icons = {
          note: "📝 Note",
          tip: "💡 Tip",
          important: "⭐ Key Takeaway",
          warning: "⚠️ Warning",
          caution: "🛑 Caution",
        };
        const rest = [];
        if (calloutMatch[2]) rest.push(calloutMatch[2]);
        for (let q = 1; q < quoteLines.length; q += 1) {
          rest.push(quoteLines[q]);
        }
        const bodyHtml = rest.length
          ? `<div class="md-callout-body">${rest.map((r) => formatInlineMd(r)).join("<br />")}</div>`
          : "";
        out.push(
          `<div class="md-callout callout-${kind}"><div class="md-callout-title">${icons[kind] || kind.toUpperCase()}</div>${bodyHtml}</div>`
        );
      } else {
        out.push(`<blockquote class="md-quote">${quoteLines.map((q) => formatInlineMd(q)).join("<br />")}</blockquote>`);
      }
      continue;
    }

    // Checklist lines `- [ ]` or `- [x]`
    if (/^\s*[-*]\s*\[([ xX])\]\s+(.*)$/.test(line)) {
      const taskItems = [];
      while (i < lines.length) {
        const m = /^\s*[-*]\s*\[([ xX])\]\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        const done = m[1].toLowerCase() === "x";
        const idx = chkCounter;
        chkCounter += 1;
        taskItems.push(
          `<label class="md-task-item ${done ? "done" : ""}">` +
            `<input type="checkbox" class="checkbox" data-md-chk-idx="${idx}" ${done ? "checked" : ""} />` +
            `<span>${formatInlineMd(m[2].trim())}</span>` +
          `</label>`
        );
        i += 1;
      }
      out.push(`<div class="md-task-list">${taskItems.join("")}</div>`);
      continue;
    }

    // Unordered list `- ` / `* ` (excluding checklist lines)
    if (/^\s*[-*]\s+(.*)$/.test(line)) {
      const ulItems = [];
      while (i < lines.length) {
        if (/^\s*[-*]\s*\[([ xX])\]\s+/.test(lines[i])) break;
        const m = /^\s*[-*]\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        ulItems.push(`<li>${formatInlineMd(m[1])}</li>`);
        i += 1;
      }
      out.push(`<ul>${ulItems.join("")}</ul>`);
      continue;
    }

    // Ordered list `1. `
    if (/^\s*\d+\.\s+(.*)$/.test(line)) {
      const olItems = [];
      while (i < lines.length) {
        const m = /^\s*\d+\.\s+(.*)$/.exec(lines[i]);
        if (!m) break;
        olItems.push(`<li>${formatInlineMd(m[1])}</li>`);
        i += 1;
      }
      out.push(`<ol>${olItems.join("")}</ol>`);
      continue;
    }

    // Plain paragraph until blank line or block boundary
    const paraLines = [];
    while (i < lines.length) {
      const cur = lines[i];
      const curT = cur.trim();
      if (
        !curT ||
        /^@@LIFEHUB_CB_\d+@@$/.test(curT) ||
        /^(?:---+|___+|\*\*\*+)$/.test(curT) ||
        /^#{1,4}\s+/.test(curT) ||
        /^\s*>\s?/.test(cur) ||
        /^\s*[-*]\s+/.test(cur) ||
        /^\s*\d+\.\s+/.test(cur) ||
        (cur.includes("|") && i + 1 < lines.length && isTableDelimiterLine(lines[i + 1]))
      ) {
        break;
      }
      paraLines.push(formatInlineMd(cur));
      i += 1;
    }
    if (paraLines.length) {
      out.push(`<p>${paraLines.join("<br />")}</p>`);
    }
  }

  return out.join("\n");
}

function toggleChecklistLineInText(rawMd, targetIndex, done) {
  const lines = String(rawMd || "").replace(/\r\n/g, "\n").split("\n");
  let counter = 0;
  for (let i = 0; i < lines.length; i += 1) {
    const m = /^(\s*[-*]\s*)\[([ xX])\](\s+)(.*)$/.exec(lines[i]);
    if (!m) continue;
    if (counter === targetIndex) {
      lines[i] = `${m[1]}[${done ? "x" : " "}]${m[3]}${m[4]}`;
      break;
    }
    counter += 1;
  }
  return lines.join("\n");
}

function applyMdToolbarAction(textarea, action) {
  if (!textarea) return;
  const start = textarea.selectionStart ?? 0;
  const end = textarea.selectionEnd ?? 0;
  const val = textarea.value;
  const selected = val.slice(start, end);

  const replaceSelection = (replacement, selStartOffset = 0, selEndOffset = replacement.length) => {
    textarea.value = val.slice(0, start) + replacement + val.slice(end);
    textarea.focus();
    textarea.setSelectionRange(start + selStartOffset, start + selEndOffset);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  };

  if (action === "bold") {
    const inner = selected || "bold text";
    replaceSelection(`**${inner}**`, 2, 2 + inner.length);
  } else if (action === "italic") {
    const inner = selected || "italic text";
    replaceSelection(`*${inner}*`, 1, 1 + inner.length);
  } else if (action === "highlight") {
    const inner = selected || "key highlight";
    replaceSelection(`==${inner}==`, 2, 2 + inner.length);
  } else if (action === "inline_code") {
    const inner = selected || "code";
    replaceSelection(`\`${inner}\``, 1, 1 + inner.length);
  } else if (action === "h1" || action === "h2" || action === "h3") {
    const prefix = action === "h1" ? "# " : action === "h2" ? "## " : "### ";
    const lineStart = val.lastIndexOf("\n", Math.max(0, start - 1)) + 1;
    const before = val.slice(0, lineStart);
    const chunk = val.slice(lineStart, end || lineStart);
    const lineText = chunk || (val.slice(lineStart).split("\n")[0] || "");
    const cleanLine = lineText.replace(/^#{1,4}\s+/, "");
    const endPos = chunk ? end : lineStart + lineText.length;
    const inserted = `${prefix}${cleanLine || "Section Heading"}`;
    textarea.value = before + inserted + val.slice(endPos);
    textarea.focus();
    textarea.setSelectionRange(before.length + prefix.length, before.length + inserted.length);
    textarea.dispatchEvent(new Event("input", { bubbles: true }));
  } else if (action === "ul" || action === "ol" || action === "chk") {
    const block = selected || (action === "chk" ? "Research item" : "List item");
    const lines = block.split("\n").map((ln, idx) => {
      if (action === "chk") return `- [ ] ${ln.replace(/^[-*]\s*(\[[ xX]\]\s*)?/, "")}`;
      if (action === "ol") return `${idx + 1}. ${ln.replace(/^\d+\.\s*/, "")}`;
      return `- ${ln.replace(/^[-*]\s*/, "")}`;
    });
    const outText = (start > 0 && val[start - 1] !== "\n" ? "\n" : "") + lines.join("\n");
    replaceSelection(outText, outText.length, outText.length);
  } else if (action === "callout") {
    const body = selected ? selected.split("\n").map((l) => `> ${l}`).join("\n") : "> Key takeaway or reminder";
    const outText = `${start > 0 && val[start - 1] !== "\n" ? "\n\n" : ""}> [!NOTE]\n${body}\n`;
    replaceSelection(outText, outText.length, outText.length);
  } else if (action === "code_block") {
    const inner = selected || "# code or snippet";
    const outText = `${start > 0 && val[start - 1] !== "\n" ? "\n\n" : ""}\`\`\`python\n${inner}\n\`\`\`\n`;
    replaceSelection(outText, outText.length, outText.length);
  } else if (action === "table") {
    const outText =
      `${start > 0 && val[start - 1] !== "\n" ? "\n\n" : ""}` +
      "| Topic | Key Detail |\n| --- | --- |\n| Item 1 | Notes |\n| Item 2 | Notes |\n";
    replaceSelection(outText, outText.length, outText.length);
  } else if (action === "hr") {
    const outText = `${start > 0 && val[start - 1] !== "\n" ? "\n\n" : ""}---\n\n`;
    replaceSelection(outText, outText.length, outText.length);
  }
}

function buildMdToolbarHtml() {
  return `
    <div class="md-toolbar">
      <div class="md-toolbar-group">
        <button type="button" class="md-tool-btn" data-md-tool="h1" title="Heading 1">H1</button>
        <button type="button" class="md-tool-btn" data-md-tool="h2" title="Heading 2">H2</button>
        <button type="button" class="md-tool-btn" data-md-tool="h3" title="Heading 3">H3</button>
      </div>
      <div class="md-toolbar-group">
        <button type="button" class="md-tool-btn" data-md-tool="bold" title="Bold"><strong>B</strong></button>
        <button type="button" class="md-tool-btn" data-md-tool="italic" title="Italic"><em>I</em></button>
        <button type="button" class="md-tool-btn" data-md-tool="highlight" title="Highlight ==text==">Highlight</button>
        <button type="button" class="md-tool-btn" data-md-tool="inline_code" title="Inline Code">&lt;/&gt;</button>
      </div>
      <div class="md-toolbar-group">
        <button type="button" class="md-tool-btn" data-md-tool="ul" title="Bullet List">List</button>
        <button type="button" class="md-tool-btn" data-md-tool="ol" title="Numbered List">1. List</button>
        <button type="button" class="md-tool-btn" data-md-tool="chk" title="Checklist Item">Checklist</button>
      </div>
      <div class="md-toolbar-group">
        <button type="button" class="md-tool-btn" data-md-tool="callout" title="Insert Note Callout">Callout</button>
        <button type="button" class="md-tool-btn" data-md-tool="code_block" title="Code Block">Code</button>
        <button type="button" class="md-tool-btn" data-md-tool="table" title="Insert Table">Table</button>
        <button type="button" class="md-tool-btn" data-md-tool="hr" title="Divider">—</button>
      </div>
    </div>
  `;
}

function buildNoteListItemInnerHtml(n) {
  const c = n.checklist;
  const chkTxt = c && c.total ? `<span>${c.done}/${c.total}</span>` : "";
  const preview = n.summary || stripMarkdownPreview(n.content, 72) || "Empty note";
  return `
    <div class="note-item-title-row">
      <span class="note-item-title-text">${esc(n.title || "Untitled")}</span>
      ${n.pinned ? `<span class="badge" style="margin-left:auto;">Pin</span>` : ""}
    </div>
    <div class="note-card-preview">${esc(preview)}</div>
    <div class="note-item-meta">
      <span>${esc((n.updated_at || "").slice(0, 10))}</span>
      ${n.folder ? `<span>· ${esc(n.folder)}</span>` : ""}
      ${chkTxt ? `<span>· ${chkTxt}</span>` : ""}
    </div>
  `;
}

function setNoteSaveStatusUi(label, isUnsaved = false) {
  state.noteSaveStatus = label;
  const statusEl = document.getElementById("note-save-status");
  if (statusEl) {
    statusEl.textContent = label;
    statusEl.classList.toggle("unsaved", Boolean(isUnsaved));
  }
}

function syncSavedNoteIntoDom(savedNote, wasNew) {
  if (!savedNote) return;
  const idx = state.notes.findIndex((x) => Number(x.id) === Number(savedNote.id));
  if (idx >= 0) {
    state.notes[idx] = savedNote;
  } else {
    state.notes.unshift(savedNote);
  }

  const scrollEl = document.querySelector(".notes-scroll-list");
  if (scrollEl) {
    scrollEl.querySelector(".empty-state")?.remove();
    let card = scrollEl.querySelector(`[data-select-note="${savedNote.id}"]`);
    if (!card) {
      card = document.createElement("div");
      card.className = "note-list-item";
      card.dataset.selectNote = String(savedNote.id);
      card.addEventListener("click", async () => {
        if (Number(card.dataset.selectNote) === Number(state.activeNoteId)) return;
        await flushNoteAutoSave();
        state.activeNoteId = Number(card.dataset.selectNote);
        state.noteDraft = null;
        state.noteEditorMode = "write";
        state.notePanelDetails = false;
        state.notePanelFormat = false;
        state.notePanelAi = false;
        await renderNotes();
      });
      scrollEl.prepend(card);
    }
    scrollEl.querySelectorAll(".note-list-item").forEach((el) => {
      el.classList.toggle("active", Number(el.dataset.selectNote) === Number(savedNote.id));
    });
    card.innerHTML = buildNoteListItemInnerHtml(savedNote);
  }

  const updatedEl = document.getElementById("note-doc-updated");
  if (updatedEl) {
    updatedEl.textContent = `Updated ${String(savedNote.updated_at || "").slice(0, 16).replace("T", " ")}`;
  }

  if (wasNew) {
    const pinBtn = document.getElementById("note-pin-btn");
    const delBtn = document.getElementById("note-del-btn");
    if (pinBtn) {
      pinBtn.classList.remove("hidden");
      pinBtn.classList.toggle("active", Boolean(savedNote.pinned));
      pinBtn.textContent = savedNote.pinned ? "Pinned" : "Pin";
    }
    if (delBtn) delBtn.classList.remove("hidden");
  }
}

async function flushNoteAutoSave({ forceToast = false } = {}) {
  if (state.noteSaveTimer) {
    clearTimeout(state.noteSaveTimer);
    state.noteSaveTimer = null;
  }
  if (state.noteSaveInFlight) {
    state.noteSavePending = true;
    await state.noteSaveInFlight;
    if (!state.noteDraft?.dirty) {
      if (forceToast) toast("Saved", "success");
      return;
    }
  }

  const runPersist = async () => {
    while (state.noteDraft && state.noteDraft.dirty) {
      state.noteSavePending = false;
      const draft = state.noteDraft;
      const snap = {
        id: draft.id,
        title: draft.title,
        folder: draft.folder,
        summary: draft.summary,
        tags: draft.tags,
        content: draft.content,
      };
      if (snap.id === -1 && !snap.title.trim() && !snap.content.trim()) {
        draft.dirty = false;
        setNoteSaveStatusUi("New note", false);
        break;
      }

      setNoteSaveStatusUi("Saving…", false);
      let savedNote = null;
      const wasNew = snap.id === -1;
      if (wasNew) {
        const saveToFolder = Boolean(document.getElementById("note-save-folder")?.checked);
        const res = await api("/api/notes", {
          method: "POST",
          body: {
            title: snap.title.trim(),
            folder: snap.folder.trim(),
            summary: snap.summary.trim(),
            tags: snap.tags.trim(),
            content: snap.content,
            save_to_folder: saveToFolder,
          },
        });
        savedNote = res.item;
        if (state.noteDraft === draft) {
          draft.id = savedNote.id;
          state.activeNoteId = savedNote.id;
          if (!snap.title.trim() && !draft.title.trim() && savedNote.title) {
            draft.title = savedNote.title;
            const titleEl = document.getElementById("note-edit-title");
            if (titleEl && !titleEl.value.trim()) {
              titleEl.value = savedNote.title;
            }
          }
        }
      } else {
        const res = await api(`/api/notes/${snap.id}`, {
          method: "PATCH",
          body: {
            title: snap.title,
            folder: snap.folder,
            summary: snap.summary,
            tags: snap.tags,
            content: snap.content,
          },
        });
        savedNote = res.item;
      }

      if (state.noteDraft === draft) {
        const stillSame =
          draft.title === snap.title &&
          draft.folder === snap.folder &&
          draft.summary === snap.summary &&
          draft.tags === snap.tags &&
          draft.content === snap.content;
        draft.dirty = !stillSame || Boolean(state.noteSavePending);
      }
      syncSavedNoteIntoDom(savedNote, wasNew);
      if (!state.noteDraft?.dirty) {
        setNoteSaveStatusUi("Saved", false);
      }
    }
  };

  const p = runPersist();
  state.noteSaveInFlight = p;
  try {
    await p;
    if (forceToast && !state.noteDraft?.dirty) {
      toast("Note saved", "success");
    }
  } catch (err) {
    setNoteSaveStatusUi("Save failed", true);
    toast(err.message || "Could not save note", "error");
  } finally {
    if (state.noteSaveInFlight === p) {
      state.noteSaveInFlight = null;
    }
  }
}

function scheduleNoteAutoSave() {
  if (state.noteSaveTimer) {
    clearTimeout(state.noteSaveTimer);
  }
  setNoteSaveStatusUi("Unsaved…", true);
  state.noteSaveTimer = setTimeout(() => {
    state.noteSaveTimer = null;
    flushNoteAutoSave();
  }, 800);
}

function autoResizeNoteTextarea(ta) {
  if (!ta) return;
  ta.style.height = "auto";
  ta.style.height = `${Math.max(420, ta.scrollHeight)}px`;
}

async function renderNotes() {
  const prevSearchEl = document.getElementById("notes-search-input");
  const restoreSearchFocus = document.activeElement === prevSearchEl;
  const searchSelStart = restoreSearchFocus ? prevSearchEl.selectionStart : null;
  const searchSelEnd = restoreSearchFocus ? prevSearchEl.selectionEnd : null;

  const params = new URLSearchParams();
  if (state.notesQuery) params.set("q", state.notesQuery);
  if (state.notesTag) params.set("tag", state.notesTag);
  if (state.notesFolder === "__pinned__") {
    params.set("pinned_only", "true");
  } else if (state.notesFolder && state.notesFolder !== "all") {
    params.set("folder", state.notesFolder);
  }
  params.set("sort", state.notesSort || "updated");

  const data = await api(`/api/notes?${params.toString()}`);
  const items = data.items || [];
  state.notes = items;
  state.noteFolders = data.folders || { total: items.length, pinned: 0, unfiled: 0, folders: [] };
  state.noteTags = data.tags || [];

  if (state.activeNoteId !== -1) {
    if (!state.activeNoteId || !items.some((n) => n.id === state.activeNoteId)) {
      state.activeNoteId = items.length ? items[0].id : -1;
      state.noteDraft = null;
    }
  }
  const active = state.activeNoteId === -1 ? null : (items.find((n) => n.id === state.activeNoteId) || null);

  if (active) {
    if (!state.noteDraft || state.noteDraft.id !== active.id) {
      state.noteDraft = {
        id: active.id,
        title: active.title || "",
        folder: active.folder || "",
        summary: active.summary || "",
        tags: (active.tags || []).join(", "),
        content: active.content || "",
        dirty: false,
      };
    }
  } else {
    if (!state.noteDraft || state.noteDraft.id !== -1) {
      const defaultFolder =
        state.notesFolder && !["all", "__pinned__", "__unfiled__"].includes(state.notesFolder)
          ? state.notesFolder
          : "";
      state.noteDraft = {
        id: -1,
        title: "",
        folder: defaultFolder,
        summary: "",
        tags: state.notesTag || "",
        content: "",
        dirty: false,
      };
    }
  }

  const draft = state.noteDraft;
  const isNew = draft.id === -1;
  const hasSyncFolder = Boolean(state.settings?.notes_folder);
  const foldersInfo = state.noteFolders;
  const folderOptions = (foldersInfo.folders || []).map((f) => f.name);
  const editorMode = state.noteEditorMode === "preview" ? "preview" : "write";
  const wordCount = (draft.content || "").trim() ? (draft.content || "").trim().split(/\s+/).length : 0;
  const hasCheckboxes = /^\s*[-*]\s*\[[ xX]\]/m.test(draft.content || "");

  const parsedTags = draft.tags
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
  const hasMetaChips = Boolean(
    draft.folder.trim() ||
    parsedTags.length ||
    draft.summary.trim() ||
    (active && active.linked_tasks && active.linked_tasks.length)
  );
  const statusInitial = draft.dirty ? "Unsaved…" : (isNew ? "New note" : "Saved");

  const el = document.getElementById("view-notes");
  el.innerHTML = `
    <div class="notes-shell">
      <!-- Left Pane: Minimal Note Index -->
      <div class="notes-list-pane">
        <div class="notes-list-head">
          <input id="notes-search-input" class="input" type="search" placeholder="Search notes…" value="${esc(state.notesQuery)}" />
          <button id="notes-new-btn" type="button" class="btn btn-primary btn-sm" title="Create a new note">+ New</button>
        </div>

        <div class="notes-list-subrow">
          <select id="notes-folder-select" class="notes-folder-select" title="Filter by notebook">
            <option value="all" ${state.notesFolder === "all" ? "selected" : ""}>All Notes (${foldersInfo.total || 0})</option>
            <option value="__pinned__" ${state.notesFolder === "__pinned__" ? "selected" : ""}>Pinned (${foldersInfo.pinned || 0})</option>
            ${(foldersInfo.folders || [])
              .map(
                (f) =>
                  `<option value="${esc(f.name)}" ${state.notesFolder === f.name ? "selected" : ""}>${esc(f.name)} (${f.count})</option>`
              )
              .join("")}
            ${foldersInfo.unfiled > 0 ? `<option value="__unfiled__" ${state.notesFolder === "__unfiled__" ? "selected" : ""}>Unfiled (${foldersInfo.unfiled})</option>` : ""}
          </select>
          <button id="notes-more-toggle" type="button" class="btn btn-quiet ${state.notePanelFilters ? "active" : ""}" title="Sort, tags, and sync options">
            Filter
          </button>
        </div>

        ${
          state.notePanelFilters
            ? `<div class="notes-more-panel">
                <div class="field-row" style="gap:6px;">
                  <select id="notes-sort-select" style="flex:1;padding:4px 8px;font-size:12px;" title="Sort order">
                    <option value="updated" ${state.notesSort === "updated" ? "selected" : ""}>Sort: Updated</option>
                    <option value="created" ${state.notesSort === "created" ? "selected" : ""}>Sort: Created</option>
                    <option value="title" ${state.notesSort === "title" ? "selected" : ""}>Sort: Title A–Z</option>
                  </select>
                  <button id="notes-sync-btn" type="button" class="btn btn-xs btn-ghost" ${hasSyncFolder ? "" : "title='Configure a folder in Settings first'"}>
                    Sync
                  </button>
                </div>
                ${
                  state.noteTags.length
                    ? `<div class="tag-filter-row">
                        ${state.noteTags
                          .slice(0, 14)
                          .map(
                            (t) =>
                              `<button type="button" class="tag-chip ${state.notesTag.toLowerCase() === t.name.toLowerCase() ? "active" : ""}" data-tag-filter="${esc(t.name)}">#${esc(t.name)}</button>`
                          )
                          .join("")}
                      </div>`
                    : `<div style="font-size:11.5px;color:var(--muted);">No tags yet.</div>`
                }
              </div>`
            : ""
        }

        <div class="notes-scroll-list">
          ${
            items.length
              ? items
                  .map(
                    (n) => `
              <div class="note-list-item ${n.id === state.activeNoteId ? "active" : ""}" data-select-note="${n.id}">
                ${buildNoteListItemInnerHtml(n)}
              </div>`
                  )
                  .join("")
              : '<div class="empty-state">No notes yet. Click "+ New" to start writing.</div>'
          }
        </div>
      </div>

      <!-- Right Pane: Document-First Editor -->
      <div class="notes-doc-pane">
        <datalist id="note-folders-datalist">
          ${folderOptions.map((fn) => `<option value="${esc(fn)}"></option>`).join("")}
        </datalist>

        <div class="note-doc-topbar">
          <span id="note-save-status" class="note-save-status ${draft.dirty ? "unsaved" : ""}">${statusInitial}</span>
          <div class="note-doc-actions">
            <button id="note-preview-toggle" type="button" class="btn btn-quiet ${editorMode === "preview" ? "active" : ""}" title="Toggle formatted preview">
              ${editorMode === "preview" ? "Edit" : "Preview"}
            </button>
            ${
              editorMode === "write"
                ? `<button id="note-format-toggle" type="button" class="btn btn-quiet ${state.notePanelFormat ? "active" : ""}" title="Show formatting tools">Format</button>`
                : ""
            }
            <button id="note-details-toggle" type="button" class="btn btn-quiet ${state.notePanelDetails ? "active" : ""}" title="Folder, tags, summary &amp; templates">
              Details
            </button>
            <button id="note-organize-toggle" type="button" class="btn btn-quiet ${state.notePanelAi ? "active" : ""}" title="Structure or summarize with AI">
              Organize
            </button>
            <button id="note-pin-btn" type="button" class="btn btn-quiet ${active?.pinned ? "active" : ""} ${isNew ? "hidden" : ""}" title="Pin / Unpin note">
              ${active?.pinned ? "Pinned" : "Pin"}
            </button>
            <button id="note-del-btn" type="button" class="btn btn-quiet ${isNew ? "hidden" : ""}" style="color:var(--danger-text);" title="Delete note">
              Delete
            </button>
          </div>
        </div>

        <div class="notes-doc-scroll">
          <div class="notes-doc-inner">
            <input
              id="note-edit-title"
              class="note-title-bare"
              type="text"
              value="${esc(draft.title)}"
              placeholder="Untitled"
            />

            ${
              hasMetaChips
                ? `<div class="note-meta-chips">
                    ${draft.folder.trim() ? `<button type="button" class="tag-chip" data-open-note-details="1">${esc(draft.folder.trim())}</button>` : ""}
                    ${parsedTags.map((tg) => `<button type="button" class="tag-chip" data-open-note-details="1">#${esc(tg)}</button>`).join("")}
                    ${
                      active && active.linked_tasks && active.linked_tasks.length
                        ? active.linked_tasks
                            .map(
                              (lt) =>
                                `<button type="button" class="tag-chip" data-jump-linked-task-tab="${lt.is_today_task ? "today" : "general"}" title="Open connected task">${esc(lt.title)}</button>`
                            )
                            .join("")
                        : ""
                    }
                  </div>`
                : ""
            }

            ${
              state.notePanelDetails
                ? `<div class="note-details-drawer">
                    <div class="field-row" style="flex-wrap:wrap;">
                      <input id="note-edit-folder" class="input" type="text" list="note-folders-datalist" value="${esc(draft.folder)}" placeholder="Folder (optional)" style="width:170px;font-size:12.5px;" />
                      <input id="note-edit-tags" class="input" type="text" value="${esc(draft.tags)}" placeholder="Tags (comma-separated)" style="flex:1;min-width:160px;font-size:12.5px;" />
                    </div>
                    <input id="note-edit-summary" class="input" type="text" value="${esc(draft.summary)}" placeholder="Summary (optional)" style="font-size:12.5px;" />
                    <div style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;">
                      <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
                        <span style="font-size:11.5px;color:var(--muted);">Templates:</span>
                        <button type="button" class="btn btn-xs btn-ghost" data-note-tpl="lecture">Lecture</button>
                        <button type="button" class="btn btn-xs btn-ghost" data-note-tpl="project">Project</button>
                        <button type="button" class="btn btn-xs btn-ghost" data-note-tpl="study">Study</button>
                      </div>
                      ${
                        isNew && hasSyncFolder
                          ? `<label class="check-row" style="font-size:12px;color:var(--muted);">
                              <input id="note-save-folder" type="checkbox" checked /> Save .md file in sync folder
                            </label>`
                          : ""
                      }
                    </div>
                  </div>`
                : ""
            }

            ${
              state.notePanelAi
                ? `<div class="note-ai-drawer">
                    <div class="field-row" style="flex-wrap:wrap;">
                      <select id="note-organize-style" style="padding:5px 8px;font-size:12.5px;">
                        <option value="structured" ${state.noteOrganizeStyle === "structured" ? "selected" : ""}>Structured headings &amp; bullets</option>
                        <option value="lecture" ${state.noteOrganizeStyle === "lecture" ? "selected" : ""}>Lecture note format</option>
                        <option value="concise" ${state.noteOrganizeStyle === "concise" ? "selected" : ""}>Concise summary</option>
                      </select>
                      <button id="note-organize-btn" type="button" class="btn btn-sm btn-primary">Organize with AI</button>
                    </div>
                  </div>`
                : ""
            }

            ${state.notePanelFormat && editorMode === "write" ? buildMdToolbarHtml() : ""}

            ${
              editorMode === "write"
                ? `<textarea id="note-edit-content" class="note-body-bare" placeholder="Start writing…">${esc(draft.content)}</textarea>`
                : `
                  ${draft.summary ? `<div class="note-summary-banner"><strong>Summary:</strong> ${esc(draft.summary)}</div>` : ""}
                  <div id="note-md-preview" class="markdown-body">${renderMarkdown(draft.content)}</div>
                  ${
                    hasCheckboxes && draft.id > 0
                      ? `<form id="note-add-chk-form" class="sub-add-form">
                          <input id="note-add-chk-input" class="input" type="text" placeholder="+ Add checklist item…" />
                          <button type="submit" class="btn btn-sm btn-ghost">Add</button>
                        </form>`
                      : ""
                  }
                `
            }

            <div class="note-doc-footer">
              <span id="note-word-count">${wordCount} words${active && active.checklist && active.checklist.total ? ` · ${active.checklist.done}/${active.checklist.total} checked` : ""}</span>
              <span id="note-doc-updated">${active ? `Updated ${esc(active.updated_at.slice(0, 16).replace("T", " "))}` : "Auto-saves as you type · Ctrl+S"}</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  const searchInput = el.querySelector("#notes-search-input");
  if (restoreSearchFocus && searchInput) {
    searchInput.focus();
    if (searchSelStart !== null && searchSelEnd !== null) {
      searchInput.setSelectionRange(searchSelStart, searchSelEnd);
    }
  }

  let searchTimer = null;
  searchInput.addEventListener("input", () => {
    state.notesQuery = searchInput.value;
    clearTimeout(searchTimer);
    searchTimer = setTimeout(async () => {
      await flushNoteAutoSave();
      await renderNotes();
    }, 180);
  });

  el.querySelector("#notes-folder-select")?.addEventListener("change", async (e) => {
    await flushNoteAutoSave();
    state.notesFolder = e.target.value;
    state.noteDraft = null;
    if (state.activeNoteId === -1) state.activeNoteId = null;
    await renderNotes();
  });

  el.querySelector("#notes-more-toggle")?.addEventListener("click", () => {
    state.notePanelFilters = !state.notePanelFilters;
    renderNotes();
  });

  el.querySelector("#notes-sort-select")?.addEventListener("change", async (e) => {
    state.notesSort = e.target.value;
    await renderNotes();
  });

  el.querySelectorAll("[data-tag-filter]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await flushNoteAutoSave();
      const clicked = btn.dataset.tagFilter;
      state.notesTag = state.notesTag.toLowerCase() === clicked.toLowerCase() ? "" : clicked;
      state.noteDraft = null;
      if (state.activeNoteId === -1) state.activeNoteId = null;
      await renderNotes();
    });
  });

  el.querySelectorAll("[data-jump-linked-task-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.taskTab = btn.dataset.jumpLinkedTaskTab === "today" ? "today" : "general";
      await switchView("tasks");
    });
  });

  el.querySelector("#notes-sync-btn")?.addEventListener("click", async () => {
    if (!state.settings?.notes_folder) {
      toast("Pick a local notes folder in Settings first.", "info");
      switchView("settings");
      return;
    }
    await flushNoteAutoSave();
    const res = await api("/api/notes/sync", { method: "POST" });
    toast(`Synced folder: +${res.imported} imported, ${res.updated} updated`, "success");
    await renderNotes();
  });

  el.querySelector("#notes-new-btn").addEventListener("click", async () => {
    await flushNoteAutoSave();
    state.activeNoteId = -1;
    state.noteDraft = null;
    state.noteEditorMode = "write";
    state.notePanelDetails = false;
    state.notePanelAi = false;
    await renderNotes();
    document.getElementById("note-edit-title")?.focus();
  });

  el.querySelectorAll("[data-select-note]").forEach((item) => {
    item.addEventListener("click", async () => {
      const nextId = Number(item.dataset.selectNote);
      if (nextId === Number(state.activeNoteId)) return;
      await flushNoteAutoSave();
      state.activeNoteId = nextId;
      state.noteDraft = null;
      state.noteEditorMode = "write";
      state.notePanelAi = false;
      await renderNotes();
    });
  });

  el.querySelectorAll("[data-open-note-details]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.notePanelDetails = true;
      renderNotes();
    });
  });

  el.querySelector("#note-preview-toggle")?.addEventListener("click", async () => {
    await flushNoteAutoSave();
    state.noteEditorMode = editorMode === "write" ? "preview" : "write";
    await renderNotes();
  });

  el.querySelector("#note-format-toggle")?.addEventListener("click", () => {
    state.notePanelFormat = !state.notePanelFormat;
    renderNotes();
  });

  el.querySelector("#note-details-toggle")?.addEventListener("click", () => {
    state.notePanelDetails = !state.notePanelDetails;
    renderNotes();
  });

  el.querySelector("#note-organize-toggle")?.addEventListener("click", () => {
    state.notePanelAi = !state.notePanelAi;
    renderNotes();
  });

  const titleEl = el.querySelector("#note-edit-title");
  const folderEl = el.querySelector("#note-edit-folder");
  const tagsEl = el.querySelector("#note-edit-tags");
  const summaryEl = el.querySelector("#note-edit-summary");
  const contentEl = el.querySelector("#note-edit-content");
  const previewEl = el.querySelector("#note-md-preview");
  const wordCountEl = el.querySelector("#note-word-count");

  const markDirty = () => {
    draft.dirty = true;
    scheduleNoteAutoSave();
  };

  if (titleEl) {
    titleEl.addEventListener("input", () => {
      draft.title = titleEl.value;
      markDirty();
    });
    titleEl.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        contentEl?.focus();
      }
    });
  }
  if (folderEl) {
    folderEl.addEventListener("input", () => {
      draft.folder = folderEl.value;
      markDirty();
    });
  }
  if (tagsEl) {
    tagsEl.addEventListener("input", () => {
      draft.tags = tagsEl.value;
      markDirty();
    });
  }
  if (summaryEl) {
    summaryEl.addEventListener("input", () => {
      draft.summary = summaryEl.value;
      markDirty();
    });
  }

  const bindPreviewCheckboxes = () => {
    if (!previewEl) return;
    previewEl.querySelectorAll("[data-md-chk-idx]").forEach((cb) => {
      cb.addEventListener("change", async () => {
        const idx = Number(cb.dataset.mdChkIdx);
        if (draft.id > 0 && !draft.dirty) {
          const res = await api(`/api/notes/${draft.id}/checklist-toggle`, {
            method: "POST",
            body: { item_index: idx, done: cb.checked },
          });
          state.noteDraft = null;
          state.activeNoteId = res.item.id;
          await renderNotes();
        } else {
          draft.content = toggleChecklistLineInText(draft.content, idx, cb.checked);
          markDirty();
          previewEl.innerHTML = renderMarkdown(draft.content);
          bindPreviewCheckboxes();
        }
      });
    });
  };
  bindPreviewCheckboxes();

  if (previewEl) {
    previewEl.addEventListener("dblclick", (e) => {
      if (e.target.closest("input, a, button, label")) return;
      state.noteEditorMode = "write";
      renderNotes();
    });
  }

  if (contentEl) {
    autoResizeNoteTextarea(contentEl);
    contentEl.addEventListener("input", () => {
      draft.content = contentEl.value;
      autoResizeNoteTextarea(contentEl);
      if (wordCountEl) {
        const wc = draft.content.trim() ? draft.content.trim().split(/\s+/).length : 0;
        wordCountEl.textContent = `${wc} words`;
      }
      markDirty();
    });
    contentEl.addEventListener("keydown", (e) => {
      if (e.key === "Tab" && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        const s = contentEl.selectionStart ?? 0;
        const end = contentEl.selectionEnd ?? 0;
        contentEl.value = `${contentEl.value.slice(0, s)}  ${contentEl.value.slice(end)}`;
        contentEl.setSelectionRange(s + 2, s + 2);
        contentEl.dispatchEvent(new Event("input", { bubbles: true }));
      }
    });
  }

  el.querySelectorAll("[data-md-tool]").forEach((btn) => {
    btn.addEventListener("click", () => applyMdToolbarAction(contentEl, btn.dataset.mdTool));
  });

  el.querySelectorAll("[data-note-tpl]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const tpl = NOTE_TEMPLATES[btn.dataset.noteTpl];
      if (!tpl) return;
      if (!draft.folder.trim()) {
        draft.folder = tpl.folder;
        if (folderEl) folderEl.value = tpl.folder;
      }
      if (!draft.tags.trim()) {
        draft.tags = tpl.tags;
        if (tagsEl) tagsEl.value = tpl.tags;
      }
      const nextBody = !draft.content.trim() ? tpl.content : `${draft.content.trimEnd()}\n\n${tpl.content}`;
      draft.content = nextBody;
      if (contentEl) {
        contentEl.value = nextBody;
        autoResizeNoteTextarea(contentEl);
      }
      markDirty();
      toast(`Applied ${tpl.folder} template`, "info");
    });
  });

  const styleSelect = el.querySelector("#note-organize-style");
  if (styleSelect) {
    styleSelect.addEventListener("change", () => {
      state.noteOrganizeStyle = styleSelect.value;
    });
  }

  const orgBtn = el.querySelector("#note-organize-btn");
  if (orgBtn) {
    orgBtn.addEventListener("click", async () => {
      const rawBody = (draft.content || "").trim();
      const rawTitle = (draft.title || "").trim();
      if (!rawBody && !rawTitle) {
        toast("Write or dictate some note content first.", "info");
        return;
      }
      orgBtn.disabled = true;
      orgBtn.textContent = "Organizing…";
      try {
        await flushNoteAutoSave();
        const curId = state.noteDraft?.id ?? draft.id;
        if (curId > 0) {
          const res = await api(`/api/notes/${curId}/organize`, {
            method: "POST",
            body: {
              style: state.noteOrganizeStyle,
              apply: true,
              draft_content: draft.content,
              draft_title: draft.title,
              draft_folder: draft.folder,
              draft_tags: draft.tags,
            },
          });
          state.noteDraft = null;
          state.noteEditorMode = "preview";
          state.notePanelAi = false;
          toast(
            res.ai_used
              ? `Organized note in ${res.item.folder || "Notes"}`
              : "Structured locally (add Groq key for AI rewriting)",
            res.ai_used ? "success" : "info"
          );
          await renderNotes();
        } else {
          const org = await api("/api/notes/organize-preview", {
            method: "POST",
            body: {
              content: draft.content,
              title: draft.title,
              folder: draft.folder,
              tags: draft.tags,
              style: state.noteOrganizeStyle,
            },
          });
          draft.title = org.title || draft.title;
          draft.folder = org.folder || draft.folder;
          draft.summary = org.summary || "";
          draft.tags = (org.tags || []).join(", ");
          draft.content = org.content || draft.content;
          draft.dirty = true;
          await flushNoteAutoSave();
          toast(
            org.ai_used ? "Draft organized" : "Structured locally",
            org.ai_used ? "success" : "info"
          );
          await renderNotes();
        }
      } catch (err) {
        toast(err.message || "Could not organize note", "error");
      } finally {
        if (document.body.contains(orgBtn)) {
          orgBtn.disabled = false;
          orgBtn.textContent = "Organize with AI";
        }
      }
    });
  }

  const chkForm = el.querySelector("#note-add-chk-form");
  if (chkForm) {
    chkForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      if (draft.id <= 0) return;
      const text = el.querySelector("#note-add-chk-input").value.trim();
      if (!text) return;
      await api(`/api/notes/${draft.id}/append`, {
        method: "POST",
        body: { checklist_items: [text] },
      });
      state.noteDraft = null;
      await renderNotes();
    });
  }

  el.querySelector("#note-pin-btn")?.addEventListener("click", async () => {
    await flushNoteAutoSave();
    const curId = state.noteDraft?.id ?? draft.id;
    if (curId <= 0) return;
    const curObj = state.notes.find((n) => Number(n.id) === Number(curId));
    await api(`/api/notes/${curId}`, { method: "PATCH", body: { pinned: !curObj?.pinned } });
    state.noteDraft = null;
    await renderNotes();
  });

  el.querySelector("#note-del-btn")?.addEventListener("click", async () => {
    if (state.noteSaveTimer) {
      clearTimeout(state.noteSaveTimer);
      state.noteSaveTimer = null;
    }
    const curId = state.noteDraft?.id ?? draft.id;
    if (curId <= 0) return;
    await api(`/api/notes/${curId}`, { method: "DELETE" });
    state.activeNoteId = null;
    state.noteDraft = null;
    toast("Note deleted", "info");
    await renderNotes();
  });
}

// ---------------------------------------------------------------------------
// View 4: Focus / Study Timer & Session History
// ---------------------------------------------------------------------------

const TIMER_RING_CIRC = 2 * Math.PI * 96;

function formatClock(totalSeconds) {
  const s = Math.max(0, Math.floor(Number(totalSeconds) || 0));
  const hrs = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  const secs = s % 60;
  const mm = String(mins).padStart(2, "0");
  const ss = String(secs).padStart(2, "0");
  return hrs > 0 ? `${hrs}:${mm}:${ss}` : `${mm}:${ss}`;
}

function formatDurationHuman(totalSeconds) {
  const s = Math.max(0, Math.round(Number(totalSeconds) || 0));
  const totalMins = Math.round(s / 60);
  if (s > 0 && totalMins === 0) return `${s}s`;
  const hrs = Math.floor(totalMins / 60);
  const mins = totalMins % 60;
  if (hrs > 0 && mins > 0) return `${hrs}h ${mins}m`;
  if (hrs > 0) return `${hrs}h`;
  return `${totalMins}m`;
}

function playTimerChime() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const notes = [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = ctx.currentTime + i * 0.14;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(0.14, start + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + 0.48);
    });
  } catch {
    // ignore WebAudio restrictions
  }
}

function setTimerState(nextState) {
  state.timerState = nextState;
  state.timerClientSyncedAt = Date.now();
}

function computeLiveTimerValues() {
  const t = state.timerState;
  if (!t || !t.active) {
    const isCd = state.timerDraft.mode === "countdown";
    const planned = Math.max(60, Math.round((Number(state.timerDraft.focusMins) || 25) * 60));
    return {
      active: false,
      paused: false,
      mode: state.timerDraft.mode,
      phase: "focus",
      elapsed: 0,
      remaining: isCd ? planned : 0,
      displaySeconds: isCd ? planned : 0,
      targetSeconds: planned,
      progress: 1,
    };
  }

  let baseElapsed = Number(t.elapsed_seconds ?? t.accumulated_seconds ?? 0);
  if (!t.paused && t.started_at_epoch != null && t.server_epoch != null) {
    const runningSecs = Math.max(0, Number(t.server_epoch) - Number(t.started_at_epoch));
    baseElapsed = Number(t.accumulated_seconds || 0) + runningSecs;
  }
  let elapsed = Math.floor(Math.max(0, baseElapsed));
  if (!t.paused) {
    const deltaSec = Math.max(0, (Date.now() - state.timerClientSyncedAt) / 1000);
    elapsed = Math.floor(Math.max(0, baseElapsed + deltaSec));
  }

  if (t.mode === "countdown") {
    const target = Math.max(1, Number(t.target_seconds || 1));
    const remaining = Math.max(0, target - elapsed);
    return {
      active: true,
      paused: Boolean(t.paused),
      mode: "countdown",
      phase: t.phase || "focus",
      elapsed,
      remaining,
      displaySeconds: remaining,
      targetSeconds: target,
      progress: Math.min(1, Math.max(0, remaining / target)),
    };
  }

  return {
    active: true,
    paused: Boolean(t.paused),
    mode: "stopwatch",
    phase: "focus",
    elapsed,
    remaining: null,
    displaySeconds: elapsed,
    targetSeconds: 0,
    progress: (elapsed % 60) / 60,
  };
}

function updateTimerDomInPlace() {
  const live = computeLiveTimerValues();
  const clockStr = formatClock(live.displaySeconds);

  const pill = document.getElementById("top-timer-pill");
  const pillReadout = document.getElementById("top-timer-readout");
  const pillSubj = document.getElementById("top-timer-subject");
  if (pill && pillReadout && pillSubj) {
    pill.classList.toggle("hidden", !live.active);
    pill.classList.toggle("paused", live.active && live.paused);
    pill.classList.toggle("break", live.active && live.phase === "break");
    pillReadout.textContent = clockStr;
    const subj = state.timerState?.task_title
      ? state.timerState.task_title.slice(0, 28)
      : (state.timerState?.subject || "Study");
    pillSubj.textContent = live.phase === "break" ? "Break" : subj;
  }

  const clockEl = document.getElementById("timer-clock-text");
  const phaseEl = document.getElementById("timer-phase-badge");
  const ringEl = document.getElementById("timer-ring-fg");
  if (clockEl) clockEl.textContent = clockStr;
  if (phaseEl) {
    if (!live.active) {
      phaseEl.textContent = live.mode === "countdown" ? "Ready · Focus Countdown" : "Ready · Stopwatch";
    } else if (live.paused) {
      phaseEl.textContent = live.phase === "break" ? "Break Paused" : "Paused";
    } else if (live.phase === "break") {
      phaseEl.textContent = "Break Time";
    } else {
      phaseEl.textContent = live.mode === "stopwatch" ? "Stopwatch Running" : "Deep Focus";
    }
  }
  if (ringEl) {
    const offset = TIMER_RING_CIRC * (1 - live.progress);
    ringEl.style.strokeDashoffset = `${offset.toFixed(2)}`;
    ringEl.classList.toggle("break", live.active && live.phase === "break");
    ringEl.classList.toggle("paused", live.active && live.paused);
  }

  // Live Today's Study totals across Timer, Hub, and Tasks views
  const isLiveFocus = live.active && live.phase === "focus";
  const liveAdd = isLiveFocus ? Math.max(0, live.elapsed || 0) : 0;
  const totalTodayLive = (state.studyLoggedTodaySeconds || 0) + liveAdd;
  const liveBadge = isLiveFocus && liveAdd > 0
    ? ` <span class="badge badge-accent">(+${esc(formatDurationHuman(liveAdd))} live)</span>`
    : "";
  const timerTodayVal = document.getElementById("timer-today-focus-val");
  if (timerTodayVal) {
    timerTodayVal.innerHTML = `${esc(formatDurationHuman(totalTodayLive))} <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${state.studyTodaySessionsCount || 0} saved)</span>${liveBadge}`;
  }
  const hubStudyVal = document.getElementById("hub-study-today-val");
  if (hubStudyVal) {
    const wkHrs = state.dashboard?.study?.week_hours || 0;
    hubStudyVal.innerHTML = `${esc(formatDurationHuman(totalTodayLive))} <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${wkHrs}h / 7d)</span>${liveBadge}`;
  }
  const tasksStudyVal = document.getElementById("tasks-study-today-val");
  if (tasksStudyVal) {
    tasksStudyVal.innerHTML = `${esc(formatDurationHuman(totalTodayLive))} <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${state.studyTodaySessionsCount || 0} sessions)</span>${liveBadge}`;
  }

  if (
    live.active &&
    !live.paused &&
    live.mode === "countdown" &&
    live.remaining <= 0 &&
    !state.timerCompleting
  ) {
    state.timerCompleting = true;
    playTimerChime();
    api("/api/timer/control", {
      method: "POST",
      body: { action: "complete", start_break: true },
    })
      .then(async (res) => {
        setTimerState(res.state);
        if (res.stats) {
          state.studyLoggedTodaySeconds = Number(res.stats.today_logged_seconds ?? res.stats.today_seconds ?? 0);
          state.studyTodaySessionsCount = Number(res.stats.today_sessions_count || 0);
        }
        updateTimerDomInPlace();
        if (res.logged_session) {
          const msg = res.state.active
            ? `Logged ${res.logged_session.duration_minutes}m (${res.logged_session.subject}). Break started.`
            : `Logged ${res.logged_session.duration_minutes}m (${res.logged_session.subject}).`;
          toast(msg, "success");
        } else {
          toast("Break finished — ready for your next focus block.", "info");
        }
        await renderCurrentView();
      })
      .catch(() => {
        // ignore transient errors; ticker will recover on next sync
      })
      .finally(() => {
        state.timerCompleting = false;
      });
  }
}

function ensureTimerTicker() {
  if (state.timerTickId) return;
  state.timerTickId = setInterval(updateTimerDomInPlace, 500);
}

async function syncTimerState() {
  try {
    const data = await api("/api/timer/state");
    setTimerState(data.state);
    if (data.stats) {
      state.studyLoggedTodaySeconds = Number(data.stats.today_logged_seconds ?? data.stats.today_seconds ?? 0);
      state.studyTodaySessionsCount = Number(data.stats.today_sessions_count || 0);
    }
    ensureTimerTicker();
    updateTimerDomInPlace();
  } catch {
    // ignore
  }
}

async function renderTimer() {
  const [timerData, tasksRes, notesRes] = await Promise.all([
    api("/api/timer"),
    api("/api/tasks?list_type=daily&include_done=false"),
    api("/api/notes"),
  ]);
  setTimerState(timerData.state);
  state.studyData = timerData;
  ensureTimerTicker();

  const t = timerData.state;
  const stats = timerData.stats || {};
  state.studyLoggedTodaySeconds = Number(stats.today_logged_seconds ?? stats.today_seconds ?? 0);
  state.studyTodaySessionsCount = Number(stats.today_sessions_count || 0);
  const sessions = timerData.sessions || [];
  const openTasks = tasksRes.items || [];
  const notes = notesRes.items || [];
  const subjects = stats.subjects || ["Study", "Lectures", "Coding", "Projects", "Art", "Reading", "Research"];

  if (t.active) {
    state.timerDraft.mode = t.mode || "countdown";
    state.timerDraft.subject = t.subject || "Study";
    state.timerDraft.topic = t.topic || "";
    state.timerDraft.taskId = t.task_id ? String(t.task_id) : "";
    state.timerDraft.noteId = t.note_id ? String(t.note_id) : "";
    state.timerDraft.notes = t.notes || "";
  }

  const draft = state.timerDraft;
  const live = computeLiveTimerValues();
  const maxDaySecs = Math.max(60, ...(stats.daily_breakdown || []).map((d) => d.seconds || 0));

  const el = document.getElementById("view-timer");
  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Focus Timer</h1>
        <p class="view-sub">Countdown or open stopwatch linked to your tasks and notes</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="timer-voice-hint" type="button" class="btn btn-ghost btn-sm" title="Try speaking commands">
          Voice tips
        </button>
      </div>
    </div>

    <div class="stat-strip">
      <div class="stat-card">
        <span class="stat-label">Today's Focus</span>
        <span id="timer-today-focus-val" class="stat-value text-accent">${esc(formatDurationHuman(stats.today_seconds || 0))} <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${stats.today_sessions_count || 0} sessions)</span></span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Last 7 Days</span>
        <span class="stat-value text-gym">${stats.week_hours || 0}h <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${esc(formatDurationHuman(stats.week_seconds || 0))})</span></span>
      </div>
      <div class="stat-card">
        <span class="stat-label">Study Streak</span>
        <span class="stat-value text-art">${stats.streak_days || 0}d</span>
      </div>
      <div class="stat-card">
        <span class="stat-label">All-Time Logged</span>
        <span class="stat-value">${stats.total_hours || 0}h <span class="text-muted" style="font-size:12.5px;font-weight:500;">(${stats.total_sessions || 0} total)</span></span>
      </div>
    </div>

    <div class="timer-layout">
      <!-- Left: Interactive Clock, Presets & Session Tagging -->
      <div class="card timer-hero-card">
        <datalist id="study-subjects-datalist">
          ${subjects.map((s) => `<option value="${esc(s)}"></option>`).join("")}
        </datalist>

        ${
          !t.active
            ? `
              <div class="editor-mode-tabs" style="align-self:center;">
                <button type="button" class="mode-tab ${draft.mode === "countdown" ? "active" : ""}" data-timer-mode="countdown">Countdown</button>
                <button type="button" class="mode-tab ${draft.mode === "stopwatch" ? "active" : ""}" data-timer-mode="stopwatch">Stopwatch</button>
              </div>
              ${
                draft.mode === "countdown"
                  ? `
                    <div class="timer-presets">
                      <button type="button" class="mode-pill ${draft.focusMins === 25 && draft.breakMins === 5 ? "active" : ""}" data-preset-focus="25" data-preset-break="5">25 / 5</button>
                      <button type="button" class="mode-pill ${draft.focusMins === 30 && draft.breakMins === 5 ? "active" : ""}" data-preset-focus="30" data-preset-break="5">30 / 5</button>
                      <button type="button" class="mode-pill ${draft.focusMins === 50 && draft.breakMins === 10 ? "active" : ""}" data-preset-focus="50" data-preset-break="10">50 / 10</button>
                      <button type="button" class="mode-pill ${draft.focusMins === 60 && draft.breakMins === 10 ? "active" : ""}" data-preset-focus="60" data-preset-break="10">60 / 10</button>
                      <button type="button" class="mode-pill ${draft.focusMins === 90 && draft.breakMins === 15 ? "active" : ""}" data-preset-focus="90" data-preset-break="15">90 / 15</button>
                    </div>
                    <div class="field-row" style="justify-content:center;">
                      <label style="font-size:12px;color:var(--muted);">Focus (min)
                        <input id="timer-custom-focus" class="input" type="number" min="1" max="360" value="${esc(draft.focusMins)}" style="width:76px;margin-left:4px;padding:5px 8px;" />
                      </label>
                      <label style="font-size:12px;color:var(--muted);">Break (min)
                        <input id="timer-custom-break" class="input" type="number" min="0" max="90" value="${esc(draft.breakMins)}" style="width:72px;margin-left:4px;padding:5px 8px;" />
                      </label>
                    </div>`
                  : `<div style="text-align:center;font-size:12.5px;color:var(--muted);">Open-ended study block — counts up until you finish &amp; save.</div>`
              }
            `
            : ""
        }

        <div class="timer-ring-wrap">
          <svg class="timer-svg" viewBox="0 0 220 220">
            <circle class="timer-ring-bg" cx="110" cy="110" r="96"></circle>
            <circle id="timer-ring-fg" class="timer-ring-fg ${t.active && t.phase === "break" ? "break" : ""} ${t.active && t.paused ? "paused" : ""}" cx="110" cy="110" r="96" style="stroke-dashoffset:${(TIMER_RING_CIRC * (1 - live.progress)).toFixed(2)}"></circle>
          </svg>
          <div class="timer-ring-center">
            <div id="timer-clock-text" class="timer-clock-text">${esc(formatClock(live.displaySeconds))}</div>
            <div id="timer-phase-badge" class="timer-phase-badge">${t.active ? (t.paused ? "Paused" : t.phase === "break" ? "Break Time" : "Deep Focus") : "Ready"}</div>
          </div>
        </div>

        <div class="timer-controls-row">
          ${
            !t.active
              ? `<button id="timer-start-btn" type="button" class="btn btn-primary" style="min-width:160px;">Start ${draft.mode === "stopwatch" ? "Stopwatch" : "Focus"}</button>`
              : `
                ${
                  t.paused
                    ? `<button id="timer-resume-btn" type="button" class="btn btn-primary">Resume</button>`
                    : `<button id="timer-pause-btn" type="button" class="btn btn-art">Pause</button>`
                }
                ${
                  t.phase === "focus"
                    ? `<button id="timer-stop-btn" type="button" class="btn btn-gym">Finish &amp; Save</button>`
                    : `<button id="timer-skip-break-btn" type="button" class="btn btn-primary">Skip Break</button>`
                }
                <button id="timer-reset-btn" type="button" class="btn btn-danger btn-sm">Discard</button>
              `
          }
        </div>

        ${
          t.active && (t.task_id || t.note_id)
            ? `
              <div class="timer-active-context">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                  <div style="font-size:12.5px;">
                    ${t.task_title ? `<strong>Focusing:</strong> ${esc(t.task_title)}` : ""}
                    ${t.task_title ? " · " : ""}
                    ${
                      t.note_id
                        ? `<span class="text-accent">Note: ${esc(t.note_title)}</span>`
                        : `<span class="text-muted">Auto-creates &amp; links task note on first save</span>`
                    }
                  </div>
                  ${
                    t.note_id
                      ? `<button id="timer-ctx-open-note" type="button" class="btn btn-xs btn-ghost">Open Note</button>`
                      : ""
                  }
                </div>
                <div style="font-size:11.5px;color:var(--muted);">
                  <code>Ctrl+Shift+Space</code> voice notes automatically save into this active task's note
                </div>
                <form id="timer-quick-note-form" class="inline-form" style="margin:0;">
                  <input id="timer-quick-note-input" class="input grow" type="text" placeholder="Save note or research follow-up to this active task…" required />
                  <label style="display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:var(--muted);cursor:pointer;">
                    <input id="timer-quick-note-chk" type="checkbox" /> Research item
                  </label>
                  <button type="submit" class="btn btn-xs btn-primary">Save Note</button>
                </form>
              </div>
            `
            : ""
        }

        <div class="timer-subject-pills">
          ${subjects
            .slice(0, 8)
            .map(
              (s) =>
                `<button type="button" class="mode-pill ${draft.subject.toLowerCase() === s.toLowerCase() ? "active" : ""}" data-pick-subj="${esc(s)}">${esc(s)}</button>`
            )
            .join("")}
        </div>

        <div class="field-group" style="margin-bottom:0;">
          <label class="field-label">Subject &amp; Topic</label>
          <div class="field-row">
            <input id="timer-subject-input" class="input" type="text" list="study-subjects-datalist" value="${esc(draft.subject)}" placeholder="Subject" style="max-width:140px;" />
            <input id="timer-topic-input" class="input" type="text" value="${esc(draft.topic)}" placeholder="What are you studying? e.g. Lecture 4 ResNets" />
          </div>
        </div>

        <div class="field-group" style="margin-bottom:0;">
          <label class="field-label">Link Task &amp; Note (Optional)</label>
          <div class="field-row" style="margin-bottom:6px;">
            <select id="timer-task-select">
              <option value="">No linked task</option>
              ${openTasks
                .map(
                  (tk) =>
                    `<option value="${tk.id}" ${String(tk.id) === String(draft.taskId) ? "selected" : ""}>${esc(tk.title)}</option>`
                )
                .join("")}
            </select>
          </div>
          <div class="field-row">
            <select id="timer-note-select">
              <option value="">No linked note</option>
              ${notes
                .map(
                  (nt) =>
                    `<option value="${nt.id}" ${String(nt.id) === String(draft.noteId) ? "selected" : ""}>${esc(nt.title)}${nt.folder ? ` (${esc(nt.folder)})` : ""}</option>`
                )
                .join("")}
            </select>
            ${
              draft.noteId
                ? `<button id="timer-open-linked-note" type="button" class="btn btn-ghost btn-sm" title="Open linked note">Open</button>`
                : ""
            }
          </div>
        </div>

        <div class="field-group" style="margin-bottom:0;">
          <label class="field-label">Session Notes</label>
          <textarea id="timer-notes-input" rows="2" style="min-height:60px;" placeholder="Key takeaways, stopping point, or follow-ups…">${esc(draft.notes)}</textarea>
        </div>
      </div>

      <!-- Right: 7-Day Activity, Subject Breakdown, Manual Logger & Session History -->
      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Last 7 Days &amp; Subjects</h2>
            <span class="badge badge-accent">${stats.week_hours || 0}h this week</span>
          </div>
          <div class="timer-week-bars">
            ${(stats.daily_breakdown || [])
              .map((d) => {
                const pct = d.seconds > 0 ? Math.max(8, Math.round((d.seconds / maxDaySecs) * 100)) : 3;
                const dayLbl = formatTodayLabel(d.date).split(",")[0];
                return `
                  <div class="timer-day-col" title="${esc(d.date)}: ${esc(formatDurationHuman(d.seconds))}">
                    <span class="timer-day-val">${d.seconds > 0 ? esc(formatDurationHuman(d.seconds)) : "–"}</span>
                    <div class="timer-day-bar-wrap">
                      <div class="timer-day-bar" style="height:${pct}%;opacity:${d.seconds > 0 ? 1 : 0.25};"></div>
                    </div>
                    <span class="timer-day-lbl">${esc(dayLbl)}</span>
                  </div>`;
              })
              .join("")}
          </div>
          ${
            stats.by_subject && stats.by_subject.length
              ? `<div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:12px;">
                  ${stats.by_subject
                    .map(
                      (s) =>
                        `<span class="badge badge-accent">${esc(s.subject)}: ${esc(formatDurationHuman(s.seconds))} (${s.sessions})</span>`
                    )
                    .join("")}
                </div>`
              : ""
          }
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Session History</h2>
            <span class="badge">${sessions.length} recent</span>
          </div>
          <form id="study-manual-form" class="inline-form">
            <input id="study-man-subject" class="input" type="text" list="study-subjects-datalist" value="Study" placeholder="Subject" style="width:115px;" required />
            <input id="study-man-topic" class="input grow" type="text" placeholder="Topic (e.g. Lecture 3 notes)" />
            <input id="study-man-mins" class="input" type="number" min="1" max="720" value="30" placeholder="Mins" style="width:82px;" required />
            <button type="submit" class="btn btn-primary btn-sm">+ Log</button>
          </form>

          <div class="item-list" style="max-height:360px;overflow-y:auto;">
            ${
              sessions.length
                ? sessions
                    .map((s) => {
                      const modeLbl = s.mode === "stopwatch" ? "Stopwatch" : s.mode === "countdown" ? "Timer" : "Manual";
                      return `
                        <div class="list-row">
                          <div class="row-main">
                            <div class="row-title">
                              <span class="badge badge-accent">${esc(s.subject)}</span>
                              ${s.topic ? `<span>${esc(s.topic)}</span>` : ""}
                              <strong class="text-gym">${esc(formatDurationHuman(s.duration_seconds))}</strong>
                            </div>
                            <div class="row-meta">
                              <span>${modeLbl} · ${esc(s.date)}</span>
                              ${s.task_title ? `<button type="button" class="tag-chip" data-session-task="${s.task_id}">Task: ${esc(s.task_title)}</button>` : ""}
                              ${s.note_title ? `<button type="button" class="tag-chip" data-session-note="${s.note_id}">Note: ${esc(s.note_title)}</button>` : ""}
                              ${s.notes ? `<span>${esc(s.notes)}</span>` : ""}
                            </div>
                          </div>
                          <button type="button" class="btn btn-xs btn-danger" data-del-study="${s.id}" title="Delete session">✕</button>
                        </div>`;
                    })
                    .join("")
                : '<div class="empty-state">No study sessions recorded yet. Start a timer or log past study time above.</div>'
            }
          </div>
        </div>
      </div>
    </div>
  `;

  updateTimerDomInPlace();

  el.querySelector("#timer-voice-hint")?.addEventListener("click", () => {
    toast("Press Speak and say e.g. 'Start a 60 minute timer' or 'I studied 1 hour today'", "info");
  });

  // Idle mode & preset controls
  el.querySelectorAll("[data-timer-mode]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.timerDraft.mode = btn.dataset.timerMode;
      renderTimer();
    });
  });

  el.querySelectorAll("[data-preset-focus]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.timerDraft.focusMins = Number(btn.dataset.presetFocus);
      state.timerDraft.breakMins = Number(btn.dataset.presetBreak);
      renderTimer();
    });
  });

  const focusInput = el.querySelector("#timer-custom-focus");
  if (focusInput) {
    focusInput.addEventListener("input", () => {
      state.timerDraft.focusMins = Math.max(1, Number(focusInput.value) || 25);
      updateTimerDomInPlace();
    });
  }
  const breakInput = el.querySelector("#timer-custom-break");
  if (breakInput) {
    breakInput.addEventListener("input", () => {
      state.timerDraft.breakMins = Math.max(0, Number(breakInput.value) || 0);
    });
  }

  const syncMetaIfRunning = async () => {
    if (!t.active) return;
    try {
      const res = await api("/api/timer/control", {
        method: "POST",
        body: {
          action: "update_meta",
          subject: state.timerDraft.subject,
          topic: state.timerDraft.topic,
          task_id: state.timerDraft.taskId ? Number(state.timerDraft.taskId) : null,
          note_id: state.timerDraft.noteId ? Number(state.timerDraft.noteId) : null,
          notes: state.timerDraft.notes,
        },
      });
      setTimerState(res.state);
      updateTimerDomInPlace();
    } catch {
      // ignore
    }
  };

  el.querySelectorAll("[data-pick-subj]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.timerDraft.subject = btn.dataset.pickSubj;
      const inp = el.querySelector("#timer-subject-input");
      if (inp) inp.value = state.timerDraft.subject;
      el.querySelectorAll("[data-pick-subj]").forEach((b) =>
        b.classList.toggle("active", b.dataset.pickSubj === state.timerDraft.subject)
      );
      await syncMetaIfRunning();
    });
  });

  const subjEl = el.querySelector("#timer-subject-input");
  const topicEl = el.querySelector("#timer-topic-input");
  const taskEl = el.querySelector("#timer-task-select");
  const noteEl = el.querySelector("#timer-note-select");
  const notesEl = el.querySelector("#timer-notes-input");

  subjEl?.addEventListener("input", () => {
    state.timerDraft.subject = subjEl.value;
  });
  subjEl?.addEventListener("change", syncMetaIfRunning);
  topicEl?.addEventListener("input", () => {
    state.timerDraft.topic = topicEl.value;
  });
  topicEl?.addEventListener("change", syncMetaIfRunning);
  taskEl?.addEventListener("change", async () => {
    state.timerDraft.taskId = taskEl.value;
    const selectedTask = openTasks.find((tk) => String(tk.id) === String(taskEl.value));
    if (selectedTask) {
      if (selectedTask.note_id) {
        state.timerDraft.noteId = String(selectedTask.note_id);
        if (noteEl) noteEl.value = String(selectedTask.note_id);
      } else {
        state.timerDraft.noteId = "";
        if (noteEl) noteEl.value = "";
      }
      if (!t.active) {
        if (!state.timerDraft.topic) {
          state.timerDraft.topic = selectedTask.title;
          if (topicEl) topicEl.value = selectedTask.title;
        }
        const m = inferTaskTimerMinutes(selectedTask);
        if (m) state.timerDraft.focusMins = m;
      }
    }
    await syncMetaIfRunning();
    renderTimer();
  });
  noteEl?.addEventListener("change", async () => {
    state.timerDraft.noteId = noteEl.value;
    await syncMetaIfRunning();
    renderTimer();
  });
  notesEl?.addEventListener("input", () => {
    state.timerDraft.notes = notesEl.value;
  });
  notesEl?.addEventListener("change", syncMetaIfRunning);

  el.querySelector("#timer-open-linked-note")?.addEventListener("click", () => {
    if (!state.timerDraft.noteId) return;
    state.notesFolder = "all";
    state.notesTag = "";
    state.notesQuery = "";
    state.noteDraft = null;
    state.activeNoteId = Number(state.timerDraft.noteId);
    state.noteEditorMode = "write";
    state.notePanelDetails = false;
    state.notePanelFormat = false;
    state.notePanelAi = false;
    switchView("notes");
  });

  el.querySelector("#timer-ctx-open-note")?.addEventListener("click", () => {
    const nid = state.timerState?.note_id || state.timerDraft.noteId;
    if (!nid) return;
    state.notesFolder = "all";
    state.notesTag = "";
    state.notesQuery = "";
    state.noteDraft = null;
    state.activeNoteId = Number(nid);
    state.noteEditorMode = "write";
    state.notePanelDetails = false;
    state.notePanelFormat = false;
    state.notePanelAi = false;
    switchView("notes");
  });

  el.querySelector("#timer-quick-note-form")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const inp = el.querySelector("#timer-quick-note-input");
    const chk = el.querySelector("#timer-quick-note-chk");
    const txt = inp?.value.trim() || "";
    if (!txt) return;
    const res = await api("/api/timer/quick-note", {
      method: "POST",
      body: { text: txt, as_checklist: Boolean(chk?.checked) },
    });
    if (res?.state) setTimerState(res.state);
    toast(`Saved to ${res?.note?.title || "task note"}`, "success");
    await renderTimer();
  });

  // Start / Pause / Resume / Finish & Save / Skip Break / Cancel controls
  el.querySelector("#timer-start-btn")?.addEventListener("click", async () => {
    const customFocusEl = el.querySelector("#timer-custom-focus");
    const customBreakEl = el.querySelector("#timer-custom-break");
    if (customFocusEl) {
      state.timerDraft.focusMins = Math.max(1, Number(customFocusEl.value) || 25);
    }
    if (customBreakEl) {
      state.timerDraft.breakMins = Math.max(0, Number(customBreakEl.value) || 0);
    }
    const res = await api("/api/timer/control", {
      method: "POST",
      body: {
        action: "start",
        mode: state.timerDraft.mode,
        duration_minutes: state.timerDraft.focusMins,
        break_minutes: state.timerDraft.breakMins,
        subject: state.timerDraft.subject || "Study",
        topic: state.timerDraft.topic || "",
        task_id: state.timerDraft.taskId ? Number(state.timerDraft.taskId) : null,
        note_id: state.timerDraft.noteId ? Number(state.timerDraft.noteId) : null,
        notes: state.timerDraft.notes || "",
      },
    });
    setTimerState(res.state);
    if (res.stats) {
      state.studyLoggedTodaySeconds = Number(res.stats.today_logged_seconds ?? res.stats.today_seconds ?? 0);
      state.studyTodaySessionsCount = Number(res.stats.today_sessions_count || 0);
    }
    const prevMsg = res.logged_session
      ? ` Auto-saved prior ${res.logged_session.duration_minutes}m (${res.logged_session.subject}).`
      : "";
    toast(`Focus timer started${prevMsg}`, "success");
    await renderTimer();
  });

  el.querySelector("#timer-pause-btn")?.addEventListener("click", async () => {
    const res = await api("/api/timer/control", { method: "POST", body: { action: "pause" } });
    setTimerState(res.state);
    await renderTimer();
  });

  el.querySelector("#timer-resume-btn")?.addEventListener("click", async () => {
    const res = await api("/api/timer/control", { method: "POST", body: { action: "resume" } });
    setTimerState(res.state);
    await renderTimer();
  });

  el.querySelector("#timer-stop-btn")?.addEventListener("click", async () => {
    const res = await api("/api/timer/control", {
      method: "POST",
      body: {
        action: "stop",
        save_session: true,
        notes: state.timerDraft.notes || "",
      },
    });
    setTimerState(res.state);
    if (res.stats) {
      state.studyLoggedTodaySeconds = Number(res.stats.today_logged_seconds ?? res.stats.today_seconds ?? 0);
      state.studyTodaySessionsCount = Number(res.stats.today_sessions_count || 0);
    }
    state.timerDraft.notes = "";
    if (res.logged_session) {
      toast(`Saved ${formatDurationHuman(res.logged_session.duration_seconds)} of ${res.logged_session.subject}`, "success");
    } else {
      toast("Timer stopped (under 1s — not saved)", "info");
    }
    await renderTimer();
  });

  el.querySelector("#timer-skip-break-btn")?.addEventListener("click", async () => {
    const res = await api("/api/timer/control", { method: "POST", body: { action: "skip_break" } });
    setTimerState(res.state);
    toast("Break skipped", "info");
    await renderTimer();
  });

  el.querySelector("#timer-reset-btn")?.addEventListener("click", async () => {
    const res = await api("/api/timer/control", { method: "POST", body: { action: "reset" } });
    setTimerState(res.state);
    toast("Timer cancelled", "info");
    await renderTimer();
  });

  // Manual past session logging
  el.querySelector("#study-manual-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const subj = el.querySelector("#study-man-subject").value.trim() || "Study";
    const topic = el.querySelector("#study-man-topic").value.trim();
    const mins = Number(el.querySelector("#study-man-mins").value || 0);
    if (mins <= 0) return;
    await api("/api/study/sessions", {
      method: "POST",
      body: {
        subject: subj,
        topic,
        duration_minutes: mins,
        mode: "manual",
        task_id: state.timerDraft.taskId ? Number(state.timerDraft.taskId) : null,
        note_id: state.timerDraft.noteId ? Number(state.timerDraft.noteId) : null,
      },
    });
    toast(`Logged ${mins}m of ${subj}`, "success");
    await renderTimer();
  });

  el.querySelectorAll("[data-session-task]").forEach((btn) => {
    btn.addEventListener("click", () => switchView("tasks"));
  });

  el.querySelectorAll("[data-session-note]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.notesFolder = "all";
      state.notesTag = "";
      state.notesQuery = "";
      state.noteDraft = null;
      state.activeNoteId = Number(btn.dataset.sessionNote);
      state.noteEditorMode = "write";
      state.notePanelDetails = false;
      state.notePanelFormat = false;
      state.notePanelAi = false;
      switchView("notes");
    });
  });

  el.querySelectorAll("[data-del-study]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/study/sessions/${btn.dataset.delStudy}`, { method: "DELETE" });
      toast("Session deleted", "info");
      await renderTimer();
    });
  });
}

// ---------------------------------------------------------------------------
// View 5: Watchlist & Playlists
// ---------------------------------------------------------------------------

const WATCHLIST_TYPE_ICONS = {
  playlist: "Playlist",
  video: "Video",
  course: "Course",
  podcast: "Podcast",
  article: "Article",
};

function nextWatchStatus(status) {
  if (status === "to_watch") return "watching";
  if (status === "watching") return "watched";
  return "to_watch";
}

function watchStatusBadge(status) {
  if (status === "watching") return '<span class="badge badge-accent">Watching</span>';
  if (status === "watched") return '<span class="badge badge-gym">Watched</span>';
  return '<span class="badge">To Watch</span>';
}

async function openExternalUrl(url) {
  if (!url) return;
  try {
    await api("/api/system/open-url", { method: "POST", body: { url } });
  } catch (err) {
    toast(err.message || "Could not open URL", "error");
  }
}

async function renderWatchlist() {
  const prevSearchEl = document.getElementById("watchlist-search-input");
  const restoreFocus = document.activeElement === prevSearchEl;
  const selStart = restoreFocus ? prevSearchEl.selectionStart : null;
  const selEnd = restoreFocus ? prevSearchEl.selectionEnd : null;

  const params = new URLSearchParams();
  if (state.watchlistStatus && state.watchlistStatus !== "all") {
    params.set("status", state.watchlistStatus);
  }
  if (state.watchlistType && state.watchlistType !== "all") {
    params.set("content_type", state.watchlistType);
  }
  if (state.watchlistQuery) {
    params.set("q", state.watchlistQuery);
  }

  const { items } = await api(`/api/watchlist?${params.toString()}`);
  state.watchlist = items || [];

  const el = document.getElementById("view-watchlist");
  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Watchlist</h1>
        <p class="view-sub">Save YouTube playlists, courses, talks, and articles — track progress or open notes</p>
      </div>
    </div>

    <div class="card" style="margin-bottom:16px;">
      <div class="card-header">
        <h2 class="card-title">Save Playlist or Link</h2>
        <span class="badge">Auto-fetches titles</span>
      </div>
      <form id="watchlist-add-form" style="display:flex;flex-direction:column;gap:8px;">
        <div class="field-row" style="flex-wrap:wrap;">
          <input id="wl-url-input" class="input" type="url" placeholder="Paste URL (e.g. https://www.youtube.com/playlist?list=...)" style="flex:2;min-width:240px;" />
          <button id="wl-fetch-btn" type="button" class="btn btn-ghost btn-sm">Auto-Fill</button>
          <input id="wl-title-input" class="input" type="text" placeholder="Title (auto-filled from link if left blank)" style="flex:2;min-width:220px;" />
        </div>
        <div class="field-row" style="flex-wrap:wrap;">
          <select id="wl-type-select" style="width:140px;">
            <option value="playlist">Playlist</option>
            <option value="course">Course</option>
            <option value="video">Video</option>
            <option value="podcast">Podcast</option>
            <option value="article">Article</option>
          </select>
          <input id="wl-category-input" class="input" type="text" placeholder="Category (AI, Coding, Art…)" style="width:160px;" />
          <input id="wl-total-input" class="input" type="number" min="0" placeholder="Episodes (opt)" style="width:130px;" />
          <input id="wl-tags-input" class="input" type="text" placeholder="Tags (comma-separated)" style="flex:1;min-width:150px;" />
          <button type="submit" class="btn btn-primary">+ Add</button>
        </div>
      </form>
    </div>

    <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;margin-bottom:12px;">
      <div class="tab-bar" style="margin-bottom:0;">
        ${[
          ["all", "All"],
          ["watching", "Watching"],
          ["to_watch", "To Watch"],
          ["watched", "Watched"],
        ]
          .map(
            ([val, lbl]) =>
              `<button type="button" class="tab-btn ${state.watchlistStatus === val ? "active" : ""}" data-wl-status="${val}">${lbl}</button>`
          )
          .join("")}
      </div>

      <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;">
        <select id="wl-filter-type" style="padding:5px 9px;font-size:12.5px;">
          <option value="all" ${state.watchlistType === "all" ? "selected" : ""}>All Types</option>
          <option value="playlist" ${state.watchlistType === "playlist" ? "selected" : ""}>Playlists</option>
          <option value="course" ${state.watchlistType === "course" ? "selected" : ""}>Courses</option>
          <option value="video" ${state.watchlistType === "video" ? "selected" : ""}>Videos</option>
          <option value="podcast" ${state.watchlistType === "podcast" ? "selected" : ""}>Podcasts</option>
          <option value="article" ${state.watchlistType === "article" ? "selected" : ""}>Articles</option>
        </select>
        <input id="watchlist-search-input" class="input" type="search" placeholder="Search saved links…" value="${esc(state.watchlistQuery)}" style="width:210px;padding:6px 10px;font-size:12.5px;" />
      </div>
    </div>

    <div class="watchlist-grid">
      ${
        items.length
          ? items
              .map((w) => {
                const hasTotal = w.progress_total > 0;
                const pct = hasTotal ? Math.min(100, Math.round((w.progress_current / w.progress_total) * 100)) : 0;
                return `
                  <div class="watch-card ${esc(w.status)}">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap;">
                      <div style="display:flex;gap:5px;flex-wrap:wrap;">
                        <span class="badge">${WATCHLIST_TYPE_ICONS[w.content_type] || esc(w.content_type)}</span>
                        ${w.source ? `<span class="badge badge-accent">${esc(w.source)}</span>` : ""}
                        ${w.category ? `<span class="badge">${esc(w.category)}</span>` : ""}
                      </div>
                      ${watchStatusBadge(w.status)}
                    </div>

                    <div>
                      ${
                        w.url
                          ? `<button type="button" class="watch-link-btn" data-open-url="${esc(w.url)}" title="Open in browser">${esc(w.title)}</button>
                             <div class="watch-url-line" title="${esc(w.url)}">${esc(w.url)}</div>`
                          : `<div style="font-size:15px;font-weight:700;">${esc(w.title)}</div>`
                      }
                    </div>

                    ${
                      hasTotal
                        ? `
                          <div>
                            <div style="display:flex;align-items:center;justify-content:space-between;font-size:12px;color:var(--muted);margin-bottom:4px;">
                              <span>Progress: <strong>${w.progress_current} / ${w.progress_total}</strong> (${pct}%)</span>
                              <span style="display:inline-flex;gap:4px;">
                                <button type="button" class="btn btn-xs btn-ghost" data-wl-step="${w.id}" data-cur="${w.progress_current}" data-tot="${w.progress_total}" data-delta="-1">−1</button>
                                <button type="button" class="btn btn-xs btn-ghost" data-wl-step="${w.id}" data-cur="${w.progress_current}" data-tot="${w.progress_total}" data-delta="1">+1</button>
                              </span>
                            </div>
                            <div class="progress-bar"><div class="progress-fill" style="width:${pct}%"></div></div>
                          </div>`
                        : ""
                    }

                    ${w.notes ? `<div style="font-size:12.5px;color:var(--muted)">${esc(w.notes)}</div>` : ""}
                    ${
                      w.tags && w.tags.length
                        ? `<div class="row-meta">${w.tags.map((t) => `<span class="badge">#${esc(t)}</span>`).join("")}</div>`
                        : ""
                    }

                    <div class="watch-actions">
                      ${
                        w.url
                          ? `<button type="button" class="btn btn-xs btn-primary" data-open-url="${esc(w.url)}">Open</button>`
                          : ""
                      }
                      <button type="button" class="btn btn-xs btn-ghost" data-wl-timer="${w.id}" title="Start study timer for this">Study</button>
                      <button type="button" class="btn btn-xs btn-ghost" data-wl-note="${w.id}" title="Open or create structured note">${w.note_id ? "Open Note" : "+ Note"}</button>
                      <button type="button" class="btn btn-xs btn-ghost" data-wl-cycle="${w.id}" data-cur-st="${esc(w.status)}">Status</button>
                      <button type="button" class="btn btn-xs btn-danger" style="margin-left:auto;" data-wl-del="${w.id}">✕</button>
                    </div>
                  </div>`;
              })
              .join("")
          : '<div class="card empty-state" style="grid-column:1 / -1;">No playlists or links saved yet. Paste any YouTube playlist, course, or article link above.</div>'
      }
    </div>
  `;

  const searchInput = el.querySelector("#watchlist-search-input");
  if (restoreFocus && searchInput) {
    searchInput.focus();
    if (selStart !== null && selEnd !== null) {
      searchInput.setSelectionRange(selStart, selEnd);
    }
  }

  let wlSearchTimer = null;
  searchInput.addEventListener("input", () => {
    state.watchlistQuery = searchInput.value;
    clearTimeout(wlSearchTimer);
    wlSearchTimer = setTimeout(() => renderWatchlist(), 180);
  });

  const urlInput = el.querySelector("#wl-url-input");
  const titleInput = el.querySelector("#wl-title-input");
  const typeSelect = el.querySelector("#wl-type-select");

  const autoFillFromUrl = async (forceToast = false) => {
    const rawUrl = urlInput.value.trim();
    if (!rawUrl || !/^https?:\/\//i.test(rawUrl)) return;
    const btn = el.querySelector("#wl-fetch-btn");
    if (btn) {
      btn.disabled = true;
      btn.textContent = "Fetching…";
    }
    try {
      const meta = await api("/api/watchlist/fetch-meta", {
        method: "POST",
        body: { url: rawUrl },
      });
      if (meta.title && !titleInput.value.trim()) {
        titleInput.value = meta.title;
      }
      if (meta.content_type) {
        typeSelect.value = meta.content_type;
      }
      if (forceToast) {
        toast(meta.fetched ? `Found: ${meta.title}` : "Detected link type & source", "info");
      }
    } catch (err) {
      if (forceToast) toast(err.message, "error");
    } finally {
      if (btn && document.body.contains(btn)) {
        btn.disabled = false;
        btn.textContent = "Auto-Fill";
      }
    }
  };

  el.querySelector("#wl-fetch-btn").addEventListener("click", () => autoFillFromUrl(true));
  urlInput.addEventListener("paste", () => setTimeout(() => autoFillFromUrl(false), 60));

  el.querySelector("#watchlist-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const url = urlInput.value.trim();
    const title = titleInput.value.trim();
    if (!url && !title) {
      toast("Enter a link URL or title.", "info");
      return;
    }
    await api("/api/watchlist", {
      method: "POST",
      body: {
        url,
        title,
        content_type: typeSelect.value,
        category: el.querySelector("#wl-category-input").value.trim(),
        progress_total: Number(el.querySelector("#wl-total-input").value || 0),
        tags: el.querySelector("#wl-tags-input").value.trim(),
      },
    });
    toast("Added to Watchlist", "success");
    await renderWatchlist();
  });

  el.querySelectorAll("[data-wl-status]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.watchlistStatus = btn.dataset.wlStatus;
      renderWatchlist();
    });
  });

  el.querySelector("#wl-filter-type").addEventListener("change", (e) => {
    state.watchlistType = e.target.value;
    renderWatchlist();
  });

  el.querySelectorAll("[data-open-url]").forEach((btn) => {
    btn.addEventListener("click", () => openExternalUrl(btn.dataset.openUrl));
  });

  el.querySelectorAll("[data-wl-step]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const id = btn.dataset.wlStep;
      const cur = Number(btn.dataset.cur || 0);
      const tot = Number(btn.dataset.tot || 0);
      const delta = Number(btn.dataset.delta || 0);
      const next = Math.max(0, tot > 0 ? Math.min(tot, cur + delta) : cur + delta);
      await api(`/api/watchlist/${id}`, {
        method: "PATCH",
        body: { progress_current: next },
      });
      await renderWatchlist();
    });
  });

  el.querySelectorAll("[data-wl-cycle]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const next = nextWatchStatus(btn.dataset.curSt);
      await api(`/api/watchlist/${btn.dataset.wlCycle}`, {
        method: "PATCH",
        body: { status: next },
      });
      await renderWatchlist();
    });
  });

  el.querySelectorAll("[data-wl-note]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const res = await api(`/api/watchlist/${btn.dataset.wlNote}/open-note`, { method: "POST" });
      state.notesFolder = "all";
      state.notesTag = "";
      state.notesQuery = "";
      state.noteDraft = null;
      state.activeNoteId = res.note.id;
      state.noteEditorMode = "write";
      state.notePanelDetails = false;
      state.notePanelFormat = false;
      state.notePanelAi = false;
      toast(res.created ? "Created linked study note" : "Opened linked note", "success");
      await switchView("notes");
    });
  });

  el.querySelectorAll("[data-wl-timer]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const w = state.watchlist.find((x) => x.id === Number(btn.dataset.wlTimer));
      if (!w) return;
      state.timerDraft.subject = w.category || (w.content_type === "course" || w.content_type === "playlist" ? "Lectures" : "Study");
      state.timerDraft.topic = w.title;
      state.timerDraft.noteId = w.note_id ? String(w.note_id) : "";
      await switchView("timer");
    });
  });

  el.querySelectorAll("[data-wl-del]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/watchlist/${btn.dataset.wlDel}`, { method: "DELETE" });
      toast("Removed from Watchlist", "info");
      await renderWatchlist();
    });
  });
}

// ---------------------------------------------------------------------------
// Reusable Monthly Activity Calendar
// ---------------------------------------------------------------------------

function buildCalendarHtml(summary, domain) {
  const [year, month] = summary.month.split("-").map(Number);
  const firstDay = new Date(year, month - 1, 1);
  const daysInMonth = new Date(year, month, 0).getDate();
  const startDow = firstDay.getDay(); // 0=Sun..6=Sat
  const monthLabel = firstDay.toLocaleDateString(undefined, { month: "long", year: "numeric" });
  const today = localTodayStr();
  const activeDates = new Set(summary.all_dates || []);
  const activeClass = domain === "gym" ? "active-gym" : "active-art";

  const cells = [];
  for (let i = 0; i < startDow; i += 1) {
    cells.push('<div class="cal-day empty"></div>');
  }
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${summary.month}-${String(day).padStart(2, "0")}`;
    const isToday = iso === today ? "today" : "";
    const isActive = activeDates.has(iso) ? activeClass : "";
    cells.push(
      `<button type="button" class="cal-day ${isToday} ${isActive}" data-cal-date="${iso}" title="Click to toggle ${iso}">${day}</button>`
    );
  }

  return `
    <div class="calendar-header">
      <button type="button" class="btn btn-xs btn-ghost" data-cal-nav="-1">◀</button>
      <strong>${esc(monthLabel)}</strong>
      <button type="button" class="btn btn-xs btn-ghost" data-cal-nav="1">▶</button>
    </div>
    <div class="calendar-grid">
      <div class="cal-dow">Sun</div>
      <div class="cal-dow">Mon</div>
      <div class="cal-dow">Tue</div>
      <div class="cal-dow">Wed</div>
      <div class="cal-dow">Thu</div>
      <div class="cal-dow">Fri</div>
      <div class="cal-dow">Sat</div>
      ${cells.join("")}
    </div>
    <div class="row-meta" style="margin-top:10px;justify-content:space-between;">
      <span>This month: <strong>${summary.month_count}</strong> days</span>
      <span>Streak: <strong>${summary.streak}</strong> days</span>
      <span>All-time: <strong>${summary.total_count}</strong> days</span>
    </div>
  `;
}

// ---------------------------------------------------------------------------
// View 4: Gym Tracker (Simple Days + Exercises/Reps/Weight)
// ---------------------------------------------------------------------------

async function renderGym() {
  const [cal, exData, logsData] = await Promise.all([
    api(`/api/activity-days?domain=gym&month=${encodeURIComponent(state.gymMonth)}`),
    api("/api/gym/exercises"),
    api(
      `/api/gym/logs?limit=80${
        state.gymFilterExercise ? `&exercise=${encodeURIComponent(state.gymFilterExercise)}` : ""
      }`
    ),
  ]);

  const exercises = exData.items || [];
  const logs = logsData.items || [];
  const defaultUnit = state.settings?.weight_unit || "kg";
  const today = localTodayStr();

  const el = document.getElementById("view-gym");
  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Gym</h1>
        <p class="view-sub">Track workout days, exercises, sets, reps, and weights</p>
      </div>
      <button id="gym-today-btn" class="btn btn-gym ${cal.today_active ? "active" : ""}">
        ${cal.today_active ? "✓ Went to Gym Today" : "Mark Gym Today"}
      </button>
    </div>

    <div class="grid-sidebar">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Gym Days</h2>
        </div>
        ${buildCalendarHtml(cal, "gym")}
      </div>

      <div style="display:flex;flex-direction:column;gap:14px;">
        <div class="card">
          <div class="card-header">
            <h2 class="card-title">Log Exercise</h2>
          </div>
          <form id="gym-log-form" class="inline-form">
            <input id="gym-ex-input" class="input grow" list="gym-exercise-list" type="text" placeholder="Exercise (e.g. Bench Press)" required />
            <datalist id="gym-exercise-list">
              ${exercises.map((e) => `<option value="${esc(e.exercise)}"></option>`).join("")}
            </datalist>
            <input id="gym-sets" class="input" type="number" min="1" value="3" title="Sets" style="width:70px" />
            <span style="color:var(--muted)">×</span>
            <input id="gym-reps" class="input" type="number" min="0" value="10" title="Reps" style="width:70px" />
            <input id="gym-weight" class="input" type="number" step="0.5" placeholder="Weight" style="width:92px" />
            <select id="gym-unit" style="width:70px">
              <option value="kg" ${defaultUnit === "kg" ? "selected" : ""}>kg</option>
              <option value="lbs" ${defaultUnit === "lbs" ? "selected" : ""}>lbs</option>
            </select>
            <input id="gym-date" class="input" type="date" value="${today}" />
            <input id="gym-notes" class="input grow" type="text" placeholder="Short note (optional)" />
            <button type="submit" class="btn btn-primary">Log Set</button>
          </form>

          ${
            exercises.length
              ? `
            <div style="margin-top:8px;">
              <div class="field-label" style="margin-bottom:6px;">Personal Bests &amp; 1-Click Repeat Last</div>
              <div style="display:flex;gap:8px;flex-wrap:wrap;">
                ${exercises
                  .slice(0, 12)
                  .map((e) => {
                    const pb =
                      e.max_weight !== null
                        ? `${e.max_weight}${e.max_weight_unit}`
                        : `${e.max_reps} reps`;
                    const lastTxt =
                      e.last_weight !== null
                        ? `${e.last_sets}×${e.last_reps} @ ${e.last_weight}${e.last_unit}`
                        : `${e.last_sets}×${e.last_reps}`;
                    return `
                    <div class="list-row" style="padding:6px 10px;gap:8px;">
                      <button type="button" class="btn btn-xs btn-ghost" data-gym-filter="${esc(e.exercise)}" title="Filter logs for ${esc(e.exercise)}">
                        <strong>${esc(e.exercise)}</strong> · PR ${esc(pb)}
                      </button>
                      <button type="button" class="btn btn-xs btn-gym" data-gym-repeat='${esc(JSON.stringify(e))}' title="Log ${esc(lastTxt)} for today">
                        + ${esc(lastTxt)}
                      </button>
                    </div>`;
                  })
                  .join("")}
              </div>
            </div>`
              : ""
          }
        </div>

        <div class="card">
          <div class="card-header">
            <h2 class="card-title">
              Recent Exercise Logs
              ${state.gymFilterExercise ? `<span class="badge badge-gym">${esc(state.gymFilterExercise)}</span>` : ""}
            </h2>
            ${
              state.gymFilterExercise
                ? '<button id="gym-clear-filter" class="btn btn-xs btn-ghost">Show All</button>'
                : ""
            }
          </div>
          <div class="item-list">
            ${
              logs.length
                ? logs
                    .map((g) => {
                      const wTxt =
                        g.weight !== null ? `${g.weight}${g.unit}` : "bodyweight";
                      return `
                    <div class="list-row">
                      <span class="badge badge-gym">${esc(g.date)}</span>
                      <div class="row-main">
                        <div class="row-title">${esc(g.exercise)} — ${g.sets}×${g.reps} @ ${esc(wTxt)}</div>
                        ${g.notes ? `<div class="row-meta">${esc(g.notes)}</div>` : ""}
                      </div>
                      <button class="btn btn-xs btn-danger" data-del-gym="${g.id}" title="Delete log">✕</button>
                    </div>`;
                    })
                    .join("")
                : '<div class="empty-state">No gym exercises logged yet. Log your first set above!</div>'
            }
          </div>
        </div>
      </div>
    </div>
  `;

  el.querySelector("#gym-today-btn").addEventListener("click", async () => {
    await api("/api/activity-days", { method: "POST", body: { domain: "gym" } });
    await renderGym();
  });

  el.querySelectorAll("[data-cal-nav]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.gymMonth = shiftMonth(state.gymMonth, Number(btn.dataset.calNav));
      await renderGym();
    });
  });

  el.querySelectorAll("[data-cal-date]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api("/api/activity-days", {
        method: "POST",
        body: { domain: "gym", date: btn.dataset.calDate, mode: "toggle" },
      });
      await renderGym();
    });
  });

  el.querySelector("#gym-log-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const exercise = el.querySelector("#gym-ex-input").value.trim();
    if (!exercise) return;
    const rawWeight = el.querySelector("#gym-weight").value.trim();
    await api("/api/gym/logs", {
      method: "POST",
      body: {
        exercise,
        sets: Number(el.querySelector("#gym-sets").value || 1),
        reps: Number(el.querySelector("#gym-reps").value || 0),
        weight: rawWeight !== "" ? Number(rawWeight) : null,
        unit: el.querySelector("#gym-unit").value,
        date: el.querySelector("#gym-date").value || localTodayStr(),
        notes: el.querySelector("#gym-notes").value.trim(),
      },
    });
    toast(`Logged ${exercise}`, "success");
    await renderGym();
  });

  el.querySelectorAll("[data-gym-filter]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const name = btn.dataset.gymFilter;
      state.gymFilterExercise = state.gymFilterExercise === name ? "" : name;
      await renderGym();
    });
  });

  const clearBtn = el.querySelector("#gym-clear-filter");
  if (clearBtn) {
    clearBtn.addEventListener("click", async () => {
      state.gymFilterExercise = "";
      await renderGym();
    });
  }

  el.querySelectorAll("[data-gym-repeat]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const info = JSON.parse(btn.dataset.gymRepeat);
      await api("/api/gym/logs", {
        method: "POST",
        body: {
          exercise: info.exercise,
          sets: info.last_sets,
          reps: info.last_reps,
          weight: info.last_weight,
          unit: info.last_unit,
          date: localTodayStr(),
        },
      });
      toast(`Repeated ${info.exercise} for today`, "success");
      await renderGym();
    });
  });

  el.querySelectorAll("[data-del-gym]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/gym/logs/${btn.dataset.delGym}`, { method: "DELETE" });
      await renderGym();
    });
  });
}

// ---------------------------------------------------------------------------
// View 5: Hobbies Tracker (Unified Art + Gaming + Custom Categories)
// ---------------------------------------------------------------------------

async function renderHobbies() {
  const params = new URLSearchParams();
  if (state.hobbyCategory && state.hobbyCategory !== "all") {
    params.set("category", state.hobbyCategory);
  }
  if (state.hobbyStatus && state.hobbyStatus !== "all") {
    params.set("status", state.hobbyStatus);
  }
  const [hobbyData, cal] = await Promise.all([
    api(`/api/hobbies?${params.toString()}`),
    api(`/api/activity-days?domain=art&month=${encodeURIComponent(state.artMonth)}`),
  ]);

  state.hobbiesData = hobbyData;
  const items = hobbyData.items || [];
  const categories = hobbyData.categories || [];
  const counts = hobbyData.counts || { all: 0, active: 0, idea: 0, on_hold: 0, completed: 0 };

  const datalistCats = Array.from(
    new Set([
      ...categories.map((c) => c.name),
      "Art",
      "Gaming",
      "Reading",
      "Music",
      "Photography",
    ])
  );
  const defaultAddCat = state.hobbyCategory && state.hobbyCategory !== "all" ? state.hobbyCategory : "";

  const statusTabs = [
    { key: "all", label: "All" },
    { key: "active", label: "Active" },
    { key: "idea", label: "Ideas / Backlog" },
    { key: "on_hold", label: "On Hold" },
    { key: "completed", label: "Done" },
  ];

  const renderHobbyCard = (h) => {
    const key = `${h.source}:${h.id}`;
    const ratingSelectHtml =
      h.source !== "art"
        ? `<select data-hobby-rating="${esc(key)}" style="padding:4px 8px;font-size:12px;" title="Rating">
            <option value="">— /10</option>
            ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1]
              .map((n) => `<option value="${n}" ${h.rating === n ? "selected" : ""}>${n}/10</option>`)
              .join("")}
          </select>`
        : "";
    const uploadBtnHtml =
      h.source === "art"
        ? `<label class="btn btn-xs btn-ghost" style="cursor:pointer;">
            Ref Image
            <input type="file" accept="image/*" class="hidden" data-art-upload="${h.id}" />
          </label>`
        : "";

    return `
      <div class="card hobby-row" style="padding:13px 15px;">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;">
            <span class="badge ${hobbyCategoryBadgeClass(h.category)}">${esc(h.category)}</span>
            <strong style="font-size:14.5px;color:var(--text-strong);">${esc(h.title)}</strong>
            ${h.meta ? `<span class="badge">${esc(h.meta)}</span>` : ""}
          </div>
          <div class="row-actions">
            <select data-hobby-status="${esc(key)}" style="padding:4px 8px;font-size:12px;">
              <option value="active" ${h.status === "active" ? "selected" : ""}>Active</option>
              <option value="idea" ${h.status === "idea" ? "selected" : ""}>Idea / Backlog</option>
              <option value="on_hold" ${h.status === "on_hold" ? "selected" : ""}>On Hold</option>
              <option value="completed" ${h.status === "completed" ? "selected" : ""}>Done</option>
            </select>
            ${ratingSelectHtml}
            ${uploadBtnHtml}
            <button type="button" class="btn btn-xs btn-danger" data-del-hobby="${esc(key)}" title="Delete">✕</button>
          </div>
        </div>

        <div style="display:flex;gap:8px;align-items:center;">
          <input class="input grow" type="text" value="${esc(h.notes)}" placeholder="Notes, progress, platform details…" data-hobby-notes="${esc(key)}" />
          <button type="button" class="btn btn-xs btn-ghost" data-hobby-save="${esc(key)}">Save</button>
        </div>

        ${
          h.source === "art" && h.image_files && h.image_files.length
            ? `<div class="art-thumbs">
                ${h.image_files
                  .map(
                    (fname) => `
                  <div class="thumb-wrap">
                    <img src="/api/media/${encodeURIComponent(fname)}" alt="Reference image" data-open-img="/api/media/${encodeURIComponent(fname)}" />
                    <button type="button" class="thumb-del" data-del-art-img="${h.id}" data-fname="${esc(fname)}" title="Remove image">✕</button>
                  </div>`
                  )
                  .join("")}
              </div>`
            : ""
        }
      </div>`;
  };

  const el = document.getElementById("view-hobbies");
  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Hobbies</h1>
        <p class="view-sub">Art, gaming, and anything else you track in your free time</p>
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button id="hobby-cal-toggle" type="button" class="btn btn-ghost btn-sm ${state.hobbyShowCalendar ? "active" : ""}">
          ${state.hobbyShowCalendar ? "Hide Calendar" : `Drawing Calendar (${cal.month_count}d)`}
        </button>
        <button id="art-today-btn" type="button" class="btn btn-art ${cal.today_active ? "active" : ""}">
          ${cal.today_active ? "✓ Art logged" : "Mark Art today"}
        </button>
      </div>
    </div>

    ${
      state.hobbyShowCalendar
        ? `<div class="card hobby-art-drawer">
            <div class="card-header">
              <h2 class="card-title">Art Activity Calendar</h2>
            </div>
            ${buildCalendarHtml(cal, "art")}
          </div>`
        : ""
    }

    <div class="hobby-cat-bar">
      <button type="button" class="tab-btn ${state.hobbyCategory === "all" ? "active" : ""}" data-hobby-cat="all">
        All (${hobbyData.total_count ?? items.length})
      </button>
      ${categories
        .map(
          (c) => `
        <button type="button" class="tab-btn ${state.hobbyCategory.toLowerCase() === c.name.toLowerCase() ? "active" : ""}" data-hobby-cat="${esc(c.name)}">
          ${esc(c.name)} (${c.count})
        </button>`
        )
        .join("")}
    </div>

    <div class="tab-bar">
      ${statusTabs
        .map(
          (t) => `
        <button type="button" class="tab-btn ${state.hobbyStatus === t.key ? "active" : ""}" data-hobby-status-tab="${t.key}">
          ${t.label} (${counts[t.key] ?? 0})
        </button>`
        )
        .join("")}
    </div>

    <div class="card" style="margin-bottom:14px;">
      <datalist id="hobby-category-list">
        ${datalistCats.map((c) => `<option value="${esc(c)}"></option>`).join("")}
      </datalist>
      <form id="hobby-add-form" class="inline-form" style="margin-bottom:0;">
        <input id="hobby-title" class="input grow" type="text" placeholder="Add a piece, game, book, or project…" required />
        <input id="hobby-category" class="input" type="text" list="hobby-category-list" value="${esc(defaultAddCat)}" placeholder="Category (Art, Gaming, Reading…)" style="width:185px;" />
        <select id="hobby-status" style="width:130px;">
          <option value="active" selected>Active</option>
          <option value="idea">Idea / Backlog</option>
          <option value="on_hold">On Hold</option>
          <option value="completed">Done</option>
        </select>
        <input id="hobby-meta" class="input" type="text" placeholder="Platform / detail (opt)" style="width:155px;" />
        <select id="hobby-rating" style="width:88px;">
          <option value="">Rating</option>
          ${[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((n) => `<option value="${n}">${n}/10</option>`).join("")}
        </select>
        <input id="hobby-notes" class="input grow" type="text" placeholder="Notes (optional)" />
        <button type="submit" class="btn btn-primary btn-sm">Add</button>
      </form>
    </div>

    <div class="item-list">
      ${
        items.length
          ? items.map(renderHobbyCard).join("")
          : '<div class="card empty-state">Nothing in this filter yet. Add a piece, game, or any custom category above.</div>'
      }
    </div>
  `;

  el.querySelector("#hobby-cal-toggle").addEventListener("click", () => {
    state.hobbyShowCalendar = !state.hobbyShowCalendar;
    renderHobbies();
  });

  el.querySelector("#art-today-btn").addEventListener("click", async () => {
    await api("/api/activity-days", { method: "POST", body: { domain: "art" } });
    await renderHobbies();
  });

  el.querySelectorAll("[data-cal-nav]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.artMonth = shiftMonth(state.artMonth, Number(btn.dataset.calNav));
      await renderHobbies();
    });
  });

  el.querySelectorAll("[data-cal-date]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api("/api/activity-days", {
        method: "POST",
        body: { domain: "art", date: btn.dataset.calDate, mode: "toggle" },
      });
      await renderHobbies();
    });
  });

  el.querySelectorAll("[data-hobby-cat]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.hobbyCategory = btn.dataset.hobbyCat;
      await renderHobbies();
    });
  });

  el.querySelectorAll("[data-hobby-status-tab]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      state.hobbyStatus = btn.dataset.hobbyStatusTab;
      await renderHobbies();
    });
  });

  el.querySelector("#hobby-add-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const title = el.querySelector("#hobby-title").value.trim();
    if (!title) return;
    const category = el.querySelector("#hobby-category").value.trim() || "General";
    const rawRating = el.querySelector("#hobby-rating").value;
    await api("/api/hobbies", {
      method: "POST",
      body: {
        title,
        category,
        status: el.querySelector("#hobby-status").value,
        meta: el.querySelector("#hobby-meta").value.trim(),
        rating: rawRating ? Number(rawRating) : null,
        notes: el.querySelector("#hobby-notes").value.trim(),
      },
    });
    toast(`Added "${title}" to ${category}`, "success");
    await renderHobbies();
  });

  const parseKey = (k) => {
    const idx = k.indexOf(":");
    return { source: k.slice(0, idx), id: k.slice(idx + 1) };
  };

  el.querySelectorAll("[data-hobby-status]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      const { source, id } = parseKey(sel.dataset.hobbyStatus);
      await api(`/api/hobbies/${source}/${id}`, {
        method: "PATCH",
        body: { status: sel.value },
      });
      await renderHobbies();
    });
  });

  el.querySelectorAll("[data-hobby-rating]").forEach((sel) => {
    sel.addEventListener("change", async () => {
      const { source, id } = parseKey(sel.dataset.hobbyRating);
      await api(`/api/hobbies/${source}/${id}`, {
        method: "PATCH",
        body: { rating: sel.value ? Number(sel.value) : null },
      });
      await renderHobbies();
    });
  });

  const saveHobbyNote = async (key) => {
    const { source, id } = parseKey(key);
    const notesInput = el.querySelector(`[data-hobby-notes="${key}"]`);
    if (!notesInput) return;
    await api(`/api/hobbies/${source}/${id}`, {
      method: "PATCH",
      body: { notes: notesInput.value },
    });
    toast("Saved note", "success");
  };

  el.querySelectorAll("[data-hobby-save]").forEach((btn) => {
    btn.addEventListener("click", () => saveHobbyNote(btn.dataset.hobbySave));
  });

  el.querySelectorAll("[data-hobby-notes]").forEach((inp) => {
    inp.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        saveHobbyNote(inp.dataset.hobbyNotes);
      }
    });
  });

  el.querySelectorAll("[data-art-upload]").forEach((input) => {
    input.addEventListener("change", async () => {
      const file = input.files?.[0];
      if (!file) return;
      const form = new FormData();
      form.append("file", file);
      await api(`/api/art/${input.dataset.artUpload}/image`, {
        method: "POST",
        body: form,
      });
      toast("Reference image attached", "success");
      await renderHobbies();
    });
  });

  el.querySelectorAll("[data-open-img]").forEach((img) => {
    img.addEventListener("click", () => {
      document.getElementById("image-modal-img").src = img.dataset.openImg;
      document.getElementById("image-modal").classList.remove("hidden");
    });
  });

  el.querySelectorAll("[data-del-art-img]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await api(`/api/art/${btn.dataset.delArtImg}/image/${encodeURIComponent(btn.dataset.fname)}`, {
        method: "DELETE",
      });
      await renderHobbies();
    });
  });

  el.querySelectorAll("[data-del-hobby]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const { source, id } = parseKey(btn.dataset.delHobby);
      await api(`/api/hobbies/${source}/${id}`, { method: "DELETE" });
      await renderHobbies();
    });
  });
}

// ---------------------------------------------------------------------------
// View 7: Voice Agent Console (Multi-Turn Tool Calling + TTS)
// ---------------------------------------------------------------------------

async function renderAsk() {
  const sessData = await api("/api/agent/sessions");
  const sessions = sessData.sessions || [];
  state.agentSessions = sessions;
  if (!state.activeSessionId && sessions.length) {
    state.activeSessionId = sessions[0].id;
  }

  let messages = [];
  if (state.activeSessionId) {
    try {
      const detail = await api(`/api/agent/sessions/${state.activeSessionId}`);
      messages = detail.session?.messages || [];
    } catch {
      state.activeSessionId = sessions.length ? sessions[0].id : null;
    }
  }
  state.agentMessages = messages;

  const ttsMode = state.settings?.tts_mode || "questions_only";
  const examples = [
    "I went to the gym, did squats 100kg 3x5, drew a sketch today, and watched an ML lecture tagged AI, neural-nets",
    "Add to that lecture note: research vanishing gradients later",
    "Make a daily task to clean my room with steps: desk, cables, closet",
    "What is partially completed or still open right now?",
  ];

  const el = document.getElementById("view-ask");
  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Voice Agent</h1>
        <p class="view-sub">Multi-turn conversation with tool execution, notes, tasks, and voice input</p>
      </div>
      <button id="agent-new-session" class="btn btn-primary btn-sm">+ New Conversation</button>
    </div>

    <div class="agent-layout">
      <div class="card" style="display:flex;flex-direction:column;gap:8px;">
        <div class="card-header" style="margin-bottom:4px;">
          <h2 class="card-title">Conversations</h2>
        </div>
        <div class="item-list" style="max-height:480px;overflow-y:auto;">
          ${
            sessions.length
              ? sessions
                  .map(
                    (s) => `
                  <div class="note-list-item ${s.id === state.activeSessionId ? "active" : ""}" style="display:flex;align-items:center;gap:6px;" data-agent-sess="${s.id}">
                    <div style="flex:1;min-width:0;">
                      <div class="row-title" style="font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${esc(s.title)}</div>
                      <div class="row-meta">${esc(s.updated_at.slice(0, 16).replace("T", " "))}</div>
                    </div>
                    <button type="button" class="btn btn-xs btn-ghost" data-del-sess="${s.id}" title="Delete conversation">✕</button>
                  </div>`
                  )
                  .join("")
              : '<div class="empty-state">Tap Speak or type below to start a session.</div>'
          }
        </div>
      </div>

      <div class="card" style="display:flex;flex-direction:column;gap:10px;">
        <div class="agent-hero">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button id="agent-voice-btn" type="button" class="btn-voice btn-voice-lg ${state.recording ? "recording" : ""}">
              <span class="voice-dot"></span>
              <span id="agent-voice-label">${state.recording ? "Listening…" : "Tap to Speak"}</span>
            </button>
            ${
              state.recording
                ? '<button id="agent-voice-cancel" type="button" class="btn btn-ghost btn-sm">Cancel</button>'
                : ""
            }
          </div>

          <div class="agent-toggles">
            <label title="Automatically send when you pause speaking">
              <input id="agent-autosilence-cb" type="checkbox" ${state.autoSilence ? "checked" : ""} />
              Auto-stop on pause
            </label>
            <label title="Keep listening again after the agent finishes replying">
              <input id="agent-continuous-cb" type="checkbox" ${state.continuousVoice ? "checked" : ""} />
              Continuous loop
            </label>
            <label>
              Speech
              <select id="agent-tts-select" style="padding:3px 7px;font-size:12px;">
                <option value="questions_only" ${ttsMode === "questions_only" ? "selected" : ""}>Questions Only</option>
                <option value="all" ${ttsMode === "all" ? "selected" : ""}>Speak All</option>
                <option value="off" ${ttsMode === "off" ? "selected" : ""}>Muted</option>
              </select>
            </label>
          </div>
        </div>

        <div id="agent-chat-feed" class="chat-feed">
          ${
            messages.length
              ? messages
                  .map((m) => {
                    const canUndoMsg =
                      m.role === "assistant" &&
                      Array.isArray(m.actions) &&
                      m.actions.some((a) => a && a.undo && !a.undone);
                    const wasUndoneMsg =
                      m.role === "assistant" &&
                      Array.isArray(m.actions) &&
                      m.actions.some((a) => a && a.undone);
                    return `
                  <div class="chat-bubble ${esc(m.role)}">
                    <div class="chat-meta">
                      <strong>${m.role === "user" ? (m.source === "voice" ? "You (voice)" : "You") : "Agent"}</strong>
                      <span>${esc((m.created_at || "").slice(11, 16))}</span>
                      ${
                        m.role === "assistant"
                          ? `<button type="button" class="btn btn-xs btn-ghost" data-replay-tts="${esc(m.content)}" title="Speak reply">Play</button>`
                          : ""
                      }
                      ${
                        canUndoMsg
                          ? `<button type="button" class="btn btn-xs btn-ghost" data-undo-msg="${m.id}" title="Undo actions from this turn">Undo</button>`
                          : wasUndoneMsg
                          ? `<span class="badge">Undone</span>`
                          : ""
                      }
                    </div>
                    <div>${esc(m.content)}</div>
                    ${
                      m.actions && m.actions.length
                        ? `<div class="action-chips">
                            ${m.actions
                              .map(
                                (a) =>
                                  `<button type="button" class="action-chip" style="${a.undone ? "opacity:0.45;text-decoration:line-through;" : ""}" data-chip-domain="${esc(a.domain || "")}" data-chip-id="${a.item_id ?? ""}">${esc(a.label)}</button>`
                              )
                              .join("")}
                          </div>`
                        : ""
                    }
                  </div>`;
                  })
                  .join("")
              : `
                <div class="empty-state" style="text-align:left;padding:10px 4px;">
                  <div style="margin-bottom:10px;color:var(--text);font-weight:600;">Try speaking or clicking an example:</div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap;">
                    ${examples
                      .map(
                        (q) =>
                          `<button type="button" class="mode-pill" data-agent-example="${esc(q)}">${esc(q)}</button>`
                      )
                      .join("")}
                  </div>
                </div>`
          }
        </div>

        <form id="agent-chat-form" class="inline-form" style="margin-bottom:0;margin-top:auto;">
          <input id="agent-chat-input" class="input grow" type="text" placeholder="Message the agent (or press Alt+V to speak)…" required />
          <button id="agent-chat-send" type="submit" class="btn btn-primary">Send</button>
        </form>
      </div>
    </div>
  `;

  const feed = el.querySelector("#agent-chat-feed");
  if (feed) {
    feed.scrollTop = feed.scrollHeight;
  }

  const sendAgentText = async (text) => {
    const sendBtn = el.querySelector("#agent-chat-send");
    if (sendBtn) {
      sendBtn.disabled = true;
      sendBtn.textContent = "Thinking…";
    }
    try {
      const res = await api("/api/agent/chat", {
        method: "POST",
        body: { text, session_id: state.activeSessionId, source: "text" },
      });
      await handleAgentResponse(res);
    } finally {
      if (sendBtn && document.body.contains(sendBtn)) {
        sendBtn.disabled = false;
        sendBtn.textContent = "Send";
      }
    }
  };

  el.querySelector("#agent-new-session").addEventListener("click", async () => {
    const res = await api("/api/agent/sessions", { method: "POST", body: { title: "New Session" } });
    state.activeSessionId = res.session.id;
    await renderAsk();
  });

  el.querySelectorAll("[data-agent-sess]").forEach((row) => {
    row.addEventListener("click", async (e) => {
      if (e.target.closest("[data-del-sess]")) return;
      state.activeSessionId = Number(row.dataset.agentSess);
      await renderAsk();
    });
  });

  el.querySelectorAll("[data-del-sess]").forEach((btn) => {
    btn.addEventListener("click", async (e) => {
      e.stopPropagation();
      const id = Number(btn.dataset.delSess);
      await api(`/api/agent/sessions/${id}`, { method: "DELETE" });
      if (state.activeSessionId === id) state.activeSessionId = null;
      await renderAsk();
    });
  });

  el.querySelector("#agent-voice-btn").addEventListener("click", toggleVoiceRecording);
  const cancelBtn = el.querySelector("#agent-voice-cancel");
  if (cancelBtn) {
    cancelBtn.addEventListener("click", cancelVoiceRecording);
  }

  el.querySelector("#agent-autosilence-cb").addEventListener("change", async (e) => {
    state.autoSilence = e.target.checked;
    await api("/api/settings", { method: "PATCH", body: { auto_silence: state.autoSilence } }).catch(() => {});
  });

  el.querySelector("#agent-continuous-cb").addEventListener("change", (e) => {
    state.continuousVoice = e.target.checked;
  });

  el.querySelector("#agent-tts-select").addEventListener("change", async (e) => {
    const tts_mode = e.target.value;
    await api("/api/settings", { method: "PATCH", body: { tts_mode } });
    await refreshSettingsBadge();
  });

  el.querySelector("#agent-chat-form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = el.querySelector("#agent-chat-input");
    const txt = input.value.trim();
    if (!txt) return;
    input.value = "";
    await sendAgentText(txt);
  });

  el.querySelectorAll("[data-agent-example]").forEach((btn) => {
    btn.addEventListener("click", () => sendAgentText(btn.dataset.agentExample));
  });

  el.querySelectorAll("[data-replay-tts]").forEach((btn) => {
    btn.addEventListener("click", () => playAgentSpeech(btn.dataset.replayTts, true, true));
  });

  el.querySelectorAll("[data-undo-msg]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      await undoAgentMessageById(Number(btn.dataset.undoMsg));
    });
  });

  el.querySelectorAll("[data-chip-domain]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const dom = chip.dataset.chipDomain;
      const id = chip.dataset.chipId ? Number(chip.dataset.chipId) : null;
      if (dom === "note") {
        state.notesFolder = "all";
        state.notesTag = "";
        state.notesQuery = "";
        state.noteDraft = null;
        if (id) state.activeNoteId = id;
        state.noteEditorMode = "write";
        state.notePanelDetails = false;
        state.notePanelFormat = false;
        state.notePanelAi = false;
        switchView("notes");
      } else if (dom === "task" || dom === "want_to_do") switchView("tasks");
      else if (dom === "timer" || dom === "study" || dom === "study_session") switchView("timer");
      else if (dom === "watchlist") switchView("watchlist");
      else if (dom === "gym") switchView("gym");
      else if (dom === "art") {
        state.hobbyCategory = "Art";
        switchView("hobbies");
      } else if (dom === "game") {
        state.hobbyCategory = "Gaming";
        switchView("hobbies");
      } else if (dom === "hobby") {
        state.hobbyCategory = "all";
        switchView("hobbies");
      }
    });
  });
}

// ---------------------------------------------------------------------------
// View 8: Settings & Privacy Controls
// ---------------------------------------------------------------------------

async function renderSettings() {
  const [settings, devData, cloudStatus, globalVoice] = await Promise.all([
    api("/api/settings"),
    api("/api/voice/devices"),
    api("/api/cloud/status"),
    api("/api/voice/global-state"),
  ]);
  state.settings = settings;
  const devices = devData.devices || [];
  const gdrive = cloudStatus.gdrive || {};
  const detectedClouds = cloudStatus.detected_folders || [];

  const el = document.getElementById("view-settings");
  el.innerHTML = `
    <div class="view-header">
      <div>
        <h1 class="view-title">Settings</h1>
        <p class="view-sub">Groq API key, global voice hotkey, startup behavior, cloud backup, and local storage</p>
      </div>
    </div>

    <div class="settings-grid">
      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Groq API</h2>
          <span class="badge ${settings.has_api_key ? "badge-gym" : ""}">
            ${settings.has_api_key ? `Saved (${esc(settings.groq_api_key_masked)})` : "Not configured"}
          </span>
        </div>

        <div class="field-group">
          <label class="field-label">Groq API Key (free key at console.groq.com/keys)</label>
          <div class="field-row">
            <input id="set-groq-key" class="input" type="password" placeholder="${settings.has_api_key ? "Leave blank to keep existing key, or paste a new gsk_... key" : "Paste your gsk_... Groq API key"}" autocomplete="off" />
            <button id="set-test-groq" type="button" class="btn btn-ghost">Test Key</button>
            ${settings.has_api_key ? '<button id="set-clear-groq" type="button" class="btn btn-danger btn-sm">Clear</button>' : ""}
          </div>
        </div>

        <div class="field-group">
          <label class="field-label">Groq Chat Model</label>
          <select id="set-groq-model">
            ${(settings.allowed_models || ["openai/gpt-oss-120b", "qwen/qwen3.8-27b", "openai/gpt-oss-20b"])
              .map(
                (m) =>
                  `<option value="${esc(m)}" ${settings.groq_model === m ? "selected" : ""}>${esc(m)}</option>`
              )
              .join("")}
          </select>
        </div>
      </div>

      <div class="card">
        <div class="card-header">
          <h2 class="card-title">Global Voice Hotkey &amp; Tray</h2>
          <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
            <span class="badge ${settings.launch_at_startup ? "badge-gym" : ""}">
              ${settings.launch_at_startup ? "Startup: On" : "Startup: Off"}
            </span>
            <span class="badge ${globalVoice.hotkey_registered ? "badge-gym" : ""}">
              ${
                globalVoice.hotkey_registered
                  ? `Active: ${esc(globalVoice.hotkey)}`
                  : globalVoice.hotkey_error
                  ? esc(globalVoice.hotkey_error)
                  : "Runs in desktop app"
              }
            </span>
          </div>
        </div>

        <div class="field-group">
          <label class="field-label">Global Start / Stop Recording Shortcut (works from any app)</label>
          <div class="field-row" style="margin-bottom:8px;">
            <input id="set-global-hotkey" class="input" type="text" value="${esc(settings.global_hotkey)}" placeholder="e.g. ctrl+shift+space (leave empty to disable)" />
          </div>
          <div style="display:flex;gap:6px;flex-wrap:wrap;">
            ${["ctrl+shift+space", "ctrl+alt+v", "alt+shift+space", "ctrl+shift+r"]
              .map(
                (hk) =>
                  `<button type="button" class="mode-pill ${settings.global_hotkey === hk ? "active" : ""}" data-hk-preset="${hk}">${esc(hk)}</button>`
              )
              .join("")}
          </div>
        </div>

        <div style="display:flex;flex-direction:column;gap:8px;">
          <label class="check-row">
            <input id="set-launch-startup" type="checkbox" ${settings.launch_at_startup ? "checked" : ""} />
            Launch Personal Life Hub automatically when Windows starts
          </label>
          <label class="check-row">
            <input id="set-start-minimized" type="checkbox" ${settings.start_minimized_on_boot !== false ? "checked" : ""} />
            Start minimized in the System Tray on Windows login (keeps global hotkey ready)
          </label>
          <label class="check-row">
            <input id="set-minimize-tray" type="checkbox" ${settings.minimize_to_tray ? "checked" : ""} />
            Hide to System Tray when closing window (right-click tray icon → Exit to quit)
          </label>
          <label class="check-row">
            <input id="set-floating-pill" type="checkbox" ${settings.floating_indicator ? "checked" : ""} />
            Show floating recording indicator when speaking from another app
          </label>
          <label class="check-row">
            <input id="set-sound-feedback" type="checkbox" ${settings.sound_feedback ? "checked" : ""} />
            Play subtle start / stop / saved audio chimes
          </label>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Voice &amp; Tracker Preferences</h2></div>

        <div class="field-group">
          <label class="field-label">Microphone Input Device (Groq Whisper)</label>
          <select id="set-mic-device">
            <option value="">Default System Microphone</option>
            ${devices
              .map(
                (d) =>
                  `<option value="${d.id}" ${String(settings.mic_device) === String(d.id) ? "selected" : ""}>${esc(d.name)}${d.is_default ? " (Default)" : ""}</option>`
              )
              .join("")}
          </select>
        </div>

        <div class="grid-2">
          <div class="field-group">
            <label class="field-label">Default Voice Action</label>
            <select id="set-voice-mode">
              <option value="auto_ai" ${settings.voice_mode === "auto_ai" ? "selected" : ""}>Transcribe &amp; Run Voice Agent</option>
              <option value="fill_input" ${settings.voice_mode === "fill_input" ? "selected" : ""}>Transcribe into Quick-Capture Box</option>
            </select>
          </div>
          <div class="field-group">
            <label class="field-label">Default Gym Weight Unit</label>
            <select id="set-weight-unit">
              <option value="kg" ${settings.weight_unit === "kg" ? "selected" : ""}>Kilograms (kg)</option>
              <option value="lbs" ${settings.weight_unit === "lbs" ? "selected" : ""}>Pounds (lbs)</option>
            </select>
          </div>
        </div>

        <div class="grid-2">
          <div class="field-group">
            <label class="field-label">Auto-Stop Recording on Silence</label>
            <select id="set-auto-silence">
              <option value="true" ${settings.auto_silence ? "selected" : ""}>Enabled (hands-free)</option>
              <option value="false" ${!settings.auto_silence ? "selected" : ""}>Manual tap Start/Stop only</option>
            </select>
          </div>
          <div class="field-group">
            <label class="field-label">Silence Pause Delay</label>
            <select id="set-silence-seconds">
              ${[1.8, 2.5, 3.5, 5.0]
                .map(
                  (sec) =>
                    `<option value="${sec}" ${Number(settings.silence_seconds) === sec ? "selected" : ""}>${sec}s pause</option>`
                )
                .join("")}
            </select>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Spoken Replies (TTS)</h2></div>
        <div class="grid-3">
          <div class="field-group">
            <label class="field-label">When to Speak</label>
            <select id="set-tts-mode">
              <option value="questions_only" ${settings.tts_mode === "questions_only" ? "selected" : ""}>Questions &amp; Clarifications Only</option>
              <option value="all" ${settings.tts_mode === "all" ? "selected" : ""}>All Agent Replies</option>
              <option value="off" ${settings.tts_mode === "off" ? "selected" : ""}>Muted / Visual Only</option>
            </select>
          </div>
          <div class="field-group">
            <label class="field-label">TTS Provider</label>
            <select id="set-tts-provider">
              <option value="groq" ${settings.tts_provider === "groq" ? "selected" : ""}>Groq Orpheus + Local Fallback</option>
              <option value="local" ${settings.tts_provider === "local" ? "selected" : ""}>Windows / Edge Built-in Only</option>
              <option value="google" ${settings.tts_provider === "google" ? "selected" : ""}>Google TTS (Fallback Until Configured)</option>
            </select>
          </div>
          <div class="field-group">
            <label class="field-label">Groq Orpheus Voice</label>
            <div class="field-row">
              <select id="set-tts-voice">
                ${(settings.allowed_tts_voices || ["troy", "hannah", "autumn", "diana", "austin", "daniel"])
                  .map(
                    (v) =>
                      `<option value="${esc(v)}" ${settings.tts_voice === v ? "selected" : ""}>${esc(v)}</option>`
                  )
                  .join("")}
              </select>
              <button id="set-test-tts" type="button" class="btn btn-ghost btn-sm">Test</button>
            </div>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Cloud &amp; Google Drive Sync</h2></div>

        <div style="display:flex;flex-direction:column;gap:14px;">
          <!-- Mode A: Instant Cloud Folder Auto-Sync -->
          <div class="cloud-subpanel">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>Option A — Cloud Folder Sync (Google Drive Desktop / OneDrive / Dropbox)</strong>
              ${cloudStatus.last_sync ? `<span class="badge">Last synced: ${esc(cloudStatus.last_sync)}</span>` : ""}
            </div>
            ${
              detectedClouds.length
                ? `<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
                    <span style="font-size:12px;color:var(--muted)">Detected:</span>
                    ${detectedClouds
                      .map(
                        (c) =>
                          `<button type="button" class="mode-pill" data-cloud-detect="${esc(c.suggested_target)}">${esc(c.provider)}: ${esc(c.suggested_target)}</button>`
                      )
                      .join("")}
                  </div>`
                : ""
            }
            <div class="field-row">
              <input id="set-cloud-folder" class="input" type="text" value="${esc(settings.cloud_folder)}" placeholder="e.g. G:\\My Drive\\PersonalLifeHub or OneDrive\\PersonalLifeHub" />
              <button id="set-pick-cloud-folder" type="button" class="btn btn-ghost">Browse…</button>
              <button id="set-cloud-sync-btn" type="button" class="btn btn-primary btn-sm">Sync Now</button>
            </div>
            <div style="display:flex;gap:14px;flex-wrap:wrap;">
              <label class="check-row"><input id="set-cloud-auto" type="checkbox" ${settings.cloud_auto_sync ? "checked" : ""} /> Auto-sync when Notes / Watchlist change</label>
              <label class="check-row"><input id="set-cloud-notes" type="checkbox" ${settings.cloud_sync_notes ? "checked" : ""} /> Notes (.md)</label>
              <label class="check-row"><input id="set-cloud-watch" type="checkbox" ${settings.cloud_sync_watchlist ? "checked" : ""} /> Watchlist &amp; Tasks</label>
              <label class="check-row"><input id="set-cloud-backup" type="checkbox" ${settings.cloud_sync_backup ? "checked" : ""} /> JSON Backup</label>
            </div>
          </div>

          <!-- Mode B: Direct Google Drive OAuth API -->
          <div class="cloud-subpanel">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
              <strong>Option B — Direct Google Drive API (OAuth)</strong>
              <span class="badge ${gdrive.connected ? "badge-gym" : ""}">
                ${
                  gdrive.connected
                    ? `Connected${gdrive.account_email ? ` (${esc(gdrive.account_email)})` : ""}`
                    : gdrive.has_credentials
                    ? "Credentials loaded (Ready to Sign In)"
                    : "Not configured"
                }
              </span>
            </div>
            <div class="field-row" style="flex-wrap:wrap;">
              <input id="set-gdrive-folder" class="input" type="text" value="${esc(settings.gdrive_folder_name || "PersonalLifeHub")}" placeholder="Google Drive folder name" style="max-width:220px;" />
              <button id="set-gdrive-pick-creds" type="button" class="btn btn-ghost btn-sm">Load credentials.json</button>
              <button id="set-gdrive-toggle-paste" type="button" class="btn btn-ghost btn-sm">Paste JSON</button>
              ${
                gdrive.connected
                  ? `
                    <button id="set-gdrive-sync-btn" type="button" class="btn btn-primary btn-sm">Sync to Google Drive</button>
                    <button id="set-gdrive-disconnect-btn" type="button" class="btn btn-danger btn-sm">Disconnect</button>
                  `
                  : `<button id="set-gdrive-connect-btn" type="button" class="btn btn-primary btn-sm" ${gdrive.has_credentials ? "" : "disabled"}>Sign in with Google</button>`
              }
            </div>
            <div id="set-gdrive-paste-wrap" class="hidden" style="display:flex;flex-direction:column;gap:6px;">
              <textarea id="set-gdrive-paste-json" rows="4" placeholder='Paste Google Cloud Desktop OAuth credentials.json contents here…'></textarea>
              <button id="set-gdrive-save-raw" type="button" class="btn btn-sm btn-ghost" style="align-self:flex-start;">Save Credentials JSON</button>
            </div>
            <details style="font-size:12px;color:var(--muted);">
              <summary style="cursor:pointer;">How to get your own free Google Cloud OAuth credentials.json (1-time setup)</summary>
              <ol style="margin:6px 0 0;padding-left:18px;line-height:1.5;">
                <li>Open Google Cloud Console → Create/select a project → Enable <strong>Google Drive API</strong>.</li>
                <li>Go to <strong>Credentials → Create Credentials → OAuth client ID</strong> → Application type: <strong>Desktop app</strong> (add your Gmail as a Test User if Testing mode).</li>
                <li>Download JSON, click <strong>Load credentials.json</strong> above, then click <strong>Sign in with Google</strong>. Credentials stay strictly in <code>%LOCALAPPDATA%\\PersonalLifeHub</code>.</li>
              </ol>
            </details>
            ${gdrive.last_sync ? `<div style="font-size:12px;color:var(--muted)">Last Drive API sync: ${esc(gdrive.last_sync)}</div>` : ""}
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Local Notes Folder Sync (.md / .txt)</h2></div>
        <div class="field-group">
          <label class="field-label">Folder Path</label>
          <div class="field-row">
            <input id="set-notes-folder" class="input" type="text" value="${esc(settings.notes_folder)}" placeholder="e.g. C:\\Users\\...\\Documents\\Notes" />
            <button id="set-pick-folder" type="button" class="btn btn-ghost">Browse…</button>
            <button id="set-sync-now" type="button" class="btn btn-ghost">Sync Now</button>
          </div>
        </div>
      </div>

      <div class="card">
        <div class="card-header"><h2 class="card-title">Private Local Storage &amp; Backup</h2></div>
        <p class="view-sub" style="margin-bottom:12px;">
          Your database, settings, API key, OAuth tokens, and reference images are stored locally outside Git at:<br/>
          <code>${esc(settings.data_dir)}</code>
        </p>
        <div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:space-between;align-items:center;">
          <div style="display:flex;gap:8px;flex-wrap:wrap;">
            <button id="set-open-data" type="button" class="btn btn-ghost">Open Data Folder</button>
            <a href="/api/system/export" download="personal-life-hub-backup.json" class="btn btn-ghost" style="text-decoration:none;">Export Backup JSON</a>
          </div>
          <button id="set-save-btn" type="button" class="btn btn-primary">Save Settings</button>
        </div>
      </div>
    </div>
  `;

  el.querySelectorAll("[data-hk-preset]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.querySelector("#set-global-hotkey").value = btn.dataset.hkPreset;
      el.querySelectorAll("[data-hk-preset]").forEach((b) =>
        b.classList.toggle("active", b.dataset.hkPreset === btn.dataset.hkPreset)
      );
    });
  });

  el.querySelectorAll("[data-cloud-detect]").forEach((btn) => {
    btn.addEventListener("click", () => {
      el.querySelector("#set-cloud-folder").value = btn.dataset.cloudDetect;
      el.querySelector("#set-cloud-auto").checked = true;
    });
  });

  el.querySelector("#set-pick-cloud-folder").addEventListener("click", async () => {
    const res = await api("/api/system/pick-folder", { method: "POST" });
    if (res.path) {
      el.querySelector("#set-cloud-folder").value = res.path;
    }
  });

  el.querySelector("#set-test-groq").addEventListener("click", async () => {
    const entered = el.querySelector("#set-groq-key").value.trim();
    const btn = el.querySelector("#set-test-groq");
    btn.disabled = true;
    btn.textContent = "Testing…";
    try {
      const res = await api("/api/settings/test-groq", {
        method: "POST",
        body: { api_key: entered || null },
      });
      toast(`Groq key valid! (${res.models_count} models reachable)`, "success");
    } catch (err) {
      toast(err.message, "error");
    } finally {
      btn.disabled = false;
      btn.textContent = "Test Key";
    }
  });

  const clearKeyBtn = el.querySelector("#set-clear-groq");
  if (clearKeyBtn) {
    clearKeyBtn.addEventListener("click", async () => {
      await api("/api/settings", { method: "PATCH", body: { groq_api_key: "" } });
      await refreshSettingsBadge();
      toast("Cleared Groq API key", "info");
      await renderSettings();
    });
  }

  el.querySelector("#set-pick-folder").addEventListener("click", async () => {
    const res = await api("/api/system/pick-folder", { method: "POST" });
    if (res.path) {
      el.querySelector("#set-notes-folder").value = res.path;
    }
  });

  const saveAllSettings = async () => {
    const payload = {
      groq_model: el.querySelector("#set-groq-model").value,
      voice_mode: el.querySelector("#set-voice-mode").value,
      weight_unit: el.querySelector("#set-weight-unit").value,
      notes_folder: el.querySelector("#set-notes-folder").value.trim(),
      auto_silence: el.querySelector("#set-auto-silence").value === "true",
      silence_seconds: Number(el.querySelector("#set-silence-seconds").value || 3.5),
      tts_mode: el.querySelector("#set-tts-mode").value,
      tts_provider: el.querySelector("#set-tts-provider").value,
      tts_voice: el.querySelector("#set-tts-voice").value,
      global_hotkey: el.querySelector("#set-global-hotkey").value.trim(),
      launch_at_startup: Boolean(el.querySelector("#set-launch-startup")?.checked),
      start_minimized_on_boot: Boolean(el.querySelector("#set-start-minimized")?.checked),
      minimize_to_tray: el.querySelector("#set-minimize-tray").checked,
      floating_indicator: el.querySelector("#set-floating-pill").checked,
      sound_feedback: el.querySelector("#set-sound-feedback").checked,
      cloud_folder: el.querySelector("#set-cloud-folder").value.trim(),
      cloud_auto_sync: el.querySelector("#set-cloud-auto").checked,
      cloud_sync_notes: el.querySelector("#set-cloud-notes").checked,
      cloud_sync_watchlist: el.querySelector("#set-cloud-watch").checked,
      cloud_sync_backup: el.querySelector("#set-cloud-backup").checked,
      gdrive_folder_name: el.querySelector("#set-gdrive-folder").value.trim() || "PersonalLifeHub",
      mic_device: (() => {
        const raw = el.querySelector("#set-mic-device").value;
        return raw === "" ? null : Number(raw);
      })(),
    };
    const newKey = el.querySelector("#set-groq-key").value.trim();
    if (newKey) {
      payload.groq_api_key = newKey;
    }
    await api("/api/settings", { method: "PATCH", body: payload });
    await refreshSettingsBadge();
  };

  el.querySelector("#set-cloud-sync-btn").addEventListener("click", async () => {
    const btn = el.querySelector("#set-cloud-sync-btn");
    btn.disabled = true;
    btn.textContent = "Syncing…";
    try {
      await saveAllSettings();
      const res = await api("/api/cloud/sync-folder", { method: "POST", body: {} });
      toast(`Cloud folder synced: ${res.files_written} updated, ${res.files_unchanged} unchanged`, "success");
      await renderSettings();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      if (document.body.contains(btn)) {
        btn.disabled = false;
        btn.textContent = "Sync Now";
      }
    }
  });

  el.querySelector("#set-gdrive-pick-creds").addEventListener("click", async () => {
    const res = await api("/api/system/pick-json", { method: "POST" });
    if (!res.path) return;
    try {
      await api("/api/cloud/gdrive/credentials-file", {
        method: "POST",
        body: { path: res.path },
      });
      toast("Loaded credentials.json! Click 'Sign in with Google'.", "success");
      await renderSettings();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  el.querySelector("#set-gdrive-toggle-paste").addEventListener("click", () => {
    el.querySelector("#set-gdrive-paste-wrap").classList.toggle("hidden");
  });

  el.querySelector("#set-gdrive-save-raw").addEventListener("click", async () => {
    const raw = el.querySelector("#set-gdrive-paste-json").value.trim();
    if (!raw) return;
    try {
      await api("/api/cloud/gdrive/credentials-raw", {
        method: "POST",
        body: { credentials_json: raw },
      });
      toast("Saved credentials.json!", "success");
      await renderSettings();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  el.querySelector("#set-gdrive-connect-btn")?.addEventListener("click", async () => {
    toast("Opening browser for Google Drive sign-in…", "info");
    try {
      const res = await api("/api/cloud/gdrive/connect", { method: "POST" });
      toast(`Connected Google Drive${res.account_email ? ` (${res.account_email})` : ""}`, "success");
      await renderSettings();
    } catch (err) {
      toast(err.message, "error");
    }
  });

  el.querySelector("#set-gdrive-disconnect-btn")?.addEventListener("click", async () => {
    await api("/api/cloud/gdrive/disconnect", { method: "POST" });
    toast("Disconnected Google Drive", "info");
    await renderSettings();
  });

  el.querySelector("#set-gdrive-sync-btn")?.addEventListener("click", async () => {
    const btn = el.querySelector("#set-gdrive-sync-btn");
    btn.disabled = true;
    btn.textContent = "Uploading…";
    try {
      await saveAllSettings();
      const res = await api("/api/cloud/gdrive/sync", { method: "POST" });
      toast(`Google Drive synced: ${res.created} new, ${res.updated} updated`, "success");
      await renderSettings();
    } catch (err) {
      toast(err.message, "error");
    } finally {
      if (document.body.contains(btn)) {
        btn.disabled = false;
        btn.textContent = "Sync to Google Drive";
      }
    }
  });

  el.querySelector("#set-test-tts").addEventListener("click", async () => {
    await saveAllSettings();
    await playAgentSpeech("Hey! Your Personal Life Hub voice agent is ready.", true, true);
  });

  el.querySelector("#set-sync-now").addEventListener("click", async () => {
    await saveAllSettings();
    const res = await api("/api/notes/sync", { method: "POST" });
    toast(`Synced folder: +${res.imported} new, ${res.updated} updated`, "success");
    await renderSettings();
  });

  el.querySelector("#set-open-data").addEventListener("click", async () => {
    await api("/api/system/open-data-dir", { method: "POST" });
  });

  const applyStartupToggle = async () => {
    try {
      const enabled = Boolean(el.querySelector("#set-launch-startup")?.checked);
      const minimized = Boolean(el.querySelector("#set-start-minimized")?.checked);
      await api("/api/settings", {
        method: "PATCH",
        body: { launch_at_startup: enabled, start_minimized_on_boot: minimized },
      });
      await refreshSettingsBadge();
      toast(
        enabled
          ? `Added to Windows Startup (${minimized ? "tray minimized" : "window visible"})`
          : "Removed from Windows Startup",
        "info"
      );
      await renderSettings();
    } catch (err) {
      toast(err.message, "error");
    }
  };
  el.querySelector("#set-launch-startup")?.addEventListener("change", applyStartupToggle);
  el.querySelector("#set-start-minimized")?.addEventListener("change", async () => {
    if (el.querySelector("#set-launch-startup")?.checked) {
      await applyStartupToggle();
    }
  });

  el.querySelector("#set-save-btn").addEventListener("click", async () => {
    try {
      await saveAllSettings();
      toast("Settings saved", "success");
      await renderSettings();
    } catch (err) {
      toast(err.message, "error");
    }
  });
}

// ---------------------------------------------------------------------------
// Bootstrap & Shortcuts
// ---------------------------------------------------------------------------

document.addEventListener("DOMContentLoaded", async () => {
  applyTheme(state.theme);
  document.getElementById("theme-toggle-btn")?.addEventListener("click", () => {
    applyTheme(state.theme === "dark" ? "light" : "dark");
  });

  document.querySelectorAll(".nav-item").forEach((btn) => {
    btn.addEventListener("click", () => switchView(btn.dataset.view));
  });

  document.getElementById("capture-mode-select")?.addEventListener("change", (e) => {
    state.captureMode = e.target.value || "auto";
  });

  document.getElementById("capture-submit-btn").addEventListener("click", submitCapture);
  document.getElementById("capture-input").addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submitCapture();
    }
  });

  document.getElementById("voice-btn").addEventListener("click", toggleVoiceRecording);
  document.getElementById("top-timer-pill").addEventListener("click", () => switchView("timer"));
  document.getElementById("voice-cancel-btn").addEventListener("click", cancelVoiceRecording);
  document.getElementById("voice-mode-toggle").addEventListener("click", async () => {
    state.voiceMode = state.voiceMode === "auto_ai" ? "fill_input" : "auto_ai";
    updateVoiceModeLabel();
    try {
      await api("/api/settings", { method: "PATCH", body: { voice_mode: state.voiceMode } });
    } catch {
      // ignore
    }
  });

  document.getElementById("image-modal-backdrop").addEventListener("click", () => {
    document.getElementById("image-modal").classList.add("hidden");
  });
  document.getElementById("image-modal-close").addEventListener("click", () => {
    document.getElementById("image-modal").classList.add("hidden");
  });

  document.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s" && state.view === "notes") {
      e.preventDefault();
      if (typeof flushNoteAutoSave === "function") {
        flushNoteAutoSave({ forceToast: true });
      }
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      e.preventDefault();
      const input = document.getElementById("capture-input");
      input.focus();
      input.select();
      return;
    }
    if (e.altKey && e.key.toLowerCase() === "v") {
      e.preventDefault();
      toggleVoiceRecording();
      return;
    }
    if (e.ctrlKey && e.code === "Space" && !isTypingInField(e.target)) {
      e.preventDefault();
      toggleVoiceRecording();
      return;
    }
    if (e.key === "Escape") {
      if (!document.getElementById("image-modal").classList.contains("hidden")) {
        document.getElementById("image-modal").classList.add("hidden");
        return;
      }
      if (state.recording) {
        cancelVoiceRecording();
        return;
      }
    }
    if (e.altKey && !e.ctrlKey && !e.shiftKey) {
      const views = ["hub", "tasks", "notes", "timer", "watchlist", "gym", "hobbies", "ask"];
      if (e.key === "0") {
        e.preventDefault();
        switchView("settings");
      } else if (e.key === "9") {
        e.preventDefault();
        switchView("ask");
      } else {
        const idx = Number(e.key) - 1;
        if (idx >= 0 && idx < views.length) {
          e.preventDefault();
          switchView(views[idx]);
        }
      }
    }
  });

  const pollGlobalVoiceOnce = async () => {
    try {
      const gv = await api("/api/voice/global-state");
      syncVoiceBtnWithGlobalState(gv);
      if (gv.event_seq > state.lastGlobalVoiceSeq) {
        state.lastGlobalVoiceSeq = gv.event_seq;
        if (gv.phase === "done" && gv.last_result) {
          const r = gv.last_result;
          toast(`"${r.transcript}" → ${r.reply}`, "success");
          await syncTimerState();
          if (r.navigate_to && r.navigate_to !== state.view) {
            await switchView(r.navigate_to);
          } else {
            await renderCurrentView();
          }
          await playAgentSpeech(r.reply, Boolean(r.is_question));
        } else if (gv.phase === "error" && gv.message) {
          toast(`Global voice error: ${gv.message}`, "error");
        }
      }
    } catch {
      // ignore transient polls
    }
  };

  try {
    const initGv = await api("/api/voice/global-state");
    state.lastGlobalVoiceSeq = Number(initGv.event_seq || 0);
    syncVoiceBtnWithGlobalState(initGv);
    if (initGv.hotkey && !initGv.hotkey_registered && initGv.hotkey_error) {
      toast(
        `Global hotkey (${initGv.hotkey}) unavailable: ${initGv.hotkey_error} — check Settings (Alt+0)`,
        "error"
      );
    }
  } catch {
    // ignore
  }
  state.globalVoicePollId = setInterval(pollGlobalVoiceOnce, 1500);

  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) {
      syncTimerState();
    }
  });
  window.addEventListener("focus", () => {
    syncTimerState();
  });

  await refreshSettingsBadge();
  await syncTimerState();
  await renderHub();
});
