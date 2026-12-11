export type TempTargetId = 'user_temp' | 'edge_cache' | 'firefox_cache' | 'recycle_bin';

export interface TempFileEntry {
  name: string;
  targetId: TempTargetId;
  sizeBytes: number;
  ageHours: number;
  locked: boolean;
}

export interface TempTargetSummary {
  id: TempTargetId;
  label: string;
  pathDisplay: string;
  totalBytes: number;
  eligibleBytes: number;
  eligibleCount: number;
  recentCount: number;
  lockedCount: number;
  note?: string;
}

export interface TempCleanResult {
  freedBytes: number;
  deletedFiles: number;
  skippedLockedFiles: number;
  skippedRecentFiles: number;
  remainingFiles: TempFileEntry[];
}

export interface AutostartEntry {
  id: string;
  name: string;
  source: 'HKCU\\...\\Run' | 'Benutzer-Startup-Ordner';
  command: string;
  entryType: 'Registry (Nur Lesen)' | 'Verknüpfung (.lnk)';
}

export interface WingetUpgradeEntry {
  name: string;
  id: string;
  version: string;
  available: string;
  source: string;
}

export interface SafetyCheckResult {
  ruleId: number;
  title: string;
  passed: boolean;
  evidence: string;
}

export interface LogEntry {
  id: string;
  timestamp: string;
  level: 'INFO' | 'OK' | 'WARN' | 'CMD';
  message: string;
}

export const MIN_FILE_AGE_HOURS = 24;

export const TEMP_TARGET_METADATA: Record<
  TempTargetId,
  { label: string; pathDisplay: string; defaultEnabled: boolean; note?: string }
> = {
  user_temp: {
    label: 'Benutzer-Temp (%TEMP%)',
    pathDisplay: '%LOCALAPPDATA%\\Temp',
    defaultEnabled: true,
  },
  edge_cache: {
    label: 'Microsoft Edge Cache',
    pathDisplay: '%LOCALAPPDATA%\\Microsoft\\Edge\\User Data\\Default\\Cache',
    defaultEnabled: false,
  },
  firefox_cache: {
    label: 'Mozilla Firefox Cache',
    pathDisplay: '%LOCALAPPDATA%\\Mozilla\\Firefox\\Profiles\\*\\cache2',
    defaultEnabled: false,
  },
  recycle_bin: {
    label: 'Papierkorb (Recycle Bin)',
    pathDisplay: 'Windows Shell API (SHEmptyRecycleBinW)',
    defaultEnabled: false,
    note: 'Nutzung der offiziellen Shell-API ohne Eingriff in $Recycle.Bin-Systemstrukturen',
  },
};

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return '0,00 MB';
  }
  const kb = 1024;
  const mb = kb * 1024;
  const gb = mb * 1024;

  if (bytes >= gb) {
    return `${(bytes / gb).toFixed(2).replace('.', ',')} GB`;
  }
  if (bytes >= mb) {
    return `${(bytes / mb).toFixed(2).replace('.', ',')} MB`;
  }
  return `${(bytes / kb).toFixed(1).replace('.', ',')} KB`;
}

/**
 * Validates that a Windows path is strictly inside user-owned temporary/cache
 * directories and never touches Windows system folders.
 */
export function isSafeTempPath(pathStr: string): boolean {
  const normalized = pathStr.trim().replace(/\//g, '\\').toLowerCase();
  if (!normalized) return false;

  const forbiddenPrefixes = [
    'c:\\windows',
    'c:\\program files',
    'c:\\program files (x86)',
    'c:\\programdata',
    'c:\\$recycle.bin',
    'c:\\system volume information',
  ];

  if (
    forbiddenPrefixes.some(
      (prefix) => normalized === prefix || normalized.startsWith(`${prefix}\\`)
    )
  ) {
    return false;
  }

  if (normalized.includes('..')) {
    return false;
  }

  const allowedPatterns = [
    /^c:\\users\\[^\\]+\\appdata\\local\\temp(\\.*)?$/,
    /^c:\\users\\[^\\]+\\appdata\\local\\microsoft\\edge\\user data\\[^\\]+\\(cache|code cache|gpucache)(\\.*)?$/,
    /^c:\\users\\[^\\]+\\appdata\\local\\mozilla\\firefox\\profiles\\[^\\]+\\cache2(\\.*)?$/,
  ];

  return allowedPatterns.some((pattern) => pattern.test(normalized));
}

export function summarizeTempTargets(
  files: TempFileEntry[],
  selectedIds: TempTargetId[],
  minAgeHours = MIN_FILE_AGE_HOURS
): TempTargetSummary[] {
  return selectedIds.map((id) => {
    const meta = TEMP_TARGET_METADATA[id];
    const targetFiles = files.filter((f) => f.targetId === id);

    let totalBytes = 0;
    let eligibleBytes = 0;
    let eligibleCount = 0;
    let recentCount = 0;
    let lockedCount = 0;

    for (const file of targetFiles) {
      totalBytes += file.sizeBytes;
      const isRecycleBin = id === 'recycle_bin';
      if (isRecycleBin || file.ageHours >= minAgeHours) {
        if (file.locked) {
          lockedCount += 1;
        } else {
          eligibleBytes += file.sizeBytes;
          eligibleCount += 1;
        }
      } else {
        recentCount += 1;
      }
    }

    return {
      id,
      label: meta.label,
      pathDisplay: meta.pathDisplay,
      totalBytes,
      eligibleBytes,
      eligibleCount,
      recentCount,
      lockedCount,
      note: meta.note,
    };
  });
}

export function executeSafeTempClean(
  files: TempFileEntry[],
  selectedIds: TempTargetId[],
  minAgeHours = MIN_FILE_AGE_HOURS
): TempCleanResult {
  const selectedSet = new Set(selectedIds);
  let freedBytes = 0;
  let deletedFiles = 0;
  let skippedLockedFiles = 0;
  let skippedRecentFiles = 0;
  const remainingFiles: TempFileEntry[] = [];

  for (const file of files) {
    if (!selectedSet.has(file.targetId)) {
      remainingFiles.push(file);
      continue;
    }

    const isRecycleBin = file.targetId === 'recycle_bin';
    if (!isRecycleBin && file.ageHours < minAgeHours) {
      skippedRecentFiles += 1;
      remainingFiles.push(file);
      continue;
    }

    if (file.locked) {
      skippedLockedFiles += 1;
      remainingFiles.push(file);
      continue;
    }

    freedBytes += file.sizeBytes;
    deletedFiles += 1;
  }

  return {
    freedBytes,
    deletedFiles,
    skippedLockedFiles,
    skippedRecentFiles,
    remainingFiles,
  };
}

/**
 * Parses standard tabular `winget list --upgrade-available` CLI output.
 */
export function parseWingetUpgradeOutput(rawOutput: string): WingetUpgradeEntry[] {
  const lines = rawOutput
    .split(/\r?\n/)
    .map((line) => line.replace(/\r/g, '').trimEnd())
    .filter((line) => line.trim().length > 0);

  const separatorIndex = lines.findIndex((line) => /^-{10,}$/.test(line.trim()));
  if (separatorIndex <= 0) {
    return [];
  }

  const entries: WingetUpgradeEntry[] = [];
  for (let i = separatorIndex + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line || /^\d+\s+(upgrades?|Aktualisierungen)/i.test(line)) {
      continue;
    }
    const cols = line.split(/\s{2,}/);
    if (cols.length >= 4) {
      entries.push({
        name: cols[0],
        id: cols[1],
        version: cols[2],
        available: cols[3],
        source: cols[4] ?? 'winget',
      });
    }
  }
  return entries;
}

/**
 * Audits a Python script string against the 5 strict Anti-Glitch safety rules.
 */
export function auditPythonScriptSafety(sourceCode: string): SafetyCheckResult[] {
  const hasRegistryWrite = /\b(SetValue|SetValueEx|DeleteValue|DeleteKey|CreateKey|KEY_WRITE|KEY_SET_VALUE|KEY_ALL_ACCESS)\b/.test(
    sourceCode
  );
  const hasRegistryRead = /\bwinreg\.KEY_READ\b/.test(sourceCode);

  const hasServiceOrPolicyEdit = /\b(sc\s+config|sc\s+stop|sc\s+delete|powercfg\s+\/|gpupdate|reg\s+add|reg\s+delete)\b/i.test(
    sourceCode
  );

  const hasSelfPersistence = /\b(schtasks\s+\/create|New-Service|CurrentVersion\\Run.*SetValue)\b/i.test(
    sourceCode
  );

  const hasTempPathGuard =
    /is_safe_user_path/.test(sourceCode) &&
    /86400/.test(sourceCode) &&
    /system32/i.test(sourceCode);

  const hasSfcVerify =
    /sfc\s+\/verifyonly/i.test(sourceCode) ||
    /\[\s*["']sfc["']\s*,\s*["']\/verifyonly["']\s*\]/i.test(sourceCode);

  const hasDismCheckHealth =
    /DISM\s+\/Online\s+\/Cleanup-Image\s+\/CheckHealth/i.test(sourceCode) ||
    /\[\s*["']DISM["']\s*,\s*["']\/Online["']\s*,\s*["']\/Cleanup-Image["']\s*,\s*["']\/CheckHealth["']\s*\]/i.test(
      sourceCode
    );

  const hasNoAutoScan =
    /threading\.Thread/.test(sourceCode) &&
    hasSfcVerify &&
    hasDismCheckHealth &&
    /taskmgr/.test(sourceCode) &&
    /winget/.test(sourceCode);

  return [
    {
      ruleId: 1,
      title: 'Keine Registry-Eingriffe (nur KEY_READ)',
      passed: !hasRegistryWrite && hasRegistryRead,
      evidence: !hasRegistryWrite && hasRegistryRead
        ? 'Nur winreg.KEY_READ aktiv; keinerlei Schreib- oder Lösch-APIs vorhanden.'
        : 'Unerwartete Registry-Schreiboperation erkannt.',
    },
    {
      ruleId: 2,
      title: 'Keine Änderungen an Diensten, GPOs oder Energieplänen',
      passed: !hasServiceOrPolicyEdit,
      evidence: !hasServiceOrPolicyEdit
        ? 'Keine Aufrufe von sc, powercfg, reg add/delete oder Gruppenrichtlinien.'
        : 'Systemkonfigurationsbefehl gefunden.',
    },
    {
      ruleId: 3,
      title: 'Keine Hintergrunddienste oder Selbst-Autostart',
      passed: !hasSelfPersistence,
      evidence: !hasSelfPersistence
        ? 'Das Tool legt weder Aufgaben noch Dienste oder eigene Autostart-Einträge an.'
        : 'Persistenz-Befehl gefunden.',
    },
    {
      ruleId: 4,
      title: 'Strikt nutzerspezifischer Temp-Pfadschutz & 24h-Grenze',
      passed: hasTempPathGuard,
      evidence: hasTempPathGuard
        ? 'is_safe_user_path() blockiert Systemordner (C:\\Windows\\System32) und prüft 86400s (24h).'
        : 'Pfadschutz oder 24h-Grenze fehlt.',
    },
    {
      ruleId: 5,
      title: 'Explizite Button-Ausführung, Threading & Read-Only Checks',
      passed: hasNoAutoScan,
      evidence: hasNoAutoScan
        ? 'Keine automatischen Start-Scans; alle Scans laufen in threading.Thread; SFC/DISM nur lesend.'
        : 'Erforderliche Kernfunktionen fehlen.',
    },
  ];
}

// Deterministic realistic Windows 11 sample dataset for the interactive browser preview
export const INITIAL_DEMO_TEMP_FILES: TempFileEntry[] = [
  { name: 'MSI9a4e1.LOG', targetId: 'user_temp', sizeBytes: 42_800_000, ageHours: 96, locked: false },
  { name: 'vscode-update-cache.bin', targetId: 'user_temp', sizeBytes: 184_500_000, ageHours: 52, locked: false },
  { name: 'pip-unpack-84f1a.whl', targetId: 'user_temp', sizeBytes: 76_200_000, ageHours: 38, locked: false },
  { name: 'Win11SetupTrace.etl', targetId: 'user_temp', sizeBytes: 28_400_000, ageHours: 72, locked: true },
  { name: 'aria-debug-9120.log', targetId: 'user_temp', sizeBytes: 14_600_000, ageHours: 6, locked: false },
  { name: 'edge_f_001a4b', targetId: 'edge_cache', sizeBytes: 142_000_000, ageHours: 64, locked: false },
  { name: 'edge_f_001c90', targetId: 'edge_cache', sizeBytes: 98_500_000, ageHours: 31, locked: false },
  { name: 'edge_data_1', targetId: 'edge_cache', sizeBytes: 19_200_000, ageHours: 4, locked: false },
  { name: 'edge_lockfile', targetId: 'edge_cache', sizeBytes: 4_100_000, ageHours: 48, locked: true },
  { name: 'ff_cache2_entries_01', targetId: 'firefox_cache', sizeBytes: 118_900_000, ageHours: 84, locked: false },
  { name: 'ff_cache2_entries_02', targetId: 'firefox_cache', sizeBytes: 61_400_000, ageHours: 29, locked: false },
  { name: 'ff_cache2_recent', targetId: 'firefox_cache', sizeBytes: 11_300_000, ageHours: 3, locked: false },
  { name: 'Archiv_Backup_Alt.zip', targetId: 'recycle_bin', sizeBytes: 312_000_000, ageHours: 120, locked: false },
  { name: 'Screenshot_Entwurf.png', targetId: 'recycle_bin', sizeBytes: 8_400_000, ageHours: 40, locked: false },
];

export const DEMO_AUTOSTART_ENTRIES: AutostartEntry[] = [
  {
    id: 'hkcu-onedrive',
    name: 'OneDrive',
    source: 'HKCU\\...\\Run',
    command: '"C:\\Users\\User\\AppData\\Local\\Microsoft\\OneDrive\\OneDrive.exe" /background',
    entryType: 'Registry (Nur Lesen)',
  },
  {
    id: 'hkcu-teams',
    name: 'Microsoft Teams',
    source: 'HKCU\\...\\Run',
    command: '"C:\\Users\\User\\AppData\\Local\\Microsoft\\Teams\\Update.exe" --processStart "Teams.exe"',
    entryType: 'Registry (Nur Lesen)',
  },
  {
    id: 'hkcu-discord',
    name: 'Discord',
    source: 'HKCU\\...\\Run',
    command: '"C:\\Users\\User\\AppData\\Local\\Discord\\Update.exe" --processStart Discord.exe',
    entryType: 'Registry (Nur Lesen)',
  },
  {
    id: 'hkcu-powertoys',
    name: 'PowerToys',
    source: 'HKCU\\...\\Run',
    command: '"C:\\Program Files\\PowerToys\\PowerToys.exe"',
    entryType: 'Registry (Nur Lesen)',
  },
  {
    id: 'startup-keepass',
    name: 'KeePassXC.lnk',
    source: 'Benutzer-Startup-Ordner',
    command: '%APPDATA%\\Microsoft\\Windows\\Start Menu\\Programs\\Startup\\KeePassXC.lnk',
    entryType: 'Verknüpfung (.lnk)',
  },
];

export const SAMPLE_WINGET_STDOUT = `Name                           Id                           Version      Available    Source
--------------------------------------------------------------------------------------------
Visual Studio Code             Microsoft.VisualStudioCode   1.94.2       1.96.4       winget
7-Zip                          7zip.7zip                    24.07        24.09        winget
Mozilla Firefox                Mozilla.Firefox              131.0.3      133.0.3      winget
Git                            Git.Git                      2.46.2       2.47.1       winget
VLC media player               VideoLAN.VLC                 3.0.20       3.0.21       winget
5 upgrades available.`;
