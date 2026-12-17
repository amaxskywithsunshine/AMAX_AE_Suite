/* ExtendScript ES3-safe FX-Console Backend & .ffx User Preset Sync for Adobe After Effects (2024-2026+) */

import {
  formatError,
  getAeApp,
  getProp,
  getTransformGroup,
  isArray,
  makeResult,
  nowMs,
  requireActiveComp,
  requireSelectedLayers,
  trimStr,
  withUndoGroup
} from './aeUtils';

declare var $: any;
declare var File: any;
declare var Folder: any;
declare var PropertyValueType: any;
declare var PropertyType: any;

export type FxConsoleItemKind = 'effect' | 'preset' | 'expression';

export interface FxConsoleEffectItem {
  id: string;
  kind: 'effect';
  name: string;
  category: string;
  matchName: string;
}

export interface FxConsolePresetItem {
  id: string;
  kind: 'preset';
  name: string;
  category: string;
  filePath: string;
}

export interface FxConsoleExpressionItem {
  id: string;
  kind: 'expression';
  name: string;
  category: string;
  expression: string;
  targetProperty: string;
}

export type FxConsoleItem =
  | FxConsoleEffectItem
  | FxConsolePresetItem
  | FxConsoleExpressionItem;

export interface ListEffectsAndPresetsOptions {
  presetDirs?: string[];
}

export interface ListEffectsAndPresetsData {
  items: FxConsoleItem[];
  userPresetsDir: string | null;
  presetDirs: string[];
  counts: {
    effects: number;
    presets: number;
    expressions: number;
  };
}

export interface FxConsoleApplyInput {
  id?: string;
  kind: FxConsoleItemKind;
  name?: string;
  matchName?: string;
  filePath?: string;
  expression?: string;
  targetProperty?: string;
}

export interface ApplyFxItemData {
  kind: FxConsoleItemKind;
  name: string;
  appliedCount: number;
  layerCount: number;
}

export interface FxSnapshotParam {
  index: number;
  matchName: string;
  name: string;
  value: unknown;
}

export interface FxSnapshotEffect {
  matchName: string;
  name: string;
  enabled: boolean;
  params: FxSnapshotParam[];
}

export interface FxSnapshotData {
  compName: string;
  layerIndex: number;
  layerName: string;
  capturedAt: number;
  effects: FxSnapshotEffect[];
}

export interface ApplyFxSnapshotData {
  compName: string;
  layerIndex: number;
  layerName: string;
  restoredCount: number;
}

export interface SyncUserPresetsOptions {
  sourceDir?: string;
  targetDir?: string;
}

export interface SyncUserPresetsData {
  synced: string[];
  sourceDir: string;
  targetDir: string;
  skipped: boolean;
}

var MAX_PRESET_SCAN_DEPTH = 4;

var BUILTIN_EXPRESSIONS: FxConsoleExpressionItem[] = [
  {
    id: 'expr:wiggle',
    kind: 'expression',
    name: 'Wiggle',
    category: 'Motion',
    expression: 'wiggle(4, 25);',
    targetProperty: 'ADBE Position'
  },
  {
    id: 'expr:loopout_cycle',
    kind: 'expression',
    name: 'LoopOut Cycle',
    category: 'Time',
    expression: 'loopOut("cycle");',
    targetProperty: 'ADBE Position'
  },
  {
    id: 'expr:loopout_pingpong',
    kind: 'expression',
    name: 'LoopOut PingPong',
    category: 'Time',
    expression: 'loopOut("pingpong");',
    targetProperty: 'ADBE Position'
  },
  {
    id: 'expr:inertial_bounce',
    kind: 'expression',
    name: 'Inertial Bounce',
    category: 'Motion',
    expression:
      'var amp = 0.05;\n' +
      'var freq = 2.5;\n' +
      'var decay = 4.0;\n' +
      'var n = 0;\n' +
      'if (numKeys > 0) {\n' +
      '  n = nearestKey(time).index;\n' +
      '  if (key(n).time > time) { n--; }\n' +
      '}\n' +
      'if (n === 0) {\n' +
      '  value;\n' +
      '} else {\n' +
      '  var t = time - key(n).time;\n' +
      '  var v = velocityAtTime(key(n).time - thisComp.frameDuration / 10);\n' +
      '  value + v * amp * Math.sin(freq * t * 2 * Math.PI) / Math.exp(decay * t);\n' +
      '}',
    targetProperty: 'ADBE Position'
  },
  {
    id: 'expr:posterize_time',
    kind: 'expression',
    name: 'Posterize Time',
    category: 'Time',
    expression: 'posterizeTime(12);\nvalue;',
    targetProperty: 'ADBE Position'
  },
  {
    id: 'expr:time_offset',
    kind: 'expression',
    name: 'Time Offset',
    category: 'Time',
    expression: 'valueAtTime(time - 0.1);',
    targetProperty: 'ADBE Position'
  },
  {
    id: 'expr:breathe_scale',
    kind: 'expression',
    name: 'Breathe Scale',
    category: 'Motion',
    expression:
      'var s = Math.sin(time * 2 * Math.PI * 0.5) * 5;\n' +
      '[value[0] + s, value[1] + s];',
    targetProperty: 'ADBE Scale'
  },
  {
    id: 'expr:auto_fade_opacity',
    kind: 'expression',
    name: 'Auto-Fade Opacity',
    category: 'Utility',
    expression:
      'var fadeDur = 0.4;\n' +
      'var fadeIn = linear(time, inPoint, inPoint + fadeDur, 0, value);\n' +
      'var fadeOut = linear(time, outPoint - fadeDur, outPoint, value, 0);\n' +
      'Math.min(fadeIn, fadeOut);',
    targetProperty: 'ADBE Opacity'
  },
  {
    id: 'expr:constant_spin',
    kind: 'expression',
    name: 'Constant Spin',
    category: 'Motion',
    expression: 'value + time * 45;',
    targetProperty: 'ADBE Rotate Z'
  }
];

function joinFsPath(base: string, child: string): string {
  var cleanBase = base.replace(/[\/\\]+$/, '');
  var cleanChild = child.replace(/^[\/\\]+/, '');
  if (cleanBase.length === 0) {
    return cleanChild;
  }
  if (cleanChild.length === 0) {
    return cleanBase;
  }
  return cleanBase + '/' + cleanChild;
}

function getFolderPath(folderObj: any): string {
  if (!folderObj) {
    return '';
  }
  if (typeof folderObj.fsName === 'string' && folderObj.fsName.length > 0) {
    return folderObj.fsName;
  }
  if (typeof folderObj.absoluteURI === 'string' && folderObj.absoluteURI.length > 0) {
    return folderObj.absoluteURI;
  }
  return '';
}

function getFilePath(fileObj: any): string {
  if (!fileObj) {
    return '';
  }
  if (typeof fileObj.fsName === 'string' && fileObj.fsName.length > 0) {
    return fileObj.fsName;
  }
  if (typeof fileObj.absoluteURI === 'string' && fileObj.absoluteURI.length > 0) {
    return fileObj.absoluteURI;
  }
  return '';
}

function decodeEntryName(entry: any): string {
  if (!entry) {
    return '';
  }
  if (typeof entry.displayName === 'string' && trimStr(entry.displayName).length > 0) {
    return entry.displayName;
  }
  var rawName = typeof entry.name === 'string' ? entry.name : '';
  if (
    rawName.length > 0 &&
    typeof File !== 'undefined' &&
    File &&
    typeof File.decode === 'function'
  ) {
    try {
      return String(File.decode(rawName));
    } catch (_decodeErr) {
      return rawName;
    }
  }
  return rawName;
}

function isFfxFileName(name: string): boolean {
  return /\.ffx$/i.test(name);
}

function stripFfxExtension(name: string): string {
  return name.replace(/\.ffx$/i, '');
}

function isFolderObject(entry: any): boolean {
  if (!entry) {
    return false;
  }
  if (typeof Folder !== 'undefined' && Folder) {
    try {
      if (entry instanceof Folder) {
        return true;
      }
    } catch (_instErr) {
      // Fall through to duck-typing
    }
  }
  return typeof entry.getFiles === 'function';
}

function containsStringIgnoreCase(list: string[], value: string): boolean {
  var lower = value.toLowerCase();
  for (var i = 0; i < list.length; i++) {
    if (list[i].toLowerCase() === lower) {
      return true;
    }
  }
  return false;
}

function startsWithAfterEffects(name: string): boolean {
  return /^After Effects\b/i.test(trimStr(name));
}

/**
 * Resolves the AE User Presets folder (`Folder.myDocuments/Adobe/After Effects <year>/User Presets`).
 * Maps `aeApp.version` major (e.g. `25.1.0x68` -> `2025`), falling back to scanning
 * `Folder.myDocuments/Adobe/After Effects *` folders if the exact year folder is absent.
 */
export function resolveUserPresetsFolder(aeApp: any): any {
  if (
    typeof Folder === 'undefined' ||
    !Folder ||
    !Folder.myDocuments
  ) {
    return null;
  }

  var docsPath = getFolderPath(Folder.myDocuments);
  if (docsPath.length === 0) {
    return null;
  }

  var adobePath = joinFsPath(docsPath, 'Adobe');
  var major = 0;
  if (aeApp && typeof aeApp.version !== 'undefined' && aeApp.version !== null) {
    major = parseInt(String(aeApp.version), 10);
  }

  var exactFolder: any = null;
  if (!isNaN(major) && major > 0) {
    var year = 2000 + major;
    exactFolder = new Folder(joinFsPath(adobePath, 'After Effects ' + String(year) + '/User Presets'));
    if (exactFolder && exactFolder.exists) {
      return exactFolder;
    }
  }

  // Fallback scan across Folder.myDocuments/Adobe/After Effects *
  var adobeFolder = new Folder(adobePath);
  if (adobeFolder && adobeFolder.exists && typeof adobeFolder.getFiles === 'function') {
    var entries: any[] = [];
    try {
      entries = adobeFolder.getFiles();
    } catch (_scanErr) {
      entries = [];
    }

    if (entries && typeof entries.length === 'number') {
      var aeFolders: any[] = [];
      for (var i = 0; i < entries.length; i++) {
        var entry = entries[i];
        if (isFolderObject(entry)) {
          var folderName = decodeEntryName(entry);
          if (startsWithAfterEffects(folderName)) {
            aeFolders.push(entry);
          }
        }
      }

      // Prefer newest descending version folder name that has an existing User Presets subfolder
      aeFolders.sort(function (a: any, b: any): number {
        var na = decodeEntryName(a);
        var nb = decodeEntryName(b);
        if (na < nb) return 1;
        if (na > nb) return -1;
        return 0;
      });

      for (var j = 0; j < aeFolders.length; j++) {
        var aePath = getFolderPath(aeFolders[j]);
        if (aePath.length > 0) {
          var candidate = new Folder(joinFsPath(aePath, 'User Presets'));
          if (candidate && candidate.exists) {
            return candidate;
          }
        }
      }
    }
  }

  return exactFolder;
}

/**
 * Resolves the extension-bundled presets directory relative to `File($.fileName).parent.parent + '/presets'`.
 */
export function resolveBundledPresetsFolder(): any {
  if (
    typeof $ === 'undefined' ||
    !$ ||
    typeof $.fileName !== 'string' ||
    trimStr($.fileName).length === 0 ||
    typeof File === 'undefined' ||
    !File ||
    typeof Folder === 'undefined' ||
    !Folder
  ) {
    return null;
  }

  try {
    var scriptFile = new File($.fileName);
    var jsxDir = scriptFile ? scriptFile.parent : null;
    var extRoot = jsxDir ? jsxDir.parent : null;
    var extPath = getFolderPath(extRoot);
    if (extPath.length === 0) {
      return null;
    }
    return new Folder(joinFsPath(extPath, 'presets'));
  } catch (_err) {
    return null;
  }
}

function ensureFolderExists(folderObj: any, depth?: number): void {
  var d = typeof depth === 'number' ? depth : 0;
  if (!folderObj || folderObj.exists || d > 32) {
    return;
  }
  var parentFolder = folderObj.parent;
  if (parentFolder && parentFolder !== folderObj && !parentFolder.exists) {
    ensureFolderExists(parentFolder, d + 1);
  }
  if (typeof folderObj.create === 'function') {
    folderObj.create();
  }
}

function scanPresetsFolderRecursive(
  folderObj: any,
  categoryLabel: string,
  depth: number,
  seenPaths: string[],
  outItems: FxConsolePresetItem[]
): void {
  if (!folderObj || !folderObj.exists || depth > MAX_PRESET_SCAN_DEPTH) {
    return;
  }
  if (typeof folderObj.getFiles !== 'function') {
    return;
  }

  var entries: any[] = [];
  try {
    entries = folderObj.getFiles();
  } catch (_err) {
    return;
  }
  if (!entries || typeof entries.length !== 'number') {
    return;
  }

  for (var i = 0; i < entries.length; i++) {
    var entry = entries[i];
    if (!entry) {
      continue;
    }
    var decodedName = decodeEntryName(entry);
    if (isFolderObject(entry)) {
      var nextCat =
        categoryLabel.length > 0 && categoryLabel !== 'User Presets'
          ? categoryLabel + '/' + decodedName
          : decodedName;
      scanPresetsFolderRecursive(entry, nextCat, depth + 1, seenPaths, outItems);
    } else if (isFfxFileName(decodedName)) {
      var filePath = getFilePath(entry);
      if (filePath.length === 0) {
        continue;
      }
      if (containsStringIgnoreCase(seenPaths, filePath)) {
        continue;
      }
      seenPaths.push(filePath);
      outItems.push({
        id: 'ffx:' + filePath,
        kind: 'preset',
        name: stripFfxExtension(decodedName),
        category: categoryLabel.length > 0 ? categoryLabel : 'Presets',
        filePath: filePath
      });
    }
  }
}

function cloneJsonSafeValue(value: any): unknown {
  if (value === null || typeof value === 'undefined') {
    return null;
  }
  if (isArray(value)) {
    var copy: unknown[] = [];
    for (var i = 0; i < value.length; i++) {
      copy.push(cloneJsonSafeValue(value[i]));
    }
    return copy;
  }
  var t = typeof value;
  if (t === 'number' || t === 'string' || t === 'boolean') {
    return value;
  }
  return value;
}

function hasReadablePropValue(prop: any): boolean {
  if (!prop) {
    return false;
  }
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

function getTargetPropertyFallbackName(matchName: string): string | undefined {
  if (matchName === 'ADBE Position') return 'Position';
  if (matchName === 'ADBE Scale') return 'Scale';
  if (matchName === 'ADBE Opacity') return 'Opacity';
  if (matchName === 'ADBE Rotate Z') return 'Rotation';
  if (matchName === 'ADBE Anchor Point') return 'Anchor Point';
  return undefined;
}

function resolveLayerExpressionTargetProps(layer: any, targetProperty: string): any[] {
  var results: any[] = [];
  var fallbackName = getTargetPropertyFallbackName(targetProperty);
  var prop = getProp(layer, targetProperty, fallbackName);
  if (!prop) {
    var transform = getTransformGroup(layer);
    prop = getProp(transform, targetProperty, fallbackName);
    if (!prop && targetProperty === 'ADBE Rotate Z') {
      prop = getProp(transform, 'Z Rotation');
    }
  }
  if (!prop) {
    return results;
  }

  // Handle separated dimensions when targeting ADBE Position
  if (
    targetProperty === 'ADBE Position' &&
    prop.dimensionsSeparated === true &&
    prop.canSetExpression === false
  ) {
    var transformGroup = getTransformGroup(layer);
    var xProp = getProp(transformGroup, 'ADBE Position_0', 'X Position') || getProp(prop, 'ADBE Position_0', 'X Position');
    var yProp = getProp(transformGroup, 'ADBE Position_1', 'Y Position') || getProp(prop, 'ADBE Position_1', 'Y Position');
    if (xProp && xProp.canSetExpression !== false) {
      results.push(xProp);
    }
    if (yProp && yProp.canSetExpression !== false) {
      results.push(yProp);
    }
    return results;
  }

  if (prop.canSetExpression !== false) {
    results.push(prop);
  }
  return results;
}

function resolveSnapshotTargetParam(fx: any, paramSnap: FxSnapshotParam): any {
  if (!fx || typeof fx.property !== 'function') {
    return null;
  }
  if (typeof paramSnap.index === 'number' && paramSnap.index >= 1) {
    try {
      var byIdx = fx.property(paramSnap.index);
      if (byIdx) {
        var idxMatch = typeof byIdx.matchName === 'string' ? byIdx.matchName : '';
        var idxName = typeof byIdx.name === 'string' ? byIdx.name : '';
        if (
          paramSnap.matchName.length === 0 ||
          idxMatch === paramSnap.matchName ||
          idxName === paramSnap.name
        ) {
          return byIdx;
        }
      }
    } catch (_idxErr) {
      // Fallback to matchName/name lookup
    }
  }
  if (typeof paramSnap.matchName === 'string' && paramSnap.matchName.length > 0) {
    try {
      var byMatch = fx.property(paramSnap.matchName);
      if (byMatch) {
        return byMatch;
      }
    } catch (_matchErr) {
      // Fallback to name lookup
    }
  }
  if (typeof paramSnap.name === 'string' && paramSnap.name.length > 0) {
    try {
      var byName = fx.property(paramSnap.name);
      if (byName) {
        return byName;
      }
    } catch (_nameErr) {
      return null;
    }
  }
  return null;
}

/**
 * Enumerates AE installed effects (`app.effects`), `.ffx` user presets (`User Presets` +
 * `options.presetDirs`), and built-in ES3 expression snippets. Read-only (ZERO undo groups).
 */
export function listEffectsAndPresets(options?: ListEffectsAndPresetsOptions): string {
  var action = 'listEffectsAndPresets';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    var items: FxConsoleItem[] = [];
    var effectCount = 0;
    var presetCount = 0;
    var expressionCount = 0;

    // 1. Enumerate app.effects (0-based JS array)
    var aeEffects = aeApp.effects;
    if (aeEffects && typeof aeEffects.length === 'number') {
      for (var i = 0; i < aeEffects.length; i++) {
        var fx = aeEffects[i];
        if (!fx) {
          continue;
        }
        var matchName = typeof fx.matchName === 'string' ? trimStr(fx.matchName) : '';
        if (matchName.length === 0) {
          continue;
        }
        var displayName =
          typeof fx.displayName === 'string' && trimStr(fx.displayName).length > 0
            ? fx.displayName
            : matchName;
        var category =
          typeof fx.category === 'string' && trimStr(fx.category).length > 0
            ? fx.category
            : 'Effect';
        items.push({
          id: 'fx:' + matchName,
          kind: 'effect',
          name: displayName,
          category: category,
          matchName: matchName
        });
        effectCount++;
      }
    }

    // 2. Recursively scan User Presets & optional presetDirs for *.ffx files
    var scannedDirs: string[] = [];
    var seenFilePaths: string[] = [];
    var presetItems: FxConsolePresetItem[] = [];

    var userPresetsFolder = resolveUserPresetsFolder(aeApp);
    var userPresetsDirPath = getFolderPath(userPresetsFolder);
    if (userPresetsFolder && userPresetsFolder.exists) {
      scannedDirs.push(userPresetsDirPath);
      scanPresetsFolderRecursive(
        userPresetsFolder,
        'User Presets',
        0,
        seenFilePaths,
        presetItems
      );
    }

    var extraDirs = options ? options.presetDirs : undefined;
    if (extraDirs && isArray(extraDirs)) {
      for (var d = 0; d < extraDirs.length; d++) {
        var dirStr = typeof extraDirs[d] === 'string' ? trimStr(extraDirs[d]) : '';
        if (dirStr.length === 0 || typeof Folder === 'undefined' || !Folder) {
          continue;
        }
        var customFolder = new Folder(dirStr);
        var customPath = getFolderPath(customFolder);
        if (customFolder && customFolder.exists && customPath.length > 0) {
          if (!containsStringIgnoreCase(scannedDirs, customPath)) {
            scannedDirs.push(customPath);
          }
          var rootLabel = decodeEntryName(customFolder) || 'Presets';
          scanPresetsFolderRecursive(
            customFolder,
            rootLabel,
            0,
            seenFilePaths,
            presetItems
          );
        }
      }
    }

    for (var p = 0; p < presetItems.length; p++) {
      items.push(presetItems[p]);
      presetCount++;
    }

    // 3. Append curated built-in ES3 expression snippets
    for (var e = 0; e < BUILTIN_EXPRESSIONS.length; e++) {
      var expr = BUILTIN_EXPRESSIONS[e];
      items.push({
        id: expr.id,
        kind: 'expression',
        name: expr.name,
        category: expr.category,
        expression: expr.expression,
        targetProperty: expr.targetProperty
      });
      expressionCount++;
    }

    var payload: ListEffectsAndPresetsData = {
      items: items,
      userPresetsDir: userPresetsDirPath.length > 0 ? userPresetsDirPath : null,
      presetDirs: scannedDirs,
      counts: {
        effects: effectCount,
        presets: presetCount,
        expressions: expressionCount
      }
    };

    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}

/**
 * Applies an Effect, `.ffx` Preset, or Expression snippet to the active composition's
 * selected layers/properties inside a single paired undo group.
 */
export function applyEffectOrPresetOrExpr(item: FxConsoleApplyInput): string {
  var labelSuffix =
    item && typeof item.name === 'string' && trimStr(item.name).length > 0
      ? ': ' + trimStr(item.name)
      : '';
  return withUndoGroup(
    'applyEffectOrPresetOrExpr',
    'AE Suite: FX Console' + labelSuffix,
    function (aeApp: any) {
      if (!item || typeof item !== 'object') {
        throw new Error('FX Console item payload is required');
      }
      var kind = item.kind;
      if (kind !== 'effect' && kind !== 'preset' && kind !== 'expression') {
        throw new Error('Unsupported FX Console item kind: ' + String(kind));
      }

      var comp = requireActiveComp(aeApp);
      var selected = requireSelectedLayers(comp);
      var appliedCount = 0;

      if (kind === 'effect') {
        var matchName = typeof item.matchName === 'string' ? trimStr(item.matchName) : '';
        if (matchName.length === 0) {
          throw new Error('Effect matchName is required');
        }
        for (var i = 0; i < selected.length; i++) {
          var layer = selected[i];
          var parade = getProp(layer, 'ADBE Effect Parade', 'Effects');
          if (!parade || typeof parade.addProperty !== 'function') {
            throw new Error('Layer "' + String(layer.name) + '" does not support effects');
          }
          if (typeof parade.canAddProperty === 'function' && !parade.canAddProperty(matchName)) {
            throw new Error(
              'Cannot add effect "' + matchName + '" to layer "' + String(layer.name) + '"'
            );
          }
          var addedFx = parade.addProperty(matchName);
          if (!addedFx) {
            throw new Error('Failed to add effect "' + matchName + '"');
          }
          appliedCount++;
        }
      } else if (kind === 'preset') {
        var filePath = typeof item.filePath === 'string' ? trimStr(item.filePath) : '';
        if (filePath.length === 0) {
          throw new Error('Preset filePath is required');
        }
        if (typeof File === 'undefined' || !File) {
          throw new Error('ExtendScript File API is not available');
        }
        var presetFile = new File(filePath);
        if (!presetFile.exists) {
          throw new Error('Preset file does not exist: ' + filePath);
        }
        for (var p = 0; p < selected.length; p++) {
          var targetLayer = selected[p];
          if (typeof targetLayer.applyPreset !== 'function') {
            throw new Error(
              'Layer "' + String(targetLayer.name) + '" does not support applyPreset()'
            );
          }
          targetLayer.applyPreset(presetFile);
          appliedCount++;
        }
      } else {
        var exprCode = typeof item.expression === 'string' ? item.expression : '';
        if (trimStr(exprCode).length === 0) {
          throw new Error('Expression code cannot be empty');
        }

        // First try comp.selectedProperties where canSetExpression === true
        var selectedProps = comp.selectedProperties;
        var appliedToSelectedProp = false;
        if (selectedProps && typeof selectedProps.length === 'number') {
          for (var sp = 0; sp < selectedProps.length; sp++) {
            var selProp = selectedProps[sp];
            if (selProp && selProp.canSetExpression === true) {
              selProp.expression = exprCode;
              if (typeof selProp.expressionEnabled !== 'undefined') {
                selProp.expressionEnabled = true;
              }
              appliedCount++;
              appliedToSelectedProp = true;
            }
          }
        }

        // Fallback to item.targetProperty on each selected layer
        if (!appliedToSelectedProp) {
          var targetMatch =
            typeof item.targetProperty === 'string' && trimStr(item.targetProperty).length > 0
              ? trimStr(item.targetProperty)
              : 'ADBE Position';

          for (var l = 0; l < selected.length; l++) {
            var exprLayer = selected[l];
            var targetProps = resolveLayerExpressionTargetProps(exprLayer, targetMatch);
            for (var tp = 0; tp < targetProps.length; tp++) {
              var targetProp = targetProps[tp];
              targetProp.expression = exprCode;
              if (typeof targetProp.expressionEnabled !== 'undefined') {
                targetProp.expressionEnabled = true;
              }
              appliedCount++;
            }
          }
        }

        if (appliedCount === 0) {
          throw new Error('No expression-capable target property found');
        }
      }

      var result: ApplyFxItemData = {
        kind: kind,
        name:
          typeof item.name === 'string' && trimStr(item.name).length > 0
            ? trimStr(item.name)
            : item.matchName || item.filePath || kind,
        appliedCount: appliedCount,
        layerCount: selected.length
      };
      return result;
    }
  );
}

/**
 * Captures `selected[0]`'s `ADBE Effect Parade` state (matchName, name, enabled, and readable
 * leaf parameter values) for A/B comparison and revert. Read-only (ZERO undo groups).
 */
export function captureFxSnapshot(): string {
  var action = 'captureFxSnapshot';
  var startMs = nowMs();
  var aeApp = getAeApp();
  if (!aeApp) {
    return makeResult(false, action, startMs, null, {
      message: 'After Effects app object is not available',
      name: 'ReferenceError'
    });
  }

  try {
    var comp = requireActiveComp(aeApp);
    var selected = requireSelectedLayers(comp);
    var layer = selected[0];
    var parade = getProp(layer, 'ADBE Effect Parade', 'Effects');
    var effects: FxSnapshotEffect[] = [];

    if (
      parade &&
      typeof parade.numProperties === 'number' &&
      typeof parade.property === 'function'
    ) {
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

        var matchName = typeof fx.matchName === 'string' ? fx.matchName : '';
        var fxName = 'Effect ' + String(i);
        if (typeof fx.name === 'string' && fx.name.length > 0) {
          fxName = fx.name;
        } else if (matchName.length > 0) {
          fxName = matchName;
        }
        var enabled = typeof fx.enabled === 'boolean' ? fx.enabled : true;

        var params: FxSnapshotParam[] = [];
        var numParams = typeof fx.numProperties === 'number' ? fx.numProperties : 0;
        if (numParams > 0 && typeof fx.property === 'function') {
          for (var p = 1; p <= numParams; p++) {
            var prop: any = null;
            try {
              prop = fx.property(p);
            } catch (_pErr) {
              continue;
            }
            if (!prop || isPropertyGroupNode(prop) || !hasReadablePropValue(prop)) {
              continue;
            }
            var rawVal: unknown = null;
            var readOk = false;
            try {
              if (typeof prop.value !== 'undefined') {
                rawVal = prop.value;
                readOk = true;
              }
            } catch (_valErr) {
              readOk = false;
            }
            if (!readOk) {
              continue;
            }
            var paramMatch = typeof prop.matchName === 'string' ? prop.matchName : '';
            var paramName = 'Param ' + String(p);
            if (typeof prop.name === 'string' && prop.name.length > 0) {
              paramName = prop.name;
            } else if (paramMatch.length > 0) {
              paramName = paramMatch;
            }
            params.push({
              index: p,
              matchName: paramMatch,
              name: paramName,
              value: cloneJsonSafeValue(rawVal)
            });
          }
        }

        effects.push({
          matchName: matchName,
          name: fxName,
          enabled: enabled,
          params: params
        });
      }
    }

    var payload: FxSnapshotData = {
      compName: typeof comp.name === 'string' ? comp.name : 'Comp',
      layerIndex: typeof layer.index === 'number' ? layer.index : 1,
      layerName: typeof layer.name === 'string' ? layer.name : 'Layer',
      capturedAt: nowMs(),
      effects: effects
    };
    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}

/**
 * Restores `selected[0]`'s `ADBE Effect Parade` from a captured snapshot inside a single
 * undo group (clearing existing effects back-to-front, re-adding effects, and restoring values).
 */
export function applyFxSnapshot(snapshot: FxSnapshotData): string {
  return withUndoGroup('applyFxSnapshot', 'AE Suite: Apply FX Snapshot', function (aeApp: any) {
    if (!snapshot || typeof snapshot !== 'object' || !isArray(snapshot.effects)) {
      throw new Error('Invalid FX snapshot payload');
    }

    var comp = requireActiveComp(aeApp);
    var selected = requireSelectedLayers(comp);
    var layer = selected[0];
    var parade = getProp(layer, 'ADBE Effect Parade', 'Effects');
    if (!parade || typeof parade.addProperty !== 'function') {
      throw new Error('Layer "' + String(layer.name) + '" does not have an Effect Parade');
    }

    // Clear existing effects back-to-front so indices do not shift
    var existingCount = typeof parade.numProperties === 'number' ? parade.numProperties : 0;
    if (existingCount > 0 && typeof parade.property === 'function') {
      for (var r = existingCount; r >= 1; r--) {
        var existingFx = parade.property(r);
        if (existingFx && typeof existingFx.remove === 'function') {
          existingFx.remove();
        }
      }
    }

    var restoredCount = 0;
    for (var i = 0; i < snapshot.effects.length; i++) {
      var fxSnap = snapshot.effects[i];
      if (!fxSnap || typeof fxSnap.matchName !== 'string' || trimStr(fxSnap.matchName).length === 0) {
        continue;
      }
      if (
        typeof parade.canAddProperty === 'function' &&
        !parade.canAddProperty(fxSnap.matchName)
      ) {
        throw new Error(
          'Cannot restore effect "' + fxSnap.matchName + '" on layer "' + String(layer.name) + '"'
        );
      }

      var addedFx = parade.addProperty(fxSnap.matchName);
      if (!addedFx) {
        throw new Error('Failed to restore effect "' + fxSnap.matchName + '"');
      }

      if (typeof fxSnap.name === 'string' && fxSnap.name.length > 0) {
        try {
          addedFx.name = fxSnap.name;
        } catch (_nameErr) {
          // Some hosts/mocks may disallow effect renaming
        }
      }
      if (typeof fxSnap.enabled === 'boolean') {
        try {
          addedFx.enabled = fxSnap.enabled;
        } catch (_enErr) {
          // Ignore if non-writable
        }
      }

      if (isArray(fxSnap.params)) {
        for (var p = 0; p < fxSnap.params.length; p++) {
          var paramSnap = fxSnap.params[p];
          if (!paramSnap) {
            continue;
          }
          var targetParam = resolveSnapshotTargetParam(addedFx, paramSnap);
          if (!targetParam || isPropertyGroupNode(targetParam) || !hasReadablePropValue(targetParam)) {
            continue;
          }
          if (typeof targetParam.canSetValue === 'boolean' && !targetParam.canSetValue) {
            continue;
          }
          var nextVal = cloneJsonSafeValue(paramSnap.value);
          try {
            if (typeof targetParam.setValue === 'function') {
              targetParam.setValue(nextVal);
            } else {
              targetParam.value = nextVal;
            }
          } catch (_setErr) {
            // Skip read-only / non-settable leaf params safely
          }
        }
      }

      restoredCount++;
    }

    var result: ApplyFxSnapshotData = {
      compName: typeof comp.name === 'string' ? comp.name : 'Comp',
      layerIndex: typeof layer.index === 'number' ? layer.index : 1,
      layerName: typeof layer.name === 'string' ? layer.name : 'Layer',
      restoredCount: restoredCount
    };
    return result;
  });
}

/**
 * Copies bundled `*.ffx` files from `sourceDir` (default `<extensionRoot>/presets`) into
 * `targetDir` (default `<User Presets>/AE_Suite`). Filesystem operation (ZERO undo groups).
 */
export function syncUserPresets(options?: SyncUserPresetsOptions | string): string {
  var action = 'syncUserPresets';
  var startMs = nowMs();

  try {
    var aeApp = getAeApp();
    var explicitSource = '';
    var explicitTarget = '';

    if (typeof options === 'string') {
      explicitSource = trimStr(options);
    } else if (options && typeof options === 'object') {
      if (typeof options.sourceDir === 'string') {
        explicitSource = trimStr(options.sourceDir);
      }
      if (typeof options.targetDir === 'string') {
        explicitTarget = trimStr(options.targetDir);
      }
    }

    var sourceFolder: any = null;
    if (explicitSource.length > 0 && typeof Folder !== 'undefined' && Folder) {
      sourceFolder = new Folder(explicitSource);
    } else {
      sourceFolder = resolveBundledPresetsFolder();
    }

    var targetFolder: any = null;
    if (explicitTarget.length > 0 && typeof Folder !== 'undefined' && Folder) {
      targetFolder = new Folder(explicitTarget);
    } else {
      var userPresetsFolder = resolveUserPresetsFolder(aeApp);
      var userPresetsPath = getFolderPath(userPresetsFolder);
      if (userPresetsPath.length > 0 && typeof Folder !== 'undefined' && Folder) {
        targetFolder = new Folder(joinFsPath(userPresetsPath, 'AE_Suite'));
      }
    }

    var sourceDirPath = getFolderPath(sourceFolder) || explicitSource;
    var targetDirPath = getFolderPath(targetFolder) || explicitTarget;

    if (!sourceFolder || !sourceFolder.exists) {
      var skippedPayload: SyncUserPresetsData = {
        synced: [],
        sourceDir: sourceDirPath,
        targetDir: targetDirPath,
        skipped: true
      };
      return makeResult(true, action, startMs, skippedPayload, null);
    }

    if (!targetFolder || targetDirPath.length === 0) {
      throw new Error('Unable to resolve User Presets target directory');
    }

    ensureFolderExists(targetFolder);

    var synced: string[] = [];
    if (typeof sourceFolder.getFiles === 'function' && typeof File !== 'undefined' && File) {
      var entries = sourceFolder.getFiles();
      if (entries && typeof entries.length === 'number') {
        for (var i = 0; i < entries.length; i++) {
          var entry = entries[i];
          if (!entry || isFolderObject(entry)) {
            continue;
          }
          var entryName = decodeEntryName(entry);
          if (!isFfxFileName(entryName)) {
            continue;
          }
          var destPath = joinFsPath(targetDirPath, entryName);
          var destFile = new File(destPath);
          if (typeof entry.copy === 'function') {
            var copied = entry.copy(destFile);
            if (copied) {
              synced.push(entryName);
            }
          }
        }
      }
    }

    var payload: SyncUserPresetsData = {
      synced: synced,
      sourceDir: sourceDirPath,
      targetDir: targetDirPath,
      skipped: false
    };
    return makeResult(true, action, startMs, payload, null);
  } catch (err) {
    return makeResult(false, action, startMs, null, formatError(err));
  }
}
