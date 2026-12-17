import fs from 'node:fs';
import path from 'node:path';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/js/App';
import { FX_BLUR_DISMISS_DEBOUNCE_MS, FxConsoleModal } from '../src/js/components/FxConsoleModal';
import { CepMcpBridge, type WsLike } from '../src/js/lib/cepBridge';
import { createConfigStore } from '../src/js/lib/configStore';
import {
  FX_CONSOLE_CATALOG_EVENT,
  FX_CONSOLE_OPEN_EVENT,
  FX_CONSOLE_SHOW_EVENT,
  createFxCatalogCacheStore,
  type FxCatalogItem
} from '../src/js/lib/fxCatalogCache';
import { createWin32FxWindowController, type Win32ExecFileFn } from '../src/js/lib/win32FxWindow';

class TestSocket implements WsLike {
  public readyState = 0;
  public sent: string[] = [];
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  public onclose: ((event: unknown) => void) | null = null;

  public send(data: string): void {
    this.sent.push(data);
  }

  public close(): void {
    this.readyState = 3;
    this.onclose?.({});
  }

  public open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
}

function makeIsolatedStore() {
  return createConfigStore({ fsImpl: null, storage: null });
}

function makeIsolatedCache() {
  return createFxCatalogCacheStore({ fsImpl: null, storage: null });
}

function makeUnavailableWin32() {
  return createWin32FxWindowController({
    platform: 'linux',
    fsImpl: null,
    execFileImpl: null
  });
}

function makeMockWin32(handlers: {
  show?: () => Record<string, unknown>;
  hide?: () => Record<string, unknown>;
  status?: () => Record<string, unknown>;
}) {
  const calls: string[][] = [];
  const execMock: Win32ExecFileFn = (_file, args, _opts, cb) => {
    calls.push(args);
    const cmd = args[0];
    if (cmd === 'show') {
      const payload = handlers.show?.() ?? { ok: true, action: 'show', hwnd: '0x10', visible: true };
      cb(payload.ok ? null : new Error(String(payload.error ?? 'show failed')), JSON.stringify(payload), '');
      return;
    }
    if (cmd === 'hide') {
      const payload = handlers.hide?.() ?? { ok: true, action: 'hide', hwnd: '0x10', visible: false };
      cb(payload.ok ? null : new Error(String(payload.error ?? 'hide failed')), JSON.stringify(payload), '');
      return;
    }
    const payload = handlers.status?.() ?? { ok: true, action: 'status', found: true, visible: false };
    cb(null, JSON.stringify(payload), '');
  };

  return {
    calls,
    controller: createWin32FxWindowController({
      platform: 'win32',
      helperPath: 'C:\\mock\\AeFxConsoleHelper.exe',
      fsImpl: { existsSync: () => true },
      execFileImpl: execMock
    })
  };
}

const SAMPLE_CATALOG: FxCatalogItem[] = [
  { id: 'fx:ADBE Gaussian Blur 2', kind: 'effect', name: 'Gaussian Blur', category: 'Blur & Sharpen', matchName: 'ADBE Gaussian Blur 2' },
  { id: 'ffx:/presets/GlowPop.ffx', kind: 'preset', name: 'Glow Pop', category: 'AE_Suite', filePath: '/presets/GlowPop.ffx' },
  { id: 'expr:wiggle', kind: 'expression', name: 'Wiggle', category: 'Motion', expression: 'wiggle(4, 25);', targetProperty: 'ADBE Position' }
];

afterEach(() => {
  vi.useRealTimers();
  cleanup();
  document.body.innerHTML = '';
  delete (window as unknown as Record<string, unknown>).__adobe_cep__;
  window.history.replaceState({}, '', '/');
});

describe('FxConsoleModal & App Modeless/Drawer Lifecycle (jsdom)', () => {
  it('enforces #1d1d1d + dark color-scheme + scrollbars + zero px CSS and zero ScriptUI/modals across UI files', () => {
    const css = fs.readFileSync(path.resolve(process.cwd(), 'src/js/styles.css'), 'utf8');
    expect(css).toContain('#1d1d1d');
    expect(css).toContain('color-scheme: dark');
    expect(css).toContain('::-webkit-scrollbar');
    expect(css).not.toMatch(/\dpx\b/);

    for (const rel of [
      'src/js/components/FxConsoleModal.tsx',
      'src/js/components/FastLayerBar.tsx',
      'src/js/components/KeybindSettingsSection.tsx',
      'src/js/App.tsx'
    ]) {
      const src = fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8');
      expect(src).not.toMatch(/\dpx\b/);
      expect(src).not.toMatch(/Window\s*\(\s*['"]palette['"]/);
      expect(src).not.toMatch(/\bwindow\.(prompt|alert|confirm)\b/);
    }
  });

  it('supports catalog load, fuzzy search, pins/aliases, A/B snapshots + diff, .ffx sync, Refresh, apply auto-dismiss, and failed-apply retention', async () => {
    const dispatchedScripts: string[] = [];
    const dispatchedEvents: Array<{ type: string; data: string }> = [];
    let snapshotCallCount = 0;
    let shouldFailApply = false;

    (window as unknown as Record<string, unknown>).__adobe_cep__ = {
      dispatchEvent: (evt: { type: string; data: string }) => {
        dispatchedEvents.push({ type: evt.type, data: evt.data });
      }
    };

    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: (script, cb) => {
        dispatchedScripts.push(script);
        if (script === 'fxConsole_listEffectsAndPresets()') {
          cb(
            JSON.stringify({
              ok: true,
              action: 'listEffectsAndPresets',
              durationMs: 3,
              data: {
                items: SAMPLE_CATALOG,
                userPresetsDir: '/User Presets',
                presetDirs: [],
                counts: { effects: 1, presets: 1, expressions: 1 }
              },
              error: null
            })
          );
          return;
        }
        if (script === 'fxConsole_captureSnapshot()') {
          snapshotCallCount += 1;
          const snap =
            snapshotCallCount === 1
              ? {
                  compName: 'Main',
                  layerIndex: 1,
                  layerName: 'Title',
                  capturedAt: 100,
                  effects: [
                    {
                      matchName: 'ADBE Gaussian Blur 2',
                      name: 'Gaussian Blur',
                      enabled: true,
                      params: [{ index: 1, matchName: 'ADBE Gaussian Blur 2-0001', name: 'Blurriness', value: 12 }]
                    }
                  ]
                }
              : {
                  compName: 'Main',
                  layerIndex: 1,
                  layerName: 'Title',
                  capturedAt: 200,
                  effects: [
                    {
                      matchName: 'ADBE Gaussian Blur 2',
                      name: 'Gaussian Blur',
                      enabled: true,
                      params: [{ index: 1, matchName: 'ADBE Gaussian Blur 2-0001', name: 'Blurriness', value: 36 }]
                    },
                    {
                      matchName: 'ADBE Glo2',
                      name: 'Glow',
                      enabled: true,
                      params: []
                    }
                  ]
                };
          cb(JSON.stringify({ ok: true, action: 'captureFxSnapshot', durationMs: 2, data: snap, error: null }));
          return;
        }
        if (script.startsWith('fxConsole_applyItem(') && shouldFailApply) {
          cb(
            JSON.stringify({
              ok: false,
              action: 'applyFxItem',
              durationMs: 2,
              data: null,
              error: { message: 'Select at least one layer first' }
            })
          );
          return;
        }
        cb(JSON.stringify({ ok: true, action: 'fxAction', durationMs: 2, data: {}, error: null }));
      }
    });

    const store = makeIsolatedStore();
    const cache = makeIsolatedCache();
    const onClose = vi.fn();

    const { unmount } = render(
      <FxConsoleModal bridge={bridge} configStore={store} fxCatalogCache={cache} onClose={onClose} />
    );

    // Catalog loads and writes to fxCatalogCache + broadcasts update
    const listbox = screen.getByRole('listbox', { name: 'Effects and Presets' });
    await waitFor(() => {
      expect(within(listbox).getByText('Gaussian Blur')).toBeInTheDocument();
      expect(within(listbox).getByText('Glow Pop')).toBeInTheDocument();
      expect(within(listbox).getByText('Wiggle')).toBeInTheDocument();
    });
    expect(cache.readCache().items).toHaveLength(3);
    expect(cache.readCache().invalidated).toBe(false);

    // Pin Wiggle and edit its alias -> persisted in ConfigStore and sorted first
    fireEvent.click(screen.getByRole('button', { name: 'Pin Wiggle' }));
    fireEvent.click(screen.getByRole('button', { name: 'Edit alias for Wiggle' }));
    const aliasInput = screen.getByLabelText('Alias for Wiggle');
    fireEvent.change(aliasInput, { target: { value: 'wig' } });
    fireEvent.keyDown(aliasInput, { key: 'Enter' });

    await waitFor(async () => {
      const cfg = await store.readConfig();
      expect(cfg.fxConsole.pinnedIds).toEqual(['expr:wiggle']);
      expect(cfg.fxConsole.aliases).toEqual({ 'expr:wiggle': 'wig' });
    });

    // Pinned item sorted first in listbox
    const optionsAfterPin = within(listbox).getAllByRole('option');
    expect(optionsAfterPin[0]).toHaveAttribute('data-item-id', 'expr:wiggle');

    // Fuzzy search by alias ("wig")
    const searchInput = screen.getByLabelText('Search FX Console');
    fireEvent.change(searchInput, { target: { value: 'wig' } });
    expect(within(listbox).getAllByRole('option')).toHaveLength(1);
    expect(within(listbox).getByText('Wiggle')).toBeInTheDocument();

    fireEvent.change(searchInput, { target: { value: '' } });
    await waitFor(() => {
      expect(within(listbox).getAllByRole('option')).toHaveLength(3);
    });

    // A/B Snapshot capture, inline diff, and apply A/B
    fireEvent.click(screen.getByRole('button', { name: 'Capture Snapshot A' }));
    await waitFor(() => {
      expect(screen.getByTestId('fx-snapshot-diff')).toHaveTextContent('A ready (1 fx)');
    });
    fireEvent.click(screen.getByRole('button', { name: 'Capture Snapshot B' }));
    await waitFor(() => {
      const diff = screen.getByTestId('fx-snapshot-diff');
      expect(diff).toHaveTextContent('Gaussian Blur.Blurriness: 12 -> 36');
      expect(diff).toHaveTextContent('+ Glow');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Apply Snapshot A' }));
    await waitFor(() => {
      expect(dispatchedScripts.some((s) => s.startsWith('fxConsole_applySnapshot('))).toBe(true);
    });

    // Refresh button invalidates cache, broadcasts invalidate + update, and reloads catalog
    const listCallsBeforeRefresh = dispatchedScripts.filter(
      (s) => s === 'fxConsole_listEffectsAndPresets()'
    ).length;
    dispatchedEvents.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Refresh FX Catalog' }));
    await waitFor(() => {
      expect(
        dispatchedScripts.filter((s) => s === 'fxConsole_listEffectsAndPresets()').length
      ).toBe(listCallsBeforeRefresh + 1);
    });
    expect(
      dispatchedEvents.some(
        (e) => e.type === FX_CONSOLE_CATALOG_EVENT && JSON.parse(e.data).action === 'invalidate'
      )
    ).toBe(true);
    expect(
      dispatchedEvents.some(
        (e) => e.type === FX_CONSOLE_CATALOG_EVENT && JSON.parse(e.data).action === 'update'
      )
    ).toBe(true);

    // Sync .ffx button calls fxConsole_syncUserPresets() and reloads catalog
    const listCallsBeforeSync = dispatchedScripts.filter(
      (s) => s === 'fxConsole_listEffectsAndPresets()'
    ).length;
    fireEvent.click(screen.getByRole('button', { name: 'Sync User Presets' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain('fxConsole_syncUserPresets()');
      expect(
        dispatchedScripts.filter((s) => s === 'fxConsole_listEffectsAndPresets()').length
      ).toBeGreaterThan(listCallsBeforeSync);
    });

    // Failed applyItem keeps window open and shows error message; Escape closes afterwards
    const dialog = screen.getByRole('dialog', { name: 'FX Console' });
    shouldFailApply = true;
    fireEvent.keyDown(dialog, { key: 'ArrowDown' });
    fireEvent.keyDown(dialog, { key: 'ArrowDown' });
    fireEvent.keyDown(dialog, { key: 'ArrowUp' });
    expect(within(listbox).getAllByRole('option')[1]).toHaveAttribute('aria-selected', 'true');

    fireEvent.keyDown(dialog, { key: 'Enter' });
    await waitFor(() => {
      expect(screen.getByTestId('fx-console-feedback')).toHaveTextContent(
        'Select at least one layer first'
      );
    });
    expect(onClose).not.toHaveBeenCalled();

    // Escape calls onClose
    fireEvent.keyDown(dialog, { key: 'Escape' });
    expect(onClose).toHaveBeenCalledTimes(1);

    // Successful applyItem auto-dismisses by calling onClose
    shouldFailApply = false;
    fireEvent.keyDown(dialog, { key: 'Enter' });
    await waitFor(() => {
      expect(onClose).toHaveBeenCalledTimes(2);
    });

    // Remounting hydrates persisted pins & aliases and reads from valid cache without redundant JSX call
    const listCallsBeforeRemount = dispatchedScripts.filter(
      (s) => s === 'fxConsole_listEffectsAndPresets()'
    ).length;
    unmount();
    render(
      <FxConsoleModal bridge={bridge} configStore={store} fxCatalogCache={cache} onClose={onClose} />
    );
    await waitFor(() => {
      const opts = within(screen.getByRole('listbox', { name: 'Effects and Presets' })).getAllByRole(
        'option'
      );
      expect(opts[0]).toHaveAttribute('data-item-id', 'expr:wiggle');
      expect(within(opts[0]).getByText('wig')).toBeInTheDocument();
    });
    expect(dispatchedScripts.filter((s) => s === 'fxConsole_listEffectsAndPresets()').length).toBe(
      listCallsBeforeRemount
    );
  });

  it('debounces modeless window blur at 100ms, cancels on focus, and suppresses during isBusyRef or isEditingAlias', async () => {
    expect(FX_BLUR_DISMISS_DEBOUNCE_MS).toBe(100);
    vi.useFakeTimers();

    const store = makeIsolatedStore();
    const cache = makeIsolatedCache();
    cache.writeCache(SAMPLE_CATALOG, 1000);

    let pendingApplyCb: ((raw: string) => void) | null = null;
    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: (script, cb) => {
        if (script.startsWith('fxConsole_applyItem(')) {
          pendingApplyCb = cb;
          return;
        }
        cb(JSON.stringify({ ok: true, action: 'mock', durationMs: 1, data: {}, error: null }));
      }
    });

    const onClose = vi.fn();
    render(
      <FxConsoleModal
        mode="modeless"
        bridge={bridge}
        configStore={store}
        fxCatalogCache={cache}
        onClose={onClose}
      />
    );

    // Wait for async readConfig() hydration microtask
    await act(async () => {
      await Promise.resolve();
    });

    // 1. Blur then focus within 60ms -> cancels auto-dismiss
    act(() => {
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(60);
      window.dispatchEvent(new Event('focus'));
      vi.advanceTimersByTime(120);
    });
    expect(onClose).not.toHaveBeenCalled();

    // 2. Blur suppressed while editing alias
    fireEvent.click(screen.getByRole('button', { name: 'Edit alias for Gaussian Blur' }));
    act(() => {
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(200);
    });
    expect(onClose).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Cancel alias edit' }));

    // 3. Blur suppressed while isBusyRef is true (pending applyItem)
    fireEvent.click(screen.getByRole('button', { name: 'Apply Gaussian Blur' }));
    expect(pendingApplyCb).not.toBeNull();
    act(() => {
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(200);
    });
    expect(onClose).not.toHaveBeenCalled();

    // Resolving apply with ok: false leaves window open without a stale blur dismiss
    await act(async () => {
      pendingApplyCb!(
        JSON.stringify({
          ok: false,
          action: 'applyFxItem',
          durationMs: 2,
          data: null,
          error: { message: 'Apply failed' }
        })
      );
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(onClose).not.toHaveBeenCalled();

    // 4. Normal idle blur fires onClose after 100ms (not at 99ms)
    act(() => {
      window.dispatchEvent(new Event('blur'));
      vi.advanceTimersByTime(99);
    });
    expect(onClose).not.toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('App panel mode warms catalog on startup and opens FX-Console via Win32, CEP requestOpenExtension, or drawer fallback', async () => {
    // 1. Browser fallback (no Win32, no requestOpenExtension) opens in-panel drawer via Keybind Settings -> Launch FX-Console
    const evalScripts: string[] = [];
    const bridgeFallback = new CepMcpBridge({
      autoSyncOnConnect: false,
      wsFactory: () => new TestSocket(),
      evalScriptImpl: (script, cb) => {
        evalScripts.push(script);
        if (script === 'fxConsole_syncUserPresets()') {
          cb(
            JSON.stringify({
              ok: true,
              action: 'syncUserPresets',
              durationMs: 1,
              data: { synced: ['NewPreset.ffx'], skipped: false },
              error: null
            })
          );
          return;
        }
        cb(
          JSON.stringify({
            ok: true,
            action: 'listEffectsAndPresets',
            durationMs: 1,
            data: { items: SAMPLE_CATALOG },
            error: null
          })
        );
      }
    });
    const connectSpy = vi.spyOn(bridgeFallback, 'connect');
    const drawerCache = makeIsolatedCache();
    drawerCache.writeCache([SAMPLE_CATALOG[0]], 100);

    const { unmount } = render(
      <App
        bridge={bridgeFallback}
        configStore={makeIsolatedStore()}
        fxCatalogCache={drawerCache}
        win32Controller={makeUnavailableWin32()}
      />
    );
    expect(connectSpy).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(evalScripts).toContain('fxConsole_syncUserPresets()');
      // Because synced.length > 0 invalidated stale cache, startup warmed fresh catalog
      expect(evalScripts).toContain('fxConsole_listEffectsAndPresets()');
    });
    expect(drawerCache.readCache().items).toHaveLength(3);

    expect(screen.queryByRole('dialog', { name: 'FX Console' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Keybind Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Launch FX-Console' }));
    expect(await screen.findByRole('dialog', { name: 'FX Console' })).toHaveAttribute(
      'data-mode',
      'drawer'
    );

    unmount();

    // 2. Pure CEP fallback (requestOpenExtension + CSXSEvent) when Win32 unavailable
    const requestOpenExtension = vi.fn();
    const dispatchedEvents: Array<{ type: string; data: string }> = [];
    const listeners: Record<string, Array<(e: unknown) => void>> = {};
    (window as unknown as Record<string, unknown>).__adobe_cep__ = {
      requestOpenExtension,
      dispatchEvent: (evt: { type: string; data: string }) => {
        dispatchedEvents.push({ type: evt.type, data: evt.data });
      },
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        (listeners[type] ??= []).push(fn);
      },
      removeEventListener: (type: string, fn: (e: unknown) => void) => {
        listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
      }
    };

    const bridgeCep = new CepMcpBridge({
      autoSyncOnConnect: false,
      wsFactory: () => new TestSocket(),
      evalScriptImpl: (_s, cb) =>
        cb(JSON.stringify({ ok: true, action: 'mock', durationMs: 1, data: { items: SAMPLE_CATALOG }, error: null }))
    });
    const cepCache = makeIsolatedCache();
    cepCache.writeCache(SAMPLE_CATALOG, 200);

    const cepRender = render(
      <App
        bridge={bridgeCep}
        configStore={makeIsolatedStore()}
        fxCatalogCache={cepCache}
        win32Controller={makeUnavailableWin32()}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keybind Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Launch FX-Console' }));
    await waitFor(() => {
      expect(requestOpenExtension).toHaveBeenCalledWith('com.ae.productivity.suite.fxconsole', '');
    });
    expect(dispatchedEvents.some((e) => e.type === FX_CONSOLE_SHOW_EVENT)).toBe(true);
    expect(
      dispatchedEvents.some(
        (e) => e.type === FX_CONSOLE_CATALOG_EVENT && JSON.parse(e.data).action === 'update'
      )
    ).toBe(true);

    // Hotkey CSXSEvent triggers requestOpenExtension as well
    act(() => {
      for (const fn of listeners[FX_CONSOLE_OPEN_EVENT] ?? []) {
        fn({});
      }
    });
    await waitFor(() => {
      expect(requestOpenExtension).toHaveBeenCalledTimes(2);
    });

    cepRender.unmount();
    expect(listeners[FX_CONSOLE_OPEN_EVENT]).toHaveLength(0);

    // 3. Win32 helper available: showAtCursor ok -> dispatches SHOW event without requestOpenExtension;
    //    showAtCursor ok: false -> falls back to requestOpenExtension
    requestOpenExtension.mockClear();
    dispatchedEvents.length = 0;
    let win32ShowOk = true;
    const mockWin32 = makeMockWin32({
      show: () =>
        win32ShowOk
          ? { ok: true, action: 'show', hwnd: '0x22', visible: true }
          : { ok: false, action: 'show', error: 'Window not found' }
    });

    const win32Render = render(
      <App
        bridge={bridgeCep}
        configStore={makeIsolatedStore()}
        fxCatalogCache={cepCache}
        win32Controller={mockWin32.controller}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Keybind Settings' }));
    fireEvent.click(screen.getByRole('button', { name: 'Launch FX-Console' }));
    await waitFor(() => {
      expect(mockWin32.calls).toContainEqual(['show', '--title', 'FX-Console']);
    });
    expect(requestOpenExtension).not.toHaveBeenCalled();
    expect(dispatchedEvents.some((e) => e.type === FX_CONSOLE_SHOW_EVENT)).toBe(true);

    win32ShowOk = false;
    fireEvent.click(screen.getByRole('button', { name: 'Launch FX-Console' }));
    await waitFor(() => {
      expect(requestOpenExtension).toHaveBeenCalledTimes(1);
    });

    win32Render.unmount();
  });

  it('App modeless mode sets window title, supports pre-warmed SW_HIDE/SW_SHOW + focus/open re-open cycles, and pure CEP close fallback', async () => {
    const rootEl = document.createElement('div');
    rootEl.id = 'root';
    rootEl.dataset.view = 'fx-console';
    document.body.appendChild(rootEl);

    // 1. Pure CEP fallback (win32 unavailable, invokeSync absent -> uses setWindowTitle & closeExtension)
    const setWindowTitle = vi.fn();
    const closeExtension = vi.fn();
    (window as unknown as Record<string, unknown>).__adobe_cep__ = {
      setWindowTitle,
      closeExtension
    };

    const bridgeFallback = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: (_s, cb) =>
        cb(JSON.stringify({ ok: true, action: 'listEffectsAndPresets', durationMs: 1, data: { items: [] }, error: null }))
    });
    const connectSpy = vi.spyOn(bridgeFallback, 'connect');

    const fallbackRender = render(
      <App
        bridge={bridgeFallback}
        configStore={makeIsolatedStore()}
        fxCatalogCache={makeIsolatedCache()}
        win32Controller={makeUnavailableWin32()}
      />,
      { container: rootEl }
    );

    expect(connectSpy).not.toHaveBeenCalled();
    expect(setWindowTitle).toHaveBeenCalledWith('FX-Console');
    expect(screen.queryByRole('tablist', { name: 'Workspaces' })).toBeNull();

    const fallbackDialog = await screen.findByRole('dialog', { name: 'FX Console' });
    expect(fallbackDialog).toHaveAttribute('data-mode', 'modeless');

    fireEvent.keyDown(fallbackDialog, { key: 'Escape' });
    await waitFor(() => {
      expect(closeExtension).toHaveBeenCalledTimes(1);
    });
    fallbackRender.unmount();
    rootEl.remove();

    const rootEl2 = document.createElement('div');
    rootEl2.id = 'root';
    rootEl2.dataset.view = 'fx-console';
    document.body.appendChild(rootEl2);

    // 2. Pre-warmed Win32 SW_HIDE / SW_SHOW & repeated re-open lifecycle (3 cycles)
    const invokeSync = vi.fn();
    const closeExtensionWin32 = vi.fn();
    const listeners: Record<string, Array<(e: unknown) => void>> = {};
    (window as unknown as Record<string, unknown>).__adobe_cep__ = {
      invokeSync,
      closeExtension: closeExtensionWin32,
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        (listeners[type] ??= []).push(fn);
      },
      removeEventListener: (type: string, fn: (e: unknown) => void) => {
        listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
      }
    };

    const mockWin32 = makeMockWin32({});
    const store = makeIsolatedStore();
    const cache = makeIsolatedCache();
    let listCalls = 0;

    const bridgeModeless = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: (script, cb) => {
        if (script === 'fxConsole_listEffectsAndPresets()') {
          listCalls += 1;
        }
        cb(
          JSON.stringify({
            ok: true,
            action: 'fxAction',
            durationMs: 1,
            data: { items: SAMPLE_CATALOG },
            error: null
          })
        );
      }
    });

    render(
      <App
        bridge={bridgeModeless}
        configStore={store}
        fxCatalogCache={cache}
        win32Controller={mockWin32.controller}
      />,
      { container: rootEl2 }
    );

    expect(invokeSync).toHaveBeenCalledWith('setWindowTitle', 'FX-Console');
    await waitFor(() => {
      expect(mockWin32.calls).toContainEqual(['show', '--title', 'FX-Console']);
    });

    const listbox = screen.getByRole('listbox', { name: 'Effects and Presets' });
    await waitFor(() => {
      expect(within(listbox).getAllByRole('option')).toHaveLength(3);
    });
    expect(listCalls).toBe(1);

    // Cycle 1: type query, move selection, dismiss via Escape -> SW_HIDE (not closeExtension)
    const searchInput = screen.getByLabelText('Search FX Console') as HTMLInputElement;
    fireEvent.change(searchInput, { target: { value: 'glow' } });
    expect(within(listbox).getAllByRole('option')).toHaveLength(1);

    const dialog = screen.getByRole('dialog', { name: 'FX Console' });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(mockWin32.calls).toContainEqual(['hide', '--title', 'FX-Console']);
    });
    expect(closeExtensionWin32).not.toHaveBeenCalled();

    // Update configStore externally while hidden -> re-open via FX_CONSOLE_SHOW_EVENT refreshes pins & resets query
    await store.updateConfig(() => ({
      fxConsole: { pinnedIds: ['fx:ADBE Gaussian Blur 2'], aliases: { 'fx:ADBE Gaussian Blur 2': 'gb' } }
    }));

    act(() => {
      for (const fn of listeners[FX_CONSOLE_SHOW_EVENT] ?? []) {
        fn({ data: JSON.stringify({ source: 'panel' }) });
      }
    });

    await waitFor(() => {
      expect(searchInput.value).toBe('');
      expect(within(listbox).getAllByRole('option')[0]).toHaveAttribute(
        'data-item-id',
        'fx:ADBE Gaussian Blur 2'
      );
      expect(within(listbox).getByText('gb')).toBeInTheDocument();
    });
    expect(document.activeElement).toBe(searchInput);
    // Cache was valid so no redundant fxConsole_listEffectsAndPresets() call occurred
    expect(listCalls).toBe(1);

    // Cycle 2: apply item succeeds -> SW_HIDE; re-open via window focus while dismissed
    fireEvent.keyDown(dialog, { key: 'Enter' });
    await waitFor(() => {
      expect(mockWin32.calls.filter((c) => c[0] === 'hide')).toHaveLength(2);
    });

    // Invalidate cache while dismissed -> focus re-open triggers reload
    cache.invalidateCache();
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    await waitFor(() => {
      expect(listCalls).toBe(2);
    });
    expect(document.activeElement).toBe(searchInput);

    // Cycle 3: dismiss, then trigger FX_CONSOLE_OPEN_EVENT with closed Main Panel (50ms fallback)
    fireEvent.change(searchInput, { target: { value: 'wig' } });
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => {
      expect(mockWin32.calls.filter((c) => c[0] === 'hide')).toHaveLength(3);
    });

    const showCountBeforeFallback = mockWin32.calls.filter((c) => c[0] === 'show').length;
    act(() => {
      for (const fn of listeners[FX_CONSOLE_OPEN_EVENT] ?? []) {
        fn({ data: '{}' });
      }
    });

    await waitFor(() => {
      expect(mockWin32.calls.filter((c) => c[0] === 'show').length).toBe(showCountBeforeFallback + 1);
      expect(searchInput.value).toBe('');
    });
    expect(closeExtensionWin32).not.toHaveBeenCalled();
  });

  it('ignores self-echoed APPLICATION CSXSEvent invalidations while busy so Refresh runs once and failed Sync .ffx preserves error feedback', async () => {
    const listeners: Record<string, Array<(e: unknown) => void>> = {};
    (window as unknown as Record<string, unknown>).__adobe_cep__ = {
      dispatchEvent: (evt: { type: string; scope?: string; data: string }) => {
        if (evt.scope === 'APPLICATION') {
          for (const fn of listeners[evt.type] ?? []) {
            fn({ type: evt.type, data: evt.data });
          }
        }
      },
      addEventListener: (type: string, fn: (e: unknown) => void) => {
        (listeners[type] ??= []).push(fn);
      },
      removeEventListener: (type: string, fn: (e: unknown) => void) => {
        listeners[type] = (listeners[type] ?? []).filter((f) => f !== fn);
      }
    };

    let listCalls = 0;
    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: (script, cb) => {
        if (script === 'fxConsole_listEffectsAndPresets()') {
          listCalls += 1;
          cb(
            JSON.stringify({
              ok: true,
              action: 'listEffectsAndPresets',
              durationMs: 2,
              data: { items: SAMPLE_CATALOG },
              error: null
            })
          );
          return;
        }
        if (script === 'fxConsole_syncUserPresets()') {
          cb(
            JSON.stringify({
              ok: false,
              action: 'syncUserPresets',
              durationMs: 2,
              data: null,
              error: { message: 'Preset directory read-only' }
            })
          );
          return;
        }
        cb(JSON.stringify({ ok: true, action: 'mock', durationMs: 1, data: {}, error: null }));
      }
    });

    const store = makeIsolatedStore();
    const cache = makeIsolatedCache();
    render(
      <FxConsoleModal
        mode="modeless"
        bridge={bridge}
        configStore={store}
        fxCatalogCache={cache}
        onClose={vi.fn()}
      />
    );

    const listbox = screen.getByRole('listbox', { name: 'Effects and Presets' });
    await waitFor(() => {
      expect(within(listbox).getAllByRole('option')).toHaveLength(3);
    });
    expect(listCalls).toBe(1);

    // 1. Refresh dispatches APPLICATION-scoped invalidate (which echoes back to this listener),
    //    yet fxConsole_listEffectsAndPresets() must execute only once for the refresh.
    fireEvent.click(screen.getByRole('button', { name: 'Refresh FX Catalog' }));
    await waitFor(() => {
      expect(listCalls).toBe(2);
    });
    // Allow any stray queued microtasks to settle and confirm no duplicate reload fired.
    await act(async () => {
      await Promise.resolve();
    });
    expect(listCalls).toBe(2);

    // 2. Failed Sync .ffx preserves error feedback and triggers zero catalog reloads.
    fireEvent.click(screen.getByRole('button', { name: 'Sync User Presets' }));
    await waitFor(() => {
      const fb = screen.getByTestId('fx-console-feedback');
      expect(fb).toHaveTextContent('Preset directory read-only');
      expect(fb).toHaveClass('ae-feedback-err');
    });
    await act(async () => {
      await Promise.resolve();
    });
    expect(listCalls).toBe(2);
    expect(screen.getByTestId('fx-console-feedback')).toHaveTextContent('Preset directory read-only');
  });
});
