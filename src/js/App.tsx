import { type ReactElement, useCallback, useEffect, useRef, useState } from 'react';
import { cepBridge, type CepMcpBridge } from './lib/cepBridge';
import { type ConfigStore, getSharedConfigStore } from './lib/configStore';
import {
  FX_CONSOLE_CATALOG_EVENT,
  FX_CONSOLE_OPEN_EVENT,
  FX_CONSOLE_SHOW_EVENT,
  type FxCatalogCacheStore,
  type FxCatalogItem,
  dispatchCepEvent,
  getSharedFxCatalogCacheStore
} from './lib/fxCatalogCache';
import {
  FX_CONSOLE_WINDOW_TITLE,
  type Win32FxWindowController,
  getSharedWin32FxWindowController
} from './lib/win32FxWindow';
import { FastLayerBar } from './components/FastLayerBar';
import { FxConsoleModal } from './components/FxConsoleModal';

export interface AppProps {
  bridge?: CepMcpBridge;
  configStore?: ConfigStore;
  fxCatalogCache?: FxCatalogCacheStore;
  win32Controller?: Win32FxWindowController;
}

interface AdobeCepExtended {
  requestOpenExtension?: (extensionId: string, params: string) => void;
  closeExtension?: () => void;
  invokeSync?: (method: string, payload?: unknown) => unknown;
  setWindowTitle?: (title: string) => void;
  addEventListener?: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener?: (type: string, listener: (event: unknown) => void) => void;
}

const FX_CONSOLE_EXTENSION_ID = 'com.ae.productivity.suite.fxconsole';
const OPEN_FALLBACK_DELAY_MS = 50;

function getAdobeCep(): AdobeCepExtended | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return window.__adobe_cep__ as unknown as AdobeCepExtended | undefined;
}

function setModelessWindowTitle(title: string): void {
  const cep = getAdobeCep();
  try {
    if (cep && typeof cep.invokeSync === 'function') {
      cep.invokeSync('setWindowTitle', title);
      return;
    }
  } catch {
    // Fall through to setWindowTitle / CSInterface fallback.
  }

  try {
    if (cep && typeof cep.setWindowTitle === 'function') {
      cep.setWindowTitle(title);
      return;
    }
  } catch {
    // Fall through to CSInterface fallback.
  }

  if (typeof window !== 'undefined' && typeof window.CSInterface === 'function') {
    try {
      const cs = new window.CSInterface() as unknown as {
        setWindowTitle?: (nextTitle: string) => void;
      };
      cs.setWindowTitle?.(title);
    } catch {
      // Ignore if CSInterface throws in mock environments.
    }
  }
}

function isFxConsoleView(): boolean {
  if (typeof document !== 'undefined') {
    const rootView = document.getElementById('root')?.dataset.view;
    if (rootView === 'fx-console') {
      return true;
    }
  }
  if (typeof window !== 'undefined') {
    if (window.location.search.includes('view=fx-console') || window.location.hash === '#fx-console') {
      return true;
    }
  }
  return false;
}

function extractCatalogItems(data: unknown): FxCatalogItem[] {
  if (Array.isArray(data)) {
    return data as FxCatalogItem[];
  }
  if (typeof data === 'object' && data !== null && Array.isArray((data as { items?: unknown }).items)) {
    return (data as { items: FxCatalogItem[] }).items;
  }
  return [];
}

export function App({
  bridge = cepBridge,
  configStore,
  fxCatalogCache,
  win32Controller
}: AppProps): ReactElement {
  const resolvedStore = configStore ?? getSharedConfigStore();
  const resolvedCache = fxCatalogCache ?? getSharedFxCatalogCacheStore();
  const resolvedWin32 = win32Controller ?? getSharedWin32FxWindowController();
  const isModelessFxConsole = isFxConsoleView();

  const [fxDrawerOpen, setFxDrawerOpen] = useState<boolean>(false);
  const [openSignal, setOpenSignal] = useState<number>(0);
  const isDismissedRef = useRef<boolean>(false);
  const openFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearOpenFallbackTimer = useCallback((): void => {
    if (openFallbackTimerRef.current !== null) {
      clearTimeout(openFallbackTimerRef.current);
      openFallbackTimerRef.current = null;
    }
  }, []);

  const openOrToggleFxConsole = useCallback(
    async (forceOpen: boolean): Promise<void> => {
      const cached = resolvedCache.readCache();
      if (!cached.invalidated && cached.items.length > 0) {
        dispatchCepEvent(FX_CONSOLE_CATALOG_EVENT, {
          action: 'update',
          updatedAt: cached.updatedAt,
          items: cached.items
        });
      }

      const cep = getAdobeCep();

      if (resolvedWin32.isAvailable()) {
        const res = await resolvedWin32.showAtCursor();
        if (res.ok) {
          dispatchCepEvent(FX_CONSOLE_SHOW_EVENT, { source: 'panel', at: Date.now() });
          return;
        }
        if (cep && typeof cep.requestOpenExtension === 'function') {
          cep.requestOpenExtension(FX_CONSOLE_EXTENSION_ID, '');
          dispatchCepEvent(FX_CONSOLE_SHOW_EVENT, { source: 'panel', at: Date.now() });
          return;
        }
      } else if (cep && typeof cep.requestOpenExtension === 'function') {
        cep.requestOpenExtension(FX_CONSOLE_EXTENSION_ID, '');
        dispatchCepEvent(FX_CONSOLE_SHOW_EVENT, { source: 'panel', at: Date.now() });
        return;
      }

      setFxDrawerOpen((prev) => (forceOpen ? true : !prev));
    },
    [resolvedCache, resolvedWin32]
  );

  const handleCloseModeless = useCallback(async (): Promise<void> => {
    // Mark dismissed synchronously so an OS focus event during async hide() never races.
    isDismissedRef.current = true;
    clearOpenFallbackTimer();

    const cep = getAdobeCep();
    if (resolvedWin32.isAvailable()) {
      const res = await resolvedWin32.hide();
      if (!res.ok) {
        cep?.closeExtension?.();
      }
      return;
    }
    cep?.closeExtension?.();
  }, [clearOpenFallbackTimer, resolvedWin32]);

  useEffect(() => {
    if (isModelessFxConsole) {
      // Modeless FX-Console shares the host JSX engine via evalScript but skips
      // WebSocket connect() so it never competes with the main panel's activeClient slot.
      setModelessWindowTitle(FX_CONSOLE_WINDOW_TITLE);
      if (resolvedWin32.isAvailable()) {
        void resolvedWin32.showAtCursor();
      }

      const cep = getAdobeCep();
      const handleShowEvent = (): void => {
        clearOpenFallbackTimer();
        isDismissedRef.current = false;
        setOpenSignal((prev) => prev + 1);
      };

      const handleOpenEvent = (): void => {
        if (!isDismissedRef.current) {
          return;
        }
        clearOpenFallbackTimer();
        openFallbackTimerRef.current = setTimeout(() => {
          openFallbackTimerRef.current = null;
          if (!isDismissedRef.current) {
            return;
          }
          void (async () => {
            if (resolvedWin32.isAvailable()) {
              await resolvedWin32.showAtCursor();
            }
            isDismissedRef.current = false;
            setOpenSignal((prev) => prev + 1);
          })();
        }, OPEN_FALLBACK_DELAY_MS);
      };

      cep?.addEventListener?.(FX_CONSOLE_SHOW_EVENT, handleShowEvent);
      cep?.addEventListener?.(FX_CONSOLE_OPEN_EVENT, handleOpenEvent);

      return () => {
        cep?.removeEventListener?.(FX_CONSOLE_SHOW_EVENT, handleShowEvent);
        cep?.removeEventListener?.(FX_CONSOLE_OPEN_EVENT, handleOpenEvent);
        clearOpenFallbackTimer();
      };
    }

    let cancelled = false;
    bridge.connect();

    const warmStartup = async (): Promise<void> => {
      const syncResult = await bridge.evalJsxQuiet<{ synced?: unknown[] }>(
        'fxConsole_syncUserPresets()'
      );
      if (cancelled) {
        return;
      }
      if (
        syncResult?.ok &&
        syncResult.data &&
        Array.isArray(syncResult.data.synced) &&
        syncResult.data.synced.length > 0
      ) {
        resolvedCache.invalidateCache();
      }

      const cached = resolvedCache.readCache();
      if (cached.invalidated || cached.items.length === 0) {
        const listResult = await bridge.evalJsxQuiet<unknown>('fxConsole_listEffectsAndPresets()');
        if (cancelled || !listResult?.ok || !listResult.data) {
          return;
        }
        const items = extractCatalogItems(listResult.data);
        const written = resolvedCache.writeCache(items);
        dispatchCepEvent(FX_CONSOLE_CATALOG_EVENT, {
          action: 'update',
          updatedAt: written.updatedAt,
          items: written.items
        });
      }
    };

    void warmStartup();

    const cep = getAdobeCep();
    const handleOpenEvent = (): void => {
      void openOrToggleFxConsole(true);
    };
    cep?.addEventListener?.(FX_CONSOLE_OPEN_EVENT, handleOpenEvent);

    return () => {
      cancelled = true;
      cep?.removeEventListener?.(FX_CONSOLE_OPEN_EVENT, handleOpenEvent);
      bridge.disconnect();
    };
  }, [
    bridge,
    clearOpenFallbackTimer,
    isModelessFxConsole,
    openOrToggleFxConsole,
    resolvedCache,
    resolvedWin32
  ]);

  if (isModelessFxConsole) {
    return (
      <main className="ae-app ae-app-modeless">
        <FxConsoleModal
          mode="modeless"
          bridge={bridge}
          configStore={resolvedStore}
          fxCatalogCache={resolvedCache}
          openSignal={openSignal}
          isDismissedRef={isDismissedRef}
          onClose={() => {
            void handleCloseModeless();
          }}
        />
      </main>
    );
  }

  return (
    <main className="ae-app">
      <FastLayerBar
        bridge={bridge}
        configStore={resolvedStore}
        onOpenFxConsole={() => {
          void openOrToggleFxConsole(false);
        }}
      />
      {fxDrawerOpen && (
        <FxConsoleModal
          mode="drawer"
          bridge={bridge}
          configStore={resolvedStore}
          fxCatalogCache={resolvedCache}
          onClose={() => setFxDrawerOpen(false)}
        />
      )}
    </main>
  );
}

export default App;
