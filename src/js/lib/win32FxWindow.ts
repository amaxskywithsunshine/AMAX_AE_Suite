export const FX_CONSOLE_WINDOW_TITLE = 'FX-Console';
export const DEFAULT_WIN32_HELPER_TIMEOUT_MS = 1500;

export type Win32WindowAction = 'show' | 'hide' | 'frameless' | 'status';

export interface Win32FsLike {
  existsSync(path: string): boolean;
}

export interface Win32ExecFileOptions {
  timeout?: number;
  windowsHide?: boolean;
  encoding?: 'utf8';
}

export type Win32ExecFileCallback = (
  error: (Error & { code?: number | string; killed?: boolean }) | null,
  stdout?: string | Buffer,
  stderr?: string | Buffer
) => void;

export type Win32ExecFileFn = (
  file: string,
  args: string[],
  options: Win32ExecFileOptions,
  callback: Win32ExecFileCallback
) => unknown;

export interface Win32ShowOptions {
  title?: string;
  width?: number;
  height?: number;
  offsetX?: number;
  offsetY?: number;
}

export interface Win32BaseResult {
  ok: boolean;
  action: Win32WindowAction;
  fallback?: boolean;
  error?: string;
  hwnd?: string | null;
}

export interface Win32ShowResult extends Win32BaseResult {
  action: 'show';
  x?: number;
  y?: number;
  width?: number;
  height?: number;
  visible?: boolean;
}

export interface Win32HideResult extends Win32BaseResult {
  action: 'hide';
  visible?: boolean;
}

export interface Win32FramelessResult extends Win32BaseResult {
  action: 'frameless';
}

export interface Win32StatusResult extends Win32BaseResult {
  action: 'status';
  found?: boolean;
  visible?: boolean;
}

export interface Win32FxWindowControllerOptions {
  helperPath?: string;
  platform?: string;
  timeoutMs?: number;
  fsImpl?: Win32FsLike | null;
  execFileImpl?: Win32ExecFileFn | null;
  defaultTitle?: string;
}

interface RuntimeWindowLike {
  __adobe_cep__?: {
    getSystemPath?: (name: string) => string;
  };
  cep_node?: {
    require?: (id: string) => unknown;
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function getRuntimeWindow(): RuntimeWindowLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window as unknown as RuntimeWindowLike;
}

/**
 * Resolves Node built-in modules at runtime without static/dynamic ESM `import('node:*')`
 * so Vite's classic IIFE bundle never fails in pure browser contexts.
 */
function resolveRuntimeBuiltin(id: string): unknown {
  const win = getRuntimeWindow();
  try {
    if (win?.cep_node && typeof win.cep_node.require === 'function') {
      const mod = win.cep_node.require(id);
      if (mod) {
        return mod;
      }
    }
  } catch {
    // Fall through to global require / process.getBuiltinModule.
  }

  try {
    const globalReq = (globalThis as unknown as { require?: (modId: string) => unknown }).require;
    if (typeof globalReq === 'function') {
      const mod = globalReq(id);
      if (mod) {
        return mod;
      }
    }
  } catch {
    // Fall through to process.getBuiltinModule.
  }

  try {
    if (typeof process !== 'undefined') {
      const getBuiltin = (
        process as unknown as { getBuiltinModule?: (modId: string) => unknown }
      ).getBuiltinModule;
      if (typeof getBuiltin === 'function') {
        const mod = getBuiltin(id);
        if (mod) {
          return mod;
        }
      }
    }
  } catch {
    // Built-in module unavailable in pure browser environment.
  }

  return null;
}

function resolveFs(explicitFs?: Win32FsLike | null): Win32FsLike | null {
  if (explicitFs === null) {
    return null;
  }
  if (explicitFs !== undefined) {
    return typeof explicitFs.existsSync === 'function' ? explicitFs : null;
  }
  const mod = resolveRuntimeBuiltin('fs');
  if (isRecord(mod) && typeof mod.existsSync === 'function') {
    return mod as unknown as Win32FsLike;
  }
  return null;
}

function resolveExecFile(explicitExecFile?: Win32ExecFileFn | null): Win32ExecFileFn | null {
  if (explicitExecFile === null) {
    return null;
  }
  if (explicitExecFile !== undefined) {
    return typeof explicitExecFile === 'function' ? explicitExecFile : null;
  }
  const mod = resolveRuntimeBuiltin('child_process');
  if (isRecord(mod) && typeof mod.execFile === 'function') {
    return mod.execFile as Win32ExecFileFn;
  }
  return null;
}

function stripTrailingSep(segment: string): string {
  let end = segment.length;
  while (end > 1 && (segment[end - 1] === '/' || segment[end - 1] === '\\')) {
    if (end === 3 && /^[A-Za-z]:[\\/]$/.test(segment.slice(0, 3))) {
      break;
    }
    end -= 1;
  }
  return segment.slice(0, end);
}

function stripLeadingAndTrailingSep(segment: string): string {
  let start = 0;
  let end = segment.length;
  while (start < end && (segment[start] === '/' || segment[start] === '\\')) {
    start += 1;
  }
  while (end > start && (segment[end - 1] === '/' || segment[end - 1] === '\\')) {
    end -= 1;
  }
  return segment.slice(start, end);
}

function joinPath(...parts: string[]): string {
  const nonEmpty = parts.filter((part) => part.length > 0);
  if (nonEmpty.length === 0) {
    return '';
  }
  const sep = nonEmpty.some((part) => part.includes('\\')) ? '\\' : '/';
  let result = '';
  for (let i = 0; i < nonEmpty.length; i += 1) {
    const segment = nonEmpty[i];
    if (i === 0) {
      result = stripTrailingSep(segment);
    } else {
      const cleaned = stripLeadingAndTrailingSep(segment);
      if (cleaned.length === 0) {
        continue;
      }
      if (result === '/' || result === '\\' || /^[A-Za-z]:[\\/]$/.test(result)) {
        result = `${result}${cleaned}`;
      } else if (result.length === 0) {
        result = cleaned;
      } else {
        result = `${result}${sep}${cleaned}`;
      }
    }
  }
  return result;
}

function resolvePlatform(explicitPlatform?: string): string {
  if (typeof explicitPlatform === 'string' && explicitPlatform.length > 0) {
    return explicitPlatform;
  }
  if (typeof process !== 'undefined' && typeof process.platform === 'string') {
    return process.platform;
  }
  if (typeof navigator !== 'undefined' && typeof navigator.platform === 'string') {
    return navigator.platform.toLowerCase().includes('win') ? 'win32' : navigator.platform;
  }
  return 'unknown';
}

/**
 * Resolves the bundled `AeFxConsoleHelper.exe` path from CEP's extension directory,
 * falling back to `dist/cep/bin/AeFxConsoleHelper.exe` for local dev/test runs.
 */
export function resolveWin32HelperPath(explicitPath?: string): string {
  if (typeof explicitPath === 'string' && explicitPath.trim().length > 0) {
    return explicitPath.trim();
  }

  const pathMod = resolveRuntimeBuiltin('path');
  const pathJoin =
    isRecord(pathMod) && typeof pathMod.join === 'function'
      ? (pathMod.join as (...segments: string[]) => string)
      : joinPath;

  const win = getRuntimeWindow();
  if (win?.__adobe_cep__ && typeof win.__adobe_cep__.getSystemPath === 'function') {
    try {
      const extPath = win.__adobe_cep__.getSystemPath('extension');
      if (typeof extPath === 'string' && extPath.trim().length > 0) {
        return pathJoin(extPath.trim(), 'bin', 'AeFxConsoleHelper.exe');
      }
    } catch {
      // Fall through to workspace dist fallback.
    }
  }

  if (typeof process !== 'undefined' && typeof process.cwd === 'function') {
    try {
      const cwd = process.cwd();
      if (typeof cwd === 'string' && cwd.length > 0) {
        return pathJoin(cwd, 'dist', 'cep', 'bin', 'AeFxConsoleHelper.exe');
      }
    } catch {
      // Fall through to relative path.
    }
  }

  return 'dist/cep/bin/AeFxConsoleHelper.exe';
}

function buildFailure<T extends Win32BaseResult>(action: T['action'], error: string): T {
  return {
    ok: false,
    action,
    fallback: true,
    error
  } as T;
}

function parseHelperJson<T extends Win32BaseResult>(action: T['action'], rawStdout: string): T | null {
  const trimmed = rawStdout.trim();
  if (trimmed.length === 0) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(trimmed);
    if (!isRecord(parsed)) {
      return null;
    }

    const ok = parsed.ok === true;
    const base: Record<string, unknown> = {
      ...parsed,
      ok,
      action
    };
    if (!ok) {
      base.fallback = true;
      if (typeof parsed.error !== 'string' || parsed.error.length === 0) {
        base.error = 'Win32 helper reported failure';
      }
    }
    return base as unknown as T;
  } catch {
    return null;
  }
}

export class Win32FxWindowController {
  private readonly explicitHelperPath?: string;
  private readonly platform: string;
  private readonly timeoutMs: number;
  private readonly fs: Win32FsLike | null;
  private readonly execFile: Win32ExecFileFn | null;
  private readonly defaultTitle: string;

  constructor(options: Win32FxWindowControllerOptions = {}) {
    this.explicitHelperPath = options.helperPath;
    this.platform = resolvePlatform(options.platform);
    this.timeoutMs =
      typeof options.timeoutMs === 'number' && options.timeoutMs > 0
        ? options.timeoutMs
        : DEFAULT_WIN32_HELPER_TIMEOUT_MS;
    this.fs = resolveFs(options.fsImpl);
    this.execFile = resolveExecFile(options.execFileImpl);
    this.defaultTitle =
      typeof options.defaultTitle === 'string' && options.defaultTitle.length > 0
        ? options.defaultTitle
        : FX_CONSOLE_WINDOW_TITLE;
  }

  public getHelperPath(): string {
    return resolveWin32HelperPath(this.explicitHelperPath);
  }

  public isAvailable(): boolean {
    if (this.platform !== 'win32') {
      return false;
    }
    if (!this.execFile || !this.fs) {
      return false;
    }
    try {
      return this.fs.existsSync(this.getHelperPath());
    } catch {
      return false;
    }
  }

  public showAtCursor(options: Win32ShowOptions = {}): Promise<Win32ShowResult> {
    const title =
      typeof options.title === 'string' && options.title.length > 0
        ? options.title
        : this.defaultTitle;
    const args: string[] = ['show', '--title', title];

    if (typeof options.width === 'number' && Number.isFinite(options.width) && options.width > 0) {
      args.push('--width', String(Math.round(options.width)));
    }
    if (typeof options.height === 'number' && Number.isFinite(options.height) && options.height > 0) {
      args.push('--height', String(Math.round(options.height)));
    }
    if (typeof options.offsetX === 'number' && Number.isFinite(options.offsetX)) {
      args.push('--offset-x', String(Math.round(options.offsetX)));
    }
    if (typeof options.offsetY === 'number' && Number.isFinite(options.offsetY)) {
      args.push('--offset-y', String(Math.round(options.offsetY)));
    }

    return this.runCommand<Win32ShowResult>('show', args);
  }

  public hide(title?: string): Promise<Win32HideResult> {
    const resolvedTitle =
      typeof title === 'string' && title.length > 0 ? title : this.defaultTitle;
    return this.runCommand<Win32HideResult>('hide', ['hide', '--title', resolvedTitle]);
  }

  public makeFrameless(title?: string): Promise<Win32FramelessResult> {
    const resolvedTitle =
      typeof title === 'string' && title.length > 0 ? title : this.defaultTitle;
    return this.runCommand<Win32FramelessResult>('frameless', [
      'frameless',
      '--title',
      resolvedTitle
    ]);
  }

  public getStatus(title?: string): Promise<Win32StatusResult> {
    const resolvedTitle =
      typeof title === 'string' && title.length > 0 ? title : this.defaultTitle;
    return this.runCommand<Win32StatusResult>('status', ['status', '--title', resolvedTitle]);
  }

  private runCommand<T extends Win32BaseResult>(
    action: T['action'],
    args: string[]
  ): Promise<T> {
    if (this.platform !== 'win32') {
      return Promise.resolve(
        buildFailure<T>(action, `Win32 helper unavailable on platform: ${this.platform}`)
      );
    }

    if (!this.execFile || !this.fs) {
      return Promise.resolve(
        buildFailure<T>(action, 'Node child_process/fs APIs unavailable in this runtime')
      );
    }

    const helperPath = this.getHelperPath();
    let exists = false;
    try {
      exists = this.fs.existsSync(helperPath);
    } catch {
      exists = false;
    }

    if (!exists) {
      return Promise.resolve(
        buildFailure<T>(action, `Win32 helper executable not found: ${helperPath}`)
      );
    }

    return new Promise<T>((resolve) => {
      try {
        this.execFile!(
          helperPath,
          args,
          {
            timeout: this.timeoutMs,
            windowsHide: true,
            encoding: 'utf8'
          },
          (error, stdout, stderr) => {
            const stdoutText =
              typeof stdout === 'string' ? stdout : stdout ? stdout.toString('utf8') : '';
            const stderrText =
              typeof stderr === 'string' ? stderr : stderr ? stderr.toString('utf8') : '';

            const parsed = parseHelperJson<T>(action, stdoutText);

            if (error) {
              if (parsed && !parsed.ok) {
                resolve(parsed);
                return;
              }
              const msg =
                (error.message && error.message.trim().length > 0
                  ? error.message.trim()
                  : '') ||
                (stderrText.trim().length > 0 ? stderrText.trim() : '') ||
                'Win32 helper exited with an error';
              resolve(buildFailure<T>(action, msg));
              return;
            }

            if (!parsed) {
              resolve(buildFailure<T>(action, 'Win32 helper returned invalid JSON output'));
              return;
            }

            resolve(parsed);
          }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        resolve(buildFailure<T>(action, msg || 'Failed to invoke Win32 helper'));
      }
    });
  }
}

export function createWin32FxWindowController(
  options?: Win32FxWindowControllerOptions
): Win32FxWindowController {
  return new Win32FxWindowController(options);
}

let sharedWin32FxWindowController: Win32FxWindowController | null = null;

export function getSharedWin32FxWindowController(): Win32FxWindowController {
  if (!sharedWin32FxWindowController) {
    sharedWin32FxWindowController = createWin32FxWindowController();
  }
  return sharedWin32FxWindowController;
}
