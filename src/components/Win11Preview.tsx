import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  Eraser,
  FolderOpen,
  ListChecks,
  Package,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import {
  AutostartEntry,
  DEMO_AUTOSTART_ENTRIES,
  INITIAL_DEMO_TEMP_FILES,
  LogEntry,
  SAMPLE_WINGET_STDOUT,
  TempCleanResult,
  TempFileEntry,
  TempTargetId,
  TempTargetSummary,
  WingetUpgradeEntry,
  executeSafeTempClean,
  formatBytes,
  parseWingetUpgradeOutput,
  summarizeTempTargets,
} from '../utils/auditLogic';
import { AutostartTab } from './tabs/AutostartTab';
import { IntegrityCheckState, IntegrityTab } from './tabs/IntegrityTab';
import { TempCleanTab } from './tabs/TempCleanTab';
import { WingetTab } from './tabs/WingetTab';

type GuiTabId = 'temp' | 'autostart' | 'winget' | 'integrity';

const TABS: { id: GuiTabId; label: string; shortLabel: string; icon: typeof Trash2 }[] = [
  { id: 'temp', label: '1. Safe Temp-Clean', shortLabel: 'Temp-Clean', icon: Trash2 },
  { id: 'autostart', label: '2. Autostart-Inspektor', shortLabel: 'Autostart', icon: ListChecks },
  { id: 'winget', label: '3. App- & Paket-Check', shortLabel: 'winget', icon: Package },
  { id: 'integrity', label: '4. System-Integrität', shortLabel: 'SFC / DISM', icon: ShieldCheck },
];

function nowTimestamp(): string {
  return new Date().toLocaleTimeString('de-DE', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

interface Win11PreviewProps {
  onOpenCodeView: () => void;
}

export function Win11Preview({ onOpenCodeView }: Win11PreviewProps) {
  const [activeTab, setActiveTab] = useState<GuiTabId>('temp');
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Tab 1 state (starts idle - NO auto-scan on startup)
  const [demoFiles, setDemoFiles] = useState<TempFileEntry[]>(INITIAL_DEMO_TEMP_FILES);
  const [selectedTargets, setSelectedTargets] = useState<Record<TempTargetId, boolean>>({
    user_temp: true,
    edge_cache: false,
    firefox_cache: false,
    recycle_bin: false,
  });
  const [tempSummaries, setTempSummaries] = useState<TempTargetSummary[] | null>(null);
  const [lastCleanResult, setLastCleanResult] = useState<TempCleanResult | null>(null);

  // Tab 2 state
  const [autostartEntries, setAutostartEntries] = useState<AutostartEntry[] | null>(null);
  const [taskMgrLaunched, setTaskMgrLaunched] = useState(false);

  // Tab 3 state
  const [wingetPackages, setWingetPackages] = useState<WingetUpgradeEntry[] | null>(null);
  const [wingetTerminalOpened, setWingetTerminalOpened] = useState(false);

  // Tab 4 state
  const [integrityResult, setIntegrityResult] = useState<IntegrityCheckState | null>(null);

  // Bottom narrow Log window state
  const [logs, setLogs] = useState<LogEntry[]>(() => [
    {
      id: 'init-1',
      timestamp: nowTimestamp(),
      level: 'INFO',
      message:
        'Win11 Safe-Clean & Audit bereit. Kein automatischer Start-Scan aktiv — jede Aktion erfolgt erst nach Klick.',
    },
  ]);
  const [logCopied, setLogCopied] = useState(false);
  const logContainerRef = useRef<HTMLDivElement | null>(null);
  const timersRef = useRef<number[]>([]);

  useEffect(() => {
    const el = logContainerRef.current;
    if (el && logs.length > 1) {
      el.scrollTop = el.scrollHeight;
    }
  }, [logs]);

  useEffect(() => {
    return () => {
      for (const timer of timersRef.current) {
        window.clearTimeout(timer);
      }
    };
  }, []);

  const appendLog = useCallback((level: LogEntry['level'], message: string) => {
    setLogs((prev) => [
      ...prev,
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: nowTimestamp(),
        level,
        message,
      },
    ]);
  }, []);

  const schedule = useCallback((fn: () => void, ms: number) => {
    const id = window.setTimeout(fn, ms);
    timersRef.current.push(id);
  }, []);

  const getSelectedTargetIds = useCallback((): TempTargetId[] => {
    return (Object.keys(selectedTargets) as TempTargetId[]).filter((k) => selectedTargets[k]);
  }, [selectedTargets]);

  // Handlers
  const handleToggleTarget = (id: TempTargetId) => {
    setSelectedTargets((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const handleTempScan = () => {
    const ids = getSelectedTargetIds();
    if (ids.length === 0) return;
    setBusyAction('temp-scan');
    setLastCleanResult(null);
    appendLog('CMD', `threading.Thread -> scan_temp_targets(${ids.join(', ')})`);

    schedule(() => {
      const result = summarizeTempTargets(demoFiles, ids);
      const totalEligible = result.reduce((acc, s) => acc + s.eligibleBytes, 0);
      setTempSummaries(result);
      setBusyAction(null);
      appendLog(
        'OK',
        `Größenberechnung abgeschlossen: ${result.length} Bereich(e) geprüft, ${formatBytes(totalEligible)} bereinigbar (> 24h).`
      );
    }, 280);
  };

  const handleTempClean = () => {
    const ids = getSelectedTargetIds();
    if (ids.length === 0) return;
    setBusyAction('temp-clean');
    appendLog('CMD', `threading.Thread -> clean_temp_targets(${ids.join(', ')}, min_age=24h)`);

    schedule(() => {
      const cleanOutcome = executeSafeTempClean(demoFiles, ids);
      const updatedSummaries = summarizeTempTargets(cleanOutcome.remainingFiles, ids);
      setDemoFiles(cleanOutcome.remainingFiles);
      setTempSummaries(updatedSummaries);
      setLastCleanResult(cleanOutcome);
      setBusyAction(null);
      appendLog(
        'OK',
        `Freigegeben: ${formatBytes(cleanOutcome.freedBytes)} | Gelöscht: ${cleanOutcome.deletedFiles} | Gesperrt übersprungen: ${cleanOutcome.skippedLockedFiles} | <24h geschützt: ${cleanOutcome.skippedRecentFiles}`
      );
    }, 340);
  };

  const handleResetDemo = () => {
    setDemoFiles(INITIAL_DEMO_TEMP_FILES);
    setTempSummaries(null);
    setLastCleanResult(null);
    appendLog('INFO', 'Vorschau-Dateibestand auf Ausgangszustand zurückgesetzt.');
  };

  const handleReadAutostart = () => {
    setBusyAction('autostart-read');
    appendLog(
      'CMD',
      'winreg.OpenKey(HKCU, "Software\\Microsoft\\Windows\\CurrentVersion\\Run", 0, winreg.KEY_READ)'
    );

    schedule(() => {
      setAutostartEntries(DEMO_AUTOSTART_ENTRIES);
      setBusyAction(null);
      appendLog(
        'OK',
        `${DEMO_AUTOSTART_ENTRIES.length} Autostart-Einträge schreibgeschützt aus HKCU\\Run und Benutzer-Startup gelesen.`
      );
    }, 260);
  };

  const handleOpenTaskManager = () => {
    setTaskMgrLaunched(true);
    appendLog('CMD', 'subprocess.Popen(["taskmgr", "/0", "/startup"])');
    appendLog('OK', 'Windows Task-Manager (Autostart-Reiter) zum sicheren Deaktivieren angefordert.');
  };

  const handleWingetScan = () => {
    setBusyAction('winget-scan');
    appendLog('CMD', 'winget list --upgrade-available --accept-source-agreements');

    schedule(() => {
      const parsed = parseWingetUpgradeOutput(SAMPLE_WINGET_STDOUT);
      setWingetPackages(parsed);
      setBusyAction(null);
      appendLog('OK', `${parsed.length} veraltete Programme über winget erkannt.`);
    }, 320);
  };

  const handleWingetUpgradeAll = () => {
    setWingetTerminalOpened(true);
    appendLog('CMD', 'cmd.exe /c start "Win11 winget Upgrade" cmd.exe /k "winget upgrade --all"');
    appendLog('OK', 'Sichtbares Windows-Terminal mit "winget upgrade --all" gestartet.');
  };

  const handleRunSfc = () => {
    setBusyAction('sfc');
    appendLog('CMD', 'sfc /verifyonly (Schreibgeschützt, kein Überschreiben)');

    schedule(() => {
      setIntegrityResult({
        command: 'sfc /verifyonly',
        verdict: 'Systemdateien sind intakt (keine Integritätsverletzungen)',
        exitCode: 0,
        output: [
          'Systemsuche wird gestartet. Dieser Vorgang kann einige Zeit dauern.',
          'Überprüfungsphase der Systemsuche wird gestartet.',
          'Überprüfung 100 % abgeschlossen.',
          '',
          'Der Windows-Ressourcenschutz hat keine Integritätsverletzungen gefunden.',
        ].join('\n'),
      });
      setBusyAction(null);
      appendLog('OK', 'sfc /verifyonly beendet (Exit-Code 0): Keine Integritätsverletzungen.');
    }, 360);
  };

  const handleRunDism = () => {
    setBusyAction('dism');
    appendLog('CMD', 'DISM /Online /Cleanup-Image /CheckHealth (Schreibgeschützt)');

    schedule(() => {
      setIntegrityResult({
        command: 'DISM /Online /Cleanup-Image /CheckHealth',
        verdict: 'Komponentenspeicher gesund (keine Beschädigung erkannt)',
        exitCode: 0,
        output: [
          'Tool zur Imageverwaltung für die Bereitstellung',
          'Version: 10.0.26100.1150',
          'Abbildversion: 10.0.26100.2605',
          '',
          'Es wurde keine Komponentenspeicherbeschädigung erkannt.',
          'Der Vorgang wurde erfolgreich beendet.',
        ].join('\n'),
      });
      setBusyAction(null);
      appendLog(
        'OK',
        'DISM /CheckHealth beendet (Exit-Code 0): Keine Komponentenspeicherbeschädigung erkannt.'
      );
    }, 320);
  };

  const handleCopyLog = async () => {
    const text = logs.map((l) => `[${l.timestamp}] [${l.level}] ${l.message}`).join('\n');
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Fallback ignored if clipboard blocked in headless test
    }
    setLogCopied(true);
    schedule(() => setLogCopied(false), 1800);
  };

  return (
    <section aria-label="Interaktive Windows-11-GUI-Vorschau" className="space-y-5">
      {/* Compact Intro Strip */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F0F6FC] text-balance">
            Interaktive GUI-Vorschau des Windows-11-Python-Tools
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[#8B98AB]">
            Alle 4 Module entsprechen 1:1 dem enthaltenen Python-Skript — inklusive Threading,
            Anti-Glitch-Pfadschutz und unterem Befehlsprotokoll.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs text-[#8B98AB] shrink-0">
          <span>Python 3.9+</span>
          <span aria-hidden="true">·</span>
          <span>tkinter &amp; customtkinter</span>
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onOpenCodeView}
            className="text-[#38BDF8] hover:text-[#7DD3FC] font-medium underline underline-offset-4 cursor-pointer whitespace-nowrap"
          >
            Vollständigen Code ansehen
          </button>
        </div>
      </div>

      {/* Simulated Windows 11 Dark-Mode Application Frame */}
      <div className="rounded-xl border border-[#253042] bg-[#12161F] overflow-hidden shadow-[0_18px_50px_rgba(0,0,0,0.45)]">
        {/* Win11 Dark Titlebar */}
        <div className="flex items-center justify-between border-b border-[#1F2735] bg-[#0E121A] px-4 py-2.5">
          <div className="flex items-center gap-2.5 min-w-0">
            <FolderOpen className="h-4 w-4 text-[#38BDF8] shrink-0" aria-hidden="true" />
            <span className="text-xs font-semibold text-[#E6EDF3] truncate">
              Win11 Safe-Clean &amp; Audit
            </span>
          </div>
          <div className="hidden sm:flex items-center gap-2 text-[11px] text-[#7D8A9E]">
            <span>Anti-Glitch-Modus</span>
            <span aria-hidden="true">·</span>
            <span>Nur Lese-Registry</span>
            <span aria-hidden="true">·</span>
            <span>Kein Auto-Scan</span>
          </div>
        </div>

        {/* Main Workspace Split: Left Sidebar (4 Tabs) + Active Tab Content */}
        <div className="grid grid-cols-1 lg:grid-cols-[240px_1fr] min-h-[440px]">
          {/* Sidebar Navigation */}
          <aside className="border-b lg:border-b-0 lg:border-r border-[#1F2735] bg-[#0F131B] p-3 flex flex-col justify-between gap-4">
            <div
              role="tablist"
              aria-label="Funktionsbereiche"
              className="flex lg:flex-col gap-1.5 overflow-x-auto lg:overflow-x-visible"
            >
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const isSelected = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={isSelected}
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-2.5 rounded-md px-3 py-2.5 text-left text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8] ${
                      isSelected
                        ? 'bg-[#192231] text-[#F0F6FC] ring-1 ring-[#2B3B52]'
                        : 'text-[#8B98AB] hover:bg-[#141A24] hover:text-[#D5DEE9]'
                    }`}
                  >
                    <Icon
                      className={`h-4 w-4 shrink-0 ${
                        isSelected ? 'text-[#38BDF8]' : 'text-[#6E7B8F]'
                      }`}
                      aria-hidden="true"
                    />
                    <span className="hidden sm:inline">{tab.label}</span>
                    <span className="sm:hidden">{tab.shortLabel}</span>
                  </button>
                );
              })}
            </div>

            <div className="hidden lg:block border-t border-[#1F2735] pt-3 px-1 text-[11px] leading-relaxed text-[#7D8A9E]">
              <p className="font-medium text-[#9BA7B8]">Schutzregeln aktiv</p>
              <p className="mt-1">
                Kein Registry-Cleaner, keine Dienst-Änderungen, keine Hintergrund-Tasks.
              </p>
            </div>
          </aside>

          {/* Active Tab Panel */}
          <div role="tabpanel" className="p-5 sm:p-6 bg-[#12161F]">
            {activeTab === 'temp' && (
              <TempCleanTab
                selectedTargets={selectedTargets}
                onToggleTarget={handleToggleTarget}
                summaries={tempSummaries}
                lastCleanResult={lastCleanResult}
                busyAction={busyAction}
                onScan={handleTempScan}
                onClean={handleTempClean}
                onResetDemo={handleResetDemo}
              />
            )}
            {activeTab === 'autostart' && (
              <AutostartTab
                entries={autostartEntries}
                busyAction={busyAction}
                taskMgrLaunched={taskMgrLaunched}
                onReadEntries={handleReadAutostart}
                onOpenTaskManager={handleOpenTaskManager}
              />
            )}
            {activeTab === 'winget' && (
              <WingetTab
                packages={wingetPackages}
                busyAction={busyAction}
                terminalOpened={wingetTerminalOpened}
                onScanWinget={handleWingetScan}
                onLaunchUpgradeAll={handleWingetUpgradeAll}
              />
            )}
            {activeTab === 'integrity' && (
              <IntegrityTab
                result={integrityResult}
                busyAction={busyAction}
                onRunSfcVerify={handleRunSfc}
                onRunDismCheckHealth={handleRunDism}
              />
            )}
          </div>
        </div>

        {/* Bottom Narrow Log Window */}
        <div className="border-t border-[#1F2735] bg-[#0B0E14] px-4 py-3">
          <div className="flex items-center justify-between gap-2 mb-2">
            <span className="text-[11px] font-semibold text-[#8B98AB]">
              Aktivitäts- &amp; Befehlsprotokoll ({logs.length})
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={handleCopyLog}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#8B98AB] hover:bg-[#161C26] hover:text-[#E6EDF3] transition-colors cursor-pointer"
              >
                {logCopied ? (
                  <Check className="h-3 w-3 text-[#4ADE80]" aria-hidden="true" />
                ) : (
                  <Copy className="h-3 w-3" aria-hidden="true" />
                )}
                {logCopied ? 'Kopiert' : 'Kopieren'}
              </button>
              <button
                type="button"
                onClick={() => setLogs([])}
                className="inline-flex items-center gap-1 rounded px-2 py-1 text-[11px] text-[#8B98AB] hover:bg-[#161C26] hover:text-[#E6EDF3] transition-colors cursor-pointer"
              >
                <Eraser className="h-3 w-3" aria-hidden="true" />
                Leeren
              </button>
            </div>
          </div>

          <div
            ref={logContainerRef}
            data-testid="gui-log-console"
            className="h-28 overflow-y-auto rounded border border-[#1B222E] bg-[#080B10] px-3 py-2 font-mono text-[11.5px] leading-relaxed tabular-nums"
          >
            {logs.length === 0 ? (
              <p className="text-[#5C697D]">Protokoll geleert.</p>
            ) : (
              logs.map((entry) => (
                <div key={entry.id} className="flex gap-2">
                  <span className="text-[#5C697D] shrink-0">[{entry.timestamp}]</span>
                  <span
                    className={`shrink-0 font-semibold ${
                      entry.level === 'OK'
                        ? 'text-[#4ADE80]'
                        : entry.level === 'CMD'
                          ? 'text-[#38BDF8]'
                          : entry.level === 'WARN'
                            ? 'text-[#F59E0B]'
                            : 'text-[#8B98AB]'
                    }`}
                  >
                    [{entry.level}]
                  </span>
                  <span className="text-[#C8D4E3] break-all">{entry.message}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
