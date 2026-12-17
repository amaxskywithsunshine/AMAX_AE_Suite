import {
  type KeyboardEvent,
  type MutableRefObject,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import { cepBridge, type CepMcpBridge, type EvalResult } from '../lib/cepBridge';
import { type ConfigStore, getSharedConfigStore } from '../lib/configStore';
import {
  FX_CONSOLE_CATALOG_EVENT,
  type FxCatalogCacheStore,
  type FxCatalogEventPayload,
  type FxCatalogItem,
  type FxCatalogItemKind,
  dispatchCepEvent,
  getSharedFxCatalogCacheStore,
  parseCepEventData
} from '../lib/fxCatalogCache';

export type { FxCatalogItem, FxCatalogItemKind };

export const FX_BLUR_DISMISS_DEBOUNCE_MS = 100;

export interface FxSnapshotParam {
  index?: number;
  name: string;
  matchName?: string;
  value: unknown;
}

export interface FxSnapshotEffect {
  name: string;
  matchName: string;
  enabled?: boolean;
  properties?: FxSnapshotParam[];
  params?: FxSnapshotParam[];
}

export interface FxSnapshot {
  layerName?: string;
  layerIndex?: number;
  compName?: string;
  capturedAt?: number | string;
  effects: FxSnapshotEffect[];
}

export interface SnapshotDiffEntry {
  key: string;
  kind: 'added' | 'removed' | 'changed';
  summary: string;
}

export interface FxConsoleModalProps {
  bridge?: CepMcpBridge;
  configStore?: ConfigStore;
  fxCatalogCache?: FxCatalogCacheStore;
  mode?: 'drawer' | 'modeless';
  openSignal?: number;
  isDismissedRef?: MutableRefObject<boolean>;
  onClose: () => void;
}

interface CatalogFeedback {
  ok: boolean;
  message: string;
}

interface AdobeCepListenerLike {
  addEventListener?: (type: string, listener: (event: unknown) => void) => void;
  removeEventListener?: (type: string, listener: (event: unknown) => void) => void;
}

function getAdobeCepListeners(): AdobeCepListenerLike | undefined {
  if (typeof window === 'undefined') {
    return undefined;
  }
  return window.__adobe_cep__ as unknown as AdobeCepListenerLike | undefined;
}

function scoreTarget(queryLower: string, target: string): number {
  const targetLower = target.toLowerCase();
  if (!targetLower) {
    return 0;
  }
  if (targetLower === queryLower) {
    return 1000;
  }
  if (targetLower.startsWith(queryLower)) {
    return 800 - (targetLower.length - queryLower.length) * 0.1;
  }
  const substrIndex = targetLower.indexOf(queryLower);
  if (substrIndex >= 0) {
    return 600 - substrIndex * 2 - (targetLower.length - queryLower.length) * 0.1;
  }

  let qi = 0;
  let score = 0;
  let consecutive = 0;
  for (let ti = 0; ti < targetLower.length && qi < queryLower.length; ti += 1) {
    if (targetLower[ti] === queryLower[qi]) {
      const prevChar = ti > 0 ? targetLower[ti - 1] : '';
      const isBoundary =
        ti === 0 || prevChar === ' ' || prevChar === '_' || prevChar === '-' || prevChar === '/';
      consecutive += 1;
      score += 10 + consecutive * 6 + (isBoundary ? 15 : 0);
      qi += 1;
    } else {
      consecutive = 0;
    }
  }

  if (qi < queryLower.length) {
    return 0;
  }
  return Math.max(1, score - (targetLower.length - queryLower.length) * 0.1);
}

/**
 * Computes a case-insensitive fuzzy match score across an item's display name and optional user alias.
 * Returns `1` for an empty query, `> 0` for matches, and `0` when the query does not match.
 */
export function fuzzyScore(query: string, text: string, alias?: string): number {
  const q = query.trim().toLowerCase();
  if (q.length === 0) {
    return 1;
  }
  const nameScore = scoreTarget(q, text);
  const aliasTrimmed = alias ? alias.trim() : '';
  const aliasScore = aliasTrimmed.length > 0 ? scoreTarget(q, aliasTrimmed) * 1.15 : 0;
  return Math.max(nameScore, aliasScore);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizeCatalogPayload(data: unknown): FxCatalogItem[] {
  let rawList: unknown[] = [];
  if (Array.isArray(data)) {
    rawList = data;
  } else if (isRecord(data) && Array.isArray(data.items)) {
    rawList = data.items;
  }

  const items: FxCatalogItem[] = [];
  for (const entry of rawList) {
    if (!isRecord(entry)) {
      continue;
    }
    const id = typeof entry.id === 'string' ? entry.id : '';
    const name = typeof entry.name === 'string' ? entry.name : '';
    const kind =
      entry.kind === 'effect' || entry.kind === 'preset' || entry.kind === 'expression'
        ? entry.kind
        : 'effect';
    if (!id || !name) {
      continue;
    }
    items.push({
      id,
      kind,
      name,
      category: typeof entry.category === 'string' ? entry.category : undefined,
      matchName: typeof entry.matchName === 'string' ? entry.matchName : undefined,
      filePath: typeof entry.filePath === 'string' ? entry.filePath : undefined,
      expression: typeof entry.expression === 'string' ? entry.expression : undefined,
      targetProperty: typeof entry.targetProperty === 'string' ? entry.targetProperty : undefined
    });
  }
  return items;
}

function normalizeSnapshotPayload(data: unknown): FxSnapshot | null {
  if (!isRecord(data)) {
    return null;
  }
  const source = isRecord(data.snapshot) ? data.snapshot : data;
  if (!Array.isArray(source.effects)) {
    return null;
  }

  const effects: FxSnapshotEffect[] = [];
  for (const eff of source.effects) {
    if (!isRecord(eff)) {
      continue;
    }
    const matchName = typeof eff.matchName === 'string' ? eff.matchName : '';
    const name = typeof eff.name === 'string' ? eff.name : matchName;
    if (!matchName && !name) {
      continue;
    }
    const rawParams = Array.isArray(eff.properties)
      ? eff.properties
      : Array.isArray(eff.params)
        ? eff.params
        : [];
    const params: FxSnapshotParam[] = [];
    for (const p of rawParams) {
      if (!isRecord(p)) {
        continue;
      }
      const pName = typeof p.name === 'string' ? p.name : typeof p.matchName === 'string' ? p.matchName : '';
      if (!pName) {
        continue;
      }
      params.push({
        ...(typeof p.index === 'number' ? { index: p.index } : {}),
        name: pName,
        matchName: typeof p.matchName === 'string' ? p.matchName : '',
        value: p.value
      });
    }
    effects.push({
      name,
      matchName: matchName || name,
      enabled: typeof eff.enabled === 'boolean' ? eff.enabled : true,
      params
    });
  }

  return {
    layerName: typeof source.layerName === 'string' ? source.layerName : undefined,
    layerIndex: typeof source.layerIndex === 'number' ? source.layerIndex : undefined,
    compName: typeof source.compName === 'string' ? source.compName : undefined,
    capturedAt:
      typeof source.capturedAt === 'number' || typeof source.capturedAt === 'string'
        ? source.capturedAt
        : undefined,
    effects
  };
}

function formatParamValue(val: unknown): string {
  if (Array.isArray(val)) {
    return `[${val.map((v) => (typeof v === 'number' ? Number(v.toFixed(2)) : String(v))).join(', ')}]`;
  }
  if (typeof val === 'number') {
    return String(Number(val.toFixed(2)));
  }
  if (val === undefined) {
    return 'undefined';
  }
  return JSON.stringify(val) ?? String(val);
}

function extractEffectParams(effect: FxSnapshotEffect): FxSnapshotParam[] {
  return effect.properties ?? effect.params ?? [];
}

/**
 * Computes human-readable effect and parameter differences between Snapshot A and Snapshot B.
 */
export function computeSnapshotDiff(a: FxSnapshot, b: FxSnapshot): SnapshotDiffEntry[] {
  const diffs: SnapshotDiffEntry[] = [];
  const maxLen = Math.max(a.effects.length, b.effects.length);

  for (let i = 0; i < maxLen; i += 1) {
    const effA = a.effects[i];
    const effB = b.effects[i];
    if (!effA && effB) {
      diffs.push({
        key: `add-${i}-${effB.matchName}`,
        kind: 'added',
        summary: `+ ${effB.name || effB.matchName}`
      });
      continue;
    }
    if (effA && !effB) {
      diffs.push({
        key: `rem-${i}-${effA.matchName}`,
        kind: 'removed',
        summary: `- ${effA.name || effA.matchName}`
      });
      continue;
    }
    if (!effA || !effB) {
      continue;
    }

    if (effA.matchName !== effB.matchName) {
      diffs.push({
        key: `swap-${i}-${effA.matchName}-${effB.matchName}`,
        kind: 'changed',
        summary: `#${i + 1}: ${effA.name} -> ${effB.name}`
      });
      continue;
    }

    const label = effB.name || effA.name || effA.matchName;
    if (Boolean(effA.enabled ?? true) !== Boolean(effB.enabled ?? true)) {
      diffs.push({
        key: `enabled-${i}-${effA.matchName}`,
        kind: 'changed',
        summary: `${label} enabled: ${String(effA.enabled ?? true)} -> ${String(effB.enabled ?? true)}`
      });
    }

    const paramsA = extractEffectParams(effA);
    const paramsB = extractEffectParams(effB);
    const byKeyB = new Map<string, FxSnapshotParam>();
    for (const p of paramsB) {
      byKeyB.set(p.matchName || p.name, p);
    }

    for (const pA of paramsA) {
      const pKey = pA.matchName || pA.name;
      const pB = byKeyB.get(pKey);
      if (!pB) {
        continue;
      }
      const strA = formatParamValue(pA.value);
      const strB = formatParamValue(pB.value);
      if (strA !== strB) {
        diffs.push({
          key: `param-${i}-${pKey}`,
          kind: 'changed',
          summary: `${label}.${pA.name}: ${strA} -> ${strB}`
        });
      }
    }
  }

  return diffs;
}

const KIND_BADGE_LABEL: Record<FxCatalogItemKind, string> = {
  effect: 'FX',
  preset: 'FFX',
  expression: 'EXPR'
};

export function FxConsoleModal({
  bridge = cepBridge,
  configStore,
  fxCatalogCache,
  mode = 'drawer',
  openSignal = 0,
  isDismissedRef,
  onClose
}: FxConsoleModalProps): ReactElement {
  const resolvedStore = configStore ?? getSharedConfigStore();
  const resolvedCache = fxCatalogCache ?? getSharedFxCatalogCacheStore();
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const internalDismissedRef = useRef<boolean>(false);
  const dismissedRef = isDismissedRef ?? internalDismissedRef;

  const isBusyRef = useRef<boolean>(false);
  const editingAliasIdRef = useRef<string | null>(null);
  const blurTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const focusRafRef = useRef<number | null>(null);
  const catalogStaleRef = useRef<boolean>(false);
  const mountedRef = useRef<boolean>(true);
  const prevOpenSignalRef = useRef<number>(openSignal);

  const [catalog, setCatalog] = useState<FxCatalogItem[]>([]);
  const [query, setQuery] = useState<string>('');
  const [selectedIndex, setSelectedIndex] = useState<number>(0);
  const [pinnedIds, setPinnedIds] = useState<string[]>([]);
  const [aliases, setAliases] = useState<Record<string, string>>({});
  const [editingAliasId, setEditingAliasId] = useState<string | null>(null);
  const [aliasDraft, setAliasDraft] = useState<string>('');
  const [snapshotA, setSnapshotA] = useState<FxSnapshot | null>(null);
  const [snapshotB, setSnapshotB] = useState<FxSnapshot | null>(null);
  const [busy, setBusy] = useState<boolean>(false);
  const [loadingCatalog, setLoadingCatalog] = useState<boolean>(true);
  const [feedback, setFeedback] = useState<CatalogFeedback>({
    ok: true,
    message: 'Loading effects & presets...'
  });

  const clearBlurTimer = useCallback((): void => {
    if (blurTimerRef.current !== null) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
  }, []);

  const cancelFocusRaf = useCallback((): void => {
    if (focusRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(focusRafRef.current);
      focusRafRef.current = null;
    }
  }, []);

  const focusSearchInput = useCallback((): void => {
    searchInputRef.current?.focus();
    if (typeof requestAnimationFrame === 'function') {
      cancelFocusRaf();
      focusRafRef.current = requestAnimationFrame(() => {
        focusRafRef.current = null;
        if (mountedRef.current) {
          searchInputRef.current?.focus();
        }
      });
    }
  }, [cancelFocusRaf]);

  const setBusyState = useCallback(
    (next: boolean): void => {
      isBusyRef.current = next;
      if (next) {
        clearBlurTimer();
      }
      if (mountedRef.current) {
        setBusy(next);
      }
    },
    [clearBlurTimer]
  );

  const dismissNow = useCallback((): void => {
    clearBlurTimer();
    cancelFocusRaf();
    onClose();
  }, [cancelFocusRaf, clearBlurTimer, onClose]);

  const loadCatalog = useCallback(
    async (forceRefresh = false): Promise<void> => {
      if (!forceRefresh && !catalogStaleRef.current) {
        const cached = resolvedCache.readCache();
        if (!cached.invalidated && cached.items.length > 0) {
          if (mountedRef.current) {
            setCatalog(cached.items);
            setLoadingCatalog(false);
            setFeedback({
              ok: true,
              message: `${cached.items.length} items ready`
            });
          }
          return;
        }
      }

      if (mountedRef.current) {
        setLoadingCatalog(true);
      }
      try {
        const result: EvalResult<unknown> = await bridge.evalJsx('fxConsole_listEffectsAndPresets()');
        if (!mountedRef.current) {
          return;
        }
        if (result.ok) {
          const items = normalizeCatalogPayload(result.data);
          const written = resolvedCache.writeCache(items);
          catalogStaleRef.current = false;
          setCatalog(written.items);
          setFeedback({
            ok: true,
            message: `${written.items.length} items ready`
          });
          dispatchCepEvent(FX_CONSOLE_CATALOG_EVENT, {
            action: 'update',
            updatedAt: written.updatedAt,
            items: written.items
          });
        } else {
          setFeedback({
            ok: false,
            message: result.error?.message || 'Failed to load FX catalog'
          });
        }
      } finally {
        if (mountedRef.current) {
          setLoadingCatalog(false);
        }
      }
    },
    [bridge, resolvedCache]
  );

  const hydratePinsAndAliases = useCallback((): void => {
    void resolvedStore.readConfig().then((cfg) => {
      if (!mountedRef.current) {
        return;
      }
      setPinnedIds(cfg.fxConsole.pinnedIds);
      setAliases(cfg.fxConsole.aliases);
    });
  }, [resolvedStore]);

  const handleReopen = useCallback((): void => {
    dismissedRef.current = false;
    clearBlurTimer();
    setQuery('');
    setSelectedIndex(0);
    editingAliasIdRef.current = null;
    setEditingAliasId(null);
    setAliasDraft('');
    focusSearchInput();
    hydratePinsAndAliases();
    void loadCatalog(catalogStaleRef.current);
  }, [clearBlurTimer, dismissedRef, focusSearchInput, hydratePinsAndAliases, loadCatalog]);

  useEffect(() => {
    mountedRef.current = true;
    focusSearchInput();
    hydratePinsAndAliases();
    void loadCatalog(false);

    return () => {
      mountedRef.current = false;
      clearBlurTimer();
      cancelFocusRaf();
    };
  }, [cancelFocusRaf, clearBlurTimer, focusSearchInput, hydratePinsAndAliases, loadCatalog]);

  useEffect(() => {
    const cep = getAdobeCepListeners();
    if (!cep?.addEventListener) {
      return;
    }

    const handleCatalogEvent = (rawEvent: unknown): void => {
      const payload = parseCepEventData<FxCatalogEventPayload>(rawEvent);
      if (!payload) {
        return;
      }
      if (payload.action === 'update' && Array.isArray(payload.items)) {
        const items = normalizeCatalogPayload(payload.items);
        catalogStaleRef.current = false;
        if (mountedRef.current) {
          setCatalog(items);
          setLoadingCatalog(false);
          setFeedback({
            ok: true,
            message: `${items.length} items ready`
          });
        }
        return;
      }
      if (payload.action === 'invalidate') {
        catalogStaleRef.current = true;
        if (!dismissedRef.current && !isBusyRef.current) {
          void loadCatalog(true);
        }
      }
    };

    cep.addEventListener(FX_CONSOLE_CATALOG_EVENT, handleCatalogEvent);
    return () => {
      cep.removeEventListener?.(FX_CONSOLE_CATALOG_EVENT, handleCatalogEvent);
    };
  }, [dismissedRef, loadCatalog]);

  useEffect(() => {
    if (openSignal !== prevOpenSignalRef.current) {
      prevOpenSignalRef.current = openSignal;
      if (openSignal > 0) {
        handleReopen();
      }
    }
  }, [handleReopen, openSignal]);

  useEffect(() => {
    if (mode !== 'modeless' || typeof window === 'undefined') {
      return;
    }

    const handleWindowBlur = (): void => {
      if (
        isBusyRef.current ||
        editingAliasIdRef.current !== null ||
        dismissedRef.current
      ) {
        return;
      }
      clearBlurTimer();
      blurTimerRef.current = setTimeout(() => {
        blurTimerRef.current = null;
        if (
          isBusyRef.current ||
          editingAliasIdRef.current !== null ||
          dismissedRef.current
        ) {
          return;
        }
        dismissNow();
      }, FX_BLUR_DISMISS_DEBOUNCE_MS);
    };

    const handleWindowFocus = (): void => {
      clearBlurTimer();
      if (dismissedRef.current) {
        handleReopen();
      }
    };

    window.addEventListener('blur', handleWindowBlur);
    window.addEventListener('focus', handleWindowFocus);

    return () => {
      window.removeEventListener('blur', handleWindowBlur);
      window.removeEventListener('focus', handleWindowFocus);
      clearBlurTimer();
    };
  }, [clearBlurTimer, dismissedRef, dismissNow, handleReopen, mode]);

  const pinnedSet = useMemo(() => new Set<string>(pinnedIds), [pinnedIds]);

  const filteredItems = useMemo(() => {
    const scored: Array<{ item: FxCatalogItem; score: number; pinned: boolean }> = [];
    for (const item of catalog) {
      const alias = aliases[item.id];
      const nameOrAliasScore = fuzzyScore(query, item.name, alias);
      const categoryScore =
        nameOrAliasScore === 0 && item.category
          ? fuzzyScore(query, item.category) * 0.5
          : 0;
      const score = Math.max(nameOrAliasScore, categoryScore);
      if (score > 0) {
        scored.push({
          item,
          score,
          pinned: pinnedSet.has(item.id)
        });
      }
    }

    scored.sort((a, b) => {
      if (a.pinned !== b.pinned) {
        return a.pinned ? -1 : 1;
      }
      if (b.score !== a.score) {
        return b.score - a.score;
      }
      return a.item.name.localeCompare(b.item.name);
    });

    return scored.map((entry) => entry.item);
  }, [aliases, catalog, pinnedSet, query]);

  useEffect(() => {
    setSelectedIndex((prev) => {
      if (filteredItems.length === 0) {
        return 0;
      }
      return Math.min(Math.max(0, prev), filteredItems.length - 1);
    });
  }, [filteredItems.length]);

  const applyItem = useCallback(
    async (item: FxCatalogItem): Promise<void> => {
      setBusyState(true);
      try {
        const result = await bridge.evalJsx(`fxConsole_applyItem(${JSON.stringify(item)})`);
        if (result.ok) {
          if (mountedRef.current) {
            setFeedback({
              ok: true,
              message: `Applied ${item.name}`
            });
          }
          dismissNow();
        } else if (mountedRef.current) {
          setFeedback({
            ok: false,
            message: result.error?.message || `Failed to apply ${item.name}`
          });
        }
      } finally {
        setBusyState(false);
      }
    },
    [bridge, dismissNow, setBusyState]
  );

  const togglePin = useCallback(
    (id: string): void => {
      setPinnedIds((prev) => {
        const exists = prev.includes(id);
        const next = exists ? prev.filter((item) => item !== id) : [...prev, id];
        void resolvedStore.updateConfig((current) => ({
          fxConsole: {
            ...current.fxConsole,
            pinnedIds: next
          }
        }));
        return next;
      });
    },
    [resolvedStore]
  );

  const startAliasEdit = (item: FxCatalogItem): void => {
    clearBlurTimer();
    editingAliasIdRef.current = item.id;
    setEditingAliasId(item.id);
    setAliasDraft(aliases[item.id] ?? '');
  };

  const commitAliasEdit = (id: string): void => {
    const trimmed = aliasDraft.trim();
    setAliases((prev) => {
      const next = { ...prev };
      if (trimmed.length > 0) {
        next[id] = trimmed;
      } else {
        delete next[id];
      }
      void resolvedStore.updateConfig((current) => ({
        fxConsole: {
          ...current.fxConsole,
          aliases: next
        }
      }));
      return next;
    });
    editingAliasIdRef.current = null;
    setEditingAliasId(null);
    setAliasDraft('');
    focusSearchInput();
  };

  const cancelAliasEdit = (): void => {
    editingAliasIdRef.current = null;
    setEditingAliasId(null);
    setAliasDraft('');
    focusSearchInput();
  };

  const handleCaptureSnapshot = async (slot: 'A' | 'B'): Promise<void> => {
    setBusyState(true);
    try {
      const result = await bridge.evalJsx('fxConsole_captureSnapshot()');
      if (!mountedRef.current) {
        return;
      }
      if (result.ok) {
        const snap = normalizeSnapshotPayload(result.data);
        if (snap) {
          if (slot === 'A') {
            setSnapshotA(snap);
          } else {
            setSnapshotB(snap);
          }
          setFeedback({
            ok: true,
            message: `Captured Snapshot ${slot} (${snap.effects.length} fx)`
          });
        } else {
          setFeedback({
            ok: false,
            message: `Snapshot ${slot} payload was empty`
          });
        }
      } else {
        setFeedback({
          ok: false,
          message: result.error?.message || `Capture Snapshot ${slot} failed`
        });
      }
    } finally {
      setBusyState(false);
    }
  };

  const handleApplySnapshot = async (slot: 'A' | 'B'): Promise<void> => {
    const snap = slot === 'A' ? snapshotA : snapshotB;
    if (!snap) {
      return;
    }
    setBusyState(true);
    try {
      const result = await bridge.evalJsx(`fxConsole_applySnapshot(${JSON.stringify(snap)})`);
      if (!mountedRef.current) {
        return;
      }
      if (result.ok) {
        setFeedback({
          ok: true,
          message: `Applied Snapshot ${slot}`
        });
      } else {
        setFeedback({
          ok: false,
          message: result.error?.message || `Apply Snapshot ${slot} failed`
        });
      }
    } finally {
      setBusyState(false);
    }
  };

  const handleSyncPresets = async (): Promise<void> => {
    setBusyState(true);
    try {
      const syncResult = await bridge.evalJsx('fxConsole_syncUserPresets()');
      if (!syncResult.ok) {
        if (mountedRef.current) {
          setFeedback({
            ok: false,
            message: syncResult.error?.message || 'User preset sync failed'
          });
        }
        return;
      }

      const inv = resolvedCache.invalidateCache();
      catalogStaleRef.current = true;
      dispatchCepEvent(FX_CONSOLE_CATALOG_EVENT, {
        action: 'invalidate',
        updatedAt: inv.updatedAt
      });

      await loadCatalog(true);
      if (mountedRef.current) {
        setFeedback({
          ok: true,
          message: 'Synced .ffx presets to User Presets/AE_Suite'
        });
      }
    } finally {
      setBusyState(false);
    }
  };

  const handleRefreshCatalog = async (): Promise<void> => {
    setBusyState(true);
    try {
      const inv = resolvedCache.invalidateCache();
      catalogStaleRef.current = true;
      dispatchCepEvent(FX_CONSOLE_CATALOG_EVENT, {
        action: 'invalidate',
        updatedAt: inv.updatedAt
      });
      await loadCatalog(true);
    } finally {
      setBusyState(false);
    }
  };

  const handleContainerKeyDown = (event: KeyboardEvent<HTMLElement>): void => {
    if (editingAliasId !== null) {
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      dismissNow();
      return;
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (filteredItems.length > 0) {
        setSelectedIndex((prev) => Math.min(filteredItems.length - 1, prev + 1));
      }
      return;
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (filteredItems.length > 0) {
        setSelectedIndex((prev) => Math.max(0, prev - 1));
      }
      return;
    }
    if (event.key === 'Enter') {
      const selected = filteredItems[selectedIndex];
      if (selected && !busy) {
        event.preventDefault();
        void applyItem(selected);
      }
    }
  };

  const diffEntries = useMemo(() => {
    if (!snapshotA || !snapshotB) {
      return null;
    }
    return computeSnapshotDiff(snapshotA, snapshotB);
  }, [snapshotA, snapshotB]);

  const wrapperClass =
    mode === 'modeless' ? 'ae-fx-console ae-fx-modeless' : 'ae-fx-console ae-fx-drawer';

  return (
    <section
      className={wrapperClass}
      role="dialog"
      aria-label="FX Console"
      data-mode={mode}
      onKeyDown={handleContainerKeyDown}
    >
      <header className="ae-fx-header">
        <div className="ae-fx-title-group">
          <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <circle cx="10.5" cy="10.5" r="5.5" stroke="currentColor" strokeWidth="1.7" />
            <path d="M14.7 14.7L19 19" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
          </svg>
          <span className="ae-fx-title">FX-Console</span>
        </div>

        <div className="ae-fx-header-actions">
          <button
            type="button"
            className="ae-btn ae-fx-header-btn"
            title="Refresh FX Catalog"
            aria-label="Refresh FX Catalog"
            disabled={busy}
            onClick={() => void handleRefreshCatalog()}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M20 11a8 8 0 0 0-14.9-3M4 4v4h4M4 13a8 8 0 0 0 14.9 3M20 20v-4h-4"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <button
            type="button"
            className="ae-btn ae-fx-header-btn"
            title="Sync bundled .ffx presets to AE User Presets/AE_Suite"
            aria-label="Sync User Presets"
            disabled={busy}
            onClick={() => void handleSyncPresets()}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 12a8 8 0 0 1 13.66-5.66L20 8.5M20 4v4.5h-4.5M20 12a8 8 0 0 1-13.66 5.66L4 15.5"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Sync .ffx</span>
          </button>

          <button
            type="button"
            className="ae-btn ae-fx-close-btn"
            title="Close FX Console (Esc)"
            aria-label="Close FX Console"
            onClick={dismissNow}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M6 6l12 12M18 6L6 18"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </svg>
          </button>
        </div>
      </header>

      <div className="ae-fx-search-row">
        <input
          ref={searchInputRef}
          type="text"
          className="ae-input ae-fx-search-input"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIndex(0);
          }}
          placeholder="Search effects, .ffx presets, expressions..."
          aria-label="Search FX Console"
          autoFocus
        />
      </div>

      <div className="ae-fx-list" role="listbox" aria-label="Effects and Presets">
        {loadingCatalog && catalog.length === 0 ? (
          <div className="ae-fx-empty">Loading catalog...</div>
        ) : filteredItems.length === 0 ? (
          <div className="ae-fx-empty">No matching effects, presets, or expressions</div>
        ) : (
          filteredItems.map((item, idx) => {
            const isSelected = idx === selectedIndex;
            const isPinned = pinnedSet.has(item.id);
            const alias = aliases[item.id];
            const isEditingAlias = editingAliasId === item.id;

            return (
              <div
                key={item.id}
                role="option"
                aria-selected={isSelected}
                className={`ae-fx-item ${isSelected ? 'ae-fx-item-selected' : ''}`}
                data-item-id={item.id}
                onMouseEnter={() => setSelectedIndex(idx)}
              >
                <div className="ae-fx-item-row">
                  <button
                    type="button"
                    className="ae-fx-item-main"
                    title={`Apply ${item.name}`}
                    aria-label={`Apply ${item.name}`}
                    disabled={busy}
                    onClick={() => void applyItem(item)}
                  >
                    <span className={`ae-fx-badge ae-fx-badge-${item.kind}`}>
                      {KIND_BADGE_LABEL[item.kind]}
                    </span>
                    <span className="ae-fx-item-name">{item.name}</span>
                    {alias && <span className="ae-fx-alias-badge">{alias}</span>}
                    {item.category && <span className="ae-fx-item-cat">{item.category}</span>}
                  </button>

                  <div className="ae-fx-item-actions">
                    <button
                      type="button"
                      className={`ae-btn ae-fx-icon-btn ${isPinned ? 'ae-fx-pin-active' : ''}`}
                      title={isPinned ? 'Unpin favorite' : 'Pin favorite'}
                      aria-label={isPinned ? `Unpin ${item.name}` : `Pin ${item.name}`}
                      aria-pressed={isPinned}
                      onClick={() => togglePin(item.id)}
                    >
                      <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M12 3.5l2.6 5.3 5.9.85-4.25 4.15 1 5.85L12 16.9l-5.25 2.75 1-5.85L3.5 9.65l5.9-.85L12 3.5z"
                          fill={isPinned ? 'currentColor' : 'none'}
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>

                    <button
                      type="button"
                      className="ae-btn ae-fx-icon-btn"
                      title="Edit quick alias"
                      aria-label={`Edit alias for ${item.name}`}
                      onClick={() => startAliasEdit(item)}
                    >
                      <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M4 20h4l10.5-10.5-4-4L4 16v4z"
                          stroke="currentColor"
                          strokeWidth="1.6"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                  </div>
                </div>

                {isEditingAlias && (
                  <div className="ae-fx-alias-row">
                    <input
                      type="text"
                      className="ae-input ae-fx-alias-input"
                      value={aliasDraft}
                      onChange={(e) => setAliasDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          e.stopPropagation();
                          commitAliasEdit(item.id);
                        } else if (e.key === 'Escape') {
                          e.preventDefault();
                          e.stopPropagation();
                          cancelAliasEdit();
                        }
                      }}
                      placeholder="Alias..."
                      aria-label={`Alias for ${item.name}`}
                      autoFocus
                    />
                    <button
                      type="button"
                      className="ae-btn ae-fx-alias-btn"
                      title="Save alias"
                      aria-label="Save alias"
                      onClick={() => commitAliasEdit(item.id)}
                    >
                      <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M5 12l4.5 4.5L19 7"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                    </button>
                    <button
                      type="button"
                      className="ae-btn ae-fx-alias-btn"
                      title="Cancel alias edit"
                      aria-label="Cancel alias edit"
                      onClick={cancelAliasEdit}
                    >
                      <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                        <path
                          d="M6 6l12 12M18 6L6 18"
                          stroke="currentColor"
                          strokeWidth="1.8"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div className="ae-fx-snapshot-bar" role="group" aria-label="A/B Effect Snapshots">
        <button
          type="button"
          className="ae-btn ae-fx-snap-btn"
          title="Capture selected layer effects as Snapshot A"
          aria-label="Capture Snapshot A"
          disabled={busy}
          onClick={() => void handleCaptureSnapshot('A')}
        >
          <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="4" y="6" width="16" height="13" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="12" cy="12.5" r="3" stroke="currentColor" strokeWidth="1.5" />
          </svg>
          <span>Capture A</span>
        </button>

        <button
          type="button"
          className="ae-btn ae-fx-snap-btn"
          title="Capture selected layer effects as Snapshot B"
          aria-label="Capture Snapshot B"
          disabled={busy}
          onClick={() => void handleCaptureSnapshot('B')}
        >
          <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="4" y="6" width="16" height="13" rx="2" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="12" cy="12.5" r="3" fill="currentColor" />
          </svg>
          <span>Capture B</span>
        </button>

        <button
          type="button"
          className="ae-btn ae-fx-snap-btn"
          title="Restore Snapshot A onto selected layer"
          aria-label="Apply Snapshot A"
          disabled={busy || !snapshotA}
          onClick={() => void handleApplySnapshot('A')}
        >
          <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M9 14l-4-4 4-4M5 10h9a5 5 0 0 1 0 10h-3"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Apply A</span>
        </button>

        <button
          type="button"
          className="ae-btn ae-fx-snap-btn"
          title="Restore Snapshot B onto selected layer"
          aria-label="Apply Snapshot B"
          disabled={busy || !snapshotB}
          onClick={() => void handleApplySnapshot('B')}
        >
          <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M15 14l4-4-4-4M19 10H10a5 5 0 0 0 0 10h3"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
          <span>Apply B</span>
        </button>
      </div>

      {(snapshotA || snapshotB) && (
        <div className="ae-fx-diff" data-testid="fx-snapshot-diff">
          {diffEntries === null ? (
            <span className="ae-fx-diff-meta">
              {snapshotA
                ? `A ready (${snapshotA.effects.length} fx) — capture B to compare`
                : `B ready (${snapshotB?.effects.length ?? 0} fx) — capture A to compare`}
            </span>
          ) : diffEntries.length === 0 ? (
            <span className="ae-fx-diff-meta">A and B match (0 differences)</span>
          ) : (
            <ul className="ae-fx-diff-list">
              {diffEntries.map((entry) => (
                <li key={entry.key} className={`ae-fx-diff-item ae-fx-diff-${entry.kind}`}>
                  {entry.summary}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <footer className="ae-footer">
        <span
          className={`ae-feedback ${feedback.ok ? 'ae-feedback-ok' : 'ae-feedback-err'}`}
          data-testid="fx-console-feedback"
        >
          {feedback.message}
        </span>
      </footer>
    </section>
  );
}

export default FxConsoleModal;
