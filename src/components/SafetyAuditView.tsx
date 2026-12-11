import { useMemo } from 'react';
import { CheckCircle2, ShieldAlert } from 'lucide-react';
import { ScriptVariant, getPythonScript } from '../data/pythonScripts';
import { auditPythonScriptSafety } from '../utils/auditLogic';

interface SafetyAuditViewProps {
  variant: ScriptVariant;
}

export function SafetyAuditView({ variant }: SafetyAuditViewProps) {
  const script = useMemo(() => getPythonScript(variant), [variant]);
  const checks = useMemo(() => auditPythonScriptSafety(script.code), [script.code]);
  const allPassed = checks.every((c) => c.passed);

  return (
    <section aria-label="Sicherheits-Audit und Windows-11-Anleitung" className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F0F6FC]">
          Anti-Glitch Sicherheits-Audit &amp; Startanleitung
        </h1>
        <p className="mt-1 text-xs sm:text-sm text-[#8B98AB] max-w-3xl">
          Automatische statische Prüfung des generierten Python-Skripts (
          <code className="text-[#C8D4E3]">{script.filename}</code>) gegen alle fünf strengen
          Windows-11-Sicherheitsregeln.
        </p>
      </div>

      {/* Audit Matrix Table */}
      <div className="rounded-xl border border-[#232C3C] bg-[#12161F] overflow-hidden">
        <div className="flex items-center justify-between border-b border-[#1F2735] bg-[#161C26] px-5 py-3">
          <span className="text-xs font-semibold text-[#E6EDF3]">
            Verifikation der 5 Anti-Glitch-Regeln
          </span>
          <span
            className={`text-xs font-medium ${allPassed ? 'text-[#4ADE80]' : 'text-[#F59E0B]'}`}
          >
            {allPassed ? '5 / 5 Regeln eingehalten' : 'Prüfung erforderlich'}
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#1F2735] text-[#8B98AB]">
                <th className="px-5 py-2.5 font-medium w-16">Regel</th>
                <th className="px-5 py-2.5 font-medium">Anforderung</th>
                <th className="px-5 py-2.5 font-medium">Status</th>
                <th className="px-5 py-2.5 font-medium">Nachweis im Quellcode</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#1A212E]">
              {checks.map((item) => (
                <tr key={item.ruleId} className="hover:bg-[#151B26] transition-colors">
                  <td className="px-5 py-3 font-mono tabular-nums text-[#8B98AB]">
                    0{item.ruleId}
                  </td>
                  <td className="px-5 py-3 font-medium text-[#E6EDF3]">{item.title}</td>
                  <td className="px-5 py-3 whitespace-nowrap">
                    {item.passed ? (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#4ADE80]">
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        Verifiziert
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 font-medium text-[#F59E0B]">
                        <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
                        Prüfen
                      </span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-[#9BA7B8]">{item.evidence}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Windows 11 Execution Guide */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
        <div className="rounded-xl border border-[#232C3C] bg-[#12161F] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">
            01. Ausführen unter Windows 11 (Standard-Modus)
          </h2>
          <p className="text-xs leading-relaxed text-[#8B98AB]">
            Die Standardvariante (<code className="text-[#C8D4E3]">win11_safe_clean_audit.py</code>)
            benötigt keine zusätzlichen Pakete und startet direkt mit jeder Windows-11-Python-Installation
            (Python 3.9 oder neuer).
          </p>
          <pre className="rounded-lg border border-[#1F2735] bg-[#0A0D12] p-3.5 font-mono text-[11.5px] text-[#C8D4E3] overflow-x-auto">
{`# PowerShell oder Eingabeaufforderung im Download-Ordner:
python win11_safe_clean_audit.py

# Optional für die CustomTkinter-Variante:
pip install customtkinter
python win11_safe_clean_audit_ctk.py`}
          </pre>
        </div>

        <div className="rounded-xl border border-[#232C3C] bg-[#12161F] p-5 space-y-3">
          <h2 className="text-sm font-semibold text-[#F0F6FC]">
            02. Schreibgeschützte SFC- &amp; DISM-Prüfung
          </h2>
          <p className="text-xs leading-relaxed text-[#8B98AB]">
            Die Tabs 1 bis 3 laufen vollständig als Standardbenutzer ohne Administratorrechte. Nur
            Windows-eigene Integritätsprüfungen (<code className="text-[#C8D4E3]">sfc /verifyonly</code>{' '}
            und <code className="text-[#C8D4E3]">DISM /CheckHealth</code>) verlangen von Windows aus
            Administratorrechte.
          </p>
          <pre className="rounded-lg border border-[#1F2735] bg-[#0A0D12] p-3.5 font-mono text-[11.5px] text-[#C8D4E3] overflow-x-auto">
{`# Im Tool unter Tab 4 verfügbar:
- Button "Als Administrator neu starten" (UAC)
- Führt ausschließlich schreibgeschützte Checks aus
- Kein /RestoreHealth oder blindes Überschreiben`}
          </pre>
        </div>
      </div>
    </section>
  );
}
