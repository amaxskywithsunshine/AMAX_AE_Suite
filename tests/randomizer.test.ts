import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { describe, expect, it } from 'vitest';
import type {
  EvalResult,
  RandomEffectsOptions,
  RandomGradientOptions,
  RandomTransformOptions,
  RandomizerResultData
} from '../src/jsx/index.js';

const BUNDLE_PATH = path.resolve(process.cwd(), 'dist/cep/jsx/index.jsx');

const AE_PROPERTY_VALUE_TYPE = {
  NO_VALUE: 'NO_VALUE',
  ThreeD_SPATIAL: 'ThreeD_SPATIAL',
  ThreeD: 'ThreeD',
  TwoD_SPATIAL: 'TwoD_SPATIAL',
  TwoD: 'TwoD',
  OneD: 'OneD',
  COLOR: 'COLOR',
  CUSTOM_VALUE: 'CUSTOM_VALUE',
  MARKER: 'MARKER',
  LAYER_INDEX: 'LAYER_INDEX',
  MASK_INDEX: 'MASK_INDEX',
  SHAPE: 'SHAPE',
  TEXT_DOCUMENT: 'TEXT_DOCUMENT'
};

const AE_PROPERTY_TYPE = {
  PROPERTY: 'PROPERTY',
  INDEXED_GROUP: 'INDEXED_GROUP',
  NAMED_GROUP: 'NAMED_GROUP'
};

interface MockPropConfig<T> {
  name?: string;
  matchName?: string;
  value: T;
  canSetValue?: boolean;
  enabled?: boolean;
  dimensionsSeparated?: boolean;
  propertyType?: string;
  propertyValueType?: string;
  propertyIndex?: number;
  hasMin?: boolean;
  minValue?: number | number[];
  hasMax?: boolean;
  maxValue?: number | number[];
  throwOnBounds?: boolean;
  throwOnRead?: boolean;
  throwOnSet?: boolean;
  keyTimes?: number[];
  keyValues?: T[];
  children?: Record<string, MockProp<unknown>>;
  orderedChildren?: Array<MockProp<unknown>>;
}

class MockProp<T> {
  public name?: string;
  public matchName?: string;
  public canSetValue: boolean;
  public enabled: boolean;
  public dimensionsSeparated?: boolean;
  public propertyType: string;
  public propertyValueType?: string;
  public propertyIndex?: number;
  public parentProperty: unknown = null;
  public setValueCalls = 0;
  public setValueAtTimeHistory: Array<{ time: number; value: T }> = [];
  public setValueAtKeyHistory: Array<{ k: number; value: T }> = [];

  private _value: T;
  private _hasMin: boolean;
  private _minValue?: number | number[];
  private _hasMax: boolean;
  private _maxValue?: number | number[];
  private readonly throwOnBounds: boolean;
  private readonly throwOnRead: boolean;
  private readonly throwOnSet: boolean;
  public keyTimes: number[];
  public keyValues: T[];
  private readonly children: Record<string, MockProp<unknown>>;
  private readonly orderedChildren: Array<MockProp<unknown>>;

  constructor(cfg: MockPropConfig<T>) {
    this.name = cfg.name;
    this.matchName = cfg.matchName;
    this._value = cfg.value;
    this.canSetValue = cfg.canSetValue ?? true;
    this.enabled = cfg.enabled ?? true;
    this.dimensionsSeparated = cfg.dimensionsSeparated;
    this.propertyType = cfg.propertyType ?? AE_PROPERTY_TYPE.PROPERTY;
    this.propertyValueType = cfg.propertyValueType;
    this.propertyIndex = cfg.propertyIndex;
    this._hasMin = cfg.hasMin ?? false;
    this._minValue = cfg.minValue;
    this._hasMax = cfg.hasMax ?? false;
    this._maxValue = cfg.maxValue;
    this.throwOnBounds = cfg.throwOnBounds ?? false;
    this.throwOnRead = cfg.throwOnRead ?? false;
    this.throwOnSet = cfg.throwOnSet ?? false;
    this.keyTimes = cfg.keyTimes ? [...cfg.keyTimes] : [];
    this.keyValues = cfg.keyValues ? [...cfg.keyValues] : [];
    this.children = cfg.children ?? {};
    this.orderedChildren = cfg.orderedChildren ?? [];

    for (let i = 0; i < this.orderedChildren.length; i++) {
      const ch = this.orderedChildren[i];
      ch.parentProperty = this;
      if (typeof ch.propertyIndex !== 'number') {
        ch.propertyIndex = i + 1;
      }
      if (ch.matchName && !this.children[ch.matchName]) {
        this.children[ch.matchName] = ch;
      }
      if (ch.name && !this.children[ch.name]) {
        this.children[ch.name] = ch;
      }
    }
    for (const key of Object.keys(this.children)) {
      const ch = this.children[key];
      if (!ch.parentProperty) {
        ch.parentProperty = this;
      }
    }
  }

  public get hasMin(): boolean {
    if (this.throwOnBounds) throw new Error('Host hasMin threw');
    return this._hasMin;
  }

  public get minValue(): number | number[] | undefined {
    if (this.throwOnBounds) throw new Error('Host minValue threw');
    return this._minValue;
  }

  public get hasMax(): boolean {
    if (this.throwOnBounds) throw new Error('Host hasMax threw');
    return this._hasMax;
  }

  public get maxValue(): number | number[] | undefined {
    if (this.throwOnBounds) throw new Error('Host maxValue threw');
    return this._maxValue;
  }

  public get numKeys(): number {
    return this.keyValues.length;
  }

  public get numProperties(): number {
    return this.orderedChildren.length;
  }

  public get propertyDepth(): number {
    let depth = 0;
    let cur: unknown = this.parentProperty;
    while (cur && depth < 32) {
      depth++;
      cur = (cur as { parentProperty?: unknown }).parentProperty ?? null;
    }
    return depth;
  }

  public propertyGroup(countUp: number): unknown {
    let cur: unknown = this;
    for (let i = 0; i < countUp; i++) {
      cur = (cur as { parentProperty?: unknown } | null)?.parentProperty ?? null;
      if (!cur) return null;
    }
    return cur;
  }

  public get value(): T {
    if (this.throwOnRead) throw new Error('Mocked read failure');
    return this._value;
  }

  public set value(next: T) {
    this._value = next;
  }

  public valueAtTime(_time: number, _preExpression: boolean): T {
    if (this.throwOnRead) throw new Error('Mocked valueAtTime read failure');
    return this._value;
  }

  public keyTime(k: number): number {
    if (k < 1 || k > this.keyValues.length) {
      throw new Error(`Keyframe index out of range: ${k}`);
    }
    return this.keyTimes[k - 1] ?? k - 1;
  }

  public keyValue(k: number): T {
    if (k < 1 || k > this.keyValues.length) {
      throw new Error(`Keyframe index out of range: ${k}`);
    }
    if (this.throwOnRead) throw new Error('Mocked keyValue read failure');
    return this.keyValues[k - 1];
  }

  public setValue(next: T): void {
    if (this.throwOnSet) throw new Error('Mocked setValue failure');
    this.setValueCalls++;
    this._value = next;
  }

  public setValueAtTime(time: number, next: T): void {
    if (this.throwOnSet) throw new Error('Mocked setValueAtTime failure');
    this.setValueAtTimeHistory.push({ time, value: next });
    this._value = next;
  }

  public setValueAtKey(k: number, next: T): void {
    if (k < 1 || k > this.keyValues.length) {
      throw new Error(`Keyframe index out of range: ${k}`);
    }
    if (this.throwOnSet) throw new Error('Mocked setValueAtKey failure');
    this.setValueAtKeyHistory.push({ k, value: next });
    this.keyValues[k - 1] = next;
    this._value = next;
  }

  public addChild(prop: MockProp<unknown>): MockProp<unknown> {
    prop.parentProperty = this;
    prop.propertyIndex = this.orderedChildren.length + 1;
    this.orderedChildren.push(prop);
    if (prop.matchName && !this.children[prop.matchName]) {
      this.children[prop.matchName] = prop;
    }
    if (prop.name && !this.children[prop.name]) {
      this.children[prop.name] = prop;
    }
    return prop;
  }

  public property(key: string | number): MockProp<unknown> | null {
    if (typeof key === 'number') {
      return this.orderedChildren[key - 1] ?? null;
    }
    return this.children[key] ?? null;
  }
}

class MockEffectParade extends MockProp<null> {
  private readonly allowAddFill: boolean;

  constructor(effects: Array<MockProp<unknown>>, allowAddFill = true) {
    super({
      name: 'Effects',
      matchName: 'ADBE Effect Parade',
      value: null,
      propertyType: AE_PROPERTY_TYPE.INDEXED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      orderedChildren: effects
    });
    this.allowAddFill = allowAddFill;
  }

  public canAddProperty(matchName: string): boolean {
    return matchName === 'ADBE Fill' && this.allowAddFill;
  }

  public addProperty(matchName: string): MockProp<unknown> {
    if (matchName !== 'ADBE Fill' || !this.allowAddFill) {
      throw new Error(`Cannot add property ${matchName}`);
    }
    const colorProp = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Fill-0002',
      value: [1, 0, 0, 1],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.COLOR
    });
    const fillFx = new MockProp<null>({
      name: 'Fill',
      matchName: 'ADBE Fill',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      orderedChildren: [colorProp]
    });
    return this.addChild(fillFx);
  }
}

interface MockSolidSource {
  name: string;
  usedIn: unknown[];
  mainSource: {
    color: number[];
  };
}

interface MockLayerConfig {
  index: number;
  name: string;
  locked?: boolean;
  threeDLayer?: boolean;
  selected?: boolean;
  position?: number[];
  positionKeys?: number[][];
  positionKeyTimes?: number[];
  dimensionsSeparated?: boolean;
  xKeys?: number[];
  yKeys?: number[];
  zKeys?: number[];
  scale?: number[];
  scaleKeys?: number[][];
  anchor?: number[];
  anchorKeys?: number[][];
  rotationZ?: number;
  rotationKeys?: number[];
  opacity?: number;
  opacityKeys?: number[];
  orientation?: number[];
  orientationKeys?: number[][];
  effects?: Array<MockProp<unknown>>;
  allowAddFill?: boolean;
  noEffectsParade?: boolean;
  rootVectors?: MockProp<null> | null;
  textDocProp?: MockProp<Record<string, unknown>> | null;
  source?: MockSolidSource | null;
}

class MockLayer {
  public index: number;
  public name: string;
  public locked: boolean;
  public threeDLayer: boolean;
  public selected: boolean;
  public inPoint = 0;
  public outPoint = 10;
  public source: MockSolidSource | null;
  public readonly transform: MockProp<null>;
  public readonly posProp: MockProp<number[]>;
  public readonly xProp?: MockProp<number>;
  public readonly yProp?: MockProp<number>;
  public readonly zProp?: MockProp<number>;
  public readonly scaleProp: MockProp<number[]>;
  public readonly anchorProp: MockProp<number[]>;
  public readonly rotProp: MockProp<number>;
  public readonly opacityProp: MockProp<number>;
  public readonly orientationProp: MockProp<number[]>;
  public readonly effectParade: MockEffectParade | null;
  public readonly rootVectors: MockProp<null> | null;
  public readonly textProps: MockProp<null> | null;
  public readonly textDocProp: MockProp<Record<string, unknown>> | null;

  constructor(cfg: MockLayerConfig) {
    this.index = cfg.index;
    this.name = cfg.name;
    this.locked = cfg.locked ?? false;
    this.threeDLayer = cfg.threeDLayer ?? false;
    this.selected = cfg.selected ?? false;
    this.source = cfg.source ?? null;

    const separated = cfg.dimensionsSeparated ?? false;
    const initPos = cfg.position ?? (this.threeDLayer ? [500, 400, 0] : [500, 400]);
    const posChildren: Record<string, MockProp<unknown>> = {};

    if (separated) {
      this.xProp = new MockProp<number>({
        name: 'X Position',
        matchName: 'ADBE Position_0',
        value: initPos[0] ?? 0,
        propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD,
        keyValues: cfg.xKeys
      });
      this.yProp = new MockProp<number>({
        name: 'Y Position',
        matchName: 'ADBE Position_1',
        value: initPos[1] ?? 0,
        propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD,
        keyValues: cfg.yKeys
      });
      this.zProp = new MockProp<number>({
        name: 'Z Position',
        matchName: 'ADBE Position_2',
        value: initPos[2] ?? 0,
        propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD,
        keyValues: cfg.zKeys
      });
      posChildren['ADBE Position_0'] = this.xProp;
      posChildren['ADBE Position_1'] = this.yProp;
      posChildren['ADBE Position_2'] = this.zProp;
    }

    this.posProp = new MockProp<number[]>({
      name: 'Position',
      matchName: 'ADBE Position',
      value: initPos,
      dimensionsSeparated: separated,
      propertyValueType: this.threeDLayer
        ? AE_PROPERTY_VALUE_TYPE.ThreeD_SPATIAL
        : AE_PROPERTY_VALUE_TYPE.TwoD_SPATIAL,
      keyTimes: cfg.positionKeyTimes,
      keyValues: cfg.positionKeys,
      children: posChildren
    });

    this.scaleProp = new MockProp<number[]>({
      name: 'Scale',
      matchName: 'ADBE Scale',
      value: cfg.scale ?? (this.threeDLayer ? [100, 100, 100] : [100, 100]),
      propertyValueType: this.threeDLayer
        ? AE_PROPERTY_VALUE_TYPE.ThreeD
        : AE_PROPERTY_VALUE_TYPE.TwoD,
      keyValues: cfg.scaleKeys
    });

    this.anchorProp = new MockProp<number[]>({
      name: 'Anchor Point',
      matchName: 'ADBE Anchor Point',
      value: cfg.anchor ?? (this.threeDLayer ? [50, 50, 0] : [50, 50]),
      keyValues: cfg.anchorKeys
    });

    this.rotProp = new MockProp<number>({
      name: 'Rotation',
      matchName: 'ADBE Rotate Z',
      value: cfg.rotationZ ?? 0,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD,
      keyValues: cfg.rotationKeys
    });

    this.opacityProp = new MockProp<number>({
      name: 'Opacity',
      matchName: 'ADBE Opacity',
      value: cfg.opacity ?? 100,
      hasMin: true,
      minValue: 0,
      hasMax: true,
      maxValue: 100,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD,
      keyValues: cfg.opacityKeys
    });

    this.orientationProp = new MockProp<number[]>({
      name: 'Orientation',
      matchName: 'ADBE Orientation',
      value: cfg.orientation ?? [0, 0, 0],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.ThreeD,
      keyValues: cfg.orientationKeys
    });

    const transformChildren: Record<string, MockProp<unknown>> = {
      'ADBE Anchor Point': this.anchorProp,
      'Anchor Point': this.anchorProp,
      'ADBE Position': this.posProp,
      Position: this.posProp,
      'ADBE Scale': this.scaleProp,
      Scale: this.scaleProp,
      'ADBE Rotate Z': this.rotProp,
      Rotation: this.rotProp,
      'Z Rotation': this.rotProp,
      'ADBE Opacity': this.opacityProp,
      Opacity: this.opacityProp,
      'ADBE Orientation': this.orientationProp,
      Orientation: this.orientationProp,
      ...posChildren
    };

    this.transform = new MockProp<null>({
      name: 'Transform',
      matchName: 'ADBE Transform Group',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      children: transformChildren
    });
    this.transform.parentProperty = this;

    if (cfg.noEffectsParade) {
      this.effectParade = null;
    } else {
      this.effectParade = new MockEffectParade(cfg.effects ?? [], cfg.allowAddFill ?? true);
      this.effectParade.parentProperty = this;
    }

    this.rootVectors = cfg.rootVectors ?? null;
    if (this.rootVectors) {
      this.rootVectors.parentProperty = this;
    }

    this.textDocProp = cfg.textDocProp ?? null;
    if (this.textDocProp) {
      this.textProps = new MockProp<null>({
        name: 'Text',
        matchName: 'ADBE Text Properties',
        value: null,
        propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
        orderedChildren: [this.textDocProp]
      });
      this.textProps.parentProperty = this;
    } else {
      this.textProps = null;
    }
  }

  public property(key: string): unknown {
    if (key === 'ADBE Transform Group' || key === 'Transform') return this.transform;
    if (key === 'ADBE Effect Parade' || key === 'Effects') return this.effectParade;
    if (key === 'ADBE Root Vectors Group') return this.rootVectors;
    if (key === 'ADBE Text Properties' || key === 'Text') return this.textProps;
    return null;
  }
}

class MockComp {
  public name = 'Random_Comp';
  public width = 1920;
  public height = 1080;
  public time: number;
  public layers: Record<string, unknown> = {};
  public selectedLayers: MockLayer[] = [];
  public selectedProperties: Array<MockProp<unknown>> = [];
  public layerList: MockLayer[] = [];

  constructor(time = 1.25) {
    this.time = time;
  }

  public get numLayers(): number {
    return this.layerList.length;
  }

  public layer(idx: number): MockLayer | null {
    return this.layerList[idx - 1] ?? null;
  }

  public addLayer(layer: MockLayer): MockLayer {
    this.layerList.push(layer);
    layer.index = this.layerList.length;
    return layer;
  }
}

interface RandomizerBundleApi {
  applyTransform: (opts?: RandomTransformOptions) => string;
  applyEffects: (opts?: RandomEffectsOptions) => string;
  applyGradient: (opts: RandomGradientOptions) => string;
  globalObj: Record<string, unknown>;
  counters: { beginUndoCalls: string[]; endUndoCount: number };
  setActiveComp: (comp: MockComp | null) => void;
  setEnums: (opts: { includePropertyType?: boolean; includePropertyValueType?: boolean }) => void;
}

function createBundleHarness(activeComp: MockComp | null = null): RandomizerBundleApi {
  const jsxCode = fs.readFileSync(BUNDLE_PATH, 'utf8');
  const counters = {
    beginUndoCalls: [] as string[],
    endUndoCount: 0
  };
  let currentComp = activeComp;

  const sandbox: Record<string, unknown> = {
    $: { global: {} },
    PropertyType: { ...AE_PROPERTY_TYPE },
    PropertyValueType: { ...AE_PROPERTY_VALUE_TYPE },
    app: {
      beginUndoGroup: (label: string) => {
        counters.beginUndoCalls.push(label);
      },
      endUndoGroup: () => {
        counters.endUndoCount++;
      },
      project: {
        get activeItem() {
          return currentComp;
        }
      }
    }
  };

  vm.runInNewContext(jsxCode, sandbox);

  const globalObj = (sandbox.$ as { global: Record<string, unknown> }).global;
  return {
    applyTransform: globalObj.randomizer_applyTransform as (opts?: RandomTransformOptions) => string,
    applyEffects: globalObj.randomizer_applyEffects as (opts?: RandomEffectsOptions) => string,
    applyGradient: globalObj.randomizer_applyGradient as (opts: RandomGradientOptions) => string,
    globalObj,
    counters,
    setActiveComp: (comp: MockComp | null) => {
      currentComp = comp;
    },
    setEnums: (opts) => {
      sandbox.PropertyType = opts.includePropertyType === false ? undefined : { ...AE_PROPERTY_TYPE };
      sandbox.PropertyValueType =
        opts.includePropertyValueType === false ? undefined : { ...AE_PROPERTY_VALUE_TYPE };
    }
  };
}

function parseRes(raw: string): EvalResult<RandomizerResultData> {
  return JSON.parse(raw) as EvalResult<RandomizerResultData>;
}

describe('Parameter & Universal Effect Randomizer (compiled ES3 bundle acceptance)', () => {
  it('1. exposes $.global.randomizer_* + AE_Randomizer and passes strict ES3 compliance in dist/cep/jsx/index.jsx', () => {
    expect(fs.existsSync(BUNDLE_PATH)).toBe(true);
    const jsxCode = fs.readFileSync(BUNDLE_PATH, 'utf8');
    const withoutComments = jsxCode.replace(/^\s*\/\/.*$/gm, '');

    expect(withoutComments).not.toMatch(/\bimport\b|\bexport\b/);
    expect(withoutComments).not.toMatch(/\b(const|let|class)\b/);
    expect(withoutComments).not.toContain('=>');
    expect(withoutComments).not.toContain('`');
    expect(withoutComments).not.toMatch(/\bObject\.(keys|entries|values|assign)\b/);
    expect(withoutComments).not.toMatch(/\bArray\.isArray\b/);
    expect(withoutComments).not.toMatch(/\.(map|forEach|filter|trim|indexOf)\s*\(/);
    expect(withoutComments).not.toMatch(/\b(Promise|Map|Set)\b/);

    const harness = createBundleHarness(null);
    expect(typeof harness.globalObj.randomizer_applyTransform).toBe('function');
    expect(typeof harness.globalObj.randomizer_applyEffects).toBe('function');
    expect(typeof harness.globalObj.randomizer_applyGradient).toBe('function');

    const ns = harness.globalObj.AE_Randomizer as Record<string, unknown>;
    expect(typeof ns).toBe('object');
    expect(ns.applyTransform).toBe(harness.globalObj.randomizer_applyTransform);
    expect(ns.applyEffects).toBe(harness.globalObj.randomizer_applyEffects);
    expect(ns.applyGradient).toBe(harness.globalObj.randomizer_applyGradient);
  });

  it('2. uses deterministic seeded PRNG (seed 0 != seed 1, repeatable, re-roll distinct) and pairs undo groups on errors', () => {
    const makeLayers = () => {
      const c = new MockComp();
      const l1 = c.addLayer(new MockLayer({ index: 1, name: 'L1', opacity: 50 }));
      const l2 = c.addLayer(new MockLayer({ index: 2, name: 'L2', opacity: 50 }));
      c.selectedLayers = [l1, l2];
      return { c, l1, l2 };
    };

    const runA = makeLayers();
    const hA = createBundleHarness(runA.c);
    const resSeed0A = parseRes(hA.applyTransform({ target: 'opacity', min: 0, max: 100, seed: 0 }));

    const runB = makeLayers();
    const hB = createBundleHarness(runB.c);
    const resSeed0B = parseRes(hB.applyTransform({ target: 'opacity', min: 0, max: 100, seed: 0 }));

    const run1 = makeLayers();
    const h1 = createBundleHarness(run1.c);
    const resSeed1 = parseRes(h1.applyTransform({ target: 'opacity', min: 0, max: 100, seed: 1 }));

    const run99 = makeLayers();
    const h99 = createBundleHarness(run99.c);
    const resSeed99 = parseRes(h99.applyTransform({ target: 'opacity', min: 0, max: 100, seed: 99 }));

    expect(resSeed0A.ok).toBe(true);
    expect(resSeed0A.data?.seed).toBe(0);
    expect(resSeed0B.data?.seed).toBe(0);
    expect(resSeed1.data?.seed).toBe(1);

    // Repeatability with identical seed
    expect(runA.l1.opacityProp.value).toBe(runB.l1.opacityProp.value);
    expect(runA.l2.opacityProp.value).toBe(runB.l2.opacityProp.value);

    // seed: 0 does not collide with seed: 1 or re-roll seed: 99
    expect([runA.l1.opacityProp.value, runA.l2.opacityProp.value]).not.toEqual([
      run1.l1.opacityProp.value,
      run1.l2.opacityProp.value
    ]);
    expect([runA.l1.opacityProp.value, runA.l2.opacityProp.value]).not.toEqual([
      run99.l1.opacityProp.value,
      run99.l2.opacityProp.value
    ]);

    // Single undo group on success and 1:1 pairing on errors
    expect(hA.counters.beginUndoCalls).toHaveLength(1);
    expect(hA.counters.endUndoCount).toBe(1);

    const errHarness = createBundleHarness(null);
    const noCompRes = parseRes(errHarness.applyTransform({ target: 'opacity' }));
    expect(noCompRes.ok).toBe(false);
    expect(noCompRes.error?.message).toContain('No active composition');

    const emptyComp = new MockComp();
    errHarness.setActiveComp(emptyComp);
    const noLayersRes = parseRes(errHarness.applyTransform({ target: 'opacity' }));
    expect(noLayersRes.ok).toBe(false);
    expect(noLayersRes.error?.message).toContain('No layers selected');

    const noPropsRes = parseRes(errHarness.applyEffects({ min: 0, max: 10 }));
    expect(noPropsRes.ok).toBe(false);
    expect(noPropsRes.error?.message).toContain('No properties selected');

    const badStopsRes = parseRes(
      errHarness.applyGradient({
        target: 'shape_layers',
        stops: [{ pos: 0, hex: '#ff0000' }]
      })
    );
    expect(badStopsRes.ok).toBe(false);
    expect(badStopsRes.error?.message).toContain('at least 2 valid color stops');

    expect(errHarness.counters.beginUndoCalls).toHaveLength(4);
    expect(errHarness.counters.endUndoCount).toBe(4);
  });

  it('3. enforces range clamping, min > max swap warning, AE bounds + throwing bounds catch, Set vs Offset, and keyframe writes', () => {
    const comp = new MockComp(2.5);

    // Reversed range + strict clamping across 10 layers
    const layers: MockLayer[] = [];
    for (let i = 1; i <= 10; i++) {
      const l = comp.addLayer(
        new MockLayer({
          index: i,
          name: `Rot_${i}`,
          rotationZ: 10,
          selected: true
        })
      );
      layers.push(l);
    }
    comp.selectedLayers = layers;
    const h = createBundleHarness(comp);

    const swapRes = parseRes(
      h.applyTransform({ target: 'rotation', valueMode: 'set', min: 45, max: 15, seed: 42 })
    );
    expect(swapRes.ok).toBe(true);
    expect(swapRes.data?.applied).toBe(10);
    expect(swapRes.data?.warnings).toContain('Swapped min/max range (45 > 15)');
    for (const l of layers) {
      expect(l.rotProp.value).toBeGreaterThanOrEqual(15);
      expect(l.rotProp.value).toBeLessThanOrEqual(45);
    }

    // AE property bounds clamping (scalar + array) and throwing bounds getters safely caught
    const boundedScalar = new MockProp<number>({
      name: 'Bounded Slider',
      matchName: 'ADBE Slider Control-0001',
      value: 5,
      hasMin: true,
      minValue: 10,
      hasMax: true,
      maxValue: 20,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD
    });
    const boundedVec = new MockProp<number[]>({
      name: 'Bounded Point',
      matchName: 'ADBE Point Control-0001',
      value: [0, 0],
      hasMin: true,
      minValue: [-5, 50],
      hasMax: true,
      maxValue: [5, 60],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.TwoD
    });
    const throwingBoundsProp = new MockProp<number>({
      name: 'Throwing Bounds',
      matchName: 'ADBE Slider Control-0002',
      value: 0,
      throwOnBounds: true,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD
    });

    comp.selectedProperties = [boundedScalar, boundedVec, throwingBoundsProp];
    const boundsRes = parseRes(
      h.applyEffects({ valueMode: 'set', min: -100, max: 100, seed: 7 })
    );
    expect(boundsRes.ok).toBe(true);
    expect(boundsRes.data?.applied).toBe(3);
    expect(boundedScalar.value).toBeGreaterThanOrEqual(10);
    expect(boundedScalar.value).toBeLessThanOrEqual(20);
    expect(boundedVec.value[0]).toBeGreaterThanOrEqual(-5);
    expect(boundedVec.value[0]).toBeLessThanOrEqual(5);
    expect(boundedVec.value[1]).toBeGreaterThanOrEqual(50);
    expect(boundedVec.value[1]).toBeLessThanOrEqual(60);
    expect(throwingBoundsProp.value).toBeGreaterThanOrEqual(-100);
    expect(throwingBoundsProp.value).toBeLessThanOrEqual(100);

    // Keyframe behavior: key:true updates 1..numKeys; key:false updates at comp.time only
    const keyedLayer = comp.addLayer(
      new MockLayer({
        index: 11,
        name: 'Keyed_Rot',
        rotationZ: 100,
        rotationKeys: [10, 20, 30],
        selected: true
      })
    );
    keyedLayer.rotProp.keyTimes = [0, 1, 2];
    comp.selectedLayers = [keyedLayer];

    const keyFalseRes = parseRes(
      h.applyTransform({
        target: 'rotation',
        valueMode: 'offset',
        delta: 5,
        key: false,
        seed: 12
      })
    );
    expect(keyFalseRes.ok).toBe(true);
    expect(keyedLayer.rotProp.setValueAtTimeHistory).toHaveLength(1);
    expect(keyedLayer.rotProp.setValueAtTimeHistory[0].time).toBe(2.5);
    expect(keyedLayer.rotProp.setValueAtKeyHistory).toHaveLength(0);
    expect(keyedLayer.rotProp.keyValues).toEqual([10, 20, 30]);

    const keyTrueRes = parseRes(
      h.applyTransform({
        target: 'rotation',
        valueMode: 'offset',
        delta: 5,
        key: true,
        seed: 12
      })
    );
    expect(keyTrueRes.ok).toBe(true);
    expect(keyedLayer.rotProp.setValueAtKeyHistory.map((e) => e.k)).toEqual([1, 2, 3]);
    expect(keyedLayer.rotProp.keyValues[0]).toBeGreaterThanOrEqual(5);
    expect(keyedLayer.rotProp.keyValues[0]).toBeLessThanOrEqual(15);
    expect(keyedLayer.rotProp.keyValues[1]).toBeGreaterThanOrEqual(15);
    expect(keyedLayer.rotProp.keyValues[1]).toBeLessThanOrEqual(25);
    expect(keyedLayer.rotProp.keyValues[2]).toBeGreaterThanOrEqual(25);
    expect(keyedLayer.rotProp.keyValues[2]).toBeLessThanOrEqual(35);
  });

  it('4. Mode A (Transform): handles size_scale (uniform & shape_size), position (2D/3D/separated), opacity, rotation, orientation, and anchor_point', () => {
    const comp = new MockComp(1.0);
    const h = createBundleHarness(comp);

    // 4a. size_scale: uniform on 2D + 3D scale
    const l2d = comp.addLayer(
      new MockLayer({ index: 1, name: '2D_Scale', threeDLayer: false, scale: [100, 100, 77] })
    );
    const l3d = comp.addLayer(
      new MockLayer({ index: 2, name: '3D_Scale', threeDLayer: true, scale: [100, 100, 100] })
    );
    const lockedLayer = comp.addLayer(
      new MockLayer({ index: 3, name: 'Locked', locked: true, scale: [100, 100] })
    );
    comp.selectedLayers = [l2d, l3d, lockedLayer];

    const scaleUniRes = parseRes(
      h.applyTransform({
        target: 'size_scale',
        sizeTarget: 'scale',
        uniform: true,
        min: 50,
        max: 150,
        seed: 10
      })
    );
    expect(scaleUniRes.ok).toBe(true);
    expect(scaleUniRes.data?.applied).toBe(2);
    expect(scaleUniRes.data?.skipped).toBe(1);
    expect(l2d.scaleProp.value[0]).toBe(l2d.scaleProp.value[1]);
    expect(l2d.scaleProp.value[2]).toBe(77); // preserved on 2D
    expect(l3d.scaleProp.value[0]).toBe(l3d.scaleProp.value[1]);
    expect(l3d.scaleProp.value[1]).toBe(l3d.scaleProp.value[2]);
    expect(lockedLayer.scaleProp.value).toEqual([100, 100]);

    // 4b. size_scale: shape_size recursive (Rect + Ellipse) & sizeTarget: 'both'
    const rectSize = new MockProp<number[]>({
      name: 'Size',
      matchName: 'ADBE Vector Rect Size',
      value: [200, 100]
    });
    const ellipseSize = new MockProp<number[]>({
      name: 'Size',
      matchName: 'ADBE Vector Ellipse Size',
      value: [80, 80]
    });
    const nestedGroup = new MockProp<null>({
      name: 'Group 1',
      matchName: 'ADBE Vector Group',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      orderedChildren: [
        new MockProp<null>({
          name: 'Contents',
          matchName: 'ADBE Vectors Group',
          value: null,
          propertyType: AE_PROPERTY_TYPE.INDEXED_GROUP,
          orderedChildren: [
            new MockProp<null>({
              name: 'Rect',
              matchName: 'ADBE Vector Shape - Rect',
              value: null,
              orderedChildren: [rectSize]
            }),
            new MockProp<null>({
              name: 'Ellipse',
              matchName: 'ADBE Vector Shape - Ellipse',
              value: null,
              orderedChildren: [ellipseSize]
            })
          ]
        })
      ]
    });
    const shapeLayer = comp.addLayer(
      new MockLayer({
        index: 4,
        name: 'Shape_With_Sizes',
        scale: [100, 100],
        rootVectors: new MockProp<null>({
          name: 'Contents',
          matchName: 'ADBE Root Vectors Group',
          value: null,
          orderedChildren: [nestedGroup]
        })
      })
    );
    comp.selectedLayers = [shapeLayer, l2d];
    const shapeSizeOnlyRes = parseRes(
      h.applyTransform({
        target: 'size_scale',
        sizeTarget: 'shape_size',
        uniform: false,
        axes: { x: { min: 100, max: 120 }, y: { min: 200, max: 240 } },
        seed: 15
      })
    );
    expect(shapeSizeOnlyRes.ok).toBe(true);
    expect(shapeSizeOnlyRes.data?.applied).toBe(2); // rect + ellipse
    expect(shapeSizeOnlyRes.data?.skipped).toBe(1); // l2d is non-shape
    expect(rectSize.value[0]).toBeGreaterThanOrEqual(100);
    expect(rectSize.value[0]).toBeLessThanOrEqual(120);
    expect(rectSize.value[1]).toBeGreaterThanOrEqual(200);
    expect(rectSize.value[1]).toBeLessThanOrEqual(240);

    comp.selectedLayers = [shapeLayer];
    const bothRes = parseRes(
      h.applyTransform({
        target: 'size_scale',
        sizeTarget: 'both',
        uniform: true,
        min: 60,
        max: 90,
        seed: 16
      })
    );
    expect(bothRes.ok).toBe(true);
    expect(bothRes.data?.applied).toBe(3); // ADBE Scale + rect + ellipse
    expect(shapeLayer.scaleProp.value[0]).toBe(shapeLayer.scaleProp.value[1]);

    // 4c. position: 2D vs 3D, Y disabled, Z preserved on 2D, dimensionsSeparated routing, all disabled skip
    const pos2d = comp.addLayer(
      new MockLayer({ index: 5, name: 'Pos2D', threeDLayer: false, position: [100, 200, 55] })
    );
    const posSep2d = comp.addLayer(
      new MockLayer({
        index: 6,
        name: 'PosSep2D',
        threeDLayer: false,
        dimensionsSeparated: true,
        position: [110, 220, 88]
      })
    );
    const posSep3d = comp.addLayer(
      new MockLayer({
        index: 7,
        name: 'PosSep3D',
        threeDLayer: true,
        dimensionsSeparated: true,
        position: [300, 400, 50]
      })
    );
    comp.selectedLayers = [pos2d, posSep2d, posSep3d];

    const posRes = parseRes(
      h.applyTransform({
        target: 'position',
        valueMode: 'set',
        axes: {
          x: { enabled: true, min: 10, max: 20 },
          y: { enabled: false, min: 0, max: 999 },
          z: { enabled: true, min: -50, max: -10 }
        },
        seed: 21
      })
    );
    expect(posRes.ok).toBe(true);
    expect(posRes.data?.applied).toBe(3);
    expect(posRes.data?.skipped).toBe(0);
    // 2D non-separated: X changed, Y preserved, Z preserved despite z.enabled=true
    expect(pos2d.posProp.value[0]).toBeGreaterThanOrEqual(10);
    expect(pos2d.posProp.value[0]).toBeLessThanOrEqual(20);
    expect(pos2d.posProp.value[1]).toBe(200);
    expect(pos2d.posProp.value[2]).toBe(55);
    // 2D separated: X changed, Y untouched, Z untouched
    expect(posSep2d.xProp!.value).toBeGreaterThanOrEqual(10);
    expect(posSep2d.xProp!.value).toBeLessThanOrEqual(20);
    expect(posSep2d.yProp!.setValueCalls).toBe(0);
    expect(posSep2d.zProp!.setValueCalls).toBe(0);
    expect(posSep2d.zProp!.value).toBe(88);
    // 3D separated: X & Z changed, Y untouched
    expect(posSep3d.xProp!.value).toBeGreaterThanOrEqual(10);
    expect(posSep3d.yProp!.setValueCalls).toBe(0);
    expect(posSep3d.zProp!.value).toBeGreaterThanOrEqual(-50);
    expect(posSep3d.zProp!.value).toBeLessThanOrEqual(-10);

    // All applicable axes disabled on 2D (x=false, y=false, z=true) -> skipped++ + warning, no writes
    const prevSetCount = pos2d.posProp.setValueCalls;
    comp.selectedLayers = [pos2d];
    const noAxesRes = parseRes(
      h.applyTransform({
        target: 'position',
        axes: { x: { enabled: false }, y: { enabled: false }, z: { enabled: true } },
        seed: 22
      })
    );
    expect(noAxesRes.ok).toBe(true);
    expect(noAxesRes.data?.applied).toBe(0);
    expect(noAxesRes.data?.skipped).toBe(1);
    expect(noAxesRes.data?.warnings.some((w) => w.includes('No applicable position axes'))).toBe(true);
    expect(pos2d.posProp.setValueCalls).toBe(prevSetCount);

    // 4d. opacity clamped [0, 100]
    comp.selectedLayers = [pos2d];
    const opRes = parseRes(
      h.applyTransform({ target: 'opacity', min: -50, max: 250, seed: 30 })
    );
    expect(opRes.ok).toBe(true);
    expect(pos2d.opacityProp.value).toBeGreaterThanOrEqual(0);
    expect(pos2d.opacityProp.value).toBeLessThanOrEqual(100);

    // 4e. orientation: 3D-only, skips 2D
    comp.selectedLayers = [pos2d, posSep3d];
    const oriRes = parseRes(
      h.applyTransform({
        target: 'orientation',
        axes: {
          x: { enabled: true, min: 10, max: 20 },
          y: { enabled: false },
          z: { enabled: true, min: 30, max: 40 }
        },
        seed: 31
      })
    );
    expect(oriRes.ok).toBe(true);
    expect(oriRes.data?.applied).toBe(1);
    expect(oriRes.data?.skipped).toBe(1);
    expect(oriRes.data?.warnings.some((w) => w.includes('Orientation requires a 3D layer'))).toBe(true);
    expect(posSep3d.orientationProp.value[0]).toBeGreaterThanOrEqual(10);
    expect(posSep3d.orientationProp.value[1]).toBe(0);
    expect(posSep3d.orientationProp.value[2]).toBeGreaterThanOrEqual(30);

    // 4f. anchor_point: preserves Z on 2D, mutates Z on 3D only when enabled
    comp.selectedLayers = [pos2d, posSep3d];
    const ancRes = parseRes(
      h.applyTransform({
        target: 'anchor_point',
        axes: {
          x: { enabled: true, min: 5, max: 15 },
          y: { enabled: true, min: 25, max: 35 },
          z: { enabled: true, min: 100, max: 120 }
        },
        seed: 32
      })
    );
    expect(ancRes.ok).toBe(true);
    expect(ancRes.data?.applied).toBe(2);
    expect(pos2d.anchorProp.value).toHaveLength(2);
    expect(posSep3d.anchorProp.value[2]).toBeGreaterThanOrEqual(100);
    expect(posSep3d.anchorProp.value[2]).toBeLessThanOrEqual(120);
  });

  it('5. Mode B (Universal Effect Randomizer): filters non-numeric/groups, dispatches mixed 1D/2D/3D, linkAxes, axisOverrides, and crossLayerMatch with effectIndex', () => {
    const comp = new MockComp(1.0);
    const h = createBundleHarness(comp);

    // Layer 1 (two Slider Controls at effectIndex 1 & 2, plus 2D & 3D controls and non-qualifying props)
    const l1Slider1 = new MockProp<number>({
      name: 'Slider',
      matchName: 'ADBE Slider Control-0001',
      value: 10
    });
    const l1SliderFx1 = new MockProp<null>({
      name: 'Slider Control 1',
      matchName: 'ADBE Slider Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 1,
      orderedChildren: [l1Slider1]
    });

    const l1Slider2 = new MockProp<number>({
      name: 'Slider',
      matchName: 'ADBE Slider Control-0001',
      value: 20
    });
    const l1SliderFx2 = new MockProp<null>({
      name: 'Slider Control 2',
      matchName: 'ADBE Slider Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 2,
      orderedChildren: [l1Slider2]
    });

    const l1Point2D = new MockProp<number[]>({
      name: 'Point',
      matchName: 'ADBE Point Control-0001',
      value: [100, 200],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.TwoD_SPATIAL
    });
    const l1PointFx = new MockProp<null>({
      name: 'Point Control',
      matchName: 'ADBE Point Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 3,
      orderedChildren: [l1Point2D]
    });

    const l1Point3D = new MockProp<number[]>({
      name: '3D Point',
      matchName: 'ADBE Point3D Control-0001',
      value: [1, 2, 3],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.ThreeD_SPATIAL
    });
    const l1Point3DFx = new MockProp<null>({
      name: '3D Point Control',
      matchName: 'ADBE Point3D Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 4,
      orderedChildren: [l1Point3D]
    });

    const colorProp = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Color Control-0001',
      value: [1, 0, 0, 1],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.COLOR
    });
    const customProp = new MockProp<unknown>({
      name: 'Histogram',
      matchName: 'ADBE Custom',
      value: null,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.CUSTOM_VALUE
    });
    const boolProp = new MockProp<unknown>({
      name: 'Checkbox',
      matchName: 'ADBE Checkbox',
      value: true
    });
    const strProp = new MockProp<unknown>({
      name: 'Label',
      matchName: 'ADBE Label',
      value: 'hello'
    });
    const readOnlyProp = new MockProp<number>({
      name: 'ReadOnly',
      matchName: 'ADBE ReadOnly',
      value: 5,
      canSetValue: false,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.OneD
    });

    const layer1 = comp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Layer_1',
        selected: true,
        effects: [l1SliderFx1, l1SliderFx2, l1PointFx, l1Point3DFx]
      })
    );

    // Layer 2: Slider 1 at effectIndex 1 (ADBE Slider Control), Slider 2 is a DIFFERENT effect at index 2 (ADBE Angle Control)
    const l2Slider1 = new MockProp<number>({
      name: 'Slider',
      matchName: 'ADBE Slider Control-0001',
      value: 10
    });
    const l2SliderFx1 = new MockProp<null>({
      name: 'Slider Control 1',
      matchName: 'ADBE Slider Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 1,
      orderedChildren: [l2Slider1]
    });
    const l2AngleInsteadOfSlider2 = new MockProp<null>({
      name: 'Angle Control',
      matchName: 'ADBE Angle Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 2,
      orderedChildren: [
        new MockProp<number>({
          name: 'Angle',
          matchName: 'ADBE Angle Control-0001',
          value: 45
        })
      ]
    });
    const layer2 = comp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Layer_2',
        selected: true,
        effects: [l2SliderFx1, l2AngleInsteadOfSlider2]
      })
    );

    // Layer 3: has TWO Slider Controls (index 1 & index 2); we only select l1Slider2 (index 2) for crossLayerMatch test!
    const l3Slider1 = new MockProp<number>({
      name: 'Slider',
      matchName: 'ADBE Slider Control-0001',
      value: 999
    });
    const l3SliderFx1 = new MockProp<null>({
      name: 'Slider Control 1',
      matchName: 'ADBE Slider Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 1,
      orderedChildren: [l3Slider1]
    });
    const l3Slider2 = new MockProp<number>({
      name: 'Slider',
      matchName: 'ADBE Slider Control-0001',
      value: 20
    });
    const l3SliderFx2 = new MockProp<null>({
      name: 'Slider Control 2',
      matchName: 'ADBE Slider Control',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 2,
      orderedChildren: [l3Slider2]
    });
    const layer3 = comp.addLayer(
      new MockLayer({
        index: 3,
        name: 'Layer_3',
        selected: true,
        effects: [l3SliderFx1, l3SliderFx2]
      })
    );

    // 5a. Mixed selection filtering & smart dispatch + axisOverrides
    comp.selectedLayers = [layer1];
    comp.selectedProperties = [
      l1SliderFx1, // group -> skipped
      colorProp, // COLOR -> skipped
      customProp, // CUSTOM_VALUE -> skipped
      boolProp, // non-numeric -> skipped
      strProp, // non-numeric -> skipped
      readOnlyProp, // canSetValue=false -> skipped
      l1Slider1, // 1D -> applied
      l1Point2D, // 2D -> applied
      l1Point3D // 3D -> applied
    ];

    const mixedRes = parseRes(
      h.applyEffects({
        valueMode: 'set',
        min: 0,
        max: 10,
        enable1D: true,
        enable2D: true,
        enable3D: true,
        linkAxes: false,
        axisOverrides: {
          useOverrides: true,
          x: { min: 100, max: 110 },
          y: { min: 200, max: 210 },
          z: { min: 300, max: 310 }
        },
        seed: 51
      })
    );
    expect(mixedRes.ok).toBe(true);
    expect(mixedRes.data?.applied).toBe(3);
    expect(mixedRes.data?.skipped).toBe(6);
    expect(l1Slider1.value).toBeGreaterThanOrEqual(100);
    expect(l1Slider1.value).toBeLessThanOrEqual(110);
    expect(l1Point2D.value[0]).toBeGreaterThanOrEqual(100);
    expect(l1Point2D.value[1]).toBeGreaterThanOrEqual(200);
    expect(l1Point3D.value[0]).toBeGreaterThanOrEqual(100);
    expect(l1Point3D.value[1]).toBeGreaterThanOrEqual(200);
    expect(l1Point3D.value[2]).toBeGreaterThanOrEqual(300);

    // 5b. Dimension toggles (enable1D/2D/3D) + linkAxes uniform
    const prevSlider = l1Slider1.value;
    comp.selectedProperties = [l1Slider1, l1Point2D, l1Point3D];
    const toggleRes = parseRes(
      h.applyEffects({
        enable1D: false,
        enable2D: true,
        enable3D: true,
        linkAxes: true,
        min: 10,
        max: 50,
        seed: 52
      })
    );
    expect(toggleRes.ok).toBe(true);
    expect(toggleRes.data?.applied).toBe(2);
    expect(toggleRes.data?.skipped).toBe(1);
    expect(l1Slider1.value).toBe(prevSlider);
    expect(l1Point2D.value[0]).toBe(l1Point2D.value[1]);
    expect(l1Point3D.value[0]).toBe(l1Point3D.value[1]);
    expect(l1Point3D.value[1]).toBe(l1Point3D.value[2]);

    // 5c. crossLayerMatch with effectIndex 2 disambiguation + no double-apply + no skipped increment on dedup hit
    l1Slider2.setValueCalls = 0;
    l3Slider2.setValueCalls = 0;
    l3Slider1.setValueCalls = 0;
    comp.selectedLayers = [layer1, layer2, layer3];
    comp.selectedProperties = [l1Slider2]; // effectIndex = 2, matchName = ADBE Slider Control

    const crossRes = parseRes(
      h.applyEffects({
        crossLayerMatch: true,
        min: 40,
        max: 80,
        seed: 53
      })
    );
    expect(crossRes.ok).toBe(true);
    // layer1 (direct hit, deduped silently in cross-layer loop -> 1 applied),
    // layer2 (effectIndex 2 is Angle Control, mismatch -> 1 skipped),
    // layer3 (effectIndex 2 is Slider Control 2 -> 1 applied, Slider Control 1 untouched!)
    expect(crossRes.data?.applied).toBe(2);
    expect(crossRes.data?.skipped).toBe(1);
    expect(l1Slider2.setValueCalls).toBe(1);
    expect(l3Slider2.setValueCalls).toBe(1);
    expect(l3Slider1.setValueCalls).toBe(0);
    expect(l3Slider1.value).toBe(999);
    // Independent RNG draw per matched layer property
    expect(l1Slider2.value).not.toBe(l3Slider2.value);

    // 5d. Works even when PropertyType / PropertyValueType globals are undefined in minimal host mocks
    h.setEnums({ includePropertyType: false, includePropertyValueType: false });
    comp.selectedLayers = [layer1];
    comp.selectedProperties = [l1Slider1];
    const noEnumRes = parseRes(h.applyEffects({ min: 1, max: 5, seed: 54 }));
    expect(noEnumRes.ok).toBe(true);
    expect(noEnumRes.data?.applied).toBe(1);
    expect(l1Slider1.value).toBeGreaterThanOrEqual(1);
    expect(l1Slider1.value).toBeLessThanOrEqual(5);
  });

  it('6. Mode C (Gradient): covers smooth/stops_only/spread sampling and all 4 targets (selected_color_props, shape_layers, text_layers, other_layers)', () => {
    const comp = new MockComp(1.0);
    const h = createBundleHarness(comp);

    const bwStops = [
      { pos: 1, hex: '#ffffff' }, // unsorted + 6-digit
      { pos: 0, hex: '#000' } // 3-digit expansion
    ];

    // 6a. selected_color_props with spread sampling, alpha preservation, keyframes, and crossLayerMatch (effectIndex 2 disambiguation)
    const fx1ColorA = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Fill-0002',
      value: [0.2, 0.2, 0.2, 0.35],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.COLOR
    });
    const fx1FillA = new MockProp<null>({
      name: 'Fill',
      matchName: 'ADBE Fill',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 1,
      orderedChildren: [fx1ColorA]
    });
    const fx2ColorA = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Fill-0002',
      value: [0.4, 0.4, 0.4, 0.6],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.COLOR
    });
    const fx2FillA = new MockProp<null>({
      name: 'Fill 2',
      matchName: 'ADBE Fill',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 2,
      orderedChildren: [fx2ColorA]
    });
    const fx1ColorB = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Fill-0002',
      value: [0.2, 0.2, 0.2, 0.75],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.COLOR,
      keyTimes: [0, 1],
      keyValues: [
        [0.1, 0.1, 0.1, 0.25],
        [0.2, 0.2, 0.2, 0.85]
      ]
    });
    const fx1FillB = new MockProp<null>({
      name: 'Fill',
      matchName: 'ADBE Fill',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 1,
      orderedChildren: [fx1ColorB]
    });
    const fx2ColorB = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Fill-0002',
      value: [0.9, 0.9, 0.9, 0.5],
      propertyValueType: AE_PROPERTY_VALUE_TYPE.COLOR
    });
    const fx2FillB = new MockProp<null>({
      name: 'Fill 2',
      matchName: 'ADBE Fill',
      value: null,
      propertyType: AE_PROPERTY_TYPE.NAMED_GROUP,
      propertyValueType: AE_PROPERTY_VALUE_TYPE.NO_VALUE,
      propertyIndex: 2,
      orderedChildren: [fx2ColorB]
    });
    const layerA = comp.addLayer(
      new MockLayer({ index: 1, name: 'ColorA', selected: true, effects: [fx1FillA, fx2FillA] })
    );
    const layerB = comp.addLayer(
      new MockLayer({ index: 2, name: 'ColorB', selected: true, effects: [fx1FillB, fx2FillB] })
    );

    comp.selectedLayers = [layerA, layerB];
    comp.selectedProperties = [fx1ColorA];
    const colorSpreadRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'spread',
        spreadJitter: 0,
        target: 'selected_color_props',
        crossLayerMatch: true,
        key: true,
        seed: 60
      })
    );
    expect(colorSpreadRes.ok).toBe(true);
    expect(colorSpreadRes.data?.applied).toBe(2);
    expect(colorSpreadRes.data?.skipped).toBe(0);
    // Spread across 2 targets: idx=0 -> t=0 (#000000), idx=1 -> t=1 (#ffffff); effectIndex 2 untouched
    expect(fx1ColorA.value).toEqual([0, 0, 0, 0.35]);
    expect(fx1ColorB.keyValues[0]).toEqual([1, 1, 1, 0.25]);
    expect(fx1ColorB.keyValues[1]).toEqual([1, 1, 1, 0.85]);
    expect(fx2ColorA.value).toEqual([0.4, 0.4, 0.4, 0.6]);
    expect(fx2ColorB.value).toEqual([0.9, 0.9, 0.9, 0.5]);

    // spreadJitter > 0 still clamps output RGB in [0, 1]
    comp.selectedProperties = [fx2ColorA, fx2ColorB];
    const jitterRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'spread',
        spreadJitter: 0.4,
        target: 'selected_color_props',
        crossLayerMatch: false,
        seed: 601
      })
    );
    expect(jitterRes.ok).toBe(true);
    expect(fx2ColorA.value[0]).toBeGreaterThanOrEqual(0);
    expect(fx2ColorA.value[0]).toBeLessThanOrEqual(1);
    expect(fx2ColorA.value[3]).toBe(0.6);

    // 6b. shape_layers: stops_only, fill/stroke/both, per_layer vs per_group, enabled===false skip & includeDisabledVectors opt-in
    const fillEnabled = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Vector Fill Color',
      value: [0, 0, 0, 0.5]
    });
    const fillGroupEnabled = new MockProp<null>({
      name: 'Fill 1',
      matchName: 'ADBE Vector Graphic - Fill',
      value: null,
      enabled: true,
      orderedChildren: [fillEnabled]
    });
    const strokeDisabled = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Vector Stroke Color',
      value: [0.9, 0.9, 0.9, 0.9]
    });
    const strokeGroupDisabled = new MockProp<null>({
      name: 'Stroke 1',
      matchName: 'ADBE Vector Graphic - Stroke',
      value: null,
      enabled: false,
      orderedChildren: [strokeDisabled]
    });
    const fill2Enabled = new MockProp<number[]>({
      name: 'Color',
      matchName: 'ADBE Vector Fill Color',
      value: [0, 0, 0, 1]
    });
    const vectorSubGroup = new MockProp<null>({
      name: 'Shape Group',
      matchName: 'ADBE Vector Group',
      value: null,
      orderedChildren: [
        new MockProp<null>({
          name: 'Contents',
          matchName: 'ADBE Vectors Group',
          value: null,
          orderedChildren: [
            fillGroupEnabled,
            strokeGroupDisabled,
            new MockProp<null>({
              name: 'Fill 2',
              matchName: 'ADBE Vector Graphic - Fill',
              value: null,
              enabled: true,
              orderedChildren: [fill2Enabled]
            })
          ]
        })
      ]
    });
    const shapeLayer = comp.addLayer(
      new MockLayer({
        index: 3,
        name: 'VectorShape',
        rootVectors: new MockProp<null>({
          name: 'Contents',
          matchName: 'ADBE Root Vectors Group',
          value: null,
          orderedChildren: [vectorSubGroup]
        })
      })
    );
    comp.selectedLayers = [shapeLayer];

    const shapePerLayerRes = parseRes(
      h.applyGradient({
        stops: [
          { pos: 0, hex: '#ff0000' },
          { pos: 1, hex: '#0000ff' }
        ],
        samplingMode: 'stops_only',
        target: 'shape_layers',
        shapeScope: 'both',
        shapeGranularity: 'per_layer',
        includeDisabledVectors: false,
        seed: 61
      })
    );
    expect(shapePerLayerRes.ok).toBe(true);
    expect(shapePerLayerRes.data?.applied).toBe(1); // 1 shape layer
    // Both enabled fills get the same sampled stop color, disabled stroke untouched
    expect(fillEnabled.value.slice(0, 3)).toEqual(fill2Enabled.value.slice(0, 3));
    expect(fillEnabled.value[3]).toBe(0.5);
    expect(strokeDisabled.value).toEqual([0.9, 0.9, 0.9, 0.9]);
    // stops_only returns exact red [1,0,0] or exact blue [0,0,1]
    expect(
      (fillEnabled.value[0] === 1 && fillEnabled.value[2] === 0) ||
        (fillEnabled.value[0] === 0 && fillEnabled.value[2] === 1)
    ).toBe(true);

    // includeDisabledVectors: true + per_group + spread spans 3 props (fill1, stroke1, fill2)
    const shapePerGroupRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'spread',
        target: 'shape_layers',
        shapeScope: 'both',
        shapeGranularity: 'per_group',
        includeDisabledVectors: true,
        seed: 62
      })
    );
    expect(shapePerGroupRes.ok).toBe(true);
    expect(shapePerGroupRes.data?.applied).toBe(3);
    expect(fillEnabled.value).toEqual([0, 0, 0, 0.5]);
    expect(strokeDisabled.value).toEqual([0.5, 0.5, 0.5, 0.9]);
    expect(fill2Enabled.value).toEqual([1, 1, 1, 1]);

    // 6c. text_layers: 3-element RGB, try/catch guard, textScope:'both' on fill-only text has no bogus warning/skip
    const fillOnlyDoc = {
      applyFill: true,
      applyStroke: false,
      fillColor: [0, 0, 0],
      get strokeColor(): number[] {
        throw new Error('strokeColor unavailable when applyStroke is false');
      }
    };
    const textFillOnlyLayer = comp.addLayer(
      new MockLayer({
        index: 4,
        name: 'FillOnlyText',
        textDocProp: new MockProp<Record<string, unknown>>({
          name: 'Source Text',
          matchName: 'ADBE Text Document',
          value: fillOnlyDoc
        })
      })
    );
    const throwingApplyStrokeDoc = {
      applyFill: false,
      get applyStroke(): boolean {
        throw new Error('Host applyStroke getter threw');
      }
    };
    const textBadLayer = comp.addLayer(
      new MockLayer({
        index: 5,
        name: 'BrokenText',
        textDocProp: new MockProp<Record<string, unknown>>({
          name: 'Source Text',
          matchName: 'ADBE Text Document',
          value: throwingApplyStrokeDoc
        })
      })
    );

    comp.selectedLayers = [textFillOnlyLayer];
    const textCleanRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'smooth',
        target: 'text_layers',
        textScope: 'both',
        seed: 63
      })
    );
    expect(textCleanRes.ok).toBe(true);
    expect(textCleanRes.data?.applied).toBe(1);
    expect(textCleanRes.data?.skipped).toBe(0);
    expect(textCleanRes.data?.warnings).toEqual([]);
    expect(fillOnlyDoc.fillColor).toHaveLength(3);
    expect(fillOnlyDoc.fillColor[0]).toBeGreaterThanOrEqual(0);
    expect(fillOnlyDoc.fillColor[0]).toBeLessThanOrEqual(1);

    comp.selectedLayers = [textBadLayer];
    const textErrGuardRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'smooth',
        target: 'text_layers',
        textScope: 'both',
        seed: 64
      })
    );
    expect(textErrGuardRes.ok).toBe(true);
    expect(textErrGuardRes.data?.applied).toBe(0);
    expect(textErrGuardRes.data?.skipped).toBe(1);
    expect(textErrGuardRes.data?.warnings).toHaveLength(1);

    const textKeyedLayer = comp.addLayer(
      new MockLayer({
        index: 11,
        name: 'KeyedText',
        textDocProp: new MockProp<Record<string, unknown>>({
          name: 'Source Text',
          matchName: 'ADBE Text Document',
          value: { applyFill: true, applyStroke: true, fillColor: [0, 0, 0], strokeColor: [0, 0, 0] },
          keyTimes: [0, 1],
          keyValues: [
            { applyFill: true, applyStroke: false, fillColor: [0, 0, 0] },
            { applyFill: false, applyStroke: true, strokeColor: [0, 0, 0] }
          ]
        })
      })
    );
    comp.selectedLayers = [textKeyedLayer];
    const textKeyedRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'smooth',
        target: 'text_layers',
        textScope: 'both',
        key: true,
        seed: 641
      })
    );
    expect(textKeyedRes.ok).toBe(true);
    expect(textKeyedRes.data?.applied).toBe(1);
    expect(textKeyedLayer.textDocProp!.setValueAtKeyHistory.map((e) => e.k)).toEqual([1, 2]);
    expect((textKeyedLayer.textDocProp!.keyValues[0].fillColor as number[])).toHaveLength(3);
    expect((textKeyedLayer.textDocProp!.keyValues[1].strokeColor as number[])).toHaveLength(3);

    // 6d. other_layers: fill_effect (reuses existing vs adds ADBE Fill)
    const noFxLayer = comp.addLayer(new MockLayer({ index: 6, name: 'AddFillLayer' }));
    const blockedFxLayer = comp.addLayer(
      new MockLayer({ index: 7, name: 'NoParade', noEffectsParade: true })
    );
    comp.selectedLayers = [layerA, noFxLayer, blockedFxLayer];

    const fillEffectRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'spread',
        target: 'other_layers',
        otherLayerMode: 'fill_effect',
        seed: 65
      })
    );
    expect(fillEffectRes.ok).toBe(true);
    expect(fillEffectRes.data?.applied).toBe(2); // layerA (reused) + noFxLayer (added)
    expect(fillEffectRes.data?.skipped).toBe(1); // blockedFxLayer
    expect(layerA.effectParade!.numProperties).toBe(2); // reused existing Fill without adding a 3rd
    expect(noFxLayer.effectParade!.numProperties).toBe(1); // added ADBE Fill
    const addedColorProp = noFxLayer.effectParade!.property(1)!.property('ADBE Fill-0002')!;
    expect(addedColorProp.value).toEqual([1, 1, 1, 1]);

    // 6e. other_layers: solid_source shared FootageItem detection (both comp layers and usedIn) + single warning + dedup
    const sharedSolidSource: MockSolidSource = {
      name: 'Shared_Blue_Solid',
      usedIn: [comp, {}], // usedIn.length > 1
      mainSource: { color: [0, 0, 1] }
    };
    const uniqueSolidSource: MockSolidSource = {
      name: 'Unique_Solid',
      usedIn: [comp],
      mainSource: { color: [0.5, 0.5, 0.5] }
    };
    const s1 = comp.addLayer(
      new MockLayer({ index: 8, name: 'Solid_1', source: sharedSolidSource })
    );
    const s2 = comp.addLayer(
      new MockLayer({ index: 9, name: 'Solid_2', source: sharedSolidSource })
    );
    const s3 = comp.addLayer(
      new MockLayer({ index: 10, name: 'Solid_3', source: uniqueSolidSource })
    );
    comp.selectedLayers = [s1, s2, s3];

    const solidRes = parseRes(
      h.applyGradient({
        stops: bwStops,
        samplingMode: 'spread',
        target: 'other_layers',
        otherLayerMode: 'solid_source',
        seed: 66
      })
    );
    expect(solidRes.ok).toBe(true);
    // 2 unique solid sources applied (s1 & s3); s2 deduplicated as skipped
    expect(solidRes.data?.applied).toBe(2);
    expect(solidRes.data?.skipped).toBe(1);
    const sharedWarnings = solidRes.data!.warnings.filter((w) =>
      w.includes('Shared_Blue_Solid')
    );
    expect(sharedWarnings).toHaveLength(1);
    // Spread across 2 unique targets: sharedSolidSource gets t=0 ([0,0,0]) and isn't overwritten by s2; uniqueSolidSource gets t=1 ([1,1,1])
    expect(sharedSolidSource.mainSource.color).toEqual([0, 0, 0]);
    expect(uniqueSolidSource.mainSource.color).toEqual([1, 1, 1]);
  });
});
