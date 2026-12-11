import { Download } from 'lucide-react';

export type WorkspaceView = 'preview' | 'code' | 'audit';

interface TopBarProps {
  activeView: WorkspaceView;
  onSelectView: (view: WorkspaceView) => void;
  onDownloadScript: () => void;
}

const NAV_ITEMS: { id: WorkspaceView; label: string }[] = [
  { id: 'preview', label: 'GUI-Vorschau' },
  { id: 'code', label: 'Python-Quellcode' },
  { id: 'audit', label: 'Sicherheits-Audit' },
];

export function TopBar({ activeView, onSelectView, onDownloadScript }: TopBarProps) {
  return (
    <header className="sticky top-0 z-30 border-b border-[#1E2634] bg-[#0B0E14]/95 backdrop-blur-sm">
      <div className="mx-auto flex max-w-[1360px] items-center justify-between gap-4 md:gap-8 px-4 sm:px-6 h-14">
        {/* Zone 1: Single-line brand wordmark */}
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onSelectView('preview');
          }}
          className="text-[15px] sm:text-base font-semibold tracking-tight text-[#F0F6FC] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#38BDF8] rounded"
        >
          Win11 Safe-Clean &amp; Audit
        </a>

        {/* Zone 2: Clean single-line navigation links (desktop) */}
        <nav aria-label="Hauptnavigation" className="hidden md:flex items-center gap-7">
          {NAV_ITEMS.map((item) => {
            const isActive = activeView === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectView(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-4 text-sm font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8] ${
                  isActive
                    ? 'text-[#F0F6FC]'
                    : 'text-[#8B98AB] hover:text-[#D5DEE9]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#0EA5E9]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Single primary CTA */}
        <div className="shrink-0">
          <button
            type="button"
            onClick={onDownloadScript}
            className="inline-flex items-center gap-2 rounded-md bg-[#0EA5E9] px-3.5 sm:px-4 py-2 text-xs font-semibold text-[#041019] hover:bg-[#38BDF8] active:scale-[0.99] transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#38BDF8]"
          >
            <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span className="hidden sm:inline">Skript herunterladen (.py)</span>
            <span className="sm:hidden">.py laden</span>
          </button>
        </div>
      </div>

      {/* Compact Mobile Navigation Row (< md) so all 3 views stay fully readable without clipping */}
      <nav
        aria-label="Mobile Navigation"
        className="flex md:hidden items-center justify-around border-t border-[#18202D] px-2 h-10 bg-[#0D1118]"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`relative px-2 py-2 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                isActive ? 'text-[#38BDF8]' : 'text-[#8B98AB]'
              }`}
            >
              {item.label}
              {isActive && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-2 bottom-0 h-[2px] bg-[#0EA5E9]"
                />
              )}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
