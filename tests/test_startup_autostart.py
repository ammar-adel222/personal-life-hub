"""Tests for Windows Startup shortcut management and '--minimized' boot option."""

from __future__ import annotations

import json
import os
import subprocess
from pathlib import Path

from fastapi.testclient import TestClient

from app import db, startup
from app.server import app


def _isolate_env(monkeypatch, tmp_path) -> None:
    monkeypatch.setenv("LIFEHUB_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("LIFEHUB_DISABLE_AUTO_SYNC", "1")
    db._initialized_db_paths.clear()
    db.init_db()


def _read_lnk_props(lnk_path: Path) -> dict[str, str]:
    env = os.environ.copy()
    env["LH_LNK_INSPECT"] = str(lnk_path)
    ps = (
        "$ws = New-Object -ComObject WScript.Shell; "
        "$sc = $ws.CreateShortcut($env:LH_LNK_INSPECT); "
        "@{ target=$sc.TargetPath; args=$sc.Arguments; workdir=$sc.WorkingDirectory } | ConvertTo-Json -Compress"
    )
    proc = subprocess.run(
        ["powershell", "-NoProfile", "-WindowStyle", "Hidden", "-Command", ps],
        env=env,
        capture_output=True,
        text=True,
        timeout=15,
        creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0x08000000),
    )
    assert proc.returncode == 0, proc.stderr
    return json.loads(proc.stdout.strip())


def test_startup_shortcut_create_toggle_and_remove(monkeypatch, tmp_path):
    _isolate_env(monkeypatch, tmp_path)
    assert startup.get_startup_dir() == tmp_path / "_startup"

    with TestClient(app) as client:
        st0 = client.get("/api/system/startup")
        assert st0.status_code == 200
        assert st0.json()["enabled"] is False
        assert st0.json()["supported"] is True

        # Enable launch at startup (minimized to tray on boot)
        r_on = client.patch(
            "/api/settings",
            json={"launch_at_startup": True, "start_minimized_on_boot": True},
        )
        assert r_on.status_code == 200
        pub_on = r_on.json()
        assert pub_on["launch_at_startup"] is True
        assert pub_on["start_minimized_on_boot"] is True

        lnk = startup.get_startup_shortcut_path()
        assert lnk.exists()
        assert lnk.parent == tmp_path / "_startup"
        props = _read_lnk_props(lnk)
        assert props["target"].lower().endswith("pythonw.exe")
        assert "run_app.py" in props["args"]
        assert "--minimized" in props["args"]
        assert Path(props["workdir"]).resolve() == startup.get_app_root().resolve()

        # Disable minimized flag while keeping startup enabled -> updates shortcut args cleanly
        r_vis = client.patch("/api/settings", json={"start_minimized_on_boot": False})
        assert r_vis.status_code == 200
        assert r_vis.json()["launch_at_startup"] is True
        assert r_vis.json()["start_minimized_on_boot"] is False
        props_vis = _read_lnk_props(lnk)
        assert "--minimized" not in props_vis["args"]
        assert "run_app.py" in props_vis["args"]

        # Disable startup -> removes .lnk cleanly
        r_off = client.patch("/api/settings", json={"launch_at_startup": False})
        assert r_off.status_code == 200
        assert r_off.json()["launch_at_startup"] is False
        assert not lnk.exists()
        assert client.get("/api/system/startup").json()["enabled"] is False


def test_run_app_parses_minimized_flag():
    run_app_src = (startup.get_app_root() / "run_app.py").read_text(encoding="utf-8")
    assert '--minimized' in run_app_src
    assert 'hidden=start_minimized' in run_app_src
