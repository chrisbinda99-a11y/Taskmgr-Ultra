import { useMemo, useRef, useState } from 'react';
import { Check, Copy, Download, FileCode2, Search } from 'lucide-react';
import {
  SCRIPT_BOOKMARKS,
  ScriptVariant,
  generateWindowsBatchLauncher,
  getPythonScript,
} from '../data/pythonScripts';

interface CodeWorkbenchProps {
  variant: ScriptVariant;
  onChangeVariant: (variant: ScriptVariant) => void;
  onDownloadPy: () => void;
}

export function CodeWorkbench({
  variant,
  onChangeVariant,
  onDownloadPy,
}: CodeWorkbenchProps) {
  const [copied, setCopied] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const codeContainerRef = useRef<HTMLDivElement | null>(null);

  const scriptInfo = useMemo(() => getPythonScript(variant), [variant]);
  const lines = useMemo(() => scriptInfo.code.split('\n'), [scriptInfo.code]);

  const matchingLineNumbers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return new Set<number>();
    const set = new Set<number>();
    lines.forEach((line, idx) => {
      if (line.toLowerCase().includes(q)) {
        set.add(idx + 1);
      }
    });
    return set;
  }, [lines, searchQuery]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(scriptInfo.code);
    } catch {
      // Ignore if clipboard API restricted
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadBat = () => {
    const content = generateWindowsBatchLauncher(scriptInfo.filename);
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'Start_Win11_Safe_Clean.bat';
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  const handleJumpToPattern = (pattern: string) => {
    const foundIdx = lines.findIndex((line) => line.includes(pattern));
    if (foundIdx === -1) return;
    const lineNum = foundIdx + 1;
    setHighlightedLine(lineNum);
    const el = codeContainerRef.current?.querySelector(`[data-line="${lineNum}"]`);
    el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  return (
    <section aria-label="Vollständiger Python-Quellcode" className="space-y-5">
      {/* Header + Variant Switcher */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#F0F6FC]">
            Vollständiges, lauffähiges Python-Skript
          </h1>
          <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs text-[#8B98AB] font-mono tabular-nums">
            <span>{scriptInfo.filename}</span>
            <span aria-hidden="true">·</span>
            <span>{lines.length} Zeilen</span>
            <span aria-hidden="true">·</span>
            <span>
              {scriptInfo.requiresPip
                ? `Abhängigkeit: ${scriptInfo.requiresPip}`
                : 'Zero-Dependency (Python 3.9+ Standardbibliothek)'}
            </span>
          </div>
        </div>

        {/* Segmented GUI Library Toggle */}
        <div
          role="group"
          aria-label="GUI-Variante wählen"
          className="inline-flex items-center gap-1 rounded-lg border border-[#232C3C] bg-[#0F131B] p-1 self-start lg:self-auto"
        >
          <button
            type="button"
            aria-pressed={variant === 'tkinter'}
            onClick={() => onChangeVariant('tkinter')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              variant === 'tkinter'
                ? 'bg-[#0EA5E9]/15 text-[#7DD3FC] ring-1 ring-[#0EA5E9]/45'
                : 'text-[#8B98AB] hover:text-[#D5DEE9]'
            }`}
          >
            tkinter (Standardbibliothek)
          </button>
          <button
            type="button"
            aria-pressed={variant === 'customtkinter'}
            onClick={() => onChangeVariant('customtkinter')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              variant === 'customtkinter'
                ? 'bg-[#0EA5E9]/15 text-[#7DD3FC] ring-1 ring-[#0EA5E9]/45'
                : 'text-[#8B98AB] hover:text-[#D5DEE9]'
            }`}
          >
            customtkinter (Modern Fluent)
          </button>
        </div>
      </div>

      {/* Toolbar: Section Bookmarks + Search + Actions */}
      <div className="rounded-xl border border-[#232C3C] bg-[#12161F] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#1F2735] bg-[#161C26] px-4 py-3">
          <div className="flex flex-wrap items-center gap-1.5">
            {SCRIPT_BOOKMARKS.map((bm) => (
              <button
                key={bm.label}
                type="button"
                onClick={() => handleJumpToPattern(bm.searchPattern)}
                className="rounded px-2.5 py-1 text-[11px] font-medium text-[#9BA7B8] hover:bg-[#1F2937] hover:text-[#F0F6FC] transition-colors whitespace-nowrap cursor-pointer"
              >
                {bm.label}
              </button>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[#6E7B8F]"
                aria-hidden="true"
              />
              <label htmlFor="code-search" className="sr-only">
                Im Python-Code suchen
              </label>
              <input
                id="code-search"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Im Code suchen..."
                className="w-44 rounded-md border border-[#2A3445] bg-[#0B0E14] pl-8 pr-2.5 py-1.5 text-xs text-[#E6EDF3] placeholder:text-[#68758A] focus:border-[#0EA5E9] focus:outline-none"
              />
            </div>

            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2E3A4E] bg-[#1A212E] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:bg-[#232D3F] transition-colors whitespace-nowrap cursor-pointer"
            >
              {copied ? (
                <Check className="h-3.5 w-3.5 text-[#4ADE80]" aria-hidden="true" />
              ) : (
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              {copied ? 'Kopiert' : 'Code kopieren'}
            </button>

            <button
              type="button"
              onClick={onDownloadPy}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2E3A4E] bg-[#1A212E] px-3 py-1.5 text-xs font-medium text-[#E6EDF3] hover:bg-[#232D3F] transition-colors whitespace-nowrap cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              .py speichern
            </button>

            <button
              type="button"
              onClick={handleDownloadBat}
              className="inline-flex items-center gap-1.5 rounded-md border border-[#2E3A4E] bg-[#1A212E] px-3 py-1.5 text-xs font-medium text-[#D5DEE9] hover:bg-[#232D3F] transition-colors whitespace-nowrap cursor-pointer"
            >
              <FileCode2 className="h-3.5 w-3.5" aria-hidden="true" />
              .bat Starter
            </button>
          </div>
        </div>

        {searchQuery.trim() && (
          <div className="border-b border-[#1F2735] bg-[#10151E] px-4 py-1.5 text-[11px] font-mono tabular-nums text-[#8B98AB]">
            {matchingLineNumbers.size} Treffer für „{searchQuery.trim()}“
          </div>
        )}

        {/* Line-Numbered Code Surface */}
        <div
          ref={codeContainerRef}
          data-testid="python-source-code"
          className="max-h-[620px] overflow-auto bg-[#0A0D12] py-3 font-mono text-[12px] leading-[1.6]"
        >
          {lines.map((line, idx) => {
            const lineNum = idx + 1;
            const isMatch = matchingLineNumbers.has(lineNum);
            const isJumped = highlightedLine === lineNum;
            const isComment = line.trim().startsWith('#');
            const isDef = /^\s*(def |class )/.test(line);

            return (
              <div
                key={lineNum}
                data-line={lineNum}
                className={`flex px-4 ${
                  isJumped
                    ? 'bg-[#0EA5E9]/20'
                    : isMatch
                      ? 'bg-[#F59E0B]/15'
                      : 'hover:bg-[#121822]'
                }`}
              >
                <span className="w-11 shrink-0 select-none pr-4 text-right text-[#4E5A6E] tabular-nums">
                  {lineNum}
                </span>
                <span
                  className={`whitespace-pre ${
                    isComment
                      ? 'text-[#6E8098]'
                      : isDef
                        ? 'text-[#38BDF8] font-medium'
                        : 'text-[#D8E2EE]'
                  }`}
                >
                  {line || ' '}
                </span>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
