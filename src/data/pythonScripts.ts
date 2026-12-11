export type ScriptVariant = 'tkinter' | 'customtkinter';

export interface ScriptSectionBookmark {
  label: string;
  searchPattern: string;
}

export const SCRIPT_BOOKMARKS: ScriptSectionBookmark[] = [
  { label: 'Anti-Glitch Pfadschutz', searchPattern: 'def is_safe_user_path' },
  { label: 'Tab 1: Safe Temp-Clean', searchPattern: 'def scan_temp_targets' },
  { label: 'Tab 2: Autostart-Inspektor', searchPattern: 'def read_autostart_entries' },
  { label: 'Tab 3: winget Paket-Check', searchPattern: 'def run_winget_upgrade_check' },
  { label: 'Tab 4: SFC / DISM Check', searchPattern: 'def run_readonly_integrity_cmd' },
  { label: 'GUI & Thread-Queue', searchPattern: 'class Win11SafeCleanApp' },
];

export const PYTHON_SCRIPT_TKINTER = String.raw`#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Win11 Safe-Clean & Audit (Standard-Bibliothek: tkinter / ttk, Dark-Mode)
=======================================================================
Komplettes, lauffähiges Windows-11-Wartungs- und Audit-Tool ohne externe
Drittanbieter-Abhängigkeiten (benötigt nur Python 3.9+ unter Windows 11).

STRIKTE SICHERHEITS- UND SYSTEMREGELN (Anti-Glitch):
  1. KEINE Eingriffe in die Windows-Registry (ausschließlich winreg.KEY_READ).
  2. KEINE Änderungen an Systemdiensten, Gruppenrichtlinien oder Energieplänen.
  3. KEINE Installation von Hintergrunddiensten oder eigenen Autostart-Einträgen.
  4. Löschvorgänge betreffen ausschließlich nutzerspezifische Temp-/Cache-Pfade
     mit 24-Stunden-Altersgrenze (keine Systemordner wie C:\Windows\System32).
  5. Jede Aktion startet erst nach explizitem Button-Klick (kein Auto-Scan).
"""

from __future__ import annotations

import ctypes
import datetime
import glob
import os
import queue
import re
import subprocess
import sys
import threading
import time
import tkinter as tk
from dataclasses import dataclass
from pathlib import Path
from tkinter import filedialog, messagebox, scrolledtext, ttk
from typing import Callable, List, Optional, Tuple

try:
    import winreg
except ImportError:  # Fallback für statische Prüfung außerhalb von Windows
    winreg = None  # type: ignore[assignment]


# ---------------------------------------------------------------------------
# Konstanten & Farbpalette (Windows 11 Fluent Dark Mode)
# ---------------------------------------------------------------------------
APP_TITLE = "Win11 Safe-Clean & Audit"
MIN_FILE_AGE_SECONDS = 24 * 60 * 60  # 86400 Sekunden = 24 Stunden

COLORS = {
    "bg_root": "#0C0F14",
    "bg_panel": "#141922",
    "bg_surface": "#1B222E",
    "bg_input": "#11161F",
    "border": "#2A3445",
    "text_primary": "#E6EDF3",
    "text_secondary": "#9BA7B8",
    "text_muted": "#6E7B8F",
    "accent": "#0EA5E9",
    "accent_hover": "#38BDF8",
    "success": "#22C55E",
    "warning": "#F59E0B",
    "danger": "#EF4444",
}

FORBIDDEN_SYSTEM_ROOTS = (
    "c:\\windows",
    "c:\\windows\\system32",
    "c:\\program files",
    "c:\\program files (x86)",
    "c:\\programdata",
    "c:\\system volume information",
    "c:\\$recycle.bin",
)


# ---------------------------------------------------------------------------
# Datenstrukturen
# ---------------------------------------------------------------------------
@dataclass
class TempScanSummary:
    target_key: str
    label: str
    path_display: str
    total_bytes: int
    eligible_bytes: int
    eligible_count: int
    recent_count: int
    locked_hint_count: int


@dataclass
class AutostartItem:
    name: str
    source: str
    command: str
    entry_type: str


@dataclass
class WingetItem:
    name: str
    package_id: str
    installed_version: str
    available_version: str
    source: str


# ---------------------------------------------------------------------------
# Hilfsfunktionen: Formatierung, Admin-Check & Windows-APIs
# ---------------------------------------------------------------------------
def format_bytes(num_bytes: int) -> str:
    """Formatiert eine Byte-Anzahl präzise in KB, MB oder GB."""
    if num_bytes <= 0:
        return "0,00 MB"
    kb = 1024
    mb = kb * 1024
    gb = mb * 1024
    if num_bytes >= gb:
        return f"{num_bytes / gb:.2f}".replace(".", ",") + " GB"
    if num_bytes >= mb:
        return f"{num_bytes / mb:.2f}".replace(".", ",") + " MB"
    return f"{num_bytes / kb:.1f}".replace(".", ",") + " KB"


def is_windows() -> bool:
    return sys.platform.startswith("win")


def is_user_admin() -> bool:
    """Prüft schreibgeschützt, ob der Prozess mit Administratorrechten läuft."""
    if not is_windows():
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def enable_win11_dark_titlebar(window: tk.Tk) -> None:
    """Aktiviert die native dunkle Windows-11-Titelleiste (DWMWA_USE_IMMERSIVE_DARK_MODE)."""
    if not is_windows():
        return
    try:
        window.update_idletasks()
        hwnd = ctypes.windll.user32.GetParent(window.winfo_id())
        value = ctypes.c_int(1)
        # Attribut 20 (Windows 11 / Win10 2004+), Fallback 19
        res = ctypes.windll.dwmapi.DwmSetWindowAttribute(
            hwnd, 20, ctypes.byref(value), ctypes.sizeof(value)
        )
        if res != 0:
            ctypes.windll.dwmapi.DwmSetWindowAttribute(
                hwnd, 19, ctypes.byref(value), ctypes.sizeof(value)
            )
    except Exception:
        pass


# ---------------------------------------------------------------------------
# Anti-Glitch Pfadschutz & Benutzer-Temp-Pfade
# ---------------------------------------------------------------------------
def get_allowed_temp_roots(
    include_temp: bool,
    include_edge: bool,
    include_firefox: bool,
) -> List[Tuple[str, str, List[Path]]]:
    """
    Liefert ausschließlich nutzerspezifische Temp- und Browser-Cache-Verzeichnisse.
    Niemals Systemordner wie C:\Windows\System32.
    """
    targets: List[Tuple[str, str, List[Path]]] = []
    local_app_data = os.environ.get("LOCALAPPDATA", "")

    if include_temp:
        temp_dir = os.environ.get("TEMP") or os.environ.get("TMP") or ""
        paths = [Path(temp_dir)] if temp_dir and os.path.isdir(temp_dir) else []
        targets.append(("user_temp", "Benutzer-Temp (%TEMP%)", paths))

    if include_edge and local_app_data:
        edge_candidates = [
            Path(local_app_data) / "Microsoft" / "Edge" / "User Data" / "Default" / "Cache",
            Path(local_app_data) / "Microsoft" / "Edge" / "User Data" / "Default" / "Code Cache",
        ]
        edge_paths = [p for p in edge_candidates if p.is_dir()]
        targets.append(("edge_cache", "Microsoft Edge Cache", edge_paths))

    if include_firefox and local_app_data:
        pattern = str(
            Path(local_app_data) / "Mozilla" / "Firefox" / "Profiles" / "*" / "cache2"
        )
        ff_paths = [Path(p) for p in glob.glob(pattern) if os.path.isdir(p)]
        targets.append(("firefox_cache", "Mozilla Firefox Cache", ff_paths))

    return targets


def is_safe_user_path(candidate: Path, allowed_roots: List[Path]) -> bool:
    """
    Strikter Pfadschutz (Anti-Glitch Regel 4):
    - Löst Symlinks / Reparse-Points real auf (realpath).
    - Blockiert explizit Systempfade (C:\Windows, C:\Windows\System32, Program Files).
    - Erlaubt Dateien ausschließlich innerhalb der freigegebenen Nutzer-Wurzelordner.
    """
    try:
        resolved = os.path.realpath(str(candidate))
        resolved_lower = resolved.lower()

        for forbidden in FORBIDDEN_SYSTEM_ROOTS:
            if resolved_lower == forbidden or resolved_lower.startswith(forbidden + "\\"):
                return False

        for root in allowed_roots:
            root_real = os.path.realpath(str(root))
            if os.path.commonpath([resolved_lower, root_real.lower()]) == root_real.lower():
                return True
    except (ValueError, OSError):
        return False

    return False


# ---------------------------------------------------------------------------
# Papierkorb-Abfrage & sichere Leerung über offizielle Windows-Shell-API
# ---------------------------------------------------------------------------
class _SHQUERYRBINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_ulong),
        ("i64Size", ctypes.c_longlong),
        ("i64NumItems", ctypes.c_longlong),
    ]


def query_recycle_bin_stats() -> Tuple[int, int]:
    """Ermittelt Größe (Bytes) und Objektanzahl des Windows-Papierkorbs (Nur Lesen)."""
    if not is_windows():
        return 0, 0
    try:
        info = _SHQUERYRBINFO()
        info.cbSize = ctypes.sizeof(_SHQUERYRBINFO)
        hr = ctypes.windll.shell32.SHQueryRecycleBinW(None, ctypes.byref(info))
        if hr == 0:
            return max(0, int(info.i64Size)), max(0, int(info.i64NumItems))
    except Exception:
        pass
    return 0, 0


def empty_recycle_bin_safe() -> Tuple[bool, str]:
    """
    Leert den Papierkorb sauber über die offizielle Windows Shell API (SHEmptyRecycleBinW),
    ohne direkt in C:\$Recycle.Bin zu löschen (vermeidet Explorer-Glitches).
    """
    if not is_windows():
        return False, "Nur unter Windows 11 verfügbar."
    try:
        SHERB_NOCONFIRMATION = 0x00000001
        SHERB_NOPROGRESSUI = 0x00000002
        SHERB_NOSOUND = 0x00000004
        flags = SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND
        hr = ctypes.windll.shell32.SHEmptyRecycleBinW(None, None, flags)
        # 0 = S_OK, -2147418113 (0x8000FFFF) tritt bei bereits leerem Papierkorb auf
        if hr == 0:
            return True, "Papierkorb über Windows Shell API geleert."
        return True, f"Papierkorb war bereits leer oder unverändert (HRESULT {hr})."
    except Exception as exc:
        return False, f"Papierkorb konnte nicht geleert werden: {exc}"


# ---------------------------------------------------------------------------
# Tab 1 Logik: Safe Temp-Clean (Scan & Bereinigung > 24 Stunden)
# ---------------------------------------------------------------------------
def scan_temp_targets(
    include_temp: bool,
    include_edge: bool,
    include_firefox: bool,
    include_recycle: bool,
    log_fn: Callable[[str], None],
) -> List[TempScanSummary]:
    """Berechnet die Größen aller ausgewählten Temp-/Cache-Ziele und des Papierkorbs."""
    summaries: List[TempScanSummary] = []
    cutoff_ts = time.time() - MIN_FILE_AGE_SECONDS
    targets = get_allowed_temp_roots(include_temp, include_edge, include_firefox)

    for key, label, roots in targets:
        total_bytes = 0
        eligible_bytes = 0
        eligible_count = 0
        recent_count = 0
        locked_hint_count = 0

        if not roots:
            log_fn(f"[INFO] {label}: Kein Verzeichnis gefunden.")
            summaries.append(
                TempScanSummary(key, label, "Nicht vorhanden", 0, 0, 0, 0, 0)
            )
            continue

        for root in roots:
            log_fn(f"[SCAN] Prüfe {root}")
            for dirpath, _dirnames, filenames in os.walk(root, followlinks=False):
                for fname in filenames:
                    fpath = Path(dirpath) / fname
                    if not is_safe_user_path(fpath, roots):
                        continue
                    try:
                        stat_res = fpath.lstat()
                        size = stat_res.st_size
                        total_bytes += size
                        if stat_res.st_mtime < cutoff_ts:
                            eligible_bytes += size
                            eligible_count += 1
                        else:
                            recent_count += 1
                    except (PermissionError, OSError):
                        locked_hint_count += 1

        display_path = str(roots[0]) if len(roots) == 1 else f"{len(roots)} Profil-Ordner"
        summaries.append(
            TempScanSummary(
                target_key=key,
                label=label,
                path_display=display_path,
                total_bytes=total_bytes,
                eligible_bytes=eligible_bytes,
                eligible_count=eligible_count,
                recent_count=recent_count,
                locked_hint_count=locked_hint_count,
            )
        )

    if include_recycle:
        rb_bytes, rb_items = query_recycle_bin_stats()
        log_fn(f"[SCAN] Papierkorb abgefragt: {rb_items} Objekte ({format_bytes(rb_bytes)})")
        summaries.append(
            TempScanSummary(
                target_key="recycle_bin",
                label="Papierkorb (Recycle Bin)",
                path_display="Windows Shell API",
                total_bytes=rb_bytes,
                eligible_bytes=rb_bytes,
                eligible_count=rb_items,
                recent_count=0,
                locked_hint_count=0,
            )
        )

    return summaries


def clean_temp_targets(
    include_temp: bool,
    include_edge: bool,
    include_firefox: bool,
    include_recycle: bool,
    log_fn: Callable[[str], None],
) -> Tuple[int, int, int, int]:
    """
    Löscht ausschließlich Dateien, die älter als 24 Stunden sind.
    Überspringt gesperrte Dateien sauber mit try/except ohne Absturz.
    Rückgabe: (freed_bytes, deleted_files, skipped_locked, skipped_recent)
    """
    cutoff_ts = time.time() - MIN_FILE_AGE_SECONDS
    freed_bytes = 0
    deleted_files = 0
    skipped_locked = 0
    skipped_recent = 0

    targets = get_allowed_temp_roots(include_temp, include_edge, include_firefox)
    for _key, label, roots in targets:
        if not roots:
            continue
        log_fn(f"[CLEAN] Starte sichere Bereinigung (> 24h) für: {label}")
        for root in roots:
            for dirpath, dirnames, filenames in os.walk(root, topdown=False, followlinks=False):
                for fname in filenames:
                    fpath = Path(dirpath) / fname
                    if not is_safe_user_path(fpath, roots):
                        log_fn(f"[WARN] Pfadschutz überspringt: {fpath}")
                        continue
                    try:
                        st = fpath.lstat()
                        if st.st_mtime >= cutoff_ts:
                            skipped_recent += 1
                            continue
                        fsize = st.st_size
                        fpath.unlink()
                        freed_bytes += fsize
                        deleted_files += 1
                    except (PermissionError, OSError):
                        # Datei wird gerade von einem Prozess verwendet -> sauber überspringen
                        skipped_locked += 1

                # Leere Unterordner (niemals den Wurzelordner selbst) entfernen
                for dname in dirnames:
                    dpath = Path(dirpath) / dname
                    if dpath != root and is_safe_user_path(dpath, roots):
                        try:
                            st_dir = dpath.lstat()
                            if st_dir.st_mtime < cutoff_ts:
                                dpath.rmdir()
                        except (PermissionError, OSError):
                            pass

    if include_recycle:
        before_bytes, before_items = query_recycle_bin_stats()
        if before_bytes > 0 or before_items > 0:
            ok, msg = empty_recycle_bin_safe()
            log_fn(f"[CLEAN] {msg}")
            if ok:
                freed_bytes += before_bytes
                deleted_files += before_items
        else:
            log_fn("[INFO] Papierkorb ist bereits leer.")

    log_fn(
        f"[ERGEBNIS] Freigegeben: {format_bytes(freed_bytes)} | "
        f"Gelöscht: {deleted_files} | Gesperrt übersprungen: {skipped_locked} | "
        f"Jünger als 24h geschützt: {skipped_recent}"
    )
    return freed_bytes, deleted_files, skipped_locked, skipped_recent


# ---------------------------------------------------------------------------
# Tab 2 Logik: Autostart-Inspektor (Nur Lesen + Sprung zu taskmgr)
# ---------------------------------------------------------------------------
def read_autostart_entries(log_fn: Callable[[str], None]) -> List[AutostartItem]:
    """
    Liest Autostart-Einträge schreibgeschützt (winreg.KEY_READ) aus
    HKCU\Software\Microsoft\Windows\CurrentVersion\Run und dem Benutzer-Startup-Ordner.
    """
    entries: List[AutostartItem] = []

    # 1. HKCU Run (streng schreibgeschützt via winreg.KEY_READ)
    reg_subkey = r"Software\Microsoft\Windows\CurrentVersion\Run"
    if winreg is not None and is_windows():
        log_fn(f"[READ] Lese HKCU\\{reg_subkey} (winreg.KEY_READ)")
        try:
            with winreg.OpenKey(
                winreg.HKEY_CURRENT_USER, reg_subkey, 0, winreg.KEY_READ
            ) as key:
                index = 0
                while True:
                    try:
                        name, value, _reg_type = winreg.EnumValue(key, index)
                        entries.append(
                            AutostartItem(
                                name=str(name),
                                source="HKCU\\...\\Run",
                                command=str(value),
                                entry_type="Registry (Nur Lesen)",
                            )
                        )
                        index += 1
                    except OSError:
                        break
        except OSError as exc:
            log_fn(f"[WARN] HKCU\\Run konnte nicht gelesen werden: {exc}")

    # 2. Benutzer-Startup-Ordner
    appdata = os.environ.get("APPDATA", "")
    if appdata:
        startup_dir = (
            Path(appdata)
            / "Microsoft"
            / "Windows"
            / "Start Menu"
            / "Programs"
            / "Startup"
        )
        log_fn(f"[READ] Prüfe Benutzer-Startup-Ordner: {startup_dir}")
        if startup_dir.is_dir():
            try:
                for item in sorted(startup_dir.iterdir()):
                    if item.name.lower() == "desktop.ini":
                        continue
                    entries.append(
                        AutostartItem(
                            name=item.name,
                            source="Benutzer-Startup-Ordner",
                            command=str(item),
                            entry_type="Verknüpfung / Datei",
                        )
                    )
            except OSError as exc:
                log_fn(f"[WARN] Startup-Ordner nicht lesbar: {exc}")

    log_fn(f"[OK] {len(entries)} Autostart-Einträge schreibgeschützt eingelesen.")
    return entries


def open_taskmgr_startup(log_fn: Callable[[str], None]) -> None:
    """Öffnet den offiziellen Windows Task-Manager direkt im Autostart-Tab."""
    cmd = ["taskmgr", "/0", "/startup"]
    log_fn(f"[CMD] Starte: {' '.join(cmd)}")
    try:
        subprocess.Popen(cmd, shell=False)
        log_fn("[OK] Windows Task-Manager (Autostart) gestartet.")
    except Exception as exc:
        log_fn(f"[FEHLER] Task-Manager konnte nicht gestartet werden: {exc}")


# ---------------------------------------------------------------------------
# Tab 3 Logik: App- & Paket-Check (winget)
# ---------------------------------------------------------------------------
def parse_winget_output(stdout_text: str) -> List[WingetItem]:
    """Parst die tabellarische Ausgabe von 'winget list --upgrade-available'."""
    lines = [
        line.replace("\r", "").rstrip()
        for line in stdout_text.splitlines()
        if line.strip()
    ]
    sep_idx = -1
    for i, line in enumerate(lines):
        if re.match(r"^-{10,}$", line.strip()):
            sep_idx = i
            break

    if sep_idx < 0:
        return []

    items: List[WingetItem] = []
    for line in lines[sep_idx + 1 :]:
        stripped = line.strip()
        if not stripped or re.match(r"^\d+\s+(upgrades?|Aktualisierungen)", stripped, re.I):
            continue
        cols = re.split(r"\s{2,}", stripped)
        if len(cols) >= 4:
            items.append(
                WingetItem(
                    name=cols[0],
                    package_id=cols[1],
                    installed_version=cols[2],
                    available_version=cols[3],
                    source=cols[4] if len(cols) >= 5 else "winget",
                )
            )
    return items


def run_winget_upgrade_check(
    log_fn: Callable[[str], None],
) -> Tuple[List[WingetItem], str]:
    """Führt 'winget list --upgrade-available' in einem Worker-Thread aus."""
    cmd = [
        "winget",
        "list",
        "--upgrade-available",
        "--accept-source-agreements",
    ]
    log_fn(f"[CMD] {' '.join(cmd)}")
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            timeout=120,
        )
        items = parse_winget_output(proc.stdout)
        if items:
            log_fn(f"[OK] {len(items)} veraltete Pakete über winget gefunden.")
            return items, f"{len(items)} Updates verfügbar"
        log_fn("[OK] Keine ausstehenden winget-Updates gefunden.")
        return [], "Alle geprüften Pakete sind aktuell."
    except FileNotFoundError:
        msg = "winget wurde auf diesem System nicht gefunden (App-Installer prüfen)."
        log_fn(f"[FEHLER] {msg}")
        return [], msg
    except subprocess.TimeoutExpired:
        msg = "winget-Abfrage hat das Zeitlimit (120s) überschritten."
        log_fn(f"[WARN] {msg}")
        return [], msg
    except Exception as exc:
        msg = f"winget-Fehler: {exc}"
        log_fn(f"[FEHLER] {msg}")
        return [], msg


def launch_winget_upgrade_terminal(log_fn: Callable[[str], None]) -> None:
    """Öffnet ein sichtbares Terminal mit 'winget upgrade --all'."""
    log_fn("[CMD] Öffne sichtbares Terminal: winget upgrade --all")
    try:
        subprocess.Popen(
            ["cmd.exe", "/c", "start", "Win11 winget Upgrade", "cmd.exe", "/k", "winget upgrade --all"],
            shell=False,
        )
        log_fn("[OK] Terminal-Fenster für 'winget upgrade --all' geöffnet.")
    except Exception as exc:
        log_fn(f"[FEHLER] Terminal konnte nicht gestartet werden: {exc}")


# ---------------------------------------------------------------------------
# Tab 4 Logik: System-Integrität (SFC / DISM - streng schreibgeschützt)
# ---------------------------------------------------------------------------
def _decode_windows_cli_bytes(raw: bytes) -> str:
    """Dekodiert Ausgaben von sfc.exe (häufig UTF-16LE) und DISM (UTF-8 / CP850)."""
    if not raw:
        return ""
    if b"\x00" in raw[:64]:
        return raw.decode("utf-16le", errors="replace").replace("\x00", "")
    for enc in ("utf-8", "cp850", "cp1252"):
        try:
            return raw.decode(enc)
        except UnicodeDecodeError:
            continue
    return raw.decode("utf-8", errors="replace")


def run_readonly_integrity_cmd(
    mode: str,
    log_fn: Callable[[str], None],
) -> Tuple[str, str, str]:
    """
    Führt ausschließlich schreibgeschützte Integritätsprüfungen aus:
      - 'sfc':  sfc /verifyonly
      - 'dism': DISM /Online /Cleanup-Image /CheckHealth
    Rückgabe: (status_level, kurz_urteil, volltext)
    """
    if not is_user_admin():
        msg = (
            "Administratorrechte erforderlich. Bitte starten Sie das Tool über den "
            "Button 'Als Administrator neu starten' für schreibgeschützte SFC/DISM-Checks."
        )
        log_fn(f"[WARN] {mode.upper()}-Prüfung abgebrochen: Keine Admin-Rechte.")
        return "WARN", "Administratorrechte erforderlich", msg

    if mode == "sfc":
        cmd = ["sfc", "/verifyonly"]
        cmd_display = "sfc /verifyonly"
    elif mode == "dism":
        cmd = ["DISM", "/Online", "/Cleanup-Image", "/CheckHealth"]
        cmd_display = "DISM /Online /Cleanup-Image /CheckHealth"
    else:
        return "WARN", "Unbekannter Prüfmodus", ""

    log_fn(f"[CMD] Starte schreibgeschützte Prüfung: {cmd_display}")
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            timeout=600,
        )
        output = _decode_windows_cli_bytes(proc.stdout + proc.stderr).strip()
        if proc.returncode == 0:
            verdict = (
                "Systemdateien sind intakt (keine Integritätsverletzungen)."
                if mode == "sfc"
                else "Komponentenspeicher gesund (keine Beschädigung erkannt)."
            )
            log_fn(f"[OK] {cmd_display} abgeschlossen (Exit-Code 0): {verdict}")
            return "OK", verdict, output
        verdict = f"Prüfung meldete Hinweise / Exit-Code {proc.returncode}."
        log_fn(f"[WARN] {cmd_display} beendet mit Exit-Code {proc.returncode}.")
        return "WARN", verdict, output
    except subprocess.TimeoutExpired:
        msg = f"{cmd_display} hat das Zeitlimit überschritten."
        log_fn(f"[WARN] {msg}")
        return "WARN", "Zeitlimit überschritten", msg
    except Exception as exc:
        msg = f"Fehler bei {cmd_display}: {exc}"
        log_fn(f"[FEHLER] {msg}")
        return "ERR", "Ausführung fehlgeschlagen", msg


def relaunch_as_admin(log_fn: Callable[[str], None]) -> None:
    """Startet das Skript auf expliziten Klick mit UAC-Bestätigung als Administrator neu."""
    if not is_windows():
        log_fn("[INFO] UAC-Elevation ist nur unter Windows verfügbar.")
        return
    try:
        script_path = os.path.abspath(sys.argv[0])
        params = f'"{script_path}"'
        res = ctypes.windll.shell32.ShellExecuteW(
            None, "runas", sys.executable, params, None, 1
        )
        if res > 32:
            log_fn("[OK] Neustart mit Administratorrechten angefordert.")
            sys.exit(0)
        else:
            log_fn("[WARN] UAC-Bestätigung wurde abgebrochen.")
    except Exception as exc:
        log_fn(f"[FEHLER] Admin-Neustart fehlgeschlagen: {exc}")


# ---------------------------------------------------------------------------
# Hauptanwendung: Moderne Dark-Mode-GUI (tkinter / ttk)
# ---------------------------------------------------------------------------
class Win11SafeCleanApp(tk.Tk):
    def __init__(self) -> None:
        super().__init__()
        self.title(APP_TITLE)
        self.geometry("1080x740")
        self.minsize(920, 620)
        self.configure(bg=COLORS["bg_root"])
        enable_win11_dark_titlebar(self)

        # Thread-sichere Queue für UI-Callbacks und Log-Nachrichten
        self._ui_queue: "queue.Queue[Callable[[], None]]" = queue.Queue()
        self._busy = False

        # Checkbox-Zustände für Tab 1
        self.var_temp = tk.BooleanVar(value=True)
        self.var_edge = tk.BooleanVar(value=False)
        self.var_firefox = tk.BooleanVar(value=False)
        self.var_recycle = tk.BooleanVar(value=False)

        self._configure_styles()
        self._build_layout()

        # WICHTIG (Regel 5): Kein automatischer Hintergrund-Scan beim Start!
        self.log(
            "[BEREIT] Win11 Safe-Clean & Audit gestartet. "
            "Keine automatischen Scans aktiv — jede Aktion erfolgt erst auf Klick."
        )
        self.after(80, self._poll_ui_queue)

    # -----------------------------------------------------------------------
    # Styling & Layout
    # -----------------------------------------------------------------------
    def _configure_styles(self) -> None:
        style = ttk.Style(self)
        style.theme_use("clam")

        style.configure(
            "TNotebook",
            background=COLORS["bg_root"],
            borderwidth=0,
            tabmargins=[0, 0, 0, 0],
        )
        style.configure(
            "TNotebook.Tab",
            background=COLORS["bg_panel"],
            foreground=COLORS["text_secondary"],
            padding=[16, 10],
            font=("Segoe UI", 10, "bold"),
            borderwidth=0,
        )
        style.map(
            "TNotebook.Tab",
            background=[("selected", COLORS["bg_surface"]), ("active", "#1F2937")],
            foreground=[("selected", COLORS["text_primary"]), ("active", "#FFFFFF")],
        )
        style.configure(
            "Dark.Treeview",
            background=COLORS["bg_input"],
            fieldbackground=COLORS["bg_input"],
            foreground=COLORS["text_primary"],
            rowheight=28,
            borderwidth=0,
            font=("Segoe UI", 9),
        )
        style.configure(
            "Dark.Treeview.Heading",
            background=COLORS["bg_surface"],
            foreground=COLORS["text_secondary"],
            relief="flat",
            font=("Segoe UI", 9, "bold"),
            padding=(8, 6),
        )
        style.map(
            "Dark.Treeview",
            background=[("selected", "#1E3A5F")],
            foreground=[("selected", "#FFFFFF")],
        )
        style.configure(
            "Primary.TButton",
            background=COLORS["accent"],
            foreground="#041019",
            font=("Segoe UI", 9, "bold"),
            padding=(14, 8),
            borderwidth=0,
        )
        style.map(
            "Primary.TButton",
            background=[("active", COLORS["accent_hover"]), ("disabled", "#1E293B")],
            foreground=[("disabled", COLORS["text_muted"])],
        )
        style.configure(
            "Secondary.TButton",
            background=COLORS["bg_surface"],
            foreground=COLORS["text_primary"],
            font=("Segoe UI", 9, "bold"),
            padding=(14, 8),
            borderwidth=1,
        )
        style.map(
            "Secondary.TButton",
            background=[("active", "#263142"), ("disabled", "#141922")],
            foreground=[("disabled", COLORS["text_muted"])],
        )

    def _build_layout(self) -> None:
        # Kopfzeile
        header = tk.Frame(self, bg=COLORS["bg_panel"], height=58)
        header.pack(fill="x", side="top")
        header.pack_propagate(False)

        tk.Label(
            header,
            text=APP_TITLE,
            bg=COLORS["bg_panel"],
            fg=COLORS["text_primary"],
            font=("Segoe UI", 13, "bold"),
        ).pack(side="left", padx=20)

        admin_text = "Administrator" if is_user_admin() else "Standardbenutzer"
        tk.Label(
            header,
            text=f"Anti-Glitch-Modus aktiv  ·  Keine Registry-Schreibzugriffe  ·  {admin_text}",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Segoe UI", 9),
        ).pack(side="right", padx=20)

        tk.Frame(self, bg=COLORS["border"], height=1).pack(fill="x")

        # Hauptbereich mit 4 Tabs
        main_container = tk.Frame(self, bg=COLORS["bg_root"])
        main_container.pack(fill="both", expand=True, padx=16, pady=(12, 8))

        self.notebook = ttk.Notebook(main_container)
        self.notebook.pack(fill="both", expand=True)

        self._build_tab_temp_clean()
        self._build_tab_autostart()
        self._build_tab_winget()
        self._build_tab_integrity()

        # Schmales Log-Fenster unten
        self._build_log_panel()

    # -----------------------------------------------------------------------
    # Tab 1: Safe Temp-Clean
    # -----------------------------------------------------------------------
    def _build_tab_temp_clean(self) -> None:
        tab = tk.Frame(self.notebook, bg=COLORS["bg_panel"], padx=18, pady=16)
        self.notebook.add(tab, text="1. Safe Temp-Clean")

        tk.Label(
            tab,
            text="Nutzerspezifische Temp-Dateien & Caches prüfen und sicher bereinigen (> 24 Stunden)",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_primary"],
            font=("Segoe UI", 11, "bold"),
            anchor="w",
        ).pack(fill="x")

        tk.Label(
            tab,
            text=(
                "Es werden ausschließlich Dateien älter als 24 Stunden aus ausgewählten Benutzer-Ordnern gelöscht. "
                "Gesperrte Dateien werden sauber übersprungen. Systemordner (z. B. C:\\Windows\\System32) sind gesperrt."
            ),
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Segoe UI", 9),
            anchor="w",
            wraplength=980,
            justify="left",
        ).pack(fill="x", pady=(4, 14))

        # Ziel-Auswahl (Checkboxen)
        cb_frame = tk.Frame(tab, bg=COLORS["bg_surface"], padx=14, pady=12)
        cb_frame.pack(fill="x", pady=(0, 12))

        checkbox_defs = [
            ("%TEMP% (Benutzer-Temp)", self.var_temp),
            ("Microsoft Edge Cache (optional)", self.var_edge),
            ("Mozilla Firefox Cache (optional)", self.var_firefox),
            ("Papierkorb (Shell API, optional)", self.var_recycle),
        ]
        for text, var in checkbox_defs:
            tk.Checkbutton(
                cb_frame,
                text=text,
                variable=var,
                bg=COLORS["bg_surface"],
                fg=COLORS["text_primary"],
                selectcolor=COLORS["bg_input"],
                activebackground=COLORS["bg_surface"],
                activeforeground="#FFFFFF",
                font=("Segoe UI", 9),
                cursor="hand2",
            ).pack(side="left", padx=(0, 22))

        # Aktionsbuttons
        btn_row = tk.Frame(tab, bg=COLORS["bg_panel"])
        btn_row.pack(fill="x", pady=(0, 12))

        self.btn_temp_scan = ttk.Button(
            btn_row,
            text="Größe berechnen (Vorschau)",
            style="Primary.TButton",
            command=self._on_temp_scan,
        )
        self.btn_temp_scan.pack(side="left", padx=(0, 10))

        self.btn_temp_clean = ttk.Button(
            btn_row,
            text="Sicher bereinigen (> 24h)",
            style="Secondary.TButton",
            command=self._on_temp_clean,
        )
        self.btn_temp_clean.pack(side="left")

        self.lbl_temp_summary = tk.Label(
            btn_row,
            text="Noch keine Berechnung ausgeführt.",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Consolas", 9),
        )
        self.lbl_temp_summary.pack(side="right")

        # Ergebnistabelle
        cols = ("ziel", "pfad", "gesamt", "bereinigbar", "dateien_24h", "geschuetzt")
        self.tree_temp = ttk.Treeview(
            tab, columns=cols, show="headings", style="Dark.Treeview", height=9
        )
        headings = [
            ("ziel", "Zielbereich", 190),
            ("pfad", "Pfad / API", 320),
            ("gesamt", "Gesamtgröße", 110),
            ("bereinigbar", "Löschbar (> 24h)", 125),
            ("dateien_24h", "Dateien (> 24h)", 110),
            ("geschuetzt", "Geschützt (< 24h)", 120),
        ]
        for cid, label, width in headings:
            self.tree_temp.heading(cid, text=label)
            self.tree_temp.column(cid, width=width, anchor="w")
        self.tree_temp.pack(fill="both", expand=True)

    # -----------------------------------------------------------------------
    # Tab 2: Autostart-Inspektor (Nur Lesen + Sprung)
    # -----------------------------------------------------------------------
    def _build_tab_autostart(self) -> None:
        tab = tk.Frame(self.notebook, bg=COLORS["bg_panel"], padx=18, pady=16)
        self.notebook.add(tab, text="2. Autostart-Inspektor")

        tk.Label(
            tab,
            text="Autostart-Inspektor (Nur Lesen + Sprung zum Windows Task-Manager)",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_primary"],
            font=("Segoe UI", 11, "bold"),
            anchor="w",
        ).pack(fill="x")

        tk.Label(
            tab,
            text=(
                "Liest HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run (winreg.KEY_READ) "
                "und den Benutzer-Startup-Ordner rein lesend aus. Änderungen erfolgen sicher über Windows selbst."
            ),
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Segoe UI", 9),
            anchor="w",
        ).pack(fill="x", pady=(4, 14))

        btn_row = tk.Frame(tab, bg=COLORS["bg_panel"])
        btn_row.pack(fill="x", pady=(0, 12))

        self.btn_autostart_read = ttk.Button(
            btn_row,
            text="Autostart-Einträge einlesen",
            style="Primary.TButton",
            command=self._on_autostart_read,
        )
        self.btn_autostart_read.pack(side="left", padx=(0, 10))

        self.btn_open_taskmgr = ttk.Button(
            btn_row,
            text="Windows Task-Manager Autostart öffnen",
            style="Secondary.TButton",
            command=lambda: open_taskmgr_startup(self.log),
        )
        self.btn_open_taskmgr.pack(side="left")

        cols = ("name", "quelle", "typ", "befehl")
        self.tree_autostart = ttk.Treeview(
            tab, columns=cols, show="headings", style="Dark.Treeview", height=11
        )
        for cid, label, width in [
            ("name", "Programm / Name", 180),
            ("quelle", "Quelle", 170),
            ("typ", "Typ", 150),
            ("befehl", "Befehl / Pfad", 470),
        ]:
            self.tree_autostart.heading(cid, text=label)
            self.tree_autostart.column(cid, width=width, anchor="w")
        self.tree_autostart.pack(fill="both", expand=True)

    # -----------------------------------------------------------------------
    # Tab 3: App- & Paket-Check (winget)
    # -----------------------------------------------------------------------
    def _build_tab_winget(self) -> None:
        tab = tk.Frame(self.notebook, bg=COLORS["bg_panel"], padx=18, pady=16)
        self.notebook.add(tab, text="3. App- & Paket-Check (winget)")

        tk.Label(
            tab,
            text="Veraltete Programme per Windows Package Manager (winget) erkennen",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_primary"],
            font=("Segoe UI", 11, "bold"),
            anchor="w",
        ).pack(fill="x")

        tk.Label(
            tab,
            text=(
                "Prüft per 'winget list --upgrade-available' auf verfügbare Updates. "
                "Aktualisierungen starten auf Klick transparent in einem sichtbaren Terminal."
            ),
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Segoe UI", 9),
            anchor="w",
        ).pack(fill="x", pady=(4, 14))

        btn_row = tk.Frame(tab, bg=COLORS["bg_panel"])
        btn_row.pack(fill="x", pady=(0, 12))

        self.btn_winget_scan = ttk.Button(
            btn_row,
            text="Nach Updates suchen (winget)",
            style="Primary.TButton",
            command=self._on_winget_scan,
        )
        self.btn_winget_scan.pack(side="left", padx=(0, 10))

        self.btn_winget_upgrade = ttk.Button(
            btn_row,
            text="Alle via winget aktualisieren",
            style="Secondary.TButton",
            command=lambda: launch_winget_upgrade_terminal(self.log),
        )
        self.btn_winget_upgrade.pack(side="left")

        self.lbl_winget_status = tk.Label(
            btn_row,
            text="Bereit für Prüfung.",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Consolas", 9),
        )
        self.lbl_winget_status.pack(side="right")

        cols = ("name", "id", "installiert", "verfuegbar", "quelle")
        self.tree_winget = ttk.Treeview(
            tab, columns=cols, show="headings", style="Dark.Treeview", height=11
        )
        for cid, label, width in [
            ("name", "Anwendung", 260),
            ("id", "Paket-ID", 280),
            ("installiert", "Installiert", 130),
            ("verfuegbar", "Verfügbar", 130),
            ("quelle", "Quelle", 100),
        ]:
            self.tree_winget.heading(cid, text=label)
            self.tree_winget.column(cid, width=width, anchor="w")
        self.tree_winget.pack(fill="both", expand=True)

    # -----------------------------------------------------------------------
    # Tab 4: System-Integrität (SFC / DISM - Nur Lesen)
    # -----------------------------------------------------------------------
    def _build_tab_integrity(self) -> None:
        tab = tk.Frame(self.notebook, bg=COLORS["bg_panel"], padx=18, pady=16)
        self.notebook.add(tab, text="4. System-Integrität (SFC / DISM)")

        tk.Label(
            tab,
            text="Schreibgeschützte Systemdatei- & Image-Prüfung (SFC / DISM)",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_primary"],
            font=("Segoe UI", 11, "bold"),
            anchor="w",
        ).pack(fill="x")

        tk.Label(
            tab,
            text=(
                "Führt ausschließlich lesende Prüfungen aus (sfc /verifyonly und "
                "DISM /Online /Cleanup-Image /CheckHealth). Es werden niemals Systemdateien blind überschrieben."
            ),
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Segoe UI", 9),
            anchor="w",
        ).pack(fill="x", pady=(4, 14))

        btn_row = tk.Frame(tab, bg=COLORS["bg_panel"])
        btn_row.pack(fill="x", pady=(0, 12))

        self.btn_sfc = ttk.Button(
            btn_row,
            text="SFC prüfen (sfc /verifyonly)",
            style="Primary.TButton",
            command=lambda: self._on_integrity_check("sfc"),
        )
        self.btn_sfc.pack(side="left", padx=(0, 10))

        self.btn_dism = ttk.Button(
            btn_row,
            text="DISM prüfen (/CheckHealth)",
            style="Secondary.TButton",
            command=lambda: self._on_integrity_check("dism"),
        )
        self.btn_dism.pack(side="left", padx=(0, 10))

        if not is_user_admin():
            ttk.Button(
                btn_row,
                text="Als Administrator neu starten",
                style="Secondary.TButton",
                command=lambda: relaunch_as_admin(self.log),
            ).pack(side="right")

        self.lbl_integrity_verdict = tk.Label(
            tab,
            text="Status: Noch keine Integritätsprüfung gestartet.",
            bg=COLORS["bg_surface"],
            fg=COLORS["text_primary"],
            font=("Segoe UI", 10, "bold"),
            anchor="w",
            padx=12,
            pady=10,
        )
        self.lbl_integrity_verdict.pack(fill="x", pady=(0, 10))

        self.txt_integrity = scrolledtext.ScrolledText(
            tab,
            height=10,
            bg=COLORS["bg_input"],
            fg=COLORS["text_primary"],
            insertbackground=COLORS["text_primary"],
            font=("Consolas", 9),
            relief="flat",
            state="disabled",
        )
        self.txt_integrity.pack(fill="both", expand=True)

    # -----------------------------------------------------------------------
    # Schmales Log-Fenster unten
    # -----------------------------------------------------------------------
    def _build_log_panel(self) -> None:
        log_frame = tk.Frame(self, bg=COLORS["bg_panel"], padx=16, pady=8)
        log_frame.pack(fill="x", side="bottom")

        bar = tk.Frame(log_frame, bg=COLORS["bg_panel"])
        bar.pack(fill="x", pady=(0, 4))

        tk.Label(
            bar,
            text="Aktivitäts- & Befehlsprotokoll",
            bg=COLORS["bg_panel"],
            fg=COLORS["text_secondary"],
            font=("Segoe UI", 9, "bold"),
        ).pack(side="left")

        tk.Button(
            bar,
            text="Log speichern",
            command=self._export_log,
            bg=COLORS["bg_surface"],
            fg=COLORS["text_secondary"],
            activebackground="#263142",
            activeforeground="#FFFFFF",
            relief="flat",
            font=("Segoe UI", 8),
            padx=8,
            pady=2,
            cursor="hand2",
        ).pack(side="right", padx=(6, 0))

        tk.Button(
            bar,
            text="Leeren",
            command=self._clear_log,
            bg=COLORS["bg_surface"],
            fg=COLORS["text_secondary"],
            activebackground="#263142",
            activeforeground="#FFFFFF",
            relief="flat",
            font=("Segoe UI", 8),
            padx=8,
            pady=2,
            cursor="hand2",
        ).pack(side="right")

        self.txt_log = scrolledtext.ScrolledText(
            log_frame,
            height=6,
            bg=COLORS["bg_input"],
            fg="#B8C7DC",
            font=("Consolas", 9),
            relief="flat",
            state="disabled",
        )
        self.txt_log.pack(fill="x")

    # -----------------------------------------------------------------------
    # Thread-Sicherheit & Logging
    # -----------------------------------------------------------------------
    def log(self, message: str) -> None:
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        line = f"[{ts}] {message}\n"
        self._ui_queue.put(lambda: self._append_log_line(line))

    def _append_log_line(self, line: str) -> None:
        self.txt_log.configure(state="normal")
        self.txt_log.insert("end", line)
        self.txt_log.see("end")
        self.txt_log.configure(state="disabled")

    def _clear_log(self) -> None:
        self.txt_log.configure(state="normal")
        self.txt_log.delete("1.0", "end")
        self.txt_log.configure(state="disabled")

    def _export_log(self) -> None:
        path = filedialog.asksaveasfilename(
            title="Protokoll speichern",
            defaultextension=".txt",
            filetypes=[("Textdatei", "*.txt")],
            initialfile="win11_safe_clean_log.txt",
        )
        if not path:
            return
        content = self.txt_log.get("1.0", "end")
        with open(path, "w", encoding="utf-8") as handle:
            handle.write(content)
        self.log(f"[OK] Protokoll exportiert nach: {path}")

    def _poll_ui_queue(self) -> None:
        try:
            while True:
                callback = self._ui_queue.get_nowait()
                callback()
        except queue.Empty:
            pass
        self.after(80, self._poll_ui_queue)

    def _set_busy(self, busy: bool) -> None:
        self._busy = busy
        state = "disabled" if busy else "normal"
        for btn in (
            self.btn_temp_scan,
            self.btn_temp_clean,
            self.btn_autostart_read,
            self.btn_winget_scan,
            self.btn_sfc,
            self.btn_dism,
        ):
            btn.configure(state=state)

    def _run_in_thread(self, worker: Callable[[], None]) -> None:
        if self._busy:
            self.log("[INFO] Es läuft bereits eine Aktion — bitte kurz warten.")
            return
        self._set_busy(True)

        def runner() -> None:
            try:
                worker()
            finally:
                self._ui_queue.put(lambda: self._set_busy(False))

        threading.Thread(target=runner, daemon=True).start()

    # -----------------------------------------------------------------------
    # Button-Handler (ausschließlich auf expliziten Klick)
    # -----------------------------------------------------------------------
    def _on_temp_scan(self) -> None:
        inc_t, inc_e, inc_f, inc_r = (
            self.var_temp.get(),
            self.var_edge.get(),
            self.var_firefox.get(),
            self.var_recycle.get(),
        )
        if not any((inc_t, inc_e, inc_f, inc_r)):
            messagebox.showinfo(APP_TITLE, "Bitte mindestens ein Ziel auswählen.")
            return

        def worker() -> None:
            summaries = scan_temp_targets(inc_t, inc_e, inc_f, inc_r, self.log)
            total_eligible = sum(s.eligible_bytes for s in summaries)
            total_all = sum(s.total_bytes for s in summaries)

            def update_ui() -> None:
                for row in self.tree_temp.get_children():
                    self.tree_temp.delete(row)
                for s in summaries:
                    self.tree_temp.insert(
                        "",
                        "end",
                        values=(
                            s.label,
                            s.path_display,
                            format_bytes(s.total_bytes),
                            format_bytes(s.eligible_bytes),
                            str(s.eligible_count),
                            str(s.recent_count),
                        ),
                    )
                self.lbl_temp_summary.configure(
                    text=f"Gesamt: {format_bytes(total_all)}  |  Löschbar (>24h): {format_bytes(total_eligible)}"
                )

            self._ui_queue.put(update_ui)

        self._run_in_thread(worker)

    def _on_temp_clean(self) -> None:
        inc_t, inc_e, inc_f, inc_r = (
            self.var_temp.get(),
            self.var_edge.get(),
            self.var_firefox.get(),
            self.var_recycle.get(),
        )
        if not any((inc_t, inc_e, inc_f, inc_r)):
            messagebox.showinfo(APP_TITLE, "Bitte mindestens ein Ziel auswählen.")
            return

        confirm = messagebox.askyesno(
            APP_TITLE,
            "Ausgewählte Temp-/Cache-Dateien (älter als 24 Stunden) jetzt sicher bereinigen?",
        )
        if not confirm:
            return

        def worker() -> None:
            freed, deleted, locked, recent = clean_temp_targets(
                inc_t, inc_e, inc_f, inc_r, self.log
            )
            summaries = scan_temp_targets(inc_t, inc_e, inc_f, inc_r, self.log)

            def update_ui() -> None:
                for row in self.tree_temp.get_children():
                    self.tree_temp.delete(row)
                for s in summaries:
                    self.tree_temp.insert(
                        "",
                        "end",
                        values=(
                            s.label,
                            s.path_display,
                            format_bytes(s.total_bytes),
                            format_bytes(s.eligible_bytes),
                            str(s.eligible_count),
                            str(s.recent_count),
                        ),
                    )
                self.lbl_temp_summary.configure(
                    text=(
                        f"Freigegeben: {format_bytes(freed)}  |  "
                        f"Gelöscht: {deleted}  |  Gesperrt übersprungen: {locked}"
                    )
                )

            self._ui_queue.put(update_ui)

        self._run_in_thread(worker)

    def _on_autostart_read(self) -> None:
        def worker() -> None:
            entries = read_autostart_entries(self.log)

            def update_ui() -> None:
                for row in self.tree_autostart.get_children():
                    self.tree_autostart.delete(row)
                for item in entries:
                    self.tree_autostart.insert(
                        "",
                        "end",
                        values=(item.name, item.source, item.entry_type, item.command),
                    )

            self._ui_queue.put(update_ui)

        self._run_in_thread(worker)

    def _on_winget_scan(self) -> None:
        self.lbl_winget_status.configure(text="Suche über winget läuft...")

        def worker() -> None:
            items, status = run_winget_upgrade_check(self.log)

            def update_ui() -> None:
                for row in self.tree_winget.get_children():
                    self.tree_winget.delete(row)
                for pkg in items:
                    self.tree_winget.insert(
                        "",
                        "end",
                        values=(
                            pkg.name,
                            pkg.package_id,
                            pkg.installed_version,
                            pkg.available_version,
                            pkg.source,
                        ),
                    )
                self.lbl_winget_status.configure(text=status)

            self._ui_queue.put(update_ui)

        self._run_in_thread(worker)

    def _on_integrity_check(self, mode: str) -> None:
        self.lbl_integrity_verdict.configure(
            text=f"Status: Schreibgeschützte {mode.upper()}-Prüfung läuft..."
        )

        def worker() -> None:
            level, verdict, output = run_readonly_integrity_cmd(mode, self.log)

            def update_ui() -> None:
                color = COLORS["success"] if level == "OK" else COLORS["warning"]
                self.lbl_integrity_verdict.configure(text=f"Status: {verdict}", fg=color)
                self.txt_integrity.configure(state="normal")
                self.txt_integrity.delete("1.0", "end")
                self.txt_integrity.insert("end", output or verdict)
                self.txt_integrity.configure(state="disabled")

            self._ui_queue.put(update_ui)

        self._run_in_thread(worker)


def main() -> None:
    app = Win11SafeCleanApp()
    app.mainloop()


if __name__ == "__main__":
    main()
`;

export const PYTHON_SCRIPT_CUSTOMTKINTER = String.raw`#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
Win11 Safe-Clean & Audit (CustomTkinter Fluent Dark-Mode)
=========================================================
Moderne Windows-11-Dark-Mode-GUI auf Basis von CustomTkinter.
Installation der GUI-Bibliothek:
    pip install customtkinter

STRIKTE SICHERHEITS- UND SYSTEMREGELN (Anti-Glitch):
  1. KEINE Eingriffe in die Windows-Registry (ausschließlich winreg.KEY_READ).
  2. KEINE Änderungen an Systemdiensten, Gruppenrichtlinien oder Energieplänen.
  3. KEINE Installation von Hintergrunddiensten oder eigenen Autostart-Einträgen.
  4. Löschvorgänge betreffen ausschließlich nutzerspezifische Temp-/Cache-Pfade
     mit 24-Stunden-Altersgrenze (keine Systemordner wie C:\Windows\System32).
  5. Jede Aktion startet erst nach explizitem Button-Klick (kein Auto-Scan).
"""

from __future__ import annotations

import ctypes
import datetime
import glob
import os
import queue
import re
import subprocess
import sys
import threading
import time
from dataclasses import dataclass
from pathlib import Path
from tkinter import filedialog, messagebox, ttk
from typing import Callable, List, Tuple

try:
    import customtkinter as ctk
except ImportError:
    print(
        "Fehler: 'customtkinter' ist nicht installiert.\n"
        "Bitte installieren mit: pip install customtkinter\n"
        "Oder nutzen Sie die Zero-Dependency-Variante (tkinter)."
    )
    sys.exit(1)

try:
    import winreg
except ImportError:
    winreg = None  # type: ignore[assignment]


APP_TITLE = "Win11 Safe-Clean & Audit"
MIN_FILE_AGE_SECONDS = 24 * 60 * 60  # 86400 Sekunden = 24 Stunden

FORBIDDEN_SYSTEM_ROOTS = (
    "c:\\windows",
    "c:\\windows\\system32",
    "c:\\program files",
    "c:\\program files (x86)",
    "c:\\programdata",
    "c:\\system volume information",
    "c:\\$recycle.bin",
)


@dataclass
class TempScanSummary:
    label: str
    path_display: str
    total_bytes: int
    eligible_bytes: int
    eligible_count: int
    recent_count: int


@dataclass
class AutostartItem:
    name: str
    source: str
    command: str
    entry_type: str


@dataclass
class WingetItem:
    name: str
    package_id: str
    installed_version: str
    available_version: str
    source: str


def format_bytes(num_bytes: int) -> str:
    if num_bytes <= 0:
        return "0,00 MB"
    kb = 1024
    mb = kb * 1024
    gb = mb * 1024
    if num_bytes >= gb:
        return f"{num_bytes / gb:.2f}".replace(".", ",") + " GB"
    if num_bytes >= mb:
        return f"{num_bytes / mb:.2f}".replace(".", ",") + " MB"
    return f"{num_bytes / kb:.1f}".replace(".", ",") + " KB"


def is_windows() -> bool:
    return sys.platform.startswith("win")


def is_user_admin() -> bool:
    if not is_windows():
        return False
    try:
        return bool(ctypes.windll.shell32.IsUserAnAdmin())
    except Exception:
        return False


def get_allowed_temp_roots(
    include_temp: bool, include_edge: bool, include_firefox: bool
) -> List[Tuple[str, List[Path]]]:
    targets: List[Tuple[str, List[Path]]] = []
    local_app_data = os.environ.get("LOCALAPPDATA", "")

    if include_temp:
        temp_dir = os.environ.get("TEMP") or os.environ.get("TMP") or ""
        paths = [Path(temp_dir)] if temp_dir and os.path.isdir(temp_dir) else []
        targets.append(("Benutzer-Temp (%TEMP%)", paths))

    if include_edge and local_app_data:
        candidates = [
            Path(local_app_data) / "Microsoft" / "Edge" / "User Data" / "Default" / "Cache",
            Path(local_app_data) / "Microsoft" / "Edge" / "User Data" / "Default" / "Code Cache",
        ]
        targets.append(("Microsoft Edge Cache", [p for p in candidates if p.is_dir()]))

    if include_firefox and local_app_data:
        pattern = str(
            Path(local_app_data) / "Mozilla" / "Firefox" / "Profiles" / "*" / "cache2"
        )
        targets.append(
            ("Mozilla Firefox Cache", [Path(p) for p in glob.glob(pattern) if os.path.isdir(p)])
        )

    return targets


def is_safe_user_path(candidate: Path, allowed_roots: List[Path]) -> bool:
    """Blockiert strikt C:\Windows\System32 & andere Systemordner (Anti-Glitch Regel 4)."""
    try:
        resolved = os.path.realpath(str(candidate)).lower()
        for forbidden in FORBIDDEN_SYSTEM_ROOTS:
            if resolved == forbidden or resolved.startswith(forbidden + "\\"):
                return False
        for root in allowed_roots:
            root_real = os.path.realpath(str(root)).lower()
            if os.path.commonpath([resolved, root_real]) == root_real:
                return True
    except (ValueError, OSError):
        return False
    return False


class _SHQUERYRBINFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", ctypes.c_ulong),
        ("i64Size", ctypes.c_longlong),
        ("i64NumItems", ctypes.c_longlong),
    ]


def query_recycle_bin_stats() -> Tuple[int, int]:
    if not is_windows():
        return 0, 0
    try:
        info = _SHQUERYRBINFO()
        info.cbSize = ctypes.sizeof(_SHQUERYRBINFO)
        if ctypes.windll.shell32.SHQueryRecycleBinW(None, ctypes.byref(info)) == 0:
            return max(0, int(info.i64Size)), max(0, int(info.i64NumItems))
    except Exception:
        pass
    return 0, 0


def empty_recycle_bin_safe() -> Tuple[bool, str]:
    if not is_windows():
        return False, "Nur unter Windows 11 verfügbar."
    try:
        flags = 0x00000001 | 0x00000002 | 0x00000004
        hr = ctypes.windll.shell32.SHEmptyRecycleBinW(None, None, flags)
        return True, (
            "Papierkorb über Windows Shell API geleert."
            if hr == 0
            else f"Papierkorb unverändert (HRESULT {hr})."
        )
    except Exception as exc:
        return False, f"Fehler beim Leeren des Papierkorbs: {exc}"


def scan_temp_targets(
    inc_t: bool, inc_e: bool, inc_f: bool, inc_r: bool, log_fn: Callable[[str], None]
) -> List[TempScanSummary]:
    summaries: List[TempScanSummary] = []
    cutoff_ts = time.time() - MIN_FILE_AGE_SECONDS

    for label, roots in get_allowed_temp_roots(inc_t, inc_e, inc_f):
        total_b = elig_b = elig_c = rec_c = 0
        for root in roots:
            log_fn(f"[SCAN] {root}")
            for dirpath, _dnames, filenames in os.walk(root, followlinks=False):
                for fname in filenames:
                    fpath = Path(dirpath) / fname
                    if not is_safe_user_path(fpath, roots):
                        continue
                    try:
                        st = fpath.lstat()
                        total_b += st.st_size
                        if st.st_mtime < cutoff_ts:
                            elig_b += st.st_size
                            elig_c += 1
                        else:
                            rec_c += 1
                    except (PermissionError, OSError):
                        pass
        disp = str(roots[0]) if len(roots) == 1 else (f"{len(roots)} Ordner" if roots else "Nicht vorhanden")
        summaries.append(TempScanSummary(label, disp, total_b, elig_b, elig_c, rec_c))

    if inc_r:
        rb_b, rb_i = query_recycle_bin_stats()
        log_fn(f"[SCAN] Papierkorb: {rb_i} Objekte ({format_bytes(rb_b)})")
        summaries.append(
            TempScanSummary("Papierkorb", "Windows Shell API", rb_b, rb_b, rb_i, 0)
        )
    return summaries


def clean_temp_targets(
    inc_t: bool, inc_e: bool, inc_f: bool, inc_r: bool, log_fn: Callable[[str], None]
) -> Tuple[int, int, int, int]:
    cutoff_ts = time.time() - MIN_FILE_AGE_SECONDS
    freed = deleted = locked = recent = 0

    for label, roots in get_allowed_temp_roots(inc_t, inc_e, inc_f):
        if not roots:
            continue
        log_fn(f"[CLEAN] Bereinige (> 24h): {label}")
        for root in roots:
            for dirpath, dirnames, filenames in os.walk(root, topdown=False, followlinks=False):
                for fname in filenames:
                    fpath = Path(dirpath) / fname
                    if not is_safe_user_path(fpath, roots):
                        continue
                    try:
                        st = fpath.lstat()
                        if st.st_mtime >= cutoff_ts:
                            recent += 1
                            continue
                        size = st.st_size
                        fpath.unlink()
                        freed += size
                        deleted += 1
                    except (PermissionError, OSError):
                        locked += 1
                for dname in dirnames:
                    dpath = Path(dirpath) / dname
                    if dpath != root and is_safe_user_path(dpath, roots):
                        try:
                            if dpath.lstat().st_mtime < cutoff_ts:
                                dpath.rmdir()
                        except (PermissionError, OSError):
                            pass

    if inc_r:
        rb_b, rb_i = query_recycle_bin_stats()
        if rb_b > 0 or rb_i > 0:
            ok, msg = empty_recycle_bin_safe()
            log_fn(f"[CLEAN] {msg}")
            if ok:
                freed += rb_b
                deleted += rb_i

    log_fn(
        f"[ERGEBNIS] Freigegeben: {format_bytes(freed)} | Gelöscht: {deleted} | "
        f"Gesperrt übersprungen: {locked} | <24h geschützt: {recent}"
    )
    return freed, deleted, locked, recent


def read_autostart_entries(log_fn: Callable[[str], None]) -> List[AutostartItem]:
    entries: List[AutostartItem] = []
    subkey = r"Software\Microsoft\Windows\CurrentVersion\Run"
    if winreg is not None and is_windows():
        log_fn(f"[READ] HKCU\\{subkey} (winreg.KEY_READ)")
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, subkey, 0, winreg.KEY_READ) as key:
                idx = 0
                while True:
                    try:
                        name, val, _t = winreg.EnumValue(key, idx)
                        entries.append(AutostartItem(str(name), "HKCU\\...\\Run", str(val), "Registry (Nur Lesen)"))
                        idx += 1
                    except OSError:
                        break
        except OSError as exc:
            log_fn(f"[WARN] HKCU\\Run Lesefehler: {exc}")

    appdata = os.environ.get("APPDATA", "")
    if appdata:
        startup_dir = Path(appdata) / "Microsoft" / "Windows" / "Start Menu" / "Programs" / "Startup"
        if startup_dir.is_dir():
            for item in sorted(startup_dir.iterdir()):
                if item.name.lower() != "desktop.ini":
                    entries.append(
                        AutostartItem(item.name, "Benutzer-Startup-Ordner", str(item), "Verknüpfung / Datei")
                    )
    log_fn(f"[OK] {len(entries)} Autostart-Einträge gelesen.")
    return entries


def run_winget_upgrade_check(log_fn: Callable[[str], None]) -> Tuple[List[WingetItem], str]:
    cmd = ["winget", "list", "--upgrade-available", "--accept-source-agreements"]
    log_fn(f"[CMD] {' '.join(cmd)}")
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            timeout=120,
        )
        lines = [ln.replace("\r", "").rstrip() for ln in proc.stdout.splitlines() if ln.strip()]
        sep = next((i for i, ln in enumerate(lines) if re.match(r"^-{10,}$", ln.strip())), -1)
        items: List[WingetItem] = []
        if sep >= 0:
            for ln in lines[sep + 1 :]:
                s = ln.strip()
                if not s or re.match(r"^\d+\s+(upgrades?|Aktualisierungen)", s, re.I):
                    continue
                cols = re.split(r"\s{2,}", s)
                if len(cols) >= 4:
                    items.append(WingetItem(cols[0], cols[1], cols[2], cols[3], cols[4] if len(cols) >= 5 else "winget"))
        log_fn(f"[OK] winget-Check beendet: {len(items)} Updates gefunden.")
        return items, (f"{len(items)} Updates verfügbar" if items else "Alle Pakete aktuell.")
    except FileNotFoundError:
        log_fn("[FEHLER] winget ist nicht installiert.")
        return [], "winget nicht gefunden."
    except Exception as exc:
        log_fn(f"[FEHLER] winget: {exc}")
        return [], str(exc)


def run_readonly_integrity_cmd(mode: str, log_fn: Callable[[str], None]) -> Tuple[str, str]:
    if not is_user_admin():
        log_fn(f"[WARN] {mode.upper()}: Administratorrechte erforderlich.")
        return "Administratorrechte erforderlich", "Bitte mit Administratorrechten ausführen."

    cmd = ["sfc", "/verifyonly"] if mode == "sfc" else ["DISM", "/Online", "/Cleanup-Image", "/CheckHealth"]
    log_fn(f"[CMD] {' '.join(cmd)}")
    try:
        proc = subprocess.run(
            cmd,
            capture_output=True,
            creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            timeout=600,
        )
        raw = proc.stdout + proc.stderr
        text = (
            raw.decode("utf-16le", errors="replace").replace("\x00", "")
            if b"\x00" in raw[:64]
            else raw.decode("utf-8", errors="replace")
        ).strip()
        verdict = (
            "Systemdateien sind intakt (Exit-Code 0)."
            if proc.returncode == 0
            else f"Prüfung beendet mit Exit-Code {proc.returncode}."
        )
        log_fn(f"[OK] {' '.join(cmd)} -> {verdict}")
        return verdict, text
    except Exception as exc:
        log_fn(f"[FEHLER] {exc}")
        return "Fehler bei der Prüfung", str(exc)


class Win11SafeCleanApp(ctk.CTk):
    def __init__(self) -> None:
        super().__init__()
        ctk.set_appearance_mode("dark")
        ctk.set_default_color_theme("blue")

        self.title(APP_TITLE)
        self.geometry("1100x760")
        self.minsize(940, 640)

        self._ui_queue: "queue.Queue[Callable[[], None]]" = queue.Queue()
        self._busy = False

        self.var_temp = ctk.BooleanVar(value=True)
        self.var_edge = ctk.BooleanVar(value=False)
        self.var_firefox = ctk.BooleanVar(value=False)
        self.var_recycle = ctk.BooleanVar(value=False)

        self._configure_treeview()
        self._build_ui()
        self.log("[BEREIT] Kein automatischer Start-Scan aktiv. Wählen Sie eine Aktion per Klick.")
        self.after(80, self._poll_queue)

    def _configure_treeview(self) -> None:
        style = ttk.Style(self)
        style.theme_use("clam")
        style.configure(
            "CTkDark.Treeview",
            background="#11161F",
            fieldbackground="#11161F",
            foreground="#E6EDF3",
            rowheight=28,
            borderwidth=0,
            font=("Segoe UI", 9),
        )
        style.configure(
            "CTkDark.Treeview.Heading",
            background="#1B222E",
            foreground="#9BA7B8",
            relief="flat",
            font=("Segoe UI", 9, "bold"),
        )

    def _build_ui(self) -> None:
        # Header
        top = ctk.CTkFrame(self, corner_radius=0, fg_color="#141922", height=54)
        top.pack(fill="x", side="top")
        ctk.CTkLabel(
            top, text=APP_TITLE, font=ctk.CTkFont(family="Segoe UI", size=16, weight="bold")
        ).pack(side="left", padx=20, pady=12)

        role = "Administrator" if is_user_admin() else "Standardbenutzer"
        ctk.CTkLabel(
            top,
            text=f"Anti-Glitch-Modus  ·  Nur Lese-Registry  ·  {role}",
            text_color="#9BA7B8",
            font=ctk.CTkFont(family="Segoe UI", size=12),
        ).pack(side="right", padx=20)

        # Tabs
        self.tabs = ctk.CTkTabview(self, fg_color="#141922", segmented_button_selected_color="#0EA5E9")
        self.tabs.pack(fill="both", expand=True, padx=16, pady=(10, 8))

        t1 = self.tabs.add("1. Safe Temp-Clean")
        t2 = self.tabs.add("2. Autostart-Inspektor")
        t3 = self.tabs.add("3. App- & Paket-Check")
        t4 = self.tabs.add("4. System-Integrität")

        self._build_t1(t1)
        self._build_t2(t2)
        self._build_t3(t3)
        self._build_t4(t4)

        # Schmales Log-Fenster unten
        log_wrap = ctk.CTkFrame(self, fg_color="#141922", corner_radius=8)
        log_wrap.pack(fill="x", side="bottom", padx=16, pady=(0, 12))

        log_bar = ctk.CTkFrame(log_wrap, fg_color="transparent")
        log_bar.pack(fill="x", padx=10, pady=(6, 2))
        ctk.CTkLabel(log_bar, text="Befehls- & Ergebnisprotokoll", text_color="#9BA7B8").pack(side="left")
        ctk.CTkButton(log_bar, text="Export", width=70, height=24, command=self._export_log).pack(side="right", padx=(6, 0))
        ctk.CTkButton(log_bar, text="Leeren", width=70, height=24, fg_color="#273142", command=self._clear_log).pack(side="right")

        self.txt_log = ctk.CTkTextbox(
            log_wrap, height=110, fg_color="#0C0F14", text_color="#B8C7DC", font=("Consolas", 11)
        )
        self.txt_log.pack(fill="x", padx=10, pady=(2, 8))
        self.txt_log.configure(state="disabled")

    def _build_t1(self, parent: ctk.CTkFrame) -> None:
        opts = ctk.CTkFrame(parent, fg_color="#1B222E")
        opts.pack(fill="x", padx=8, pady=(6, 10))
        for txt, var in [
            ("%TEMP%", self.var_temp),
            ("Edge Cache", self.var_edge),
            ("Firefox Cache", self.var_firefox),
            ("Papierkorb (Shell API)", self.var_recycle),
        ]:
            ctk.CTkCheckBox(opts, text=txt, variable=var).pack(side="left", padx=14, pady=10)

        bar = ctk.CTkFrame(parent, fg_color="transparent")
        bar.pack(fill="x", padx=8, pady=(0, 10))
        self.btn_t1_scan = ctk.CTkButton(bar, text="Größe berechnen", command=self._on_temp_scan)
        self.btn_t1_scan.pack(side="left", padx=(0, 10))
        self.btn_t1_clean = ctk.CTkButton(bar, text="Sicher bereinigen (> 24h)", fg_color="#273142", command=self._on_temp_clean)
        self.btn_t1_clean.pack(side="left")
        self.lbl_t1 = ctk.CTkLabel(bar, text="Noch kein Scan ausgeführt.", text_color="#9BA7B8")
        self.lbl_t1.pack(side="right")

        self.tree_t1 = ttk.Treeview(
            parent, columns=("z", "p", "g", "l", "c", "s"), show="headings", style="CTkDark.Treeview"
        )
        for cid, lbl, w in [
            ("z", "Ziel", 180), ("p", "Pfad", 320), ("g", "Gesamt", 110),
            ("l", "Löschbar (>24h)", 120), ("c", "Dateien (>24h)", 110), ("s", "<24h geschützt", 110),
        ]:
            self.tree_t1.heading(cid, text=lbl)
            self.tree_t1.column(cid, width=w)
        self.tree_t1.pack(fill="both", expand=True, padx=8, pady=(0, 8))

    def _build_t2(self, parent: ctk.CTkFrame) -> None:
        bar = ctk.CTkFrame(parent, fg_color="transparent")
        bar.pack(fill="x", padx=8, pady=(6, 10))
        self.btn_t2_read = ctk.CTkButton(bar, text="Autostart-Einträge einlesen", command=self._on_autostart_read)
        self.btn_t2_read.pack(side="left", padx=(0, 10))
        ctk.CTkButton(
            bar,
            text="Windows Task-Manager Autostart öffnen",
            fg_color="#273142",
            command=self._open_taskmgr,
        ).pack(side="left")

        self.tree_t2 = ttk.Treeview(
            parent, columns=("n", "q", "t", "b"), show="headings", style="CTkDark.Treeview"
        )
        for cid, lbl, w in [("n", "Name", 180), ("q", "Quelle", 160), ("t", "Typ", 150), ("b", "Befehl", 460)]:
            self.tree_t2.heading(cid, text=lbl)
            self.tree_t2.column(cid, width=w)
        self.tree_t2.pack(fill="both", expand=True, padx=8, pady=(0, 8))

    def _build_t3(self, parent: ctk.CTkFrame) -> None:
        bar = ctk.CTkFrame(parent, fg_color="transparent")
        bar.pack(fill="x", padx=8, pady=(6, 10))
        self.btn_t3_scan = ctk.CTkButton(bar, text="Nach Updates suchen (winget)", command=self._on_winget_scan)
        self.btn_t3_scan.pack(side="left", padx=(0, 10))
        ctk.CTkButton(
            bar, text="Alle via winget aktualisieren", fg_color="#273142", command=self._open_winget_terminal
        ).pack(side="left")
        self.lbl_t3 = ctk.CTkLabel(bar, text="Bereit.", text_color="#9BA7B8")
        self.lbl_t3.pack(side="right")

        self.tree_t3 = ttk.Treeview(
            parent, columns=("n", "id", "v", "a", "s"), show="headings", style="CTkDark.Treeview"
        )
        for cid, lbl, w in [
            ("n", "Programm", 250), ("id", "Paket-ID", 260), ("v", "Installiert", 130),
            ("a", "Verfügbar", 130), ("s", "Quelle", 100),
        ]:
            self.tree_t3.heading(cid, text=lbl)
            self.tree_t3.column(cid, width=w)
        self.tree_t3.pack(fill="both", expand=True, padx=8, pady=(0, 8))

    def _build_t4(self, parent: ctk.CTkFrame) -> None:
        bar = ctk.CTkFrame(parent, fg_color="transparent")
        bar.pack(fill="x", padx=8, pady=(6, 10))
        self.btn_t4_sfc = ctk.CTkButton(bar, text="SFC prüfen (sfc /verifyonly)", command=lambda: self._on_integrity("sfc"))
        self.btn_t4_sfc.pack(side="left", padx=(0, 10))
        self.btn_t4_dism = ctk.CTkButton(
            bar, text="DISM prüfen (/CheckHealth)", fg_color="#273142", command=lambda: self._on_integrity("dism")
        )
        self.btn_t4_dism.pack(side="left")

        self.lbl_t4 = ctk.CTkLabel(parent, text="Status: Noch keine Prüfung gestartet.", anchor="w")
        self.lbl_t4.pack(fill="x", padx=10, pady=(0, 8))

        self.txt_t4 = ctk.CTkTextbox(parent, fg_color="#0C0F14", font=("Consolas", 11))
        self.txt_t4.pack(fill="both", expand=True, padx=8, pady=(0, 8))
        self.txt_t4.configure(state="disabled")

    def log(self, msg: str) -> None:
        ts = datetime.datetime.now().strftime("%H:%M:%S")
        self._ui_queue.put(lambda: self._append_log(f"[{ts}] {msg}\n"))

    def _append_log(self, line: str) -> None:
        self.txt_log.configure(state="normal")
        self.txt_log.insert("end", line)
        self.txt_log.see("end")
        self.txt_log.configure(state="disabled")

    def _clear_log(self) -> None:
        self.txt_log.configure(state="normal")
        self.txt_log.delete("1.0", "end")
        self.txt_log.configure(state="disabled")

    def _export_log(self) -> None:
        path = filedialog.asksaveasfilename(defaultextension=".txt", initialfile="win11_safe_clean_log.txt")
        if path:
            with open(path, "w", encoding="utf-8") as fh:
                fh.write(self.txt_log.get("1.0", "end"))
            self.log(f"[OK] Log gespeichert: {path}")

    def _poll_queue(self) -> None:
        try:
            while True:
                self._ui_queue.get_nowait()()
        except queue.Empty:
            pass
        self.after(80, self._poll_queue)

    def _set_busy(self, busy: bool) -> None:
        self._busy = busy
        state = "disabled" if busy else "normal"
        for btn in (self.btn_t1_scan, self.btn_t1_clean, self.btn_t2_read, self.btn_t3_scan, self.btn_t4_sfc, self.btn_t4_dism):
            btn.configure(state=state)

    def _run_thread(self, fn: Callable[[], None]) -> None:
        if self._busy:
            return
        self._set_busy(True)

        def runner() -> None:
            try:
                fn()
            finally:
                self._ui_queue.put(lambda: self._set_busy(False))

        threading.Thread(target=runner, daemon=True).start()

    def _on_temp_scan(self) -> None:
        args = (self.var_temp.get(), self.var_edge.get(), self.var_firefox.get(), self.var_recycle.get())
        if not any(args):
            messagebox.showinfo(APP_TITLE, "Bitte mindestens ein Ziel wählen.")
            return

        def worker() -> None:
            res = scan_temp_targets(*args, self.log)
            elig = sum(r.eligible_bytes for r in res)

            def ui() -> None:
                for row in self.tree_t1.get_children():
                    self.tree_t1.delete(row)
                for r in res:
                    self.tree_t1.insert("", "end", values=(r.label, r.path_display, format_bytes(r.total_bytes), format_bytes(r.eligible_bytes), r.eligible_count, r.recent_count))
                self.lbl_t1.configure(text=f"Löschbar (>24h): {format_bytes(elig)}")

            self._ui_queue.put(ui)

        self._run_thread(worker)

    def _on_temp_clean(self) -> None:
        args = (self.var_temp.get(), self.var_edge.get(), self.var_firefox.get(), self.var_recycle.get())
        if not any(args) or not messagebox.askyesno(APP_TITLE, "Dateien älter als 24 Stunden sicher bereinigen?"):
            return

        def worker() -> None:
            freed, deleted, locked, _rec = clean_temp_targets(*args, self.log)
            res = scan_temp_targets(*args, self.log)

            def ui() -> None:
                for row in self.tree_t1.get_children():
                    self.tree_t1.delete(row)
                for r in res:
                    self.tree_t1.insert("", "end", values=(r.label, r.path_display, format_bytes(r.total_bytes), format_bytes(r.eligible_bytes), r.eligible_count, r.recent_count))
                self.lbl_t1.configure(text=f"Freigegeben: {format_bytes(freed)} | Gelöscht: {deleted} | Gesperrt: {locked}")

            self._ui_queue.put(ui)

        self._run_thread(worker)

    def _on_autostart_read(self) -> None:
        def worker() -> None:
            items = read_autostart_entries(self.log)

            def ui() -> None:
                for row in self.tree_t2.get_children():
                    self.tree_t2.delete(row)
                for it in items:
                    self.tree_t2.insert("", "end", values=(it.name, it.source, it.entry_type, it.command))

            self._ui_queue.put(ui)

        self._run_thread(worker)

    def _open_taskmgr(self) -> None:
        self.log("[CMD] taskmgr /0 /startup")
        try:
            subprocess.Popen(["taskmgr", "/0", "/startup"], shell=False)
        except Exception as exc:
            self.log(f"[FEHLER] {exc}")

    def _on_winget_scan(self) -> None:
        def worker() -> None:
            items, status = run_winget_upgrade_check(self.log)

            def ui() -> None:
                for row in self.tree_t3.get_children():
                    self.tree_t3.delete(row)
                for p in items:
                    self.tree_t3.insert("", "end", values=(p.name, p.package_id, p.installed_version, p.available_version, p.source))
                self.lbl_t3.configure(text=status)

            self._ui_queue.put(ui)

        self._run_thread(worker)

    def _open_winget_terminal(self) -> None:
        self.log("[CMD] Öffne Terminal: winget upgrade --all")
        try:
            subprocess.Popen(["cmd.exe", "/c", "start", "Win11 winget Upgrade", "cmd.exe", "/k", "winget upgrade --all"], shell=False)
        except Exception as exc:
            self.log(f"[FEHLER] {exc}")

    def _on_integrity(self, mode: str) -> None:
        self.lbl_t4.configure(text=f"Status: {mode.upper()}-Prüfung läuft...")

        def worker() -> None:
            verdict, out = run_readonly_integrity_cmd(mode, self.log)

            def ui() -> None:
                self.lbl_t4.configure(text=f"Status: {verdict}")
                self.txt_t4.configure(state="normal")
                self.txt_t4.delete("1.0", "end")
                self.txt_t4.insert("end", out)
                self.txt_t4.configure(state="disabled")

            self._ui_queue.put(ui)

        self._run_thread(worker)


if __name__ == "__main__":
    Win11SafeCleanApp().mainloop()
`;

export function getPythonScript(variant: ScriptVariant): {
  filename: string;
  code: string;
  requiresPip: string | null;
} {
  if (variant === 'customtkinter') {
    return {
      filename: 'win11_safe_clean_audit_ctk.py',
      code: PYTHON_SCRIPT_CUSTOMTKINTER,
      requiresPip: 'pip install customtkinter',
    };
  }
  return {
    filename: 'win11_safe_clean_audit.py',
    code: PYTHON_SCRIPT_TKINTER,
    requiresPip: null,
  };
}

export function generateWindowsBatchLauncher(pyFilename: string): string {
  return [
    '@echo off',
    'title Win11 Safe-Clean ^& Audit',
    'cd /d "%~dp0"',
    `python "${pyFilename}"`,
    'if errorlevel 1 (',
    '  echo.',
    '  echo Python 3 konnte nicht gestartet werden. Bitte Python 3.9+ installieren.',
    '  pause',
    ')',
    '',
  ].join('\r\n');
}
