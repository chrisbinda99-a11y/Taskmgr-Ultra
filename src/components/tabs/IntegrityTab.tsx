import { CheckCircle2, Loader2, ShieldCheck } from 'lucide-react';

export interface IntegrityCheckState {
  command: string;
  verdict: string;
  output: string;
  exitCode: number;
}

interface IntegrityTabProps {
  result: IntegrityCheckState | null;
  busyAction: string | null;
  onRunSfcVerify: () => void;
  onRunDismCheckHealth: () => void;
}

export function IntegrityTab({
  result,
  busyAction,
  onRunSfcVerify,
  onRunDismCheckHealth,
}: IntegrityTabProps) {
  const isBusy = busyAction !== null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-base font-semibold text-[#F0F6FC]">
          System-Integrität (SFC / DISM — Schreibgeschützt)
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-[#8B98AB] max-w-3xl">
          Prüft Windows-Systemdateien und den Komponentenspeicher rein lesend (
          <code className="text-[#C8D4E3]">sfc /verifyonly</code> und{' '}
          <code className="text-[#C8D4E3]">DISM /Online /Cleanup-Image /CheckHealth</code>), ohne
          blind Dateien zu überschreiben.
        </p>
      </div>

      {/* Action Buttons */}
      <div className="flex flex-wrap items-center gap-2.5">
        <button
          type="button"
          disabled={isBusy}
          onClick={onRunSfcVerify}
          className="inline-flex items-center gap-2 rounded-md bg-[#0EA5E9] px-4 py-2 text-xs font-semibold text-[#041019] hover:bg-[#38BDF8] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
        >
          {busyAction === 'sfc' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          SFC prüfen (sfc /verifyonly)
        </button>

        <button
          type="button"
          disabled={isBusy}
          onClick={onRunDismCheckHealth}
          className="inline-flex items-center gap-2 rounded-md border border-[#2E3A4E] bg-[#1A212E] px-4 py-2 text-xs font-semibold text-[#E6EDF3] hover:bg-[#232D3F] disabled:opacity-45 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
        >
          {busyAction === 'dism' ? (
            <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          ) : (
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          DISM prüfen (/CheckHealth)
        </button>
      </div>

      {/* Verdict & Raw CLI Output */}
      <div className="rounded-lg border border-[#232C3C] bg-[#0F131B] overflow-hidden">
        {result === null ? (
          <div className="px-6 py-10 text-center">
            <p className="text-sm font-medium text-[#D5DEE9]">
              Noch keine Integritätsprüfung gestartet
            </p>
            <p className="mt-1 text-xs text-[#7D8A9E]">
              Wählen Sie SFC oder DISM für einen schreibgeschützten Check. Unter Windows 11 prüft
              das Python-Skript vorab automatisch die Administratorrechte.
            </p>
          </div>
        ) : (
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#232C3C] bg-[#161C26] px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#4ADE80]">
                <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{result.verdict}</span>
              </div>
              <div className="font-mono text-[11px] tabular-nums text-[#8B98AB]">
                Befehl: {result.command} · Exit-Code {result.exitCode}
              </div>
            </div>
            <pre className="p-4 font-mono text-[11.5px] leading-relaxed text-[#C2D0E0] overflow-x-auto whitespace-pre-wrap">
              {result.output}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
}
