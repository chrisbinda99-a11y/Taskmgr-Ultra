import { useState } from 'react';
import { CodeWorkbench } from './components/CodeWorkbench';
import { SafetyAuditView } from './components/SafetyAuditView';
import { TopBar, WorkspaceView } from './components/TopBar';
import { Win11Preview } from './components/Win11Preview';
import { ScriptVariant, getPythonScript } from './data/pythonScripts';

export default function App() {
  const [activeView, setActiveView] = useState<WorkspaceView>('preview');
  const [scriptVariant, setScriptVariant] = useState<ScriptVariant>('tkinter');

  const handleDownloadPythonScript = () => {
    const { filename, code } = getPythonScript(scriptVariant);
    const blob = new Blob([code], { type: 'text/x-python;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  };

  return (
    <div id="top" className="min-h-screen bg-[#0B0E14] text-[#E6EDF3] flex flex-col">
      <TopBar
        activeView={activeView}
        onSelectView={setActiveView}
        onDownloadScript={handleDownloadPythonScript}
      />

      <main className="mx-auto w-full max-w-[1360px] flex-1 px-4 sm:px-6 py-6 sm:py-8">
        {activeView === 'preview' && (
          <Win11Preview onOpenCodeView={() => setActiveView('code')} />
        )}
        {activeView === 'code' && (
          <CodeWorkbench
            variant={scriptVariant}
            onChangeVariant={setScriptVariant}
            onDownloadPy={handleDownloadPythonScript}
          />
        )}
        {activeView === 'audit' && <SafetyAuditView variant={scriptVariant} />}
      </main>
    </div>
  );
}
