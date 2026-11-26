const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const rootDir = path.resolve(__dirname, '..');
const sourceFile = path.join(rootDir, 'native', 'gsmtc-bridge', 'GsmtcBridge.cs');
const outDir = path.join(rootDir, 'dist-native');
const outExe = path.join(outDir, 'gsmtc-bridge.exe');

const cscCandidates = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe',
];

const cscPath = cscCandidates.find((p) => fs.existsSync(p));
if (!cscPath) {
  console.error('Error: Windows .NET Framework C# compiler (csc.exe) was not found.');
  console.error('Expected one of:', cscCandidates.join(', '));
  process.exit(1);
}

const fxDir = path.dirname(cscPath);
const winMetadataDir = 'C:\\Windows\\System32\\WinMetadata';

const references = [
  path.join(fxDir, 'System.Runtime.dll'),
  path.join(fxDir, 'System.Runtime.InteropServices.WindowsRuntime.dll'),
  path.join(fxDir, 'System.Drawing.dll'),
  path.join(winMetadataDir, 'Windows.Foundation.winmd'),
  path.join(winMetadataDir, 'Windows.Media.winmd'),
  path.join(winMetadataDir, 'Windows.Storage.winmd'),
];

for (const ref of references) {
  if (!fs.existsSync(ref)) {
    console.error(`Error: Required Windows WinRT assembly not found: ${ref}`);
    process.exit(1);
  }
}

fs.mkdirSync(outDir, { recursive: true });

const args = [
  '/nologo',
  '/optimize+',
  '/target:exe',
  '/platform:x64',
  `/out:${outExe}`,
  ...references.map((r) => `/reference:${r}`),
  sourceFile,
];

try {
  execFileSync(cscPath, args, { stdio: 'inherit' });
  console.log(`Built native GSMTC bridge: ${outExe}`);
} catch (err) {
  console.error('Failed to compile native GSMTC bridge:', err.message);
  console.error('If Floating Lyrics is currently running in the system tray, quit it ("Quit Floating Lyrics") and retry.');
  process.exit(1);
}
