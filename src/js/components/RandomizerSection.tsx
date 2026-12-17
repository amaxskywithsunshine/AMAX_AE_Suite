import { type ReactElement, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { type EvalResult } from '../lib/cepBridge';
import {
  type ConfigStore,
  type GradientPresetPref,
  type GradientStopPref,
  type RandomizerEffectPrefs,
  type RandomizerGradientPrefs,
  type RandomizerModePref,
  type RandomizerPrefs,
  type RandomizerTransformPrefs,
  getSharedConfigStore
} from '../lib/configStore';
import type {
  RandomEffectsOptions,
  RandomGradientOptions,
  RandomTransformOptions,
  RandomizerResultData
} from '../../jsx/ae/randomizer';

export interface RandomizerSectionProps {
  disabled: boolean;
  configStore?: ConfigStore;
  onRunScript: (script: string, label: string) => Promise<EvalResult<unknown>>;
  onInvalidInput?: (message: string) => void;
}

const DEFAULT_STOPS: GradientStopPref[] = [
  { pos: 0, hex: '#2d8ceb' },
  { pos: 1, hex: '#ff6b6b' }
];

const BUILTIN_GRADIENT_PRESETS: readonly GradientPresetPref[] = [
  {
    id: 'builtin:cyber-neon',
    name: 'Cyber Neon (Built-in)',
    stops: [
      { pos: 0, hex: '#00f5d4' },
      { pos: 0.5, hex: '#2d8ceb' },
      { pos: 1, hex: '#f15bb5' }
    ]
  },
  {
    id: 'builtin:sunset',
    name: 'Sunset Glow (Built-in)',
    stops: [
      { pos: 0, hex: '#ff512f' },
      { pos: 0.5, hex: '#f09819' },
      { pos: 1, hex: '#ffe259' }
    ]
  },
  {
    id: 'builtin:grayscale',
    name: 'Mono Ramp (Built-in)',
    stops: [
      { pos: 0, hex: '#18181b' },
      { pos: 1, hex: '#f4f4f5' }
    ]
  }
];

const DEFAULT_TRANSFORM_PREFS: Required<RandomizerTransformPrefs> = {
  target: 'position',
  valueMode: 'set',
  min: -100,
  max: 100,
  delta: 50,
  uniform: true,
  sizeTarget: 'scale',
  axisX: true,
  axisY: true,
  axisZ: false,
  minX: -100,
  maxX: 100,
  minY: -100,
  maxY: 100,
  minZ: -100,
  maxZ: 100
};

const DEFAULT_EFFECT_PREFS: Required<RandomizerEffectPrefs> = {
  valueMode: 'set',
  min: 0,
  max: 100,
  delta: 25,
  enable1D: true,
  enable2D: true,
  enable3D: true,
  linkAxes: false,
  crossLayerMatch: false,
  showAxisOverrides: false,
  minX: 0,
  maxX: 100,
  minY: 0,
  maxY: 100,
  minZ: 0,
  maxZ: 100
};

const DEFAULT_GRADIENT_PREFS: Required<Omit<RandomizerGradientPrefs, 'selectedPresetId'>> & {
  selectedPresetId?: string;
} = {
  target: 'shape_layers',
  samplingMode: 'smooth',
  spreadJitter: 0.1,
  shapeScope: 'both',
  shapeGranularity: 'per_group',
  includeDisabledVectors: false,
  textScope: 'fill',
  otherLayerMode: 'fill_effect',
  crossLayerMatch: false,
  selectedPresetId: undefined,
  activeStops: DEFAULT_STOPS.map((s) => ({ ...s }))
};

const DEFAULT_SEED = 1337;

function parseFiniteInput(raw: string, fallback: number): number {
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === '-' || trimmed === '.') {
    return fallback;
  }
  const num = Number(trimmed);
  return Number.isFinite(num) ? num : fallback;
}

function normalizeHexOrNull(raw: string): string | null {
  const trimmed = raw.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed[1]}${trimmed[1]}${trimmed[2]}${trimmed[2]}${trimmed[3]}${trimmed[3]}`.toLowerCase();
  }
  return null;
}

function buildCssLinearGradient(stops: readonly GradientStopPref[]): string {
  const sorted = [...stops].sort((a, b) => a.pos - b.pos);
  const parts = sorted.map((s) => `${s.hex} ${Math.round(Math.min(1, Math.max(0, s.pos)) * 100)}%`);
  return `linear-gradient(to right, ${parts.join(', ')})`;
}

function extractRandomizerSummary(result: EvalResult<unknown>): RandomizerResultData | null {
  if (!result.ok || !result.data || typeof result.data !== 'object') {
    return null;
  }
  const d = result.data as Partial<RandomizerResultData>;
  if (typeof d.applied !== 'number' || typeof d.skipped !== 'number') {
    return null;
  }
  return {
    mode: d.mode ?? 'transform',
    applied: d.applied,
    skipped: d.skipped,
    warnings: Array.isArray(d.warnings) ? d.warnings : [],
    seed: typeof d.seed === 'number' ? d.seed : DEFAULT_SEED
  };
}

interface AxisOverridesBlockProps {
  labelPrefix: string;
  valueMode: 'set' | 'offset';
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  minZ: number;
  maxZ: number;
  onChange: (axis: 'x' | 'y' | 'z', bound: 'min' | 'max', value: number) => void;
}

function AxisOverridesBlock({
  labelPrefix,
  valueMode,
  minX,
  maxX,
  minY,
  maxY,
  minZ,
  maxZ,
  onChange
}: AxisOverridesBlockProps): ReactElement {
  const rows: Array<{ axis: 'x' | 'y' | 'z'; label: string; minVal: number; maxVal: number }> = [
    { axis: 'x', label: 'X', minVal: minX, maxVal: maxX },
    { axis: 'y', label: 'Y', minVal: minY, maxVal: maxY },
    { axis: 'z', label: 'Z', minVal: minZ, maxVal: maxZ }
  ];

  return (
    <div className="ae-rand-axis-overrides" role="group" aria-label={`${labelPrefix} axis overrides`}>
      {rows.map((row) => (
        <div key={row.axis} className="ae-rand-axis-row">
          <span className="ae-rand-axis-tag">{row.label}</span>
          <input
            type="number"
            className="ae-input ae-input-num ae-rand-num-sm"
            aria-label={`${labelPrefix} ${row.label} ${valueMode === 'offset' ? 'Delta' : 'Min'}`}
            value={row.minVal}
            onChange={(e) => onChange(row.axis, 'min', parseFiniteInput(e.target.value, 0))}
          />
          {valueMode === 'set' && (
            <input
              type="number"
              className="ae-input ae-input-num ae-rand-num-sm"
              aria-label={`${labelPrefix} ${row.label} Max`}
              value={row.maxVal}
              onChange={(e) => onChange(row.axis, 'max', parseFiniteInput(e.target.value, 0))}
            />
          )}
        </div>
      ))}
    </div>
  );
}

/**
 * Compact Bolt CEP panel section for Parameter & Universal Effect Randomizer (`Utilities` -> `Random`).
 * Supports Mode A (General Transforms), Mode B (Universal 1D/2D/3D Effect Properties),
 * and Mode C (Gradient Color Randomizer), persisting settings atomically to `config.json`.
 */
export function RandomizerSection({
  disabled,
  configStore,
  onRunScript,
  onInvalidInput
}: RandomizerSectionProps): ReactElement {
  const resolvedStore = configStore ?? getSharedConfigStore();

  const [activeMode, setActiveMode] = useState<RandomizerModePref>('transform');
  const [seed, setSeed] = useState<number>(DEFAULT_SEED);
  const [keyMode, setKeyMode] = useState<boolean>(false);

  const [transformPrefs, setTransformPrefs] = useState<Required<RandomizerTransformPrefs>>(
    DEFAULT_TRANSFORM_PREFS
  );
  const [showTransformAxes, setShowTransformAxes] = useState<boolean>(false);

  const [effectPrefs, setEffectPrefs] = useState<Required<RandomizerEffectPrefs>>(DEFAULT_EFFECT_PREFS);

  const [gradientPrefs, setGradientPrefs] = useState(DEFAULT_GRADIENT_PREFS);
  const [userPresets, setUserPresets] = useState<GradientPresetPref[]>([]);
  const [presetNameInput, setPresetNameInput] = useState<string>('');
  const [paletteSwatches, setPaletteSwatches] = useState<string[]>([]);

  const [lastSummary, setLastSummary] = useState<RandomizerResultData | null>(null);

  // Prevents async initial readConfig() from overwriting fields the user edited immediately on mount.
  const dirtyFieldsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    let cancelled = false;
    dirtyFieldsRef.current.clear();

    void resolvedStore.readConfig().then((cfg) => {
      if (cancelled) {
        return;
      }
      setPaletteSwatches(cfg.palette.swatches);

      const rp = cfg.randomizerPrefs;
      if (!rp) {
        return;
      }
      if (rp.activeMode && !dirtyFieldsRef.current.has('activeMode')) {
        setActiveMode(rp.activeMode);
      }
      if (typeof rp.seed === 'number' && !dirtyFieldsRef.current.has('seed')) {
        setSeed(rp.seed);
      }
      if (typeof rp.key === 'boolean' && !dirtyFieldsRef.current.has('key')) {
        setKeyMode(rp.key);
      }
      if (rp.transform && !dirtyFieldsRef.current.has('transform')) {
        setTransformPrefs({ ...DEFAULT_TRANSFORM_PREFS, ...rp.transform });
      }
      if (rp.effect && !dirtyFieldsRef.current.has('effect')) {
        setEffectPrefs({ ...DEFAULT_EFFECT_PREFS, ...rp.effect });
      }
      if (rp.gradient && !dirtyFieldsRef.current.has('gradient')) {
        setGradientPrefs({
          ...DEFAULT_GRADIENT_PREFS,
          ...rp.gradient,
          activeStops:
            rp.gradient.activeStops && rp.gradient.activeStops.length >= 2
              ? rp.gradient.activeStops.map((s) => ({ ...s }))
              : DEFAULT_STOPS.map((s) => ({ ...s }))
        });
      }
      if (rp.gradients && !dirtyFieldsRef.current.has('gradients')) {
        setUserPresets(rp.gradients.map((p) => ({ ...p, stops: p.stops.map((s) => ({ ...s })) })));
      }
    });

    return () => {
      cancelled = true;
    };
  }, [resolvedStore]);

  const persistPrefs = useCallback(
    (dirtyKey: string, updater: (prev: RandomizerPrefs) => RandomizerPrefs): void => {
      dirtyFieldsRef.current.add(dirtyKey);
      void resolvedStore.updateConfig((current) => ({
        randomizerPrefs: updater(current.randomizerPrefs ?? {})
      }));
    },
    [resolvedStore]
  );

  const handleModeChange = (nextMode: RandomizerModePref): void => {
    setActiveMode(nextMode);
    persistPrefs('activeMode', (prev) => ({ ...prev, activeMode: nextMode }));
  };

  const handleSeedChange = (raw: string): void => {
    const nextSeed = Math.max(0, Math.floor(parseFiniteInput(raw, DEFAULT_SEED))) >>> 0;
    setSeed(nextSeed);
    persistPrefs('seed', (prev) => ({ ...prev, seed: nextSeed }));
  };

  const handleRerollSeed = (): void => {
    const nextSeed = (Math.floor(Math.random() * 0x7fffffff) + 1) >>> 0;
    setSeed(nextSeed);
    persistPrefs('seed', (prev) => ({ ...prev, seed: nextSeed }));
  };

  const handleKeyToggle = (checked: boolean): void => {
    setKeyMode(checked);
    persistPrefs('key', (prev) => ({ ...prev, key: checked }));
  };

  const updateTransform = (patch: Partial<RandomizerTransformPrefs>): void => {
    setTransformPrefs((prev) => {
      const next = { ...prev, ...patch };
      persistPrefs('transform', (rp) => ({ ...rp, transform: next }));
      return next;
    });
  };

  const updateEffect = (patch: Partial<RandomizerEffectPrefs>): void => {
    setEffectPrefs((prev) => {
      const next = { ...prev, ...patch };
      persistPrefs('effect', (rp) => ({ ...rp, effect: next }));
      return next;
    });
  };

  const updateGradient = (patch: Partial<RandomizerGradientPrefs>): void => {
    setGradientPrefs((prev) => {
      const next = { ...prev, ...patch };
      persistPrefs('gradient', (rp) => ({ ...rp, gradient: next }));
      return next;
    });
  };

  const updateTransformAxisOverride = (
    axis: 'x' | 'y' | 'z',
    bound: 'min' | 'max',
    val: number
  ): void => {
    if (axis === 'x') {
      updateTransform(bound === 'min' ? { minX: val } : { maxX: val });
    } else if (axis === 'y') {
      updateTransform(bound === 'min' ? { minY: val } : { maxY: val });
    } else {
      updateTransform(bound === 'min' ? { minZ: val } : { maxZ: val });
    }
  };

  const updateEffectAxisOverride = (
    axis: 'x' | 'y' | 'z',
    bound: 'min' | 'max',
    val: number
  ): void => {
    if (axis === 'x') {
      updateEffect(bound === 'min' ? { minX: val } : { maxX: val });
    } else if (axis === 'y') {
      updateEffect(bound === 'min' ? { minY: val } : { maxY: val });
    } else {
      updateEffect(bound === 'min' ? { minZ: val } : { maxZ: val });
    }
  };

  const executeRandomizer = async (script: string, label: string): Promise<void> => {
    const result = await onRunScript(script, label);
    const summary = extractRandomizerSummary(result);
    if (summary) {
      setLastSummary(summary);
    }
  };

  const handleApplyTransform = (): void => {
    const target = transformPrefs.target;
    const opts: RandomTransformOptions = {
      target,
      valueMode: transformPrefs.valueMode,
      min: transformPrefs.min,
      max: transformPrefs.max,
      delta: transformPrefs.delta,
      key: keyMode,
      seed
    };

    if (target === 'size_scale') {
      opts.uniform = transformPrefs.uniform;
      opts.sizeTarget = transformPrefs.sizeTarget;
    }

    if (
      target === 'position' ||
      target === 'orientation' ||
      target === 'anchor_point' ||
      (target === 'size_scale' && !transformPrefs.uniform)
    ) {
      opts.axes = {
        x: {
          enabled: transformPrefs.axisX,
          ...(showTransformAxes
            ? transformPrefs.valueMode === 'offset'
              ? { delta: transformPrefs.minX }
              : { min: transformPrefs.minX, max: transformPrefs.maxX }
            : {})
        },
        y: {
          enabled: transformPrefs.axisY,
          ...(showTransformAxes
            ? transformPrefs.valueMode === 'offset'
              ? { delta: transformPrefs.minY }
              : { min: transformPrefs.minY, max: transformPrefs.maxY }
            : {})
        },
        z: {
          enabled: transformPrefs.axisZ,
          ...(showTransformAxes
            ? transformPrefs.valueMode === 'offset'
              ? { delta: transformPrefs.minZ }
              : { min: transformPrefs.minZ, max: transformPrefs.maxZ }
            : {})
        }
      };
    }

    void executeRandomizer(
      `randomizer_applyTransform(${JSON.stringify(opts)})`,
      'Randomize Transform'
    );
  };

  const handleApplyEffects = (): void => {
    const opts: RandomEffectsOptions = {
      valueMode: effectPrefs.valueMode,
      min: effectPrefs.min,
      max: effectPrefs.max,
      delta: effectPrefs.delta,
      enable1D: effectPrefs.enable1D,
      enable2D: effectPrefs.enable2D,
      enable3D: effectPrefs.enable3D,
      linkAxes: effectPrefs.linkAxes,
      crossLayerMatch: effectPrefs.crossLayerMatch,
      key: keyMode,
      seed
    };

    if (effectPrefs.showAxisOverrides) {
      opts.axisOverrides =
        effectPrefs.valueMode === 'offset'
          ? {
              useOverrides: true,
              x: { delta: effectPrefs.minX },
              y: { delta: effectPrefs.minY },
              z: { delta: effectPrefs.minZ }
            }
          : {
              useOverrides: true,
              x: { min: effectPrefs.minX, max: effectPrefs.maxX },
              y: { min: effectPrefs.minY, max: effectPrefs.maxY },
              z: { min: effectPrefs.minZ, max: effectPrefs.maxZ }
            };
    }

    void executeRandomizer(
      `randomizer_applyEffects(${JSON.stringify(opts)})`,
      'Randomize Effects'
    );
  };

  const handleApplyGradient = (): void => {
    const stops = gradientPrefs.activeStops;
    if (stops.length < 2) {
      onInvalidInput?.('Gradient requires at least 2 valid color stops');
      return;
    }

    const opts: RandomGradientOptions = {
      stops,
      samplingMode: gradientPrefs.samplingMode,
      spreadJitter: gradientPrefs.spreadJitter,
      target: gradientPrefs.target,
      shapeScope: gradientPrefs.shapeScope,
      shapeGranularity: gradientPrefs.shapeGranularity,
      includeDisabledVectors: gradientPrefs.includeDisabledVectors,
      textScope: gradientPrefs.textScope,
      otherLayerMode: gradientPrefs.otherLayerMode,
      crossLayerMatch: gradientPrefs.crossLayerMatch,
      key: keyMode,
      seed
    };

    void executeRandomizer(
      `randomizer_applyGradient(${JSON.stringify(opts)})`,
      'Randomize Gradient'
    );
  };

  const handleStopPosChange = (index: number, raw: string): void => {
    const parsed = parseFiniteInput(raw, gradientPrefs.activeStops[index]?.pos ?? 0);
    const clamped = Math.min(1, Math.max(0, parsed));
    const nextStops = gradientPrefs.activeStops.map((s, idx) =>
      idx === index ? { ...s, pos: clamped } : s
    );
    updateGradient({ activeStops: nextStops });
  };

  const handleStopHexChange = (index: number, raw: string): void => {
    const normalized = normalizeHexOrNull(raw);
    if (!normalized) {
      return;
    }
    const nextStops = gradientPrefs.activeStops.map((s, idx) =>
      idx === index ? { ...s, hex: normalized } : s
    );
    updateGradient({ activeStops: nextStops });
  };

  const handleAddStop = (): void => {
    const sorted = [...gradientPrefs.activeStops].sort((a, b) => a.pos - b.pos);
    const last = sorted[sorted.length - 1];
    const prev = sorted[sorted.length - 2];
    const midPos =
      last && prev ? Math.round(((last.pos + prev.pos) / 2) * 100) / 100 : 0.5;
    const nextStops = [...gradientPrefs.activeStops, { pos: midPos, hex: '#ffffff' }];
    updateGradient({ activeStops: nextStops });
  };

  const handleRemoveStop = (index: number): void => {
    if (gradientPrefs.activeStops.length <= 2) {
      return;
    }
    const nextStops = gradientPrefs.activeStops.filter((_, idx) => idx !== index);
    updateGradient({ activeStops: nextStops });
  };

  const allPresets = useMemo(
    () => [...BUILTIN_GRADIENT_PRESETS, ...userPresets],
    [userPresets]
  );

  const handleSelectPreset = (presetId: string): void => {
    if (!presetId) {
      updateGradient({ selectedPresetId: undefined });
      return;
    }
    const found = allPresets.find((p) => p.id === presetId);
    if (!found) {
      return;
    }
    updateGradient({
      selectedPresetId: found.id,
      activeStops: found.stops.map((s) => ({ ...s }))
    });
  };

  const handleSavePreset = (): void => {
    const trimmed = presetNameInput.trim();
    if (!trimmed) {
      onInvalidInput?.('Enter a gradient preset name');
      return;
    }
    const id = `user:${trimmed.toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${Date.now()}`;
    const nextPreset: GradientPresetPref = {
      id,
      name: trimmed,
      stops: gradientPrefs.activeStops.map((s) => ({ ...s }))
    };
    const nextUserPresets = [...userPresets, nextPreset];
    setUserPresets(nextUserPresets);
    setPresetNameInput('');
    persistPrefs('gradients', (rp) => ({
      ...rp,
      gradients: nextUserPresets,
      gradient: { ...gradientPrefs, selectedPresetId: id }
    }));
    setGradientPrefs((prev) => ({ ...prev, selectedPresetId: id }));
  };

  const handleDeleteUserPreset = (): void => {
    const targetId = gradientPrefs.selectedPresetId;
    if (!targetId || targetId.startsWith('builtin:')) {
      return;
    }
    const nextUserPresets = userPresets.filter((p) => p.id !== targetId);
    setUserPresets(nextUserPresets);
    persistPrefs('gradients', (rp) => ({
      ...rp,
      gradients: nextUserPresets,
      gradient: { ...gradientPrefs, selectedPresetId: undefined }
    }));
    setGradientPrefs((prev) => ({ ...prev, selectedPresetId: undefined }));
  };

  const handleLoadFromPalette = (): void => {
    const valid = paletteSwatches
      .map((s) => normalizeHexOrNull(s))
      .filter((s): s is string => s !== null);
    if (valid.length < 2) {
      onInvalidInput?.('Add at least 2 palette swatches to load gradient');
      return;
    }
    const stops: GradientStopPref[] = valid.map((hex, i) => ({
      pos: Math.round((i / (valid.length - 1)) * 100) / 100,
      hex
    }));
    updateGradient({ selectedPresetId: undefined, activeStops: stops });
  };

  const transformRangeInvalid =
    transformPrefs.valueMode === 'set' && transformPrefs.min > transformPrefs.max;
  const effectRangeInvalid = effectPrefs.valueMode === 'set' && effectPrefs.min > effectPrefs.max;
  const showTransformAxisCheckboxes =
    transformPrefs.target === 'position' ||
    transformPrefs.target === 'orientation' ||
    transformPrefs.target === 'anchor_point' ||
    (transformPrefs.target === 'size_scale' && !transformPrefs.uniform);
  const canDeleteSelectedPreset =
    typeof gradientPrefs.selectedPresetId === 'string' &&
    !gradientPrefs.selectedPresetId.startsWith('builtin:') &&
    userPresets.some((p) => p.id === gradientPrefs.selectedPresetId);

  return (
    <div className="ae-rand-section" data-testid="randomizer-section">
      {/* Mode A / Mode B / Mode C switcher */}
      <div className="ae-mode-strip ae-rand-modes" role="group" aria-label="Randomizer Mode">
        {(
          [
            { id: 'transform', label: 'Transform', title: 'Mode A: General & Transform Parameters' },
            { id: 'effect', label: 'Effects', title: 'Mode B: Universal Selected Properties (1D/2D/3D)' },
            { id: 'gradient', label: 'Gradient', title: 'Mode C: Gradient Color Randomizer' }
          ] as const
        ).map((m) => {
          const active = activeMode === m.id;
          return (
            <button
              key={m.id}
              type="button"
              className={`ae-btn ae-mode-btn ${active ? 'ae-mode-btn-active' : ''}`}
              title={m.title}
              aria-label={`Randomizer ${m.label}`}
              aria-pressed={active}
              disabled={disabled}
              onClick={() => handleModeChange(m.id)}
            >
              <span className="ae-btn-label">{m.label}</span>
            </button>
          );
        })}
      </div>

      {/* Shared deterministic PRNG Seed + Re-roll + Keyframe mode */}
      <div className="ae-rand-seed-bar" role="group" aria-label="Seed and Keyframe Options">
        <label className="ae-rand-inline-field">
          <span className="ae-rand-field-lbl">Seed</span>
          <input
            type="number"
            className="ae-input ae-input-num ae-rand-seed-input"
            aria-label="Randomizer seed"
            value={seed}
            min={0}
            step={1}
            disabled={disabled}
            onChange={(e) => handleSeedChange(e.target.value)}
          />
        </label>

        <button
          type="button"
          className="ae-btn ae-rand-reroll-btn"
          title="Generate new random seed"
          aria-label="Re-roll seed"
          disabled={disabled}
          onClick={handleRerollSeed}
        >
          <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <rect x="4" y="4" width="16" height="16" rx="3" stroke="currentColor" strokeWidth="1.6" />
            <circle cx="9" cy="9" r="1.3" fill="currentColor" />
            <circle cx="15" cy="9" r="1.3" fill="currentColor" />
            <circle cx="12" cy="12" r="1.3" fill="currentColor" />
            <circle cx="9" cy="15" r="1.3" fill="currentColor" />
            <circle cx="15" cy="15" r="1.3" fill="currentColor" />
          </svg>
          <span>Re-roll</span>
        </button>

        <label
          className="ae-check-label"
          title="Mutate all existing keyframes (1..numKeys) instead of only CTI"
        >
          <input
            type="checkbox"
            className="ae-checkbox"
            aria-label="Randomizer Keyframes"
            checked={keyMode}
            disabled={disabled}
            onChange={(e) => handleKeyToggle(e.target.checked)}
          />
          <span>Key</span>
        </label>
      </div>

      {/* Mode A: General / Transforms */}
      {activeMode === 'transform' && (
        <div className="ae-rand-card" data-testid="randomizer-transform-panel">
          <div className="ae-rand-row-2">
            <select
              className="ae-select"
              aria-label="Transform target"
              value={transformPrefs.target}
              disabled={disabled}
              onChange={(e) =>
                updateTransform({ target: e.target.value as RandomizerTransformPrefs['target'] })
              }
            >
              <option value="size_scale">Size / Scale</option>
              <option value="position">Position</option>
              <option value="opacity">Opacity</option>
              <option value="rotation">Rotation</option>
              <option value="orientation">Orientation (3D)</option>
              <option value="anchor_point">Anchor Point</option>
            </select>

            <select
              className="ae-select"
              aria-label="Transform value mode"
              value={transformPrefs.valueMode}
              disabled={disabled}
              onChange={(e) =>
                updateTransform({ valueMode: e.target.value as RandomizerTransformPrefs['valueMode'] })
              }
            >
              <option value="set">Set [Min..Max]</option>
              <option value="offset">Offset (±Delta)</option>
            </select>
          </div>

          {transformPrefs.valueMode === 'set' ? (
            <div className="ae-rand-row-2">
              <label className="ae-rand-inline-field">
                <span className="ae-rand-field-lbl">Min</span>
                <input
                  type="number"
                  className="ae-input ae-input-num"
                  aria-label="Transform Min"
                  value={transformPrefs.min}
                  disabled={disabled}
                  onChange={(e) => updateTransform({ min: parseFiniteInput(e.target.value, 0) })}
                />
              </label>
              <label className="ae-rand-inline-field">
                <span className="ae-rand-field-lbl">Max</span>
                <input
                  type="number"
                  className="ae-input ae-input-num"
                  aria-label="Transform Max"
                  value={transformPrefs.max}
                  disabled={disabled}
                  onChange={(e) => updateTransform({ max: parseFiniteInput(e.target.value, 100) })}
                />
              </label>
            </div>
          ) : (
            <label className="ae-rand-inline-field">
              <span className="ae-rand-field-lbl">±Delta</span>
              <input
                type="number"
                className="ae-input ae-input-num"
                aria-label="Transform Delta"
                value={transformPrefs.delta}
                disabled={disabled}
                onChange={(e) => updateTransform({ delta: parseFiniteInput(e.target.value, 50) })}
              />
            </label>
          )}

          {transformRangeInvalid && (
            <div className="ae-rand-inline-warn" role="status">
              <span>Min &gt; Max (will swap cleanly)</span>
              <button
                type="button"
                className="ae-btn ae-rand-mini-btn"
                onClick={() =>
                  updateTransform({ min: transformPrefs.max, max: transformPrefs.min })
                }
              >
                Swap
              </button>
            </div>
          )}

          {transformPrefs.target === 'size_scale' && (
            <div className="ae-rand-row-2">
              <select
                className="ae-select"
                aria-label="Size target"
                value={transformPrefs.sizeTarget}
                disabled={disabled}
                onChange={(e) =>
                  updateTransform({
                    sizeTarget: e.target.value as RandomizerTransformPrefs['sizeTarget']
                  })
                }
              >
                <option value="scale">Layer Scale</option>
                <option value="shape_size">Shape Size</option>
                <option value="both">Scale + Shape Size</option>
              </select>

              <label className="ae-check-label">
                <input
                  type="checkbox"
                  className="ae-checkbox"
                  aria-label="Uniform Scale"
                  checked={transformPrefs.uniform}
                  disabled={disabled}
                  onChange={(e) => updateTransform({ uniform: e.target.checked })}
                />
                <span>Uniform</span>
              </label>
            </div>
          )}

          {showTransformAxisCheckboxes && (
            <div className="ae-checkbox-strip ae-rand-axes-bar">
              <label className="ae-check-label">
                <input
                  type="checkbox"
                  className="ae-checkbox"
                  aria-label="Transform Axis X"
                  checked={transformPrefs.axisX}
                  disabled={disabled}
                  onChange={(e) => updateTransform({ axisX: e.target.checked })}
                />
                <span>X</span>
              </label>
              <label className="ae-check-label">
                <input
                  type="checkbox"
                  className="ae-checkbox"
                  aria-label="Transform Axis Y"
                  checked={transformPrefs.axisY}
                  disabled={disabled}
                  onChange={(e) => updateTransform({ axisY: e.target.checked })}
                />
                <span>Y</span>
              </label>
              <label className="ae-check-label">
                <input
                  type="checkbox"
                  className="ae-checkbox"
                  aria-label="Transform Axis Z"
                  checked={transformPrefs.axisZ}
                  disabled={disabled}
                  onChange={(e) => updateTransform({ axisZ: e.target.checked })}
                />
                <span>Z (3D)</span>
              </label>
              <label className="ae-check-label">
                <input
                  type="checkbox"
                  className="ae-checkbox"
                  aria-label="Transform Per-Axis Bounds"
                  checked={showTransformAxes}
                  disabled={disabled}
                  onChange={(e) => setShowTransformAxes(e.target.checked)}
                />
                <span>Per-Axis</span>
              </label>
            </div>
          )}

          {showTransformAxisCheckboxes && showTransformAxes && (
            <AxisOverridesBlock
              labelPrefix="Transform"
              valueMode={transformPrefs.valueMode}
              minX={transformPrefs.minX}
              maxX={transformPrefs.maxX}
              minY={transformPrefs.minY}
              maxY={transformPrefs.maxY}
              minZ={transformPrefs.minZ}
              maxZ={transformPrefs.maxZ}
              onChange={updateTransformAxisOverride}
            />
          )}

          <button
            type="button"
            className="ae-btn ae-rand-apply-btn"
            title="Randomize Transform on selected layers"
            aria-label="Randomize Transform"
            disabled={disabled}
            onClick={handleApplyTransform}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M16 3h5v5M4 20L21 3M21 16v5h-5M15 15l6 6M4 4l5 5"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            <span>Randomize Transform</span>
          </button>
        </div>
      )}

      {/* Mode B: Universal Selected Properties (1D/2D/3D) */}
      {activeMode === 'effect' && (
        <div className="ae-rand-card" data-testid="randomizer-effect-panel">
          <div className="ae-checkbox-strip">
            <label className="ae-check-label">
              <input
                type="checkbox"
                className="ae-checkbox"
                aria-label="Enable 1D properties"
                checked={effectPrefs.enable1D}
                disabled={disabled}
                onChange={(e) => updateEffect({ enable1D: e.target.checked })}
              />
              <span>1D</span>
            </label>
            <label className="ae-check-label">
              <input
                type="checkbox"
                className="ae-checkbox"
                aria-label="Enable 2D properties"
                checked={effectPrefs.enable2D}
                disabled={disabled}
                onChange={(e) => updateEffect({ enable2D: e.target.checked })}
              />
              <span>2D</span>
            </label>
            <label className="ae-check-label">
              <input
                type="checkbox"
                className="ae-checkbox"
                aria-label="Enable 3D properties"
                checked={effectPrefs.enable3D}
                disabled={disabled}
                onChange={(e) => updateEffect({ enable3D: e.target.checked })}
              />
              <span>3D</span>
            </label>
          </div>

          <select
            className="ae-select"
            aria-label="Effect value mode"
            value={effectPrefs.valueMode}
            disabled={disabled}
            onChange={(e) =>
              updateEffect({ valueMode: e.target.value as RandomizerEffectPrefs['valueMode'] })
            }
          >
            <option value="set">Set [Min..Max]</option>
            <option value="offset">Offset (±Delta)</option>
          </select>

          {effectPrefs.valueMode === 'set' ? (
            <div className="ae-rand-row-2">
              <label className="ae-rand-inline-field">
                <span className="ae-rand-field-lbl">Min</span>
                <input
                  type="number"
                  className="ae-input ae-input-num"
                  aria-label="Effect Min"
                  value={effectPrefs.min}
                  disabled={disabled}
                  onChange={(e) => updateEffect({ min: parseFiniteInput(e.target.value, 0) })}
                />
              </label>
              <label className="ae-rand-inline-field">
                <span className="ae-rand-field-lbl">Max</span>
                <input
                  type="number"
                  className="ae-input ae-input-num"
                  aria-label="Effect Max"
                  value={effectPrefs.max}
                  disabled={disabled}
                  onChange={(e) => updateEffect({ max: parseFiniteInput(e.target.value, 100) })}
                />
              </label>
            </div>
          ) : (
            <label className="ae-rand-inline-field">
              <span className="ae-rand-field-lbl">±Delta</span>
              <input
                type="number"
                className="ae-input ae-input-num"
                aria-label="Effect Delta"
                value={effectPrefs.delta}
                disabled={disabled}
                onChange={(e) => updateEffect({ delta: parseFiniteInput(e.target.value, 25) })}
              />
            </label>
          )}

          {effectRangeInvalid && (
            <div className="ae-rand-inline-warn" role="status">
              <span>Min &gt; Max (will swap cleanly)</span>
              <button
                type="button"
                className="ae-btn ae-rand-mini-btn"
                onClick={() => updateEffect({ min: effectPrefs.max, max: effectPrefs.min })}
              >
                Swap
              </button>
            </div>
          )}

          <div className="ae-checkbox-strip">
            <label className="ae-check-label" title="Use one sampled scalar across X/Y/Z axes">
              <input
                type="checkbox"
                className="ae-checkbox"
                aria-label="Link Axes"
                checked={effectPrefs.linkAxes}
                disabled={disabled}
                onChange={(e) => updateEffect({ linkAxes: e.target.checked })}
              />
              <span>Link Axes</span>
            </label>
            <label
              className="ae-check-label"
              title="Apply matching property path across all selected layers"
            >
              <input
                type="checkbox"
                className="ae-checkbox"
                aria-label="Effect Cross-Layer Match"
                checked={effectPrefs.crossLayerMatch}
                disabled={disabled}
                onChange={(e) => updateEffect({ crossLayerMatch: e.target.checked })}
              />
              <span>Cross-Layer</span>
            </label>
            <label className="ae-check-label">
              <input
                type="checkbox"
                className="ae-checkbox"
                aria-label="Effect Axis Overrides"
                checked={effectPrefs.showAxisOverrides}
                disabled={disabled}
                onChange={(e) => updateEffect({ showAxisOverrides: e.target.checked })}
              />
              <span>X/Y/Z</span>
            </label>
          </div>

          {effectPrefs.showAxisOverrides && (
            <AxisOverridesBlock
              labelPrefix="Effect"
              valueMode={effectPrefs.valueMode}
              minX={effectPrefs.minX}
              maxX={effectPrefs.maxX}
              minY={effectPrefs.minY}
              maxY={effectPrefs.maxY}
              minZ={effectPrefs.minZ}
              maxZ={effectPrefs.maxZ}
              onChange={updateEffectAxisOverride}
            />
          )}

          <button
            type="button"
            className="ae-btn ae-rand-apply-btn"
            title="Randomize selected numeric properties in After Effects"
            aria-label="Randomize Effects"
            disabled={disabled}
            onClick={handleApplyEffects}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <path
                d="M4 7h16M4 12h16M4 17h16"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
              />
              <circle cx="9" cy="7" r="2" fill="currentColor" />
              <circle cx="15" cy="12" r="2" fill="currentColor" />
              <circle cx="11" cy="17" r="2" fill="currentColor" />
            </svg>
            <span>Randomize Effects</span>
          </button>
        </div>
      )}

      {/* Mode C: Gradient Color Randomizer */}
      {activeMode === 'gradient' && (
        <div className="ae-rand-card" data-testid="randomizer-gradient-panel">
          <div
            className="ae-rand-grad-bar"
            data-testid="gradient-preview-bar"
            style={{ background: buildCssLinearGradient(gradientPrefs.activeStops) }}
            aria-label="Gradient preview"
          />

          {/* Preset selector + save/delete/palette hook */}
          <div className="ae-rand-preset-row">
            <select
              className="ae-select"
              aria-label="Gradient preset"
              value={gradientPrefs.selectedPresetId ?? ''}
              disabled={disabled}
              onChange={(e) => handleSelectPreset(e.target.value)}
            >
              <option value="">Custom Stops</option>
              {allPresets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="ae-btn ae-rand-mini-btn"
              title="Delete selected user gradient preset"
              aria-label="Delete gradient preset"
              disabled={disabled || !canDeleteSelectedPreset}
              onClick={handleDeleteUserPreset}
            >
              Del
            </button>
            <button
              type="button"
              className="ae-btn ae-rand-mini-btn"
              title={
                paletteSwatches.length >= 2
                  ? 'Load stops from Master Palette swatches'
                  : 'Requires 2+ saved Palette swatches'
              }
              aria-label="Load gradient from palette"
              disabled={disabled || paletteSwatches.length < 2}
              onClick={handleLoadFromPalette}
            >
              Palette
            </button>
          </div>

          <div className="ae-rand-save-row">
            <input
              type="text"
              className="ae-input"
              aria-label="New gradient preset name"
              placeholder="Preset name..."
              value={presetNameInput}
              disabled={disabled}
              onChange={(e) => setPresetNameInput(e.target.value)}
            />
            <button
              type="button"
              className="ae-btn ae-rand-mini-btn"
              aria-label="Save gradient preset"
              disabled={disabled}
              onClick={handleSavePreset}
            >
              Save
            </button>
          </div>

          {/* Interactive Stop List */}
          <div className="ae-rand-stops" role="group" aria-label="Gradient Stops">
            {gradientPrefs.activeStops.map((stop, idx) => (
              <div key={idx} className="ae-rand-stop-row">
                <input
                  type="color"
                  className="ae-rand-color-swatch"
                  aria-label={`Stop ${idx + 1} color`}
                  value={stop.hex}
                  disabled={disabled}
                  onChange={(e) => handleStopHexChange(idx, e.target.value)}
                />
                <input
                  type="text"
                  className="ae-input ae-rand-hex-input"
                  aria-label={`Stop ${idx + 1} hex`}
                  defaultValue={stop.hex}
                  key={`${idx}-${stop.hex}`}
                  disabled={disabled}
                  onBlur={(e) => handleStopHexChange(idx, e.target.value)}
                />
                <input
                  type="number"
                  className="ae-input ae-input-num ae-rand-pos-input"
                  aria-label={`Stop ${idx + 1} position`}
                  min={0}
                  max={1}
                  step={0.05}
                  value={stop.pos}
                  disabled={disabled}
                  onChange={(e) => handleStopPosChange(idx, e.target.value)}
                />
                <button
                  type="button"
                  className="ae-btn ae-rand-mini-btn"
                  aria-label={`Remove stop ${idx + 1}`}
                  disabled={disabled || gradientPrefs.activeStops.length <= 2}
                  onClick={() => handleRemoveStop(idx)}
                >
                  ×
                </button>
              </div>
            ))}
            <button
              type="button"
              className="ae-btn ae-rand-mini-btn"
              aria-label="Add gradient stop"
              disabled={disabled}
              onClick={handleAddStop}
            >
              + Add Stop
            </button>
          </div>

          {/* Sampling Mode + Target */}
          <div className="ae-rand-row-2">
            <select
              className="ae-select"
              aria-label="Gradient sampling mode"
              value={gradientPrefs.samplingMode}
              disabled={disabled}
              onChange={(e) =>
                updateGradient({
                  samplingMode: e.target.value as RandomizerGradientPrefs['samplingMode']
                })
              }
            >
              <option value="smooth">Smooth</option>
              <option value="stops_only">Stops Only</option>
              <option value="spread">Spread</option>
            </select>

            <select
              className="ae-select"
              aria-label="Gradient target"
              value={gradientPrefs.target}
              disabled={disabled}
              onChange={(e) =>
                updateGradient({ target: e.target.value as RandomizerGradientPrefs['target'] })
              }
            >
              <option value="selected_color_props">Selected Color Props</option>
              <option value="shape_layers">Shape Layers</option>
              <option value="text_layers">Text Layers</option>
              <option value="other_layers">Other Layers</option>
            </select>
          </div>

          {gradientPrefs.samplingMode === 'spread' && (
            <label className="ae-rand-inline-field">
              <span className="ae-rand-field-lbl">Jitter (0–0.5)</span>
              <input
                type="number"
                className="ae-input ae-input-num"
                aria-label="Spread jitter"
                min={0}
                max={0.5}
                step={0.05}
                value={gradientPrefs.spreadJitter}
                disabled={disabled}
                onChange={(e) =>
                  updateGradient({
                    spreadJitter: Math.min(0.5, Math.max(0, parseFiniteInput(e.target.value, 0)))
                  })
                }
              />
            </label>
          )}

          {gradientPrefs.target === 'selected_color_props' && (
            <div className="ae-checkbox-strip">
              <label className="ae-check-label">
                <input
                  type="checkbox"
                  className="ae-checkbox"
                  aria-label="Gradient Cross-Layer Match"
                  checked={gradientPrefs.crossLayerMatch}
                  disabled={disabled}
                  onChange={(e) => updateGradient({ crossLayerMatch: e.target.checked })}
                />
                <span>Cross-Layer Match</span>
              </label>
            </div>
          )}

          {gradientPrefs.target === 'shape_layers' && (
            <div className="ae-rand-subopts">
              <div className="ae-rand-row-2">
                <select
                  className="ae-select"
                  aria-label="Shape color scope"
                  value={gradientPrefs.shapeScope}
                  disabled={disabled}
                  onChange={(e) =>
                    updateGradient({
                      shapeScope: e.target.value as RandomizerGradientPrefs['shapeScope']
                    })
                  }
                >
                  <option value="fill">Fill Only</option>
                  <option value="stroke">Stroke Only</option>
                  <option value="both">Fill + Stroke</option>
                </select>

                <select
                  className="ae-select"
                  aria-label="Shape color granularity"
                  value={gradientPrefs.shapeGranularity}
                  disabled={disabled}
                  onChange={(e) =>
                    updateGradient({
                      shapeGranularity:
                        e.target.value as RandomizerGradientPrefs['shapeGranularity']
                    })
                  }
                >
                  <option value="per_group">Per Shape Group</option>
                  <option value="per_layer">Per Layer</option>
                </select>
              </div>
              <label className="ae-check-label">
                <input
                  type="checkbox"
                  className="ae-checkbox"
                  aria-label="Include disabled vectors"
                  checked={gradientPrefs.includeDisabledVectors}
                  disabled={disabled}
                  onChange={(e) => updateGradient({ includeDisabledVectors: e.target.checked })}
                />
                <span>Include Disabled Fill/Stroke</span>
              </label>
            </div>
          )}

          {gradientPrefs.target === 'text_layers' && (
            <select
              className="ae-select"
              aria-label="Text color scope"
              value={gradientPrefs.textScope}
              disabled={disabled}
              onChange={(e) =>
                updateGradient({ textScope: e.target.value as RandomizerGradientPrefs['textScope'] })
              }
            >
              <option value="fill">Text Fill</option>
              <option value="stroke">Text Stroke</option>
              <option value="both">Text Fill + Stroke</option>
            </select>
          )}

          {gradientPrefs.target === 'other_layers' && (
            <select
              className="ae-select"
              aria-label="Other layer color mode"
              value={gradientPrefs.otherLayerMode}
              disabled={disabled}
              onChange={(e) =>
                updateGradient({
                  otherLayerMode: e.target.value as RandomizerGradientPrefs['otherLayerMode']
                })
              }
            >
              <option value="fill_effect">Generate &gt; Fill Effect (Safe)</option>
              <option value="solid_source">Solid mainSource.color</option>
            </select>
          )}

          <button
            type="button"
            className="ae-btn ae-rand-apply-btn"
            title="Apply Gradient Color Randomizer"
            aria-label="Randomize Gradient"
            disabled={disabled}
            onClick={handleApplyGradient}
          >
            <svg className="ae-icon ae-icon-sm" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <rect x="4" y="5" width="16" height="14" rx="2" stroke="currentColor" strokeWidth="1.6" />
              <path d="M8 15l4-6 4 6H8z" fill="currentColor" fillOpacity="0.8" />
            </svg>
            <span>Randomize Gradient</span>
          </button>
        </div>
      )}

      {/* Applied / Skipped / Warnings summary */}
      {lastSummary && (
        <div className="ae-rand-summary" data-testid="randomizer-summary" role="status">
          <div className="ae-rand-summary-counts">
            <span>{`Applied: ${lastSummary.applied}`}</span>
            <span>{`Skipped: ${lastSummary.skipped}`}</span>
            <span>{`Seed: ${lastSummary.seed}`}</span>
          </div>
          {lastSummary.warnings.length > 0 && (
            <ul className="ae-rand-warnings">
              {lastSummary.warnings.map((w, i) => (
                <li key={i}>{w}</li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export default RandomizerSection;
