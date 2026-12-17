import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FsLike, StorageLike } from '../src/js/lib/configStore.js';
import {
  FX_CATALOG_CACHE_STORAGE_KEY,
  FX_CONSOLE_CATALOG_EVENT,
  FX_CONSOLE_OPEN_EVENT,
  FX_CONSOLE_SHOW_EVENT,
  FxCatalogCacheStore,
  createFxCatalogCacheStore,
  dispatchCepEvent,
  getSharedFxCatalogCacheStore,
  parseCepEventData,
  type CepDispatchedEvent,
  type FxCatalogCacheV1,
  type FxCatalogEventPayload,
  type FxCatalogItem
} from '../src/js/lib/fxCatalogCache.js';

const tempDirs: string[] = [];
const originalWindowDescriptor = Object.getOwnPropertyDescriptor(globalThis, 'window');

function createTempCachePath(): { dir: string; cachePath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-suite-fxcache-'));
  tempDirs.push(dir);
  return {
    dir,
    cachePath: path.join(dir, 'AEProductivitySuite', 'fx-catalog-cache.json')
  };
}

function setMockWindow(win: unknown): void {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    writable: true,
    value: win
  });
}

afterEach(() => {
  if (originalWindowDescriptor) {
    Object.defineProperty(globalThis, 'window', originalWindowDescriptor);
  } else {
    delete (globalThis as { window?: unknown }).window;
  }

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

const SAMPLE_ITEMS: FxCatalogItem[] = [
  {
    id: 'fx:ADBE Gaussian Blur 2',
    kind: 'effect',
    name: 'Gaussian Blur',
    category: 'Blur & Sharpen',
    matchName: 'ADBE Gaussian Blur 2'
  },
  {
    id: 'ffx:C:/Presets/HeroGlow.ffx',
    kind: 'preset',
    name: 'HeroGlow',
    category: 'AE_Suite',
    filePath: 'C:/Presets/HeroGlow.ffx'
  },
  {
    id: 'expr:wiggle',
    kind: 'expression',
    name: 'Wiggle',
    category: 'Motion',
    expression: 'wiggle(4, 25);',
    targetProperty: 'ADBE Position'
  }
];

describe('FxCatalogCacheStore & CEP Event Helpers', () => {
  it('exports expected CEP event constants and storage key', () => {
    expect(FX_CONSOLE_OPEN_EVENT).toBe('com.ae.productivity.suite.fxconsole.open');
    expect(FX_CONSOLE_SHOW_EVENT).toBe('com.ae.productivity.suite.fxconsole.show');
    expect(FX_CONSOLE_CATALOG_EVENT).toBe('com.ae.productivity.suite.fxconsole.catalog');
    expect(FX_CATALOG_CACHE_STORAGE_KEY).toBe('ae-productivity-suite:fx-catalog-cache');
  });

  it('resolves default path from window.__adobe_cep__.getSystemPath("userData")', () => {
    setMockWindow({
      __adobe_cep__: {
        getSystemPath: (key: string) => (key === 'userData' ? 'C:\\Users\\ae\\AppData\\Roaming' : '')
      }
    });

    const store = createFxCatalogCacheStore({ fsImpl: null, storage: null });
    expect(store.getCacheFilePath()).toBe(
      'C:\\Users\\ae\\AppData\\Roaming\\AEProductivitySuite\\fx-catalog-cache.json'
    );
  });

  it('performs atomic temp-file + rename disk reads/writes with zero .tmp leftovers and cleans up on rename failure', () => {
    const { cachePath } = createTempCachePath();
    const store = createFxCatalogCacheStore({ cachePath, fsImpl: fs, processPid: 4321 });

    expect(store.getCacheFilePath()).toBe(cachePath);
    expect(store.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 0,
      invalidated: true,
      items: []
    });

    const written = store.writeCache(SAMPLE_ITEMS, 1700000000123);
    expect(written).toEqual({
      schemaVersion: 1,
      updatedAt: 1700000000123,
      invalidated: false,
      items: SAMPLE_ITEMS
    });

    expect(fs.existsSync(cachePath)).toBe(true);
    expect(fs.readdirSync(path.dirname(cachePath))).toEqual(['fx-catalog-cache.json']);

    const onDisk = JSON.parse(fs.readFileSync(cachePath, 'utf8')) as FxCatalogCacheV1;
    expect(onDisk).toEqual(written);
    expect(store.readCache()).toEqual(written);

    // Failed rename cleans up its temp file without leaking .tmp files
    const { cachePath: errPath } = createTempCachePath();
    const failingFs: FsLike = {
      existsSync: (p) => fs.existsSync(p),
      readFileSync: (p, enc) => fs.readFileSync(p, enc),
      writeFileSync: (p, data, enc) => fs.writeFileSync(p, data, enc),
      mkdirSync: (p, opts) => fs.mkdirSync(p, opts),
      renameSync: () => {
        throw new Error('Simulated cache rename EPERM');
      },
      unlinkSync: (p) => fs.unlinkSync(p)
    };
    const errStore = new FxCatalogCacheStore({ cachePath: errPath, fsImpl: failingFs, processPid: 88 });
    expect(() => errStore.writeCache(SAMPLE_ITEMS, 123)).toThrow('Simulated cache rename EPERM');
    expect(fs.readdirSync(path.dirname(errPath))).toEqual([]);
  });

  it('falls back cleanly on corrupt JSON or invalid schema payloads', () => {
    const { cachePath } = createTempCachePath();
    fs.mkdirSync(path.dirname(cachePath), { recursive: true });
    const store = createFxCatalogCacheStore({ cachePath, fsImpl: fs });

    fs.writeFileSync(cachePath, '{corrupt-json', 'utf8');
    expect(store.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 0,
      invalidated: true,
      items: []
    });

    fs.writeFileSync(
      cachePath,
      JSON.stringify({ schemaVersion: 2, updatedAt: 100, invalidated: false, items: SAMPLE_ITEMS }),
      'utf8'
    );
    expect(store.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 0,
      invalidated: true,
      items: []
    });

    fs.writeFileSync(
      cachePath,
      JSON.stringify({ schemaVersion: 1, updatedAt: 100, invalidated: false, items: 'not-array' }),
      'utf8'
    );
    expect(store.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 0,
      invalidated: true,
      items: []
    });
  });

  it('invalidateCache() sets invalidated: true, updates updatedAt, and preserves cached items on disk', () => {
    const { cachePath } = createTempCachePath();
    const store = createFxCatalogCacheStore({ cachePath, fsImpl: fs });

    store.writeCache(SAMPLE_ITEMS, 1000);
    const beforeInvalidate = Date.now();
    const invalidated = store.invalidateCache();

    expect(invalidated.schemaVersion).toBe(1);
    expect(invalidated.invalidated).toBe(true);
    expect(invalidated.updatedAt).toBeGreaterThanOrEqual(beforeInvalidate);
    expect(invalidated.items).toEqual(SAMPLE_ITEMS);

    // Separate store instance reads the invalidated state from disk
    const peerStore = createFxCatalogCacheStore({ cachePath, fsImpl: fs });
    expect(peerStore.readCache()).toEqual(invalidated);
    expect(fs.readdirSync(path.dirname(cachePath))).toEqual(['fx-catalog-cache.json']);
  });

  it('falls back cleanly to localStorage and in-memory storage when fsImpl is null', () => {
    const backing = new Map<string, string>();
    const mockStorage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      }
    };

    const storageStore = createFxCatalogCacheStore({
      cachePath: '/virtual/AEProductivitySuite/fx-catalog-cache.json',
      fsImpl: null,
      storage: mockStorage
    });

    expect(storageStore.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 0,
      invalidated: true,
      items: []
    });

    storageStore.writeCache(SAMPLE_ITEMS, 5000);
    expect(backing.has(FX_CATALOG_CACHE_STORAGE_KEY)).toBe(true);
    expect(storageStore.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 5000,
      invalidated: false,
      items: SAMPLE_ITEMS
    });

    const inv = storageStore.invalidateCache();
    expect(inv.invalidated).toBe(true);
    expect(inv.items).toEqual(SAMPLE_ITEMS);
    expect(storageStore.readCache().invalidated).toBe(true);

    // Quota error on localStorage still succeeds via in-memory fallback
    const quotaStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error('QuotaExceededError');
      }
    };
    const quotaStore = createFxCatalogCacheStore({ fsImpl: null, storage: quotaStorage });
    quotaStore.writeCache(SAMPLE_ITEMS, 777);
    expect(quotaStore.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 777,
      invalidated: false,
      items: SAMPLE_ITEMS
    });

    // Pure memory fallback when both fsImpl and storage are null
    const memStore = createFxCatalogCacheStore({ fsImpl: null, storage: null });
    memStore.writeCache(SAMPLE_ITEMS, 999);
    expect(memStore.readCache()).toEqual({
      schemaVersion: 1,
      updatedAt: 999,
      invalidated: false,
      items: SAMPLE_ITEMS
    });

    expect(getSharedFxCatalogCacheStore()).toBe(getSharedFxCatalogCacheStore());
  });

  it('dispatchCepEvent dispatches via __adobe_cep__, CSInterface fallback, or custom hook', () => {
    // 1. No CEP runtime -> returns false without throwing
    setMockWindow({});
    expect(dispatchCepEvent(FX_CONSOLE_SHOW_EVENT, { ts: 1 })).toBe(false);

    // 2. Primary window.__adobe_cep__.dispatchEvent
    const cepDispatch = vi.fn<(evt: CepDispatchedEvent) => void>();
    setMockWindow({
      __adobe_cep__: {
        dispatchEvent: cepDispatch
      }
    });

    const payload: FxCatalogEventPayload = {
      action: 'update',
      updatedAt: 123456,
      items: SAMPLE_ITEMS
    };
    expect(dispatchCepEvent(FX_CONSOLE_CATALOG_EVENT, payload)).toBe(true);
    expect(cepDispatch).toHaveBeenCalledTimes(1);
    expect(cepDispatch).toHaveBeenCalledWith({
      type: FX_CONSOLE_CATALOG_EVENT,
      scope: 'APPLICATION',
      appId: '',
      extensionId: '',
      data: JSON.stringify(payload)
    });

    // 3. CSInterface + CSEvent fallback when __adobe_cep__.dispatchEvent is absent
    const csDispatch = vi.fn();
    class MockCSEvent {
      public type: string;
      public scope: string;
      public appId: string;
      public extensionId: string;
      public data = '';
      constructor(type: string, scope: string, appId: string, extensionId: string) {
        this.type = type;
        this.scope = scope;
        this.appId = appId;
        this.extensionId = extensionId;
      }
    }
    class MockCSInterface {
      public dispatchEvent = csDispatch;
    }
    setMockWindow({
      CSInterface: MockCSInterface,
      CSEvent: MockCSEvent
    });

    expect(dispatchCepEvent(FX_CONSOLE_SHOW_EVENT, { source: 'panel' })).toBe(true);
    expect(csDispatch).toHaveBeenCalledTimes(1);
    const dispatchedObj = csDispatch.mock.calls[0]?.[0] as MockCSEvent;
    expect(dispatchedObj.type).toBe(FX_CONSOLE_SHOW_EVENT);
    expect(dispatchedObj.scope).toBe('APPLICATION');
    expect(dispatchedObj.data).toBe(JSON.stringify({ source: 'panel' }));

    // 4. Custom hook
    const hookEvents: CepDispatchedEvent[] = [];
    expect(
      dispatchCepEvent(FX_CONSOLE_OPEN_EVENT, { ok: true }, (evt) => {
        hookEvents.push(evt);
      })
    ).toBe(true);
    expect(hookEvents).toEqual([
      {
        type: FX_CONSOLE_OPEN_EVENT,
        scope: 'APPLICATION',
        appId: '',
        extensionId: '',
        data: JSON.stringify({ ok: true })
      }
    ]);
  });

  it('parseCepEventData handles JSON string data, plain object data, and malformed/empty payloads safely', () => {
    const payload: FxCatalogEventPayload = {
      action: 'invalidate',
      updatedAt: 987654
    };

    expect(parseCepEventData<FxCatalogEventPayload>({ data: JSON.stringify(payload) })).toEqual(
      payload
    );
    expect(parseCepEventData<FxCatalogEventPayload>({ data: payload })).toEqual(payload);
    expect(parseCepEventData<FxCatalogEventPayload>(JSON.stringify(payload))).toEqual(payload);
    expect(parseCepEventData<FxCatalogEventPayload>(payload)).toEqual(payload);

    expect(parseCepEventData({ data: '{invalid json' })).toBeNull();
    expect(parseCepEventData({ data: '   ' })).toBeNull();
    expect(parseCepEventData({ data: undefined })).toBeNull();
    expect(parseCepEventData({ data: null })).toBeNull();
    expect(parseCepEventData(null)).toBeNull();
    expect(parseCepEventData(undefined)).toBeNull();
    expect(parseCepEventData('')).toBeNull();
  });
});
