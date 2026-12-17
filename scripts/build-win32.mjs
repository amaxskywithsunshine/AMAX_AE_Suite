import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const DEFAULT_ROOT = path.resolve(__dirname, '..');

export const CSC_CANDIDATES = [
  'C:\\Windows\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe',
  'C:\\Windows\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe'
];

export function findCscCompiler(options = {}) {
  const platform = options.platform ?? process.platform;
  const existsSync = options.existsSync ?? fs.existsSync;
  const candidates = options.candidates ?? CSC_CANDIDATES;

  if (platform !== 'win32') {
    return null;
  }

  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }

  return null;
}

export function buildWin32Helper(options = {}) {
  const rootDir = options.rootDir ?? DEFAULT_ROOT;
  const platform = options.platform ?? process.platform;
  const sourcePath = options.sourcePath ?? path.join(rootDir, 'src', 'win32', 'AeFxConsoleHelper.cs');
  const outPath = options.outPath ?? path.join(rootDir, 'dist', 'cep', 'bin', 'AeFxConsoleHelper.exe');
  const logger = options.logger ?? console;

  const cscPath = findCscCompiler({
    platform,
    existsSync: options.existsSync,
    candidates: options.candidates
  });

  if (!cscPath) {
    logger.log('[build:win32] Skipping Win32 helper compilation (csc.exe unavailable on this platform)');
    return { compiled: false, skipped: true, outPath, cscPath: null };
  }

  if (!fs.existsSync(sourcePath)) {
    throw new Error(`[build:win32] Missing C# source file: ${sourcePath}`);
  }

  fs.mkdirSync(path.dirname(outPath), { recursive: true });

  const args = [
    '/nologo',
    '/optimize+',
    '/target:winexe',
    `/out:${outPath}`,
    sourcePath
  ];

  execFileSync(cscPath, args, {
    cwd: rootDir,
    stdio: 'inherit',
    windowsHide: true
  });

  logger.log(`[build:win32] Compiled ${path.relative(rootDir, outPath)} using ${cscPath}`);
  return { compiled: true, skipped: false, outPath, cscPath };
}

function isMainModule() {
  if (!process.argv[1]) {
    return false;
  }
  const entry = path.resolve(process.argv[1]);
  const self = path.resolve(__filename);
  return process.platform === 'win32'
    ? entry.toLowerCase() === self.toLowerCase()
    : entry === self;
}

if (isMainModule()) {
  try {
    buildWin32Helper();
    process.exit(0);
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.error(`[build:win32] Build failed: ${message}`);
    process.exit(1);
  }
}
