import type { FsLike, StorageLike } from './configStore';

export const FX_CONSOLE_OPEN_EVENT = 'com.ae.productivity.suite.fxconsole.open';
export const FX_CONSOLE_SHOW_EVENT = 'com.ae.productivity.suite.fxconsole.show';
export const FX_CONSOLE_CATALOG_EVENT = 'com.ae.productivity.suite.fxconsole.catalog';
export const FX_CATALOG_CACHE_STORAGE_KEY = 'ae-productivity-suite:fx-catalog-cache';

export type FxCatalogItemKind = 'effect' | 'preset' | 'expression';

export interface FxCatalogItem {
  id: string;
  kind: FxCatalogItemKind;
  name: string;
  category?: string;
  matchName?: string;
  filePath?: string;
  expression?: string;
  targetProperty?: string;
}

export interface FxCatalogCacheV1 {
  schemaVersion: 1;
  updatedAt: number;
  invalidated: boolean;
  items: FxCatalogItem[];
}

export interface FxCatalogEventPayload {
  action: 'update' | 'invalidate';
  updatedAt: number;
  items?: FxCatalogItem[];
}

export interface FxCatalogCacheStoreOptions {
  cachePath?: string;
  fsImpl?: FsLike | null;
  storage?: StorageLike | null;
  storageKey?: string;
  processPid?: number;
}

export interface CepDispatchedEvent {
  type: string;
  scope: 'APPLICATION';
  appId: string;
  extensionId: string;
  data: string;
}

interface CsEventInstanceLike {
  type: string;
  scope: string;
  appId: string;
  extensionId: string;
  data: string;
}

interface RuntimeWindowLike {
  __adobe_cep__?: {
    getSystemPath?: (name: string) => string;
    dispatchEvent?: (event: CepDispatchedEvent) => void;
  };
  cep_node?: {
    require?: (id: string) => unknown;
  };
  CSInterface?: new () => {
    dispatchEvent?: (event: CepDispatchedEvent | CsEventInstanceLike) => void;
  };
  CSEvent?: new (
    type: string,
    scope: string,
    appId: string,
    extensionId: string
  ) => CsEventInstanceLike;
  localStorage?: StorageLike;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function getRuntimeWindow(): RuntimeWindowLike | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return window as unknown as RuntimeWindowLike;
}

/**
 * Resolves Node built-in modules at runtime without static/dynamic ESM `import('node:*')`
 * so Vite's browser IIFE bundle never tries to externalize Node built-ins.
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

function isFsLike(candidate: unknown): candidate is FsLike {
  if (!isRecord(candidate)) {
    return false;
  }
  return (
    typeof candidate.existsSync === 'function' &&
    typeof candidate.readFileSync === 'function' &&
    typeof candidate.writeFileSync === 'function' &&
    typeof candidate.mkdirSync === 'function' &&
    typeof candidate.renameSync === 'function'
  );
}

function resolveFs(explicitFs?: FsLike | null): FsLike | null {
  if (explicitFs === null) {
    return null;
  }
  if (explicitFs !== undefined) {
    return isFsLike(explicitFs) ? explicitFs : null;
  }
  const mod = resolveRuntimeBuiltin('fs');
  return isFsLike(mod) ? mod : null;
}

function resolveStorage(explicitStorage?: StorageLike | null): StorageLike | null {
  if (explicitStorage === null) {
    return null;
  }
  if (explicitStorage !== undefined) {
    return explicitStorage;
  }
  const win = getRuntimeWindow();
  try {
    if (
      win?.localStorage &&
      typeof win.localStorage.getItem === 'function' &&
      typeof win.localStorage.setItem === 'function'
    ) {
      return win.localStorage;
    }
  } catch {
    // localStorage may throw SecurityError in restricted contexts.
  }
  return null;
}

function stripTrailingSepExceptRoot(segment: string): string {
  if (segment === '/' || segment === '\\' || /^[A-Za-z]:[\\/]$/.test(segment)) {
    return segment;
  }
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
  const nonEmpty = parts.filter((p) => p.length > 0);
  if (nonEmpty.length === 0) {
    return '';
  }
  const sep = nonEmpty.some((p) => p.includes('\\')) ? '\\' : '/';
  let result = '';
  for (let i = 0; i < nonEmpty.length; i += 1) {
    const segment = nonEmpty[i];
    if (i === 0) {
      result = stripTrailingSepExceptRoot(segment);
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

function dirnamePath(filePath: string): string {
  const trimmed = stripTrailingSepExceptRoot(filePath);
  const lastSlash = Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\'));
  if (lastSlash < 0) {
    return '.';
  }
  if (lastSlash === 0) {
    return trimmed.slice(0, 1);
  }
  if (lastSlash === 2 && /^[A-Za-z]:/.test(trimmed)) {
    return trimmed.slice(0, 3);
  }
  return trimmed.slice(0, lastSlash);
}

function resolveHomedir(): string {
  const osMod = resolveRuntimeBuiltin('os');
  if (isRecord(osMod) && typeof osMod.homedir === 'function') {
    try {
      const home = (osMod.homedir as () => unknown)();
      if (typeof home === 'string' && home.length > 0) {
        return home;
      }
    } catch {
      // Fall back to process.env below.
    }
  }
  if (typeof process !== 'undefined' && process.env) {
    return process.env.HOME || process.env.USERPROFILE || '.';
  }
  return '.';
}

function resolveDefaultCachePath(explicitPath?: string): string {
  if (typeof explicitPath === 'string' && explicitPath.length > 0) {
    return explicitPath;
  }

  const win = getRuntimeWindow();
  if (win?.__adobe_cep__ && typeof win.__adobe_cep__.getSystemPath === 'function') {
    try {
      const cepUserData = win.__adobe_cep__.getSystemPath('userData');
      if (typeof cepUserData === 'string' && cepUserData.trim().length > 0) {
        return joinPath(cepUserData, 'AEProductivitySuite', 'fx-catalog-cache.json');
      }
    } catch {
      // Ignore CEP path lookup failures and fall back below.
    }
  }

  if (typeof process !== 'undefined') {
    const home = resolveHomedir();
    if (process.platform === 'darwin') {
      return joinPath(
        home,
        'Library',
        'Application Support',
        'AEProductivitySuite',
        'fx-catalog-cache.json'
      );
    }
    if (process.platform === 'win32') {
      const appData =
        process.env?.APPDATA && process.env.APPDATA.length > 0
          ? process.env.APPDATA
          : joinPath(home, 'AppData', 'Roaming');
      return joinPath(appData, 'AEProductivitySuite', 'fx-catalog-cache.json');
    }
    const xdgConfigHome =
      process.env?.XDG_CONFIG_HOME && process.env.XDG_CONFIG_HOME.length > 0
        ? process.env.XDG_CONFIG_HOME
        : joinPath(home, '.config');
    return joinPath(xdgConfigHome, 'AEProductivitySuite', 'fx-catalog-cache.json');
  }

  return 'AEProductivitySuite/fx-catalog-cache.json';
}

function createEmptyInvalidatedCache(): FxCatalogCacheV1 {
  return {
    schemaVersion: 1,
    updatedAt: 0,
    invalidated: true,
    items: []
  };
}

function normalizeCatalogItems(rawItems: unknown): FxCatalogItem[] {
  if (!Array.isArray(rawItems)) {
    return [];
  }

  const normalized: FxCatalogItem[] = [];
  for (const entry of rawItems) {
    if (!isRecord(entry)) {
      continue;
    }
    const id = typeof entry.id === 'string' ? entry.id : '';
    const name = typeof entry.name === 'string' ? entry.name : '';
    const kind: FxCatalogItemKind =
      entry.kind === 'effect' || entry.kind === 'preset' || entry.kind === 'expression'
        ? entry.kind
        : 'effect';
    if (id.length === 0 || name.length === 0) {
      continue;
    }

    const item: FxCatalogItem = { id, kind, name };
    if (typeof entry.category === 'string') {
      item.category = entry.category;
    }
    if (typeof entry.matchName === 'string') {
      item.matchName = entry.matchName;
    }
    if (typeof entry.filePath === 'string') {
      item.filePath = entry.filePath;
    } else if (typeof entry.path === 'string') {
      item.filePath = entry.path;
    }
    if (typeof entry.expression === 'string') {
      item.expression = entry.expression;
    }
    if (typeof entry.targetProperty === 'string') {
      item.targetProperty = entry.targetProperty;
    }
    normalized.push(item);
  }
  return normalized;
}

function normalizeCachePayload(raw: unknown): FxCatalogCacheV1 {
  if (!isRecord(raw) || raw.schemaVersion !== 1 || !Array.isArray(raw.items)) {
    return createEmptyInvalidatedCache();
  }

  return {
    schemaVersion: 1,
    updatedAt: isFiniteNumber(raw.updatedAt) && raw.updatedAt >= 0 ? raw.updatedAt : 0,
    invalidated: typeof raw.invalidated === 'boolean' ? raw.invalidated : false,
    items: normalizeCatalogItems(raw.items)
  };
}

function cloneCache(cache: FxCatalogCacheV1): FxCatalogCacheV1 {
  return {
    schemaVersion: 1,
    updatedAt: cache.updatedAt,
    invalidated: cache.invalidated,
    items: cache.items.map((item) => ({ ...item }))
  };
}

/**
 * Persists the FX-Console effect/preset/expression catalog separately from `config.json`
 * at `Folder.userData/AEProductivitySuite/fx-catalog-cache.json` using atomic temp-file + rename,
 * mirrored cleanly to `localStorage` and an in-memory fallback.
 */
export class FxCatalogCacheStore {
  private readonly cachePath: string;
  private readonly fs: FsLike | null;
  private readonly storage: StorageLike | null;
  private readonly storageKey: string;
  private readonly processPid: number;
  private readonly memoryFallback = new Map<string, string>();
  private writeSeq = 0;

  constructor(options: FxCatalogCacheStoreOptions = {}) {
    this.cachePath = resolveDefaultCachePath(options.cachePath);
    this.fs = resolveFs(options.fsImpl);
    this.storage = resolveStorage(options.storage);
    this.storageKey = options.storageKey ?? FX_CATALOG_CACHE_STORAGE_KEY;
    this.processPid =
      options.processPid ??
      (typeof process !== 'undefined' && typeof process.pid === 'number' ? process.pid : 0);
  }

  public getCacheFilePath(): string {
    return this.cachePath;
  }

  public readCache(): FxCatalogCacheV1 {
    let rawJson: string | null = null;

    if (this.fs) {
      try {
        if (!this.fs.existsSync(this.cachePath)) {
          return createEmptyInvalidatedCache();
        }
        rawJson = this.fs.readFileSync(this.cachePath, 'utf8');
      } catch {
        return createEmptyInvalidatedCache();
      }
    } else {
      if (this.storage) {
        try {
          rawJson = this.storage.getItem(this.storageKey);
        } catch {
          rawJson = null;
        }
      }
      if (rawJson === null) {
        rawJson = this.memoryFallback.get(this.storageKey) ?? null;
      }
    }

    if (typeof rawJson !== 'string' || rawJson.trim().length === 0) {
      return createEmptyInvalidatedCache();
    }

    try {
      const parsed: unknown = JSON.parse(rawJson);
      return normalizeCachePayload(parsed);
    } catch {
      return createEmptyInvalidatedCache();
    }
  }

  public writeCache(items: FxCatalogItem[], updatedAt?: number): FxCatalogCacheV1 {
    const resolvedUpdatedAt =
      isFiniteNumber(updatedAt) && updatedAt >= 0 ? updatedAt : Date.now();
    const nextCache: FxCatalogCacheV1 = {
      schemaVersion: 1,
      updatedAt: resolvedUpdatedAt,
      invalidated: false,
      items: normalizeCatalogItems(items)
    };
    this.persistCacheSync(nextCache);
    return cloneCache(nextCache);
  }

  public invalidateCache(): FxCatalogCacheV1 {
    const current = this.readCache();
    const nextCache: FxCatalogCacheV1 = {
      schemaVersion: 1,
      updatedAt: Date.now(),
      invalidated: true,
      items: current.items.map((item) => ({ ...item }))
    };
    this.persistCacheSync(nextCache);
    return cloneCache(nextCache);
  }

  private persistCacheSync(cache: FxCatalogCacheV1): void {
    const serialized = `${JSON.stringify(cache)}\n`;

    if (this.fs) {
      const dir = dirnamePath(this.cachePath);
      if (dir.length > 0 && dir !== '.') {
        this.fs.mkdirSync(dir, { recursive: true });
      }
      this.writeSeq += 1;
      const uniqueId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${this.writeSeq}`;
      const tmpPath = `${this.cachePath}.${this.processPid}.${uniqueId}.tmp`;
      try {
        this.fs.writeFileSync(tmpPath, serialized, 'utf8');
        this.fs.renameSync(tmpPath, this.cachePath);
      } catch (err) {
        try {
          if (this.fs.existsSync(tmpPath)) {
            this.fs.unlinkSync?.(tmpPath);
          }
        } catch {
          // Best-effort temp file cleanup; preserve original write/rename error.
        }
        throw err;
      }
    }

    this.memoryFallback.set(this.storageKey, serialized);
    if (this.storage) {
      try {
        this.storage.setItem(this.storageKey, serialized);
      } catch {
        // Ignore quota/security storage errors; disk or in-memory mirror remains updated.
      }
    }
  }
}

export function createFxCatalogCacheStore(
  options?: FxCatalogCacheStoreOptions
): FxCatalogCacheStore {
  return new FxCatalogCacheStore(options);
}

let sharedFxCatalogCacheStore: FxCatalogCacheStore | null = null;

export function getSharedFxCatalogCacheStore(): FxCatalogCacheStore {
  if (!sharedFxCatalogCacheStore) {
    sharedFxCatalogCacheStore = createFxCatalogCacheStore();
  }
  return sharedFxCatalogCacheStore;
}

/**
 * Dispatches an application-scoped `CSXSEvent` via `window.__adobe_cep__.dispatchEvent`
 * (falling back to `CSInterface.dispatchEvent` or an explicit test hook when present).
 */
export function dispatchCepEvent(
  type: string,
  payload: unknown = {},
  customDispatch?: (event: CepDispatchedEvent) => void
): boolean {
  let serializedData = '{}';
  try {
    serializedData = JSON.stringify(payload === undefined ? {} : payload) ?? '{}';
  } catch {
    serializedData = '{}';
  }

  const eventPayload: CepDispatchedEvent = {
    type,
    scope: 'APPLICATION',
    appId: '',
    extensionId: '',
    data: serializedData
  };

  if (typeof customDispatch === 'function') {
    try {
      customDispatch(eventPayload);
      return true;
    } catch {
      return false;
    }
  }

  const win = getRuntimeWindow();
  try {
    if (win?.__adobe_cep__ && typeof win.__adobe_cep__.dispatchEvent === 'function') {
      win.__adobe_cep__.dispatchEvent(eventPayload);
      return true;
    }
  } catch {
    // Fall through to CSInterface fallback.
  }

  try {
    if (win && typeof win.CSInterface === 'function') {
      const cs = new win.CSInterface();
      if (cs && typeof cs.dispatchEvent === 'function') {
        if (typeof win.CSEvent === 'function') {
          const csEvt = new win.CSEvent(type, 'APPLICATION', '', '');
          csEvt.data = serializedData;
          cs.dispatchEvent(csEvt);
        } else {
          cs.dispatchEvent(eventPayload);
        }
        return true;
      }
    }
  } catch {
    return false;
  }

  return false;
}

/**
 * Safely parses `event.data` from a CEP `CSXSEvent` whether delivered as a JSON string
 * or already deserialized as a plain object. Returns `null` on empty or malformed payloads.
 */
export function parseCepEventData<T = unknown>(event: unknown): T | null {
  if (event === null || event === undefined) {
    return null;
  }

  if (typeof event === 'string') {
    const trimmed = event.trim();
    if (trimmed.length === 0) {
      return null;
    }
    try {
      return JSON.parse(trimmed) as T;
    } catch {
      return null;
    }
  }

  if (isRecord(event)) {
    if ('data' in event) {
      const rawData = event.data;
      if (rawData === null || rawData === undefined) {
        return null;
      }
      if (typeof rawData === 'string') {
        const trimmed = rawData.trim();
        if (trimmed.length === 0) {
          return null;
        }
        try {
          return JSON.parse(trimmed) as T;
        } catch {
          return null;
        }
      }
      return rawData as T;
    }
    return event as T;
  }

  return null;
}
