import { useState } from 'react';
import { ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { AutostartEntry } from '../../utils/auditLogic';

interface AutostartTabProps {
  entries: AutostartEntry[] | null;
  busyAction: string | null;
  taskMgrLaunched: boolean;
  onReadEntries: () => void;
  onOpenTaskManager: () => void;
}

export function AutostartTab({
  entries,
  busyAction,
  taskMgrLaunched,
  onReadEntries,
  onOpenTaskManager,
}: AutostartTabProps) {
  const [filterText, setFilterText] = useState('');
  const isBusy = busyAction !== null;

  const filtered = (entries ?? []).filter((item) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      item.name.toLowerCase().includes(q) ||
      item.source.toLowerCase().includes(q) ||
      item.command.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-[#F0F6FC]">
          Autostart-Inspektor (Nur Lesen + Sprung)
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#8B98AB] max-w-3xl">
          Liest Einträge streng schreibgeschützt (<code className="text-[#C8D4E3]">winreg.KEY_READ</code>)
          aus <code className="text-[#C8D4E3]">HKCU\Software\Microsoft\Windows\CurrentVersion\Run</code> und
          dem Benutzer-Startup-Ordner. Deaktivierungen erfolgen sicher direkt im Windows Task-Manager.
        </p>
      </div>

      {/* Controls */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onReadEntries}
            className="inline-flex items-center gap-2 rounded-md bg-[#0EA5E9] px-4 py-2 text-xs font-semibold text-[#041019] hover:bg-[#38BDF8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
          >
            {busyAction === 'autostart-read' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Autostart-Einträge einlesen
          </button>

          <button
            type="button"
            onClick={onOpenTaskManager}
            className="inline-flex items-center gap-2 rounded-md border border-[#2E3A4E] bg-[#1A212E] px-4 py-2 text-xs font-semibold text-[#E6EDF3] hover:bg-[#232D3F] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
            Windows Task-Manager Autostart öffnen
          </button>
        </div>

        {entries !== null && (
          <div className="w-full sm:w-56">
            <label htmlFor="autostart-filter" className="sr-only">
              Autostart-Einträge filtern
            </label>
            <input
              id="autostart-filter"
              type="search"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Einträge filtern..."
              className="w-full rounded-md border border-[#273142] bg-[#0F131B] px-3 py-1.5 text-xs text-[#E6EDF3] placeholder:text-[#68758A] focus:border-[#0EA5E9] focus:outline-none"
            />
          </div>
        )}
      </div>

      {taskMgrLaunched && (
        <div className="rounded-md border border-[#243B55] bg-[#121D2B] px-4 py-2.5 text-xs text-[#B8D7F4]">
          Windows-Aufruf ausgelöst: <code className="font-mono text-[#38BDF8]">taskmgr /0 /startup</code>{' '}
          (Unter Windows 11 öffnet sich der offizielle Autostart-Reiter des Task-Managers.)
        </div>
      )}

      {/* Table / Empty State */}
      <div className="overflow-x-auto rounded-lg border border-[#232C3C] bg-[#0F131B]">
        {entries === null ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#D5DEE9]">
              Noch keine Autostart-Einträge eingelesen
            </p>
            <p className="mt-1 text-xs text-[#7D8A9E]">
              Klicken Sie auf „Autostart-Einträge einlesen“, um HKCU\...\Run und den
              Benutzer-Startup-Ordner rein lesend zu prüfen.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#8B98AB]">
            Keine passenden Einträge für „{filterText}“ gefunden.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232C3C] bg-[#161C26] text-[#8B98AB]">
                <th className="px-4 py-2.5 font-medium">Programm / Name</th>
                <th className="px-4 py-2.5 font-medium">Quelle</th>
                <th className="px-4 py-2.5 font-medium">Zugriff / Typ</th>
                <th className="px-4 py-2.5 font-medium">Befehl / Pfad</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A212E]">
              {filtered.map((item) => (
                <tr key={item.id} className="hover:bg-[#141A24] transition-colors">
                  <td className="px-4 py-2.5 font-medium text-[#E6EDF3] whitespace-nowrap">
                    {item.name}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#9BA7B8] whitespace-nowrap">
                    {item.source}
                  </td>
                  <td className="px-4 py-2.5 text-[#8B98AB] whitespace-nowrap">
                    {item.entryType}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#9BA7B8] max-w-[380px] truncate">
                    {item.command}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
