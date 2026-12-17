import { afterEach, describe, expect, it } from 'vitest';
import {
  createCompSizedLayer,
  cropCompToBounds,
  invertLayerOrder,
  smartTrimmedPrecomp,
  type CompSizedLayerKind,
  type CreateCompSizedLayerData,
  type CropCompData,
  type EvalResult,
  type InvertLayerOrderData,
  type SmartTrimmedPrecompData
} from '../src/jsx/index.js';

interface MockKeyPropOptions<T> {
  value: T;
  dimensionsSeparated?: boolean;
  keyValues?: T[];
  keyTimes?: number[];
}

class MockKeyProp<T> {
  public value: T;
  public dimensionsSeparated?: boolean;
  public keyValues: T[];
  public keyTimes: number[];
  public setValueCalls = 0;
  public setValueAtKeyCalls: Array<{ k: number; value: T }> = [];
  private readonly children: Record<string, MockKeyProp<unknown>> = {};

  constructor(opts: MockKeyPropOptions<T>, children?: Record<string, MockKeyProp<unknown>>) {
    this.value = opts.value;
    this.dimensionsSeparated = opts.dimensionsSeparated;
    this.keyValues = opts.keyValues ? [...opts.keyValues] : [];
    this.keyTimes = opts.keyTimes ? [...opts.keyTimes] : [];
    if (children) {
      this.children = children;
    }
  }

  public get numKeys(): number {
    return this.keyValues.length;
  }

  public valueAtTime(_time: number, _preExpression: boolean): T {
    return this.value;
  }

  public keyValue(k: number): T {
    if (k < 1 || k > this.keyValues.length) {
      throw new Error(`1-based keyframe index out of range: ${k}`);
    }
    return this.keyValues[k - 1];
  }

  public keyTime(k: number): number {
    return this.keyTimes[k - 1] ?? k - 1;
  }

  public setValue(next: T): void {
    this.setValueCalls++;
    this.value = next;
  }

  public setValueAtKey(k: number, next: T): void {
    if (k < 1 || k > this.keyValues.length) {
      throw new Error(`1-based keyframe index out of range: ${k}`);
    }
    this.setValueAtKeyCalls.push({ k, value: next });
    this.keyValues[k - 1] = next;
    this.value = next;
  }

  public property(name: string): MockKeyProp<unknown> | null {
    return this.children[name] ?? null;
  }
}

class MockVectorNode {
  public name = '';
  public readonly children: MockVectorNode[] = [];
  public readonly props: Record<string, MockKeyProp<unknown>> = {};

  constructor(public readonly matchName: string) {
    if (matchName === 'ADBE Root Vectors Group' || matchName === 'ADBE Vector Group') {
      this.props['ADBE Vectors Group'] = this as unknown as MockKeyProp<unknown>;
    }
    if (matchName === 'ADBE Vector Shape - Rect') {
      this.props['ADBE Vector Rect Size'] = new MockKeyProp<number[]>({ value: [0, 0] });
      this.props['ADBE Vector Rect Position'] = new MockKeyProp<number[]>({ value: [0, 0] });
    }
    if (matchName === 'ADBE Vector Shape - Group') {
      this.props['ADBE Vector Shape'] = new MockKeyProp<unknown>({ value: null });
    }
    if (matchName === 'ADBE Vector Graphic - Fill') {
      this.props['ADBE Vector Fill Color'] = new MockKeyProp<number[]>({ value: [0, 0, 0, 1] });
    }
    if (matchName === 'ADBE Vector Graphic - Stroke') {
      this.props['ADBE Vector Stroke Color'] = new MockKeyProp<number[]>({ value: [1, 1, 1, 1] });
      this.props['ADBE Vector Stroke Width'] = new MockKeyProp<number>({ value: 1 });
    }
  }

  public addProperty(matchName: string): MockVectorNode {
    const child = new MockVectorNode(matchName);
    this.children.push(child);
    return child;
  }

  public property(name: string): unknown {
    return this.props[name] ?? null;
  }
}

interface MockCompLayerConfig {
  name: string;
  inPoint?: number;
  outPoint?: number;
  startTime?: number;
  selected?: boolean;
  width?: number;
  height?: number;
  rect?: { left: number; top: number; width: number; height: number } | null;
  position?: number[];
  positionKeys?: number[][];
  dimensionsSeparated?: boolean;
  xKeys?: number[];
  yKeys?: number[];
  zKeys?: number[];
  anchor?: number[];
  scale?: number[];
  rotationZ?: number;
}

class MockCompLayer {
  public index = 1;
  public name: string;
  public inPoint: number;
  public outPoint: number;
  public startTime: number;
  public selected: boolean;
  public adjustmentLayer = false;
  public guideLayer = false;
  public nullLayer = false;
  public source: MockComp | null = null;
  public parent: MockCompLayer | null = null;
  public width: number;
  public height: number;
  public readonly posProp: MockKeyProp<number[]>;
  public readonly xProp?: MockKeyProp<number>;
  public readonly yProp?: MockKeyProp<number>;
  public readonly zProp?: MockKeyProp<number>;
  public readonly rootVectors = new MockVectorNode('ADBE Root Vectors Group');
  public transform: { property: (name: string) => MockKeyProp<unknown> | null };
  private readonly rect: { left: number; top: number; width: number; height: number } | null;
  private compRef: MockComp | null = null;

  constructor(cfg: MockCompLayerConfig) {
    this.name = cfg.name;
    this.inPoint = cfg.inPoint ?? 0;
    this.outPoint = cfg.outPoint ?? 10;
    this.startTime = cfg.startTime ?? 0;
    this.selected = cfg.selected ?? false;
    this.width = cfg.width ?? 100;
    this.height = cfg.height ?? 100;
    this.rect = cfg.rect === undefined ? null : cfg.rect;

    const separated = cfg.dimensionsSeparated ?? false;
    const initPos = cfg.position ?? [0, 0];
    const posChildren: Record<string, MockKeyProp<unknown>> = {};

    if (separated) {
      this.xProp = new MockKeyProp<number>({
        value: initPos[0] ?? 0,
        keyValues: cfg.xKeys
      });
      this.yProp = new MockKeyProp<number>({
        value: initPos[1] ?? 0,
        keyValues: cfg.yKeys
      });
      if (initPos.length >= 3 || cfg.zKeys) {
        this.zProp = new MockKeyProp<number>({
          value: initPos[2] ?? 0,
          keyValues: cfg.zKeys
        });
        posChildren['ADBE Position_2'] = this.zProp;
      }
      posChildren['ADBE Position_0'] = this.xProp;
      posChildren['ADBE Position_1'] = this.yProp;
    }

    this.posProp = new MockKeyProp<number[]>(
      {
        value: initPos,
        dimensionsSeparated: separated,
        keyValues: cfg.positionKeys
      },
      posChildren
    );

    const anchorProp = new MockKeyProp<number[]>({ value: cfg.anchor ?? [0, 0] });
    const scaleProp = new MockKeyProp<number[]>({ value: cfg.scale ?? [100, 100] });
    const rotProp = new MockKeyProp<number>({ value: cfg.rotationZ ?? 0 });

    const propMap: Record<string, MockKeyProp<unknown>> = {
      'ADBE Anchor Point': anchorProp,
      'ADBE Position': this.posProp,
      'ADBE Scale': scaleProp,
      'ADBE Rotate Z': rotProp,
      ...posChildren
    };

    this.transform = {
      property: (name: string) => propMap[name] ?? null
    };
  }

  public attachComp(comp: MockComp): void {
    this.compRef = comp;
  }

  public property(name: string): unknown {
    if (name === 'ADBE Transform Group') return this.transform;
    if (name === 'ADBE Root Vectors Group') return this.rootVectors;
    return null;
  }

  public sourceRectAtTime(_time: number, _extents: boolean) {
    if (this.rect) return { ...this.rect };
    return { left: 0, top: 0, width: this.width, height: this.height };
  }

  public moveToBeginning(): void {
    this.compRef?.moveToBeginning(this);
  }

  public moveToEnd(): void {
    this.compRef?.moveToEnd(this);
  }

  public moveBefore(target: MockCompLayer): void {
    this.compRef?.moveBefore(this, target);
  }

  public moveAfter(target: MockCompLayer): void {
    this.compRef?.moveAfter(this, target);
  }
}

class MockComp {
  public name: string;
  public width: number;
  public height: number;
  public pixelAspect = 1;
  public frameRate: number;
  public time: number;
  public workAreaStart: number;
  public workAreaDuration: number;
  public regionOfInterest: unknown = null;
  public selectedLayers: MockCompLayer[] = [];
  public layerList: MockCompLayer[] = [];
  public addSolidCalls: Array<{
    color: number[];
    name: string;
    width: number;
    height: number;
    par: number;
    duration: number;
  }> = [];
  public precomposeCalls: Array<{ indices: number[]; name: string; moveAll: boolean }> = [];
  public layers: {
    addSolid: (
      color: number[],
      name: string,
      width: number,
      height: number,
      par: number,
      duration: number
    ) => MockCompLayer;
    addShape: () => MockCompLayer;
    addNull: (duration: number) => MockCompLayer;
    precompose: (indices: number[], name: string, moveAllAttributes: boolean) => MockComp;
  };
  private _duration: number;
  private readonly enforceWorkAreaOnDuration: boolean;

  constructor(opts?: {
    name?: string;
    width?: number;
    height?: number;
    duration?: number;
    frameRate?: number;
    time?: number;
    workAreaStart?: number;
    workAreaDuration?: number;
    enforceWorkAreaOnDuration?: boolean;
  }) {
    this.name = opts?.name ?? 'Main_Comp';
    this.width = opts?.width ?? 1920;
    this.height = opts?.height ?? 1080;
    this._duration = opts?.duration ?? 10;
    this.frameRate = opts?.frameRate ?? 25;
    this.time = opts?.time ?? 0;
    this.workAreaStart = opts?.workAreaStart ?? 0;
    this.workAreaDuration = opts?.workAreaDuration ?? this._duration;
    this.enforceWorkAreaOnDuration = opts?.enforceWorkAreaOnDuration ?? false;

    this.layers = {
      addSolid: (color, name, width, height, par, duration) => {
        this.addSolidCalls.push({ color, name, width, height, par, duration });
        const layer = new MockCompLayer({ name, width, height, outPoint: duration });
        this.prependLayer(layer);
        return layer;
      },
      addShape: () => {
        const layer = new MockCompLayer({ name: 'Shape Layer 1', width: this.width, height: this.height });
        this.prependLayer(layer);
        return layer;
      },
      addNull: (duration) => {
        const layer = new MockCompLayer({ name: 'Null 1', width: 100, height: 100, outPoint: duration });
        layer.nullLayer = true;
        this.prependLayer(layer);
        return layer;
      },
      precompose: (indices, name, moveAllAttributes) => {
        this.precomposeCalls.push({ indices, name, moveAll: moveAllAttributes });
        const precomp = new MockComp({
          name,
          width: this.width,
          height: this.height,
          duration: this._duration,
          frameRate: this.frameRate,
          // Simulate AE inheriting parent comp's workAreaStart/Duration into the new precomp
          workAreaStart: this.workAreaStart,
          workAreaDuration: this.workAreaDuration,
          enforceWorkAreaOnDuration: true
        });
        const moved: MockCompLayer[] = [];
        for (let i = this.layerList.length - 1; i >= 0; i--) {
          const candidate = this.layerList[i];
          if (indices.includes(candidate.index)) {
            moved.unshift(candidate);
            this.layerList.splice(i, 1);
          }
        }
        for (const m of moved) {
          precomp.addLayer(m);
        }
        const outer = new MockCompLayer({ name, width: this.width, height: this.height });
        outer.source = precomp;
        outer.selected = true;
        const insertAt = Math.max(0, Math.min(this.layerList.length, indices[0] - 1));
        outer.attachComp(this);
        this.layerList.splice(insertAt, 0, outer);
        this.selectedLayers = [outer];
        this.reindex();
        return precomp;
      }
    };
  }

  public get duration(): number {
    return this._duration;
  }

  public set duration(next: number) {
    // Mirror AE's quirk: shortening duration below inherited workAreaStart + workAreaDuration throws
    if (this.enforceWorkAreaOnDuration && this.workAreaStart + this.workAreaDuration > next + 1e-9) {
      throw new Error('Cannot set comp duration shorter than workAreaStart + workAreaDuration');
    }
    this._duration = next;
  }

  public get numLayers(): number {
    return this.layerList.length;
  }

  public layer(idx: number): MockCompLayer | null {
    return this.layerList[idx - 1] ?? null;
  }

  public addLayer(layer: MockCompLayer): MockCompLayer {
    layer.attachComp(this);
    this.layerList.push(layer);
    this.reindex();
    return layer;
  }

  private prependLayer(layer: MockCompLayer): void {
    layer.attachComp(this);
    this.layerList.unshift(layer);
    this.reindex();
  }

  public moveToBeginning(layer: MockCompLayer): void {
    const idx = this.layerList.indexOf(layer);
    if (idx <= 0) return;
    this.layerList.splice(idx, 1);
    this.layerList.unshift(layer);
    this.reindex();
  }

  public moveToEnd(layer: MockCompLayer): void {
    const idx = this.layerList.indexOf(layer);
    if (idx === -1 || idx === this.layerList.length - 1) return;
    this.layerList.splice(idx, 1);
    this.layerList.push(layer);
    this.reindex();
  }

  public moveBefore(layer: MockCompLayer, target: MockCompLayer): void {
    const from = this.layerList.indexOf(layer);
    const to = this.layerList.indexOf(target);
    if (from === -1 || to === -1 || from === to) return;
    this.layerList.splice(from, 1);
    const nextTo = this.layerList.indexOf(target);
    this.layerList.splice(nextTo, 0, layer);
    this.reindex();
  }

  public moveAfter(layer: MockCompLayer, target: MockCompLayer): void {
    const from = this.layerList.indexOf(layer);
    const to = this.layerList.indexOf(target);
    if (from === -1 || to === -1 || from === to) return;
    this.layerList.splice(from, 1);
    const nextTo = this.layerList.indexOf(target);
    this.layerList.splice(nextTo + 1, 0, layer);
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

function installMockApp(activeComp: MockComp | null): MockAppCounters {
  const counters: MockAppCounters = {
    beginUndoCalls: [],
    endUndoCount: 0
  };
  (globalThis as Record<string, unknown>).app = {
    beginUndoGroup: (label: string) => counters.beginUndoCalls.push(label),
    endUndoGroup: () => {
      counters.endUndoCount++;
    },
    project: {
      activeItem: activeComp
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
  delete g.Shape;
});

describe('ExtendScript Comp & Pre-Comp Utilities (AE Host Mock)', () => {
  it('smartTrimmedPrecomp trims to [minIn, maxOut] +/- handles, resets workArea before duration, shifts inner layers, and balances undo on errors', () => {
    const comp = new MockComp({
      name: 'Hero_Shot',
      duration: 10,
      frameRate: 25, // frameDuration = 0.04s
      workAreaStart: 5, // inherited workAreaStart > newDuration would throw if not reset first
      workAreaDuration: 4
    });
    comp.addLayer(new MockCompLayer({ name: 'BG', inPoint: 0, outPoint: 10 }));
    const l2 = comp.addLayer(
      new MockCompLayer({ name: 'Text', inPoint: 2.0, outPoint: 4.0, startTime: 1.5, selected: true })
    );
    const l3 = comp.addLayer(
      new MockCompLayer({ name: 'Badge', inPoint: 3.0, outPoint: 6.0, startTime: 2.5, selected: true })
    );
    // Out-of-order selection ensures sortedIndices [2, 3]
    comp.selectedLayers = [l3, l2];
    const counters = installMockApp(comp);

    // 5 frames * 0.04s = 0.2s handles => [1.8, 6.2], duration = 4.4s
    const res = parseEval<SmartTrimmedPrecompData>(
      smartTrimmedPrecomp({ name: '  Hero_Pre  ', handleFrames: 5 })
    );
    expect(res.ok).toBe(true);
    expect(res.action).toBe('smartTrimmedPrecomp');
    expect(res.data?.precompName).toBe('Hero_Pre');
    expect(res.data?.trimStart).toBeCloseTo(1.8, 6);
    expect(res.data?.trimEnd).toBeCloseTo(6.2, 6);
    expect(res.data?.duration).toBeCloseTo(4.4, 6);
    expect(res.data?.layerCount).toBe(2);
    expect(comp.precomposeCalls[0].indices).toEqual([2, 3]);

    // Outer precomp layer positioned at [trimStart, trimEnd]
    const outer = comp.selectedLayers[0];
    expect(outer.startTime).toBeCloseTo(1.8, 6);
    expect(outer.inPoint).toBeCloseTo(1.8, 6);
    expect(outer.outPoint).toBeCloseTo(6.2, 6);

    // Inner layers shifted by -trimStart, and precomp workArea reset before duration shortened
    const precomp = outer.source!;
    expect(precomp.workAreaStart).toBe(0);
    expect(precomp.workAreaDuration).toBeCloseTo(4.4, 6);
    expect(precomp.duration).toBeCloseTo(4.4, 6);
    expect(precomp.layer(1)!.startTime).toBeCloseTo(1.5 - 1.8, 6);
    expect(precomp.layer(2)!.startTime).toBeCloseTo(2.5 - 1.8, 6);

    // Clamping to [0, comp.duration]
    const clampComp = new MockComp({ name: 'Clamp_Comp', duration: 10, frameRate: 25 });
    const edgeLayer = clampComp.addLayer(
      new MockCompLayer({ name: 'Edge', inPoint: 0.04, outPoint: 9.96, selected: true })
    );
    clampComp.selectedLayers = [edgeLayer];
    installMockApp(clampComp);
    const clampRes = parseEval<SmartTrimmedPrecompData>(smartTrimmedPrecomp({ handleFrames: 20 }));
    expect(clampRes.ok).toBe(true);
    expect(clampRes.data?.trimStart).toBe(0);
    expect(clampRes.data?.trimEnd).toBe(10);
    expect(clampRes.data?.duration).toBe(10);

    // Error cases: empty selection & < 1 frame span preserve 1:1 undo pairing
    const errComp = new MockComp({ duration: 10, frameRate: 25 });
    const errCounters = installMockApp(errComp);
    const emptyErr = parseEval(smartTrimmedPrecomp());
    expect(emptyErr.ok).toBe(false);
    expect(emptyErr.error?.message).toContain('No layers selected');

    const tinyLayer = errComp.addLayer(
      new MockCompLayer({ name: 'Tiny', inPoint: 1.0, outPoint: 1.01, selected: true })
    );
    errComp.selectedLayers = [tinyLayer];
    const spanErr = parseEval(smartTrimmedPrecomp());
    expect(spanErr.ok).toBe(false);
    expect(spanErr.error?.message).toContain('at least 1 frame');

    expect(counters.beginUndoCalls).toHaveLength(1);
    expect(counters.endUndoCount).toBe(1);
    expect(errCounters.beginUndoCalls).toHaveLength(2);
    expect(errCounters.endUndoCount).toBe(2);
  });

  it('createCompSizedLayer creates adjustment, bg_solid, bg_shape, null, and guide layers modal-free trimmed to Work Area', () => {
    const createdShapes: Array<{ vertices: number[][]; closed: boolean }> = [];
    (globalThis as Record<string, unknown>).Shape = class MockShape {
      public vertices: number[][] = [];
      public closed = true;
      constructor() {
        createdShapes.push(this);
      }
    };

    const comp = new MockComp({
      width: 1920,
      height: 1080,
      duration: 12,
      workAreaStart: 2,
      workAreaDuration: 5
    });
    const baseLayer = comp.addLayer(new MockCompLayer({ name: 'Footage' }));
    const counters = installMockApp(comp);

    // 1. adjustment -> top of stack, adjustmentLayer=true, Work Area [2, 7]
    const adjRes = parseEval<CreateCompSizedLayerData>(createCompSizedLayer('adjustment'));
    expect(adjRes.ok).toBe(true);
    expect(adjRes.data).toEqual({
      kind: 'adjustment',
      layerName: 'Adjustment Layer',
      layerIndex: 1,
      inPoint: 2,
      outPoint: 7
    });
    expect(comp.layer(1)!.adjustmentLayer).toBe(true);
    expect(comp.addSolidCalls[0]).toMatchObject({ width: 1920, height: 1080, duration: 12 });

    // 2. bg_solid -> bottom of stack
    const solidRes = parseEval<CreateCompSizedLayerData>(createCompSizedLayer('bg_solid'));
    expect(solidRes.ok).toBe(true);
    expect(solidRes.data?.layerIndex).toBe(comp.numLayers);
    expect(comp.layer(comp.numLayers)!.name).toBe('BG_Solid');

    // 3. bg_shape -> bottom of stack with comp-sized rect & fill
    const shapeRes = parseEval<CreateCompSizedLayerData>(createCompSizedLayer('bg_shape'));
    expect(shapeRes.ok).toBe(true);
    const bgShape = comp.layer(comp.numLayers)!;
    expect(bgShape.name).toBe('BG_Shape');
    expect(bgShape.inPoint).toBe(2);
    expect(bgShape.outPoint).toBe(7);
    expect(bgShape.rootVectors.children[0]?.name).toBe('Background');

    // 4. null -> centered at [width/2, height/2]
    const nullRes = parseEval<CreateCompSizedLayerData>(createCompSizedLayer('null', { name: 'Master_Null' }));
    expect(nullRes.ok).toBe(true);
    const createdNull = comp.layer(nullRes.data!.layerIndex!)!;
    expect(createdNull.nullLayer).toBe(true);
    expect(createdNull.name).toBe('Master_Null');
    expect(createdNull.posProp.value).toEqual([960, 540]);

    // 5. guide -> top of stack, guideLayer=true, Rule-of-Thirds + 90%/80% Safe-Zone vectors
    const guideRes = parseEval<CreateCompSizedLayerData>(createCompSizedLayer('guide'));
    expect(guideRes.ok).toBe(true);
    expect(guideRes.data?.layerIndex).toBe(1);
    const guideLayer = comp.layer(1)!;
    expect(guideLayer.guideLayer).toBe(true);
    const guideGroup = guideLayer.rootVectors.children[0];
    expect(guideGroup?.name).toBe('Safe & Thirds Guides');
    expect(guideGroup?.children.map((c) => c.name)).toEqual([
      'Action Safe 90%',
      'Title Safe 80%',
      'Thirds V1',
      'Thirds V2',
      'Thirds H1',
      'Thirds H2',
      ''
    ]);
    // 4 Rule-of-Thirds lines created open Shape paths
    expect(createdShapes).toHaveLength(4);
    expect(createdShapes.every((s) => s.closed === false && s.vertices.length === 2)).toBe(true);
    expect(baseLayer.index).toBeGreaterThan(1);

    // Invalid kind returns ok:false with balanced undo
    const badKind = parseEval(createCompSizedLayer('invalid' as CompSizedLayerKind));
    expect(badKind.ok).toBe(false);
    expect(counters.beginUndoCalls).toHaveLength(6);
    expect(counters.endUndoCount).toBe(6);
  });

  it('cropCompToBounds crops by ROI (array & object) and selection + padding, clamping [4, 30000] and offsetting only unparented layers across keyframes', () => {
    // 1. ROI array [left, top, right, bottom] with keyframed, dimensionsSeparated, and parented child layers
    const comp = new MockComp({ width: 1920, height: 1080, time: 0 });
    comp.regionOfInterest = [100, 50, 740, 410]; // 640 x 360

    const topKeyed = comp.addLayer(
      new MockCompLayer({
        name: 'Top_Keyed',
        position: [300, 200, 15],
        positionKeys: [
          [300, 200, 15],
          [500, 350, 15]
        ]
      })
    );
    const topSep = comp.addLayer(
      new MockCompLayer({
        name: 'Top_Sep',
        position: [250, 150, 99],
        dimensionsSeparated: true,
        xKeys: [250, 450],
        yKeys: [150, 300],
        zKeys: [99, 99]
      })
    );
    const childLayer = comp.addLayer(
      new MockCompLayer({
        name: 'Child_Of_Keyed',
        position: [40, 20],
        positionKeys: [[40, 20]]
      })
    );
    childLayer.parent = topKeyed;

    const counters = installMockApp(comp);
    const roiArrRes = parseEval<CropCompData>(cropCompToBounds('roi'));
    expect(roiArrRes.ok).toBe(true);
    expect(roiArrRes.data).toEqual({
      mode: 'roi',
      cropLeft: 100,
      cropTop: 50,
      width: 640,
      height: 360,
      shiftedLayers: 2
    });
    expect(comp.width).toBe(640);
    expect(comp.height).toBe(360);

    // Keyframes updated via 1-based setValueAtKey, preserving Z
    expect(topKeyed.posProp.setValueAtKeyCalls).toEqual([
      { k: 1, value: [200, 150, 15] },
      { k: 2, value: [400, 300, 15] }
    ]);
    expect(topSep.xProp!.setValueAtKeyCalls).toEqual([
      { k: 1, value: 150 },
      { k: 2, value: 350 }
    ]);
    expect(topSep.yProp!.setValueAtKeyCalls).toEqual([
      { k: 1, value: 100 },
      { k: 2, value: 250 }
    ]);
    expect(topSep.zProp!.setValueAtKeyCalls).toHaveLength(0);
    expect(topSep.zProp!.keyValues).toEqual([99, 99]);

    // Parented child layer must NOT be shifted
    expect(childLayer.posProp.setValueAtKeyCalls).toHaveLength(0);
    expect(childLayer.posProp.setValueCalls).toBe(0);
    expect(childLayer.posProp.keyValues).toEqual([[40, 20]]);

    // 2. ROI object { left, top, width, height } and empty ROI error
    comp.regionOfInterest = { left: 10, top: 20, width: 320, height: 180 };
    const roiObjRes = parseEval<CropCompData>(cropCompToBounds('roi'));
    expect(roiObjRes.ok).toBe(true);
    expect(comp.width).toBe(320);
    expect(comp.height).toBe(180);

    comp.regionOfInterest = [10, 10, 10, 100]; // zero width
    const roiEmptyRes = parseEval(cropCompToBounds('roi'));
    expect(roiEmptyRes.ok).toBe(false);
    expect(roiEmptyRes.error?.message).toContain('positive width and height');

    // 3. Selection + padding & integer clamping [4, 30000]
    const selComp = new MockComp({ width: 1920, height: 1080 });
    const tiny = selComp.addLayer(
      new MockCompLayer({
        name: 'Tiny',
        rect: { left: 0, top: 0, width: 2, height: 2 },
        position: [100, 200],
        selected: true
      })
    );
    selComp.selectedLayers = [tiny];
    installMockApp(selComp);
    const minClampRes = parseEval<CropCompData>(cropCompToBounds('selection', 0));
    expect(minClampRes.ok).toBe(true);
    expect(minClampRes.data?.width).toBe(4);
    expect(minClampRes.data?.height).toBe(4);

    const huge = selComp.addLayer(
      new MockCompLayer({
        name: 'Huge',
        rect: { left: 0, top: 0, width: 40000, height: 35000 },
        position: [50, 60],
        selected: true
      })
    );
    selComp.selectedLayers = [huge];
    const maxClampRes = parseEval<CropCompData>(cropCompToBounds('selection', 25));
    expect(maxClampRes.ok).toBe(true);
    expect(maxClampRes.data?.cropLeft).toBe(25);
    expect(maxClampRes.data?.cropTop).toBe(35);
    expect(maxClampRes.data?.width).toBe(30000);
    expect(maxClampRes.data?.height).toBe(30000);

    expect(counters.beginUndoCalls).toHaveLength(3);
    expect(counters.endUndoCount).toBe(3);
  });

  it('invertLayerOrder reverses non-contiguous selected layers in place while preserving unselected slots and undo balance', () => {
    const comp = new MockComp({ name: 'Stack_Comp' });
    const l1 = comp.addLayer(new MockCompLayer({ name: 'Layer_1', selected: true }));
    const l2 = comp.addLayer(new MockCompLayer({ name: 'Layer_2', selected: false }));
    const l3 = comp.addLayer(new MockCompLayer({ name: 'Layer_3', selected: true }));
    const l4 = comp.addLayer(new MockCompLayer({ name: 'Layer_4', selected: false }));
    const l5 = comp.addLayer(new MockCompLayer({ name: 'Layer_5', selected: true }));

    comp.selectedLayers = [l1, l3, l5];
    const counters = installMockApp(comp);

    const res = parseEval<InvertLayerOrderData>(invertLayerOrder());
    expect(res.ok).toBe(true);
    expect(res.action).toBe('invertLayerOrder');
    expect(res.data).toEqual({
      invertedCount: 3,
      layerIndices: [1, 3, 5]
    });

    // Selected slots [0, 2, 4] reverse [L1, L3, L5] -> [L5, L3, L1]; L2 and L4 remain in slots 1 and 3
    expect(comp.layerList.map((l) => l.name)).toEqual([
      'Layer_5',
      'Layer_2',
      'Layer_3',
      'Layer_4',
      'Layer_1'
    ]);
    expect(l2.index).toBe(2);
    expect(l4.index).toBe(4);

    // < 2 selected layers fails with balanced undo group
    comp.selectedLayers = [l1];
    l3.selected = false;
    l5.selected = false;
    const tooFewRes = parseEval(invertLayerOrder());
    expect(tooFewRes.ok).toBe(false);
    expect(tooFewRes.error?.message).toContain('at least 2 layers');

    expect(counters.beginUndoCalls).toHaveLength(2);
    expect(counters.endUndoCount).toBe(2);
  });
});
