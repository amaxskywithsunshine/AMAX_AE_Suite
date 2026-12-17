export type AlignModePref = 'anchor' | 'comp' | 'selection' | 'target';

export interface AlignPrefs {
  mode: AlignModePref;
  key: boolean;
  nullMode: boolean;
  forEachLayer: boolean;
  zSpread: number;
}

export interface FxConsoleConfig {
  pinnedIds: string[];
  aliases: Record<string, string>;
}

export interface PaletteConfig {
  swatches: string[];
}

export interface CustomCurvePreset {
  id: string;
  name: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

export interface KeybindPrefs {
  fxConsole?: string;
  alignCenter?: string;
}

export type RandomizerModePref = 'transform' | 'effect' | 'gradient';
export type RandomizerTransformTargetPref =
  | 'size_scale'
  | 'position'
  | 'opacity'
  | 'rotation'
  | 'orientation'
  | 'anchor_point';
export type RandomizerValueModePref = 'set' | 'offset';
export type RandomizerSizeTargetPref = 'scale' | 'shape_size' | 'both';
export type RandomizerGradientTargetPref =
  | 'selected_color_props'
  | 'shape_layers'
  | 'text_layers'
  | 'other_layers';
export type RandomizerGradientSamplingModePref = 'smooth' | 'stops_only' | 'spread';
export type RandomizerShapeColorScopePref = 'fill' | 'stroke' | 'both';
export type RandomizerShapeColorGranularityPref = 'per_layer' | 'per_group';
export type RandomizerOtherLayerColorModePref = 'fill_effect' | 'solid_source';

export interface GradientStopPref {
  pos: number; // clamped 0..1
  hex: string; // normalized #rrggbb
}

export interface GradientPresetPref {
  id: string;
  name: string;
  stops: GradientStopPref[]; // min 2 stops
}

export interface RandomizerTransformPrefs {
  target?: RandomizerTransformTargetPref;
  valueMode?: RandomizerValueModePref;
  min?: number;
  max?: number;
  delta?: number;
  uniform?: boolean;
  sizeTarget?: RandomizerSizeTargetPref;
  axisX?: boolean;
  axisY?: boolean;
  axisZ?: boolean;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  minZ?: number;
  maxZ?: number;
}

export interface RandomizerEffectPrefs {
  valueMode?: RandomizerValueModePref;
  min?: number;
  max?: number;
  delta?: number;
  enable1D?: boolean;
  enable2D?: boolean;
  enable3D?: boolean;
  linkAxes?: boolean;
  crossLayerMatch?: boolean;
  showAxisOverrides?: boolean;
  minX?: number;
  maxX?: number;
  minY?: number;
  maxY?: number;
  minZ?: number;
  maxZ?: number;
}

export interface RandomizerGradientPrefs {
  target?: RandomizerGradientTargetPref;
  samplingMode?: RandomizerGradientSamplingModePref;
  spreadJitter?: number;
  shapeScope?: RandomizerShapeColorScopePref;
  shapeGranularity?: RandomizerShapeColorGranularityPref;
  includeDisabledVectors?: boolean;
  textScope?: RandomizerShapeColorScopePref;
  otherLayerMode?: RandomizerOtherLayerColorModePref;
  crossLayerMatch?: boolean;
  selectedPresetId?: string;
  activeStops?: GradientStopPref[];
}

export interface RandomizerPrefs {
  activeMode?: RandomizerModePref;
  seed?: number;
  key?: boolean;
  transform?: RandomizerTransformPrefs;
  effect?: RandomizerEffectPrefs;
  gradient?: RandomizerGradientPrefs;
  gradients?: GradientPresetPref[];
}

export interface SuiteConfigV1 {
  schemaVersion: 1;
  alignPrefs: AlignPrefs;
  fxConsole: FxConsoleConfig;
  palette: PaletteConfig;
  customCurves: CustomCurvePreset[];
  keybinds?: KeybindPrefs;
  randomizerPrefs?: RandomizerPrefs;
}

export type PortablePresetType = 'kinetic_text' | 'value_graph' | 'cloner';

export interface PresetSchemaV1 {
  schemaVersion: 1;
  presetType: PortablePresetType;
  id: string;
  name: string;
  category: string;
  tags: string[];
  params: Record<string, unknown>;
  keyframes: Array<Record<string, unknown>>;
}

export type PresetValidationResult =
  | { valid: true; preset: PresetSchemaV1; errors: [] }
  | { valid: false; preset: null; errors: string[] };

export interface FsStatLike {
  mtimeMs: number;
}

export interface FsLike {
  existsSync(path: string): boolean;
  readFileSync(path: string, encoding: 'utf8'): string;
  writeFileSync(path: string, data: string, encoding?: 'utf8'): void;
  mkdirSync(path: string, options?: { recursive?: boolean }): unknown;
  renameSync(oldPath: string, newPath: string): void;
  unlinkSync?(path: string): void;
  openSync?(path: string, flags: string): number;
  closeSync?(fd: number): void;
  statSync?(path: string): FsStatLike;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export interface ConfigStoreOptions {
  configPath?: string;
  fsImpl?: FsLike | null;
  storage?: StorageLike | null;
  storageKey?: string;
  processPid?: number;
}

export const DEFAULT_SUITE_CONFIG: SuiteConfigV1 = {
  schemaVersion: 1,
  alignPrefs: {
    mode: 'anchor',
    key: false,
    nullMode: false,
    forEachLayer: false,
    zSpread: 0
  },
  fxConsole: {
    pinnedIds: [],
    aliases: {}
  },
  palette: {
    swatches: []
  },
  customCurves: []
};

const VALID_ALIGN_MODES: readonly AlignModePref[] = ['anchor', 'comp', 'selection', 'target'];
const VALID_PRESET_TYPES: readonly PortablePresetType[] = [
  'kinetic_text',
  'value_graph',
  'cloner'
];
const VALID_RANDOMIZER_MODES: readonly RandomizerModePref[] = ['transform', 'effect', 'gradient'];
const VALID_RANDOMIZER_TRANSFORM_TARGETS: readonly RandomizerTransformTargetPref[] = [
  'size_scale',
  'position',
  'opacity',
  'rotation',
  'orientation',
  'anchor_point'
];
const VALID_RANDOMIZER_VALUE_MODES: readonly RandomizerValueModePref[] = ['set', 'offset'];
const VALID_RANDOMIZER_SIZE_TARGETS: readonly RandomizerSizeTargetPref[] = [
  'scale',
  'shape_size',
  'both'
];
const VALID_RANDOMIZER_GRADIENT_TARGETS: readonly RandomizerGradientTargetPref[] = [
  'selected_color_props',
  'shape_layers',
  'text_layers',
  'other_layers'
];
const VALID_RANDOMIZER_SAMPLING_MODES: readonly RandomizerGradientSamplingModePref[] = [
  'smooth',
  'stops_only',
  'spread'
];
const VALID_RANDOMIZER_COLOR_SCOPES: readonly RandomizerShapeColorScopePref[] = [
  'fill',
  'stroke',
  'both'
];
const VALID_RANDOMIZER_SHAPE_GRANULARITIES: readonly RandomizerShapeColorGranularityPref[] = [
  'per_layer',
  'per_group'
];
const VALID_RANDOMIZER_OTHER_LAYER_MODES: readonly RandomizerOtherLayerColorModePref[] = [
  'fill_effect',
  'solid_source'
];
const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const LOCK_STALE_MS = 5000;
const LOCK_TIMEOUT_MS = 6000;
const LOCK_RETRY_DELAY_MS = 10;
const SHARED_WRITE_QUEUES = new Map<string, Promise<void>>();

function delayMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function normalizeQueuePath(filePath: string): string {
  const normalized = filePath.replace(/\\/g, '/').replace(/\/+/g, '/');
  const isWin = typeof process !== 'undefined' && process.platform === 'win32';
  return isWin ? normalized.toLowerCase() : normalized;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function normalizeFiniteNumber(value: unknown): number | undefined {
  if (!isFiniteNumber(value)) {
    return undefined;
  }
  return value === 0 ? 0 : value;
}

function pickEnum<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  return undefined;
}

function normalizeHexColor(value: unknown): string | null {
  if (typeof value !== 'string') {
    return null;
  }
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase();
  }
  return null;
}

function normalizeGradientStop(raw: unknown): GradientStopPref | null {
  if (!isRecord(raw) || !isFiniteNumber(raw.pos)) {
    return null;
  }
  const hex = normalizeHexColor(raw.hex);
  if (!hex) {
    return null;
  }
  const clamped = Math.min(1, Math.max(0, raw.pos));
  return {
    pos: clamped === 0 ? 0 : clamped,
    hex
  };
}

function normalizeGradientStops(raw: unknown): GradientStopPref[] | undefined {
  if (!Array.isArray(raw)) {
    return undefined;
  }
  const stops: GradientStopPref[] = [];
  for (const item of raw) {
    const stop = normalizeGradientStop(item);
    if (stop) {
      stops.push(stop);
    }
  }
  return stops.length >= 2 ? stops : undefined;
}

function normalizeGradientPreset(raw: unknown): GradientPresetPref | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.name !== 'string') {
    return null;
  }
  const id = raw.id.trim();
  const name = raw.name.trim();
  if (id.length === 0 || name.length === 0) {
    return null;
  }
  const stops = normalizeGradientStops(raw.stops);
  if (!stops) {
    return null;
  }
  return { id, name, stops };
}

function normalizeRandomizerTransformPrefs(raw: unknown): RandomizerTransformPrefs | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const out: RandomizerTransformPrefs = {};
  const target = pickEnum(raw.target, VALID_RANDOMIZER_TRANSFORM_TARGETS);
  if (target !== undefined) out.target = target;
  const valueMode = pickEnum(raw.valueMode, VALID_RANDOMIZER_VALUE_MODES);
  if (valueMode !== undefined) out.valueMode = valueMode;
  const min = normalizeFiniteNumber(raw.min);
  if (min !== undefined) out.min = min;
  const max = normalizeFiniteNumber(raw.max);
  if (max !== undefined) out.max = max;
  const delta = normalizeFiniteNumber(raw.delta);
  if (delta !== undefined) out.delta = delta;
  if (typeof raw.uniform === 'boolean') out.uniform = raw.uniform;
  const sizeTarget = pickEnum(raw.sizeTarget, VALID_RANDOMIZER_SIZE_TARGETS);
  if (sizeTarget !== undefined) out.sizeTarget = sizeTarget;
  if (typeof raw.axisX === 'boolean') out.axisX = raw.axisX;
  if (typeof raw.axisY === 'boolean') out.axisY = raw.axisY;
  if (typeof raw.axisZ === 'boolean') out.axisZ = raw.axisZ;
  const minX = normalizeFiniteNumber(raw.minX);
  if (minX !== undefined) out.minX = minX;
  const maxX = normalizeFiniteNumber(raw.maxX);
  if (maxX !== undefined) out.maxX = maxX;
  const minY = normalizeFiniteNumber(raw.minY);
  if (minY !== undefined) out.minY = minY;
  const maxY = normalizeFiniteNumber(raw.maxY);
  if (maxY !== undefined) out.maxY = maxY;
  const minZ = normalizeFiniteNumber(raw.minZ);
  if (minZ !== undefined) out.minZ = minZ;
  const maxZ = normalizeFiniteNumber(raw.maxZ);
  if (maxZ !== undefined) out.maxZ = maxZ;

  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeRandomizerEffectPrefs(raw: unknown): RandomizerEffectPrefs | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const out: RandomizerEffectPrefs = {};
  const valueMode = pickEnum(raw.valueMode, VALID_RANDOMIZER_VALUE_MODES);
  if (valueMode !== undefined) out.valueMode = valueMode;
  const min = normalizeFiniteNumber(raw.min);
  if (min !== undefined) out.min = min;
  const max = normalizeFiniteNumber(raw.max);
  if (max !== undefined) out.max = max;
  const delta = normalizeFiniteNumber(raw.delta);
  if (delta !== undefined) out.delta = delta;
  if (typeof raw.enable1D === 'boolean') out.enable1D = raw.enable1D;
  if (typeof raw.enable2D === 'boolean') out.enable2D = raw.enable2D;
  if (typeof raw.enable3D === 'boolean') out.enable3D = raw.enable3D;
  if (typeof raw.linkAxes === 'boolean') out.linkAxes = raw.linkAxes;
  if (typeof raw.crossLayerMatch === 'boolean') out.crossLayerMatch = raw.crossLayerMatch;
  if (typeof raw.showAxisOverrides === 'boolean') out.showAxisOverrides = raw.showAxisOverrides;
  const minX = normalizeFiniteNumber(raw.minX);
  if (minX !== undefined) out.minX = minX;
  const maxX = normalizeFiniteNumber(raw.maxX);
  if (maxX !== undefined) out.maxX = maxX;
  const minY = normalizeFiniteNumber(raw.minY);
  if (minY !== undefined) out.minY = minY;
  const maxY = normalizeFiniteNumber(raw.maxY);
  if (maxY !== undefined) out.maxY = maxY;
  const minZ = normalizeFiniteNumber(raw.minZ);
  if (minZ !== undefined) out.minZ = minZ;
  const maxZ = normalizeFiniteNumber(raw.maxZ);
  if (maxZ !== undefined) out.maxZ = maxZ;

  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeRandomizerGradientPrefs(raw: unknown): RandomizerGradientPrefs | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const out: RandomizerGradientPrefs = {};
  const target = pickEnum(raw.target, VALID_RANDOMIZER_GRADIENT_TARGETS);
  if (target !== undefined) out.target = target;
  const samplingMode = pickEnum(raw.samplingMode, VALID_RANDOMIZER_SAMPLING_MODES);
  if (samplingMode !== undefined) out.samplingMode = samplingMode;
  if (isFiniteNumber(raw.spreadJitter)) {
    const clampedJitter = Math.min(0.5, Math.max(0, raw.spreadJitter));
    out.spreadJitter = clampedJitter === 0 ? 0 : clampedJitter;
  }
  const shapeScope = pickEnum(raw.shapeScope, VALID_RANDOMIZER_COLOR_SCOPES);
  if (shapeScope !== undefined) out.shapeScope = shapeScope;
  const shapeGranularity = pickEnum(raw.shapeGranularity, VALID_RANDOMIZER_SHAPE_GRANULARITIES);
  if (shapeGranularity !== undefined) out.shapeGranularity = shapeGranularity;
  if (typeof raw.includeDisabledVectors === 'boolean') {
    out.includeDisabledVectors = raw.includeDisabledVectors;
  }
  const textScope = pickEnum(raw.textScope, VALID_RANDOMIZER_COLOR_SCOPES);
  if (textScope !== undefined) out.textScope = textScope;
  const otherLayerMode = pickEnum(raw.otherLayerMode, VALID_RANDOMIZER_OTHER_LAYER_MODES);
  if (otherLayerMode !== undefined) out.otherLayerMode = otherLayerMode;
  if (typeof raw.crossLayerMatch === 'boolean') out.crossLayerMatch = raw.crossLayerMatch;
  if (typeof raw.selectedPresetId === 'string') {
    const trimmed = raw.selectedPresetId.trim();
    if (trimmed.length > 0) {
      out.selectedPresetId = trimmed;
    }
  }
  const activeStops = normalizeGradientStops(raw.activeStops);
  if (activeStops !== undefined) {
    out.activeStops = activeStops;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function normalizeRandomizerPrefs(raw: unknown): RandomizerPrefs | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const out: RandomizerPrefs = {};
  const activeMode = pickEnum(raw.activeMode, VALID_RANDOMIZER_MODES);
  if (activeMode !== undefined) out.activeMode = activeMode;
  if (isFiniteNumber(raw.seed)) {
    out.seed = Math.floor(raw.seed) >>> 0;
  }
  if (typeof raw.key === 'boolean') out.key = raw.key;

  const transform = normalizeRandomizerTransformPrefs(raw.transform);
  if (transform !== undefined) out.transform = transform;

  const effect = normalizeRandomizerEffectPrefs(raw.effect);
  if (effect !== undefined) out.effect = effect;

  const gradient = normalizeRandomizerGradientPrefs(raw.gradient);
  if (gradient !== undefined) out.gradient = gradient;

  if (Array.isArray(raw.gradients)) {
    const seenIds = new Set<string>();
    const presets: GradientPresetPref[] = [];
    for (const item of raw.gradients) {
      const preset = normalizeGradientPreset(item);
      if (preset && !seenIds.has(preset.id)) {
        seenIds.add(preset.id);
        presets.push(preset);
      }
    }
    if (presets.length > 0) {
      out.gradients = presets;
    }
  }

  return Object.keys(out).length > 0 ? out : undefined;
}

function cloneDefaultConfig(): SuiteConfigV1 {
  return {
    schemaVersion: 1,
    alignPrefs: { ...DEFAULT_SUITE_CONFIG.alignPrefs },
    fxConsole: {
      pinnedIds: [],
      aliases: {}
    },
    palette: {
      swatches: []
    },
    customCurves: []
  };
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

interface RuntimeWindowLike {
  __adobe_cep__?: {
    getSystemPath?: (name: string) => string;
  };
  cep_node?: {
    require?: (id: string) => unknown;
  };
  localStorage?: StorageLike;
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

function resolveDefaultConfigPath(explicitPath?: string): string {
  if (typeof explicitPath === 'string' && explicitPath.length > 0) {
    return explicitPath;
  }

  const win = getRuntimeWindow();
  if (win?.__adobe_cep__ && typeof win.__adobe_cep__.getSystemPath === 'function') {
    try {
      const cepUserData = win.__adobe_cep__.getSystemPath('userData');
      if (typeof cepUserData === 'string' && cepUserData.trim().length > 0) {
        return joinPath(cepUserData, 'AEProductivitySuite', 'config.json');
      }
    } catch {
      // Ignore CEP path lookup failures and fall back below.
    }
  }

  if (typeof process !== 'undefined') {
    const home = resolveHomedir();
    if (process.platform === 'darwin') {
      return joinPath(home, 'Library', 'Application Support', 'AEProductivitySuite', 'config.json');
    }
    if (process.platform === 'win32') {
      const appData =
        process.env?.APPDATA && process.env.APPDATA.length > 0
          ? process.env.APPDATA
          : joinPath(home, 'AppData', 'Roaming');
      return joinPath(appData, 'AEProductivitySuite', 'config.json');
    }
    const xdgConfigHome =
      process.env?.XDG_CONFIG_HOME && process.env.XDG_CONFIG_HOME.length > 0
        ? process.env.XDG_CONFIG_HOME
        : joinPath(home, '.config');
    return joinPath(xdgConfigHome, 'AEProductivitySuite', 'config.json');
  }

  return 'AEProductivitySuite/config.json';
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

/**
 * Merges arbitrary/partial config payloads safely with DEFAULT_SUITE_CONFIG.
 * Always returns a fresh deep-cloned SuiteConfigV1 instance.
 */
export function normalizeConfig(raw: unknown): SuiteConfigV1 {
  const base = cloneDefaultConfig();
  if (!isRecord(raw)) {
    return base;
  }

  if (isRecord(raw.alignPrefs)) {
    const ap = raw.alignPrefs;
    if (typeof ap.mode === 'string' && (VALID_ALIGN_MODES as readonly string[]).includes(ap.mode)) {
      base.alignPrefs.mode = ap.mode as AlignModePref;
    }
    if (typeof ap.key === 'boolean') {
      base.alignPrefs.key = ap.key;
    }
    if (typeof ap.nullMode === 'boolean') {
      base.alignPrefs.nullMode = ap.nullMode;
    }
    if (typeof ap.forEachLayer === 'boolean') {
      base.alignPrefs.forEachLayer = ap.forEachLayer;
    }
    if (isFiniteNumber(ap.zSpread)) {
      base.alignPrefs.zSpread = ap.zSpread;
    }
  }

  if (isRecord(raw.fxConsole)) {
    const fx = raw.fxConsole;
    if (Array.isArray(fx.pinnedIds)) {
      const seen = new Set<string>();
      for (const id of fx.pinnedIds) {
        if (typeof id === 'string' && id.length > 0 && !seen.has(id)) {
          seen.add(id);
          base.fxConsole.pinnedIds.push(id);
        }
      }
    }
    if (isRecord(fx.aliases)) {
      for (const [key, value] of Object.entries(fx.aliases)) {
        if (!UNSAFE_KEYS.has(key) && typeof value === 'string') {
          base.fxConsole.aliases[key] = value;
        }
      }
    }
  }

  if (isRecord(raw.palette) && Array.isArray(raw.palette.swatches)) {
    for (const swatch of raw.palette.swatches) {
      if (typeof swatch === 'string' && swatch.length > 0) {
        base.palette.swatches.push(swatch);
      }
    }
  }

  if (Array.isArray(raw.customCurves)) {
    for (const item of raw.customCurves) {
      if (
        isRecord(item) &&
        typeof item.id === 'string' &&
        item.id.length > 0 &&
        typeof item.name === 'string' &&
        isFiniteNumber(item.x1) &&
        isFiniteNumber(item.y1) &&
        isFiniteNumber(item.x2) &&
        isFiniteNumber(item.y2)
      ) {
        base.customCurves.push({
          id: item.id,
          name: item.name,
          x1: item.x1,
          y1: item.y1,
          x2: item.x2,
          y2: item.y2
        });
      }
    }
  }

  if (isRecord(raw.keybinds)) {
    const kb = raw.keybinds;
    const normalizedKeybinds: KeybindPrefs = {};
    if (typeof kb.fxConsole === 'string') {
      const trimmed = kb.fxConsole.trim();
      if (trimmed.length > 0) {
        normalizedKeybinds.fxConsole = trimmed;
      }
    }
    if (typeof kb.alignCenter === 'string') {
      const trimmed = kb.alignCenter.trim();
      if (trimmed.length > 0) {
        normalizedKeybinds.alignCenter = trimmed;
      }
    }
    if (
      normalizedKeybinds.fxConsole !== undefined ||
      normalizedKeybinds.alignCenter !== undefined
    ) {
      base.keybinds = normalizedKeybinds;
    }
  }

  const normalizedRandomizerPrefs = normalizeRandomizerPrefs(raw.randomizerPrefs);
  if (normalizedRandomizerPrefs !== undefined) {
    base.randomizerPrefs = normalizedRandomizerPrefs;
  }

  return base;
}

/**
 * Validates an imported or exported portable `.aepreset.json` payload against PresetSchemaV1.
 */
export function validatePresetSchema(raw: unknown): PresetValidationResult {
  const errors: string[] = [];

  if (!isRecord(raw)) {
    return {
      valid: false,
      preset: null,
      errors: ['Preset payload must be a JSON object']
    };
  }

  if (raw.schemaVersion !== 1) {
    errors.push('schemaVersion must equal 1');
  }

  if (
    typeof raw.presetType !== 'string' ||
    !(VALID_PRESET_TYPES as readonly string[]).includes(raw.presetType)
  ) {
    errors.push("presetType must be one of 'kinetic_text', 'value_graph', or 'cloner'");
  }

  if (typeof raw.id !== 'string' || raw.id.trim().length === 0) {
    errors.push('id must be a non-empty string');
  }

  if (typeof raw.name !== 'string' || raw.name.trim().length === 0) {
    errors.push('name must be a non-empty string');
  }

  if (typeof raw.category !== 'string') {
    errors.push('category must be a string');
  }

  if (!Array.isArray(raw.tags) || !raw.tags.every((tag) => typeof tag === 'string')) {
    errors.push('tags must be an array of strings');
  }

  if (!isRecord(raw.params)) {
    errors.push('params must be a plain object');
  }

  if (!Array.isArray(raw.keyframes) || !raw.keyframes.every((kf) => isRecord(kf))) {
    errors.push('keyframes must be an array of objects');
  }

  if (errors.length > 0) {
    return {
      valid: false,
      preset: null,
      errors
    };
  }

  return {
    valid: true,
    preset: {
      schemaVersion: 1,
      presetType: raw.presetType as PortablePresetType,
      id: raw.id as string,
      name: raw.name as string,
      category: raw.category as string,
      tags: [...(raw.tags as string[])],
      params: { ...(raw.params as Record<string, unknown>) },
      keyframes: (raw.keyframes as Array<Record<string, unknown>>).map((kf) => ({ ...kf }))
    },
    errors: []
  };
}

/**
 * Single-writer atomic configuration store backed by Node `fs` (when available in CEP)
 * with clean localStorage/in-memory fallback for pure browser/test environments.
 */
export class ConfigStore {
  private readonly configPath: string;
  private readonly fs: FsLike | null;
  private readonly storage: StorageLike | null;
  private readonly storageKey: string;
  private readonly queueKey: string;
  private readonly processPid: number;
  private readonly memoryFallback = new Map<string, string>();
  private writeSeq = 0;

  constructor(options: ConfigStoreOptions = {}) {
    this.configPath = resolveDefaultConfigPath(options.configPath);
    this.fs = resolveFs(options.fsImpl);
    this.storage = resolveStorage(options.storage);
    this.storageKey = options.storageKey ?? `ae-productivity-suite:${this.configPath}`;
    this.queueKey = this.fs
      ? `file:${normalizeQueuePath(this.configPath)}`
      : `storage:${this.storageKey}`;
    this.processPid =
      options.processPid ??
      (typeof process !== 'undefined' && typeof process.pid === 'number' ? process.pid : 0);
  }

  public getConfigPath(): string {
    return this.configPath;
  }

  public async readConfig(): Promise<SuiteConfigV1> {
    return this.readFromBackingSync();
  }

  public writeConfig(nextConfig: SuiteConfigV1 | Partial<SuiteConfigV1>): Promise<SuiteConfigV1> {
    return this.enqueueWrite(() =>
      this.withFileLock(async () => {
        const normalized = normalizeConfig(nextConfig);
        this.writeToBackingSync(normalized);
        return normalizeConfig(normalized);
      })
    );
  }

  /**
   * Serializes updates through a module-level FIFO queue keyed by target path/storageKey
   * and an advisory `.lock` file across separate CEP processes (`panel` and `fxconsole`),
   * re-reading the latest `config.json` from disk inside the lock before invoking `updater`.
   */
  public updateConfig(
    updater: (
      current: SuiteConfigV1
    ) => SuiteConfigV1 | Partial<SuiteConfigV1> | Promise<SuiteConfigV1 | Partial<SuiteConfigV1>>
  ): Promise<SuiteConfigV1> {
    return this.enqueueWrite(() =>
      this.withFileLock(async () => {
        const current = this.readFromBackingSync();
        const patch = await updater(current);
        const merged = isRecord(patch) ? { ...current, ...patch } : current;
        const normalized = normalizeConfig(merged);
        this.writeToBackingSync(normalized);
        return normalizeConfig(normalized);
      })
    );
  }

  private enqueueWrite<T>(task: () => Promise<T>): Promise<T> {
    const prev = SHARED_WRITE_QUEUES.get(this.queueKey) ?? Promise.resolve();
    const run = prev.then(task, task);
    const settled = run.then(
      () => undefined,
      () => undefined
    );
    SHARED_WRITE_QUEUES.set(this.queueKey, settled);
    void settled.then(() => {
      if (SHARED_WRITE_QUEUES.get(this.queueKey) === settled) {
        SHARED_WRITE_QUEUES.delete(this.queueKey);
      }
    });
    return run;
  }

  private async withFileLock<T>(fn: () => Promise<T>): Promise<T> {
    if (
      !this.fs ||
      typeof this.fs.openSync !== 'function' ||
      typeof this.fs.closeSync !== 'function'
    ) {
      return fn();
    }

    const dir = dirnamePath(this.configPath);
    if (dir.length > 0 && dir !== '.') {
      this.fs.mkdirSync(dir, { recursive: true });
    }

    const lockPath = `${this.configPath}.lock`;
    const deadline = Date.now() + LOCK_TIMEOUT_MS;
    let fd: number | null = null;

    while (fd === null) {
      try {
        fd = this.fs.openSync(lockPath, 'wx');
      } catch (err) {
        const code = isRecord(err) && typeof err.code === 'string' ? err.code : '';
        if (code !== 'EEXIST') {
          throw err;
        }

        if (typeof this.fs.statSync === 'function') {
          try {
            const stat = this.fs.statSync(lockPath);
            if (typeof stat?.mtimeMs === 'number' && Date.now() - stat.mtimeMs > LOCK_STALE_MS) {
              try {
                this.fs.unlinkSync?.(lockPath);
              } catch {
                // Ignore if another process unlinked or acquired it concurrently.
              }
              continue;
            }
          } catch (statErr) {
            const statCode =
              isRecord(statErr) && typeof statErr.code === 'string' ? statErr.code : '';
            if (statCode === 'ENOENT') {
              continue;
            }
          }
        }

        if (Date.now() >= deadline) {
          throw new Error(`Timed out waiting for config lock: ${lockPath}`);
        }
        await delayMs(LOCK_RETRY_DELAY_MS);
      }
    }

    try {
      return await fn();
    } finally {
      try {
        this.fs.closeSync(fd);
      } catch {
        // Ignore close failure on lock cleanup.
      }
      try {
        this.fs.unlinkSync?.(lockPath);
      } catch {
        // Ignore unlink failure on lock cleanup.
      }
    }
  }

  private readFromBackingSync(): SuiteConfigV1 {
    let rawJson: string | null = null;

    if (this.fs) {
      try {
        if (!this.fs.existsSync(this.configPath)) {
          return cloneDefaultConfig();
        }
        rawJson = this.fs.readFileSync(this.configPath, 'utf8');
      } catch {
        return cloneDefaultConfig();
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
      return cloneDefaultConfig();
    }

    try {
      const parsed: unknown = JSON.parse(rawJson);
      return normalizeConfig(parsed);
    } catch {
      return cloneDefaultConfig();
    }
  }

  private writeToBackingSync(config: SuiteConfigV1): void {
    const serialized = `${JSON.stringify(config, null, 2)}\n`;

    if (this.fs) {
      const dir = dirnamePath(this.configPath);
      if (dir.length > 0 && dir !== '.') {
        this.fs.mkdirSync(dir, { recursive: true });
      }
      this.writeSeq += 1;
      const uniqueId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${this.writeSeq}`;
      const tmpPath = `${this.configPath}.${this.processPid}.${uniqueId}.tmp`;
      try {
        this.fs.writeFileSync(tmpPath, serialized, 'utf8');
        this.fs.renameSync(tmpPath, this.configPath);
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
      return;
    }

    this.memoryFallback.set(this.storageKey, serialized);
    if (this.storage) {
      try {
        this.storage.setItem(this.storageKey, serialized);
      } catch {
        // Ignore quota/security storage errors; in-memory fallback remains updated.
      }
    }
  }
}

export function createConfigStore(options?: ConfigStoreOptions): ConfigStore {
  return new ConfigStore(options);
}

let sharedConfigStore: ConfigStore | null = null;

export function getSharedConfigStore(): ConfigStore {
  if (!sharedConfigStore) {
    sharedConfigStore = createConfigStore();
  }
  return sharedConfigStore;
}
