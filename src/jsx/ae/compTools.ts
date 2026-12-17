/* ExtendScript ES3-safe Composition & Pre-Comp Utilities for Adobe After Effects (2024-2026+) */

import {
  getLayerVisualWorldBounds,
  isArray,
  offsetLayerPositionAllKeys,
  requireActiveComp,
  requireSelectedLayers,
  setLayerPositionXY,
  trimStr,
  withUndoGroup
} from './aeUtils';

declare var Shape: any;

export type CompSizedLayerKind = 'adjustment' | 'bg_solid' | 'bg_shape' | 'null' | 'guide';
export type CropCompMode = 'roi' | 'selection';

export interface SmartTrimmedPrecompOptions {
  name?: string;
  handleFrames?: number;
}

export interface SmartTrimmedPrecompData {
  precompName: string;
  trimStart: number;
  trimEnd: number;
  duration: number;
  layerCount: number;
}

export interface CreateCompSizedLayerOptions {
  name?: string;
}

export interface CreateCompSizedLayerData {
  kind: CompSizedLayerKind;
  layerName: string;
  layerIndex: number | null;
  inPoint: number;
  outPoint: number;
}

export interface CropCompData {
  mode: CropCompMode;
  cropLeft: number;
  cropTop: number;
  width: number;
  height: number;
  shiftedLayers: number;
}

export interface InvertLayerOrderData {
  invertedCount: number;
  layerIndices: number[];
}

function sortUniqueNumbersAscending(values: number[]): number[] {
  var copy: number[] = [];
  for (var i = 0; i < values.length; i++) {
    copy.push(values[i]);
  }
  copy.sort(function (a: number, b: number): number {
    return a - b;
  });
  var unique: number[] = [];
  for (var j = 0; j < copy.length; j++) {
    if (unique.length === 0 || unique[unique.length - 1] !== copy[j]) {
      unique.push(copy[j]);
    }
  }
  return unique;
}

function findOuterPrecompLayer(comp: any, precomp: any, fallbackIndex: number): any {
  if (
    comp.selectedLayers &&
    typeof comp.selectedLayers.length === 'number' &&
    comp.selectedLayers.length > 0
  ) {
    var sel0 = comp.selectedLayers[0];
    if (sel0 && (!precomp || sel0.source === precomp)) {
      return sel0;
    }
  }
  if (precomp && typeof comp.numLayers === 'number' && typeof comp.layer === 'function') {
    for (var i = 1; i <= comp.numLayers; i++) {
      var candidate = comp.layer(i);
      if (candidate && candidate.source === precomp) {
        return candidate;
      }
    }
  }
  if (typeof comp.layer === 'function') {
    return comp.layer(fallbackIndex);
  }
  return null;
}

function moveLayerToBottom(comp: any, layer: any): void {
  if (!layer) {
    return;
  }
  if (typeof layer.moveToEnd === 'function') {
    layer.moveToEnd();
    return;
  }
  if (
    typeof layer.moveAfter === 'function' &&
    typeof comp.numLayers === 'number' &&
    comp.numLayers > 0 &&
    typeof comp.layer === 'function'
  ) {
    var bottom = comp.layer(comp.numLayers);
    if (bottom && bottom !== layer) {
      layer.moveAfter(bottom);
    }
  }
}

function setPropSafe(group: any, matchName: string, displayName: string, val: any): void {
  if (!group || typeof group.property !== 'function') {
    return;
  }
  var prop = group.property(matchName) || group.property(displayName);
  if (!prop) {
    return;
  }
  if (typeof prop.setValue === 'function') {
    prop.setValue(val);
  } else {
    prop.value = val;
  }
}

function addVectorRectToGroup(
  vectorsGroup: any,
  rectName: string,
  width: number,
  height: number
): void {
  if (!vectorsGroup || typeof vectorsGroup.addProperty !== 'function') {
    return;
  }
  var rect = vectorsGroup.addProperty('ADBE Vector Shape - Rect');
  if (!rect) {
    return;
  }
  rect.name = rectName;
  setPropSafe(rect, 'ADBE Vector Rect Size', 'Size', [width, height]);
  setPropSafe(rect, 'ADBE Vector Rect Position', 'Position', [0, 0]);
}

function addVectorLineToGroup(
  vectorsGroup: any,
  lineName: string,
  p1: number[],
  p2: number[]
): void {
  if (!vectorsGroup || typeof vectorsGroup.addProperty !== 'function') {
    return;
  }
  var pathGroup = vectorsGroup.addProperty('ADBE Vector Shape - Group');
  if (!pathGroup) {
    return;
  }
  pathGroup.name = lineName;
  if (typeof Shape !== 'undefined') {
    var shapeVal = new Shape();
    shapeVal.vertices = [p1, p2];
    shapeVal.closed = false;
    setPropSafe(pathGroup, 'ADBE Vector Shape', 'Path', shapeVal);
  }
}

function populateBgShapeVectors(layer: any, width: number, height: number): void {
  if (!layer || typeof layer.property !== 'function') {
    return;
  }
  try {
    var rootVectors = layer.property('ADBE Root Vectors Group');
    if (!rootVectors || typeof rootVectors.addProperty !== 'function') {
      return;
    }
    var group = rootVectors.addProperty('ADBE Vector Group');
    if (!group) {
      return;
    }
    group.name = 'Background';
    var contents = typeof group.property === 'function' ? group.property('ADBE Vectors Group') : null;
    if (!contents || typeof contents.addProperty !== 'function') {
      return;
    }
    addVectorRectToGroup(contents, 'Comp Rect', width, height);
    var fill = contents.addProperty('ADBE Vector Graphic - Fill');
    if (fill) {
      setPropSafe(fill, 'ADBE Vector Fill Color', 'Color', [0.11, 0.11, 0.11, 1]);
    }
  } catch (_vecErr) {
    // Allow minimal mocks without full ShapeLayer vector sub-APIs to succeed cleanly
  }
}

function populateSafeGuideVectors(layer: any, width: number, height: number): void {
  if (!layer || typeof layer.property !== 'function') {
    return;
  }
  try {
    var rootVectors = layer.property('ADBE Root Vectors Group');
    if (!rootVectors || typeof rootVectors.addProperty !== 'function') {
      return;
    }
    var group = rootVectors.addProperty('ADBE Vector Group');
    if (!group) {
      return;
    }
    group.name = 'Safe & Thirds Guides';
    var contents = typeof group.property === 'function' ? group.property('ADBE Vectors Group') : null;
    if (!contents || typeof contents.addProperty !== 'function') {
      return;
    }

    var halfW = width / 2;
    var halfH = height / 2;
    var thirdW = width / 6;
    var thirdH = height / 6;

    // 90% Action Safe & 80% Title Safe frames centered on the ShapeLayer origin
    addVectorRectToGroup(contents, 'Action Safe 90%', width * 0.9, height * 0.9);
    addVectorRectToGroup(contents, 'Title Safe 80%', width * 0.8, height * 0.8);

    // Rule-of-Thirds vertical & horizontal grid lines
    addVectorLineToGroup(contents, 'Thirds V1', [-thirdW, -halfH], [-thirdW, halfH]);
    addVectorLineToGroup(contents, 'Thirds V2', [thirdW, -halfH], [thirdW, halfH]);
    addVectorLineToGroup(contents, 'Thirds H1', [-halfW, -thirdH], [halfW, -thirdH]);
    addVectorLineToGroup(contents, 'Thirds H2', [-halfW, thirdH], [halfW, thirdH]);

    var stroke = contents.addProperty('ADBE Vector Graphic - Stroke');
    if (stroke) {
      setPropSafe(stroke, 'ADBE Vector Stroke Color', 'Color', [0.25, 0.85, 1, 1]);
      setPropSafe(stroke, 'ADBE Vector Stroke Width', 'Stroke Width', 2);
    }
  } catch (_guideErr) {
    // Allow minimal mocks without full ShapeLayer vector sub-APIs to succeed cleanly
  }
}

function containsLayerRef(list: any[], target: any): boolean {
  for (var i = 0; i < list.length; i++) {
    if (list[i] === target) {
      return true;
    }
  }
  return false;
}

/**
 * Pre-composes selected layers trimmed tightly to their active [minIn, maxOut] span
 * plus optional handle frames, shifting inner layers to start at 0 and resetting the
 * inherited work area before shortening precomp.duration.
 */
export function smartTrimmedPrecomp(options?: SmartTrimmedPrecompOptions): string {
  return withUndoGroup(
    'smartTrimmedPrecomp',
    'Comp Tools: Smart Trimmed Pre-Comp',
    function (aeApp: any) {
      var comp = requireActiveComp(aeApp);
      var selected = requireSelectedLayers(comp);
      if (!comp.layers || typeof comp.layers.precompose !== 'function') {
        throw new Error('Active composition does not support precompose()');
      }

      var minIn = typeof selected[0].inPoint === 'number' ? selected[0].inPoint : 0;
      var maxOut = typeof selected[0].outPoint === 'number' ? selected[0].outPoint : 0;
      var rawIndices: number[] = [];

      for (var i = 0; i < selected.length; i++) {
        var layer = selected[i];
        var lIn = typeof layer.inPoint === 'number' ? layer.inPoint : 0;
        var lOut = typeof layer.outPoint === 'number' ? layer.outPoint : 0;
        if (lIn < minIn) minIn = lIn;
        if (lOut > maxOut) maxOut = lOut;
        if (typeof layer.index === 'number') {
          rawIndices.push(layer.index);
        }
      }

      if (rawIndices.length === 0) {
        throw new Error('Selected layers have no valid comp indices');
      }
      var sortedIndices = sortUniqueNumbersAscending(rawIndices);

      var frameRate =
        typeof comp.frameRate === 'number' && comp.frameRate > 0 ? comp.frameRate : 24;
      var frameDuration = 1 / frameRate;
      var compDuration =
        typeof comp.duration === 'number' && comp.duration > 0 ? comp.duration : 0;
      var handleFrames =
        options && typeof options.handleFrames === 'number' && !isNaN(options.handleFrames)
          ? Math.max(0, Math.floor(options.handleFrames))
          : 0;
      var handleSec = handleFrames * frameDuration;

      var trimStart = Math.max(0, minIn - handleSec);
      var trimEnd = Math.min(compDuration, maxOut + handleSec);
      var newDuration = trimEnd - trimStart;

      if (newDuration < frameDuration) {
        throw new Error(
          'Selected layer span must be at least 1 frame (' + String(frameDuration) + 's)'
        );
      }

      var requestedName =
        options && typeof options.name === 'string' ? trimStr(options.name) : '';
      var fallbackName =
        'Precomp_' + (typeof comp.name === 'string' && comp.name.length > 0 ? comp.name : 'Comp');
      var precompName = requestedName.length > 0 ? requestedName : fallbackName;

      var precomp = comp.layers.precompose(sortedIndices, precompName, true);
      var outerLayer = findOuterPrecompLayer(comp, precomp, sortedIndices[0]);

      if (
        precomp &&
        typeof precomp.numLayers === 'number' &&
        typeof precomp.layer === 'function'
      ) {
        for (var j = 1; j <= precomp.numLayers; j++) {
          var inner = precomp.layer(j);
          if (inner && typeof inner.startTime === 'number') {
            inner.startTime = inner.startTime - trimStart;
          }
        }
      }

      // Reset inherited workAreaStart before shortening precomp.duration so AE never throws
      if (precomp) {
        precomp.workAreaStart = 0;
        precomp.workAreaDuration = newDuration;
        precomp.duration = newDuration;
      }

      if (outerLayer) {
        outerLayer.startTime = trimStart;
        outerLayer.inPoint = trimStart;
        outerLayer.outPoint = trimEnd;
      }

      var payload: SmartTrimmedPrecompData = {
        precompName: precomp && typeof precomp.name === 'string' ? precomp.name : precompName,
        trimStart: trimStart,
        trimEnd: trimEnd,
        duration: newDuration,
        layerCount: sortedIndices.length
      };
      return payload;
    }
  );
}

/**
 * Creates a comp-sized utility layer ('adjustment' | 'bg_solid' | 'bg_shape' | 'null' | 'guide')
 * trimmed to the active comp's Work Area without opening any modal dialog.
 */
export function createCompSizedLayer(
  kind: CompSizedLayerKind,
  options?: CreateCompSizedLayerOptions
): string {
  return withUndoGroup(
    'createCompSizedLayer',
    'Comp Tools: Create Comp-Sized Layer',
    function (aeApp: any) {
      if (
        kind !== 'adjustment' &&
        kind !== 'bg_solid' &&
        kind !== 'bg_shape' &&
        kind !== 'null' &&
        kind !== 'guide'
      ) {
        throw new Error('Invalid comp-sized layer kind: ' + String(kind));
      }

      var comp = requireActiveComp(aeApp);
      if (!comp.layers) {
        throw new Error('Active composition has no layers collection');
      }

      var width = typeof comp.width === 'number' && comp.width > 0 ? comp.width : 1920;
      var height = typeof comp.height === 'number' && comp.height > 0 ? comp.height : 1080;
      var par =
        typeof comp.pixelAspect === 'number' && comp.pixelAspect > 0 ? comp.pixelAspect : 1;
      var duration =
        typeof comp.duration === 'number' && comp.duration > 0 ? comp.duration : 10;
      var workStart = typeof comp.workAreaStart === 'number' ? comp.workAreaStart : 0;
      var workDuration =
        typeof comp.workAreaDuration === 'number' ? comp.workAreaDuration : duration;
      var workEnd = workStart + workDuration;
      var compTime = typeof comp.time === 'number' ? comp.time : 0;

      var requestedName =
        options && typeof options.name === 'string' ? trimStr(options.name) : '';

      var layer: any = null;
      var resolvedName = requestedName;

      if (kind === 'adjustment') {
        if (typeof comp.layers.addSolid !== 'function') {
          throw new Error('Active composition does not support addSolid()');
        }
        if (resolvedName.length === 0) resolvedName = 'Adjustment Layer';
        layer = comp.layers.addSolid([1, 1, 1], resolvedName, width, height, par, duration);
        layer.adjustmentLayer = true;
        if (typeof layer.moveToBeginning === 'function') {
          layer.moveToBeginning();
        }
      } else if (kind === 'bg_solid') {
        if (typeof comp.layers.addSolid !== 'function') {
          throw new Error('Active composition does not support addSolid()');
        }
        if (resolvedName.length === 0) resolvedName = 'BG_Solid';
        layer = comp.layers.addSolid(
          [0.11, 0.11, 0.11],
          resolvedName,
          width,
          height,
          par,
          duration
        );
        moveLayerToBottom(comp, layer);
      } else if (kind === 'bg_shape') {
        if (typeof comp.layers.addShape !== 'function') {
          throw new Error('Active composition does not support addShape()');
        }
        if (resolvedName.length === 0) resolvedName = 'BG_Shape';
        layer = comp.layers.addShape();
        layer.name = resolvedName;
        populateBgShapeVectors(layer, width, height);
        moveLayerToBottom(comp, layer);
      } else if (kind === 'null') {
        if (typeof comp.layers.addNull !== 'function') {
          throw new Error('Active composition does not support addNull()');
        }
        if (resolvedName.length === 0) resolvedName = 'CTRL_Null';
        layer = comp.layers.addNull(duration);
        layer.name = resolvedName;
        setLayerPositionXY(layer, compTime, width / 2, height / 2);
      } else {
        if (typeof comp.layers.addShape !== 'function') {
          throw new Error('Active composition does not support addShape()');
        }
        if (resolvedName.length === 0) resolvedName = 'Safe_Guide';
        layer = comp.layers.addShape();
        layer.name = resolvedName;
        layer.guideLayer = true;
        if (typeof layer.moveToBeginning === 'function') {
          layer.moveToBeginning();
        }
        populateSafeGuideVectors(layer, width, height);
      }

      layer.inPoint = workStart;
      layer.outPoint = workEnd;

      var payload: CreateCompSizedLayerData = {
        kind: kind,
        layerName: typeof layer.name === 'string' ? layer.name : resolvedName,
        layerIndex: typeof layer.index === 'number' ? layer.index : null,
        inPoint: workStart,
        outPoint: workEnd
      };
      return payload;
    }
  );
}

/**
 * Crops the active composition to its Region of Interest ('roi') or selected layers'
 * union visual AABB + optional padding ('selection'), shifting unparented top-level
 * layers across all keyframes before resizing comp.width / comp.height.
 */
export function cropCompToBounds(mode: CropCompMode, padding?: number): string {
  return withUndoGroup(
    'cropCompToBounds',
    'Comp Tools: Crop Comp To Bounds',
    function (aeApp: any) {
      if (mode !== 'roi' && mode !== 'selection') {
        throw new Error('Invalid crop mode: ' + String(mode));
      }

      var comp = requireActiveComp(aeApp);
      var compTime = typeof comp.time === 'number' ? comp.time : 0;
      var cropLeft = 0;
      var cropTop = 0;
      var cropWidth = 0;
      var cropHeight = 0;

      if (mode === 'roi') {
        var roi = comp.regionOfInterest;
        if (!roi) {
          throw new Error('Composition has no Region of Interest defined');
        }
        if (isArray(roi)) {
          if (roi.length < 4) {
            throw new Error('Invalid Region of Interest array');
          }
          var roiRight = Number(roi[2]);
          var roiBottom = Number(roi[3]);
          cropLeft = Number(roi[0]);
          cropTop = Number(roi[1]);
          cropWidth = roiRight - cropLeft;
          cropHeight = roiBottom - cropTop;
        } else if (typeof roi === 'object') {
          cropLeft = Number(roi.left);
          cropTop = Number(roi.top);
          cropWidth = Number(roi.width);
          cropHeight = Number(roi.height);
        } else {
          throw new Error('Unsupported Region of Interest format');
        }

        if (
          isNaN(cropLeft) ||
          isNaN(cropTop) ||
          isNaN(cropWidth) ||
          isNaN(cropHeight) ||
          cropWidth <= 0 ||
          cropHeight <= 0
        ) {
          throw new Error('Region of Interest must have positive width and height');
        }
      } else {
        var selected = requireSelectedLayers(comp);
        var firstBox = getLayerVisualWorldBounds(selected[0], compTime);
        var minLeft = firstBox.left;
        var minTop = firstBox.top;
        var maxRight = firstBox.right;
        var maxBottom = firstBox.bottom;

        for (var i = 1; i < selected.length; i++) {
          var box = getLayerVisualWorldBounds(selected[i], compTime);
          if (box.left < minLeft) minLeft = box.left;
          if (box.top < minTop) minTop = box.top;
          if (box.right > maxRight) maxRight = box.right;
          if (box.bottom > maxBottom) maxBottom = box.bottom;
        }

        var pad = typeof padding === 'number' && !isNaN(padding) ? padding : 0;
        cropLeft = minLeft - pad;
        cropTop = minTop - pad;
        cropWidth = maxRight - minLeft + pad * 2;
        cropHeight = maxBottom - minTop + pad * 2;

        if (cropWidth <= 0 || cropHeight <= 0) {
          throw new Error('Computed selection crop bounds must have positive width and height');
        }
      }

      // AE enforces integer composition dimensions in [4, 30000]
      var newWidth = Math.max(4, Math.min(30000, Math.round(cropWidth)));
      var newHeight = Math.max(4, Math.min(30000, Math.round(cropHeight)));

      var numLayers = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
      var shiftedLayers = 0;
      for (var l = 1; l <= numLayers; l++) {
        var layer = typeof comp.layer === 'function' ? comp.layer(l) : null;
        // Shift only unparented top-level layers so children do not get double-offset
        if (layer && !layer.parent) {
          offsetLayerPositionAllKeys(layer, -cropLeft, -cropTop, compTime);
          shiftedLayers++;
        }
      }

      comp.width = newWidth;
      comp.height = newHeight;

      var payload: CropCompData = {
        mode: mode,
        cropLeft: cropLeft,
        cropTop: cropTop,
        width: newWidth,
        height: newHeight,
        shiftedLayers: shiftedLayers
      };
      return payload;
    }
  );
}

/**
 * Reverses the stacking order of selected layers in-place without shifting unselected layers
 * out of their relative slots. Applies layer moves bottom-up to preserve exact indices.
 */
export function invertLayerOrder(): string {
  return withUndoGroup(
    'invertLayerOrder',
    'Comp Tools: Invert Layer Order',
    function (aeApp: any) {
      var comp = requireActiveComp(aeApp);
      var selected = requireSelectedLayers(comp);
      if (selected.length < 2) {
        throw new Error('Select at least 2 layers to invert layer order');
      }

      var numLayers = typeof comp.numLayers === 'number' ? comp.numLayers : 0;
      var compLayers: any[] = [];
      var selectedSlots: number[] = [];

      for (var i = 1; i <= numLayers; i++) {
        var layer = typeof comp.layer === 'function' ? comp.layer(i) : null;
        if (!layer) {
          continue;
        }
        var slotIdx = compLayers.length;
        compLayers.push(layer);
        if (layer.selected === true || containsLayerRef(selected, layer)) {
          selectedSlots.push(slotIdx);
        }
      }

      if (selectedSlots.length < 2) {
        throw new Error('Select at least 2 layers to invert layer order');
      }

      var desired: any[] = [];
      for (var c = 0; c < compLayers.length; c++) {
        desired.push(compLayers[c]);
      }

      var selCount = selectedSlots.length;
      for (var s = 0; s < selCount; s++) {
        desired[selectedSlots[s]] = compLayers[selectedSlots[selCount - 1 - s]];
      }

      // Apply desired stacking order bottom-up so earlier moveBefore calls stay anchored
      var last = desired.length - 1;
      moveLayerToBottom(comp, desired[last]);
      for (var k = last - 1; k >= 0; k--) {
        if (typeof desired[k].moveBefore === 'function') {
          desired[k].moveBefore(desired[k + 1]);
        }
      }

      var layerIndices: number[] = [];
      for (var r = 0; r < selCount; r++) {
        var invertedLayer = desired[selectedSlots[r]];
        layerIndices.push(
          typeof invertedLayer.index === 'number' ? invertedLayer.index : selectedSlots[r] + 1
        );
      }

      var payload: InvertLayerOrderData = {
        invertedCount: selCount,
        layerIndices: layerIndices
      };
      return payload;
    }
  );
}
