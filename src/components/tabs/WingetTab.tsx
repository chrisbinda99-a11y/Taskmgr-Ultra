import { useState } from 'react';
import { Loader2, PackageSearch, Terminal } from 'lucide-react';
import { WingetUpgradeEntry } from '../../utils/auditLogic';

interface WingetTabProps {
  packages: WingetUpgradeEntry[] | null;
  busyAction: string | null;
  terminalOpened: boolean;
  onScanWinget: () => void;
  onLaunchUpgradeAll: () => void;
}

export function WingetTab({
  packages,
  busyAction,
  terminalOpened,
  onScanWinget,
  onLaunchUpgradeAll,
}: WingetTabProps) {
  const [query, setQuery] = useState('');
  const isBusy = busyAction !== null;

  const filtered = (packages ?? []).filter((pkg) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return pkg.name.toLowerCase().includes(q) || pkg.id.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-[#F0F6FC]">
          App- &amp; Paket-Check (winget)
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#8B98AB] max-w-3xl">
          Führt <code className="text-[#C8D4E3]">winget list --upgrade-available</code> in einem
          separaten Thread via <code className="text-[#C8D4E3]">subprocess</code> aus. Updates werden
          erst per Klick in einem sichtbaren Windows-Terminal gestartet.
        </p>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={onScanWinget}
            className="inline-flex items-center gap-2 rounded-md bg-[#0EA5E9] px-4 py-2 text-xs font-semibold text-[#041019] hover:bg-[#38BDF8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
          >
            {busyAction === 'winget-scan' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <PackageSearch className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Nach Updates suchen (winget)
          </button>

          <button
            type="button"
            onClick={onLaunchUpgradeAll}
            className="inline-flex items-center gap-2 rounded-md border border-[#2E3A4E] bg-[#1A212E] px-4 py-2 text-xs font-semibold text-[#E6EDF3] hover:bg-[#232D3F] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
          >
            <Terminal className="h-3.5 w-3.5" aria-hidden="true" />
            Alle via winget aktualisieren
          </button>
        </div>

        {packages !== null && (
          <div className="flex items-center gap-3 w-full sm:w-auto">
            <span className="font-mono text-xs tabular-nums text-[#9BA7B8] whitespace-nowrap">
              {packages.length} Updates gefunden
            </span>
            <label htmlFor="winget-filter" className="sr-only">
              Pakete filtern
            </label>
            <input
              id="winget-filter"
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Paket suchen..."
              className="w-full sm:w-48 rounded-md border border-[#273142] bg-[#0F131B] px-3 py-1.5 text-xs text-[#E6EDF3] placeholder:text-[#68758A] focus:border-[#0EA5E9] focus:outline-none"
            />
          </div>
        )}
      </div>

      {terminalOpened && (
        <div className="rounded-md border border-[#243B55] bg-[#121D2B] px-4 py-2.5 text-xs text-[#B8D7F4]">
          Sichtbares Terminal gestartet:{' '}
          <code className="font-mono text-[#38BDF8]">
            cmd.exe /c start &quot;Win11 winget Upgrade&quot; cmd.exe /k &quot;winget upgrade --all&quot;
          </code>
        </div>
      )}

      {/* Results Table */}
      <div className="overflow-x-auto rounded-lg border border-[#232C3C] bg-[#0F131B]">
        {packages === null ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#D5DEE9]">
              Noch keine winget-Prüfung ausgeführt
            </p>
            <p className="mt-1 text-xs text-[#7D8A9E]">
              Klicken Sie auf „Nach Updates suchen (winget)“, um veraltete Programme tabellarisch
              anzuzeigen.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="px-6 py-8 text-center text-xs text-[#8B98AB]">
            Keine Pakete entsprechen der Suche „{query}“.
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232C3C] bg-[#161C26] text-[#8B98AB]">
                <th className="px-4 py-2.5 font-medium">Anwendung</th>
                <th className="px-4 py-2.5 font-medium">Paket-ID</th>
                <th className="px-4 py-2.5 font-medium text-right">Installiert</th>
                <th className="px-4 py-2.5 font-medium text-right">Verfügbar</th>
                <th className="px-4 py-2.5 font-medium text-right">Quelle</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A212E]">
              {filtered.map((pkg) => (
                <tr key={pkg.id} className="hover:bg-[#141A24] transition-colors">
                  <td className="px-4 py-2.5 font-medium text-[#E6EDF3] whitespace-nowrap">
                    {pkg.name}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#8B98AB] whitespace-nowrap">
                    {pkg.id}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-right text-[#9BA7B8] whitespace-nowrap">
                    {pkg.version}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-right font-semibold text-[#4ADE80] whitespace-nowrap">
                    {pkg.available}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-right text-[#7D8A9E]">
                    {pkg.source}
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
