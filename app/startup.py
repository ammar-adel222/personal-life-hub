"""Windows Startup shortcut (.lnk) management for Personal Life Hub."""

from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path
from typing import Any

from app import desktop_host
from app.config import load_settings

STARTUP_SHORTCUT_NAME = "Personal Life Hub.lnk"


def get_app_root() -> Path:
    """Return the repository / application root directory."""
    return Path(__file__).resolve().parent.parent


def get_startup_dir() -> Path:
    """Return the Startup directory (isolated when LIFEHUB_STARTUP_DIR or LIFEHUB_DATA_DIR is set)."""
    explicit = os.environ.get("LIFEHUB_STARTUP_DIR", "").strip()
    if explicit:
        return Path(explicit)
    test_data_dir = os.environ.get("LIFEHUB_DATA_DIR", "").strip()
    if test_data_dir:
        return Path(test_data_dir) / "_startup"
    appdata = os.environ.get("APPDATA", "").strip()
    base = Path(appdata) if appdata else (Path.home() / "AppData" / "Roaming")
    return base / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"


def get_startup_shortcut_path() -> Path:
    """Return the full path to Personal Life Hub's Windows Startup shortcut."""
    return get_startup_dir() / STARTUP_SHORTCUT_NAME


def get_launcher_command(start_minimized: bool = True) -> tuple[Path, str, Path]:
    """Return (executable_path, arguments_str, working_directory) for launching Personal Life Hub."""
    app_root = get_app_root()
    venv_pythonw = app_root / ".venv" / "Scripts" / "pythonw.exe"
    if venv_pythonw.exists():
        exe_path = venv_pythonw
    else:
        sibling_pythonw = Path(sys.executable).with_name("pythonw.exe")
        exe_path = sibling_pythonw if sibling_pythonw.exists() else Path(sys.executable)

    script_path = app_root / "run_app.py"
    args = f'"{script_path}" --minimized' if start_minimized else f'"{script_path}"'
    return exe_path, args, app_root


def is_startup_enabled() -> bool:
    """Return True if the Personal Life Hub Windows Startup shortcut currently exists."""
    return get_startup_shortcut_path().exists()


def get_startup_status() -> dict[str, Any]:
    """Return current Windows Startup state and configuration."""
    return {
        "supported": sys.platform == "win32",
        "enabled": is_startup_enabled(),
        "shortcut_path": str(get_startup_shortcut_path()),
        "start_minimized": bool(load_settings().get("start_minimized_on_boot", True)),
    }


def set_startup_enabled(enabled: bool, start_minimized: bool = True) -> dict[str, Any]:
    """Create or remove Personal Life Hub's Windows Startup shortcut."""
    shortcut_path = get_startup_shortcut_path()
    if not enabled:
        shortcut_path.unlink(missing_ok=True)
        return get_startup_status()

    if sys.platform != "win32":
        raise ValueError("Windows Startup shortcuts are only supported on Windows.")

    shortcut_path.parent.mkdir(parents=True, exist_ok=True)
    exe_path, args, work_dir = get_launcher_command(start_minimized=start_minimized)

    icon_path = ""
    try:
        ico = desktop_host._ensure_tray_ico_file()
        if ico:
            icon_path = ico
    except Exception:
        icon_path = ""

    env = os.environ.copy()
    env["LH_LNK_PATH"] = str(shortcut_path)
    env["LH_TARGET"] = str(exe_path)
    env["LH_ARGS"] = args
    env["LH_WORKDIR"] = str(work_dir)
    env["LH_ICON"] = icon_path

    ps_script = (
        "$ws = New-Object -ComObject WScript.Shell; "
        "$sc = $ws.CreateShortcut($env:LH_LNK_PATH); "
        "$sc.TargetPath = $env:LH_TARGET; "
        "$sc.Arguments = $env:LH_ARGS; "
        "$sc.WorkingDirectory = $env:LH_WORKDIR; "
        "$sc.Description = 'Personal Life Hub'; "
        "if ($env:LH_ICON -and (Test-Path -LiteralPath $env:LH_ICON)) { $sc.IconLocation = $env:LH_ICON }; "
        "$sc.Save()"
    )
    proc = subprocess.run(
        ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps_script],
        env=env,
        capture_output=True,
        text=True,
        timeout=15,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000),
    )
    if proc.returncode != 0 or not shortcut_path.exists():
        detail = (proc.stderr or proc.stdout or f"exit code {proc.returncode}").strip()
        raise RuntimeError(f"Could not create Startup shortcut: {detail}")

    return get_startup_status()
