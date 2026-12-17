import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { buildSync } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import {
  getLayerVisualWorldBounds,
  getLayerWorldZ,
  offsetLayerPosition,
  offsetLayerPositionAllKeys,
  offsetLayerZ,
  serializeEs3,
  toJson,
  withUndoGroup
} from '../src/jsx/ae/aeUtils.js';
import {
  alignLayersGrid,
  alignLayersZ,
  batchRenameLayers,
  captureFrame,
  evalJsx,
  getProjectTree,
  inspectLayer,
  jumpCti,
  moveAnchorGrid,
  scanExpressionErrors,
  selectLayers,
  smartCenterNull,
  stepCti,
  trimLayersToWorkArea,
  type AlignGridMode,
  type AlignLayersData,
  type AlignZData,
  type AnchorGridPosition,
  type CaptureFramePayload,
  type CtiNavData,
  type EvalJsxPayload,
  type EvalResult,
  type ExpressionScanPayload,
  type LayerInspectPayload,
  type ProjectTreePayload,
  type SelectLayersPayload
} from '../src/jsx/index.js';

interface MockPropertyOptions<T> {
  name?: string;
  matchName?: string;
  value: T;
  dimensionsSeparated?: boolean;
  numKeys?: number;
  keyTimes?: number[];
  keyValues?: T[];
  expression?: string;
  expressionEnabled?: boolean;
  expressionError?: string;
  propertyType?: string;
  propertyValueType?: string;
  throwOnValueRead?: boolean;
  children?: Record<string, MockProperty<unknown>>;
  orderedChildren?: Array<MockProperty<unknown>>;
  throwOnSet?: boolean;
  valueAtTimeFn?: (time: number) => T;
}

class MockProperty<T> {
  public name?: string;
  public matchName?: string;
  public dimensionsSeparated?: boolean;
  public numKeys: number;
  public expression?: string;
  public expressionEnabled?: boolean;
  public expressionError?: string;
  public propertyType?: string;
  public propertyValueType?: string;
  public lastSetValueAtTime: { time: number; value: T } | null = null;
  public setValueAtTimeHistory: Array<{ time: number; value: T }> = [];
  public setValueCalls = 0;
  public setValueAtTimeCalls = 0;
  private _value: T;
  private readonly keyTimes?: number[];
  private readonly keyValues?: T[];
  private readonly throwOnValueRead: boolean;
  private readonly children: Record<string, MockProperty<unknown>>;
  private readonly orderedChildren: Array<MockProperty<unknown>>;
  private readonly throwOnSet: boolean;
  private readonly valueAtTimeFn?: (time: number) => T;

  constructor(opts: MockPropertyOptions<T>) {
    this.name = opts.name;
    this.matchName = opts.matchName;
    this._value = opts.value;
    this.dimensionsSeparated = opts.dimensionsSeparated;
    this.numKeys = opts.numKeys ?? 0;
    this.keyTimes = opts.keyTimes;
    this.keyValues = opts.keyValues;
    this.expression = opts.expression;
    this.expressionEnabled = opts.expressionEnabled;
    this.expressionError = opts.expressionError;
    this.propertyType = opts.propertyType;
    this.propertyValueType = opts.propertyValueType;
    this.throwOnValueRead = opts.throwOnValueRead ?? false;
    this.children = opts.children ?? {};
    this.orderedChildren = opts.orderedChildren ?? [];
    this.throwOnSet = opts.throwOnSet ?? false;
    this.valueAtTimeFn = opts.valueAtTimeFn;
  }

  public get value(): T {
    if (this.throwOnValueRead) {
      throw new Error('Mocked AE NO_VALUE/CUSTOM_VALUE access');
    }
    return this._value;
  }

  public set value(next: T) {
    this._value = next;
  }

  public get numProperties(): number {
    return this.orderedChildren.length;
  }

  public valueAtTime(time: number, _preExpression: boolean): T {
    if (this.throwOnValueRead) {
      throw new Error('Mocked AE NO_VALUE/CUSTOM_VALUE access');
    }
    if (this.valueAtTimeFn) {
      return this.valueAtTimeFn(time);
    }
    return this._value;
  }

  public keyTime(k: number): number {
    if (k < 1 || k > this.numKeys) {
      throw new Error(`Keyframe index out of range (1-based): ${k}`);
    }
    return this.keyTimes?.[k - 1] ?? k - 1;
  }

  public keyValue(k: number): T {
    if (k < 1 || k > this.numKeys) {
      throw new Error(`Keyframe index out of range (1-based): ${k}`);
    }
    if (this.throwOnValueRead) {
      throw new Error('Mocked AE NO_VALUE/CUSTOM_VALUE keyValue access');
    }
    return this.keyValues?.[k - 1] ?? this._value;
  }

  public setValue(next: T): void {
    if (this.throwOnSet) {
      throw new Error('Mocked AE setValue failure');
    }
    this.setValueCalls++;
    this._value = next;
  }

  public setValueAtTime(time: number, next: T): void {
    if (this.throwOnSet) {
      throw new Error('Mocked AE setValueAtTime failure');
    }
    this.setValueAtTimeCalls++;
    this.lastSetValueAtTime = { time, value: next };
    this.setValueAtTimeHistory.push({ time, value: next });
    this._value = next;
  }

  public property(key: string | number): MockProperty<unknown> | null {
    if (typeof key === 'number') {
      return this.orderedChildren[key - 1] ?? null;
    }
    return this.children[key] ?? null;
  }
}

interface MockLayerConfig {
  index: number;
  name: string;
  type?: string;
  nullLayer?: boolean;
  adjustmentLayer?: boolean;
  width?: number;
  height?: number;
  inPoint?: number;
  outPoint?: number;
  startTime?: number;
  enabled?: boolean;
  selected?: boolean;
  solo?: boolean;
  locked?: boolean;
  shy?: boolean;
  threeDLayer?: boolean;
  rect?: { left: number; top: number; width: number; height: number } | null;
  anchor?: number[];
  anchorKeys?: number;
  anchorKeyTimes?: number[];
  anchorKeyValues?: number[][];
  position?: number[];
  positionKeys?: number;
  positionKeyTimes?: number[];
  positionKeyValues?: number[][];
  positionExpression?: string;
  positionExpressionEnabled?: boolean;
  positionExpressionError?: string;
  opacity?: number;
  opacityPropertyValueType?: string;
  opacityThrowOnRead?: boolean;
  dimensionsSeparated?: boolean;
  separatedNames?: 'matchName' | 'displayName';
  scale?: number[];
  rotationZ?: number;
  throwOnAnchorSet?: boolean;
  effects?: Array<MockProperty<unknown>>;
  rootProperties?: Array<MockProperty<unknown>>;
}

class MockLayer {
  public index: number;
  public name: string;
  public type: string;
  public nullLayer: boolean;
  public adjustmentLayer: boolean;
  public width: number;
  public height: number;
  public inPoint: number;
  public outPoint: number;
  public startTime: number;
  public enabled: boolean;
  public selected: boolean;
  public solo: boolean;
  public locked: boolean;
  public shy: boolean;
  public threeDLayer: boolean;
  public parent: MockLayer | null = null;
  public jumpParentCalls: MockLayer[] = [];
  public transform: { property: (name: string) => MockProperty<unknown> | null };
  public readonly anchorProp: MockProperty<number[]>;
  public readonly posProp: MockProperty<number[]>;
  public readonly xProp?: MockProperty<number>;
  public readonly yProp?: MockProperty<number>;
  public readonly zProp?: MockProperty<number>;
  private readonly rect: { left: number; top: number; width: number; height: number } | null;
  private readonly effectParade: MockProperty<null> | null;
  private readonly rootProperties: Array<MockProperty<unknown>>;
  private compRef: MockComp | null = null;

  constructor(cfg: MockLayerConfig) {
    this.index = cfg.index;
    this.name = cfg.name;
    this.type = cfg.type ?? (cfg.nullLayer ? 'NullLayer' : 'AVLayer');
    this.nullLayer = cfg.nullLayer ?? false;
    this.adjustmentLayer = cfg.adjustmentLayer ?? false;
    this.width = cfg.width ?? 100;
    this.height = cfg.height ?? 100;
    this.inPoint = cfg.inPoint ?? 0;
    this.outPoint = cfg.outPoint ?? 10;
    this.startTime = cfg.startTime ?? 0;
    this.enabled = cfg.enabled ?? true;
    this.selected = cfg.selected ?? false;
    this.solo = cfg.solo ?? false;
    this.locked = cfg.locked ?? false;
    this.shy = cfg.shy ?? false;
    this.threeDLayer = cfg.threeDLayer ?? false;
    this.rect = cfg.rect === undefined ? null : cfg.rect;

    this.anchorProp = new MockProperty<number[]>({
      name: 'Anchor Point',
      matchName: 'ADBE Anchor Point',
      value: cfg.anchor ?? [0, 0],
      numKeys: cfg.anchorKeys ?? 0,
      keyTimes: cfg.anchorKeyTimes,
      keyValues: cfg.anchorKeyValues,
      throwOnSet: cfg.throwOnAnchorSet ?? false
    });

    const separated = cfg.dimensionsSeparated ?? false;
    const initPos = cfg.position ?? [500, 500];
    const posChildren: Record<string, MockProperty<unknown>> = {};

    if (separated) {
      this.xProp = new MockProperty<number>({
        name: 'X Position',
        matchName: 'ADBE Position_0',
        value: initPos[0] ?? 0,
        numKeys: cfg.positionKeys ?? 0
      });
      this.yProp = new MockProperty<number>({
        name: 'Y Position',
        matchName: 'ADBE Position_1',
        value: initPos[1] ?? 0,
        numKeys: cfg.positionKeys ?? 0
      });
      if (initPos.length >= 3) {
        this.zProp = new MockProperty<number>({
          name: 'Z Position',
          matchName: 'ADBE Position_2',
          value: initPos[2] ?? 0,
          numKeys: cfg.positionKeys ?? 0
        });
      }
      const useDisplay = cfg.separatedNames === 'displayName';
      posChildren[useDisplay ? 'X Position' : 'ADBE Position_0'] = this.xProp;
      posChildren[useDisplay ? 'Y Position' : 'ADBE Position_1'] = this.yProp;
      if (this.zProp) {
        posChildren[useDisplay ? 'Z Position' : 'ADBE Position_2'] = this.zProp;
      }
    }

    this.posProp = new MockProperty<number[]>({
      name: 'Position',
      matchName: 'ADBE Position',
      value: initPos,
      dimensionsSeparated: separated,
      numKeys: cfg.positionKeys ?? 0,
      keyTimes: cfg.positionKeyTimes,
      keyValues: cfg.positionKeyValues,
      expression: cfg.positionExpression,
      expressionEnabled: cfg.positionExpressionEnabled,
      expressionError: cfg.positionExpressionError,
      children: posChildren
    });

    const scaleProp = new MockProperty<number[]>({
      name: 'Scale',
      matchName: 'ADBE Scale',
      value: cfg.scale ?? [100, 100]
    });
    const rotProp = new MockProperty<number>({
      name: 'Rotation',
      matchName: 'ADBE Rotate Z',
      value: cfg.rotationZ ?? 0
    });
    const opacityProp = new MockProperty<number>({
      name: 'Opacity',
      matchName: 'ADBE Opacity',
      value: cfg.opacity ?? 100,
      propertyValueType: cfg.opacityPropertyValueType,
      throwOnValueRead: cfg.opacityThrowOnRead
    });

    const propMap: Record<string, MockProperty<unknown>> = {
      'ADBE Anchor Point': this.anchorProp,
      'Anchor Point': this.anchorProp,
      'ADBE Position': this.posProp,
      Position: this.posProp,
      'ADBE Scale': scaleProp,
      Scale: scaleProp,
      'ADBE Rotate Z': rotProp,
      Rotation: rotProp,
      'Z Rotation': rotProp,
      'ADBE Opacity': opacityProp,
      Opacity: opacityProp,
      ...posChildren
    };

    this.transform = {
      property: (name: string) => propMap[name] ?? null
    };

    this.effectParade = cfg.effects
      ? new MockProperty<null>({
          name: 'Effects',
          matchName: 'ADBE Effect Parade',
          value: null,
          propertyType: 'INDEXED_GROUP',
          propertyValueType: 'NO_VALUE',
          orderedChildren: cfg.effects
        })
      : null;

    this.rootProperties = cfg.rootProperties ?? [];
  }

  public get numProperties(): number | undefined {
    return this.rootProperties.length > 0 ? this.rootProperties.length : undefined;
  }

  public attachComp(comp: MockComp): void {
    this.compRef = comp;
  }

  public property(key: string | number): unknown {
    if (typeof key === 'number') {
      return this.rootProperties[key - 1] ?? null;
    }
    if (key === 'ADBE Transform Group') {
      return this.transform;
    }
    if (key === 'ADBE Effect Parade' || key === 'Effects') {
      return this.effectParade;
    }
    return null;
  }

  public sourceRectAtTime(_time: number, _extents: boolean) {
    if (this.rect) {
      return { ...this.rect };
    }
    return { left: 0, top: 0, width: this.width, height: this.height };
  }

  public setParentWithJump(newParent: MockLayer): void {
    this.jumpParentCalls.push(newParent);
    this.parent = newParent;
  }

  public moveBefore(target: MockLayer): void {
    if (!this.compRef) return;
    this.compRef.moveLayerBefore(this, target);
  }
}

class MockComp {
  public name: string;
  public width: number;
  public height: number;
  public duration: number;
  public frameRate: number;
  public time: number;
  public workAreaStart: number;
  public workAreaDuration: number;
  public selectedLayers: MockLayer[] = [];
  public layerList: MockLayer[] = [];
  public saveFrameToPng?: (time: number, file: unknown) => void;
  public layers: { addNull: (duration: number) => MockLayer };

  constructor(opts?: {
    name?: string;
    width?: number;
    height?: number;
    duration?: number;
    frameRate?: number;
    time?: number;
    workAreaStart?: number;
    workAreaDuration?: number;
  }) {
    this.name = opts?.name ?? 'Main_Comp';
    this.width = opts?.width ?? 1920;
    this.height = opts?.height ?? 1080;
    this.duration = opts?.duration ?? 10;
    this.frameRate = opts?.frameRate ?? 24;
    this.time = opts?.time ?? 1.5;
    this.workAreaStart = opts?.workAreaStart ?? 2;
    this.workAreaDuration = opts?.workAreaDuration ?? 4.5;

    this.layers = {
      addNull: (duration: number) => {
        const nullLayer = new MockLayer({
          index: 1,
          name: 'Null 1',
          nullLayer: true,
          inPoint: 0,
          outPoint: duration,
          position: [this.width / 2, this.height / 2],
          anchor: [0, 0]
        });
        nullLayer.attachComp(this);
        this.layerList.unshift(nullLayer);
        this.reindex();
        return nullLayer;
      }
    };
  }

  public get numLayers(): number {
    return this.layerList.length;
  }

  public layer(idx: number): MockLayer | null {
    return this.layerList[idx - 1] ?? null;
  }

  public addLayer(layer: MockLayer): MockLayer {
    layer.attachComp(this);
    this.layerList.push(layer);
    this.reindex();
    return layer;
  }

  public moveLayerBefore(layer: MockLayer, target: MockLayer): void {
    const fromIdx = this.layerList.indexOf(layer);
    const targetIdx = this.layerList.indexOf(target);
    if (fromIdx === -1 || targetIdx === -1 || fromIdx === targetIdx) {
      return;
    }
    this.layerList.splice(fromIdx, 1);
    const newTargetIdx = this.layerList.indexOf(target);
    this.layerList.splice(newTargetIdx, 0, layer);
    this.reindex();
  }

  private reindex(): void {
    for (let i = 0; i < this.layerList.length; i++) {
      this.layerList[i].index = i + 1;
    }
  }
}

interface MockAppCounters {
  beginUndoCalls: string[];
  endUndoCount: number;
}

function installMockApp(options?: {
  activeComp?: MockComp | null;
  extraItems?: unknown[];
}): MockAppCounters {
  const counters: MockAppCounters = {
    beginUndoCalls: [],
    endUndoCount: 0
  };

  const items: unknown[] = [];
  if (options?.activeComp) {
    items.push(options.activeComp);
  }
  if (options?.extraItems) {
    items.push(...options.extraItems);
  }

  (globalThis as Record<string, unknown>).app = {
    version: '25.1.0x68',
    beginUndoGroup: (label: string) => {
      counters.beginUndoCalls.push(label);
    },
    endUndoGroup: () => {
      counters.endUndoCount++;
    },
    project: {
      bitsPerChannel: 16,
      activeItem: options?.activeComp === undefined ? null : options.activeComp,
      get numItems() {
        return items.length;
      },
      item: (i: number) => items[i - 1] ?? null
    }
  };

  return counters;
}

function parseEval<T>(raw: string): EvalResult<T> {
  return JSON.parse(raw) as EvalResult<T>;
}

afterEach(() => {
  const g = globalThis as Record<string, unknown>;
  delete g.app;
  delete g.File;
  delete g.Folder;
  delete g.$;
  delete g.PropertyValueType;
  delete g.PropertyType;
});

describe('ExtendScript Fast Layer (AE Host Mock)', () => {
  it('repositions anchor across all 9-grid + bottom positions with rotation, scale, keyframes, 3D Z, and dimensionsSeparated', () => {
    const cases: Array<{ pos: AnchorGridPosition; nx: number; ny: number }> = [
      { pos: 'tl', nx: 0, ny: 0 },
      { pos: 'tc', nx: 0.5, ny: 0 },
      { pos: 'tr', nx: 1, ny: 0 },
      { pos: 'ml', nx: 0, ny: 0.5 },
      { pos: 'mc', nx: 0.5, ny: 0.5 },
      { pos: 'mr', nx: 1, ny: 0.5 },
      { pos: 'bl', nx: 0, ny: 1 },
      { pos: 'bc', nx: 0.5, ny: 1 },
      { pos: 'br', nx: 1, ny: 1 },
      { pos: 'bottom', nx: 0.5, ny: 1 }
    ];

    for (const c of cases) {
      const comp = new MockComp({ time: 2.0 });
      const layer = comp.addLayer(
        new MockLayer({
          index: 1,
          name: `Box_${c.pos}`,
          rect: { left: -50, top: -25, width: 200, height: 100 },
          anchor: [10, 5, 33],
          anchorKeys: 2,
          position: [400, 300, 77],
          positionKeys: 1,
          dimensionsSeparated: true,
          scale: [200, 50],
          rotationZ: 90
        })
      );
      comp.selectedLayers = [layer];
      const counters = installMockApp({ activeComp: comp });

      const res = parseEval<{ position: AnchorGridPosition; updatedCount: number }>(
        moveAnchorGrid(c.pos)
      );

      expect(res.ok).toBe(true);
      expect(res.action).toBe('moveAnchorGrid');
      expect(res.data).toEqual({ position: c.pos, updatedCount: 1 });
      expect(counters.beginUndoCalls).toHaveLength(1);
      expect(counters.endUndoCount).toBe(1);

      const expectedAx = -50 + 200 * c.nx;
      const expectedAy = -25 + 100 * c.ny;
      expect(layer.anchorProp.value).toEqual([expectedAx, expectedAy, 33]);
      expect(layer.anchorProp.setValueAtTimeCalls).toBe(1);
      expect(layer.anchorProp.lastSetValueAtTime?.time).toBe(2.0);

      // With rotationZ = 90deg, sx = 2, sy = 0.5:
      // compDx = -dy * sy, compDy = dx * sx
      const dx = expectedAx - 10;
      const dy = expectedAy - 5;
      const expectedPx = 400 + -dy * 0.5;
      const expectedPy = 300 + dx * 2;

      expect(layer.xProp!.value).toBeCloseTo(expectedPx, 6);
      expect(layer.yProp!.value).toBeCloseTo(expectedPy, 6);
      expect(layer.xProp!.setValueAtTimeCalls).toBe(1);
      expect(layer.yProp!.setValueAtTimeCalls).toBe(1);
      // Z axis must remain completely untouched
      expect(layer.zProp!.value).toBe(77);
      expect(layer.zProp!.setValueCalls).toBe(0);
      expect(layer.zProp!.setValueAtTimeCalls).toBe(0);
    }
  });

  it('computes smartCenterNull centroid using sourceRectAtTime, rotation, and dimensionsSeparated, then moves & parents layers', () => {
    const comp = new MockComp({ width: 1920, height: 1080, duration: 12, time: 1 });

    // Layer 1 (index 1, unselected) so selected layers start at index 2
    const bgLayer = comp.addLayer(new MockLayer({ index: 1, name: 'BG' }));

    // Layer 2: dimensionsSeparated with displayName fallback, anchor at origin, rotated 90deg, rect width 100x40 at (0,0)
    // Visual center in local space: (50 - 0)*1 = 50, (20 - 0)*1 = 20
    // Rotated 90deg: worldOffset = (-20, 50) -> worldCenter = (100 - 20, 200 + 50) = (80, 250)
    const layerA = comp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Text_A',
        type: 'TextLayer',
        rect: { left: 0, top: 0, width: 100, height: 40 },
        anchor: [0, 0],
        position: [100, 200],
        dimensionsSeparated: true,
        separatedNames: 'displayName',
        scale: [100, 100],
        rotationZ: 90
      })
    );

    // Layer 3: non-separated 3D position, rect left=-10, top=-10, 60x60 -> center=(20,20), anchor=(20,20) => worldCenter=(500, 450)
    const layerB = comp.addLayer(
      new MockLayer({
        index: 3,
        name: 'Shape_B',
        rect: { left: -10, top: -10, width: 60, height: 60 },
        anchor: [20, 20],
        position: [500, 450, 10],
        dimensionsSeparated: false,
        scale: [150, 150],
        rotationZ: 0
      })
    );

    comp.selectedLayers = [layerB, layerA];
    const counters = installMockApp({ activeComp: comp });

    const res = parseEval<{
      nullName: string;
      nullIndex: number;
      center: [number, number];
      parentedCount: number;
    }>(smartCenterNull({ name: '  Master_CTRL  ', parentSelected: true }));

    expect(res.ok).toBe(true);
    expect(res.action).toBe('smartCenterNull');
    expect(counters.beginUndoCalls).toHaveLength(1);
    expect(counters.endUndoCount).toBe(1);

    // Centroid between (80, 250) and (500, 450) is (290, 350)
    expect(res.data?.nullName).toBe('Master_CTRL');
    expect(res.data?.center[0]).toBeCloseTo(290, 6);
    expect(res.data?.center[1]).toBeCloseTo(350, 6);
    expect(res.data?.parentedCount).toBe(2);

    // Null should be moved right before topmost selected layer (layerA, originally index 2 -> after BG)
    const createdNull = comp.layer(layerA.index - 1);
    expect(createdNull).not.toBeNull();
    expect(createdNull?.name).toBe('Master_CTRL');
    expect(createdNull?.index).toBe(2);
    expect(bgLayer.index).toBe(1);
    expect(createdNull?.posProp.value[0]).toBeCloseTo(290, 6);
    expect(createdNull?.posProp.value[1]).toBeCloseTo(350, 6);

    expect(layerA.jumpParentCalls).toEqual([createdNull]);
    expect(layerB.jumpParentCalls).toEqual([createdNull]);
    expect(layerA.parent).toBe(createdNull);
    expect(layerB.parent).toBe(createdNull);
  });

  it('trims selected layers to comp work area and batch renames with trimmed prefix validation', () => {
    const comp = new MockComp({ workAreaStart: 3.25, workAreaDuration: 5.5 });
    const l1 = comp.addLayer(new MockLayer({ index: 1, name: 'Old1', inPoint: 0, outPoint: 20 }));
    const l2 = comp.addLayer(new MockLayer({ index: 2, name: 'Old2', inPoint: 1, outPoint: 15 }));
    comp.selectedLayers = [l1, l2];
    const counters = installMockApp({ activeComp: comp });

    const trimRes = parseEval<{ workAreaStart: number; workAreaEnd: number; trimmedCount: number }>(
      trimLayersToWorkArea()
    );
    expect(trimRes.ok).toBe(true);
    expect(trimRes.data).toEqual({ workAreaStart: 3.25, workAreaEnd: 8.75, trimmedCount: 2 });
    expect(l1.inPoint).toBe(3.25);
    expect(l1.outPoint).toBe(8.75);
    expect(l2.inPoint).toBe(3.25);
    expect(l2.outPoint).toBe(8.75);

    const renameOk = parseEval<{ prefix: string; renamedCount: number; names: string[] }>(
      batchRenameLayers('  HeroPlate  ', 1)
    );
    expect(renameOk.ok).toBe(true);
    expect(renameOk.data).toEqual({
      prefix: 'HeroPlate',
      renamedCount: 2,
      names: ['HeroPlate_01', 'HeroPlate_02']
    });
    expect(l1.name).toBe('HeroPlate_01');
    expect(l2.name).toBe('HeroPlate_02');

    const renameEmpty = parseEval(batchRenameLayers('   \t  '));
    expect(renameEmpty.ok).toBe(false);
    expect(renameEmpty.error?.message).toContain('cannot be empty');

    expect(counters.beginUndoCalls).toHaveLength(3);
    expect(counters.endUndoCount).toBe(3);
  });

  it('maintains strict 1:1 beginUndoGroup / endUndoGroup pairing when validation fails or AE throws mid-operation', () => {
    // Case 1: no active comp
    const c1 = installMockApp({ activeComp: null });
    const r1 = parseEval(smartCenterNull());
    expect(r1.ok).toBe(false);
    expect(r1.error?.message).toContain('No active composition');
    expect(c1.beginUndoCalls.length).toBe(1);
    expect(c1.endUndoCount).toBe(c1.beginUndoCalls.length);

    // Case 2: empty selection
    const emptyComp = new MockComp();
    const c2 = installMockApp({ activeComp: emptyComp });
    const r2 = parseEval(trimLayersToWorkArea());
    expect(r2.ok).toBe(false);
    expect(r2.error?.message).toContain('No layers selected');
    expect(c2.beginUndoCalls.length).toBe(1);
    expect(c2.endUndoCount).toBe(c2.beginUndoCalls.length);

    // Case 3: AE throws mid-operation inside moveAnchorGrid
    const throwingLayer = emptyComp.addLayer(
      new MockLayer({ index: 1, name: 'Locked', throwOnAnchorSet: true })
    );
    emptyComp.selectedLayers = [throwingLayer];
    const r3 = parseEval(moveAnchorGrid('mc'));
    expect(r3.ok).toBe(false);
    expect(r3.error?.message).toContain('Mocked AE setValue failure');
    expect(c2.beginUndoCalls.length).toBe(2);
    expect(c2.endUndoCount).toBe(c2.beginUndoCalls.length);
  });

  it('extracts project tree in read-only mode without opening an undo group', () => {
    const comp1 = new MockComp({ name: 'Main_1080p', width: 1920, height: 1080, duration: 10, frameRate: 24 });
    const parentLayer = comp1.addLayer(
      new MockLayer({
        index: 1,
        name: 'CTRL_Null',
        nullLayer: true,
        dimensionsSeparated: false,
        inPoint: 0,
        outPoint: 10
      })
    );
    const childLayer = comp1.addLayer(
      new MockLayer({
        index: 2,
        name: 'Headline',
        type: 'TextLayer',
        dimensionsSeparated: true,
        inPoint: 1,
        outPoint: 8,
        enabled: true
      })
    );
    childLayer.parent = parentLayer;

    const comp2 = new MockComp({ name: 'Social_9x16', width: 1080, height: 1920, duration: 15, frameRate: 30 });
    const counters = installMockApp({ activeComp: comp1, extraItems: [comp2] });

    const allRes = parseEval<ProjectTreePayload>(getProjectTree());
    expect(allRes.ok).toBe(true);
    expect(allRes.action).toBe('getProjectTree');
    expect(typeof allRes.durationMs).toBe('number');
    expect(allRes.data?.aeVersion).toBe('25.1.0x68');
    expect(allRes.data?.bitDepth).toBe(16);
    expect(allRes.data?.activeComp).toBe('Main_1080p');
    expect(allRes.data?.comps).toHaveLength(2);
    expect(allRes.data?.comps[0].layers).toEqual([
      {
        index: 1,
        name: 'CTRL_Null',
        type: 'NullLayer',
        selected: false,
        inPoint: 0,
        outPoint: 10,
        enabled: true,
        parentIndex: null,
        dimensionsSeparated: false
      },
      {
        index: 2,
        name: 'Headline',
        type: 'TextLayer',
        selected: false,
        inPoint: 1,
        outPoint: 8,
        enabled: true,
        parentIndex: 1,
        dimensionsSeparated: true
      }
    ]);

    const filteredRes = parseEval<ProjectTreePayload>(getProjectTree('Social_9x16'));
    expect(filteredRes.ok).toBe(true);
    expect(filteredRes.data?.comps).toHaveLength(1);
    expect(filteredRes.data?.comps[0].name).toBe('Social_9x16');

    expect(counters.beginUndoCalls).toHaveLength(0);
    expect(counters.endUndoCount).toBe(0);
  });

  it('emits ExtendScript-safe JSX without unparenthesized || mixed before && (esbuild precedence check)', () => {
    const built = buildSync({
      entryPoints: ['src/jsx/index.ts'],
      bundle: true,
      format: 'iife',
      target: 'es5',
      write: false
    });
    const jsxCode = built.outputFiles[0]?.text ?? '';
    expect(jsxCode.length).toBeGreaterThan(0);
    // In Adobe ExtendScript, || and && share precedence left-to-right; esbuild must not emit `a || b && c`.
    expect(jsxCode).not.toMatch(/!topmostLayer\s*\|\|\s*typeof layer\.index/);
    expect(jsxCode).not.toMatch(/\bimport\b|\bexport\b/);

    const distPath = path.resolve(process.cwd(), 'dist/cep/jsx/index.jsx');
    const codeToVerify = fs.existsSync(distPath) ? fs.readFileSync(distPath, 'utf8') : jsxCode;
    // Strip line comments so esbuild source path comments never cause false positives
    const withoutComments = codeToVerify.replace(/^\s*\/\/.*$/gm, '');

    expect(withoutComments).not.toMatch(/\bimport\b|\bexport\b/);
    expect(withoutComments).not.toMatch(/\b(const|let|class)\b/);
    expect(withoutComments).not.toContain('=>');
    expect(withoutComments).not.toContain('`');
    expect(withoutComments).not.toMatch(/\bObject\.(keys|entries|values|assign)\b/);
    expect(withoutComments).not.toMatch(/\bArray\.isArray\b/);
    expect(withoutComments).not.toMatch(/\.(map|forEach|filter|trim|indexOf)\s*\(/);
    expect(withoutComments).not.toMatch(/\b(Promise|Map|Set)\b/);
  });

  it('aeUtils serializeEs3 and toJson handle cycles, max depth, key cap, throwing getters, and JSON.stringify fallback', () => {
    const cyclic: Record<string, unknown> = { name: 'root' };
    cyclic.self = cyclic;
    expect(JSON.parse(serializeEs3(cyclic, [], 0))).toEqual({
      name: 'root',
      self: '[Circular]'
    });
    // toJson falls back cleanly when JSON.stringify throws on circular objects
    expect(JSON.parse(toJson(cyclic))).toEqual({
      name: 'root',
      self: '[Circular]'
    });

    // Depth cap (> 8) returns "[MaxDepth]"
    let nested: Record<string, unknown> = { leaf: 42 };
    for (let i = 0; i < 11; i++) {
      nested = { child: nested };
    }
    const serializedDeep = JSON.parse(serializeEs3(nested, [], 0)) as Record<string, unknown>;
    let cursor: unknown = serializedDeep;
    for (let i = 0; i < 9; i++) {
      cursor = (cursor as Record<string, unknown>).child;
    }
    expect(cursor).toBe('[MaxDepth]');

    // Key cap (200)
    const wide: Record<string, number> = {};
    for (let i = 0; i < 230; i++) {
      wide[`k_${i}`] = i;
    }
    const parsedWide = JSON.parse(serializeEs3(wide, [], 0)) as Record<string, number>;
    expect(Object.keys(parsedWide)).toHaveLength(200);

    // Throwing property getter is safely skipped without aborting sibling fields
    const hostObj: Record<string, unknown> = { okField: 'yes' };
    Object.defineProperty(hostObj, 'brokenGetter', {
      enumerable: true,
      get() {
        throw new Error('Host getter fault');
      }
    });
    expect(JSON.parse(toJson(hostObj))).toEqual({ okField: 'yes' });
  });

  it('aeUtils withUndoGroup pairs begin/end on throw and getLayerVisualWorldBounds handles rotation and scale', () => {
    // Without app global, withUndoGroup returns ReferenceError without throwing
    const noApp = parseEval(withUndoGroup('testOp', 'Test Label', () => ({ ok: 1 })));
    expect(noApp.ok).toBe(false);
    expect(noApp.error?.name).toBe('ReferenceError');

    const comp = new MockComp({ time: 0 });
    const counters = installMockApp({ activeComp: comp });
    const failed = parseEval(
      withUndoGroup('testFail', 'Test Fail Label', () => {
        throw new Error('Boom inside undo group');
      })
    );
    expect(failed.ok).toBe(false);
    expect(failed.error?.message).toContain('Boom inside undo group');
    expect(counters.beginUndoCalls).toEqual(['Test Fail Label']);
    expect(counters.endUndoCount).toBe(1);

    // Layer rect 100x40 at (0,0), anchor (0,0), scale [200, 100], rotZ = 90deg, pos [300, 400]
    // Local scaled corners: (0,0), (200,0), (200,40), (0,40)
    // Rotated 90deg: (0,0), (0,200), (-40,200), (-40,0) -> world X in [260, 300], Y in [400, 600]
    const layer = new MockLayer({
      index: 1,
      name: 'RotatedBox',
      rect: { left: 0, top: 0, width: 100, height: 40 },
      anchor: [0, 0],
      position: [300, 400],
      dimensionsSeparated: true,
      scale: [200, 100],
      rotationZ: 90
    });
    const wb = getLayerVisualWorldBounds(layer, 0);
    expect(wb.left).toBeCloseTo(260, 6);
    expect(wb.right).toBeCloseTo(300, 6);
    expect(wb.top).toBeCloseTo(400, 6);
    expect(wb.bottom).toBeCloseTo(600, 6);
    expect(wb.width).toBeCloseTo(40, 6);
    expect(wb.height).toBeCloseTo(200, 6);
    expect(wb.centerX).toBeCloseTo(280, 6);
    expect(wb.centerY).toBeCloseTo(500, 6);
  });

  it('selectLayers selects by indices and names, honors deselectOthers, and balances undo groups on invalid input', () => {
    const comp1 = new MockComp({ name: 'Main_Comp' });
    const l1 = comp1.addLayer(new MockLayer({ index: 1, name: 'BG', selected: true }));
    const l2 = comp1.addLayer(new MockLayer({ index: 2, name: 'Hero' }));
    const l3 = comp1.addLayer(new MockLayer({ index: 3, name: 'FG' }));

    const comp2 = new MockComp({ name: 'Other_Comp' });
    const o1 = comp2.addLayer(new MockLayer({ index: 1, name: 'Card', selected: true }));
    const o2 = comp2.addLayer(new MockLayer({ index: 2, name: 'Badge' }));

    const counters = installMockApp({ activeComp: comp1, extraItems: [comp2] });

    // Select by index with deselectOthers=true (default)
    const byIdx = parseEval<SelectLayersPayload>(selectLayers({ layerIndices: [2] }));
    expect(byIdx.ok).toBe(true);
    expect(byIdx.data).toEqual({
      compName: 'Main_Comp',
      selectedCount: 1,
      selectedIndices: [2],
      selectedNames: ['Hero']
    });
    expect(l1.selected).toBe(false);
    expect(l2.selected).toBe(true);
    expect(l3.selected).toBe(false);

    // Additive select by name with deselectOthers=false
    const byNameAdditive = parseEval<SelectLayersPayload>(
      selectLayers({ layerNames: ['FG'], deselectOthers: false })
    );
    expect(byNameAdditive.ok).toBe(true);
    expect(byNameAdditive.data?.selectedIndices).toEqual([2, 3]);
    expect(byNameAdditive.data?.selectedNames).toEqual(['Hero', 'FG']);

    // Target specific compName
    const otherCompSel = parseEval<SelectLayersPayload>(
      selectLayers({ compName: 'Other_Comp', layerNames: ['Badge'] })
    );
    expect(otherCompSel.ok).toBe(true);
    expect(otherCompSel.data?.compName).toBe('Other_Comp');
    expect(o1.selected).toBe(false);
    expect(o2.selected).toBe(true);

    // Invalid inputs keep undo group strictly paired
    const emptyErr = parseEval(selectLayers({}));
    expect(emptyErr.ok).toBe(false);
    expect(emptyErr.error?.message).toContain('Provide at least one');

    const badIdxErr = parseEval(selectLayers({ layerIndices: [99] }));
    expect(badIdxErr.ok).toBe(false);
    expect(badIdxErr.error?.message).toContain('out of range');

    const badNameErr = parseEval(selectLayers({ layerNames: ['DoesNotExist'] }));
    expect(badNameErr.ok).toBe(false);
    expect(badNameErr.error?.message).toContain('Layer not found');

    expect(counters.beginUndoCalls).toHaveLength(6);
    expect(counters.endUndoCount).toBe(6);
  });

  it('inspectLayer reads transform, separated axes, 1-based keyframes, NO_VALUE/CUSTOM_VALUE skips, effects, and expressions without undo', () => {
    const g = globalThis as Record<string, unknown>;
    g.PropertyValueType = {
      NO_VALUE: 'NO_VALUE',
      CUSTOM_VALUE: 'CUSTOM_VALUE',
      OneD: 'OneD'
    };
    g.PropertyType = {
      PROPERTY: 'PROPERTY',
      INDEXED_GROUP: 'INDEXED_GROUP',
      NAMED_GROUP: 'NAMED_GROUP'
    };

    const comp = new MockComp({ name: 'Inspect_Comp', time: 1.0 });
    const blurRadius = new MockProperty<number>({
      name: 'Blurriness',
      matchName: 'ADBE Gaussian Blur 2-0001',
      value: 18,
      numKeys: 0,
      propertyType: 'PROPERTY',
      propertyValueType: 'OneD',
      expression: 'wiggle(2, 5)',
      expressionEnabled: true,
      expressionError: ''
    });
    const customFxParam = new MockProperty<unknown>({
      name: 'Custom Blob',
      matchName: 'ADBE Custom Blob',
      value: null,
      propertyType: 'PROPERTY',
      propertyValueType: 'CUSTOM_VALUE',
      throwOnValueRead: true
    });
    const gaussianFx = new MockProperty<null>({
      name: 'Gaussian Blur',
      matchName: 'ADBE Gaussian Blur 2',
      value: null,
      propertyType: 'NAMED_GROUP',
      propertyValueType: 'NO_VALUE',
      orderedChildren: [blurRadius, customFxParam]
    });

    const layer = comp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Title_Text',
        type: 'TextLayer',
        selected: true,
        threeDLayer: true,
        solo: true,
        startTime: 0.5,
        inPoint: 0.5,
        outPoint: 9.5,
        rect: { left: 0, top: 0, width: 320, height: 80 },
        anchor: [160, 40, 0],
        position: [960, 540, -100],
        positionKeys: 2,
        positionKeyTimes: [0, 2],
        positionKeyValues: [
          [800, 540, -100],
          [960, 540, -100]
        ],
        positionExpression: 'value + [10, 0, 0]',
        positionExpressionEnabled: true,
        positionExpressionError: '',
        dimensionsSeparated: true,
        opacityPropertyValueType: 'NO_VALUE',
        opacityThrowOnRead: true,
        effects: [gaussianFx]
      })
    );
    comp.selectedLayers = [layer];
    const counters = installMockApp({ activeComp: comp });

    const res = parseEval<LayerInspectPayload>(inspectLayer({ layerIndex: 1 }));
    expect(res.ok).toBe(true);
    expect(res.action).toBe('inspectLayer');
    expect(counters.beginUndoCalls).toHaveLength(0);
    expect(counters.endUndoCount).toBe(0);

    const data = res.data!;
    expect(data.compName).toBe('Inspect_Comp');
    expect(data.name).toBe('Title_Text');
    expect(data.threeDLayer).toBe(true);
    expect(data.solo).toBe(true);
    expect(data.dimensionsSeparated).toBe(true);
    expect(data.bounds).toEqual({ left: 0, top: 0, width: 320, height: 80 });

    // Separated axes ADBE Position_0/1/2 included
    expect(data.transform['ADBE Position_0'].value).toBe(960);
    expect(data.transform['ADBE Position_1'].value).toBe(540);
    expect(data.transform['ADBE Position_2'].value).toBe(-100);

    // 1-based keyframes (1..numKeys) read cleanly
    expect(data.transform['ADBE Position'].keyframes).toEqual([
      { time: 0, value: [800, 540, -100] },
      { time: 2, value: [960, 540, -100] }
    ]);

    // NO_VALUE / CUSTOM_VALUE properties safely return null instead of throwing
    expect(data.transform['ADBE Opacity'].value).toBeNull();
    expect(data.effects).toHaveLength(1);
    expect(data.effects[0].name).toBe('Gaussian Blur');
    expect(data.effects[0].properties.find((p) => p.name === 'Blurriness')?.value).toBe(18);
    expect(data.effects[0].properties.find((p) => p.name === 'Custom Blob')?.value).toBeNull();

    // Expressions collected from both transform and effects
    expect(data.expressions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          propertyPath: 'Effects > Gaussian Blur > Blurriness',
          expression: 'wiggle(2, 5)',
          expressionEnabled: true
        }),
        expect.objectContaining({
          propertyPath: 'Transform > Position',
          expression: 'value + [10, 0, 0]',
          expressionEnabled: true
        })
      ])
    );
  });

  it('evalJsx supports bare expressions, multi-statement blocks, and balances undo groups on errors', () => {
    const comp = new MockComp({ name: 'Eval_Comp' });
    comp.addLayer(new MockLayer({ index: 1, name: 'L1' }));
    comp.addLayer(new MockLayer({ index: 2, name: 'L2' }));
    const counters = installMockApp({ activeComp: comp });

    const exprRes = parseEval<EvalJsxPayload>(evalJsx('activeComp.numLayers'));
    expect(exprRes.ok).toBe(true);
    expect(exprRes.data).toEqual({ result: 2 });

    const blockRes = parseEval<EvalJsxPayload>(
      evalJsx('var a = activeComp.width; var b = 2; return a / b;', 'Custom Eval Undo')
    );
    expect(blockRes.ok).toBe(true);
    expect(blockRes.data).toEqual({ result: 960 });

    const emptyRes = parseEval(evalJsx('   '));
    expect(emptyRes.ok).toBe(false);
    expect(emptyRes.error?.message).toContain('cannot be empty');

    const throwRes = parseEval(evalJsx('throw new Error("JSX runtime boom")'));
    expect(throwRes.ok).toBe(false);
    expect(throwRes.error?.message).toContain('JSX runtime boom');

    expect(counters.beginUndoCalls).toEqual([
      'AE MCP: eval_jsx',
      'Custom Eval Undo',
      'AE MCP: eval_jsx',
      'AE MCP: eval_jsx'
    ]);
    expect(counters.endUndoCount).toBe(4);
  });

  it('captureFrame clamps time >= comp.duration, verifies output file creation, handles missing comp, and opens zero undo groups', () => {
    const createdFiles = new Set<string>();
    const g = globalThis as Record<string, unknown>;
    g.Folder = { temp: { fsName: '/mock/temp' } };
    g.$ = { sleep: () => {} };
    g.File = class MockFile {
      public fsName: string;
      public parent = { exists: true, create: () => {} };
      constructor(p: string) {
        this.fsName = p;
      }
      public get exists(): boolean {
        return createdFiles.has(this.fsName);
      }
    };

    const comp = new MockComp({ name: 'Render_Comp', width: 1280, height: 720, duration: 10, frameRate: 25 });
    let capturedTime = -1;
    comp.saveFrameToPng = (time: number, file: unknown) => {
      capturedTime = time;
      const fsName = (file as { fsName: string }).fsName;
      if (!fsName.includes('missing_output')) {
        createdFiles.add(fsName);
      }
    };

    const counters = installMockApp({ activeComp: comp });

    // Clamps time === comp.duration down by 1 frame (1/25 = 0.04 -> 9.96)
    const clampedRes = parseEval<CaptureFramePayload>(
      captureFrame({ time: 10, outputPath: '/mock/out/frame_clamped.png' })
    );
    expect(clampedRes.ok).toBe(true);
    expect(capturedTime).toBeCloseTo(9.96, 6);
    expect(clampedRes.data).toEqual({
      compName: 'Render_Comp',
      time: 9.96,
      width: 1280,
      height: 720,
      filePath: '/mock/out/frame_clamped.png'
    });

    // Fails clearly if saveFrameToPng did not write file
    const notWritten = parseEval(captureFrame({ time: 1, outputPath: '/mock/out/missing_output.png' }));
    expect(notWritten.ok).toBe(false);
    expect(notWritten.error?.message).toContain('did not produce output file');

    // Fails on missing comp
    installMockApp({ activeComp: null });
    const noComp = parseEval(captureFrame({ time: 0 }));
    expect(noComp.ok).toBe(false);
    expect(noComp.error?.message).toContain('No active composition');

    expect(counters.beginUndoCalls).toHaveLength(0);
    expect(counters.endUndoCount).toBe(0);
  });

  it('scanExpressionErrors returns empty non-error scan with no active comp, walks nested groups, and skips NO_VALUE properties', () => {
    const g = globalThis as Record<string, unknown>;
    g.PropertyValueType = {
      NO_VALUE: 'NO_VALUE',
      CUSTOM_VALUE: 'CUSTOM_VALUE',
      OneD: 'OneD'
    };
    g.PropertyType = {
      PROPERTY: 'PROPERTY',
      INDEXED_GROUP: 'INDEXED_GROUP',
      NAMED_GROUP: 'NAMED_GROUP'
    };

    // 1. No active comp and no compName -> ok: true empty non-error scan
    const c1 = installMockApp({ activeComp: null });
    const emptyScan = parseEval<ExpressionScanPayload>(scanExpressionErrors());
    expect(emptyScan.ok).toBe(true);
    expect(emptyScan.data).toEqual({
      compName: null,
      scannedLayers: 0,
      errors: []
    });

    // Explicit compName not found -> ok: false
    const missingCompScan = parseEval(scanExpressionErrors('NonExistentComp'));
    expect(missingCompScan.ok).toBe(false);
    expect(missingCompScan.error?.message).toContain('Composition not found');

    // 2. Recursive group scan + NO_VALUE safe skip
    const comp = new MockComp({ name: 'Expr_Comp' });
    const noValChild = new MockProperty<null>({
      name: 'Path Container',
      value: null,
      propertyType: 'PROPERTY',
      propertyValueType: 'NO_VALUE',
      throwOnValueRead: true
    });
    const brokenProp = new MockProperty<number>({
      name: 'Trim End',
      matchName: 'ADBE Vector Trim End',
      value: 100,
      propertyType: 'PROPERTY',
      propertyValueType: 'OneD',
      expression: 'comp("Missing").layer(1).opacity',
      expressionEnabled: true,
      expressionError: 'ReferenceError: comp Missing not found'
    });
    const trimGroup = new MockProperty<null>({
      name: 'Trim Paths 1',
      value: null,
      propertyType: 'NAMED_GROUP',
      propertyValueType: 'NO_VALUE',
      orderedChildren: [noValChild, brokenProp]
    });
    const contentsGroup = new MockProperty<null>({
      name: 'Contents',
      value: null,
      propertyType: 'INDEXED_GROUP',
      propertyValueType: 'NO_VALUE',
      orderedChildren: [trimGroup]
    });

    comp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Shape_Ring',
        type: 'ShapeLayer',
        rootProperties: [contentsGroup]
      })
    );

    const c2 = installMockApp({ activeComp: comp });
    const scanRes = parseEval<ExpressionScanPayload>(scanExpressionErrors());
    expect(scanRes.ok).toBe(true);
    expect(scanRes.data).toEqual({
      compName: 'Expr_Comp',
      scannedLayers: 1,
      errors: [
        {
          comp: 'Expr_Comp',
          layerIndex: 1,
          layerName: 'Shape_Ring',
          propertyPath: 'Contents > Trim Paths 1 > Trim End',
          expressionError: 'ReferenceError: comp Missing not found',
          expression: 'comp("Missing").layer(1).opacity'
        }
      ]
    });

    expect(c1.beginUndoCalls).toHaveLength(0);
    expect(c1.endUndoCount).toBe(0);
    expect(c2.beginUndoCalls).toHaveLength(0);
    expect(c2.endUndoCount).toBe(0);
  });

  it('alignLayersGrid aligns rotated/scaled/keyframed/dimensionsSeparated layers in comp, selection, and target modes', () => {
    // 1. 'comp' mode with rotated, scaled, keyframed, 3D Z, dimensionsSeparated layer + standard 3D keyframed layer
    const comp = new MockComp({ width: 1920, height: 1080, time: 2.0 });
    // Local scaled 200x40 rotated 90deg => world AABB [-40..0, 0..200] relative to pos (300, 400) => [260..300, 400..600]
    const sepLayer = comp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Sep_Rotated',
        rect: { left: 0, top: 0, width: 100, height: 40 },
        anchor: [0, 0],
        position: [300, 400, 55],
        positionKeys: 1,
        dimensionsSeparated: true,
        scale: [200, 100],
        rotationZ: 90
      })
    );
    comp.selectedLayers = [sepLayer];
    const counters = installMockApp({ activeComp: comp });

    const compTrRes = parseEval<AlignLayersData>(alignLayersGrid('comp', 'tr'));
    expect(compTrRes.ok).toBe(true);
    expect(compTrRes.action).toBe('alignLayersGrid');
    expect(compTrRes.data).toEqual({
      mode: 'comp',
      position: 'tr',
      alignedCount: 1,
      refBounds: { left: 0, top: 0, width: 1920, height: 1080 }
    });
    // Moved by dx = 1920 - 300 = +1620, dy = 0 - 400 = -400
    expect(sepLayer.xProp!.value).toBeCloseTo(1920, 6);
    expect(sepLayer.yProp!.value).toBeCloseTo(0, 6);
    expect(sepLayer.xProp!.setValueAtTimeCalls).toBe(1);
    expect(sepLayer.yProp!.setValueAtTimeCalls).toBe(1);
    expect(sepLayer.xProp!.lastSetValueAtTime?.time).toBe(2.0);
    // 3D Z remains untouched
    expect(sepLayer.zProp!.value).toBe(55);
    expect(sepLayer.zProp!.setValueCalls).toBe(0);
    expect(sepLayer.zProp!.setValueAtTimeCalls).toBe(0);

    const alignedBox = getLayerVisualWorldBounds(sepLayer, 2.0);
    expect(alignedBox.right).toBeCloseTo(1920, 6);
    expect(alignedBox.top).toBeCloseTo(0, 6);

    // Standard non-separated 3D keyframed layer aligned to comp 'mc'
    const stdLayer = comp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Std_Keyed',
        rect: { left: 0, top: 0, width: 200, height: 100 },
        anchor: [100, 50],
        position: [100, 100, -25],
        positionKeys: 2
      })
    );
    comp.selectedLayers = [stdLayer];
    const compMcRes = parseEval<AlignLayersData>(alignLayersGrid('comp', 'mc'));
    expect(compMcRes.ok).toBe(true);
    expect(stdLayer.posProp.setValueAtTimeCalls).toBe(1);
    expect(stdLayer.posProp.value[0]).toBeCloseTo(960, 6);
    expect(stdLayer.posProp.value[1]).toBeCloseTo(540, 6);
    expect(stdLayer.posProp.value[2]).toBe(-25);

    // 2. 'selection' mode aligns to union AABB of selected layers
    const selComp = new MockComp({ width: 1920, height: 1080, time: 0 });
    const selA = selComp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Sel_A',
        rect: { left: 0, top: 0, width: 100, height: 50 },
        anchor: [0, 0],
        position: [100, 100] // box [100..200, 100..150]
      })
    );
    const selB = selComp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Sel_B',
        rect: { left: 0, top: 0, width: 200, height: 100 },
        anchor: [0, 0],
        position: [400, 300] // box [400..600, 300..400]
      })
    );
    selComp.selectedLayers = [selA, selB];
    installMockApp({ activeComp: selComp });

    const selRes = parseEval<AlignLayersData>(alignLayersGrid('selection', 'bl'));
    expect(selRes.ok).toBe(true);
    expect(selRes.data).toEqual({
      mode: 'selection',
      position: 'bl',
      alignedCount: 2,
      refBounds: { left: 100, top: 100, width: 500, height: 300 }
    });
    const boxA = getLayerVisualWorldBounds(selA, 0);
    const boxB = getLayerVisualWorldBounds(selB, 0);
    expect(boxA.left).toBeCloseTo(100, 6);
    expect(boxA.bottom).toBeCloseTo(400, 6);
    expect(boxB.left).toBeCloseTo(100, 6);
    expect(boxB.bottom).toBeCloseTo(400, 6);

    // 3. 'target' mode keeps selected[0] stationary and aligns selected[1..N] to selected[0]'s visual AABB
    const tgtComp = new MockComp({ width: 1920, height: 1080, time: 0 });
    const targetLayer = tgtComp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Target_First',
        rect: { left: -20, top: -10, width: 100, height: 60 },
        anchor: [0, 0],
        scale: [200, 100],
        position: [500, 400] // world box: left=460, top=390, width=200, height=60, center=(560, 420)
      })
    );
    const follower = tgtComp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Follower',
        rect: { left: 0, top: 0, width: 80, height: 40 },
        anchor: [0, 0],
        position: [50, 50],
        rotationZ: 180
      })
    );
    tgtComp.selectedLayers = [targetLayer, follower];
    const tgtCounters = installMockApp({ activeComp: tgtComp });

    const tgtRes = parseEval<AlignLayersData>(alignLayersGrid('target', 'mc'));
    expect(tgtRes.ok).toBe(true);
    expect(tgtRes.data).toEqual({
      mode: 'target',
      position: 'mc',
      alignedCount: 1,
      refBounds: { left: 460, top: 390, width: 200, height: 60 }
    });
    // selected[0] must remain untouched
    expect(targetLayer.posProp.setValueCalls).toBe(0);
    expect(targetLayer.posProp.setValueAtTimeCalls).toBe(0);
    expect(targetLayer.posProp.value).toEqual([500, 400]);

    const followerBox = getLayerVisualWorldBounds(follower, 0);
    expect(followerBox.centerX).toBeCloseTo(560, 6);
    expect(followerBox.centerY).toBeCloseTo(420, 6);

    // 4. Error cases & strict 1:1 undo group pairing
    tgtComp.selectedLayers = [targetLayer];
    const tooFewRes = parseEval(alignLayersGrid('target', 'mc'));
    expect(tooFewRes.ok).toBe(false);
    expect(tooFewRes.error?.message).toContain('at least 2 selected layers');

    const badModeRes = parseEval(alignLayersGrid('bad_mode' as AlignGridMode, 'mc'));
    expect(badModeRes.ok).toBe(false);
    expect(badModeRes.error?.message).toContain('Invalid alignment mode');

    const badPosRes = parseEval(alignLayersGrid('comp', 'bad_pos' as AnchorGridPosition));
    expect(badPosRes.ok).toBe(false);
    expect(badPosRes.error?.message).toContain('Invalid anchor grid position');

    expect(counters.beginUndoCalls).toHaveLength(2);
    expect(counters.endUndoCount).toBe(2);
    expect(tgtCounters.beginUndoCalls).toHaveLength(4);
    expect(tgtCounters.endUndoCount).toBe(4);
  });

  it('getLayerVisualWorldBounds composes multi-level rotated and scaled parent-chain 2D affine matrices', () => {
    // Grandparent: pos=[1000, 500], anchor=[0, 0], scale=[200, 200], rotZ=0
    // Parent (child of grandparent): pos=[100, 0] (in gp space -> world [1200, 500]), anchor=[0, 0], scale=[100, 100], rotZ=90
    // Child (child of parent): rect={left:0, top:0, width:50, height:20}, anchor=[0, 0], pos=[30, 10], scale=[100, 100], rotZ=0
    // In parent space, child corners are (30,10)..(80,30).
    // Parent rotZ=90 maps (x,y)->(-y,x), shifted by (100,0):
    //   (30,10)->(90,30), (80,10)->(90,80), (80,30)->(70,80), (30,30)->(70,30)
    // Grandparent scale=[200,200] + pos=[1000,500] maps (u,v)->(1000+2u, 500+2v):
    //   X in [1140, 1180], Y in [560, 660], width=40, height=100, center=(1160, 610)
    const grandparent = new MockLayer({
      index: 1,
      name: 'Grandparent',
      anchor: [0, 0],
      position: [1000, 500],
      scale: [200, 200],
      rotationZ: 0
    });
    const parent = new MockLayer({
      index: 2,
      name: 'Parent',
      anchor: [0, 0],
      position: [100, 0],
      scale: [100, 100],
      rotationZ: 90
    });
    parent.parent = grandparent;

    const child = new MockLayer({
      index: 3,
      name: 'Child',
      rect: { left: 0, top: 0, width: 50, height: 20 },
      anchor: [0, 0],
      position: [30, 10],
      scale: [100, 100],
      rotationZ: 0
    });
    child.parent = parent;

    const wb = getLayerVisualWorldBounds(child, 0);
    expect(wb.left).toBeCloseTo(1140, 6);
    expect(wb.right).toBeCloseTo(1180, 6);
    expect(wb.top).toBeCloseTo(560, 6);
    expect(wb.bottom).toBeCloseTo(660, 6);
    expect(wb.width).toBeCloseTo(40, 6);
    expect(wb.height).toBeCloseTo(100, 6);
    expect(wb.centerX).toBeCloseTo(1160, 6);
    expect(wb.centerY).toBeCloseTo(610, 6);
  });

  it('offsetLayerPosition translates world-space deltas through scaled/rotated parent chains, supports useWorldSpace=false, and guards singular zero-scale parents', () => {
    const grandparent = new MockLayer({
      index: 1,
      name: 'GP',
      anchor: [10, 10],
      position: [200, 300],
      scale: [200, 50],
      rotationZ: 45
    });
    const parent = new MockLayer({
      index: 2,
      name: 'P',
      anchor: [0, 0],
      position: [50, -25],
      scale: [150, 200],
      rotationZ: 90
    });
    parent.parent = grandparent;

    // 1. World-space offset (default useWorldSpace=true) on combined Position
    const childCombined = new MockLayer({
      index: 3,
      name: 'ChildCombined',
      rect: { left: -10, top: -5, width: 80, height: 40 },
      anchor: [20, 15],
      position: [40, 60, 12],
      scale: [120, 80],
      rotationZ: 30
    });
    childCombined.parent = parent;

    const beforeCombined = getLayerVisualWorldBounds(childCombined, 0);
    offsetLayerPosition(childCombined, 0, 150, -80);
    const afterCombined = getLayerVisualWorldBounds(childCombined, 0);
    expect(afterCombined.left - beforeCombined.left).toBeCloseTo(150, 6);
    expect(afterCombined.top - beforeCombined.top).toBeCloseTo(-80, 6);
    expect(afterCombined.centerX - beforeCombined.centerX).toBeCloseTo(150, 6);
    expect(afterCombined.centerY - beforeCombined.centerY).toBeCloseTo(-80, 6);
    expect(childCombined.posProp.value[2]).toBe(12);

    // 2. World-space offset on dimensionsSeparated child
    const childSep = new MockLayer({
      index: 4,
      name: 'ChildSep',
      rect: { left: 0, top: 0, width: 60, height: 30 },
      anchor: [0, 0],
      position: [10, 20, -9],
      dimensionsSeparated: true,
      scale: [100, 100],
      rotationZ: 0
    });
    childSep.parent = parent;

    const beforeSep = getLayerVisualWorldBounds(childSep, 0);
    offsetLayerPosition(childSep, 0, -45, 95, true);
    const afterSep = getLayerVisualWorldBounds(childSep, 0);
    expect(afterSep.left - beforeSep.left).toBeCloseTo(-45, 6);
    expect(afterSep.top - beforeSep.top).toBeCloseTo(95, 6);
    expect(childSep.zProp!.value).toBe(-9);

    // 3. Parent-local offset (useWorldSpace=false) mutates parent-local Position directly without inverting parent
    const childLocal = new MockLayer({
      index: 5,
      name: 'ChildLocal',
      position: [100, 200]
    });
    childLocal.parent = parent;
    offsetLayerPosition(childLocal, 0, 25, -15, false);
    expect(childLocal.posProp.value[0]).toBeCloseTo(125, 6);
    expect(childLocal.posProp.value[1]).toBeCloseTo(185, 6);

    // 4. Zero-determinant singular parent guard (scale=[0, 0]) -> zero delta, no NaN/Infinity
    const zeroScaleParent = new MockLayer({
      index: 6,
      name: 'ZeroScaleParent',
      scale: [0, 0],
      rotationZ: 90
    });
    const singularChild = new MockLayer({
      index: 7,
      name: 'SingularChild',
      position: [300, 400]
    });
    singularChild.parent = zeroScaleParent;

    offsetLayerPosition(singularChild, 0, 100, 50, true);
    expect(Number.isFinite(singularChild.posProp.value[0])).toBe(true);
    expect(Number.isFinite(singularChild.posProp.value[1])).toBe(true);
    expect(singularChild.posProp.value).toEqual([300, 400]);
  });

  it('offsetLayerPositionAllKeys shifts keyframed child layers across an animated parent chain in world space', () => {
    // Parent animates:
    //   t=0: rotZ=0, scale=[200, 200]
    //   t=2: rotZ=90, scale=[100, 200]
    const parentRot = new MockProperty<number>({
      name: 'Rotation',
      matchName: 'ADBE Rotate Z',
      value: 0,
      valueAtTimeFn: (t) => (t >= 1 ? 90 : 0)
    });
    const parentScale = new MockProperty<number[]>({
      name: 'Scale',
      matchName: 'ADBE Scale',
      value: [200, 200],
      valueAtTimeFn: (t) => (t >= 1 ? [100, 200] : [200, 200])
    });
    const parentAnchor = new MockProperty<number[]>({
      name: 'Anchor Point',
      matchName: 'ADBE Anchor Point',
      value: [0, 0]
    });
    const parentPos = new MockProperty<number[]>({
      name: 'Position',
      matchName: 'ADBE Position',
      value: [500, 500]
    });
    const animatedParent = {
      index: 1,
      name: 'AnimParent',
      parent: null,
      transform: {
        property: (k: string) => {
          if (k === 'ADBE Rotate Z' || k === 'Rotation') return parentRot;
          if (k === 'ADBE Scale' || k === 'Scale') return parentScale;
          if (k === 'ADBE Anchor Point' || k === 'Anchor Point') return parentAnchor;
          if (k === 'ADBE Position' || k === 'Position') return parentPos;
          return null;
        }
      }
    };

    const childKeyTimes = [0, 2];
    const childKeyVals: number[][] = [
      [10, 20, 7],
      [30, 40, 7]
    ];
    const child = new MockLayer({
      index: 2,
      name: 'KeyedChild',
      rect: { left: 0, top: 0, width: 40, height: 20 },
      anchor: [0, 0],
      position: [10, 20, 7],
      positionKeys: 2,
      positionKeyTimes: childKeyTimes,
      positionKeyValues: childKeyVals
    });
    // Override child.posProp.valueAtTime to reflect keyframe values at t=0 and t=2
    const origPosProp = child.posProp;
    (origPosProp as unknown as { valueAtTime: (t: number) => number[] }).valueAtTime = (t: number) => {
      const match = origPosProp.setValueAtTimeHistory.find((h) => h.time === t);
      if (match) return match.value;
      return t >= 1 ? childKeyVals[1] : childKeyVals[0];
    };
    child.parent = animatedParent as unknown as MockLayer;

    const beforeT0 = getLayerVisualWorldBounds(child, 0);
    const beforeT2 = getLayerVisualWorldBounds(child, 2);

    // Shift world space by (+100, -40) across all keyframes
    offsetLayerPositionAllKeys(child, 100, -40, 0, true);

    expect(child.posProp.setValueAtTimeHistory).toHaveLength(2);
    // At t=0: parent scale=[200,200], rot=0 -> local delta = [+50, -20] -> [60, 0, 7]
    expect(child.posProp.setValueAtTimeHistory[0].time).toBe(0);
    expect(child.posProp.setValueAtTimeHistory[0].value[0]).toBeCloseTo(60, 6);
    expect(child.posProp.setValueAtTimeHistory[0].value[1]).toBeCloseTo(0, 6);
    expect(child.posProp.setValueAtTimeHistory[0].value[2]).toBe(7);

    // At t=2: parent scale=[100,200], rot=90 -> x'=-2*y, y'=1*x => dx_local = dy_world = -40, dy_local = -dx_world/2 = -50 -> [-10, -10, 7]
    expect(child.posProp.setValueAtTimeHistory[1].time).toBe(2);
    expect(child.posProp.setValueAtTimeHistory[1].value[0]).toBeCloseTo(-10, 6);
    expect(child.posProp.setValueAtTimeHistory[1].value[1]).toBeCloseTo(-10, 6);
    expect(child.posProp.setValueAtTimeHistory[1].value[2]).toBe(7);

    const afterT0 = getLayerVisualWorldBounds(child, 0);
    const afterT2 = getLayerVisualWorldBounds(child, 2);
    expect(afterT0.left - beforeT0.left).toBeCloseTo(100, 6);
    expect(afterT0.top - beforeT0.top).toBeCloseTo(-40, 6);
    expect(afterT2.left - beforeT2.left).toBeCloseTo(100, 6);
    expect(afterT2.top - beforeT2.top).toBeCloseTo(-40, 6);
  });

  it('getLayerWorldZ and offsetLayerZ compose 3D parent-chain Z scales and guard zero scaleZ', () => {
    // Grandparent: pz=100, az=10, sz=200%
    // Parent: pz=50, az=5, sz=50%
    // Child: pz=20, az=0, sz=100%
    // Parent worldZ for child's Z=0:
    //   child -> worldZ_childLocal = 20
    //   parent -> 50 + (20 - 5) * 0.5 = 57.5
    //   grandparent -> 100 + (57.5 - 10) * 2 = 195
    // Effective parentScaleZ = 2.0 * 0.5 = 1.0 (let's make GP sz=200%, P sz=150% -> parentScaleZ = 3.0!)
    const gp3d = new MockLayer({
      index: 1,
      name: 'GP3D',
      threeDLayer: true,
      anchor: [0, 0, 10],
      position: [0, 0, 100],
      scale: [100, 100, 200]
    });
    const p3d = new MockLayer({
      index: 2,
      name: 'P3D',
      threeDLayer: true,
      anchor: [0, 0, 5],
      position: [0, 0, 50],
      scale: [100, 100, 150]
    });
    p3d.parent = gp3d;

    const c3d = new MockLayer({
      index: 3,
      name: 'C3D',
      threeDLayer: true,
      anchor: [0, 0, 0],
      position: [120, 240, 20],
      scale: [100, 100, 100]
    });
    c3d.parent = p3d;

    // 100 + ((50 + (20 - 5) * 1.5) - 10) * 2 = 100 + (72.5 - 10) * 2 = 225
    expect(getLayerWorldZ(c3d, 0)).toBeCloseTo(225, 6);

    // Offset world Z by +60 -> parentScaleZ = 2 * 1.5 = 3 => local dz = +20, preserving X=120, Y=240
    offsetLayerZ(c3d, 0, 60);
    expect(c3d.posProp.value[0]).toBe(120);
    expect(c3d.posProp.value[1]).toBe(240);
    expect(c3d.posProp.value[2]).toBeCloseTo(40, 6);
    expect(getLayerWorldZ(c3d, 0)).toBeCloseTo(285, 6);

    // dimensionsSeparated child with keyframed Z and animated parent scaleZ
    const sepChild = new MockLayer({
      index: 4,
      name: 'Sep3D',
      threeDLayer: true,
      dimensionsSeparated: true,
      position: [10, 20, 0],
      positionKeys: 2
    });
    // Set explicit keyTimes [0, 2] on zProp
    const zProp = sepChild.zProp!;
    (zProp as unknown as { keyTimes: number[]; keyValues: number[] }).keyTimes = [0, 2];
    (zProp as unknown as { keyTimes: number[]; keyValues: number[] }).keyValues = [10, 30];
    sepChild.parent = p3d; // parentScaleZ = 2.0 * 1.5 = 3.0

    offsetLayerZ(sepChild, 0, -90, true);
    expect(zProp.setValueAtTimeHistory).toEqual([
      { time: 0, value: -20 },
      { time: 2, value: 0 }
    ]);
    expect(sepChild.xProp!.value).toBe(10);
    expect(sepChild.yProp!.value).toBe(20);

    // Zero scaleZ parent guard -> no mutation, no NaN/Infinity
    const zeroZParent = new MockLayer({
      index: 5,
      name: 'ZeroZParent',
      threeDLayer: true,
      position: [0, 0, 0],
      scale: [100, 100, 0]
    });
    const guardedChild = new MockLayer({
      index: 6,
      name: 'Guarded3D',
      threeDLayer: true,
      position: [10, 20, 50]
    });
    guardedChild.parent = zeroZParent;

    offsetLayerZ(guardedChild, 0, 100);
    expect(Number.isFinite(guardedChild.posProp.value[2])).toBe(true);
    expect(guardedChild.posProp.value).toEqual([10, 20, 50]);
  });

  it('moveAnchorGrid keeps parented layers visually locked, supports key:true across keyframes, and supports nullMode/forEachLayer', () => {
    // 1. Parented layer (rotated 90deg, scaled 200% parent): visual bounds remain identical after moveAnchorGrid
    const comp = new MockComp({ width: 1920, height: 1080, time: 0 });
    const parent = comp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Parent',
        anchor: [0, 0],
        position: [600, 400],
        scale: [200, 150],
        rotationZ: 90
      })
    );
    const child = comp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Child',
        rect: { left: -20, top: -10, width: 100, height: 40 },
        anchor: [10, 5],
        position: [80, 60],
        scale: [120, 80],
        rotationZ: 30
      })
    );
    child.parent = parent;
    comp.selectedLayers = [child];
    const counters = installMockApp({ activeComp: comp });

    const beforeBounds = getLayerVisualWorldBounds(child, 0);
    const anchorRes = parseEval<{ position: AnchorGridPosition; updatedCount: number }>(
      moveAnchorGrid('br')
    );
    expect(anchorRes.ok).toBe(true);
    expect(anchorRes.data).toEqual({ position: 'br', updatedCount: 1 });
    expect(child.anchorProp.value).toEqual([80, 30]);
    const afterBounds = getLayerVisualWorldBounds(child, 0);
    expect(afterBounds.left).toBeCloseTo(beforeBounds.left, 6);
    expect(afterBounds.top).toBeCloseTo(beforeBounds.top, 6);
    expect(afterBounds.right).toBeCloseTo(beforeBounds.right, 6);
    expect(afterBounds.bottom).toBeCloseTo(beforeBounds.bottom, 6);

    // 2. key:true shifts all keyframes on Anchor Point and Position while preserving Z
    const keyedComp = new MockComp({ time: 0 });
    const keyedLayer = keyedComp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Keyed',
        rect: { left: 0, top: 0, width: 100, height: 60 },
        anchor: [0, 0, 5],
        anchorKeys: 2,
        anchorKeyTimes: [0, 2],
        anchorKeyValues: [
          [0, 0, 5],
          [20, 10, 5]
        ],
        position: [300, 200, 99],
        positionKeys: 2,
        positionKeyTimes: [0, 2],
        positionKeyValues: [
          [300, 200, 99],
          [500, 400, 99]
        ],
        scale: [200, 100],
        rotationZ: 0
      })
    );
    keyedComp.selectedLayers = [keyedLayer];
    installMockApp({ activeComp: keyedComp });

    // Moving anchor to 'mc' (50, 30) from (0, 0) => anchorDx=50, anchorDy=30; compDx=100, compDy=30
    const keyRes = parseEval(moveAnchorGrid('mc', { key: true }));
    expect(keyRes.ok).toBe(true);
    expect(keyedLayer.anchorProp.setValueAtTimeHistory).toEqual([
      { time: 0, value: [50, 30, 5] },
      { time: 2, value: [70, 40, 5] }
    ]);
    expect(keyedLayer.posProp.setValueAtTimeHistory).toEqual([
      { time: 0, value: [400, 230, 99] },
      { time: 2, value: [600, 430, 99] }
    ]);

    // 3. nullMode: true, forEachLayer: true -> 1 CTRL_<name> Null per layer at its clicked corner, parented
    const feComp = new MockComp({ time: 0 });
    const feA = feComp.addLayer(
      new MockLayer({ index: 1, name: 'BoxA', rect: { left: 0, top: 0, width: 100, height: 50 }, position: [100, 100] })
    );
    const feB = feComp.addLayer(
      new MockLayer({ index: 2, name: 'BoxB', rect: { left: 0, top: 0, width: 80, height: 40 }, position: [400, 300] })
    );
    feComp.selectedLayers = [feA, feB];
    installMockApp({ activeComp: feComp });

    const feNullRes = parseEval<{ position: AnchorGridPosition; updatedCount: number; nullCreatedCount?: number }>(
      moveAnchorGrid('tl', { nullMode: true, forEachLayer: true })
    );
    expect(feNullRes.ok).toBe(true);
    expect(feNullRes.data).toEqual({ position: 'tl', updatedCount: 2, nullCreatedCount: 2 });
    expect(feA.parent?.name).toBe('CTRL_BoxA');
    expect(feA.parent?.posProp.value).toEqual([100, 100]);
    expect(feB.parent?.name).toBe('CTRL_BoxB');
    expect(feB.parent?.posProp.value).toEqual([400, 300]);

    // 4. nullMode: true, forEachLayer: false -> 1 shared CTRL_Null at union corner, pulls layers, parents via setParentWithJump
    const shComp = new MockComp({ time: 0 });
    const shA = shComp.addLayer(
      new MockLayer({ index: 1, name: 'ShA', rect: { left: 0, top: 0, width: 100, height: 50 }, position: [100, 100] })
    );
    const shB = shComp.addLayer(
      new MockLayer({ index: 2, name: 'ShB', rect: { left: 0, top: 0, width: 80, height: 40 }, position: [400, 300] })
    );
    shComp.selectedLayers = [shA, shB];
    installMockApp({ activeComp: shComp });

    const shNullRes = parseEval<{ position: AnchorGridPosition; updatedCount: number; nullCreatedCount?: number }>(
      moveAnchorGrid('tl', { nullMode: true, forEachLayer: false })
    );
    expect(shNullRes.ok).toBe(true);
    expect(shNullRes.data).toEqual({ position: 'tl', updatedCount: 2, nullCreatedCount: 1 });
    expect(shA.parent?.name).toBe('CTRL_Null');
    expect(shB.parent).toBe(shA.parent);
    expect(shA.parent?.posProp.value).toEqual([100, 100]);
    expect(shB.posProp.value).toEqual([100, 100]);

    expect(counters.beginUndoCalls).toHaveLength(1);
    expect(counters.endUndoCount).toBe(1);
  });

  it('alignLayersGrid supports parented layers, explicit targetLayerIndex, key:true, and nullMode/forEachLayer', () => {
    // 1. Parented layer alignment in comp mode via parent-chain inverse transform
    const comp = new MockComp({ width: 1920, height: 1080, time: 0 });
    const parent = comp.addLayer(
      new MockLayer({
        index: 1,
        name: 'Parent',
        anchor: [0, 0],
        position: [500, 300],
        scale: [200, 200],
        rotationZ: 90
      })
    );
    const child = comp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Child',
        rect: { left: 0, top: 0, width: 50, height: 25 },
        anchor: [0, 0],
        position: [20, 10]
      })
    );
    child.parent = parent;
    comp.selectedLayers = [child];
    const c1 = installMockApp({ activeComp: comp });

    const parentedRes = parseEval<AlignLayersData>(alignLayersGrid('comp', 'mc'));
    expect(parentedRes.ok).toBe(true);
    const alignedChildBox = getLayerVisualWorldBounds(child, 0);
    expect(alignedChildBox.centerX).toBeCloseTo(960, 6);
    expect(alignedChildBox.centerY).toBeCloseTo(540, 6);

    // 2. Explicit targetLayerIndex (target NOT in selection -> aligns selected layers to target, target stationary)
    const tgtLayer = comp.addLayer(
      new MockLayer({
        index: 3,
        name: 'RefTarget',
        rect: { left: 0, top: 0, width: 200, height: 100 },
        anchor: [0, 0],
        position: [1000, 200] // right=1200, bottom=300
      })
    );
    const mover = comp.addLayer(
      new MockLayer({
        index: 4,
        name: 'MoverKeyed',
        rect: { left: 0, top: 0, width: 40, height: 20 },
        anchor: [0, 0],
        position: [100, 50],
        positionKeys: 2,
        positionKeyTimes: [0, 1],
        positionKeyValues: [
          [100, 50],
          [140, 70]
        ]
      })
    );
    comp.selectedLayers = [mover];

    // key: true shifts all keyframes on mover so t=0 aligns BR to tgtLayer BR (1200, 300) -> dx=1060, dy=230
    const tgtExplicitRes = parseEval<AlignLayersData>(
      alignLayersGrid('target', 'br', { targetLayerIndex: tgtLayer.index, key: true })
    );
    expect(tgtExplicitRes.ok).toBe(true);
    expect(tgtExplicitRes.data?.alignedCount).toBe(1);
    expect(tgtLayer.posProp.setValueCalls).toBe(0);
    expect(mover.posProp.setValueAtTimeHistory).toEqual([
      { time: 0, value: [1160, 280] },
      { time: 1, value: [1200, 300] }
    ]);

    // Validation errors for explicit targetLayerIndex
    const badIdx = parseEval(alignLayersGrid('target', 'mc', { targetLayerIndex: 99 }));
    expect(badIdx.ok).toBe(false);
    expect(badIdx.error?.message).toContain('out of range');

    comp.selectedLayers = [tgtLayer];
    const onlyTargetSelected = parseEval(alignLayersGrid('target', 'mc', { targetLayerIndex: tgtLayer.index }));
    expect(onlyTargetSelected.ok).toBe(false);
    expect(onlyTargetSelected.error?.message).toContain('No non-target layers selected');

    // 3. nullMode: true, forEachLayer: true -> creates 1 Null per aligned layer at its corner
    const nComp = new MockComp({ width: 1920, height: 1080, time: 0 });
    const n1 = nComp.addLayer(
      new MockLayer({ index: 1, name: 'Card1', rect: { left: 0, top: 0, width: 100, height: 60 }, position: [200, 100] })
    );
    const n2 = nComp.addLayer(
      new MockLayer({ index: 2, name: 'Card2', rect: { left: 0, top: 0, width: 80, height: 40 }, position: [500, 400] })
    );
    nComp.selectedLayers = [n1, n2];
    installMockApp({ activeComp: nComp });

    const feRes = parseEval<AlignLayersData>(
      alignLayersGrid('comp', 'br', { nullMode: true, forEachLayer: true })
    );
    expect(feRes.ok).toBe(true);
    expect(feRes.data?.nullCreatedCount).toBe(2);
    expect(n1.parent?.name).toBe('CTRL_Card1');
    expect(n1.parent?.posProp.value).toEqual([300, 160]);
    expect(n2.parent?.name).toBe('CTRL_Card2');
    expect(n2.parent?.posProp.value).toEqual([580, 440]);

    // 4. nullMode: true, forEachLayer: false + target mode (target selected -> stays stationary, both parented to shared Null)
    const sComp = new MockComp({ width: 1920, height: 1080, time: 0 });
    const sTarget = sComp.addLayer(
      new MockLayer({ index: 1, name: 'AnchorRef', rect: { left: 0, top: 0, width: 200, height: 100 }, position: [700, 500] })
    );
    const sChild = sComp.addLayer(
      new MockLayer({ index: 2, name: 'Follower', rect: { left: 0, top: 0, width: 50, height: 50 }, position: [100, 100] })
    );
    sComp.selectedLayers = [sTarget, sChild];
    installMockApp({ activeComp: sComp });

    const sharedTgtRes = parseEval<AlignLayersData>(
      alignLayersGrid('target', 'tr', { targetLayerIndex: 1, nullMode: true, forEachLayer: false })
    );
    expect(sharedTgtRes.ok).toBe(true);
    expect(sharedTgtRes.data?.nullCreatedCount).toBe(1);
    expect(sTarget.posProp.value).toEqual([700, 500]); // target stationary
    // Note: MockLayer.setParentWithJump sets parent without rebasing local coords, so verify local pos before jump + parent link
    expect(sChild.posProp.value[0]).toBeCloseTo(850, 6);
    expect(sChild.posProp.value[1]).toBeCloseTo(500, 6);
    expect(sTarget.parent?.name).toBe('CTRL_Null');
    expect(sChild.parent).toBe(sTarget.parent);
    expect(sTarget.jumpParentCalls).toEqual([sTarget.parent]);
    expect(sChild.jumpParentCalls).toEqual([sTarget.parent]);
    expect(sTarget.parent?.posProp.value).toEqual([900, 500]);

    expect(c1.beginUndoCalls).toHaveLength(4);
    expect(c1.endUndoCount).toBe(4);
  });

  it('alignLayersZ aligns 3D layers across comp, selection, and target modes with zSpread, key, nullMode, and errors', () => {
    const comp = new MockComp({ width: 1920, height: 1080, time: 0 });
    const l2d = comp.addLayer(new MockLayer({ index: 1, name: 'Layer2D', threeDLayer: false }));
    const parent3d = comp.addLayer(
      new MockLayer({
        index: 2,
        name: 'Parent3D',
        threeDLayer: true,
        position: [0, 0, 100],
        scale: [100, 100, 200]
      })
    );
    const z1 = comp.addLayer(
      new MockLayer({ index: 3, name: 'Z1', threeDLayer: true, position: [100, 200, -50] })
    );
    const z2 = comp.addLayer(
      new MockLayer({ index: 4, name: 'Z2', threeDLayer: true, position: [300, 400, 50] }) // child of parent3d => worldZ = 100 + 50*2 = 200
    );
    z2.parent = parent3d;

    // Error when no 3D layers selected
    comp.selectedLayers = [l2d];
    const counters = installMockApp({ activeComp: comp });
    const no3dErr = parseEval(alignLayersZ('comp', 'mid'));
    expect(no3dErr.ok).toBe(false);
    expect(no3dErr.error?.message).toContain('No 3D layers selected');

    // Selection 'front' (-50) with zSpread=25 => z1 at -50, z2 at -25 (local ( -25 - 100)/2 = -62.5)
    comp.selectedLayers = [z1, z2];
    const selFront = parseEval<AlignZData>(alignLayersZ('selection', 'front', { zSpread: 25 }));
    expect(selFront.ok).toBe(true);
    expect(selFront.data).toMatchObject({
      mode: 'selection',
      zAlign: 'front',
      alignedCount: 2,
      targetZ: -50,
      zSpread: 25
    });
    expect(getLayerWorldZ(z1, 0)).toBeCloseTo(-50, 6);
    expect(getLayerWorldZ(z2, 0)).toBeCloseTo(-25, 6);

    // Selection 'back' (-25) with zSpread=10 => back spreads negatively: z1 at -25, z2 at -35
    const selBack = parseEval<AlignZData>(alignLayersZ('selection', 'back', { zSpread: 10 }));
    expect(selBack.ok).toBe(true);
    expect(getLayerWorldZ(z1, 0)).toBeCloseTo(-25, 6);
    expect(getLayerWorldZ(z2, 0)).toBeCloseTo(-35, 6);

    // Comp 'mid' aligns all selected 3D layers to Z=0
    const compMid = parseEval<AlignZData>(alignLayersZ('comp', 'mid'));
    expect(compMid.ok).toBe(true);
    expect(compMid.data?.targetZ).toBe(0);
    expect(getLayerWorldZ(z1, 0)).toBeCloseTo(0, 6);
    expect(getLayerWorldZ(z2, 0)).toBeCloseTo(0, 6);

    // Target mode with explicit targetLayerIndex (non-3D target throws)
    const non3dTarget = parseEval(alignLayersZ('target', 'mid', { targetLayerIndex: l2d.index }));
    expect(non3dTarget.ok).toBe(false);
    expect(non3dTarget.error?.message).toContain('Target layer must be a 3D layer');

    // Target mode with nullMode: true, forEachLayer: false -> creates 3D CTRL_Null at targetZ and parents selected
    comp.selectedLayers = [z1];
    const targetNullRes = parseEval<AlignZData>(
      alignLayersZ('target', 'mid', { targetLayerIndex: parent3d.index, nullMode: true, forEachLayer: false })
    );
    expect(targetNullRes.ok).toBe(true);
    expect(targetNullRes.data?.nullCreatedCount).toBe(1);
    expect(z1.parent?.threeDLayer).toBe(true);
    expect(z1.parent?.name).toBe('CTRL_Null');
    expect(z1.jumpParentCalls).toEqual([z1.parent]);
    expect(getLayerWorldZ(z1.parent!, 0)).toBeCloseTo(100, 6);
    expect(z1.posProp.value[2]).toBeCloseTo(100, 6);

    // Keyframed 3D layer with key: true
    const keyed3d = comp.addLayer(
      new MockLayer({
        index: 6,
        name: 'Keyed3D',
        threeDLayer: true,
        position: [10, 20, 40],
        positionKeys: 2,
        positionKeyTimes: [0, 2],
        positionKeyValues: [
          [10, 20, 40],
          [10, 20, 80]
        ]
      })
    );
    comp.selectedLayers = [keyed3d];
    const keyedZRes = parseEval<AlignZData>(alignLayersZ('comp', 'mid', { key: true }));
    expect(keyedZRes.ok).toBe(true);
    expect(keyed3d.posProp.setValueAtTimeHistory).toEqual([
      { time: 0, value: [10, 20, 0] },
      { time: 2, value: [10, 20, 40] }
    ]);

    expect(counters.beginUndoCalls).toHaveLength(7);
    expect(counters.endUndoCount).toBe(7);
  });

  it('stepCti and jumpCti navigate timeline with clamping, 1e-4s NTSC tolerance, and zero undo groups', () => {
    const comp = new MockComp({
      duration: 10,
      frameRate: 24,
      time: 1.0
    });
    // Add layers at NTSC-like inPoints (e.g. 23.976fps frame boundary ~1.001s)
    comp.addLayer(new MockLayer({ index: 1, name: 'L1', inPoint: 0.5 }));
    comp.addLayer(new MockLayer({ index: 2, name: 'L2', inPoint: 1.00004 })); // within 1e-4s of comp.time=1.0
    comp.addLayer(new MockLayer({ index: 3, name: 'L3', inPoint: 3.5 }));

    const counters = installMockApp({ activeComp: comp });

    // stepCti: +1 frame, +10 frames, +1 second, and clamping to [0, duration]
    const f1 = parseEval<CtiNavData>(stepCti(1, 'frame'));
    expect(f1.ok).toBe(true);
    expect(comp.time).toBeCloseTo(1 + 1 / 24, 6);

    const f10 = parseEval<CtiNavData>(stepCti(1, 'ten_frames'));
    expect(f10.ok).toBe(true);
    expect(comp.time).toBeCloseTo(1 + 11 / 24, 6);

    const sBack = parseEval<CtiNavData>(stepCti(-1, 'second'));
    expect(sBack.ok).toBe(true);
    expect(comp.time).toBeCloseTo(11 / 24, 6);

    const clampZero = parseEval<CtiNavData>(stepCti(-1, 'second'));
    expect(clampZero.ok).toBe(true);
    expect(comp.time).toBe(0);

    comp.time = 9.5;
    const clampEnd = parseEval<CtiNavData>(stepCti(1, 'second'));
    expect(clampEnd.ok).toBe(true);
    expect(comp.time).toBe(10);

    // jumpCti: next_in skips inPoint within 1e-4s epsilon (1.00004) and lands on 3.5
    comp.time = 1.0;
    const nextIn = parseEval<CtiNavData>(jumpCti('next_in'));
    expect(nextIn.ok).toBe(true);
    expect(comp.time).toBeCloseTo(3.5, 6);

    // prev_in from 1.00002 skips 1.00004 and lands on 0.5
    comp.time = 1.00002;
    const prevIn = parseEval<CtiNavData>(jumpCti('prev_in'));
    expect(prevIn.ok).toBe(true);
    expect(comp.time).toBeCloseTo(0.5, 6);

    const startRes = parseEval<CtiNavData>(jumpCti('comp_start'));
    expect(startRes.ok).toBe(true);
    expect(comp.time).toBe(0);

    const endRes = parseEval<CtiNavData>(jumpCti('comp_end'));
    expect(endRes.ok).toBe(true);
    expect(comp.time).toBeCloseTo(10 - 1 / 24, 6);

    // Invalid inputs return ok: false
    expect(parseEval(stepCti(0, 'frame')).ok).toBe(false);
    expect(parseEval(jumpCti('bad_kind' as 'comp_start')).ok).toBe(false);

    // Read-only timeline navigation must open ZERO undo groups
    expect(counters.beginUndoCalls).toHaveLength(0);
    expect(counters.endUndoCount).toBe(0);
  });

  it('registers Milestone 2 $.global.fastLayer_* and AE_FastLayer bindings in emitted ES3 bundle', () => {
    const built = buildSync({
      entryPoints: ['src/jsx/index.ts'],
      bundle: true,
      format: 'iife',
      target: 'es5',
      write: false
    });
    const jsxCode = built.outputFiles[0]?.text ?? '';
    const sandbox: { $: { global: Record<string, unknown> } } = { $: { global: {} } };
    vm.runInNewContext(jsxCode, sandbox);

    expect(typeof sandbox.$.global.fastLayer_alignLayersZ).toBe('function');
    expect(typeof sandbox.$.global.fastLayer_stepCti).toBe('function');
    expect(typeof sandbox.$.global.fastLayer_jumpCti).toBe('function');

    const aeFastLayer = sandbox.$.global.AE_FastLayer as Record<string, unknown>;
    expect(typeof aeFastLayer.alignLayersZ).toBe('function');
    expect(typeof aeFastLayer.stepCti).toBe('function');
    expect(typeof aeFastLayer.jumpCti).toBe('function');
  });

  it('alignLayersGrid and alignLayersZ converge without overshoot when both parent and child are selected together', () => {
    // 1. alignLayersGrid('comp', 'mc', { nullMode: false }) with child-before-parent selection order
    const comp1 = new MockComp({ width: 1920, height: 1080, time: 0 });
    const parent1 = comp1.addLayer(
      new MockLayer({
        index: 1,
        name: 'Parent',
        rect: { left: 0, top: 0, width: 100, height: 100 },
        anchor: [50, 50],
        position: [200, 300],
        scale: [200, 200],
        rotationZ: 90
      })
    );
    const child1 = comp1.addLayer(
      new MockLayer({
        index: 2,
        name: 'Child',
        rect: { left: 0, top: 0, width: 40, height: 20 },
        anchor: [20, 10],
        position: [60, 40]
      })
    );
    child1.parent = parent1;
    comp1.selectedLayers = [child1, parent1]; // child before parent!
    installMockApp({ activeComp: comp1 });

    const resNoNull = parseEval<AlignLayersData>(
      alignLayersGrid('comp', 'mc', { nullMode: false })
    );
    expect(resNoNull.ok).toBe(true);
    const p1Box = getLayerVisualWorldBounds(parent1, 0);
    const c1Box = getLayerVisualWorldBounds(child1, 0);
    expect(p1Box.centerX).toBeCloseTo(960, 6);
    expect(p1Box.centerY).toBeCloseTo(540, 6);
    expect(c1Box.centerX).toBeCloseTo(960, 6);
    expect(c1Box.centerY).toBeCloseTo(540, 6);

    // 2. alignLayersGrid('comp', 'mc', { nullMode: true, forEachLayer: false }) with both parent and child selected
    const comp2 = new MockComp({ width: 1920, height: 1080, time: 0 });
    const parent2 = comp2.addLayer(
      new MockLayer({
        index: 1,
        name: 'ParentNull',
        rect: { left: 0, top: 0, width: 100, height: 100 },
        anchor: [50, 50],
        position: [200, 300],
        scale: [200, 150],
        rotationZ: 45
      })
    );
    const child2 = comp2.addLayer(
      new MockLayer({
        index: 2,
        name: 'ChildNull',
        rect: { left: 0, top: 0, width: 40, height: 20 },
        anchor: [20, 10],
        position: [30, -20]
      })
    );
    child2.parent = parent2;
    comp2.selectedLayers = [child2, parent2];

    const worldCenterBeforeJump: Record<string, { cx: number; cy: number }> = {};
    for (const layer of [parent2, child2]) {
      const origJump = layer.setParentWithJump.bind(layer);
      layer.setParentWithJump = (newParent: MockLayer) => {
        const wb = getLayerVisualWorldBounds(layer, 0);
        worldCenterBeforeJump[layer.name] = { cx: wb.centerX, cy: wb.centerY };
        origJump(newParent);
      };
    }
    installMockApp({ activeComp: comp2 });

    const resSharedNull = parseEval<AlignLayersData>(
      alignLayersGrid('comp', 'mc', { nullMode: true, forEachLayer: false })
    );
    expect(resSharedNull.ok).toBe(true);
    expect(worldCenterBeforeJump.ParentNull.cx).toBeCloseTo(960, 6);
    expect(worldCenterBeforeJump.ParentNull.cy).toBeCloseTo(540, 6);
    expect(worldCenterBeforeJump.ChildNull.cx).toBeCloseTo(960, 6);
    expect(worldCenterBeforeJump.ChildNull.cy).toBeCloseTo(540, 6);
    expect(parent2.parent?.name).toBe('CTRL_Null');
    expect(child2.parent).toBe(parent2.parent);

    // 3. alignLayersZ('comp', 'front', { zSpread: 50 }) with 3D parent and 3D child in child-before-parent order:
    // Preserves selection spreadIndex (child=0 -> 0, parent=1 -> 50) while processing parent first so neither double-shifts
    const comp3 = new MockComp({ width: 1920, height: 1080, time: 0 });
    const parent3d = comp3.addLayer(
      new MockLayer({
        index: 1,
        name: 'Parent3D',
        threeDLayer: true,
        position: [0, 0, 120],
        scale: [100, 100, 200]
      })
    );
    const child3d = comp3.addLayer(
      new MockLayer({
        index: 2,
        name: 'Child3D',
        threeDLayer: true,
        position: [0, 0, 40]
      })
    );
    child3d.parent = parent3d;
    comp3.selectedLayers = [child3d, parent3d]; // child before parent!
    installMockApp({ activeComp: comp3 });

    const resZChildFirst = parseEval<AlignZData>(alignLayersZ('comp', 'front', { zSpread: 50 }));
    expect(resZChildFirst.ok).toBe(true);
    expect(getLayerWorldZ(child3d, 0)).toBeCloseTo(0, 6);
    expect(getLayerWorldZ(parent3d, 0)).toBeCloseTo(50, 6);

    // And in parent-before-child order: parent=0, child=50
    comp3.selectedLayers = [parent3d, child3d];
    const resZParentFirst = parseEval<AlignZData>(alignLayersZ('comp', 'front', { zSpread: 50 }));
    expect(resZParentFirst.ok).toBe(true);
    expect(getLayerWorldZ(parent3d, 0)).toBeCloseTo(0, 6);
    expect(getLayerWorldZ(child3d, 0)).toBeCloseTo(50, 6);
  });
});
