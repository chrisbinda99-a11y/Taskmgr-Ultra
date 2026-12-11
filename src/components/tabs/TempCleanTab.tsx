import { Loader2, RotateCcw, Search, Trash2 } from 'lucide-react';
import {
  TEMP_TARGET_METADATA,
  TempCleanResult,
  TempTargetId,
  TempTargetSummary,
  formatBytes,
} from '../../utils/auditLogic';

interface TempCleanTabProps {
  selectedTargets: Record<TempTargetId, boolean>;
  onToggleTarget: (id: TempTargetId) => void;
  summaries: TempTargetSummary[] | null;
  lastCleanResult: TempCleanResult | null;
  busyAction: string | null;
  onScan: () => void;
  onClean: () => void;
  onResetDemo: () => void;
}

const TARGET_ORDER: TempTargetId[] = [
  'user_temp',
  'edge_cache',
  'firefox_cache',
  'recycle_bin',
];

export function TempCleanTab({
  selectedTargets,
  onToggleTarget,
  summaries,
  lastCleanResult,
  busyAction,
  onScan,
  onClean,
  onResetDemo,
}: TempCleanTabProps) {
  const isBusy = busyAction !== null;
  const anySelected = TARGET_ORDER.some((id) => selectedTargets[id]);
  const totalBytes = summaries ? summaries.reduce((acc, s) => acc + s.totalBytes, 0) : 0;
  const eligibleBytes = summaries ? summaries.reduce((acc, s) => acc + s.eligibleBytes, 0) : 0;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-[#F0F6FC]">
          Safe Temp-Clean (&gt; 24 Stunden)
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#8B98AB] max-w-3xl">
          Berechnet vorab die Größe ausgewählter Benutzer-Temp-Ordner, Browser-Caches und des
          Papierkorbs. Löscht auf Klick ausschließlich Dateien, die älter als 24 Stunden sind,
          und überspringt gesperrte Dateien fehlerfrei per <code className="text-[#C8D4E3]">try/except</code>.
        </p>
      </div>

      {/* Target Selection Checkboxes */}
      <div
        role="group"
        aria-labelledby="temp-targets-heading"
        className="rounded-lg border border-[#232C3C] bg-[#161C26] p-4"
      >
        <p id="temp-targets-heading" className="text-xs font-medium text-[#9BA7B8]">
          Freigegebene Benutzer-Ziele (Systemordner wie C:\Windows\System32 sind strikt gesperrt)
        </p>
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
          {TARGET_ORDER.map((id) => {
            const meta = TEMP_TARGET_METADATA[id];
            const checked = selectedTargets[id];
            return (
              <label
                key={id}
                className="flex items-start gap-3 rounded-md border border-[#232C3C] bg-[#11161F] px-3 py-2.5 cursor-pointer hover:border-[#344259] transition-colors"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  disabled={isBusy}
                  onChange={() => onToggleTarget(id)}
                  className="mt-0.5 h-4 w-4 rounded border-[#3A475E] bg-[#0B0E14] accent-[#0EA5E9] cursor-pointer"
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-xs font-medium text-[#E6EDF3]">
                    {meta.label}
                  </span>
                  <span className="block truncate font-mono text-[11px] text-[#7D8A9E] mt-0.5">
                    {meta.pathDisplay}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
      </div>

      {/* Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={isBusy || !anySelected}
            onClick={onScan}
            className="inline-flex items-center gap-2 rounded-md bg-[#0EA5E9] px-4 py-2 text-xs font-semibold text-[#041019] hover:bg-[#38BDF8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
          >
            {busyAction === 'temp-scan' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Größe berechnen (Vorschau)
          </button>

          <button
            type="button"
            disabled={isBusy || !anySelected}
            onClick={onClean}
            className="inline-flex items-center gap-2 rounded-md border border-[#2E3A4E] bg-[#1A212E] px-4 py-2 text-xs font-semibold text-[#E6EDF3] hover:bg-[#232D3F] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
          >
            {busyAction === 'temp-clean' ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            Sicher bereinigen (&gt; 24h)
          </button>

          {lastCleanResult && (
            <button
              type="button"
              disabled={isBusy}
              onClick={onResetDemo}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-2 text-xs font-medium text-[#8B98AB] hover:text-[#E6EDF3] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              Vorschau zurücksetzen
            </button>
          )}
        </div>

        <div className="font-mono text-xs tabular-nums text-[#9BA7B8]">
          {!anySelected ? (
            <span className="text-[#F59E0B]">Bitte mindestens ein Ziel wählen</span>
          ) : lastCleanResult ? (
            <span className="text-[#4ADE80]">
              Freigegeben: {formatBytes(lastCleanResult.freedBytes)} · Gelöscht:{' '}
              {lastCleanResult.deletedFiles} · Gesperrt übersprungen:{' '}
              {lastCleanResult.skippedLockedFiles}
            </span>
          ) : summaries ? (
            <span>
              Gesamt: {formatBytes(totalBytes)} · Löschbar (&gt;24h):{' '}
              <strong className="text-[#38BDF8]">{formatBytes(eligibleBytes)}</strong>
            </span>
          ) : (
            <span>Bereit · Kein automatischer Scan beim Start</span>
          )}
        </div>
      </div>

      {/* Results Table / Empty State */}
      <div className="overflow-x-auto rounded-lg border border-[#232C3C] bg-[#0F131B]">
        {summaries === null ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#D5DEE9]">
              Noch keine Größenberechnung gestartet
            </p>
            <p className="mt-1 text-xs text-[#7D8A9E]">
              Gemäß Anti-Glitch-Regel 5 werden beim Start keine automatischen Hintergrund-Scans
              ausgeführt. Klicken Sie auf „Größe berechnen (Vorschau)“.
            </p>
          </div>
        ) : (
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#232C3C] bg-[#161C26] text-[#8B98AB]">
                <th className="px-4 py-2.5 font-medium">Zielbereich</th>
                <th className="px-4 py-2.5 font-medium">Pfad / API</th>
                <th className="px-4 py-2.5 font-medium text-right">Gesamtgröße</th>
                <th className="px-4 py-2.5 font-medium text-right">Löschbar (&gt; 24h)</th>
                <th className="px-4 py-2.5 font-medium text-right">Dateien (&gt; 24h)</th>
                <th className="px-4 py-2.5 font-medium text-right">Geschützt (&lt; 24h / Gesperrt)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A212E]">
              {summaries.map((row) => (
                <tr key={row.id} className="hover:bg-[#141A24] transition-colors">
                  <td className="px-4 py-2.5 font-medium text-[#E6EDF3] whitespace-nowrap">
                    {row.label}
                  </td>
                  <td className="px-4 py-2.5 font-mono text-[11px] text-[#8B98AB] max-w-[260px] truncate">
                    {row.pathDisplay}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-right text-[#C8D4E3] whitespace-nowrap">
                    {formatBytes(row.totalBytes)}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-right font-semibold text-[#38BDF8] whitespace-nowrap">
                    {formatBytes(row.eligibleBytes)}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-right text-[#C8D4E3]">
                    {row.eligibleCount}
                  </td>
                  <td className="px-4 py-2.5 font-mono tabular-nums text-right text-[#8B98AB] whitespace-nowrap">
                    {row.recentCount} neu · {row.lockedCount} gesperrt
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
