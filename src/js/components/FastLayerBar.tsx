import {
  type MouseEvent,
  type ReactElement,
  useCallback,
  useEffect,
  useRef,
  useState
} from 'react';
import {
  cepBridge,
  type CepMcpBridge,
  type ConnectionStatus,
  type EvalResult,
  type ProjectLayerNode,
  type ProjectTreePayload
} from '../lib/cepBridge';
import {
  type AlignModePref,
  type AlignPrefs,
  type ConfigStore,
  DEFAULT_SUITE_CONFIG,
  getSharedConfigStore
} from '../lib/configStore';
import { CompToolsSection } from './CompToolsSection';
import { KeybindSettingsSection } from './KeybindSettingsSection';
import { LayerToolsSection } from './LayerToolsSection';
import { RandomizerSection } from './RandomizerSection';
import { TOOLBOX_TABS, ToolboxSection, type ToolboxTab } from './ToolboxSection';

export type AnchorGridPosition =
  | 'tl'
  | 'tc'
  | 'tr'
  | 'ml'
  | 'mc'
  | 'mr'
  | 'bl'
  | 'bc'
  | 'br'
  | 'bottom';

export type AlignGridMode = 'comp' | 'selection' | 'target';
export type GridMode = AlignModePref;
export type AlignZPosition = 'front' | 'mid' | 'back';

export type WorkspaceTab = 'utilities' | 'toolbox';
export type UtilitiesTab = 'align' | 'comp' | 'layer' | 'randomizer';
export type FastLayerTab = UtilitiesTab | ToolboxTab | 'anchor' | 'actions' | 'random';

export interface FastLayerBarProps {
  bridge?: CepMcpBridge;
  configStore?: ConfigStore;
  initialTab?: FastLayerTab;
  onOpenFxConsole?: () => void;
}

interface AnchorCellMeta {
  pos: AnchorGridPosition;
  posName: string;
  cx: number;
  cy: number;
}

interface GridModeOption {
  mode: GridMode;
  label: string;
  title: string;
}

interface ZAlignOption {
  zAlign: AlignZPosition;
  label: string;
  ariaLabel: string;
  title: string;
}

interface FeedbackState {
  ok: boolean;
  message: string;
  durationMs: number | null;
}

const TOOLBOX_TAB_IDS = new Set<string>(['curve', 'exr', 'staircase', 'palette', 'audio']);

const UTILITIES_SUBTABS: readonly { id: UtilitiesTab; label: string; title?: string }[] = [
  { id: 'align', label: 'Align' },
  { id: 'comp', label: 'Comp' },
  { id: 'layer', label: 'Layer' },
  { id: 'randomizer', label: 'Random', title: 'Randomizer' }
];

const TOOLBOX_SUBTABS: readonly { id: ToolboxTab; label: string }[] = [
  { id: 'curve', label: 'Curve' },
  { id: 'exr', label: 'EXR' },
  { id: 'staircase', label: 'Staircase' },
  { id: 'palette', label: 'Palette' },
  { id: 'audio', label: 'Audio' }
];

const GRID_MODES: readonly GridModeOption[] = [
  { mode: 'anchor', label: 'Anchor', title: 'Move Anchor Point (keep visual position)' },
  { mode: 'comp', label: 'Comp', title: 'Align selected layers to Composition bounds' },
  { mode: 'selection', label: 'Selection', title: 'Align selected layers to Selection bounds' },
  { mode: 'target', label: 'Target', title: 'Align selected layers to Target layer' }
];

const ANCHOR_GRID: readonly AnchorCellMeta[] = [
  { pos: 'tl', posName: 'Top Left', cx: 5, cy: 5 },
  { pos: 'tc', posName: 'Top Center', cx: 12, cy: 5 },
  { pos: 'tr', posName: 'Top Right', cx: 19, cy: 5 },
  { pos: 'ml', posName: 'Middle Left', cx: 5, cy: 12 },
  { pos: 'mc', posName: 'Middle Center', cx: 12, cy: 12 },
  { pos: 'mr', posName: 'Middle Right', cx: 19, cy: 12 },
  { pos: 'bl', posName: 'Bottom Left', cx: 5, cy: 19 },
  { pos: 'bc', posName: 'Bottom Center', cx: 12, cy: 19 },
  { pos: 'br', posName: 'Bottom Right', cx: 19, cy: 19 }
];

const Z_ALIGN_OPTIONS: readonly ZAlignOption[] = [
  {
    zAlign: 'front',
    label: 'Front',
    ariaLabel: 'Align Z Front',
    title: 'Align 3D layers to Front (closest Z)'
  },
  {
    zAlign: 'mid',
    label: 'Mid',
    ariaLabel: 'Align Z Mid',
    title: 'Align 3D layers to Mid Z plane'
  },
  {
    zAlign: 'back',
    label: 'Back',
    ariaLabel: 'Align Z Back',
    title: 'Align 3D layers to Back (furthest Z)'
  }
];

const MODE_PREFIX: Record<AlignGridMode, string> = {
  comp: 'Align to Comp',
  selection: 'Align to Selection',
  target: 'Align to Target'
};

function resolveInitialWorkspace(tab: FastLayerTab): WorkspaceTab {
  return TOOLBOX_TAB_IDS.has(tab) ? 'toolbox' : 'utilities';
}

function resolveInitialUtilitiesTab(tab: FastLayerTab): UtilitiesTab {
  if (tab === 'comp') {
    return 'comp';
  }
  if (tab === 'layer' || tab === 'actions') {
    return 'layer';
  }
  if (tab === 'randomizer' || tab === 'random') {
    return 'randomizer';
  }
  return 'align';
}

function resolveInitialToolboxTab(tab: FastLayerTab): ToolboxTab {
  if (TOOLBOX_TAB_IDS.has(tab)) {
    return tab as ToolboxTab;
  }
  return TOOLBOX_TABS[0].id;
}

/**
 * Builds an accessible label/tooltip for a 9-grid cell or Bottom button
 * while preserving exact labels in 'anchor' mode.
 */
function getGridCellLabel(mode: GridMode, posName: string): string {
  if (mode === 'anchor') {
    return `Anchor ${posName}`;
  }
  return `${MODE_PREFIX[mode]} ${posName}`;
}

function extractActiveCompLayers(data: ProjectTreePayload | null): ProjectLayerNode[] {
  if (!data || !Array.isArray(data.comps) || data.comps.length === 0) {
    return [];
  }
  const active =
    (data.activeComp ? data.comps.find((c) => c.name === data.activeComp) : undefined) ??
    data.comps[0];
  return Array.isArray(active?.layers) ? active.layers : [];
}

function GridModeIcon({ mode }: { mode: GridMode }): ReactElement {
  return (
    <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      {mode === 'anchor' && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="2" stroke="currentColor" strokeWidth="1.6" strokeOpacity="0.6" />
          <circle cx="12" cy="12" r="3" fill="currentColor" />
        </>
      )}
      {mode === 'comp' && (
        <>
          <rect x="3" y="5" width="18" height="14" rx="1.5" stroke="currentColor" strokeWidth="1.6" />
          <rect x="7" y="8.5" width="10" height="7" rx="1" fill="currentColor" fillOpacity="0.85" />
        </>
      )}
      {mode === 'selection' && (
        <>
          <rect x="4" y="4" width="16" height="16" rx="1.5" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 2" />
          <rect x="7" y="7" width="4.5" height="4.5" rx="0.75" fill="currentColor" />
          <rect x="12.5" y="12.5" width="4.5" height="4.5" rx="0.75" fill="currentColor" />
        </>
      )}
      {mode === 'target' && (
        <>
          <circle cx="12" cy="12" r="7.5" stroke="currentColor" strokeWidth="1.6" />
          <circle cx="12" cy="12" r="2.75" fill="currentColor" />
          <path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </>
      )}
    </svg>
  );
}

function AnchorCellIcon({
  cx,
  cy,
  mode,
  isBottom
}: {
  cx: number;
  cy: number;
  mode: GridMode;
  isBottom?: boolean;
}): ReactElement {
  return (
    <svg className="ae-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="5"
        y="5"
        width="14"
        height="14"
        rx="1.5"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeOpacity="0.55"
        strokeDasharray={mode === 'selection' ? '2.5 1.5' : undefined}
      />
      {isBottom && (
        <path
          d="M12 8v8m0 0-2.5-2.5M12 16l2.5-2.5"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      )}
      {mode === 'anchor' ? (
        <circle cx={cx} cy={cy} r="2.75" fill="currentColor" />
      ) : (
        <rect x={cx - 2.5} y={cy - 2.5} width="5" height="5" rx="1" fill="currentColor" />
      )}
    </svg>
  );
}

function ZAlignIcon({ zAlign }: { zAlign: AlignZPosition }): ReactElement {
  const cy = zAlign === 'front' ? 17 : zAlign === 'mid' ? 12 : 7;
  return (
    <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M5 7l7-3 7 3-7 3-7-3z" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.5" />
      <path d="M5 12l7-3 7 3-7 3-7-3z" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.5" />
      <path d="M5 17l7-3 7 3-7 3-7-3z" stroke="currentColor" strokeWidth="1.4" strokeOpacity="0.5" />
      <circle cx="12" cy={cy} r="2.5" fill="currentColor" />
    </svg>
  );
}

export function FastLayerBar({
  bridge = cepBridge,
  configStore,
  initialTab = 'align',
  onOpenFxConsole
}: FastLayerBarProps): ReactElement {
  const resolvedStore = configStore ?? getSharedConfigStore();

  const [status, setStatus] = useState<ConnectionStatus>(() => bridge.getStatus());
  const [workspace, setWorkspace] = useState<WorkspaceTab>(() => resolveInitialWorkspace(initialTab));
  const [utilitiesTab, setUtilitiesTab] = useState<UtilitiesTab>(() =>
    resolveInitialUtilitiesTab(initialTab)
  );
  const [toolboxTab, setToolboxTab] = useState<ToolboxTab>(() =>
    resolveInitialToolboxTab(initialTab)
  );
  const [collapsed, setCollapsed] = useState<boolean>(false);
  const [settingsOpen, setSettingsOpen] = useState<boolean>(false);
  const [busy, setBusy] = useState<boolean>(false);

  const [gridMode, setGridMode] = useState<GridMode>(DEFAULT_SUITE_CONFIG.alignPrefs.mode);
  const [keyMode, setKeyMode] = useState<boolean>(DEFAULT_SUITE_CONFIG.alignPrefs.key);
  const [nullMode, setNullMode] = useState<boolean>(DEFAULT_SUITE_CONFIG.alignPrefs.nullMode);
  const [forEachLayer, setForEachLayer] = useState<boolean>(
    DEFAULT_SUITE_CONFIG.alignPrefs.forEachLayer
  );
  const [zSpread, setZSpread] = useState<number>(DEFAULT_SUITE_CONFIG.alignPrefs.zSpread);

  const [targetLayers, setTargetLayers] = useState<ProjectLayerNode[]>([]);
  const [targetLayerIndex, setTargetLayerIndex] = useState<number | undefined>(undefined);
  const [showCtiHelp, setShowCtiHelp] = useState<boolean>(false);
  const [feedback, setFeedback] = useState<FeedbackState>({
    ok: true,
    message: 'Ready',
    durationMs: null
  });

  // Tracks alignPrefs keys modified before initial async readConfig() finishes so hydration never overwrites user input.
  const dirtyPrefsRef = useRef<Set<keyof AlignPrefs>>(new Set());

  useEffect(() => {
    setStatus(bridge.getStatus());
    return bridge.subscribeStatus((next) => {
      setStatus(next);
    });
  }, [bridge]);

  useEffect(() => {
    let cancelled = false;
    dirtyPrefsRef.current.clear();
    void resolvedStore.readConfig().then((cfg) => {
      if (cancelled) {
        return;
      }
      const ap = cfg.alignPrefs;
      if (!dirtyPrefsRef.current.has('mode')) {
        setGridMode(ap.mode);
      }
      if (!dirtyPrefsRef.current.has('key')) {
        setKeyMode(ap.key);
      }
      if (!dirtyPrefsRef.current.has('nullMode')) {
        setNullMode(ap.nullMode);
      }
      if (!dirtyPrefsRef.current.has('forEachLayer')) {
        setForEachLayer(ap.forEachLayer);
      }
      if (!dirtyPrefsRef.current.has('zSpread')) {
        setZSpread(ap.zSpread);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [resolvedStore]);

  const persistAlignPref = useCallback(
    <K extends keyof AlignPrefs>(field: K, value: AlignPrefs[K]): void => {
      dirtyPrefsRef.current.add(field);
      void resolvedStore.updateConfig((current) => ({
        alignPrefs: {
          ...current.alignPrefs,
          [field]: value
        }
      }));
    },
    [resolvedStore]
  );

  const recordResult = useCallback((result: EvalResult<unknown>, fallbackLabel: string): void => {
    if (result.ok) {
      const dataObj =
        result.data && typeof result.data === 'object'
          ? (result.data as { applied?: unknown; skipped?: unknown })
          : null;
      const summarySuffix =
        dataObj && typeof dataObj.applied === 'number' && typeof dataObj.skipped === 'number'
          ? `Applied ${dataObj.applied}, Skipped ${dataObj.skipped}`
          : 'OK';
      setFeedback({
        ok: true,
        message: `${result.action || fallbackLabel}: ${summarySuffix}`,
        durationMs: result.durationMs
      });
    } else {
      setFeedback({
        ok: false,
        message: result.error?.message || `${fallbackLabel} failed`,
        durationMs: result.durationMs
      });
    }
  }, []);

  const runEvalAction = useCallback(
    async <T = unknown,>(script: string, label: string): Promise<EvalResult<T>> => {
      setBusy(true);
      try {
        const result = await bridge.evalJsx<T>(script);
        recordResult(result, label);
        return result;
      } finally {
        setBusy(false);
      }
    },
    [bridge, recordResult]
  );

  const applyProjectTreeLayers = useCallback((data: ProjectTreePayload | null): void => {
    const layers = extractActiveCompLayers(data);
    setTargetLayers(layers);
    setTargetLayerIndex((prev) => {
      if (typeof prev !== 'number') {
        return undefined;
      }
      return layers.some((layer) => layer.index === prev) ? prev : undefined;
    });
  }, []);

  const refreshTargetLayers = useCallback(
    async (quiet: boolean): Promise<void> => {
      if (quiet) {
        const result = await bridge.evalJsx<ProjectTreePayload>('fastLayer_getProjectTree()');
        if (result.ok && result.data) {
          applyProjectTreeLayers(result.data);
        }
        return;
      }
      const result = await runEvalAction<ProjectTreePayload>(
        'fastLayer_getProjectTree()',
        'Refresh Target Layers'
      );
      if (result.ok && result.data) {
        applyProjectTreeLayers(result.data);
      }
    },
    [applyProjectTreeLayers, bridge, runEvalAction]
  );

  useEffect(() => {
    if (workspace === 'utilities' && utilitiesTab === 'align' && gridMode === 'target') {
      void refreshTargetLayers(true);
    }
  }, [workspace, utilitiesTab, gridMode, refreshTargetLayers]);

  const handleWorkspaceClick = (next: WorkspaceTab): void => {
    setSettingsOpen(false);
    setWorkspace(next);
    setCollapsed(false);
  };

  const handleUtilitiesTabClick = (tab: UtilitiesTab): void => {
    if (settingsOpen) {
      setSettingsOpen(false);
      setWorkspace('utilities');
      setUtilitiesTab(tab);
      setCollapsed(false);
      return;
    }
    if (workspace === 'utilities' && utilitiesTab === tab) {
      setCollapsed((prev) => !prev);
    } else {
      setWorkspace('utilities');
      setUtilitiesTab(tab);
      setCollapsed(false);
    }
  };

  const handleToolboxTabClick = (tab: ToolboxTab): void => {
    if (settingsOpen) {
      setSettingsOpen(false);
      setWorkspace('toolbox');
      setToolboxTab(tab);
      setCollapsed(false);
      return;
    }
    if (workspace === 'toolbox' && toolboxTab === tab) {
      setCollapsed((prev) => !prev);
    } else {
      setWorkspace('toolbox');
      setToolboxTab(tab);
      setCollapsed(false);
    }
  };

  const handleToggleSettings = (): void => {
    setSettingsOpen((prev) => {
      const next = !prev;
      if (next) {
        setCollapsed(false);
      }
      return next;
    });
  };

  const handleModeSelect = (nextMode: GridMode): void => {
    setGridMode(nextMode);
    persistAlignPref('mode', nextMode);
  };

  const handleKeyToggle = (checked: boolean): void => {
    setKeyMode(checked);
    persistAlignPref('key', checked);
  };

  const handleNullToggle = (checked: boolean): void => {
    setNullMode(checked);
    persistAlignPref('nullMode', checked);
  };

  const handleForEachToggle = (checked: boolean): void => {
    setForEachLayer(checked);
    persistAlignPref('forEachLayer', checked);
  };

  const handleZSpreadChange = (rawValue: string): void => {
    const trimmed = rawValue.trim();
    const parsed = trimmed === '' ? 0 : Number(trimmed);
    const nextSpread = Number.isFinite(parsed) ? parsed : 0;
    setZSpread(nextSpread);
    persistAlignPref('zSpread', nextSpread);
  };

  const handleRunScript = async (script: string, label: string): Promise<void> => {
    await runEvalAction(script, label);
  };

  const handleInvalidInput = (message: string): void => {
    bridge.logUi('warn', message);
    setFeedback({ ok: false, message, durationMs: null });
  };

  const handleSyncStatus = async (): Promise<void> => {
    setBusy(true);
    try {
      const result = await bridge.evalJsx<ProjectTreePayload>('fastLayer_getProjectTree()');
      if (result.ok && result.data) {
        applyProjectTreeLayers(result.data);
        bridge.syncStatus({
          aeVersion: result.data.aeVersion,
          activeComp: result.data.activeComp,
          bitDepth: result.data.bitDepth,
          pluginState: 'idle'
        });
      } else {
        bridge.syncStatus({
          pluginState: result.ok ? 'idle' : 'error'
        });
      }
      recordResult(result, 'Sync Status');
    } finally {
      setBusy(false);
    }
  };

  // Dispatches anchor-point relocation in 'anchor' mode or layer alignment in 'comp'/'selection'/'target' modes.
  const handleGridAction = (pos: AnchorGridPosition): void => {
    if (gridMode === 'anchor') {
      const opts = {
        key: keyMode,
        nullMode,
        forEachLayer
      };
      void runEvalAction(
        `fastLayer_moveAnchorGrid(${JSON.stringify(pos)}, ${JSON.stringify(opts)})`,
        `Anchor ${pos}`
      );
      return;
    }

    const opts: {
      targetLayerIndex?: number;
      key: boolean;
      nullMode: boolean;
      forEachLayer: boolean;
    } = {
      key: keyMode,
      nullMode,
      forEachLayer
    };
    if (gridMode === 'target' && typeof targetLayerIndex === 'number') {
      opts.targetLayerIndex = targetLayerIndex;
    }

    void runEvalAction(
      `fastLayer_alignLayersGrid(${JSON.stringify(gridMode)}, ${JSON.stringify(pos)}, ${JSON.stringify(opts)})`,
      `Align ${gridMode} ${pos}`
    );
  };

  const handleAlignZ = (zAlign: AlignZPosition): void => {
    if (gridMode === 'anchor') {
      return;
    }

    const opts: {
      targetLayerIndex?: number;
      zSpread: number;
      key: boolean;
      nullMode: boolean;
      forEachLayer: boolean;
    } = {
      zSpread,
      key: keyMode,
      nullMode,
      forEachLayer
    };
    if (gridMode === 'target' && typeof targetLayerIndex === 'number') {
      opts.targetLayerIndex = targetLayerIndex;
    }

    void runEvalAction(
      `fastLayer_alignLayersZ(${JSON.stringify(gridMode)}, ${JSON.stringify(zAlign)}, ${JSON.stringify(opts)})`,
      `Align Z ${zAlign}`
    );
  };

  // Modifier precedence: Meta (comp_start/end) > Shift (prev_in/next_in) > Alt (second) > Ctrl (ten_frames) > default (frame).
  const handleCtiStep = (dir: -1 | 1, event: MouseEvent<HTMLButtonElement>): void => {
    if (event.metaKey) {
      const kind = dir < 0 ? 'comp_start' : 'comp_end';
      void runEvalAction(`fastLayer_jumpCti(${JSON.stringify(kind)})`, `CTI ${kind}`);
      return;
    }
    if (event.shiftKey) {
      const kind = dir < 0 ? 'prev_in' : 'next_in';
      void runEvalAction(`fastLayer_jumpCti(${JSON.stringify(kind)})`, `CTI ${kind}`);
      return;
    }
    if (event.altKey) {
      void runEvalAction(`fastLayer_stepCti(${dir}, "second")`, `CTI ${dir > 0 ? '+1s' : '-1s'}`);
      return;
    }
    if (event.ctrlKey) {
      void runEvalAction(
        `fastLayer_stepCti(${dir}, "ten_frames")`,
        `CTI ${dir > 0 ? '+10f' : '-10f'}`
      );
      return;
    }
    void runEvalAction(`fastLayer_stepCti(${dir}, "frame")`, `CTI ${dir > 0 ? '+1f' : '-1f'}`);
  };

  const zDisabled = busy || gridMode === 'anchor';

  return (
    <section className="ae-panel" aria-label="Fast Layer Bar">
      <header className="ae-header">
        <div className="ae-tabs ae-workspace-tabs" role="tablist" aria-label="Workspaces">
          <button
            type="button"
            role="tab"
            className={`ae-tab ae-workspace-tab ${workspace === 'utilities' ? 'ae-tab-active' : ''}`}
            aria-selected={workspace === 'utilities'}
            onClick={() => handleWorkspaceClick('utilities')}
          >
            Utilities
          </button>
          <button
            type="button"
            role="tab"
            className={`ae-tab ae-workspace-tab ${workspace === 'toolbox' ? 'ae-tab-active' : ''}`}
            aria-selected={workspace === 'toolbox'}
            onClick={() => handleWorkspaceClick('toolbox')}
          >
            Toolbox
          </button>
        </div>

        <div className="ae-header-right">
          <button
            type="button"
            className={`ae-btn ae-settings-btn ${settingsOpen ? 'ae-settings-btn-active' : ''}`}
            title="Keybinds & Settings"
            aria-label="Keybind Settings"
            aria-expanded={settingsOpen}
            onClick={handleToggleSettings}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="3" stroke="currentColor" strokeWidth="1.7" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>

          <span
            className="ae-status-dot"
            data-testid="mcp-status-dot"
            data-status={status}
            title={`MCP Bridge: ${status}`}
            aria-label={`MCP Bridge: ${status}`}
          />

          <button
            type="button"
            className="ae-collapse-btn"
            aria-expanded={!collapsed}
            aria-label={collapsed ? 'Expand Fast Layer panel' : 'Collapse Fast Layer panel'}
            title={collapsed ? 'Expand panel' : 'Collapse panel'}
            onClick={() => setCollapsed((prev) => !prev)}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d={collapsed ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'}
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </button>
        </div>
      </header>

      <nav className="ae-subtabs" role="tablist" aria-label="Section Tabs">
        {workspace === 'utilities'
          ? UTILITIES_SUBTABS.map((tab) => {
              const isSelected = utilitiesTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  title={tab.title ?? tab.label}
                  aria-label={tab.title ?? tab.label}
                  className={`ae-tab ae-subtab ${isSelected && !collapsed && !settingsOpen ? 'ae-tab-active' : ''}`}
                  aria-selected={isSelected}
                  aria-expanded={!collapsed && !settingsOpen && isSelected}
                  onClick={() => handleUtilitiesTabClick(tab.id)}
                >
                  {tab.label}
                </button>
              );
            })
          : TOOLBOX_SUBTABS.map((tab) => {
              const isSelected = toolboxTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  className={`ae-tab ae-subtab ${isSelected && !collapsed && !settingsOpen ? 'ae-tab-active' : ''}`}
                  aria-selected={isSelected}
                  aria-expanded={!collapsed && !settingsOpen && isSelected}
                  onClick={() => handleToolboxTabClick(tab.id)}
                >
                  {tab.label}
                </button>
              );
            })}
      </nav>

      {!collapsed && (
        <div className="ae-panel-body" role="tabpanel">
          {settingsOpen ? (
            <KeybindSettingsSection
              configStore={resolvedStore}
              onOpenFxConsole={onOpenFxConsole}
            />
          ) : (
            <>
              {workspace === 'utilities' && utilitiesTab === 'align' && (
            <div className="ae-anchor-section">
              <div className="ae-mode-strip" role="group" aria-label="9-Grid Mode">
                {GRID_MODES.map((option) => {
                  const isActive = gridMode === option.mode;
                  return (
                    <button
                      key={option.mode}
                      type="button"
                      className={`ae-btn ae-mode-btn ${isActive ? 'ae-mode-btn-active' : ''}`}
                      title={option.title}
                      aria-label={option.label}
                      aria-pressed={isActive}
                      data-mode={option.mode}
                      disabled={busy}
                      onClick={() => handleModeSelect(option.mode)}
                    >
                      <GridModeIcon mode={option.mode} />
                      <span className="ae-btn-label">{option.label}</span>
                    </button>
                  );
                })}
              </div>

              {gridMode === 'target' && (
                <div className="ae-target-row" role="group" aria-label="Target Layer Selection">
                  <select
                    className="ae-select"
                    aria-label="Target Layer"
                    title="Target Layer reference"
                    disabled={busy}
                    value={typeof targetLayerIndex === 'number' ? String(targetLayerIndex) : ''}
                    onChange={(e) => {
                      const raw = e.target.value;
                      if (raw === '') {
                        setTargetLayerIndex(undefined);
                      } else {
                        const parsed = Number(raw);
                        setTargetLayerIndex(Number.isFinite(parsed) ? parsed : undefined);
                      }
                    }}
                  >
                    <option value="">Auto (First Selected)</option>
                    {targetLayers.map((layer) => (
                      <option key={layer.index} value={String(layer.index)}>
                        {`${layer.index}. ${layer.name}`}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="ae-btn ae-refresh-btn"
                    title="Refresh Target Layers"
                    aria-label="Refresh Target Layers"
                    disabled={busy}
                    onClick={() => void refreshTargetLayers(false)}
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
                  </button>
                </div>
              )}

              <div className="ae-align-layout">
                <div className="ae-align-xy">
                  <div
                    className="ae-anchor-grid"
                    role="group"
                    aria-label={gridMode === 'anchor' ? '9-Grid Anchor Mover' : '9-Grid Layer Aligner'}
                  >
                    {ANCHOR_GRID.map((cell) => {
                      const cellLabel = getGridCellLabel(gridMode, cell.posName);
                      return (
                        <button
                          key={cell.pos}
                          type="button"
                          className="ae-btn ae-anchor-btn"
                          title={cellLabel}
                          aria-label={cellLabel}
                          data-anchor={cell.pos}
                          disabled={busy}
                          onClick={() => handleGridAction(cell.pos)}
                        >
                          <AnchorCellIcon cx={cell.cx} cy={cell.cy} mode={gridMode} />
                        </button>
                      );
                    })}
                  </div>

                  <button
                    type="button"
                    className="ae-btn ae-bottom-btn"
                    title={getGridCellLabel(gridMode, 'Bottom')}
                    aria-label={getGridCellLabel(gridMode, 'Bottom')}
                    data-anchor="bottom"
                    disabled={busy}
                    onClick={() => handleGridAction('bottom')}
                  >
                    <AnchorCellIcon cx={12} cy={19} mode={gridMode} isBottom />
                    <span className="ae-btn-label">Bottom</span>
                  </button>
                </div>

                <div className="ae-z-col" role="group" aria-label="3D Z-Axis Alignment">
                  <span className="ae-z-header">3D</span>
                  {Z_ALIGN_OPTIONS.map((opt) => (
                    <button
                      key={opt.zAlign}
                      type="button"
                      className="ae-btn ae-z-btn"
                      title={
                        gridMode === 'anchor'
                          ? 'Select Comp, Selection, or Target mode for 3D Z alignment'
                          : opt.title
                      }
                      aria-label={opt.ariaLabel}
                      data-z-align={opt.zAlign}
                      disabled={zDisabled}
                      onClick={() => handleAlignZ(opt.zAlign)}
                    >
                      <ZAlignIcon zAlign={opt.zAlign} />
                      <span className="ae-btn-label">{opt.label}</span>
                    </button>
                  ))}
                  <input
                    type="number"
                    className="ae-input ae-input-num ae-z-spread-input"
                    value={zSpread}
                    step={10}
                    onChange={(e) => handleZSpreadChange(e.target.value)}
                    title="3D Z-Spread step offset per layer"
                    aria-label="Z-Spread"
                    placeholder="Z-Spread"
                    disabled={busy}
                  />
                </div>
              </div>

              <div className="ae-checkbox-strip" role="group" aria-label="Align Options">
                <label
                  className="ae-check-label"
                  title="Shift all existing keyframes instead of only current time"
                >
                  <input
                    type="checkbox"
                    className="ae-checkbox"
                    checked={keyMode}
                    disabled={busy}
                    onChange={(e) => handleKeyToggle(e.target.checked)}
                  />
                  <span>Key</span>
                </label>

                <label
                  className="ae-check-label"
                  title="Create Null controller(s) and parent aligned layers"
                >
                  <input
                    type="checkbox"
                    className="ae-checkbox"
                    checked={nullMode}
                    disabled={busy}
                    onChange={(e) => handleNullToggle(e.target.checked)}
                  />
                  <span>Null</span>
                </label>

                <label
                  className="ae-check-label"
                  title="Create one Null per layer instead of one shared Null"
                >
                  <input
                    type="checkbox"
                    className="ae-checkbox"
                    checked={forEachLayer}
                    disabled={busy}
                    onChange={(e) => handleForEachToggle(e.target.checked)}
                  />
                  <span>For Each Layer</span>
                </label>
              </div>

              <div className="ae-cti-bar" role="group" aria-label="CTI Stepper">
                <button
                  type="button"
                  className="ae-btn ae-cti-btn"
                  title="Step CTI Backward (Default: -1f | Ctrl: -10f | Alt: -1s | Shift: Prev Layer In | Meta: Comp Start)"
                  aria-label="Step CTI Backward"
                  disabled={busy}
                  onClick={(e) => handleCtiStep(-1, e)}
                >
                  <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M15 6l-6 6 6 6"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                <span className="ae-cti-indicator" title="Current Time Indicator Stepper" aria-hidden="true">
                  <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none">
                    <path
                      d="M7 4h10M7 20h10M8 4c0 4 4 6 4 8s-4 4-4 8M16 4c0 4-4 6-4 8s4 4 4 8"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>

                <button
                  type="button"
                  className="ae-btn ae-cti-btn"
                  title="Step CTI Forward (Default: +1f | Ctrl: +10f | Alt: +1s | Shift: Next Layer In | Meta: Comp End)"
                  aria-label="Step CTI Forward"
                  disabled={busy}
                  onClick={(e) => handleCtiStep(1, e)}
                >
                  <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <path
                      d="M9 6l6 6-6 6"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </button>

                <button
                  type="button"
                  className="ae-btn ae-cti-help-btn"
                  title="Modifiers: Click ±1f | Ctrl ±10f | Alt ±1s | Shift Prev/Next In | Win/Cmd Start/End"
                  aria-label="CTI Stepper Help"
                  aria-pressed={showCtiHelp}
                  onClick={() => setShowCtiHelp((prev) => !prev)}
                >
                  <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
                    <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.6" />
                    <path
                      d="M9.5 9.5a2.5 2.5 0 0 1 4.5 1.5c0 1.5-2 1.8-2 3.2"
                      stroke="currentColor"
                      strokeWidth="1.6"
                      strokeLinecap="round"
                    />
                    <circle cx="12" cy="17.2" r="0.9" fill="currentColor" />
                  </svg>
                </button>
              </div>

              {showCtiHelp && (
                <div className="ae-cti-help" data-testid="cti-help-text">
                  Click: ±1f · Ctrl: ±10f · Alt: ±1s · Shift: Prev/Next In · Meta: Comp Start/End
                </div>
              )}
            </div>
          )}

          {workspace === 'utilities' && utilitiesTab === 'comp' && (
            <CompToolsSection disabled={busy} onRunScript={handleRunScript} />
          )}

          {workspace === 'utilities' && utilitiesTab === 'layer' && (
            <LayerToolsSection
              disabled={busy}
              onRunScript={handleRunScript}
              onSyncStatus={handleSyncStatus}
              onInvalidInput={handleInvalidInput}
            />
          )}

          {workspace === 'utilities' && utilitiesTab === 'randomizer' && (
            <RandomizerSection
              disabled={busy}
              configStore={resolvedStore}
              onRunScript={runEvalAction}
              onInvalidInput={handleInvalidInput}
            />
          )}

          {workspace === 'toolbox' && <ToolboxSection activeTab={toolboxTab} />}
            </>
          )}

          <footer className="ae-footer">
            <span
              className={`ae-feedback ${feedback.ok ? 'ae-feedback-ok' : 'ae-feedback-err'}`}
              data-testid="ae-feedback"
            >
              {feedback.message}
            </span>
            {feedback.durationMs !== null && (
              <span className="ae-timing-badge" data-testid="ae-timing-badge">
                {`${feedback.durationMs}ms`}
              </span>
            )}
          </footer>
        </div>
      )}
    </section>
  );
}

export default FastLayerBar;
