/* ExtendScript ES3-safe Shared Helpers for Adobe After Effects (2024-2026+) */

declare var app: any;
declare var CompItem: any;
declare var AVLayer: any;
declare var TextLayer: any;
declare var ShapeLayer: any;
declare var CameraLayer: any;
declare var LightLayer: any;

export type AnchorGridPosition =
  | "tl"
  | "tc"
  | "tr"
  | "ml"
  | "mc"
  | "mr"
  | "bl"
  | "bc"
  | "br"
  | "bottom";

export interface EvalErrorInfo {
  message: string;
  name?: string;
  line?: number;
}

export interface EvalResult<T = unknown> {
  ok: boolean;
  action: string;
  durationMs: number;
  data: T | null;
  error: EvalErrorInfo | null;
}

export interface LayerBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface WorldBounds extends LayerBounds {
  right: number;
  bottom: number;
  centerX: number;
  centerY: number;
}

/**
 * 2D affine matrix represented as a 6-tuple [a, b, c, d, tx, ty] mapping (x, y) to:
 *   x' = a * x + c * y + tx
 *   y' = b * x + d * y + ty
 */
export type Matrix2D = [number, number, number, number, number, number];

var MAX_PARENT_DEPTH = 64;

/**
 * Returns the current epoch time in milliseconds using ES3-compatible Date API.
 */
export function nowMs(): number {
  return new Date().getTime();
}

/**
 * Checks whether a value is a JS Array without relying on ES5 Array.isArray.
 */
export function isArray(value: any): boolean {
  return Object.prototype.toString.call(value) === "[object Array]";
}

/**
 * Trims leading and trailing whitespace using ES3 regex (String.prototype.trim is ES5).
 */
export function trimStr(value: string): string {
  return value.replace(/^\s+|\s+$/g, "");
}

/**
 * Pads non-negative single-digit integers with a leading zero (e.g. 1 -> "01").
 */
export function padTwoDigits(n: number): string {
  if (n >= 0 && n < 10) {
    return "0" + String(n);
  }
  return String(n);
}

/**
 * Escapes a string into a valid JSON string literal in pure ES3.
 */
export function escapeJsonString(str: string): string {
  var out = '"';
  for (var i = 0; i < str.length; i++) {
    var ch = str.charAt(i);
    var code = str.charCodeAt(i);
    if (ch === '"') {
      out += '\\"';
    } else if (ch === "\\") {
      out += "\\\\";
    } else if (ch === "\b") {
      out += "\\b";
    } else if (ch === "\f") {
      out += "\\f";
    } else if (ch === "\n") {
      out += "\\n";
    } else if (ch === "\r") {
      out += "\\r";
    } else if (ch === "\t") {
      out += "\\t";
    } else if (code < 0x20) {
      var hex = code.toString(16);
      out += "\\u" + (hex.length < 2 ? "000" + hex : "00" + hex);
    } else {
      out += ch;
    }
  }
  out += '"';
  return out;
}

/**
 * Pure ES3 JSON serializer fallback for AE ExtendScript (which lacks native JSON).
 * Enforces a recursion depth cap (8), per-object key cap (200), cycle detection,
 * and per-property try/catch guards so returning AE host objects never crashes.
 */
export function serializeEs3(value: any, seen: any[], depth?: number): string {
  var currentDepth = typeof depth === "number" ? depth : 0;

  if (value === null || typeof value === "undefined") {
    return "null";
  }
  var t = typeof value;
  if (t === "boolean") {
    return value ? "true" : "false";
  }
  if (t === "number") {
    return isFinite(value) ? String(value) : "null";
  }
  if (t === "string") {
    return escapeJsonString(value);
  }
  if (t === "function") {
    return "null";
  }

  if (currentDepth > 8) {
    return '"[MaxDepth]"';
  }

  for (var s = 0; s < seen.length; s++) {
    if (seen[s] === value) {
      return '"[Circular]"';
    }
  }
  seen.push(value);

  var result: string;
  if (isArray(value)) {
    var items: string[] = [];
    var arrLen = typeof value.length === "number" ? value.length : 0;
    for (var i = 0; i < arrLen; i++) {
      var item: any;
      try {
        item = value[i];
      } catch (_itemErr) {
        items.push("null");
        continue;
      }
      if (typeof item === "undefined" || typeof item === "function") {
        items.push("null");
      } else {
        items.push(serializeEs3(item, seen, currentDepth + 1));
      }
    }
    result = "[" + items.join(",") + "]";
  } else {
    var pairs: string[] = [];
    var keyCount = 0;
    try {
      for (var key in value) {
        var hasOwn = false;
        try {
          hasOwn = Object.prototype.hasOwnProperty.call(value, key);
        } catch (_hasErr) {
          hasOwn = true;
        }
        if (!hasOwn) {
          continue;
        }
        if (keyCount >= 200) {
          break;
        }
        keyCount++;

        var propVal: any;
        try {
          propVal = value[key];
        } catch (_propErr) {
          continue;
        }
        if (typeof propVal !== "undefined" && typeof propVal !== "function") {
          pairs.push(
            escapeJsonString(String(key)) +
              ":" +
              serializeEs3(propVal, seen, currentDepth + 1),
          );
        }
      }
      result = "{" + pairs.join(",") + "}";
    } catch (_iterErr) {
      result = escapeJsonString(String(value));
    }
  }

  seen.pop();
  return result;
}

/**
 * Serializes any JS/ExtendScript value to JSON, falling back to serializeEs3 if JSON
 * is absent (AE ES3) or throws on circular/host objects.
 */
export function toJson(value: any): string {
  if (
    typeof JSON !== "undefined" &&
    JSON &&
    typeof JSON.stringify === "function"
  ) {
    try {
      var jsonStr = JSON.stringify(value);
      if (typeof jsonStr === "string") {
        return jsonStr;
      }
    } catch (_e) {
      // Fall through to guarded ES3 serializer
    }
  }
  return serializeEs3(value, [], 0);
}

/**
 * Converts a thrown JS/ExtendScript error into a structured EvalErrorInfo record.
 */
export function formatError(err: any): EvalErrorInfo {
  if (err && typeof err === "object") {
    var info: EvalErrorInfo = {
      message: typeof err.message === "string" ? err.message : String(err),
    };
    if (typeof err.name === "string") {
      info.name = err.name;
    }
    if (typeof err.line === "number") {
      info.line = err.line;
    }
    return info;
  }
  return {
    message:
      typeof err === "string"
        ? err
        : String(err || "Unknown ExtendScript error"),
  };
}

/**
 * Builds the single batched JSON string returned across the CEP evalScript bridge.
 */
export function makeResult<T>(
  ok: boolean,
  action: string,
  startMs: number,
  data: T | null,
  error: EvalErrorInfo | null,
): string {
  var payload: EvalResult<T> = {
    ok: ok,
    action: action,
    durationMs: nowMs() - startMs,
    data: data,
    error: error,
  };
  return toJson(payload);
}

/**
 * Safely returns the global After Effects application object, or null outside AE.
 */
export function getAeApp(): any {
  if (typeof app !== "undefined" && app) {
    return app;
  }
  return null;
}

/**
 * Determines whether an item is an AE CompItem (supporting both native instanceof and mocks).
 */
export function isCompItem(item: any): boolean {
  if (!item || typeof item !== "object") {
    return false;
  }
  if (typeof CompItem !== "undefined" && item instanceof CompItem) {
    return true;
  }
  return (
    typeof item.numLayers === "number" &&
    typeof item.layer === "function" &&
    typeof item.layers !== "undefined"
  );
}

/**
 * Returns the active CompItem if one is open, or null otherwise (never throws).
 */
export function getActiveComp(aeApp: any): any {
  if (!aeApp || !aeApp.project) {
    return null;
  }
  var item = aeApp.project.activeItem;
  if (!isCompItem(item)) {
    return null;
  }
  return item;
}

/**
 * Validates and returns the active CompItem, throwing a descriptive error if none is open.
 */
export function requireActiveComp(aeApp: any): any {
  if (!aeApp || !aeApp.project) {
    throw new Error("No active After Effects project");
  }
  var item = aeApp.project.activeItem;
  if (!isCompItem(item)) {
    throw new Error("No active composition selected");
  }
  return item;
}

/**
 * Collects currently selected layers from a composition into a plain ES3 array.
 */
export function getSelectedLayers(comp: any): any[] {
  var result: any[] = [];
  var sel = comp && comp.selectedLayers;
  if (!sel || typeof sel.length !== "number") {
    return result;
  }
  for (var i = 0; i < sel.length; i++) {
    if (sel[i]) {
      result.push(sel[i]);
    }
  }
  return result;
}

/**
 * Validates that at least one layer is selected in the composition and returns them.
 */
export function requireSelectedLayers(comp: any): any[] {
  var result = getSelectedLayers(comp);
  if (result.length === 0) {
    throw new Error("No layers selected in active composition");
  }
  return result;
}

/**
 * Searches the active AE project for a CompItem matching the trimmed name.
 */
export function findCompByName(aeApp: any, compName: string): any {
  if (!aeApp || !aeApp.project || typeof compName !== "string") {
    return null;
  }
  var targetName = trimStr(compName);
  if (targetName.length === 0) {
    return null;
  }
  var project = aeApp.project;
  if (
    typeof project.numItems === "number" &&
    typeof project.item === "function"
  ) {
    for (var i = 1; i <= project.numItems; i++) {
      var item = project.item(i);
      if (isCompItem(item) && item.name === targetName) {
        return item;
      }
    }
  }
  var activeItem = project.activeItem;
  if (isCompItem(activeItem) && activeItem.name === targetName) {
    return activeItem;
  }
  return null;
}

/**
 * Executes a mutating operation inside a single paired app.beginUndoGroup / endUndoGroup.
 * Opens the undo group before validation and closes it in finally so AE's undo stack
 * stays balanced even if validation fails or an AE API throws mid-operation.
 */
export function withUndoGroup<T>(
  action: string,
  undoLabel: string,
  fn: (aeApp: any) => T,
): string {
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: "After Effects app object is not available",
      name: "ReferenceError",
    });
  }

  var undoOpened = false;
  try {
    if (typeof aeApp.beginUndoGroup === "function") {
      aeApp.beginUndoGroup(undoLabel);
      undoOpened = true;
    }
    var data = fn(aeApp);
    return makeResult(true, action, startMs, data, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  } finally {
    if (undoOpened && typeof aeApp.endUndoGroup === "function") {
      aeApp.endUndoGroup();
    }
  }
}

/**
 * Resolves a layer's Transform property group safely.
 */
export function getTransformGroup(layer: any): any {
  if (!layer) {
    return null;
  }
  if (layer.transform) {
    return layer.transform;
  }
  if (typeof layer.property === "function") {
    return layer.property("ADBE Transform Group");
  }
  return null;
}

/**
 * Looks up a property by primary matchName with an optional display-name fallback.
 */
export function getProp(group: any, primary: string, fallback?: string): any {
  if (!group || typeof group.property !== "function") {
    return null;
  }
  var prop = group.property(primary);
  if (!prop && fallback) {
    prop = group.property(fallback);
  }
  return prop || null;
}

/**
 * Reads a property's value at a specific comp time without applying expressions (preExpression=false
 * evaluates final value, matching AE transform math).
 */
export function readPropValue(prop: any, time: number): any {
  if (!prop) {
    return null;
  }
  if (typeof prop.valueAtTime === "function") {
    return prop.valueAtTime(time, false);
  }
  return prop.value;
}

/**
 * Writes a property value safely: uses setValueAtTime when keyframed (numKeys > 0)
 * so existing keyframes are never silently overwritten or ignored.
 */
export function writePropValue(prop: any, time: number, value: any): void {
  if (!prop) {
    return;
  }
  if (
    typeof prop.numKeys === "number" &&
    prop.numKeys > 0 &&
    typeof prop.setValueAtTime === "function"
  ) {
    prop.setValueAtTime(time, value);
  } else if (typeof prop.setValue === "function") {
    prop.setValue(value);
  } else {
    prop.value = value;
  }
}

/**
 * Looks up a separated position axis property (ADBE Position_0/1/2) on transform or posProp.
 */
export function getSeparatedAxisProp(
  transform: any,
  posProp: any,
  matchName: string,
  displayName: string,
): any {
  var axis = getProp(transform, matchName, displayName);
  if (!axis && posProp) {
    axis = getProp(posProp, matchName, displayName);
  }
  return axis;
}

/**
 * Returns true if the layer has Separate Dimensions enabled on its Position property.
 */
export function isDimensionsSeparated(layer: any): boolean {
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  return Boolean(posProp && posProp.dimensionsSeparated === true);
}

/**
 * Reads a layer's [x, y] or [x, y, z] position at `time`, handling dimensionsSeparated axes.
 */
export function getLayerPosition(layer: any, time: number): number[] {
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  if (!posProp) {
    return [0, 0];
  }
  if (posProp.dimensionsSeparated === true) {
    var xProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_0",
      "X Position",
    );
    var yProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_1",
      "Y Position",
    );
    var zProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_2",
      "Z Position",
    );
    var px = xProp ? Number(readPropValue(xProp, time)) || 0 : 0;
    var py = yProp ? Number(readPropValue(yProp, time)) || 0 : 0;
    if (zProp) {
      var pzRaw = readPropValue(zProp, time);
      if (typeof pzRaw === "number" && !isNaN(pzRaw)) {
        return [px, py, pzRaw];
      }
    }
    return [px, py];
  }
  var val = readPropValue(posProp, time);
  if (!val || typeof val.length !== "number") {
    return [0, 0];
  }
  var x = typeof val[0] === "number" && !isNaN(val[0]) ? val[0] : 0;
  var y = typeof val[1] === "number" && !isNaN(val[1]) ? val[1] : 0;
  if (val.length >= 3 && typeof val[2] === "number" && !isNaN(val[2])) {
    return [x, y, val[2]];
  }
  return [x, y];
}

/**
 * Sets a layer's XY position at `time` while preserving Z (for 3D layers) and respecting
 * dimensionsSeparated and keyframed Position properties.
 */
export function setLayerPositionXY(
  layer: any,
  time: number,
  x: number,
  y: number,
): void {
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  if (!posProp) {
    return;
  }
  if (posProp.dimensionsSeparated === true) {
    var xProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_0",
      "X Position",
    );
    var yProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_1",
      "Y Position",
    );
    if (xProp) {
      writePropValue(xProp, time, x);
    }
    if (yProp) {
      writePropValue(yProp, time, y);
    }
    return;
  }
  var cur = readPropValue(posProp, time);
  if (cur && cur.length >= 3 && typeof cur[2] === "number" && !isNaN(cur[2])) {
    writePropValue(posProp, time, [x, y, cur[2]]);
  } else {
    writePropValue(posProp, time, [x, y]);
  }
}

/**
 * Offsets a layer's XY position by (dx, dy) at `time`, preserving Z and dimensionsSeparated.
 * When `useWorldSpace` is true (default), converts world-space (dx, dy) into parent-local
 * space via worldToParentDelta(); pass false when offsetting in parent-local coordinates
 * (e.g., moveAnchorGrid compensation).
 */
export function offsetLayerPosition(
  layer: any,
  time: number,
  dx: number,
  dy: number,
  useWorldSpace?: boolean,
): void {
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  if (!posProp) {
    return;
  }
  var localDx = dx;
  var localDy = dy;
  if (useWorldSpace !== false && layer && layer.parent) {
    var delta = worldToParentDelta(layer, time, dx, dy);
    localDx = delta[0];
    localDy = delta[1];
  }
  if (posProp.dimensionsSeparated === true) {
    var xProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_0",
      "X Position",
    );
    var yProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_1",
      "Y Position",
    );
    if (xProp) {
      var curX = Number(readPropValue(xProp, time)) || 0;
      writePropValue(xProp, time, curX + localDx);
    }
    if (yProp) {
      var curY = Number(readPropValue(yProp, time)) || 0;
      writePropValue(yProp, time, curY + localDy);
    }
    return;
  }
  var cur = readPropValue(posProp, time);
  var curPx = cur && typeof cur[0] === "number" && !isNaN(cur[0]) ? cur[0] : 0;
  var curPy = cur && typeof cur[1] === "number" && !isNaN(cur[1]) ? cur[1] : 0;
  if (cur && cur.length >= 3 && typeof cur[2] === "number" && !isNaN(cur[2])) {
    writePropValue(posProp, time, [curPx + localDx, curPy + localDy, cur[2]]);
  } else {
    writePropValue(posProp, time, [curPx + localDx, curPy + localDy]);
  }
}

function offsetSeparatedAxisAllKeys(
  layer: any,
  prop: any,
  axisIndex: number,
  worldDx: number,
  worldDy: number,
  fallbackTime: number,
  useWorldSpace: boolean,
): void {
  if (!prop) {
    return;
  }
  var numKeys = typeof prop.numKeys === "number" ? prop.numKeys : 0;
  if (numKeys > 0) {
    for (var k = 1; k <= numKeys; k++) {
      var keyTime =
        typeof prop.keyTime === "function" ? prop.keyTime(k) : fallbackTime;
      var delta = 0;
      if (useWorldSpace && layer && layer.parent) {
        delta = worldToParentDelta(layer, keyTime, worldDx, worldDy)[axisIndex];
      } else if (axisIndex === 0) {
        delta = worldDx;
      } else {
        delta = worldDy;
      }
      var keyVal =
        typeof prop.keyValue === "function" ? prop.keyValue(k) : prop.value;
      var nextVal = (Number(keyVal) || 0) + delta;
      if (typeof prop.setValueAtKey === "function") {
        prop.setValueAtKey(k, nextVal);
      } else if (typeof prop.setValueAtTime === "function") {
        prop.setValueAtTime(keyTime, nextVal);
      }
    }
    return;
  }
  var staticDelta = 0;
  if (useWorldSpace && layer && layer.parent) {
    staticDelta = worldToParentDelta(layer, fallbackTime, worldDx, worldDy)[axisIndex];
  } else if (axisIndex === 0) {
    staticDelta = worldDx;
  } else {
    staticDelta = worldDy;
  }
  var cur = Number(readPropValue(prop, fallbackTime)) || 0;
  writePropValue(prop, fallbackTime, cur + staticDelta);
}

/**
 * Offsets a layer's XY position across all keyframes (1..numKeys) or its static value.
 * Preserves Z and respects dimensionsSeparated (ADBE Position_0 / ADBE Position_1).
 * When `useWorldSpace` is true (default), evaluates worldToParentDelta() at each keyframe's
 * keyTime so animated parent transforms are inverted accurately per keyframe.
 */
export function offsetLayerPositionAllKeys(
  layer: any,
  dx: number,
  dy: number,
  fallbackTime?: number,
  useWorldSpace?: boolean,
): void {
  var t = typeof fallbackTime === "number" ? fallbackTime : 0;
  var worldSpace = useWorldSpace !== false;
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  if (!posProp) {
    return;
  }
  if (posProp.dimensionsSeparated === true) {
    var xProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_0",
      "X Position",
    );
    var yProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_1",
      "Y Position",
    );
    offsetSeparatedAxisAllKeys(layer, xProp, 0, dx, dy, t, worldSpace);
    offsetSeparatedAxisAllKeys(layer, yProp, 1, dx, dy, t, worldSpace);
    return;
  }

  var numKeys = typeof posProp.numKeys === "number" ? posProp.numKeys : 0;
  if (numKeys > 0) {
    for (var k = 1; k <= numKeys; k++) {
      var keyTime =
        typeof posProp.keyTime === "function" ? posProp.keyTime(k) : t;
      var deltaXY: [number, number] =
        worldSpace && layer && layer.parent
          ? worldToParentDelta(layer, keyTime, dx, dy)
          : [dx, dy];
      var val =
        typeof posProp.keyValue === "function"
          ? posProp.keyValue(k)
          : posProp.value;
      var px = val && typeof val[0] === "number" && !isNaN(val[0]) ? val[0] : 0;
      var py = val && typeof val[1] === "number" && !isNaN(val[1]) ? val[1] : 0;
      var nextVal: number[] =
        val && val.length >= 3 && typeof val[2] === "number" && !isNaN(val[2])
          ? [px + deltaXY[0], py + deltaXY[1], val[2]]
          : [px + deltaXY[0], py + deltaXY[1]];
      if (typeof posProp.setValueAtKey === "function") {
        posProp.setValueAtKey(k, nextVal);
      } else if (typeof posProp.setValueAtTime === "function") {
        posProp.setValueAtTime(keyTime, nextVal);
      }
    }
    return;
  }

  offsetLayerPosition(layer, t, dx, dy, worldSpace);
}

/**
 * Reads layer bounds using sourceRectAtTime(time, false) when non-empty,
 * falling back to layer.width / layer.height for Null, Camera, Light, or zero-rect layers.
 */
export function getLayerBounds(layer: any, time: number): LayerBounds {
  if (layer && typeof layer.sourceRectAtTime === "function") {
    try {
      var rect = layer.sourceRectAtTime(time, false);
      if (
        rect &&
        typeof rect.width === "number" &&
        typeof rect.height === "number" &&
        (rect.width > 0 || rect.height > 0)
      ) {
        return {
          left: typeof rect.left === "number" ? rect.left : 0,
          top: typeof rect.top === "number" ? rect.top : 0,
          width: rect.width,
          height: rect.height,
        };
      }
    } catch (_err) {
      // Fallback to layer width/height for non-AV layers
    }
  }
  return {
    left: 0,
    top: 0,
    width: layer && typeof layer.width === "number" ? layer.width : 0,
    height: layer && typeof layer.height === "number" ? layer.height : 0,
  };
}

/**
 * Reads a layer's [scaleX, scaleY] percentage values at `time` (defaults to [100, 100]).
 */
export function readLayerScale(transform: any, time: number): number[] {
  var scaleProp = getProp(transform, "ADBE Scale", "Scale");
  var val = readPropValue(scaleProp, time);
  if (!val || typeof val.length !== "number") {
    return [100, 100];
  }
  var sx = typeof val[0] === "number" && !isNaN(val[0]) ? val[0] : 100;
  var sy = typeof val[1] === "number" && !isNaN(val[1]) ? val[1] : 100;
  return [sx, sy];
}

/**
 * Reads a layer's 2D Z-Rotation angle in degrees at `time` (defaults to 0).
 */
export function readLayerRotationZ(transform: any, time: number): number {
  var rotProp = getProp(transform, "ADBE Rotate Z", "Rotation");
  if (!rotProp) {
    rotProp = getProp(transform, "Z Rotation");
  }
  if (!rotProp) {
    return 0;
  }
  var val = readPropValue(rotProp, time);
  return typeof val === "number" && !isNaN(val) ? val : 0;
}

/**
 * Reads a layer's Anchor Point at `time` (preserving 3D Z when present).
 */
export function readAnchorPoint(transform: any, time: number): number[] {
  var anchorProp = getProp(transform, "ADBE Anchor Point", "Anchor Point");
  var val = readPropValue(anchorProp, time);
  if (!val || typeof val.length !== "number") {
    return [0, 0];
  }
  var ax = typeof val[0] === "number" && !isNaN(val[0]) ? val[0] : 0;
  var ay = typeof val[1] === "number" && !isNaN(val[1]) ? val[1] : 0;
  if (val.length >= 3 && typeof val[2] === "number" && !isNaN(val[2])) {
    return [ax, ay, val[2]];
  }
  return [ax, ay];
}

function containsObjRef(list: any[], target: any): boolean {
  for (var i = 0; i < list.length; i++) {
    if (list[i] === target) {
      return true;
    }
  }
  return false;
}

/**
 * Builds a single layer's 2D local-to-parent affine transform matrix
 * M_L = T(P) * R(rotZ) * S(scale) * T(-Anchor) at `time`.
 * AE ExtendScript lacks a native toComp() method, so matrix composition is required.
 */
export function getLayerLocalToParentMatrix(
  layer: any,
  time: number,
): Matrix2D {
  var transform = getTransformGroup(layer);
  var pos = getLayerPosition(layer, time);
  var anchor = readAnchorPoint(transform, time);
  var scale = readLayerScale(transform, time);
  var rotZ = readLayerRotationZ(transform, time);

  var sx = scale[0] / 100;
  var sy = scale[1] / 100;
  var rad = (rotZ * Math.PI) / 180;
  var cosR = Math.cos(rad);
  var sinR = Math.sin(rad);

  var a = sx * cosR;
  var b = sx * sinR;
  var c = -sy * sinR;
  var d = sy * cosR;
  var tx = pos[0] - (a * anchor[0] + c * anchor[1]);
  var ty = pos[1] - (b * anchor[0] + d * anchor[1]);

  return [a, b, c, d, tx, ty];
}

/**
 * Multiplies two 2D affine matrices (m1 * m2) in pure ES3.
 */
export function multiplyMatrix2D(m1: Matrix2D, m2: Matrix2D): Matrix2D {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

/**
 * Composes the full ancestor transform matrix from `layer.parent` up to the comp root.
 * Includes cycle detection and a depth cap of 64; returns identity when unparented.
 */
export function getParentChainMatrix(layer: any, time: number): Matrix2D {
  var mParent: Matrix2D = [1, 0, 0, 1, 0, 0];
  if (!layer) {
    return mParent;
  }
  var seen: any[] = [layer];
  var cur = layer.parent;
  var depth = 0;
  while (cur && depth < MAX_PARENT_DEPTH) {
    if (containsObjRef(seen, cur)) {
      break;
    }
    seen.push(cur);
    mParent = multiplyMatrix2D(getLayerLocalToParentMatrix(cur, time), mParent);
    cur = cur.parent;
    depth++;
  }
  return mParent;
}

/**
 * Composes a layer's full local-to-comp (world) 2D affine matrix across its parent chain.
 */
export function getLayerWorldMatrix(layer: any, time: number): Matrix2D {
  return multiplyMatrix2D(
    getParentChainMatrix(layer, time),
    getLayerLocalToParentMatrix(layer, time),
  );
}

/**
 * Applies a 2D affine matrix to local point (x, y), returning [x', y'].
 */
export function transformPoint2D(
  matrix: Matrix2D,
  x: number,
  y: number,
): [number, number] {
  return [
    matrix[0] * x + matrix[2] * y + matrix[4],
    matrix[1] * x + matrix[3] * y + matrix[5],
  ];
}

/**
 * Converts a desired comp-space (world) XY displacement into parent-local Position delta
 * by inverting the 2x2 linear submatrix of the parent chain.
 * Guards against singular parent scale (|det| <= 1e-8) by returning [0, 0].
 */
export function worldToParentDelta(
  layer: any,
  time: number,
  worldDx: number,
  worldDy: number,
): [number, number] {
  if (!layer || !layer.parent) {
    return [worldDx, worldDy];
  }
  var pm = getParentChainMatrix(layer, time);
  var det = pm[0] * pm[3] - pm[1] * pm[2];
  if (!isFinite(det) || Math.abs(det) <= 1e-8) {
    return [0, 0];
  }
  return [
    (pm[3] * worldDx - pm[2] * worldDy) / det,
    (-pm[1] * worldDx + pm[0] * worldDy) / det,
  ];
}

/**
 * Computes the 4-corner transformed axis-aligned bounding box of a layer in composition
 * (world) coordinate space (AE ExtendScript has no toComp() method), composing the full
 * parent-chain 2D affine matrix (sourceRectAtTime, Anchor Point, Scale, Z-Rotation, and ancestors).
 */
export function getLayerVisualWorldBounds(
  layer: any,
  time: number,
): WorldBounds {
  var worldMatrix = getLayerWorldMatrix(layer, time);
  var rect = getLayerBounds(layer, time);

  var corners = [
    [rect.left, rect.top],
    [rect.left + rect.width, rect.top],
    [rect.left + rect.width, rect.top + rect.height],
    [rect.left, rect.top + rect.height],
  ];

  var minX = 0;
  var maxX = 0;
  var minY = 0;
  var maxY = 0;

  for (var i = 0; i < corners.length; i++) {
    var pt = transformPoint2D(worldMatrix, corners[i][0], corners[i][1]);
    var wx = pt[0];
    var wy = pt[1];
    if (i === 0) {
      minX = wx;
      maxX = wx;
      minY = wy;
      maxY = wy;
    } else {
      if (wx < minX) minX = wx;
      if (wx > maxX) maxX = wx;
      if (wy < minY) minY = wy;
      if (wy > maxY) maxY = wy;
    }
  }

  return {
    left: minX,
    top: minY,
    width: maxX - minX,
    height: maxY - minY,
    right: maxX,
    bottom: maxY,
    centerX: (minX + maxX) / 2,
    centerY: (minY + maxY) / 2,
  };
}

/**
 * Returns true when a layer has 3D enabled (layer.threeDLayer === true).
 */
export function isThreeDLayer(layer: any): boolean {
  return Boolean(layer && layer.threeDLayer === true);
}

/**
 * Reads a layer's Z Scale percentage at `time` (ADBE Scale[2], defaults to 100).
 */
export function readLayerScaleZ(transform: any, time: number): number {
  var scaleProp = getProp(transform, "ADBE Scale", "Scale");
  var val = readPropValue(scaleProp, time);
  if (!val || typeof val.length !== "number" || val.length < 3) {
    return 100;
  }
  return typeof val[2] === "number" && !isNaN(val[2]) ? val[2] : 100;
}

/**
 * Reads a layer's parent-local Z position at `time`, handling dimensionsSeparated (ADBE Position_2).
 */
export function getLayerPositionZ(layer: any, time: number): number {
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  if (!posProp) {
    return 0;
  }
  if (posProp.dimensionsSeparated === true) {
    var zProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_2",
      "Z Position",
    );
    if (!zProp) {
      return 0;
    }
    var sepVal = readPropValue(zProp, time);
    return typeof sepVal === "number" && !isNaN(sepVal) ? sepVal : 0;
  }
  var val = readPropValue(posProp, time);
  if (!val || typeof val.length !== "number" || val.length < 3) {
    return 0;
  }
  return typeof val[2] === "number" && !isNaN(val[2]) ? val[2] : 0;
}

/**
 * Computes the product of ancestor Z scale factors (Scale[2] / 100) across `layer.parent`
 * up to the comp root (returns 1 when unparented). Guarded against cycles and depth > 64.
 */
export function getParentChainScaleZ(layer: any, time: number): number {
  var scaleProduct = 1;
  if (!layer) {
    return scaleProduct;
  }
  var seen: any[] = [layer];
  var cur = layer.parent;
  var depth = 0;
  while (cur && depth < MAX_PARENT_DEPTH) {
    if (containsObjRef(seen, cur)) {
      break;
    }
    seen.push(cur);
    var curTransform = getTransformGroup(cur);
    scaleProduct = scaleProduct * (readLayerScaleZ(curTransform, time) / 100);
    cur = cur.parent;
    depth++;
  }
  return scaleProduct;
}

/**
 * Computes the composition-space (world) Z coordinate for a flat 3D layer's local Z=0 plane
 * by composing the 1D affine transform worldZ = P_z + (childWorldZ - A_z) * (S_z / 100)
 * from `layer` up through its parent chain.
 */
export function getLayerWorldZ(layer: any, time: number): number {
  if (!layer) {
    return 0;
  }
  var worldZ = 0;
  var seen: any[] = [];
  var cur = layer;
  var depth = 0;
  while (cur && depth <= MAX_PARENT_DEPTH) {
    if (containsObjRef(seen, cur)) {
      break;
    }
    seen.push(cur);
    var transform = getTransformGroup(cur);
    var pz = getLayerPositionZ(cur, time);
    var anchor = readAnchorPoint(transform, time);
    var az = anchor.length >= 3 ? anchor[2] : 0;
    var sz = readLayerScaleZ(transform, time) / 100;
    worldZ = pz + (worldZ - az) * sz;
    cur = cur.parent;
    depth++;
  }
  return worldZ;
}

/**
 * Offsets a 3D layer's Z position by a world-space `dz`, converting through the parent chain's
 * Z scale factor (skipping cleanly when |parentScaleZ| <= 1e-8) and preserving X and Y.
 * Supports dimensionsSeparated (ADBE Position_2) and keyframe-wide updates when `useAllKeys` is true.
 */
export function offsetLayerZ(
  layer: any,
  time: number,
  dz: number,
  useAllKeys?: boolean,
): void {
  var transform = getTransformGroup(layer);
  var posProp = getProp(transform, "ADBE Position", "Position");
  if (!posProp) {
    return;
  }

  if (posProp.dimensionsSeparated === true) {
    var zProp = getSeparatedAxisProp(
      transform,
      posProp,
      "ADBE Position_2",
      "Z Position",
    );
    if (!zProp) {
      return;
    }
    var sepNumKeys = typeof zProp.numKeys === "number" ? zProp.numKeys : 0;
    if (useAllKeys === true && sepNumKeys > 0) {
      for (var k = 1; k <= sepNumKeys; k++) {
        var sepKeyTime =
          typeof zProp.keyTime === "function" ? zProp.keyTime(k) : time;
        var sepParentScaleZ = getParentChainScaleZ(layer, sepKeyTime);
        if (!isFinite(sepParentScaleZ) || Math.abs(sepParentScaleZ) <= 1e-8) {
          continue;
        }
        var sepLocalDz = dz / sepParentScaleZ;
        var sepKeyRaw =
          typeof zProp.keyValue === "function"
            ? zProp.keyValue(k)
            : zProp.value;
        var sepKeyZ =
          typeof sepKeyRaw === "number" && !isNaN(sepKeyRaw) ? sepKeyRaw : 0;
        var nextSepZ = sepKeyZ + sepLocalDz;
        if (typeof zProp.setValueAtKey === "function") {
          zProp.setValueAtKey(k, nextSepZ);
        } else if (typeof zProp.setValueAtTime === "function") {
          zProp.setValueAtTime(sepKeyTime, nextSepZ);
        }
      }
      return;
    }
    var parentScaleZ = getParentChainScaleZ(layer, time);
    if (!isFinite(parentScaleZ) || Math.abs(parentScaleZ) <= 1e-8) {
      return;
    }
    var localDz = dz / parentScaleZ;
    var curRaw = readPropValue(zProp, time);
    var curZ = typeof curRaw === "number" && !isNaN(curRaw) ? curRaw : 0;
    writePropValue(zProp, time, curZ + localDz);
    return;
  }

  var numKeys = typeof posProp.numKeys === "number" ? posProp.numKeys : 0;
  if (useAllKeys === true && numKeys > 0) {
    for (var j = 1; j <= numKeys; j++) {
      var keyTime =
        typeof posProp.keyTime === "function" ? posProp.keyTime(j) : time;
      var keyParentScaleZ = getParentChainScaleZ(layer, keyTime);
      if (!isFinite(keyParentScaleZ) || Math.abs(keyParentScaleZ) <= 1e-8) {
        continue;
      }
      var keyLocalDz = dz / keyParentScaleZ;
      var keyVal =
        typeof posProp.keyValue === "function"
          ? posProp.keyValue(j)
          : posProp.value;
      var kx =
        keyVal && typeof keyVal[0] === "number" && !isNaN(keyVal[0])
          ? keyVal[0]
          : 0;
      var ky =
        keyVal && typeof keyVal[1] === "number" && !isNaN(keyVal[1])
          ? keyVal[1]
          : 0;
      var kz =
        keyVal &&
        keyVal.length >= 3 &&
        typeof keyVal[2] === "number" &&
        !isNaN(keyVal[2])
          ? keyVal[2]
          : 0;
      var nextKeyVal = [kx, ky, kz + keyLocalDz];
      if (typeof posProp.setValueAtKey === "function") {
        posProp.setValueAtKey(j, nextKeyVal);
      } else if (typeof posProp.setValueAtTime === "function") {
        posProp.setValueAtTime(keyTime, nextKeyVal);
      }
    }
    return;
  }

  var staticParentScaleZ = getParentChainScaleZ(layer, time);
  if (!isFinite(staticParentScaleZ) || Math.abs(staticParentScaleZ) <= 1e-8) {
    return;
  }
  var staticLocalDz = dz / staticParentScaleZ;
  var cur = readPropValue(posProp, time);
  var curPx = cur && typeof cur[0] === "number" && !isNaN(cur[0]) ? cur[0] : 0;
  var curPy = cur && typeof cur[1] === "number" && !isNaN(cur[1]) ? cur[1] : 0;
  var curPz =
    cur && cur.length >= 3 && typeof cur[2] === "number" && !isNaN(cur[2])
      ? cur[2]
      : 0;
  writePropValue(posProp, time, [curPx, curPy, curPz + staticLocalDz]);
}

/**
 * Maps a 9-grid / bottom position token to normalized [nx, ny] factors in [0, 1].
 */
export function resolveAnchorFactors(
  position: AnchorGridPosition,
): number[] | null {
  if (position === "tl") return [0, 0];
  if (position === "tc") return [0.5, 0];
  if (position === "tr") return [1, 0];
  if (position === "ml") return [0, 0.5];
  if (position === "mc") return [0.5, 0.5];
  if (position === "mr") return [1, 0.5];
  if (position === "bl") return [0, 1];
  if (position === "bc" || position === "bottom") return [0.5, 1];
  if (position === "br") return [1, 1];
  return null;
}

/**
 * Classifies an AE layer into a readable type name across native AE classes and mocks.
 */
export function getLayerType(layer: any): string {
  if (!layer) {
    return "AVLayer";
  }
  if (typeof TextLayer !== "undefined" && layer instanceof TextLayer) {
    return "TextLayer";
  }
  if (typeof ShapeLayer !== "undefined" && layer instanceof ShapeLayer) {
    return "ShapeLayer";
  }
  if (typeof CameraLayer !== "undefined" && layer instanceof CameraLayer) {
    return "CameraLayer";
  }
  if (typeof LightLayer !== "undefined" && layer instanceof LightLayer) {
    return "LightLayer";
  }
  if (layer.nullLayer === true) {
    return "NullLayer";
  }
  if (layer.adjustmentLayer === true) {
    return "AdjustmentLayer";
  }
  if (typeof AVLayer !== "undefined" && layer instanceof AVLayer) {
    return "AVLayer";
  }
  if (typeof layer.type === "string" && layer.type.length > 0) {
    return layer.type;
  }
  if (typeof layer.property === "function") {
    if (layer.property("ADBE Text Properties")) {
      return "TextLayer";
    }
    if (layer.property("ADBE Root Vectors Group")) {
      return "ShapeLayer";
    }
  }
  return "AVLayer";
}
