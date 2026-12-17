/* ExtendScript ES3-safe Parameter & Universal Effect Randomizer for Adobe After Effects (2024-2026+) */

import {
  formatError,
  getProp,
  getSeparatedAxisProp,
  getTransformGroup,
  isArray,
  isThreeDLayer,
  nowMs,
  readPropValue,
  requireActiveComp,
  requireSelectedLayers,
  trimStr,
  withUndoGroup,
  writePropValue,
} from "./aeUtils";

declare var PropertyValueType: any;
declare var PropertyType: any;

export type RandomizerMode = "transform" | "effect" | "gradient";

export interface RandomizerResultData {
  mode: RandomizerMode;
  applied: number;
  skipped: number;
  warnings: string[];
  seed: number;
}

export type TransformTarget =
  | "size_scale"
  | "position"
  | "opacity"
  | "rotation"
  | "orientation"
  | "anchor_point";

export type RandomValueMode = "set" | "offset";
export type SizeTargetKind = "scale" | "shape_size" | "both";

export interface AxisRangeOption {
  enabled?: boolean;
  min?: number;
  max?: number;
  delta?: number;
}

export interface RandomTransformOptions {
  target: TransformTarget;
  valueMode?: RandomValueMode;
  min?: number;
  max?: number;
  delta?: number;
  uniform?: boolean;
  sizeTarget?: SizeTargetKind;
  axes?: {
    x?: AxisRangeOption;
    y?: AxisRangeOption;
    z?: AxisRangeOption;
  };
  key?: boolean;
  seed?: number;
}

export interface RandomEffectsOptions {
  valueMode?: RandomValueMode;
  min?: number;
  max?: number;
  delta?: number;
  enable1D?: boolean;
  enable2D?: boolean;
  enable3D?: boolean;
  linkAxes?: boolean;
  crossLayerMatch?: boolean;
  axisOverrides?: {
    useOverrides?: boolean;
    x?: { min?: number; max?: number; delta?: number };
    y?: { min?: number; max?: number; delta?: number };
    z?: { min?: number; max?: number; delta?: number };
  };
  key?: boolean;
  seed?: number;
}

export interface GradientStop {
  pos: number;
  hex: string;
}

export type GradientSamplingMode = "smooth" | "stops_only" | "spread";
export type GradientTarget =
  | "selected_color_props"
  | "shape_layers"
  | "text_layers"
  | "other_layers";
export type ShapeColorScope = "fill" | "stroke" | "both";
export type ShapeColorGranularity = "per_layer" | "per_group";
export type OtherLayerColorMode = "fill_effect" | "solid_source";

export interface RandomGradientOptions {
  stops: GradientStop[];
  samplingMode?: GradientSamplingMode;
  spreadJitter?: number;
  target: GradientTarget;
  shapeScope?: ShapeColorScope;
  shapeGranularity?: ShapeColorGranularity;
  includeDisabledVectors?: boolean;
  textScope?: ShapeColorScope;
  otherLayerMode?: OtherLayerColorMode;
  crossLayerMatch?: boolean;
  key?: boolean;
  seed?: number;
}

interface SeededRng {
  seed: number;
  next: () => number;
}

interface NumericRange {
  min: number;
  max: number;
}

interface PropPathStep {
  matchName: string;
  name: string;
}

interface CrossLayerDescriptor {
  owningLayer: any;
  effectIndex: number | null;
  expectedEffectMatchName: string;
  pathSteps: PropPathStep[];
  canonicalKey: string;
}

interface ParsedGradientStop {
  pos: number;
  rgb: [number, number, number];
}

// AE ExtendScript runs ES3 where Math.imul does not exist.
// Multiply + add stays well below IEEE-754 safe integer precision (9.007e15),
// so unsigned 32-bit truncation via >>> 0 stays exact and deterministic.
function createSeededRng(seedInput?: number): SeededRng {
  var resolvedSeed =
    typeof seedInput === "number" && isFinite(seedInput)
      ? Math.floor(seedInput) >>> 0
      : nowMs() >>> 0 || 123456789;
  var state = resolvedSeed === 0 ? 0x6d2b79f5 : resolvedSeed;

  function next(): number {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  }

  return {
    seed: resolvedSeed,
    next: next,
  };
}

function addUniqueWarning(warnings: string[], msg: string): void {
  for (var i = 0; i < warnings.length; i++) {
    if (warnings[i] === msg) {
      return;
    }
  }
  warnings.push(msg);
}

function containsObjRef(list: any[], target: any): boolean {
  for (var i = 0; i < list.length; i++) {
    if (list[i] === target) {
      return true;
    }
  }
  return false;
}

function containsString(list: string[], target: string): boolean {
  for (var i = 0; i < list.length; i++) {
    if (list[i] === target) {
      return true;
    }
  }
  return false;
}

function isFiniteNum(val: any): boolean {
  return typeof val === "number" && isFinite(val);
}

function toFiniteNum(val: any, fallback: number): number {
  return typeof val === "number" && isFinite(val) ? val : fallback;
}

function clamp01(val: number): number {
  if (val < 0) return 0;
  if (val > 1) return 1;
  return val;
}

function getLayerDisplayName(layer: any): string {
  if (layer && typeof layer.name === "string" && layer.name.length > 0) {
    return layer.name;
  }
  if (layer && typeof layer.index === "number") {
    return "Layer " + String(layer.index);
  }
  return "Layer";
}

// Normalizes a [min, max] interval and swaps reversed bounds with a single warning.
function resolveRange(
  rawMin: any,
  rawMax: any,
  warnings: string[],
): NumericRange {
  var min = toFiniteNum(rawMin, 0);
  var max = toFiniteNum(rawMax, 0);
  if (min > max) {
    addUniqueWarning(
      warnings,
      "Swapped min/max range (" + String(min) + " > " + String(max) + ")",
    );
    var tmp = min;
    min = max;
    max = tmp;
  }
  return { min: min, max: max };
}

function sampleRange(rng: () => number, min: number, max: number): number {
  var v = min + rng() * (max - min);
  if (v < min) v = min;
  if (v > max) v = max;
  return v;
}

function matchesPropertyValueType(prop: any, keyName: string): boolean {
  if (typeof PropertyValueType === "undefined" || !PropertyValueType || !prop) {
    return false;
  }
  var enumVal = PropertyValueType[keyName];
  return typeof enumVal !== "undefined" && prop.propertyValueType === enumVal;
}

function matchesPropertyType(prop: any, keyName: string): boolean {
  if (typeof PropertyType === "undefined" || !PropertyType || !prop) {
    return false;
  }
  var enumVal = PropertyType[keyName];
  return typeof enumVal !== "undefined" && prop.propertyType === enumVal;
}

function isColorProperty(prop: any): boolean {
  if (!prop) {
    return false;
  }
  if (matchesPropertyValueType(prop, "COLOR")) {
    return true;
  }
  var mn = typeof prop.matchName === "string" ? prop.matchName : "";
  return (
    mn === "ADBE Vector Fill Color" ||
    mn === "ADBE Vector Stroke Color" ||
    mn === "ADBE Fill-0002"
  );
}

function isOpacityProperty(prop: any): boolean {
  if (!prop) {
    return false;
  }
  return prop.matchName === "ADBE Opacity" || prop.name === "Opacity";
}

// Clamps scalar or vector values to AE host property limits (and fallback opacity/color bounds).
function clampPropValue(prop: any, value: any): any {
  if (typeof value === "number") {
    var scalar = isFinite(value) ? value : 0;
    try {
      if (prop && prop.hasMin === true) {
        var minV = isArray(prop.minValue) ? prop.minValue[0] : prop.minValue;
        if (typeof minV === "number" && !isNaN(minV) && scalar < minV) {
          scalar = minV;
        }
      }
      if (prop && prop.hasMax === true) {
        var maxV = isArray(prop.maxValue) ? prop.maxValue[0] : prop.maxValue;
        if (typeof maxV === "number" && !isNaN(maxV) && scalar > maxV) {
          scalar = maxV;
        }
      }
    } catch (_boundsErr) {
      // Host properties or mocks may throw when querying bounds.
    }
    if (isOpacityProperty(prop)) {
      if (scalar < 0) scalar = 0;
      if (scalar > 100) scalar = 100;
    }
    return scalar;
  }

  if (isArray(value)) {
    var out: number[] = [];
    for (var i = 0; i < value.length; i++) {
      out.push(toFiniteNum(value[i], 0));
    }
    try {
      if (prop && prop.hasMin === true) {
        var pMin = prop.minValue;
        if (isArray(pMin)) {
          for (var a = 0; a < out.length && a < pMin.length; a++) {
            if (
              typeof pMin[a] === "number" &&
              !isNaN(pMin[a]) &&
              out[a] < pMin[a]
            ) {
              out[a] = pMin[a];
            }
          }
        } else if (typeof pMin === "number" && !isNaN(pMin)) {
          for (var b = 0; b < out.length; b++) {
            if (out[b] < pMin) {
              out[b] = pMin;
            }
          }
        }
      }
      if (prop && prop.hasMax === true) {
        var pMax = prop.maxValue;
        if (isArray(pMax)) {
          for (var c = 0; c < out.length && c < pMax.length; c++) {
            if (
              typeof pMax[c] === "number" &&
              !isNaN(pMax[c]) &&
              out[c] > pMax[c]
            ) {
              out[c] = pMax[c];
            }
          }
        } else if (typeof pMax === "number" && !isNaN(pMax)) {
          for (var d = 0; d < out.length; d++) {
            if (out[d] > pMax) {
              out[d] = pMax;
            }
          }
        }
      }
    } catch (_arrBoundsErr) {
      // Ignore host bounds read errors on partial mocks.
    }
    if (isColorProperty(prop)) {
      for (var ch = 0; ch < out.length; ch++) {
        out[ch] = clamp01(out[ch]);
      }
    }
    return out;
  }

  return value;
}

// Writes either every existing keyframe (1..numKeys) when keyMode is true, or the static/CTI value.
function applyPropMutation(
  prop: any,
  compTime: number,
  keyMode: boolean,
  computeNextValue: (curVal: any, keyIndex: number, numKeys: number) => any,
  warnings: string[],
): boolean {
  if (!prop || prop.canSetValue === false) {
    return false;
  }
  try {
    var numKeys = typeof prop.numKeys === "number" ? prop.numKeys : 0;
    if (keyMode === true && numKeys > 0) {
      for (var k = 1; k <= numKeys; k++) {
        var keyTime =
          typeof prop.keyTime === "function" ? prop.keyTime(k) : compTime;
        var curKeyVal =
          typeof prop.keyValue === "function"
            ? prop.keyValue(k)
            : readPropValue(prop, keyTime);
        var nextKeyVal = clampPropValue(
          prop,
          computeNextValue(curKeyVal, k, numKeys),
        );
        if (typeof prop.setValueAtKey === "function") {
          prop.setValueAtKey(k, nextKeyVal);
        } else if (typeof prop.setValueAtTime === "function") {
          prop.setValueAtTime(keyTime, nextKeyVal);
        } else {
          writePropValue(prop, keyTime, nextKeyVal);
        }
      }
      return true;
    }

    var curVal = readPropValue(prop, compTime);
    var nextVal = clampPropValue(prop, computeNextValue(curVal, 0, 0));
    writePropValue(prop, compTime, nextVal);
    return true;
  } catch (err) {
    var propLabel =
      prop && typeof prop.name === "string" && prop.name.length > 0
        ? prop.name
        : "Property";
    var info = formatError(err);
    addUniqueWarning(warnings, propLabel + ": " + info.message);
    return false;
  }
}

// Samples either an absolute value (valueMode = 'set') or an additive delta (valueMode = 'offset').
function sampleValueOrDelta(
  rng: () => number,
  valueMode: RandomValueMode,
  axisOpt: { min?: number; max?: number; delta?: number } | undefined,
  sharedMin: any,
  sharedMax: any,
  sharedDelta: any,
  warnings: string[],
): number {
  if (valueMode === "offset") {
    if (axisOpt && isFiniteNum(axisOpt.delta)) {
      var axisD = Math.abs(axisOpt.delta as number);
      return sampleRange(rng, -axisD, axisD);
    }
    if (axisOpt && (isFiniteNum(axisOpt.min) || isFiniteNum(axisOpt.max))) {
      var axisRange = resolveRange(
        isFiniteNum(axisOpt.min) ? axisOpt.min : sharedMin,
        isFiniteNum(axisOpt.max) ? axisOpt.max : sharedMax,
        warnings,
      );
      return sampleRange(rng, axisRange.min, axisRange.max);
    }
    if (isFiniteNum(sharedDelta)) {
      var baseD = Math.abs(sharedDelta);
      return sampleRange(rng, -baseD, baseD);
    }
    if (isFiniteNum(sharedMin) || isFiniteNum(sharedMax)) {
      var fallbackRange = resolveRange(sharedMin, sharedMax, warnings);
      return sampleRange(rng, fallbackRange.min, fallbackRange.max);
    }
    return 0;
  }

  var rMin = axisOpt && isFiniteNum(axisOpt.min) ? axisOpt.min : sharedMin;
  var rMax = axisOpt && isFiniteNum(axisOpt.max) ? axisOpt.max : sharedMax;
  var range = resolveRange(rMin, rMax, warnings);
  return sampleRange(rng, range.min, range.max);
}

function computeNextScalar(
  curVal: any,
  defaultCur: number,
  rng: () => number,
  valueMode: RandomValueMode,
  axisOpt: { min?: number; max?: number; delta?: number } | undefined,
  sharedMin: any,
  sharedMax: any,
  sharedDelta: any,
  warnings: string[],
): number {
  var sampled = sampleValueOrDelta(
    rng,
    valueMode,
    axisOpt,
    sharedMin,
    sharedMax,
    sharedDelta,
    warnings,
  );
  if (valueMode === "offset") {
    var base = isFiniteNum(curVal) ? curVal : defaultCur;
    return base + sampled;
  }
  return sampled;
}

function getAxisEnabled(
  axisOpt: AxisRangeOption | undefined,
  defaultEnabled: boolean,
): boolean {
  if (axisOpt && typeof axisOpt.enabled === "boolean") {
    return axisOpt.enabled;
  }
  return defaultEnabled;
}

function readNumElement(arr: any, idx: number, fallback: number): number {
  if (isArray(arr) && arr.length > idx && isFiniteNum(arr[idx])) {
    return arr[idx];
  }
  return fallback;
}

function collectShapeSizePropsRecursive(
  node: any,
  outProps: any[],
  depth: number,
): void {
  if (!node || depth > 16) {
    return;
  }
  var mn = typeof node.matchName === "string" ? node.matchName : "";
  if (mn === "ADBE Vector Rect Size" || mn === "ADBE Vector Ellipse Size") {
    outProps.push(node);
    return;
  }
  if (
    typeof node.numProperties === "number" &&
    typeof node.property === "function"
  ) {
    for (var i = 1; i <= node.numProperties; i++) {
      var child = node.property(i);
      if (child) {
        collectShapeSizePropsRecursive(child, outProps, depth + 1);
      }
    }
  }
}

function mutateSizeScaleOnLayer(
  layer: any,
  compTime: number,
  options: RandomTransformOptions,
  valueMode: RandomValueMode,
  keyMode: boolean,
  sharedMin: number,
  sharedMax: number,
  sharedDelta: any,
  rng: () => number,
  warnings: string[],
): { applied: number; skipped: number } {
  var sizeTarget: SizeTargetKind =
    options.sizeTarget === "shape_size" || options.sizeTarget === "both"
      ? options.sizeTarget
      : "scale";
  var uniform = Boolean(options.uniform === true);
  var axes = options.axes;
  var xOn = getAxisEnabled(axes ? axes.x : undefined, true);
  var yOn = getAxisEnabled(axes ? axes.y : undefined, true);
  var zOn = getAxisEnabled(axes ? axes.z : undefined, true);
  var threeD = isThreeDLayer(layer);
  var layerName = getLayerDisplayName(layer);

  var layerApplied = 0;
  var layerSkipped = 0;

  if (sizeTarget === "scale" || sizeTarget === "both") {
    var transform = getTransformGroup(layer);
    var scaleProp = getProp(transform, "ADBE Scale", "Scale");
    if (!scaleProp) {
      if (sizeTarget === "scale") {
        addUniqueWarning(
          warnings,
          "Missing Scale property on layer: " + layerName,
        );
        layerSkipped++;
      }
    } else if (!uniform && !xOn && !yOn && (!threeD || !zOn)) {
      if (sizeTarget === "scale") {
        addUniqueWarning(
          warnings,
          "No applicable scale axes enabled for layer: " + layerName,
        );
        layerSkipped++;
      }
    } else {
      var scaleOk = applyPropMutation(
        scaleProp,
        compTime,
        keyMode,
        function (curVal) {
          var cx = readNumElement(curVal, 0, 100);
          var cy = readNumElement(curVal, 1, 100);
          var hasZElem =
            isArray(curVal) && curVal.length >= 3 && isFiniteNum(curVal[2]);
          var cz = hasZElem ? curVal[2] : 100;

          if (uniform) {
            var uSample = sampleValueOrDelta(
              rng,
              valueMode,
              undefined,
              sharedMin,
              sharedMax,
              sharedDelta,
              warnings,
            );
            var ux = valueMode === "offset" ? cx + uSample : uSample;
            var uy = valueMode === "offset" ? cy + uSample : uSample;
            var uz = cz;
            if (threeD) {
              uz = valueMode === "offset" ? cz + uSample : uSample;
            }
            return threeD || hasZElem ? [ux, uy, uz] : [ux, uy];
          }

          var nx = xOn
            ? computeNextScalar(
                cx,
                100,
                rng,
                valueMode,
                axes ? axes.x : undefined,
                sharedMin,
                sharedMax,
                sharedDelta,
                warnings,
              )
            : cx;
          var ny = yOn
            ? computeNextScalar(
                cy,
                100,
                rng,
                valueMode,
                axes ? axes.y : undefined,
                sharedMin,
                sharedMax,
                sharedDelta,
                warnings,
              )
            : cy;
          var nz =
            threeD && zOn
              ? computeNextScalar(
                  cz,
                  100,
                  rng,
                  valueMode,
                  axes ? axes.z : undefined,
                  sharedMin,
                  sharedMax,
                  sharedDelta,
                  warnings,
                )
              : cz;
          return threeD || hasZElem ? [nx, ny, nz] : [nx, ny];
        },
        warnings,
      );
      if (scaleOk) {
        layerApplied++;
      } else if (sizeTarget === "scale") {
        layerSkipped++;
      }
    }
  }

  if (sizeTarget === "shape_size" || sizeTarget === "both") {
    var rootVectors =
      typeof layer.property === "function"
        ? layer.property("ADBE Root Vectors Group")
        : null;
    var shapeSizeProps: any[] = [];
    if (rootVectors) {
      collectShapeSizePropsRecursive(rootVectors, shapeSizeProps, 0);
    }

    if (shapeSizeProps.length === 0) {
      if (sizeTarget === "shape_size") {
        addUniqueWarning(
          warnings,
          "No shape size properties found on layer: " + layerName,
        );
        layerSkipped++;
      }
    } else {
      for (var s = 0; s < shapeSizeProps.length; s++) {
        if (!uniform && !xOn && !yOn) {
          layerSkipped++;
          continue;
        }
        var szOk = applyPropMutation(
          shapeSizeProps[s],
          compTime,
          keyMode,
          function (curVal) {
            var cw = readNumElement(curVal, 0, 100);
            var ch = readNumElement(curVal, 1, 100);
            if (uniform) {
              var uSample = sampleValueOrDelta(
                rng,
                valueMode,
                undefined,
                sharedMin,
                sharedMax,
                sharedDelta,
                warnings,
              );
              return valueMode === "offset"
                ? [cw + uSample, ch + uSample]
                : [uSample, uSample];
            }
            var nw = xOn
              ? computeNextScalar(
                  cw,
                  100,
                  rng,
                  valueMode,
                  axes ? axes.x : undefined,
                  sharedMin,
                  sharedMax,
                  sharedDelta,
                  warnings,
                )
              : cw;
            var nh = yOn
              ? computeNextScalar(
                  ch,
                  100,
                  rng,
                  valueMode,
                  axes ? axes.y : undefined,
                  sharedMin,
                  sharedMax,
                  sharedDelta,
                  warnings,
                )
              : ch;
            return [nw, nh];
          },
          warnings,
        );
        if (szOk) {
          layerApplied++;
        } else {
          layerSkipped++;
        }
      }
    }
  }

  if (sizeTarget === "both" && layerApplied === 0 && layerSkipped === 0) {
    addUniqueWarning(
      warnings,
      "No writable scale or shape size targets on layer: " + layerName,
    );
    layerSkipped = 1;
  }

  return { applied: layerApplied, skipped: layerSkipped };
}

function mutatePositionOnLayer(
  layer: any,
  compTime: number,
  options: RandomTransformOptions,
  valueMode: RandomValueMode,
  keyMode: boolean,
  sharedMin: number,
  sharedMax: number,
  sharedDelta: any,
  rng: () => number,
  warnings: string[],
): boolean {
  var layerName = getLayerDisplayName(layer);
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  if (!posProp) {
    addUniqueWarning(
      warnings,
      "Missing Position property on layer: " + layerName,
    );
    return false;
  }

  var axes = options.axes;
  var xOn = getAxisEnabled(axes ? axes.x : undefined, true);
  var yOn = getAxisEnabled(axes ? axes.y : undefined, true);
  var zOn = getAxisEnabled(axes ? axes.z : undefined, false);
  var threeD = isThreeDLayer(layer);
  var effectiveZ = threeD && zOn;

  if (!xOn && !yOn && !effectiveZ) {
    addUniqueWarning(
      warnings,
      "No applicable position axes enabled for layer: " + layerName,
    );
    return false;
  }

  if (posProp.dimensionsSeparated === true) {
    var sepApplied = false;
    if (xOn) {
      var xProp = getSeparatedAxisProp(
        transform,
        posProp,
        "ADBE Position_0",
        "X Position",
      );
      if (
        xProp &&
        applyPropMutation(
          xProp,
          compTime,
          keyMode,
          function (curVal) {
            return computeNextScalar(
              curVal,
              0,
              rng,
              valueMode,
              axes ? axes.x : undefined,
              sharedMin,
              sharedMax,
              sharedDelta,
              warnings,
            );
          },
          warnings,
        )
      ) {
        sepApplied = true;
      }
    }
    if (yOn) {
      var yProp = getSeparatedAxisProp(
        transform,
        posProp,
        "ADBE Position_1",
        "Y Position",
      );
      if (
        yProp &&
        applyPropMutation(
          yProp,
          compTime,
          keyMode,
          function (curVal) {
            return computeNextScalar(
              curVal,
              0,
              rng,
              valueMode,
              axes ? axes.y : undefined,
              sharedMin,
              sharedMax,
              sharedDelta,
              warnings,
            );
          },
          warnings,
        )
      ) {
        sepApplied = true;
      }
    }
    // Never touch ADBE Position_2 when the layer is 2D.
    if (effectiveZ) {
      var zProp = getSeparatedAxisProp(
        transform,
        posProp,
        "ADBE Position_2",
        "Z Position",
      );
      if (
        zProp &&
        applyPropMutation(
          zProp,
          compTime,
          keyMode,
          function (curVal) {
            return computeNextScalar(
              curVal,
              0,
              rng,
              valueMode,
              axes ? axes.z : undefined,
              sharedMin,
              sharedMax,
              sharedDelta,
              warnings,
            );
          },
          warnings,
        )
      ) {
        sepApplied = true;
      }
    }
    if (!sepApplied) {
      addUniqueWarning(
        warnings,
        "Failed to mutate separated position axes on layer: " + layerName,
      );
    }
    return sepApplied;
  }

  return applyPropMutation(
    posProp,
    compTime,
    keyMode,
    function (curVal) {
      var cx = readNumElement(curVal, 0, 0);
      var cy = readNumElement(curVal, 1, 0);
      var hasZ =
        isArray(curVal) && curVal.length >= 3 && isFiniteNum(curVal[2]);
      var cz = hasZ ? curVal[2] : 0;

      var nx = xOn
        ? computeNextScalar(
            cx,
            0,
            rng,
            valueMode,
            axes ? axes.x : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cx;
      var ny = yOn
        ? computeNextScalar(
            cy,
            0,
            rng,
            valueMode,
            axes ? axes.y : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cy;
      var nz = effectiveZ
        ? computeNextScalar(
            cz,
            0,
            rng,
            valueMode,
            axes ? axes.z : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cz;

      return effectiveZ || hasZ ? [nx, ny, nz] : [nx, ny];
    },
    warnings,
  );
}

function mutateOrientationOnLayer(
  layer: any,
  compTime: number,
  options: RandomTransformOptions,
  valueMode: RandomValueMode,
  keyMode: boolean,
  sharedMin: number,
  sharedMax: number,
  sharedDelta: any,
  rng: () => number,
  warnings: string[],
): boolean {
  var layerName = getLayerDisplayName(layer);
  if (!isThreeDLayer(layer)) {
    addUniqueWarning(warnings, "Orientation requires a 3D layer: " + layerName);
    return false;
  }
  var axes = options.axes;
  var xOn = getAxisEnabled(axes ? axes.x : undefined, true);
  var yOn = getAxisEnabled(axes ? axes.y : undefined, true);
  var zOn = getAxisEnabled(axes ? axes.z : undefined, true);
  if (!xOn && !yOn && !zOn) {
    addUniqueWarning(
      warnings,
      "No orientation axes enabled for layer: " + layerName,
    );
    return false;
  }
  var transform = getTransformGroup(layer);
  var oriProp = getProp(transform, "ADBE Orientation", "Orientation");
  if (!oriProp) {
    addUniqueWarning(
      warnings,
      "Missing Orientation property on layer: " + layerName,
    );
    return false;
  }

  return applyPropMutation(
    oriProp,
    compTime,
    keyMode,
    function (curVal) {
      var cx = readNumElement(curVal, 0, 0);
      var cy = readNumElement(curVal, 1, 0);
      var cz = readNumElement(curVal, 2, 0);
      var nx = xOn
        ? computeNextScalar(
            cx,
            0,
            rng,
            valueMode,
            axes ? axes.x : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cx;
      var ny = yOn
        ? computeNextScalar(
            cy,
            0,
            rng,
            valueMode,
            axes ? axes.y : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cy;
      var nz = zOn
        ? computeNextScalar(
            cz,
            0,
            rng,
            valueMode,
            axes ? axes.z : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cz;
      return [nx, ny, nz];
    },
    warnings,
  );
}

function mutateAnchorPointOnLayer(
  layer: any,
  compTime: number,
  options: RandomTransformOptions,
  valueMode: RandomValueMode,
  keyMode: boolean,
  sharedMin: number,
  sharedMax: number,
  sharedDelta: any,
  rng: () => number,
  warnings: string[],
): boolean {
  var layerName = getLayerDisplayName(layer);
  var axes = options.axes;
  var xOn = getAxisEnabled(axes ? axes.x : undefined, true);
  var yOn = getAxisEnabled(axes ? axes.y : undefined, true);
  var zOn = getAxisEnabled(axes ? axes.z : undefined, false);
  var effectiveZ = isThreeDLayer(layer) && zOn;

  if (!xOn && !yOn && !effectiveZ) {
    addUniqueWarning(
      warnings,
      "No applicable anchor point axes enabled for layer: " + layerName,
    );
    return false;
  }

  var transform = getTransformGroup(layer);
  var anchorProp = getProp(transform, "ADBE Anchor Point", "Anchor Point");
  if (!anchorProp) {
    addUniqueWarning(
      warnings,
      "Missing Anchor Point property on layer: " + layerName,
    );
    return false;
  }

  return applyPropMutation(
    anchorProp,
    compTime,
    keyMode,
    function (curVal) {
      var cx = readNumElement(curVal, 0, 0);
      var cy = readNumElement(curVal, 1, 0);
      var hasZ =
        isArray(curVal) && curVal.length >= 3 && isFiniteNum(curVal[2]);
      var cz = hasZ ? curVal[2] : 0;

      var nx = xOn
        ? computeNextScalar(
            cx,
            0,
            rng,
            valueMode,
            axes ? axes.x : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cx;
      var ny = yOn
        ? computeNextScalar(
            cy,
            0,
            rng,
            valueMode,
            axes ? axes.y : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cy;
      var nz = effectiveZ
        ? computeNextScalar(
            cz,
            0,
            rng,
            valueMode,
            axes ? axes.z : undefined,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          )
        : cz;

      return effectiveZ || hasZ ? [nx, ny, nz] : [nx, ny];
    },
    warnings,
  );
}

/**
 * Mode A: Randomizes Transform parameters across selected layers inside a single undo group.
 */
export function applyRandomTransform(options?: RandomTransformOptions): string {
  return withUndoGroup(
    "randomizer_applyTransform",
    "AE Suite: Randomize Transform",
    function (aeApp: any) {
      if (!options || typeof options !== "object") {
        throw new Error("Transform randomizer options are required");
      }
      var target = options.target;
      if (
        target !== "size_scale" &&
        target !== "position" &&
        target !== "opacity" &&
        target !== "rotation" &&
        target !== "orientation" &&
        target !== "anchor_point"
      ) {
        throw new Error("Unsupported transform target: " + String(target));
      }

      var comp = requireActiveComp(aeApp);
      var selected = requireSelectedLayers(comp);
      var compTime = typeof comp.time === "number" ? comp.time : 0;
      var rngObj = createSeededRng(options.seed);
      var valueMode: RandomValueMode =
        options.valueMode === "offset" ? "offset" : "set";
      var keyMode = Boolean(options.key === true);
      var sharedMin = toFiniteNum(options.min, 0);
      var sharedMax = toFiniteNum(options.max, 100);
      var sharedDelta = options.delta;
      var warnings: string[] = [];
      var applied = 0;
      var skipped = 0;

      for (var i = 0; i < selected.length; i++) {
        var layer = selected[i];
        var layerName = getLayerDisplayName(layer);
        if (layer.locked === true) {
          addUniqueWarning(warnings, "Skipped locked layer: " + layerName);
          skipped++;
          continue;
        }

        if (target === "size_scale") {
          var counts = mutateSizeScaleOnLayer(
            layer,
            compTime,
            options,
            valueMode,
            keyMode,
            sharedMin,
            sharedMax,
            sharedDelta,
            rngObj.next,
            warnings,
          );
          applied += counts.applied;
          skipped += counts.skipped;
        } else if (target === "position") {
          if (
            mutatePositionOnLayer(
              layer,
              compTime,
              options,
              valueMode,
              keyMode,
              sharedMin,
              sharedMax,
              sharedDelta,
              rngObj.next,
              warnings,
            )
          ) {
            applied++;
          } else {
            skipped++;
          }
        } else if (target === "opacity") {
          var opTransform = getTransformGroup(layer);
          var opProp = getProp(opTransform, "ADBE Opacity", "Opacity");
          if (!opProp) {
            addUniqueWarning(
              warnings,
              "Missing Opacity property on layer: " + layerName,
            );
            skipped++;
          } else if (
            applyPropMutation(
              opProp,
              compTime,
              keyMode,
              function (curVal) {
                return computeNextScalar(
                  curVal,
                  100,
                  rngObj.next,
                  valueMode,
                  undefined,
                  sharedMin,
                  sharedMax,
                  sharedDelta,
                  warnings,
                );
              },
              warnings,
            )
          ) {
            applied++;
          } else {
            skipped++;
          }
        } else if (target === "rotation") {
          var rotTransform = getTransformGroup(layer);
          var rotProp =
            getProp(rotTransform, "ADBE Rotate Z", "Rotation") ||
            getProp(rotTransform, "Z Rotation");
          if (!rotProp) {
            addUniqueWarning(
              warnings,
              "Missing Rotation property on layer: " + layerName,
            );
            skipped++;
          } else if (
            applyPropMutation(
              rotProp,
              compTime,
              keyMode,
              function (curVal) {
                return computeNextScalar(
                  curVal,
                  0,
                  rngObj.next,
                  valueMode,
                  undefined,
                  sharedMin,
                  sharedMax,
                  sharedDelta,
                  warnings,
                );
              },
              warnings,
            )
          ) {
            applied++;
          } else {
            skipped++;
          }
        } else if (target === "orientation") {
          if (
            mutateOrientationOnLayer(
              layer,
              compTime,
              options,
              valueMode,
              keyMode,
              sharedMin,
              sharedMax,
              sharedDelta,
              rngObj.next,
              warnings,
            )
          ) {
            applied++;
          } else {
            skipped++;
          }
        } else {
          if (
            mutateAnchorPointOnLayer(
              layer,
              compTime,
              options,
              valueMode,
              keyMode,
              sharedMin,
              sharedMax,
              sharedDelta,
              rngObj.next,
              warnings,
            )
          ) {
            applied++;
          } else {
            skipped++;
          }
        }
      }

      var result: RandomizerResultData = {
        mode: "transform",
        applied: applied,
        skipped: skipped,
        warnings: warnings,
        seed: rngObj.seed,
      };
      return result;
    },
  );
}

// Heuristic to distinguish an AE Layer root from PropertyGroup nodes across host and mocks.
function isLayerNode(node: any): boolean {
  if (!node || typeof node !== "object") {
    return false;
  }
  if (
    typeof node.locked === "boolean" ||
    typeof node.threeDLayer === "boolean" ||
    typeof node.inPoint === "number" ||
    typeof node.containingComp !== "undefined"
  ) {
    return true;
  }
  return typeof node.index === "number" && typeof node.matchName !== "string";
}

function getGroupIndexInParent(parentGroup: any, child: any): number | null {
  if (
    child &&
    typeof child.propertyIndex === "number" &&
    child.propertyIndex >= 1
  ) {
    return child.propertyIndex;
  }
  if (
    parentGroup &&
    typeof parentGroup.numProperties === "number" &&
    typeof parentGroup.property === "function"
  ) {
    for (var i = 1; i <= parentGroup.numProperties; i++) {
      if (parentGroup.property(i) === child) {
        return i;
      }
    }
  }
  return null;
}

// Walks propertyGroup(1..propertyDepth) with parentProperty fallback to resolve owning layer + path.
function resolveCrossLayerDescriptor(prop: any): CrossLayerDescriptor | null {
  if (!prop) {
    return null;
  }
  var ancestors: any[] = [];
  var owningLayer: any = null;

  if (
    typeof prop.propertyDepth === "number" &&
    typeof prop.propertyGroup === "function"
  ) {
    for (var d = 1; d <= prop.propertyDepth; d++) {
      var grp = prop.propertyGroup(d);
      if (!grp) {
        break;
      }
      if (isLayerNode(grp)) {
        owningLayer = grp;
        break;
      }
      ancestors.push(grp);
    }
  } else {
    var cur = prop.parentProperty;
    var guard = 0;
    while (cur && guard < 32) {
      if (isLayerNode(cur)) {
        owningLayer = cur;
        break;
      }
      ancestors.push(cur);
      cur = cur.parentProperty;
      guard++;
    }
  }

  if (!owningLayer && prop.containingLayer) {
    owningLayer = prop.containingLayer;
  }

  // Reverse ancestors so index 0 is closest to layer root (e.g. ADBE Effect Parade).
  var topDown: any[] = [];
  for (var i = ancestors.length - 1; i >= 0; i--) {
    topDown.push(ancestors[i]);
  }

  var effectIndex: number | null = null;
  var expectedEffectMatchName = "";
  var pathSteps: PropPathStep[] = [];
  var startIdx = 0;

  if (topDown.length >= 2) {
    var firstMn =
      typeof topDown[0].matchName === "string" ? topDown[0].matchName : "";
    var firstName = typeof topDown[0].name === "string" ? topDown[0].name : "";
    if (firstMn === "ADBE Effect Parade" || firstName === "Effects") {
      var parade = topDown[0];
      var fx = topDown[1];
      effectIndex = getGroupIndexInParent(parade, fx);
      expectedEffectMatchName =
        typeof fx.matchName === "string" ? fx.matchName : "";
      startIdx = 2;
    }
  }

  for (var j = startIdx; j < topDown.length; j++) {
    pathSteps.push({
      matchName:
        typeof topDown[j].matchName === "string" ? topDown[j].matchName : "",
      name: typeof topDown[j].name === "string" ? topDown[j].name : "",
    });
  }
  pathSteps.push({
    matchName: typeof prop.matchName === "string" ? prop.matchName : "",
    name: typeof prop.name === "string" ? prop.name : "",
  });

  var pathParts: string[] = [];
  for (var p = 0; p < pathSteps.length; p++) {
    pathParts.push(pathSteps[p].matchName || pathSteps[p].name);
  }
  var layerKey =
    owningLayer && typeof owningLayer.index === "number"
      ? String(owningLayer.index)
      : "x";
  var fxKey =
    effectIndex !== null
      ? String(effectIndex) + ":" + expectedEffectMatchName
      : "none";
  var canonicalKey = layerKey + "|" + fxKey + "|" + pathParts.join(">");

  return {
    owningLayer: owningLayer,
    effectIndex: effectIndex,
    expectedEffectMatchName: expectedEffectMatchName,
    pathSteps: pathSteps,
    canonicalKey: canonicalKey,
  };
}

function buildLayerCanonicalKey(
  layer: any,
  desc: CrossLayerDescriptor,
): string {
  var layerKey =
    layer && typeof layer.index === "number" ? String(layer.index) : "x";
  var fxKey =
    desc.effectIndex !== null
      ? String(desc.effectIndex) + ":" + desc.expectedEffectMatchName
      : "none";
  var pathParts: string[] = [];
  for (var p = 0; p < desc.pathSteps.length; p++) {
    pathParts.push(desc.pathSteps[p].matchName || desc.pathSteps[p].name);
  }
  return layerKey + "|" + fxKey + "|" + pathParts.join(">");
}

function resolvePropOnTargetLayer(layer: any, desc: CrossLayerDescriptor): any {
  if (!layer || typeof layer.property !== "function") {
    return null;
  }
  var cur: any = layer;
  if (desc.effectIndex !== null) {
    var parade = getProp(layer, "ADBE Effect Parade", "Effects");
    if (!parade || typeof parade.property !== "function") {
      return null;
    }
    var fx = parade.property(desc.effectIndex);
    if (!fx) {
      return null;
    }
    var fxMn = typeof fx.matchName === "string" ? fx.matchName : "";
    if (
      desc.expectedEffectMatchName.length > 0 &&
      fxMn !== desc.expectedEffectMatchName
    ) {
      return null;
    }
    cur = fx;
  }

  for (var i = 0; i < desc.pathSteps.length; i++) {
    var step = desc.pathSteps[i];
    if (!cur) {
      return null;
    }
    var nextNode: any = null;
    if (
      i === 0 &&
      desc.effectIndex === null &&
      step.matchName === "ADBE Transform Group"
    ) {
      nextNode = getTransformGroup(cur);
    }
    if (!nextNode) {
      nextNode = getProp(
        cur,
        step.matchName || step.name,
        step.name || undefined,
      );
    }
    if (!nextNode) {
      return null;
    }
    cur = nextNode;
  }
  return cur;
}

function isNonNumericPropertyValueType(prop: any): boolean {
  var bannedKeys = [
    "NO_VALUE",
    "CUSTOM_VALUE",
    "COLOR",
    "MARKER",
    "TEXT_DOCUMENT",
    "SHAPE",
    "LAYER_INDEX",
    "MASK_INDEX",
  ];
  for (var i = 0; i < bannedKeys.length; i++) {
    if (matchesPropertyValueType(prop, bannedKeys[i])) {
      return true;
    }
  }
  return false;
}

function isLeafProperty(prop: any): boolean {
  if (!prop) {
    return false;
  }
  if (
    typeof PropertyType !== "undefined" &&
    PropertyType &&
    typeof prop.propertyType !== "undefined"
  ) {
    return matchesPropertyType(prop, "PROPERTY");
  }
  return !(typeof prop.numProperties === "number" && prop.numProperties > 0);
}

type EffectPropDimension = "1D" | "2D" | "3D";

function classifyEffectProperty(
  prop: any,
  compTime: number,
  options: RandomEffectsOptions | undefined,
  owningLayer: any,
): EffectPropDimension | null {
  if (!isLeafProperty(prop)) {
    return null;
  }
  if (isNonNumericPropertyValueType(prop)) {
    return null;
  }
  if (prop.canSetValue === false) {
    return null;
  }
  if (owningLayer && owningLayer.locked === true) {
    return null;
  }

  var dim: EffectPropDimension | null = null;
  if (matchesPropertyValueType(prop, "OneD")) {
    dim = "1D";
  } else if (
    matchesPropertyValueType(prop, "TwoD") ||
    matchesPropertyValueType(prop, "TwoD_SPATIAL")
  ) {
    dim = "2D";
  } else if (
    matchesPropertyValueType(prop, "ThreeD") ||
    matchesPropertyValueType(prop, "ThreeD_SPATIAL")
  ) {
    dim = "3D";
  } else {
    // Fallback when PropertyValueType is absent or partial in mocks.
    if (isColorProperty(prop)) {
      return null;
    }
    var val: any;
    try {
      val = readPropValue(prop, compTime);
    } catch (_readErr) {
      return null;
    }
    if (typeof val === "number" && isFinite(val)) {
      dim = "1D";
    } else if (isArray(val)) {
      if (val.length === 2 && isFiniteNum(val[0]) && isFiniteNum(val[1])) {
        dim = "2D";
      } else if (
        val.length === 3 &&
        isFiniteNum(val[0]) &&
        isFiniteNum(val[1]) &&
        isFiniteNum(val[2])
      ) {
        dim = "3D";
      }
    }
  }

  if (!dim) {
    return null;
  }
  if (dim === "1D" && options && options.enable1D === false) {
    return null;
  }
  if (dim === "2D" && options && options.enable2D === false) {
    return null;
  }
  if (dim === "3D" && options && options.enable3D === false) {
    return null;
  }
  return dim;
}

function mutateEffectPropByDim(
  prop: any,
  dim: EffectPropDimension,
  compTime: number,
  options: RandomEffectsOptions | undefined,
  rng: () => number,
  warnings: string[],
): boolean {
  var valueMode: RandomValueMode =
    options && options.valueMode === "offset" ? "offset" : "set";
  var keyMode = Boolean(options && options.key === true);
  var linkAxes = Boolean(options && options.linkAxes === true);
  var sharedMin = toFiniteNum(options ? options.min : undefined, 0);
  var sharedMax = toFiniteNum(options ? options.max : undefined, 100);
  var sharedDelta = options ? options.delta : undefined;

  var overrides =
    options && options.axisOverrides ? options.axisOverrides : undefined;
  var useOverrides = Boolean(overrides && overrides.useOverrides === true);
  var xOpt = useOverrides && overrides ? overrides.x : undefined;
  var yOpt = useOverrides && overrides ? overrides.y : undefined;
  var zOpt = useOverrides && overrides ? overrides.z : undefined;

  return applyPropMutation(
    prop,
    compTime,
    keyMode,
    function (curVal) {
      if (dim === "1D") {
        return computeNextScalar(
          curVal,
          0,
          rng,
          valueMode,
          xOpt,
          sharedMin,
          sharedMax,
          sharedDelta,
          warnings,
        );
      }

      if (dim === "2D") {
        var c2x = readNumElement(curVal, 0, 0);
        var c2y = readNumElement(curVal, 1, 0);
        if (linkAxes) {
          var s2 = sampleValueOrDelta(
            rng,
            valueMode,
            xOpt,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          );
          return valueMode === "offset" ? [c2x + s2, c2y + s2] : [s2, s2];
        }
        return [
          computeNextScalar(
            c2x,
            0,
            rng,
            valueMode,
            xOpt,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          ),
          computeNextScalar(
            c2y,
            0,
            rng,
            valueMode,
            yOpt,
            sharedMin,
            sharedMax,
            sharedDelta,
            warnings,
          ),
        ];
      }

      var c3x = readNumElement(curVal, 0, 0);
      var c3y = readNumElement(curVal, 1, 0);
      var c3z = readNumElement(curVal, 2, 0);
      if (linkAxes) {
        var s3 = sampleValueOrDelta(
          rng,
          valueMode,
          xOpt,
          sharedMin,
          sharedMax,
          sharedDelta,
          warnings,
        );
        return valueMode === "offset"
          ? [c3x + s3, c3y + s3, c3z + s3]
          : [s3, s3, s3];
      }
      return [
        computeNextScalar(
          c3x,
          0,
          rng,
          valueMode,
          xOpt,
          sharedMin,
          sharedMax,
          sharedDelta,
          warnings,
        ),
        computeNextScalar(
          c3y,
          0,
          rng,
          valueMode,
          yOpt,
          sharedMin,
          sharedMax,
          sharedDelta,
          warnings,
        ),
        computeNextScalar(
          c3z,
          0,
          rng,
          valueMode,
          zOpt,
          sharedMin,
          sharedMax,
          sharedDelta,
          warnings,
        ),
      ];
    },
    warnings,
  );
}

/**
 * Mode B: Randomizes selected 1D/2D/3D effect & numeric properties with optional cross-layer matching.
 */
export function applyRandomEffects(options?: RandomEffectsOptions): string {
  return withUndoGroup(
    "randomizer_applyEffects",
    "AE Suite: Randomize Effects",
    function (aeApp: any) {
      var comp = requireActiveComp(aeApp);
      var selProps = comp.selectedProperties;
      if (
        !selProps ||
        typeof selProps.length !== "number" ||
        selProps.length === 0
      ) {
        throw new Error("No properties selected in active composition");
      }

      var compTime = typeof comp.time === "number" ? comp.time : 0;
      var rngObj = createSeededRng(options ? options.seed : undefined);
      var crossLayerMatch = Boolean(
        options && options.crossLayerMatch === true,
      );
      var warnings: string[] = [];
      var applied = 0;
      var skipped = 0;

      var seenProps: any[] = [];
      var seenKeys: string[] = [];
      var matchTemplates: Array<{
        desc: CrossLayerDescriptor;
        dim: EffectPropDimension;
      }> = [];

      for (var i = 0; i < selProps.length; i++) {
        var prop = selProps[i];
        if (!prop || containsObjRef(seenProps, prop)) {
          continue;
        }
        var desc = resolveCrossLayerDescriptor(prop);
        var owningLayer = desc ? desc.owningLayer : null;
        if (owningLayer && owningLayer.locked === true) {
          addUniqueWarning(
            warnings,
            "Skipped locked layer: " + getLayerDisplayName(owningLayer),
          );
          seenProps.push(prop);
          if (desc) {
            seenKeys.push(desc.canonicalKey);
          }
          skipped++;
          continue;
        }

        var dim = classifyEffectProperty(prop, compTime, options, owningLayer);
        if (!dim) {
          seenProps.push(prop);
          if (desc) {
            seenKeys.push(desc.canonicalKey);
          }
          skipped++;
          continue;
        }

        seenProps.push(prop);
        if (desc) {
          seenKeys.push(desc.canonicalKey);
          if (crossLayerMatch) {
            matchTemplates.push({ desc: desc, dim: dim });
          }
        }

        if (
          mutateEffectPropByDim(
            prop,
            dim,
            compTime,
            options,
            rngObj.next,
            warnings,
          )
        ) {
          applied++;
        } else {
          skipped++;
        }
      }

      if (crossLayerMatch && matchTemplates.length > 0 && comp.selectedLayers) {
        var selLayers = comp.selectedLayers;
        for (var l = 0; l < selLayers.length; l++) {
          var targetLayer = selLayers[l];
          if (!targetLayer) {
            continue;
          }
          for (var t = 0; t < matchTemplates.length; t++) {
            var tpl = matchTemplates[t];
            var targetKey = buildLayerCanonicalKey(targetLayer, tpl.desc);
            if (containsString(seenKeys, targetKey)) {
              // Already processed during direct selectedProperties pass; skip silently.
              continue;
            }
            seenKeys.push(targetKey);

            if (targetLayer.locked === true) {
              addUniqueWarning(
                warnings,
                "Skipped locked layer: " + getLayerDisplayName(targetLayer),
              );
              skipped++;
              continue;
            }

            var matchedProp = resolvePropOnTargetLayer(targetLayer, tpl.desc);
            if (!matchedProp || containsObjRef(seenProps, matchedProp)) {
              if (!matchedProp) {
                skipped++;
              }
              continue;
            }
            seenProps.push(matchedProp);

            var matchedDim = classifyEffectProperty(
              matchedProp,
              compTime,
              options,
              targetLayer,
            );
            if (!matchedDim) {
              skipped++;
              continue;
            }

            if (
              mutateEffectPropByDim(
                matchedProp,
                matchedDim,
                compTime,
                options,
                rngObj.next,
                warnings,
              )
            ) {
              applied++;
            } else {
              skipped++;
            }
          }
        }
      }

      var result: RandomizerResultData = {
        mode: "effect",
        applied: applied,
        skipped: skipped,
        warnings: warnings,
        seed: rngObj.seed,
      };
      return result;
    },
  );
}

function parseHexToRgb01(rawHex: any): [number, number, number] | null {
  if (typeof rawHex !== "string") {
    return null;
  }
  var clean = trimStr(rawHex);
  if (clean.charAt(0) === "#") {
    clean = clean.slice(1);
  }
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    clean =
      clean.charAt(0) +
      clean.charAt(0) +
      clean.charAt(1) +
      clean.charAt(1) +
      clean.charAt(2) +
      clean.charAt(2);
  }
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) {
    return null;
  }
  var r = parseInt(clean.slice(0, 2), 16) / 255;
  var g = parseInt(clean.slice(2, 4), 16) / 255;
  var b = parseInt(clean.slice(4, 6), 16) / 255;
  return [r, g, b];
}

function parseAndSortGradientStops(
  stops: GradientStop[],
): ParsedGradientStop[] {
  if (!isArray(stops)) {
    throw new Error("Gradient requires at least 2 valid color stops");
  }
  var parsed: ParsedGradientStop[] = [];
  for (var i = 0; i < stops.length; i++) {
    var st = stops[i];
    if (!st || typeof st !== "object" || !isFiniteNum(st.pos)) {
      continue;
    }
    var rgb = parseHexToRgb01(st.hex);
    if (!rgb) {
      continue;
    }
    parsed.push({
      pos: clamp01(st.pos),
      rgb: rgb,
    });
  }
  if (parsed.length < 2) {
    throw new Error("Gradient requires at least 2 valid color stops");
  }
  parsed.sort(function (a: ParsedGradientStop, b: ParsedGradientStop): number {
    return a.pos - b.pos;
  });
  return parsed;
}

function interpolateStops(
  stops: ParsedGradientStop[],
  t: number,
): [number, number, number] {
  var clampedT = clamp01(t);
  if (clampedT <= stops[0].pos) {
    return [stops[0].rgb[0], stops[0].rgb[1], stops[0].rgb[2]];
  }
  var lastIdx = stops.length - 1;
  if (clampedT >= stops[lastIdx].pos) {
    return [
      stops[lastIdx].rgb[0],
      stops[lastIdx].rgb[1],
      stops[lastIdx].rgb[2],
    ];
  }
  for (var i = 0; i < lastIdx; i++) {
    var s0 = stops[i];
    var s1 = stops[i + 1];
    if (clampedT >= s0.pos && clampedT <= s1.pos) {
      var span = s1.pos - s0.pos;
      var localT = span > 1e-8 ? (clampedT - s0.pos) / span : 0;
      return [
        s0.rgb[0] + (s1.rgb[0] - s0.rgb[0]) * localT,
        s0.rgb[1] + (s1.rgb[1] - s0.rgb[1]) * localT,
        s0.rgb[2] + (s1.rgb[2] - s0.rgb[2]) * localT,
      ];
    }
  }
  return [stops[lastIdx].rgb[0], stops[lastIdx].rgb[1], stops[lastIdx].rgb[2]];
}

function sampleGradientRgb(
  stops: ParsedGradientStop[],
  samplingMode: GradientSamplingMode,
  spreadJitter: number,
  rng: () => number,
  spreadIndex: number,
  spreadTotal: number,
): [number, number, number] {
  if (samplingMode === "stops_only") {
    var idx = Math.floor(rng() * stops.length);
    if (idx < 0) idx = 0;
    if (idx >= stops.length) idx = stops.length - 1;
    var stopRgb = stops[idx].rgb;
    return [stopRgb[0], stopRgb[1], stopRgb[2]];
  }

  var t: number;
  if (samplingMode === "spread") {
    var baseT = spreadTotal > 1 ? spreadIndex / (spreadTotal - 1) : 0.5;
    if (spreadJitter > 0) {
      t = clamp01(baseT + (rng() * 2 - 1) * spreadJitter);
    } else {
      t = baseT;
    }
  } else {
    t = rng();
  }
  return interpolateStops(stops, t);
}

function buildRgbaPreservingAlpha(
  curVal: any,
  rgb: [number, number, number],
): [number, number, number, number] {
  var alpha = 1;
  if (isArray(curVal) && curVal.length >= 4 && isFiniteNum(curVal[3])) {
    alpha = clamp01(curVal[3]);
  }
  return [rgb[0], rgb[1], rgb[2], alpha];
}

function isQualifyingColorProp(
  prop: any,
  compTime: number,
  owningLayer: any,
): boolean {
  if (!isLeafProperty(prop)) {
    return false;
  }
  if (prop.canSetValue === false) {
    return false;
  }
  if (owningLayer && owningLayer.locked === true) {
    return false;
  }
  if (typeof PropertyValueType !== "undefined" && PropertyValueType) {
    return matchesPropertyValueType(prop, "COLOR");
  }
  if (isColorProperty(prop)) {
    return true;
  }
  try {
    var val = readPropValue(prop, compTime);
    return isArray(val) && (val.length === 3 || val.length === 4);
  } catch (_err) {
    return false;
  }
}

function applyGradientToColorPropsTarget(
  comp: any,
  compTime: number,
  options: RandomGradientOptions,
  stops: ParsedGradientStop[],
  samplingMode: GradientSamplingMode,
  spreadJitter: number,
  keyMode: boolean,
  rng: () => number,
  warnings: string[],
): { applied: number; skipped: number } {
  var selProps = comp.selectedProperties;
  if (
    !selProps ||
    typeof selProps.length !== "number" ||
    selProps.length === 0
  ) {
    throw new Error("No properties selected in active composition");
  }

  var crossLayerMatch = Boolean(options.crossLayerMatch === true);
  var seenProps: any[] = [];
  var seenKeys: string[] = [];
  var templates: CrossLayerDescriptor[] = [];
  var targets: any[] = [];
  var skipped = 0;

  for (var i = 0; i < selProps.length; i++) {
    var prop = selProps[i];
    if (!prop || containsObjRef(seenProps, prop)) {
      continue;
    }
    var desc = resolveCrossLayerDescriptor(prop);
    var owningLayer = desc ? desc.owningLayer : null;
    if (owningLayer && owningLayer.locked === true) {
      addUniqueWarning(
        warnings,
        "Skipped locked layer: " + getLayerDisplayName(owningLayer),
      );
      seenProps.push(prop);
      if (desc) seenKeys.push(desc.canonicalKey);
      skipped++;
      continue;
    }
    if (!isQualifyingColorProp(prop, compTime, owningLayer)) {
      seenProps.push(prop);
      if (desc) seenKeys.push(desc.canonicalKey);
      skipped++;
      continue;
    }
    seenProps.push(prop);
    if (desc) {
      seenKeys.push(desc.canonicalKey);
      if (crossLayerMatch) {
        templates.push(desc);
      }
    }
    targets.push(prop);
  }

  if (crossLayerMatch && templates.length > 0 && comp.selectedLayers) {
    var selLayers = comp.selectedLayers;
    for (var l = 0; l < selLayers.length; l++) {
      var targetLayer = selLayers[l];
      if (!targetLayer) {
        continue;
      }
      for (var t = 0; t < templates.length; t++) {
        var tpl = templates[t];
        var targetKey = buildLayerCanonicalKey(targetLayer, tpl);
        if (containsString(seenKeys, targetKey)) {
          continue;
        }
        seenKeys.push(targetKey);

        if (targetLayer.locked === true) {
          addUniqueWarning(
            warnings,
            "Skipped locked layer: " + getLayerDisplayName(targetLayer),
          );
          skipped++;
          continue;
        }
        var matchedProp = resolvePropOnTargetLayer(targetLayer, tpl);
        if (!matchedProp) {
          skipped++;
          continue;
        }
        if (containsObjRef(seenProps, matchedProp)) {
          continue;
        }
        seenProps.push(matchedProp);
        if (!isQualifyingColorProp(matchedProp, compTime, targetLayer)) {
          skipped++;
          continue;
        }
        targets.push(matchedProp);
      }
    }
  }

  var applied = 0;
  var total = targets.length;
  for (var k = 0; k < total; k++) {
    var idx = k;
    var ok = applyPropMutation(
      targets[idx],
      compTime,
      keyMode,
      function (curVal) {
        var rgb = sampleGradientRgb(
          stops,
          samplingMode,
          spreadJitter,
          rng,
          idx,
          total,
        );
        return buildRgbaPreservingAlpha(curVal, rgb);
      },
      warnings,
    );
    if (ok) {
      applied++;
    } else {
      skipped++;
    }
  }

  return { applied: applied, skipped: skipped };
}

function collectShapeVectorColorsRecursive(
  node: any,
  shapeScope: ShapeColorScope,
  includeDisabled: boolean,
  outProps: any[],
  depth: number,
): void {
  if (!node || depth > 16) {
    return;
  }
  if (!includeDisabled && node.enabled === false) {
    return;
  }
  var mn = typeof node.matchName === "string" ? node.matchName : "";
  if (mn === "ADBE Vector Fill Color") {
    if (
      (shapeScope === "fill" || shapeScope === "both") &&
      node.canSetValue !== false
    ) {
      outProps.push(node);
    }
    return;
  }
  if (mn === "ADBE Vector Stroke Color") {
    if (
      (shapeScope === "stroke" || shapeScope === "both") &&
      node.canSetValue !== false
    ) {
      outProps.push(node);
    }
    return;
  }
  if (
    typeof node.numProperties === "number" &&
    typeof node.property === "function"
  ) {
    for (var i = 1; i <= node.numProperties; i++) {
      var child = node.property(i);
      if (child) {
        collectShapeVectorColorsRecursive(
          child,
          shapeScope,
          includeDisabled,
          outProps,
          depth + 1,
        );
      }
    }
  }
}

function applyGradientToShapeLayersTarget(
  comp: any,
  compTime: number,
  options: RandomGradientOptions,
  stops: ParsedGradientStop[],
  samplingMode: GradientSamplingMode,
  spreadJitter: number,
  keyMode: boolean,
  rng: () => number,
  warnings: string[],
): { applied: number; skipped: number } {
  var selected = requireSelectedLayers(comp);
  var shapeScope: ShapeColorScope =
    options.shapeScope === "fill" || options.shapeScope === "stroke"
      ? options.shapeScope
      : "both";
  var granularity: ShapeColorGranularity =
    options.shapeGranularity === "per_layer" ? "per_layer" : "per_group";
  var includeDisabled = Boolean(options.includeDisabledVectors === true);

  var applied = 0;
  var skipped = 0;

  if (granularity === "per_layer") {
    var layerUnits: Array<{ layer: any; props: any[] }> = [];
    for (var i = 0; i < selected.length; i++) {
      var layer = selected[i];
      var layerName = getLayerDisplayName(layer);
      if (layer.locked === true) {
        addUniqueWarning(warnings, "Skipped locked layer: " + layerName);
        skipped++;
        continue;
      }
      var rootVectors =
        typeof layer.property === "function"
          ? layer.property("ADBE Root Vectors Group")
          : null;
      if (!rootVectors) {
        addUniqueWarning(warnings, "Skipped non-shape layer: " + layerName);
        skipped++;
        continue;
      }
      var layerColorProps: any[] = [];
      collectShapeVectorColorsRecursive(
        rootVectors,
        shapeScope,
        includeDisabled,
        layerColorProps,
        0,
      );
      if (layerColorProps.length === 0) {
        addUniqueWarning(
          warnings,
          "No enabled Fill/Stroke color properties on shape layer: " +
            layerName,
        );
        skipped++;
        continue;
      }
      layerUnits.push({ layer: layer, props: layerColorProps });
    }

    var totalLayers = layerUnits.length;
    for (var u = 0; u < totalLayers; u++) {
      var unit = layerUnits[u];
      var unitRgb = sampleGradientRgb(
        stops,
        samplingMode,
        spreadJitter,
        rng,
        u,
        totalLayers,
      );
      var anyPropWritten = false;
      for (var p = 0; p < unit.props.length; p++) {
        var wrote = applyPropMutation(
          unit.props[p],
          compTime,
          keyMode,
          function (curVal) {
            return buildRgbaPreservingAlpha(curVal, unitRgb);
          },
          warnings,
        );
        if (wrote) {
          anyPropWritten = true;
        }
      }
      if (anyPropWritten) {
        applied++;
      } else {
        skipped++;
      }
    }
    return { applied: applied, skipped: skipped };
  }

  var groupProps: any[] = [];
  for (var j = 0; j < selected.length; j++) {
    var sLayer = selected[j];
    var sLayerName = getLayerDisplayName(sLayer);
    if (sLayer.locked === true) {
      addUniqueWarning(warnings, "Skipped locked layer: " + sLayerName);
      skipped++;
      continue;
    }
    var sRootVectors =
      typeof sLayer.property === "function"
        ? sLayer.property("ADBE Root Vectors Group")
        : null;
    if (!sRootVectors) {
      addUniqueWarning(warnings, "Skipped non-shape layer: " + sLayerName);
      skipped++;
      continue;
    }
    var foundProps: any[] = [];
    collectShapeVectorColorsRecursive(
      sRootVectors,
      shapeScope,
      includeDisabled,
      foundProps,
      0,
    );
    if (foundProps.length === 0) {
      addUniqueWarning(
        warnings,
        "No enabled Fill/Stroke color properties on shape layer: " + sLayerName,
      );
      skipped++;
      continue;
    }
    for (var f = 0; f < foundProps.length; f++) {
      groupProps.push(foundProps[f]);
    }
  }

  var totalGroups = groupProps.length;
  for (var g = 0; g < totalGroups; g++) {
    var grpIdx = g;
    var ok = applyPropMutation(
      groupProps[grpIdx],
      compTime,
      keyMode,
      function (curVal) {
        var rgb = sampleGradientRgb(
          stops,
          samplingMode,
          spreadJitter,
          rng,
          grpIdx,
          totalGroups,
        );
        return buildRgbaPreservingAlpha(curVal, rgb);
      },
      warnings,
    );
    if (ok) {
      applied++;
    } else {
      skipped++;
    }
  }

  return { applied: applied, skipped: skipped };
}

function resolveTextDocProp(layer: any): any {
  if (!layer || typeof layer.property !== "function") {
    return null;
  }
  var textProps = getProp(layer, "ADBE Text Properties", "Text");
  var docProp = getProp(textProps, "ADBE Text Document", "Source Text");
  if (!docProp) {
    docProp = getProp(layer, "ADBE Text Document", "Source Text");
  }
  return docProp;
}

function textDocHasRequestedChannel(
  textDoc: any,
  textScope: ShapeColorScope,
): { fill: boolean; stroke: boolean } {
  if (!textDoc || typeof textDoc !== "object") {
    return { fill: false, stroke: false };
  }
  var canFill = false;
  var canStroke = false;
  try {
    canFill =
      (textScope === "fill" || textScope === "both") &&
      textDoc.applyFill === true;
    canStroke =
      (textScope === "stroke" || textScope === "both") &&
      textDoc.applyStroke === true;
  } catch (_chanErr) {
    return { fill: false, stroke: false };
  }
  return { fill: canFill, stroke: canStroke };
}

function applyGradientToTextLayersTarget(
  comp: any,
  compTime: number,
  options: RandomGradientOptions,
  stops: ParsedGradientStop[],
  samplingMode: GradientSamplingMode,
  spreadJitter: number,
  keyMode: boolean,
  rng: () => number,
  warnings: string[],
): { applied: number; skipped: number } {
  var selected = requireSelectedLayers(comp);
  var textScope: ShapeColorScope =
    options.textScope === "fill" || options.textScope === "stroke"
      ? options.textScope
      : "both";

  var textTargets: Array<{ layer: any; prop: any }> = [];
  var skipped = 0;

  for (var i = 0; i < selected.length; i++) {
    var layer = selected[i];
    var layerName = getLayerDisplayName(layer);
    if (layer.locked === true) {
      addUniqueWarning(warnings, "Skipped locked layer: " + layerName);
      skipped++;
      continue;
    }
    var textDocProp = resolveTextDocProp(layer);
    if (!textDocProp || textDocProp.canSetValue === false) {
      addUniqueWarning(warnings, "Skipped non-text layer: " + layerName);
      skipped++;
      continue;
    }

    // Pre-check channel enablement so spread N matches actual writable text layers.
    var hasEnabledChannel = false;
    try {
      var numKeys =
        typeof textDocProp.numKeys === "number" ? textDocProp.numKeys : 0;
      if (keyMode === true && numKeys > 0) {
        for (var k = 1; k <= numKeys; k++) {
          var kt =
            typeof textDocProp.keyTime === "function"
              ? textDocProp.keyTime(k)
              : compTime;
          var kd =
            typeof textDocProp.keyValue === "function"
              ? textDocProp.keyValue(k)
              : readPropValue(textDocProp, kt);
          var chK = textDocHasRequestedChannel(kd, textScope);
          if (chK.fill || chK.stroke) {
            hasEnabledChannel = true;
            break;
          }
        }
      } else {
        var curDoc = readPropValue(textDocProp, compTime);
        var ch = textDocHasRequestedChannel(curDoc, textScope);
        hasEnabledChannel = ch.fill || ch.stroke;
      }
    } catch (err) {
      addUniqueWarning(warnings, layerName + ": " + formatError(err).message);
      skipped++;
      continue;
    }

    if (!hasEnabledChannel) {
      addUniqueWarning(
        warnings,
        "Skipped text layer without enabled requested fill/stroke channel: " +
          layerName,
      );
      skipped++;
      continue;
    }

    textTargets.push({ layer: layer, prop: textDocProp });
  }

  var applied = 0;
  var total = textTargets.length;
  for (var t = 0; t < total; t++) {
    var target = textTargets[t];
    var targetIdx = t;
    var ok = applyPropMutation(
      target.prop,
      compTime,
      keyMode,
      function (curDoc) {
        var channels = textDocHasRequestedChannel(curDoc, textScope);
        if (!channels.fill && !channels.stroke) {
          return curDoc;
        }
        var rgb = sampleGradientRgb(
          stops,
          samplingMode,
          spreadJitter,
          rng,
          targetIdx,
          total,
        );
        if (channels.fill) {
          curDoc.fillColor = [rgb[0], rgb[1], rgb[2]];
        }
        if (channels.stroke) {
          curDoc.strokeColor = [rgb[0], rgb[1], rgb[2]];
        }
        return curDoc;
      },
      warnings,
    );
    if (ok) {
      applied++;
    } else {
      skipped++;
    }
  }

  return { applied: applied, skipped: skipped };
}

function findExistingFillEffect(parade: any): any {
  if (!parade) {
    return null;
  }
  if (
    typeof parade.numProperties === "number" &&
    typeof parade.property === "function"
  ) {
    for (var i = 1; i <= parade.numProperties; i++) {
      var fx = parade.property(i);
      if (fx && fx.matchName === "ADBE Fill") {
        return fx;
      }
    }
  }
  if (typeof parade.property === "function") {
    return parade.property("ADBE Fill") || parade.property("Fill") || null;
  }
  return null;
}

function isSolidSourceShared(comp: any, src: any): boolean {
  if (!src) {
    return false;
  }
  if (
    src.usedIn &&
    typeof src.usedIn.length === "number" &&
    src.usedIn.length > 1
  ) {
    return true;
  }
  if (
    comp &&
    typeof comp.numLayers === "number" &&
    typeof comp.layer === "function"
  ) {
    var count = 0;
    for (var i = 1; i <= comp.numLayers; i++) {
      var layer = comp.layer(i);
      if (layer && layer.source === src) {
        count++;
        if (count > 1) {
          return true;
        }
      }
    }
  }
  return false;
}

function applyGradientToOtherLayersTarget(
  comp: any,
  compTime: number,
  options: RandomGradientOptions,
  stops: ParsedGradientStop[],
  samplingMode: GradientSamplingMode,
  spreadJitter: number,
  keyMode: boolean,
  rng: () => number,
  warnings: string[],
): { applied: number; skipped: number } {
  var selected = requireSelectedLayers(comp);
  var otherMode: OtherLayerColorMode =
    options.otherLayerMode === "solid_source" ? "solid_source" : "fill_effect";
  var applied = 0;
  var skipped = 0;

  if (otherMode === "fill_effect") {
    var fillTargets: Array<{ layer: any; parade: any; existingFx: any }> = [];
    for (var i = 0; i < selected.length; i++) {
      var layer = selected[i];
      var layerName = getLayerDisplayName(layer);
      if (layer.locked === true) {
        addUniqueWarning(warnings, "Skipped locked layer: " + layerName);
        skipped++;
        continue;
      }
      var parade =
        typeof layer.property === "function"
          ? layer.property("ADBE Effect Parade")
          : null;
      if (!parade) {
        addUniqueWarning(warnings, "Layer has no Effects Parade: " + layerName);
        skipped++;
        continue;
      }
      var existingFx = findExistingFillEffect(parade);
      if (!existingFx) {
        if (
          typeof parade.addProperty !== "function" ||
          (typeof parade.canAddProperty === "function" &&
            !parade.canAddProperty("ADBE Fill"))
        ) {
          addUniqueWarning(
            warnings,
            "Cannot add Fill effect on layer: " + layerName,
          );
          skipped++;
          continue;
        }
      }
      fillTargets.push({
        layer: layer,
        parade: parade,
        existingFx: existingFx,
      });
    }

    var totalFill = fillTargets.length;
    for (var f = 0; f < totalFill; f++) {
      var ft = fillTargets[f];
      var fillIdx = f;
      var fx = ft.existingFx;
      if (!fx) {
        try {
          fx = ft.parade.addProperty("ADBE Fill");
        } catch (addErr) {
          addUniqueWarning(
            warnings,
            getLayerDisplayName(ft.layer) + ": " + formatError(addErr).message,
          );
          skipped++;
          continue;
        }
      }
      var colorProp = getProp(fx, "ADBE Fill-0002", "Color");
      if (!colorProp) {
        addUniqueWarning(
          warnings,
          "Missing Fill Color property on layer: " +
            getLayerDisplayName(ft.layer),
        );
        skipped++;
        continue;
      }
      var ok = applyPropMutation(
        colorProp,
        compTime,
        keyMode,
        function (curVal) {
          var rgb = sampleGradientRgb(
            stops,
            samplingMode,
            spreadJitter,
            rng,
            fillIdx,
            totalFill,
          );
          return buildRgbaPreservingAlpha(curVal, rgb);
        },
        warnings,
      );
      if (ok) {
        applied++;
      } else {
        skipped++;
      }
    }
    return { applied: applied, skipped: skipped };
  }

  // solid_source mode: deduplicate shared FootageItem sources within this run and warn once.
  var seenSources: any[] = [];
  var warnedSources: any[] = [];
  var solidTargets: Array<{ layer: any; source: any }> = [];

  for (var s = 0; s < selected.length; s++) {
    var sLayer = selected[s];
    var sName = getLayerDisplayName(sLayer);
    if (sLayer.locked === true) {
      addUniqueWarning(warnings, "Skipped locked layer: " + sName);
      skipped++;
      continue;
    }
    var src = sLayer.source;
    if (
      !src ||
      !src.mainSource ||
      typeof src.mainSource.color === "undefined"
    ) {
      addUniqueWarning(
        warnings,
        "Layer has no modifiable Solid source: " + sName,
      );
      skipped++;
      continue;
    }
    var srcName =
      typeof src.name === "string" && src.name.length > 0 ? src.name : "Solid";
    if (isSolidSourceShared(comp, src) && !containsObjRef(warnedSources, src)) {
      warnedSources.push(src);
      warnings.push(
        'Solid source "' +
          srcName +
          '" is shared across multiple layers or comps; modifying it updates all instances',
      );
    }
    if (containsObjRef(seenSources, src)) {
      skipped++;
      continue;
    }
    seenSources.push(src);
    solidTargets.push({ layer: sLayer, source: src });
  }

  var totalSolids = solidTargets.length;
  for (var k = 0; k < totalSolids; k++) {
    var st = solidTargets[k];
    var rgb = sampleGradientRgb(
      stops,
      samplingMode,
      spreadJitter,
      rng,
      k,
      totalSolids,
    );
    try {
      st.source.mainSource.color = [rgb[0], rgb[1], rgb[2]];
      applied++;
    } catch (solidErr) {
      addUniqueWarning(
        warnings,
        getLayerDisplayName(st.layer) + ": " + formatError(solidErr).message,
      );
      skipped++;
    }
  }

  return { applied: applied, skipped: skipped };
}

/**
 * Mode C: Applies gradient-sampled colors across selected color properties, shape layers,
 * text layers, or other layers (Fill effect or Solid source) inside a single undo group.
 */
export function applyRandomGradient(options: RandomGradientOptions): string {
  return withUndoGroup(
    "randomizer_applyGradient",
    "AE Suite: Randomize Gradient",
    function (aeApp: any) {
      if (!options || typeof options !== "object") {
        throw new Error("Gradient randomizer options are required");
      }
      var target = options.target;
      if (
        target !== "selected_color_props" &&
        target !== "shape_layers" &&
        target !== "text_layers" &&
        target !== "other_layers"
      ) {
        throw new Error("Unsupported gradient target: " + String(target));
      }

      var comp = requireActiveComp(aeApp);
      var parsedStops = parseAndSortGradientStops(options.stops);
      var compTime = typeof comp.time === "number" ? comp.time : 0;
      var rngObj = createSeededRng(options.seed);
      var samplingMode: GradientSamplingMode =
        options.samplingMode === "stops_only" ||
        options.samplingMode === "spread"
          ? options.samplingMode
          : "smooth";
      var rawJitter = toFiniteNum(options.spreadJitter, 0);
      var spreadJitter = rawJitter;
      if (spreadJitter < 0) {
        spreadJitter = 0;
      } else if (spreadJitter > 0.5) {
        spreadJitter = 0.5;
      }
      var keyMode = Boolean(options.key === true);
      var warnings: string[] = [];

      var counts: { applied: number; skipped: number };
      if (target === "selected_color_props") {
        counts = applyGradientToColorPropsTarget(
          comp,
          compTime,
          options,
          parsedStops,
          samplingMode,
          spreadJitter,
          keyMode,
          rngObj.next,
          warnings,
        );
      } else if (target === "shape_layers") {
        counts = applyGradientToShapeLayersTarget(
          comp,
          compTime,
          options,
          parsedStops,
          samplingMode,
          spreadJitter,
          keyMode,
          rngObj.next,
          warnings,
        );
      } else if (target === "text_layers") {
        counts = applyGradientToTextLayersTarget(
          comp,
          compTime,
          options,
          parsedStops,
          samplingMode,
          spreadJitter,
          keyMode,
          rngObj.next,
          warnings,
        );
      } else {
        counts = applyGradientToOtherLayersTarget(
          comp,
          compTime,
          options,
          parsedStops,
          samplingMode,
          spreadJitter,
          keyMode,
          rngObj.next,
          warnings,
        );
      }

      var result: RandomizerResultData = {
        mode: "gradient",
        applied: counts.applied,
        skipped: counts.skipped,
        warnings: warnings,
        seed: rngObj.seed,
      };
      return result;
    },
  );
}
