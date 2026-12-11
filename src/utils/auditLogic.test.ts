import test from 'node:test';
import assert from 'node:assert/strict';
import {
  INITIAL_DEMO_TEMP_FILES,
  SAMPLE_WINGET_STDOUT,
  auditPythonScriptSafety,
  executeSafeTempClean,
  formatBytes,
  isSafeTempPath,
  parseWingetUpgradeOutput,
  summarizeTempTargets,
} from './auditLogic';
import {
  PYTHON_SCRIPT_CUSTOMTKINTER,
  PYTHON_SCRIPT_TKINTER,
} from '../data/pythonScripts';

test('formatBytes formats KB, MB, and GB cleanly with German decimal comma', () => {
  assert.equal(formatBytes(0), '0,00 MB');
  assert.equal(formatBytes(512 * 1024), '512,0 KB');
  assert.equal(formatBytes(10 * 1024 * 1024), '10,00 MB');
  assert.equal(formatBytes(2 * 1024 * 1024 * 1024), '2,00 GB');
});

test('isSafeTempPath strictly blocks Windows system paths and allows only user temp/cache paths', () => {
  assert.equal(isSafeTempPath('C:\\Windows\\System32\\cmd.exe'), false);
  assert.equal(isSafeTempPath('C:\\Windows\\Temp\\foo.tmp'), false);
  assert.equal(isSafeTempPath('C:\\Program Files\\App\\cache'), false);
  assert.equal(isSafeTempPath('C:\\$Recycle.Bin\\S-1-5-21'), false);
  assert.equal(isSafeTempPath('C:\\Users\\ExampleUser\\AppData\\Local\\Temp\\..\\..\\Windows'), false);

  assert.equal(isSafeTempPath('C:\\Users\\ExampleUser\\AppData\\Local\\Temp\\log.tmp'), true);
  assert.equal(
    isSafeTempPath('C:\\Users\\ExampleUser\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cache\\f_01'),
    true
  );
  assert.equal(
    isSafeTempPath('C:\\Users\\ExampleUser\\AppData\\Local\\Mozilla\\Firefox\\Profiles\\abc.default\\cache2\\entry'),
    true
  );
});

test('executeSafeTempClean deletes only >24h unlocked files and preserves recent and locked files', () => {
  const before = summarizeTempTargets(INITIAL_DEMO_TEMP_FILES, ['user_temp']);
  assert.equal(before.length, 1);
  assert.equal(before[0].eligibleCount, 3);
  assert.equal(before[0].recentCount, 1);
  assert.equal(before[0].lockedCount, 1);

  const result = executeSafeTempClean(INITIAL_DEMO_TEMP_FILES, ['user_temp']);
  assert.equal(result.deletedFiles, 3);
  assert.equal(result.skippedLockedFiles, 1);
  assert.equal(result.skippedRecentFiles, 1);
  assert.equal(result.freedBytes, 42_800_000 + 184_500_000 + 76_200_000);

  const remainingUserTemp = result.remainingFiles.filter((f) => f.targetId === 'user_temp');
  assert.equal(remainingUserTemp.length, 2);
});

test('parseWingetUpgradeOutput parses real winget tabular CLI output accurately', () => {
  const parsed = parseWingetUpgradeOutput(SAMPLE_WINGET_STDOUT);
  assert.equal(parsed.length, 5);
  assert.equal(parsed[0].name, 'Visual Studio Code');
  assert.equal(parsed[0].id, 'Microsoft.VisualStudioCode');
  assert.equal(parsed[0].version, '1.94.2');
  assert.equal(parsed[0].available, '1.96.4');
  assert.equal(parsed[0].source, 'winget');
});

test('both tkinter and customtkinter Python scripts pass all 5 Anti-Glitch safety checks', () => {
  for (const [label, script] of [
    ['tkinter', PYTHON_SCRIPT_TKINTER],
    ['customtkinter', PYTHON_SCRIPT_CUSTOMTKINTER],
  ] as const) {
    const checks = auditPythonScriptSafety(script);
    assert.equal(checks.length, 5, `${label} should return 5 audit checks`);
    for (const check of checks) {
      assert.equal(check.passed, true, `${label} failed rule ${check.ruleId}: ${check.evidence}`);
    }
  }
});
