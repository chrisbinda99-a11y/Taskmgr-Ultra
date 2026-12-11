# Win11 Safe-Clean & Audit

Modernes, übersichtliches Windows-11-Wartungs- und Audit-Tool im Dark-Mode (Python-GUI mit `tkinter` oder `customtkinter`) inklusive interaktiver Web-Vorschau.

## Sicherheitsregeln (Anti-Glitch)

1. **Keine Eingriffe in die Windows-Registry** (ausschließlich `winreg.KEY_READ`).
2. **Keine Änderungen an Systemdiensten, Gruppenrichtlinien oder Energieplänen.**
3. **Keine Installation eigener Hintergrunddienste oder Autostart-Einträge.**
4. **Strikt nutzerspezifische Temp-Bereinigung (> 24 Stunden):** Systemordner wie `C:\Windows\System32` sind blockiert; gesperrte Dateien werden sauber übersprungen und jede Aktion wird geloggt.
5. **Keine automatischen Hintergrund-Scans beim Start:** Jede Aktion erfolgt erst nach explizitem Klick.

## Funktionsumfang

- **Safe Temp-Clean:** Größenberechnung und sichere Bereinigung (> 24h) für `%TEMP%`, optional Microsoft Edge Cache, Mozilla Firefox Cache und Papierkorb (über Windows Shell API).
- **Autostart-Inspektor (Nur Lesen + Sprung):** Tabellarische Anzeige von `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` und dem Benutzer-Startup-Ordner sowie direkter Sprung zum Task-Manager (`taskmgr /0 /startup`).
- **App- & Paket-Check (`winget`):** Prüfung auf veraltete Pakete (`winget list --upgrade-available`) und optionales Update im sichtbaren Terminal (`winget upgrade --all`).
- **System-Integrität (SFC / DISM):** Schreibgeschützte Prüfungen (`sfc /verifyonly` und `DISM /Online /Cleanup-Image /CheckHealth`).

## Nutzung

### Python-Skript unter Windows 11 ausführen

Die vollständigen Skripte (`win11_safe_clean_audit.py` für die Standardbibliothek `tkinter` und `win11_safe_clean_audit_ctk.py` für `customtkinter`) können direkt über die Web-Oberfläche heruntergeladen werden:

```powershell
# Zero-Dependency-Variante (Python 3.9+):
python win11_safe_clean_audit.py

# Optional für die CustomTkinter-Variante:
pip install customtkinter
python win11_safe_clean_audit_ctk.py
```

### Web-Vorschau lokal starten

```bash
npm install
npm run dev
```
