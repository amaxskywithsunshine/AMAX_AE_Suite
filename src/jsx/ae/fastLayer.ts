/* ExtendScript ES3-safe Fast Layer & AE MCP v2 Operations for Adobe After Effects (2024-2026+) */

import {
  type AnchorGridPosition,
  type EvalErrorInfo,
  type EvalResult,
  type LayerBounds,
  type WorldBounds,
  findCompByName,
  formatError,
  getActiveComp,
  getAeApp,
  getLayerBounds,
  getLayerType,
  getLayerVisualWorldBounds,
  getLayerWorldZ,
  getProp,
  getSelectedLayers,
  getSeparatedAxisProp,
  getTransformGroup,
  isArray,
  isCompItem,
  isDimensionsSeparated,
  isThreeDLayer,
  makeResult,
  nowMs,
  offsetLayerPosition,
  offsetLayerPositionAllKeys,
  offsetLayerZ,
  padTwoDigits,
  readAnchorPoint,
  readLayerRotationZ,
  readLayerScale,
  requireActiveComp,
  requireSelectedLayers,
  resolveAnchorFactors,
  setLayerPositionXY,
  trimStr,
  withUndoGroup,
  writePropValue
} from './aeUtils';

declare var $: any;
declare var File: any;
declare var Folder: any;
declare var PropertyValueType: any;
declare var PropertyType: any;

export type { AnchorGridPosition, EvalErrorInfo, EvalResult, LayerBounds, WorldBounds };

export type AlignGridMode = 'comp' | 'selection' | 'target';

export type AlignZPosition = 'front' | 'mid' | 'back';

export type CtiStepUnit = 'frame' | 'ten_frames' | 'second';

export type CtiJumpKind = 'comp_start' | 'comp_end' | 'prev_in' | 'next_in';

export interface MoveAnchorOptions {
  key?: boolean;
  nullMode?: boolean;
  forEachLayer?: boolean;
}

export interface AlignLayersOptions {
  targetLayerIndex?: number;
  key?: boolean;
  nullMode?: boolean;
  forEachLayer?: boolean;
}

export interface AlignZOptions {
  targetLayerIndex?: number;
  zSpread?: number;
  key?: boolean;
  nullMode?: boolean;
  forEachLayer?: boolean;
}

export interface AlignLayersData {
  mode: AlignGridMode;
  position: AnchorGridPosition;
  alignedCount: number;
  refBounds: LayerBounds;
  nullCreatedCount?: number;
}

export interface AlignZData {
  mode: AlignGridMode;
  zAlign: AlignZPosition;
  alignedCount: number;
  targetZ: number;
  zSpread: number;
  nullCreatedCount?: number;
}

export interface CtiNavData {
  time: number;
  previousTime: number;
  duration: number;
  frameRate: number;
}

export interface ProjectLayerNode {
  index: number;
  name: string;
  type: string;
  selected?: boolean;
  inPoint: number;
  outPoint: number;
  enabled: boolean;
  parentIndex: number | null;
  dimensionsSeparated: boolean;
}

export interface ProjectCompNode {
  name: string;
  width: number;
  height: number;
  duration: number;
  frameRate: number;
  layers: ProjectLayerNode[];
}

export interface ProjectTreePayload {
  aeVersion: string | null;
  bitDepth: number | null;
  activeComp: string | null;
  comps: ProjectCompNode[];
}

export interface SmartCenterNullOptions {
  name?: string;
  parentSelected?: boolean;
}

export interface SelectLayersOptions {
  compName?: string;
  layerIndices?: number[];
  layerNames?: string[];
  deselectOthers?: boolean;
}

export interface SelectLayersPayload {
  compName: string;
  selectedCount: number;
  selectedIndices: number[];
  selectedNames: string[];
}

export interface InspectLayerOptions {
  compName?: string;
  layerIndex?: number;
  layerName?: string;
}

export interface InspectedKeyframe {
  time: number;
  value: unknown;
}

export interface InspectedProperty {
  name: string;
  matchName: string;
  value: unknown;
  numKeys: number;
  keyframes: InspectedKeyframe[];
  expression: string;
  expressionEnabled: boolean;
  expressionError: string;
}

export interface InspectedEffectProperty {
  name: string;
  matchName: string;
  value: unknown;
  numKeys: number;
  expression: string;
  expressionError: string;
}

export interface InspectedEffect {
  index: number;
  name: string;
  matchName: string;
  enabled: boolean;
  properties: InspectedEffectProperty[];
}

export interface InspectedExpressionSummary {
  propertyPath: string;
  expression: string;
  expressionEnabled: boolean;
  expressionError: string;
}

export interface LayerInspectPayload {
  compName: string;
  index: number;
  name: string;
  type: string;
  selected: boolean;
  enabled: boolean;
  solo: boolean;
  locked: boolean;
  shy: boolean;
  threeDLayer: boolean;
  inPoint: number;
  outPoint: number;
  startTime: number;
  parentIndex: number | null;
  dimensionsSeparated: boolean;
  bounds: LayerBounds;
  transform: Record<string, InspectedProperty>;
  effects: InspectedEffect[];
  expressions: InspectedExpressionSummary[];
}

export interface EvalJsxPayload {
  result: unknown;
}

export interface CaptureFrameOptions {
  compName?: string;
  time?: number;
  outputPath?: string;
}

export interface CaptureFramePayload {
  compName: string;
  time: number;
  width: number;
  height: number;
  filePath: string;
}

export interface ExpressionErrorInfo {
  comp: string;
  layerIndex: number;
  layerName: string;
  propertyPath: string;
  expressionError: string;
  expression: string;
}

export interface ExpressionScanPayload {
  compName: string | null;
  scannedLayers: number;
  errors: ExpressionErrorInfo[];
}

var MAX_INSPECT_KEYFRAMES = 100;
var MAX_PROP_WALK_DEPTH = 12;

function resolveTargetComp(aeApp: any, compName?: string): any {
  if (typeof compName === 'string' && trimStr(compName).length > 0) {
    var targetName = trimStr(compName);
    var found = findCompByName(aeApp, targetName);
    if (!found) {
      throw new Error('Composition not found: ' + targetName);
    }
    return found;
  }
  return requireActiveComp(aeApp);
}

function buildCompNode(comp: any): ProjectCompNode {
  var layers: ProjectLayerNode[] = [];
  var count = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
  for (var i = 1; i <= count; i++) {
    var layer = typeof comp.layer === 'function' ? comp.layer(i) : null;
    if (!layer) {
      continue;
    }
    var parentIdx: number | null = null;
    if (layer.parent && typeof layer.parent.index === 'number') {
      parentIdx = layer.parent.index;
    }
    layers.push({
      index: typeof layer.index === 'number' ? layer.index : i,
      name: typeof layer.name === 'string' ? layer.name : 'Layer ' + String(i),
      type: getLayerType(layer),
      selected: Boolean(layer.selected),
      inPoint: typeof layer.inPoint === 'number' ? layer.inPoint : 0,
      outPoint: typeof layer.outPoint === 'number' ? layer.outPoint : 0,
      enabled: typeof layer.enabled === 'boolean' ? layer.enabled : true,
      parentIndex: parentIdx,
      dimensionsSeparated: isDimensionsSeparated(layer)
    });
  }
  return {
    name: typeof comp.name === 'string' ? comp.name : 'Comp',
    width: typeof comp.width === 'number' ? comp.width : 0,
    height: typeof comp.height === 'number' ? comp.height : 0,
    duration: typeof comp.duration === 'number' ? comp.duration : 0,
    frameRate: typeof comp.frameRate === 'number' ? comp.frameRate : 0,
    layers: layers
  };
}

/**
 * Creates a Null layer at the visual centroid of selected layers, moves it above the
 * topmost selected layer, and parents selected layers via setParentWithJump().
 */
export function smartCenterNull(options?: SmartCenterNullOptions): string {
  return withUndoGroup('smartCenterNull', 'Fast Layer: Smart Center Null', function (aeApp: any) {
    var comp = requireActiveComp(aeApp);
    var selected = requireSelectedLayers(comp);
    var compTime = typeof comp.time === 'number' ? comp.time : 0;

    var minX = 0;
    var maxX = 0;
    var minY = 0;
    var maxY = 0;
    var hasBounds = false;
    var topmostLayer: any = null;

    for (var i = 0; i < selected.length; i++) {
      var layer = selected[i];
      if (!topmostLayer) {
        topmostLayer = layer;
      } else if (typeof layer.index === 'number' && layer.index < topmostLayer.index) {
        topmostLayer = layer;
      }

      var bounds = getLayerVisualWorldBounds(layer, compTime);
      var worldCenterX = bounds.centerX;
      var worldCenterY = bounds.centerY;

      if (!hasBounds) {
        minX = worldCenterX;
        maxX = worldCenterX;
        minY = worldCenterY;
        maxY = worldCenterY;
        hasBounds = true;
      } else {
        if (worldCenterX < minX) minX = worldCenterX;
        if (worldCenterX > maxX) maxX = worldCenterX;
        if (worldCenterY < minY) minY = worldCenterY;
        if (worldCenterY > maxY) maxY = worldCenterY;
      }
    }

    var cx = (minX + maxX) / 2;
    var cy = (minY + maxY) / 2;

    if (!comp.layers || typeof comp.layers.addNull !== 'function') {
      throw new Error('Active composition does not support addNull()');
    }

    var duration = typeof comp.duration === 'number' ? comp.duration : 10;
    var nullLayer = comp.layers.addNull(duration);
    var requestedName =
      options && typeof options.name === 'string' ? trimStr(options.name) : '';
    nullLayer.name = requestedName.length > 0 ? requestedName : 'CTRL_Null';

    if (
      typeof nullLayer.moveBefore === 'function' &&
      topmostLayer &&
      typeof topmostLayer.index === 'number' &&
      nullLayer.index !== topmostLayer.index - 1 &&
      topmostLayer.index > 1
    ) {
      nullLayer.moveBefore(topmostLayer);
    }

    setLayerPositionXY(nullLayer, compTime, cx, cy);

    var shouldParent = !(options && options.parentSelected === false);
    var parentedCount = 0;
    if (shouldParent) {
      for (var j = 0; j < selected.length; j++) {
        var target = selected[j];
        if (target === nullLayer) {
          continue;
        }
        // setParentWithJump preserves world-space position/rotation/scale in AE
        if (typeof target.setParentWithJump === 'function') {
          target.setParentWithJump(nullLayer);
        } else {
          target.parent = nullLayer;
        }
        parentedCount++;
      }
    }

    return {
      nullName: nullLayer.name,
      nullIndex: typeof nullLayer.index === 'number' ? nullLayer.index : null,
      center: [cx, cy],
      parentedCount: parentedCount
    };
  });
}

function safeMoveBefore(nullLayer: any, targetLayer: any): void {
  if (
    nullLayer &&
    typeof nullLayer.moveBefore === 'function' &&
    targetLayer &&
    typeof targetLayer.index === 'number' &&
    targetLayer.index > 1 &&
    nullLayer.index !== targetLayer.index - 1
  ) {
    nullLayer.moveBefore(targetLayer);
  }
}

function safeSetParentWithJump(child: any, parentNull: any): void {
  if (!child || !parentNull || child === parentNull) {
    return;
  }
  if (typeof child.setParentWithJump === 'function') {
    child.setParentWithJump(parentNull);
  } else {
    child.parent = parentNull;
  }
}

function findTopmostLayer(layers: any[]): any {
  var topmost: any = null;
  for (var i = 0; i < layers.length; i++) {
    var layer = layers[i];
    if (!layer) {
      continue;
    }
    if (!topmost) {
      topmost = layer;
    } else if (typeof layer.index === 'number' && layer.index < topmost.index) {
      topmost = layer;
    }
  }
  return topmost;
}

function resolveCtrlLayerName(layer: any): string {
  var base = layer && typeof layer.name === 'string' && layer.name.length > 0 ? layer.name : 'Layer';
  return 'CTRL_' + base;
}

function getParentDepth(layer: any): number {
  var depth = 0;
  var cur = layer ? layer.parent : null;
  var seen: any[] = layer ? [layer] : [];
  while (cur && depth < 64) {
    var seenAlready = false;
    for (var s = 0; s < seen.length; s++) {
      if (seen[s] === cur) {
        seenAlready = true;
        break;
      }
    }
    if (seenAlready) {
      break;
    }
    seen.push(cur);
    depth++;
    cur = cur.parent;
  }
  return depth;
}

function sortLayersTopologically(layers: any[]): any[] {
  var entries: Array<{ layer: any; depth: number; order: number }> = [];
  for (var i = 0; i < layers.length; i++) {
    entries.push({
      layer: layers[i],
      depth: getParentDepth(layers[i]),
      order: i
    });
  }
  entries.sort(function (a, b) {
    if (a.depth !== b.depth) {
      return a.depth - b.depth;
    }
    return a.order - b.order;
  });
  var sorted: any[] = [];
  for (var j = 0; j < entries.length; j++) {
    sorted.push(entries[j].layer);
  }
  return sorted;
}

function sortZLayersTopologically(
  layers: any[]
): Array<{ layer: any; spreadIndex: number }> {
  var entries: Array<{ layer: any; depth: number; spreadIndex: number }> = [];
  for (var i = 0; i < layers.length; i++) {
    entries.push({
      layer: layers[i],
      depth: getParentDepth(layers[i]),
      spreadIndex: i
    });
  }
  entries.sort(function (a, b) {
    if (a.depth !== b.depth) {
      return a.depth - b.depth;
    }
    return a.spreadIndex - b.spreadIndex;
  });
  var result: Array<{ layer: any; spreadIndex: number }> = [];
  for (var j = 0; j < entries.length; j++) {
    result.push({
      layer: entries[j].layer,
      spreadIndex: entries[j].spreadIndex
    });
  }
  return result;
}

function shiftAnchorAllKeys(
  anchorProp: any,
  dx: number,
  dy: number,
  fallbackTime: number
): void {
  var numKeys = typeof anchorProp.numKeys === 'number' ? anchorProp.numKeys : 0;
  for (var k = 1; k <= numKeys; k++) {
    var keyTime = typeof anchorProp.keyTime === 'function' ? anchorProp.keyTime(k) : fallbackTime;
    var keyVal = typeof anchorProp.keyValue === 'function' ? anchorProp.keyValue(k) : anchorProp.value;
    var ax = keyVal && typeof keyVal[0] === 'number' && !isNaN(keyVal[0]) ? keyVal[0] : 0;
    var ay = keyVal && typeof keyVal[1] === 'number' && !isNaN(keyVal[1]) ? keyVal[1] : 0;
    var nextVal: number[] =
      keyVal && keyVal.length >= 3 && typeof keyVal[2] === 'number' && !isNaN(keyVal[2])
        ? [ax + dx, ay + dy, keyVal[2]]
        : [ax + dx, ay + dy];
    if (typeof anchorProp.setValueAtKey === 'function') {
      anchorProp.setValueAtKey(k, nextVal);
    } else if (typeof anchorProp.setValueAtTime === 'function') {
      anchorProp.setValueAtTime(keyTime, nextVal);
    }
  }
}

/**
 * Repositions Anchor Point across a 9-grid or 'bottom' while compensating Position
 * through Scale and 2D Z-Rotation so layers remain visually stationary.
 * Supports keyframe-wide shifts (`key`) and Null controller creation (`nullMode`, `forEachLayer`).
 */
export function moveAnchorGrid(
  position: AnchorGridPosition,
  options?: MoveAnchorOptions
): string {
  return withUndoGroup('moveAnchorGrid', 'Fast Layer: Move Anchor Grid', function (aeApp: any) {
    var factors = resolveAnchorFactors(position);
    if (!factors) {
      throw new Error('Invalid anchor grid position: ' + String(position));
    }

    var comp = requireActiveComp(aeApp);
    var selected = requireSelectedLayers(comp);
    var compTime = typeof comp.time === 'number' ? comp.time : 0;
    var nx = factors[0];
    var ny = factors[1];
    var useKey = Boolean(options && options.key === true);
    var nullMode = Boolean(options && options.nullMode === true);
    var forEachLayer = Boolean(options && options.forEachLayer === true);

    if (nullMode) {
      if (!comp.layers || typeof comp.layers.addNull !== 'function') {
        throw new Error('Active composition does not support addNull()');
      }
      var duration = typeof comp.duration === 'number' ? comp.duration : 10;
      var nullCreatedCount = 0;

      if (forEachLayer) {
        for (var n = 0; n < selected.length; n++) {
          var eachLayer = selected[n];
          var eachBox = getLayerVisualWorldBounds(eachLayer, compTime);
          var eachX = eachBox.left + eachBox.width * nx;
          var eachY = eachBox.top + eachBox.height * ny;
          var eachNull = comp.layers.addNull(duration);
          eachNull.name = resolveCtrlLayerName(eachLayer);
          safeMoveBefore(eachNull, eachLayer);
          setLayerPositionXY(eachNull, compTime, eachX, eachY);
          safeSetParentWithJump(eachLayer, eachNull);
          nullCreatedCount++;
        }
      } else {
        var boxes: WorldBounds[] = [];
        for (var b = 0; b < selected.length; b++) {
          boxes.push(getLayerVisualWorldBounds(selected[b], compTime));
        }
        var unionBox = computeUnionBounds(boxes);
        var sharedX = unionBox.left + unionBox.width * nx;
        var sharedY = unionBox.top + unionBox.height * ny;
        var topmost = findTopmostLayer(selected);
        var sharedNull = comp.layers.addNull(duration);
        sharedNull.name = 'CTRL_Null';
        safeMoveBefore(sharedNull, topmost);
        setLayerPositionXY(sharedNull, compTime, sharedX, sharedY);
        nullCreatedCount = 1;

        var sortedPull = sortLayersTopologically(selected);
        for (var p = 0; p < sortedPull.length; p++) {
          var pullLayer = sortedPull[p];
          var layerBox = getLayerVisualWorldBounds(pullLayer, compTime);
          var dx = sharedX - (layerBox.left + layerBox.width * nx);
          var dy = sharedY - (layerBox.top + layerBox.height * ny);
          if (useKey) {
            offsetLayerPositionAllKeys(pullLayer, dx, dy, compTime, true);
          } else {
            offsetLayerPosition(pullLayer, compTime, dx, dy, true);
          }
        }
        for (var sp = 0; sp < sortedPull.length; sp++) {
          safeSetParentWithJump(sortedPull[sp], sharedNull);
        }
      }

      return {
        position: position,
        updatedCount: selected.length,
        nullCreatedCount: nullCreatedCount
      };
    }

    var updatedCount = 0;
    for (var i = 0; i < selected.length; i++) {
      var layer = selected[i];
      var transform = getTransformGroup(layer);
      var anchorProp = getProp(transform, 'ADBE Anchor Point', 'Anchor Point');
      if (!anchorProp) {
        continue;
      }

      var oldAnchor = readAnchorPoint(transform, compTime);
      var rect = getLayerBounds(layer, compTime);
      var newAx = rect.left + rect.width * nx;
      var newAy = rect.top + rect.height * ny;
      var anchorDx = newAx - oldAnchor[0];
      var anchorDy = newAy - oldAnchor[1];

      var scale = readLayerScale(transform, compTime);
      var sx = scale[0] / 100;
      var sy = scale[1] / 100;
      var rotZ = readLayerRotationZ(transform, compTime);
      var rad = (rotZ * Math.PI) / 180;
      var cosR = Math.cos(rad);
      var sinR = Math.sin(rad);

      var compDx = anchorDx * sx * cosR - anchorDy * sy * sinR;
      var compDy = anchorDx * sx * sinR + anchorDy * sy * cosR;

      if (useKey) {
        var anchorKeys = typeof anchorProp.numKeys === 'number' ? anchorProp.numKeys : 0;
        if (anchorKeys > 0) {
          shiftAnchorAllKeys(anchorProp, anchorDx, anchorDy, compTime);
        } else {
          var nextStaticAnchor =
            oldAnchor.length >= 3 ? [newAx, newAy, oldAnchor[2]] : [newAx, newAy];
          writePropValue(anchorProp, compTime, nextStaticAnchor);
        }
        // Parent-local compensation: pass useWorldSpace = false
        offsetLayerPositionAllKeys(layer, compDx, compDy, compTime, false);
      } else {
        var newAnchor =
          oldAnchor.length >= 3 ? [newAx, newAy, oldAnchor[2]] : [newAx, newAy];
        writePropValue(anchorProp, compTime, newAnchor);
        // Parent-local compensation: pass useWorldSpace = false
        offsetLayerPosition(layer, compTime, compDx, compDy, false);
      }
      updatedCount++;
    }

    return {
      position: position,
      updatedCount: updatedCount
    };
  });
}

function computeUnionBounds(boxes: WorldBounds[]): LayerBounds {
  var minLeft = boxes[0].left;
  var minTop = boxes[0].top;
  var maxRight = boxes[0].right;
  var maxBottom = boxes[0].bottom;

  for (var i = 1; i < boxes.length; i++) {
    var box = boxes[i];
    if (box.left < minLeft) minLeft = box.left;
    if (box.top < minTop) minTop = box.top;
    if (box.right > maxRight) maxRight = box.right;
    if (box.bottom > maxBottom) maxBottom = box.bottom;
  }

  return {
    left: minLeft,
    top: minTop,
    width: maxRight - minLeft,
    height: maxBottom - minTop
  };
}

/**
 * Aligns selected layers to a reference box ('comp', 'selection' union, or 'target' layer)
 * using 9-grid / 'bottom' anchor factors and visual 4-corner AABBs.
 * Supports explicit `targetLayerIndex`, `key`, `nullMode`, and `forEachLayer`.
 */
export function alignLayersGrid(
  mode: AlignGridMode,
  position: AnchorGridPosition,
  options?: AlignLayersOptions
): string {
  return withUndoGroup('alignLayersGrid', 'Fast Layer: Align Layers', function (aeApp: any) {
    if (mode !== 'comp' && mode !== 'selection' && mode !== 'target') {
      throw new Error('Invalid alignment mode: ' + String(mode));
    }

    var factors = resolveAnchorFactors(position);
    if (!factors) {
      throw new Error('Invalid anchor grid position: ' + String(position));
    }

    var comp = requireActiveComp(aeApp);
    var selected = requireSelectedLayers(comp);
    var compTime = typeof comp.time === 'number' ? comp.time : 0;
    var nx = factors[0];
    var ny = factors[1];
    var useKey = Boolean(options && options.key === true);
    var nullMode = Boolean(options && options.nullMode === true);
    var forEachLayer = Boolean(options && options.forEachLayer === true);

    var refBox: LayerBounds;
    var layersToAlign: any[] = [];
    var alignBoxes: WorldBounds[] = [];
    var layersToParent: any[] = [];

    if (mode === 'comp') {
      refBox = {
        left: 0,
        top: 0,
        width: typeof comp.width === 'number' ? comp.width : 0,
        height: typeof comp.height === 'number' ? comp.height : 0
      };
      for (var c = 0; c < selected.length; c++) {
        layersToAlign.push(selected[c]);
        alignBoxes.push(getLayerVisualWorldBounds(selected[c], compTime));
        layersToParent.push(selected[c]);
      }
    } else if (mode === 'selection') {
      for (var s = 0; s < selected.length; s++) {
        layersToAlign.push(selected[s]);
        alignBoxes.push(getLayerVisualWorldBounds(selected[s], compTime));
        layersToParent.push(selected[s]);
      }
      refBox = computeUnionBounds(alignBoxes);
    } else {
      var hasExplicitTarget = Boolean(
        options && typeof options.targetLayerIndex === 'number'
      );
      var targetLayer: any = null;

      if (hasExplicitTarget && options && typeof options.targetLayerIndex === 'number') {
        var rawIdx = options.targetLayerIndex;
        var numLayers = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
        if (
          isNaN(rawIdx) ||
          !isFinite(rawIdx) ||
          Math.floor(rawIdx) !== rawIdx ||
          rawIdx < 1 ||
          rawIdx > numLayers
        ) {
          throw new Error('Target layer index out of range: ' + String(rawIdx));
        }
        targetLayer = typeof comp.layer === 'function' ? comp.layer(rawIdx) : null;
        if (!targetLayer) {
          throw new Error('Target layer not found at index: ' + String(rawIdx));
        }
        for (var t = 0; t < selected.length; t++) {
          layersToParent.push(selected[t]);
          if (selected[t] !== targetLayer) {
            layersToAlign.push(selected[t]);
            alignBoxes.push(getLayerVisualWorldBounds(selected[t], compTime));
          }
        }
        if (layersToAlign.length === 0) {
          throw new Error('No non-target layers selected to align');
        }
      } else {
        if (selected.length < 2) {
          throw new Error('Target alignment mode requires at least 2 selected layers');
        }
        targetLayer = selected[0];
        layersToParent.push(targetLayer);
        for (var l = 1; l < selected.length; l++) {
          layersToParent.push(selected[l]);
          layersToAlign.push(selected[l]);
          alignBoxes.push(getLayerVisualWorldBounds(selected[l], compTime));
        }
      }

      var targetWorldBox = getLayerVisualWorldBounds(targetLayer, compTime);
      refBox = {
        left: targetWorldBox.left,
        top: targetWorldBox.top,
        width: targetWorldBox.width,
        height: targetWorldBox.height
      };
    }

    var targetX = refBox.left + refBox.width * nx;
    var targetY = refBox.top + refBox.height * ny;
    var alignedCount = 0;

    if (nullMode) {
      if (!comp.layers || typeof comp.layers.addNull !== 'function') {
        throw new Error('Active composition does not support addNull()');
      }
      var duration = typeof comp.duration === 'number' ? comp.duration : 10;
      var nullCreatedCount = 0;

      if (forEachLayer) {
        for (var fe = 0; fe < layersToAlign.length; fe++) {
          var feLayer = layersToAlign[fe];
          var feBox = alignBoxes[fe];
          var feX = feBox.left + feBox.width * nx;
          var feY = feBox.top + feBox.height * ny;
          var feNull = comp.layers.addNull(duration);
          feNull.name = resolveCtrlLayerName(feLayer);
          safeMoveBefore(feNull, feLayer);
          setLayerPositionXY(feNull, compTime, feX, feY);
          safeSetParentWithJump(feLayer, feNull);
          alignedCount++;
          nullCreatedCount++;
        }
      } else {
        var topmost = findTopmostLayer(layersToParent);
        var sharedNull = comp.layers.addNull(duration);
        sharedNull.name = 'CTRL_Null';
        safeMoveBefore(sharedNull, topmost);
        setLayerPositionXY(sharedNull, compTime, targetX, targetY);
        nullCreatedCount = 1;

        var sortedNullAlign = sortLayersTopologically(layersToAlign);
        for (var al = 0; al < sortedNullAlign.length; al++) {
          var alLayer = sortedNullAlign[al];
          var alBox = getLayerVisualWorldBounds(alLayer, compTime);
          var alDx = targetX - (alBox.left + alBox.width * nx);
          var alDy = targetY - (alBox.top + alBox.height * ny);
          if (useKey) {
            offsetLayerPositionAllKeys(alLayer, alDx, alDy, compTime, true);
          } else {
            offsetLayerPosition(alLayer, compTime, alDx, alDy, true);
          }
          alignedCount++;
        }

        for (var pr = 0; pr < layersToParent.length; pr++) {
          safeSetParentWithJump(layersToParent[pr], sharedNull);
        }
      }

      var nullPayload: AlignLayersData = {
        mode: mode,
        position: position,
        alignedCount: alignedCount,
        refBounds: refBox,
        nullCreatedCount: nullCreatedCount
      };
      return nullPayload;
    }

    var sortedAlign = sortLayersTopologically(layersToAlign);
    for (var j = 0; j < sortedAlign.length; j++) {
      var alignLayer = sortedAlign[j];
      var layerBox = getLayerVisualWorldBounds(alignLayer, compTime);
      var dx = targetX - (layerBox.left + layerBox.width * nx);
      var dy = targetY - (layerBox.top + layerBox.height * ny);
      if (useKey) {
        offsetLayerPositionAllKeys(alignLayer, dx, dy, compTime, true);
      } else {
        offsetLayerPosition(alignLayer, compTime, dx, dy, true);
      }
      alignedCount++;
    }

    var payload: AlignLayersData = {
      mode: mode,
      position: position,
      alignedCount: alignedCount,
      refBounds: refBox
    };
    return payload;
  });
}

/**
 * Aligns selected 3D layers along the Z axis ('front' | 'mid' | 'back') relative to
 * comp Z=0, selection Z-span, or a target 3D layer, with optional zSpread stepping,
 * keyframe-wide offsets, and 3D Null controller creation.
 */
export function alignLayersZ(
  mode: AlignGridMode,
  zAlign: AlignZPosition,
  options?: AlignZOptions
): string {
  return withUndoGroup('alignLayersZ', 'Fast Layer: Align Layers Z', function (aeApp: any) {
    if (mode !== 'comp' && mode !== 'selection' && mode !== 'target') {
      throw new Error('Invalid alignment mode: ' + String(mode));
    }
    if (zAlign !== 'front' && zAlign !== 'mid' && zAlign !== 'back') {
      throw new Error('Invalid Z alignment position: ' + String(zAlign));
    }

    var comp = requireActiveComp(aeApp);
    var selected = requireSelectedLayers(comp);
    var compTime = typeof comp.time === 'number' ? comp.time : 0;

    var selected3D: any[] = [];
    for (var i = 0; i < selected.length; i++) {
      if (isThreeDLayer(selected[i])) {
        selected3D.push(selected[i]);
      }
    }
    if (selected3D.length === 0) {
      throw new Error('No 3D layers selected');
    }

    var useKey = Boolean(options && options.key === true);
    var nullMode = Boolean(options && options.nullMode === true);
    var forEachLayer = Boolean(options && options.forEachLayer === true);
    var zSpread =
      options && typeof options.zSpread === 'number' && !isNaN(options.zSpread) && isFinite(options.zSpread)
        ? options.zSpread
        : 0;

    var targetZ = 0;
    var layersToAlign: any[] = [];
    var layersToParent: any[] = [];

    if (mode === 'comp') {
      targetZ = 0;
      for (var c = 0; c < selected3D.length; c++) {
        layersToAlign.push(selected3D[c]);
        layersToParent.push(selected3D[c]);
      }
    } else if (mode === 'selection') {
      var minZ = 0;
      var maxZ = 0;
      for (var s = 0; s < selected3D.length; s++) {
        var wz = getLayerWorldZ(selected3D[s], compTime);
        if (s === 0) {
          minZ = wz;
          maxZ = wz;
        } else {
          if (wz < minZ) minZ = wz;
          if (wz > maxZ) maxZ = wz;
        }
        layersToAlign.push(selected3D[s]);
        layersToParent.push(selected3D[s]);
      }
      if (zAlign === 'front') {
        targetZ = minZ;
      } else if (zAlign === 'back') {
        targetZ = maxZ;
      } else {
        targetZ = (minZ + maxZ) / 2;
      }
    } else {
      var hasExplicitTarget = Boolean(
        options && typeof options.targetLayerIndex === 'number'
      );
      var targetLayer: any = null;

      if (hasExplicitTarget && options && typeof options.targetLayerIndex === 'number') {
        var rawIdx = options.targetLayerIndex;
        var numLayers = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
        if (
          isNaN(rawIdx) ||
          !isFinite(rawIdx) ||
          Math.floor(rawIdx) !== rawIdx ||
          rawIdx < 1 ||
          rawIdx > numLayers
        ) {
          throw new Error('Target layer index out of range: ' + String(rawIdx));
        }
        targetLayer = typeof comp.layer === 'function' ? comp.layer(rawIdx) : null;
        if (!targetLayer) {
          throw new Error('Target layer not found at index: ' + String(rawIdx));
        }
        if (!isThreeDLayer(targetLayer)) {
          throw new Error('Target layer must be a 3D layer');
        }
        for (var t = 0; t < selected3D.length; t++) {
          layersToParent.push(selected3D[t]);
          if (selected3D[t] !== targetLayer) {
            layersToAlign.push(selected3D[t]);
          }
        }
        if (layersToAlign.length === 0) {
          throw new Error('No non-target 3D layers selected to align');
        }
      } else {
        if (selected3D.length < 2) {
          throw new Error('Target Z alignment mode requires at least 2 selected 3D layers');
        }
        targetLayer = selected3D[0];
        layersToParent.push(targetLayer);
        for (var l = 1; l < selected3D.length; l++) {
          layersToParent.push(selected3D[l]);
          layersToAlign.push(selected3D[l]);
        }
      }

      targetZ = getLayerWorldZ(targetLayer, compTime);
    }

    var spreadSign = zAlign === 'back' ? -1 : 1;
    var alignedCount = 0;

    if (nullMode) {
      if (!comp.layers || typeof comp.layers.addNull !== 'function') {
        throw new Error('Active composition does not support addNull()');
      }
      var duration = typeof comp.duration === 'number' ? comp.duration : 10;
      var nullCreatedCount = 0;

      if (forEachLayer) {
        for (var fe = 0; fe < layersToAlign.length; fe++) {
          var feLayer = layersToAlign[fe];
          var feBox = getLayerVisualWorldBounds(feLayer, compTime);
          var feZ = getLayerWorldZ(feLayer, compTime);
          var feNull = comp.layers.addNull(duration);
          feNull.threeDLayer = true;
          feNull.name = resolveCtrlLayerName(feLayer);
          safeMoveBefore(feNull, feLayer);
          setLayerPositionXY(feNull, compTime, feBox.centerX, feBox.centerY);
          offsetLayerZ(feNull, compTime, feZ - getLayerWorldZ(feNull, compTime), false);
          safeSetParentWithJump(feLayer, feNull);
          alignedCount++;
          nullCreatedCount++;
        }
      } else {
        var parentBoxes: WorldBounds[] = [];
        for (var pb = 0; pb < layersToParent.length; pb++) {
          parentBoxes.push(getLayerVisualWorldBounds(layersToParent[pb], compTime));
        }
        var unionBox = computeUnionBounds(parentBoxes);
        var centerX = unionBox.left + unionBox.width / 2;
        var centerY = unionBox.top + unionBox.height / 2;
        var topmost = findTopmostLayer(layersToParent);
        var sharedNull = comp.layers.addNull(duration);
        sharedNull.threeDLayer = true;
        sharedNull.name = 'CTRL_Null';
        safeMoveBefore(sharedNull, topmost);
        setLayerPositionXY(sharedNull, compTime, centerX, centerY);
        offsetLayerZ(sharedNull, compTime, targetZ - getLayerWorldZ(sharedNull, compTime), false);
        nullCreatedCount = 1;

        var sortedNullZ = sortZLayersTopologically(layersToAlign);
        for (var az = 0; az < sortedNullZ.length; az++) {
          var zNullEntry = sortedNullZ[az];
          var desiredZ =
            targetZ + (zSpread !== 0 ? zNullEntry.spreadIndex * spreadSign * zSpread : 0);
          var curZ = getLayerWorldZ(zNullEntry.layer, compTime);
          offsetLayerZ(zNullEntry.layer, compTime, desiredZ - curZ, useKey);
          alignedCount++;
        }

        for (var pr = 0; pr < layersToParent.length; pr++) {
          safeSetParentWithJump(layersToParent[pr], sharedNull);
        }
      }

      var nullZPayload: AlignZData = {
        mode: mode,
        zAlign: zAlign,
        alignedCount: alignedCount,
        targetZ: targetZ,
        zSpread: zSpread,
        nullCreatedCount: nullCreatedCount
      };
      return nullZPayload;
    }

    var sortedZ = sortZLayersTopologically(layersToAlign);
    for (var k = 0; k < sortedZ.length; k++) {
      var zEntry = sortedZ[k];
      var stepZ = targetZ + (zSpread !== 0 ? zEntry.spreadIndex * spreadSign * zSpread : 0);
      var layerZ = getLayerWorldZ(zEntry.layer, compTime);
      offsetLayerZ(zEntry.layer, compTime, stepZ - layerZ, useKey);
      alignedCount++;
    }

    var zPayload: AlignZData = {
      mode: mode,
      zAlign: zAlign,
      alignedCount: alignedCount,
      targetZ: targetZ,
      zSpread: zSpread
    };
    return zPayload;
  });
}

/**
 * Steps the active composition's CTI by 1 frame, 10 frames, or 1 second, clamped to [0, duration].
 * Opens zero undo groups.
 */
export function stepCti(direction: number, unit: CtiStepUnit): string {
  var action = 'stepCti';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    if (
      typeof direction !== 'number' ||
      isNaN(direction) ||
      !isFinite(direction) ||
      direction === 0
    ) {
      throw new Error('CTI step direction must be a non-zero number');
    }
    if (unit !== 'frame' && unit !== 'ten_frames' && unit !== 'second') {
      throw new Error('Invalid CTI step unit: ' + String(unit));
    }

    var comp = requireActiveComp(aeApp);
    var frameRate =
      typeof comp.frameRate === 'number' && comp.frameRate > 0 ? comp.frameRate : 24;
    var frameDuration =
      typeof comp.frameDuration === 'number' && comp.frameDuration > 0
        ? comp.frameDuration
        : 1 / frameRate;
    var duration =
      typeof comp.duration === 'number' && !isNaN(comp.duration) && comp.duration >= 0
        ? comp.duration
        : 0;
    var previousTime =
      typeof comp.time === 'number' && !isNaN(comp.time) ? comp.time : 0;

    var dir = direction > 0 ? 1 : -1;
    var delta = 1;
    if (unit === 'frame') {
      delta = frameDuration;
    } else if (unit === 'ten_frames') {
      delta = frameDuration * 10;
    }
    var nextTime = previousTime + dir * delta;
    if (nextTime < 0) {
      nextTime = 0;
    }
    if (nextTime > duration) {
      nextTime = duration;
    }

    comp.time = nextTime;

    var payload: CtiNavData = {
      time: nextTime,
      previousTime: previousTime,
      duration: duration,
      frameRate: frameRate
    };
    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}

/**
 * Jumps the active composition's CTI to comp start/end or nearest previous/next layer inPoint.
 * Uses 1e-4s tolerance for NTSC frame-rate safety and opens zero undo groups.
 */
export function jumpCti(kind: CtiJumpKind): string {
  var action = 'jumpCti';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    if (
      kind !== 'comp_start' &&
      kind !== 'comp_end' &&
      kind !== 'prev_in' &&
      kind !== 'next_in'
    ) {
      throw new Error('Invalid CTI jump kind: ' + String(kind));
    }

    var comp = requireActiveComp(aeApp);
    var frameRate =
      typeof comp.frameRate === 'number' && comp.frameRate > 0 ? comp.frameRate : 24;
    var frameDuration =
      typeof comp.frameDuration === 'number' && comp.frameDuration > 0
        ? comp.frameDuration
        : 1 / frameRate;
    var duration =
      typeof comp.duration === 'number' && !isNaN(comp.duration) && comp.duration >= 0
        ? comp.duration
        : 0;
    var previousTime =
      typeof comp.time === 'number' && !isNaN(comp.time) ? comp.time : 0;

    var nextTime = previousTime;
    var EPSILON = 1e-4;

    if (kind === 'comp_start') {
      nextTime = 0;
    } else if (kind === 'comp_end') {
      nextTime = Math.max(0, duration - frameDuration);
    } else {
      var numLayers = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
      var found = false;
      var bestTime = previousTime;

      for (var i = 1; i <= numLayers; i++) {
        var layer = typeof comp.layer === 'function' ? comp.layer(i) : null;
        if (!layer || typeof layer.inPoint !== 'number' || isNaN(layer.inPoint)) {
          continue;
        }
        var inPt = layer.inPoint;
        if (kind === 'prev_in') {
          if (inPt < previousTime - EPSILON) {
            if (!found || inPt > bestTime) {
              bestTime = inPt;
              found = true;
            }
          }
        } else {
          if (inPt > previousTime + EPSILON) {
            if (!found || inPt < bestTime) {
              bestTime = inPt;
              found = true;
            }
          }
        }
      }

      if (found) {
        nextTime = bestTime;
      }
    }

    if (nextTime < 0) {
      nextTime = 0;
    }
    if (nextTime > duration) {
      nextTime = duration;
    }

    comp.time = nextTime;

    var payload: CtiNavData = {
      time: nextTime,
      previousTime: previousTime,
      duration: duration,
      frameRate: frameRate
    };
    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}

/**
 * Trims all selected layers to the active composition's Work Area [start, start + duration].
 */
export function trimLayersToWorkArea(): string {
  return withUndoGroup(
    'trimLayersToWorkArea',
    'Fast Layer: Trim To Work Area',
    function (aeApp: any) {
      var comp = requireActiveComp(aeApp);
      var selected = requireSelectedLayers(comp);
      var workStart = typeof comp.workAreaStart === 'number' ? comp.workAreaStart : 0;
      var workDuration = 0;
      if (typeof comp.workAreaDuration === 'number') {
        workDuration = comp.workAreaDuration;
      } else if (typeof comp.duration === 'number') {
        workDuration = comp.duration;
      }
      var workEnd = workStart + workDuration;

      for (var i = 0; i < selected.length; i++) {
        selected[i].inPoint = workStart;
        selected[i].outPoint = workEnd;
      }

      return {
        workAreaStart: workStart,
        workAreaEnd: workEnd,
        trimmedCount: selected.length
      };
    }
  );
}

/**
 * Renames selected layers sequentially as `prefix_01`, `prefix_02`, ...
 */
export function batchRenameLayers(prefix: string, startIndex?: number): string {
  return withUndoGroup('batchRenameLayers', 'Fast Layer: Batch Rename', function (aeApp: any) {
    var cleanPrefix = typeof prefix === 'string' ? trimStr(prefix) : '';
    if (cleanPrefix.length === 0) {
      throw new Error('Batch rename prefix cannot be empty');
    }

    var comp = requireActiveComp(aeApp);
    var selected = requireSelectedLayers(comp);
    var baseIndex =
      typeof startIndex === 'number' && !isNaN(startIndex) ? Math.floor(startIndex) : 1;
    var names: string[] = [];

    for (var i = 0; i < selected.length; i++) {
      var newName = cleanPrefix + '_' + padTwoDigits(baseIndex + i);
      selected[i].name = newName;
      names.push(newName);
    }

    return {
      prefix: cleanPrefix,
      renamedCount: selected.length,
      names: names
    };
  });
}

/**
 * Read-only inspection of AE version, bit depth, active comp, and project compositions/layers.
 * Opens zero undo groups.
 */
export function getProjectTree(compName?: string): string {
  var action = 'getProjectTree';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    var project = aeApp.project;
    if (!project) {
      throw new Error('No After Effects project available');
    }

    var aeVersion: string | null = null;
    if (typeof aeApp.version === 'string') {
      aeVersion = aeApp.version;
    } else if (aeApp.version !== null && typeof aeApp.version !== 'undefined') {
      aeVersion = String(aeApp.version);
    }

    var bitDepth: number | null =
      typeof project.bitsPerChannel === 'number' ? project.bitsPerChannel : null;

    var activeCompName: string | null = null;
    var activeItem = project.activeItem;
    if (isCompItem(activeItem)) {
      activeCompName = typeof activeItem.name === 'string' ? activeItem.name : null;
    }

    var filterName =
      typeof compName === 'string' && trimStr(compName).length > 0
        ? trimStr(compName)
        : null;

    var comps: ProjectCompNode[] = [];
    if (typeof project.numItems === 'number' && typeof project.item === 'function') {
      for (var i = 1; i <= project.numItems; i++) {
        var item = project.item(i);
        if (isCompItem(item)) {
          if (!filterName || item.name === filterName) {
            comps.push(buildCompNode(item));
          }
        }
      }
    }

    if (comps.length === 0 && isCompItem(activeItem)) {
      if (!filterName || activeItem.name === filterName) {
        comps.push(buildCompNode(activeItem));
      }
    }

    var payload: ProjectTreePayload = {
      aeVersion: aeVersion,
      bitDepth: bitDepth,
      activeComp: activeCompName,
      comps: comps
    };

    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}

/**
 * Selects layers in a target or active composition by 1-based layer indices and/or names.
 * Opens one undo group so selection changes can be undone cleanly.
 */
export function selectLayers(options?: SelectLayersOptions): string {
  return withUndoGroup('selectLayers', 'Fast Layer: Select Layers', function (aeApp: any) {
    var comp = resolveTargetComp(aeApp, options ? options.compName : undefined);
    var hasIndices = Boolean(
      options && isArray(options.layerIndices) && options.layerIndices && options.layerIndices.length > 0
    );
    var hasNames = Boolean(
      options && isArray(options.layerNames) && options.layerNames && options.layerNames.length > 0
    );
    if (!hasIndices && !hasNames) {
      throw new Error('Provide at least one layer index or layer name to select');
    }

    var numLayers = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
    var targetLayers: any[] = [];

    if (hasIndices && options && options.layerIndices) {
      for (var i = 0; i < options.layerIndices.length; i++) {
        var rawIdx = options.layerIndices[i];
        var idx = typeof rawIdx === 'number' && !isNaN(rawIdx) ? Math.floor(rawIdx) : -1;
        if (idx < 1 || idx > numLayers) {
          throw new Error('Layer index out of range: ' + String(rawIdx));
        }
        var byIdx = typeof comp.layer === 'function' ? comp.layer(idx) : null;
        if (!byIdx) {
          throw new Error('Layer not found at index: ' + String(idx));
        }
        targetLayers.push(byIdx);
      }
    }

    if (hasNames && options && options.layerNames) {
      for (var n = 0; n < options.layerNames.length; n++) {
        var targetName =
          typeof options.layerNames[n] === 'string' ? trimStr(options.layerNames[n]) : '';
        if (targetName.length === 0) {
          throw new Error('Layer name filter cannot be empty');
        }
        var matched = 0;
        for (var l = 1; l <= numLayers; l++) {
          var candidate = typeof comp.layer === 'function' ? comp.layer(l) : null;
          if (candidate && candidate.name === targetName) {
            targetLayers.push(candidate);
            matched++;
          }
        }
        if (matched === 0) {
          throw new Error('Layer not found: ' + targetName);
        }
      }
    }

    var deselectOthers = !(options && options.deselectOthers === false);
    if (deselectOthers) {
      for (var d = 1; d <= numLayers; d++) {
        var existing = typeof comp.layer === 'function' ? comp.layer(d) : null;
        if (existing) {
          existing.selected = false;
        }
      }
    }

    for (var s = 0; s < targetLayers.length; s++) {
      targetLayers[s].selected = true;
    }

    var selectedIndices: number[] = [];
    var selectedNames: string[] = [];
    for (var k = 1; k <= numLayers; k++) {
      var cur = typeof comp.layer === 'function' ? comp.layer(k) : null;
      if (cur && cur.selected === true) {
        selectedIndices.push(typeof cur.index === 'number' ? cur.index : k);
        selectedNames.push(typeof cur.name === 'string' ? cur.name : 'Layer ' + String(k));
      }
    }

    var payload: SelectLayersPayload = {
      compName: typeof comp.name === 'string' ? comp.name : 'Comp',
      selectedCount: selectedIndices.length,
      selectedIndices: selectedIndices,
      selectedNames: selectedNames
    };
    return payload;
  });
}

function hasReadablePropValue(prop: any): boolean {
  if (!prop) {
    return false;
  }
  // AE throws on .value / .keyValue for NO_VALUE and CUSTOM_VALUE properties (e.g. groups, text docs)
  if (typeof PropertyValueType !== 'undefined' && PropertyValueType) {
    try {
      if (
        prop.propertyValueType === PropertyValueType.NO_VALUE ||
        prop.propertyValueType === PropertyValueType.CUSTOM_VALUE
      ) {
        return false;
      }
    } catch (_err) {
      return false;
    }
  }
  return true;
}

function safeReadExprFields(prop: any): {
  expression: string;
  expressionEnabled: boolean;
  expressionError: string;
} {
  var expression = '';
  var expressionEnabled = false;
  var expressionError = '';
  if (!prop) {
    return {
      expression: expression,
      expressionEnabled: expressionEnabled,
      expressionError: expressionError
    };
  }
  try {
    if (typeof prop.expression === 'string') {
      expression = prop.expression;
    }
  } catch (_e1) {
    expression = '';
  }
  try {
    if (typeof prop.expressionEnabled === 'boolean') {
      expressionEnabled = prop.expressionEnabled;
    }
  } catch (_e2) {
    expressionEnabled = false;
  }
  try {
    if (typeof prop.expressionError === 'string') {
      expressionError = prop.expressionError;
    }
  } catch (_e3) {
    expressionError = '';
  }
  return {
    expression: expression,
    expressionEnabled: expressionEnabled,
    expressionError: expressionError
  };
}

function safeReadPropCurrentValue(prop: any, compTime: number): unknown {
  if (!hasReadablePropValue(prop)) {
    return null;
  }
  try {
    if (typeof prop.value !== 'undefined') {
      return prop.value;
    }
    if (typeof prop.valueAtTime === 'function') {
      return prop.valueAtTime(compTime, false);
    }
  } catch (_valErr) {
    return null;
  }
  return null;
}

function safeReadNumKeys(prop: any): number {
  if (!prop) {
    return 0;
  }
  try {
    return typeof prop.numKeys === 'number' && !isNaN(prop.numKeys) ? prop.numKeys : 0;
  } catch (_nkErr) {
    return 0;
  }
}

function inspectSingleProperty(prop: any, fallbackName: string, fallbackMatch: string, compTime: number): InspectedProperty {
  var propName = fallbackName;
  var matchName = fallbackMatch;
  try {
    if (typeof prop.name === 'string' && prop.name.length > 0) {
      propName = prop.name;
    }
  } catch (_nErr) {
    // Keep fallback name
  }
  try {
    if (typeof prop.matchName === 'string' && prop.matchName.length > 0) {
      matchName = prop.matchName;
    }
  } catch (_mErr) {
    // Keep fallback matchName
  }

  var readable = hasReadablePropValue(prop);
  var value = safeReadPropCurrentValue(prop, compTime);
  var numKeys = safeReadNumKeys(prop);
  var keyframes: InspectedKeyframe[] = [];

  if (numKeys > 0 && readable) {
    var cap = numKeys > MAX_INSPECT_KEYFRAMES ? MAX_INSPECT_KEYFRAMES : numKeys;
    // AE keyframes are strictly 1-based (1..numKeys)
    for (var k = 1; k <= cap; k++) {
      var kt = 0;
      var hasTime = false;
      var kv: unknown = null;
      try {
        if (typeof prop.keyTime === 'function') {
          kt = prop.keyTime(k);
          hasTime = typeof kt === 'number' && !isNaN(kt);
        }
      } catch (_ktErr) {
        hasTime = false;
      }
      try {
        if (typeof prop.keyValue === 'function') {
          kv = prop.keyValue(k);
        }
      } catch (_kvErr) {
        kv = null;
      }
      if (hasTime) {
        keyframes.push({
          time: kt,
          value: kv
        });
      }
    }
  }

  var exprInfo = safeReadExprFields(prop);
  return {
    name: propName,
    matchName: matchName,
    value: value,
    numKeys: numKeys,
    keyframes: keyframes,
    expression: exprInfo.expression,
    expressionEnabled: exprInfo.expressionEnabled,
    expressionError: exprInfo.expressionError
  };
}

function isPropertyGroupNode(node: any): boolean {
  if (!node) {
    return false;
  }
  if (typeof PropertyType !== 'undefined' && PropertyType && typeof node.propertyType !== 'undefined') {
    try {
      return node.propertyType !== PropertyType.PROPERTY;
    } catch (_ptErr) {
      // Fallback below
    }
  }
  return typeof node.numProperties === 'number' && typeof node.property === 'function';
}

function walkGroupExpressions(
  group: any,
  pathPrefix: string,
  depth: number,
  compName: string,
  layerIndex: number,
  layerName: string,
  outSummaries: InspectedExpressionSummary[] | null,
  outErrors: ExpressionErrorInfo[] | null
): void {
  if (!group || depth > MAX_PROP_WALK_DEPTH) {
    return;
  }
  var count = 0;
  try {
    count = typeof group.numProperties === 'number' ? group.numProperties : 0;
  } catch (_cntErr) {
    count = 0;
  }
  if (count <= 0 || typeof group.property !== 'function') {
    return;
  }

  for (var i = 1; i <= count; i++) {
    var child: any = null;
    try {
      child = group.property(i);
    } catch (_getErr) {
      continue;
    }
    if (!child) {
      continue;
    }

    var childLabel = 'Prop_' + String(i);
    try {
      if (typeof child.name === 'string' && child.name.length > 0) {
        childLabel = child.name;
      } else if (typeof child.matchName === 'string' && child.matchName.length > 0) {
        childLabel = child.matchName;
      }
    } catch (_lblErr) {
      // Keep default label
    }

    var childPath = pathPrefix.length > 0 ? pathPrefix + ' > ' + childLabel : childLabel;

    if (isPropertyGroupNode(child)) {
      walkGroupExpressions(
        child,
        childPath,
        depth + 1,
        compName,
        layerIndex,
        layerName,
        outSummaries,
        outErrors
      );
    } else {
      var exprInfo = safeReadExprFields(child);
      if (
        outSummaries &&
        (exprInfo.expression.length > 0 || trimStr(exprInfo.expressionError).length > 0)
      ) {
        outSummaries.push({
          propertyPath: childPath,
          expression: exprInfo.expression,
          expressionEnabled: exprInfo.expressionEnabled,
          expressionError: exprInfo.expressionError
        });
      }
      if (outErrors && trimStr(exprInfo.expressionError).length > 0) {
        outErrors.push({
          comp: compName,
          layerIndex: layerIndex,
          layerName: layerName,
          propertyPath: childPath,
          expressionError: exprInfo.expressionError,
          expression: exprInfo.expression
        });
      }
    }
  }
}

function collectTransformInspect(
  layer: any,
  compTime: number,
  separated: boolean
): Record<string, InspectedProperty> {
  var result: Record<string, InspectedProperty> = {};
  var transform = getTransformGroup(layer);
  if (!transform) {
    return result;
  }

  var specs: Array<{ key: string; primary: string; fallback: string; altFallback?: string }> = [
    { key: 'ADBE Anchor Point', primary: 'ADBE Anchor Point', fallback: 'Anchor Point' },
    { key: 'ADBE Position', primary: 'ADBE Position', fallback: 'Position' },
    { key: 'ADBE Scale', primary: 'ADBE Scale', fallback: 'Scale' },
    { key: 'ADBE Orientation', primary: 'ADBE Orientation', fallback: 'Orientation' },
    { key: 'ADBE Rotate X', primary: 'ADBE Rotate X', fallback: 'X Rotation' },
    { key: 'ADBE Rotate Y', primary: 'ADBE Rotate Y', fallback: 'Y Rotation' },
    {
      key: 'ADBE Rotate Z',
      primary: 'ADBE Rotate Z',
      fallback: 'Rotation',
      altFallback: 'Z Rotation'
    },
    { key: 'ADBE Opacity', primary: 'ADBE Opacity', fallback: 'Opacity' }
  ];

  for (var i = 0; i < specs.length; i++) {
    var spec = specs[i];
    var prop = getProp(transform, spec.primary, spec.fallback);
    if (!prop && spec.altFallback) {
      prop = getProp(transform, spec.altFallback);
    }
    if (prop) {
      result[spec.key] = inspectSingleProperty(prop, spec.fallback, spec.key, compTime);
    }
  }

  if (separated) {
    var posProp = getProp(transform, 'ADBE Position', 'Position');
    var axisSpecs = [
      { key: 'ADBE Position_0', display: 'X Position' },
      { key: 'ADBE Position_1', display: 'Y Position' },
      { key: 'ADBE Position_2', display: 'Z Position' }
    ];
    for (var a = 0; a < axisSpecs.length; a++) {
      var axisSpec = axisSpecs[a];
      var axisProp = getSeparatedAxisProp(transform, posProp, axisSpec.key, axisSpec.display);
      if (axisProp) {
        result[axisSpec.key] = inspectSingleProperty(
          axisProp,
          axisSpec.display,
          axisSpec.key,
          compTime
        );
      }
    }
  }

  return result;
}

function collectEffectsInspect(
  layer: any,
  compTime: number,
  outExpressions?: InspectedExpressionSummary[]
): InspectedEffect[] {
  var effects: InspectedEffect[] = [];
  var parade = getProp(layer, 'ADBE Effect Parade', 'Effects');
  if (!parade || typeof parade.numProperties !== 'number' || typeof parade.property !== 'function') {
    return effects;
  }

  for (var i = 1; i <= parade.numProperties; i++) {
    var fx: any = null;
    try {
      fx = parade.property(i);
    } catch (_fxErr) {
      continue;
    }
    if (!fx) {
      continue;
    }

    var fxName = typeof fx.name === 'string' ? fx.name : 'Effect ' + String(i);
    var props: InspectedEffectProperty[] = [];
    var numFxProps = typeof fx.numProperties === 'number' ? fx.numProperties : 0;
    if (numFxProps > 0 && typeof fx.property === 'function') {
      for (var p = 1; p <= numFxProps; p++) {
        var fxProp: any = null;
        try {
          fxProp = fx.property(p);
        } catch (_pErr) {
          continue;
        }
        if (!fxProp || isPropertyGroupNode(fxProp)) {
          continue;
        }
        var inspected = inspectSingleProperty(
          fxProp,
          'Param_' + String(p),
          'Param_' + String(p),
          compTime
        );
        props.push({
          name: inspected.name,
          matchName: inspected.matchName,
          value: inspected.value,
          numKeys: inspected.numKeys,
          expression: inspected.expression,
          expressionError: inspected.expressionError
        });
        if (
          outExpressions &&
          (inspected.expression.length > 0 || trimStr(inspected.expressionError).length > 0)
        ) {
          var fxPath = 'Effects > ' + fxName + ' > ' + inspected.name;
          if (!hasSummaryPath(outExpressions, fxPath)) {
            outExpressions.push({
              propertyPath: fxPath,
              expression: inspected.expression,
              expressionEnabled: inspected.expressionEnabled,
              expressionError: inspected.expressionError
            });
          }
        }
      }
    }

    effects.push({
      index: i,
      name: fxName,
      matchName: typeof fx.matchName === 'string' ? fx.matchName : '',
      enabled: typeof fx.enabled === 'boolean' ? fx.enabled : true,
      properties: props
    });
  }

  return effects;
}

function hasSummaryPath(list: InspectedExpressionSummary[], pathStr: string): boolean {
  for (var i = 0; i < list.length; i++) {
    if (list[i].propertyPath === pathStr) {
      return true;
    }
  }
  return false;
}

/**
 * Read-only deep inspection of a single layer (transform, keyframes, effects, expressions).
 * Opens zero undo groups.
 */
export function inspectLayer(options?: InspectLayerOptions): string {
  var action = 'inspectLayer';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    var comp = resolveTargetComp(aeApp, options ? options.compName : undefined);
    var numLayers = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
    var layer: any = null;

    if (options && typeof options.layerIndex === 'number' && !isNaN(options.layerIndex)) {
      var idx = Math.floor(options.layerIndex);
      if (idx < 1 || idx > numLayers) {
        throw new Error('Layer index out of range: ' + String(options.layerIndex));
      }
      layer = typeof comp.layer === 'function' ? comp.layer(idx) : null;
      if (!layer) {
        throw new Error('Layer not found at index: ' + String(idx));
      }
    } else if (options && typeof options.layerName === 'string' && trimStr(options.layerName).length > 0) {
      var targetName = trimStr(options.layerName);
      for (var i = 1; i <= numLayers; i++) {
        var candidate = typeof comp.layer === 'function' ? comp.layer(i) : null;
        if (candidate && candidate.name === targetName) {
          layer = candidate;
          break;
        }
      }
      if (!layer) {
        throw new Error('Layer not found: ' + targetName);
      }
    } else {
      var selected = getSelectedLayers(comp);
      if (selected.length === 0) {
        throw new Error('No layer specified and no layers selected in active composition');
      }
      layer = selected[0];
    }

    var compName = typeof comp.name === 'string' ? comp.name : 'Comp';
    var compTime = typeof comp.time === 'number' ? comp.time : 0;
    var layerIdx = typeof layer.index === 'number' ? layer.index : 1;
    var layerName = typeof layer.name === 'string' ? layer.name : 'Layer ' + String(layerIdx);
    var separated = isDimensionsSeparated(layer);
    var transform = collectTransformInspect(layer, compTime, separated);
    var expressions: InspectedExpressionSummary[] = [];
    if (typeof layer.numProperties === 'number') {
      walkGroupExpressions(layer, '', 0, compName, layerIdx, layerName, expressions, null);
    }

    var effects = collectEffectsInspect(layer, compTime, expressions);

    // Also include transform expressions if layer lacks full PropertyGroup traversal (e.g. mocks)
    for (var tKey in transform) {
      if (Object.prototype.hasOwnProperty.call(transform, tKey)) {
        var tProp = transform[tKey];
        if (tProp.expression.length > 0 || trimStr(tProp.expressionError).length > 0) {
          var tPath = 'Transform > ' + tProp.name;
          if (!hasSummaryPath(expressions, tPath)) {
            expressions.push({
              propertyPath: tPath,
              expression: tProp.expression,
              expressionEnabled: tProp.expressionEnabled,
              expressionError: tProp.expressionError
            });
          }
        }
      }
    }

    var parentIdx: number | null = null;
    if (layer.parent && typeof layer.parent.index === 'number') {
      parentIdx = layer.parent.index;
    }

    var payload: LayerInspectPayload = {
      compName: compName,
      index: layerIdx,
      name: layerName,
      type: getLayerType(layer),
      selected: Boolean(layer.selected),
      enabled: typeof layer.enabled === 'boolean' ? layer.enabled : true,
      solo: Boolean(layer.solo),
      locked: Boolean(layer.locked),
      shy: Boolean(layer.shy),
      threeDLayer: Boolean(layer.threeDLayer),
      inPoint: typeof layer.inPoint === 'number' ? layer.inPoint : 0,
      outPoint: typeof layer.outPoint === 'number' ? layer.outPoint : 0,
      startTime: typeof layer.startTime === 'number' ? layer.startTime : 0,
      parentIndex: parentIdx,
      dimensionsSeparated: separated,
      bounds: getLayerBounds(layer, compTime),
      transform: transform,
      effects: effects,
      expressions: expressions
    };

    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}

/**
 * Evaluates arbitrary ExtendScript inside a single undo group ('AE MCP: eval_jsx' by default).
 * Attempts expression compilation first so bare expressions return values automatically,
 * falling back to statement-block compilation on compile/SyntaxError.
 */
export function evalJsx(code: string, undoLabel?: string): string {
  var resolvedLabel =
    typeof undoLabel === 'string' && trimStr(undoLabel).length > 0
      ? trimStr(undoLabel)
      : 'AE MCP: eval_jsx';

  return withUndoGroup('evalJsx', resolvedLabel, function (aeApp: any) {
    var trimmedCode = typeof code === 'string' ? trimStr(code) : '';
    if (trimmedCode.length === 0) {
      throw new Error('ExtendScript code cannot be empty');
    }

    var activeComp = getActiveComp(aeApp);
    var fn: any = null;
    try {
      fn = new Function('app', 'activeComp', 'return (' + trimmedCode + ')');
    } catch (_compileErr) {
      fn = new Function('app', 'activeComp', trimmedCode);
    }

    var rawResult = fn(aeApp, activeComp);
    var payload: EvalJsxPayload = {
      result: typeof rawResult === 'undefined' ? null : rawResult
    };
    return payload;
  });
}

/**
 * Renders a single composition frame to a PNG file (read-only, zero undo groups).
 * Clamps time strictly < comp.duration because AE saveFrameToPng rejects time === duration.
 */
export function captureFrame(options?: CaptureFrameOptions): string {
  var action = 'captureFrame';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    var comp = resolveTargetComp(aeApp, options ? options.compName : undefined);
    if (typeof comp.saveFrameToPng !== 'function') {
      throw new Error('Composition does not support saveFrameToPng()');
    }

    var duration = typeof comp.duration === 'number' && !isNaN(comp.duration) ? comp.duration : 0;
    var frameRate =
      typeof comp.frameRate === 'number' && comp.frameRate > 0 ? comp.frameRate : 24;
    var frameDuration = 1 / frameRate;

    var requestedTime = 0;
    if (options && typeof options.time === 'number') {
      requestedTime = options.time;
    } else if (typeof comp.time === 'number') {
      requestedTime = comp.time;
    }

    if (isNaN(requestedTime) || requestedTime < 0 || requestedTime > duration) {
      throw new Error(
        'Frame time out of range [0, ' + String(duration) + ']: ' + String(requestedTime)
      );
    }

    var targetTime = requestedTime;
    if (duration > 0 && targetTime >= duration) {
      targetTime = Math.max(0, duration - frameDuration);
    }

    var targetPath: string;
    if (options && typeof options.outputPath === 'string' && trimStr(options.outputPath).length > 0) {
      targetPath = trimStr(options.outputPath);
    } else {
      var tempDir =
        typeof Folder !== 'undefined' && Folder && Folder.temp && Folder.temp.fsName
          ? Folder.temp.fsName
          : '/tmp';
      targetPath = tempDir + '/ae_mcp_frame_' + String(nowMs()) + '.png';
    }

    if (typeof File === 'undefined') {
      throw new Error('ExtendScript File API is not available');
    }
    var outFile = new File(targetPath);
    if (outFile.parent && !outFile.parent.exists && typeof outFile.parent.create === 'function') {
      outFile.parent.create();
    }

    comp.saveFrameToPng(targetTime, outFile);

    // AE can flush saveFrameToPng asynchronously; poll briefly up to 500ms
    var waitedMs = 0;
    while (!outFile.exists && waitedMs < 500) {
      if (typeof $ !== 'undefined' && $ && typeof $.sleep === 'function') {
        $.sleep(50);
      }
      waitedMs += 50;
    }

    var resolvedPath =
      typeof outFile.fsName === 'string' && outFile.fsName.length > 0
        ? outFile.fsName
        : targetPath;
    if (!outFile.exists) {
      throw new Error('saveFrameToPng did not produce output file: ' + resolvedPath);
    }

    var payload: CaptureFramePayload = {
      compName: typeof comp.name === 'string' ? comp.name : 'Comp',
      time: targetTime,
      width: typeof comp.width === 'number' ? comp.width : 0,
      height: typeof comp.height === 'number' ? comp.height : 0,
      filePath: resolvedPath
    };
    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}

function hasErrorPath(list: ExpressionErrorInfo[], layerIdx: number, pathStr: string): boolean {
  for (var i = 0; i < list.length; i++) {
    if (list[i].layerIndex === layerIdx && list[i].propertyPath === pathStr) {
      return true;
    }
  }
  return false;
}

/**
 * Read-only scan for broken expressions across all layers of the target or active comp.
 * When no compName is provided and no active comp is open, returns an empty non-error payload.
 */
export function scanExpressionErrors(compName?: string): string {
  var action = 'scanExpressionErrors';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    var targetComp: any = null;
    if (typeof compName === 'string' && trimStr(compName).length > 0) {
      var requested = trimStr(compName);
      targetComp = findCompByName(aeApp, requested);
      if (!targetComp) {
        throw new Error('Composition not found: ' + requested);
      }
    } else {
      targetComp = getActiveComp(aeApp);
      if (!targetComp) {
        var emptyPayload: ExpressionScanPayload = {
          compName: null,
          scannedLayers: 0,
          errors: []
        };
        return makeResult(true, action, startMs, emptyPayload, null);
      }
    }

    var compLabel = typeof targetComp.name === 'string' ? targetComp.name : 'Comp';
    var numLayers = typeof targetComp.numLayers === 'number' ? targetComp.numLayers : 0;
    var scannedLayers = 0;
    var errors: ExpressionErrorInfo[] = [];

    for (var i = 1; i <= numLayers; i++) {
      var layer = typeof targetComp.layer === 'function' ? targetComp.layer(i) : null;
      if (!layer) {
        continue;
      }
      scannedLayers++;
      var layerIdx = typeof layer.index === 'number' ? layer.index : i;
      var layerName = typeof layer.name === 'string' ? layer.name : 'Layer ' + String(i);

      if (typeof layer.numProperties === 'number') {
        walkGroupExpressions(layer, '', 0, compLabel, layerIdx, layerName, null, errors);
      }

      // Fallback scan for transform & effect properties when layer.numProperties is absent (e.g. mocks)
      var transform = collectTransformInspect(
        layer,
        typeof targetComp.time === 'number' ? targetComp.time : 0,
        isDimensionsSeparated(layer)
      );
      for (var tKey in transform) {
        if (Object.prototype.hasOwnProperty.call(transform, tKey)) {
          var tProp = transform[tKey];
          if (trimStr(tProp.expressionError).length > 0) {
            var tPath = 'Transform > ' + tProp.name;
            if (!hasErrorPath(errors, layerIdx, tPath)) {
              errors.push({
                comp: compLabel,
                layerIndex: layerIdx,
                layerName: layerName,
                propertyPath: tPath,
                expressionError: tProp.expressionError,
                expression: tProp.expression
              });
            }
          }
        }
      }

      var effects = collectEffectsInspect(
        layer,
        typeof targetComp.time === 'number' ? targetComp.time : 0
      );
      for (var e = 0; e < effects.length; e++) {
        var fxItem = effects[e];
        for (var ep = 0; ep < fxItem.properties.length; ep++) {
          var fxProp = fxItem.properties[ep];
          if (trimStr(fxProp.expressionError).length > 0) {
            var fxPath = 'Effects > ' + fxItem.name + ' > ' + fxProp.name;
            if (!hasErrorPath(errors, layerIdx, fxPath)) {
              errors.push({
                comp: compLabel,
                layerIndex: layerIdx,
                layerName: layerName,
                propertyPath: fxPath,
                expressionError: fxProp.expressionError,
                expression: fxProp.expression
              });
            }
          }
        }
      }
    }

    var payload: ExpressionScanPayload = {
      compName: compLabel,
      scannedLayers: scannedLayers,
      errors: errors
    };
    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}
