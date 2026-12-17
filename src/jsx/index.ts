/* ExtendScript Bundle Entrypoint */

import {
  smartCenterNull,
  moveAnchorGrid,
  alignLayersGrid,
  alignLayersZ,
  stepCti,
  jumpCti,
  trimLayersToWorkArea,
  batchRenameLayers,
  getProjectTree,
  selectLayers,
  inspectLayer,
  evalJsx,
  captureFrame,
  scanExpressionErrors
} from './ae/fastLayer';

import {
  smartTrimmedPrecomp,
  createCompSizedLayer,
  cropCompToBounds,
  invertLayerOrder
} from './ae/compTools';

import {
  resolveUserPresetsFolder,
  resolveBundledPresetsFolder,
  listEffectsAndPresets,
  applyEffectOrPresetOrExpr,
  captureFxSnapshot,
  applyFxSnapshot,
  syncUserPresets
} from './ae/fxConsole';

import {
  applyRandomTransform,
  applyRandomEffects,
  applyRandomGradient
} from './ae/randomizer';

export type {
  AnchorGridPosition,
  AlignGridMode,
  AlignZPosition,
  CtiStepUnit,
  CtiJumpKind,
  MoveAnchorOptions,
  AlignLayersOptions,
  AlignZOptions,
  AlignLayersData,
  AlignZData,
  CtiNavData,
  EvalErrorInfo,
  EvalResult,
  LayerBounds,
  WorldBounds,
  ProjectLayerNode,
  ProjectCompNode,
  ProjectTreePayload,
  SmartCenterNullOptions,
  SelectLayersOptions,
  SelectLayersPayload,
  InspectLayerOptions,
  InspectedKeyframe,
  InspectedProperty,
  InspectedEffectProperty,
  InspectedEffect,
  InspectedExpressionSummary,
  LayerInspectPayload,
  EvalJsxPayload,
  CaptureFrameOptions,
  CaptureFramePayload,
  ExpressionErrorInfo,
  ExpressionScanPayload
} from './ae/fastLayer';

export type {
  CompSizedLayerKind,
  CropCompMode,
  SmartTrimmedPrecompOptions,
  SmartTrimmedPrecompData,
  CreateCompSizedLayerOptions,
  CreateCompSizedLayerData,
  CropCompData,
  InvertLayerOrderData
} from './ae/compTools';

export type {
  FxConsoleItemKind,
  FxConsoleEffectItem,
  FxConsolePresetItem,
  FxConsoleExpressionItem,
  FxConsoleItem,
  ListEffectsAndPresetsOptions,
  ListEffectsAndPresetsData,
  FxConsoleApplyInput,
  ApplyFxItemData,
  FxSnapshotParam,
  FxSnapshotEffect,
  FxSnapshotData,
  ApplyFxSnapshotData,
  SyncUserPresetsOptions,
  SyncUserPresetsData
} from './ae/fxConsole';

export type {
  RandomizerMode,
  RandomizerResultData,
  TransformTarget,
  RandomValueMode,
  SizeTargetKind,
  AxisRangeOption,
  RandomTransformOptions,
  RandomEffectsOptions,
  GradientStop,
  GradientSamplingMode,
  GradientTarget,
  ShapeColorScope,
  ShapeColorGranularity,
  OtherLayerColorMode,
  RandomGradientOptions
} from './ae/randomizer';

export {
  smartCenterNull,
  moveAnchorGrid,
  alignLayersGrid,
  alignLayersZ,
  stepCti,
  jumpCti,
  trimLayersToWorkArea,
  batchRenameLayers,
  getProjectTree,
  selectLayers,
  inspectLayer,
  evalJsx,
  captureFrame,
  scanExpressionErrors,
  smartTrimmedPrecomp,
  createCompSizedLayer,
  cropCompToBounds,
  invertLayerOrder,
  resolveUserPresetsFolder,
  resolveBundledPresetsFolder,
  listEffectsAndPresets,
  applyEffectOrPresetOrExpr,
  captureFxSnapshot,
  applyFxSnapshot,
  syncUserPresets,
  applyRandomTransform,
  applyRandomEffects,
  applyRandomGradient
};

declare var $: any;

if (typeof $ !== 'undefined' && $) {
  if (!$.global) {
    $.global = {};
  }
  $.global.fastLayer_smartCenterNull = smartCenterNull;
  $.global.fastLayer_moveAnchorGrid = moveAnchorGrid;
  $.global.fastLayer_alignLayersGrid = alignLayersGrid;
  $.global.fastLayer_alignLayersZ = alignLayersZ;
  $.global.fastLayer_stepCti = stepCti;
  $.global.fastLayer_jumpCti = jumpCti;
  $.global.fastLayer_trimLayersToWorkArea = trimLayersToWorkArea;
  $.global.fastLayer_batchRenameLayers = batchRenameLayers;
  $.global.fastLayer_getProjectTree = getProjectTree;
  $.global.fastLayer_selectLayers = selectLayers;
  $.global.fastLayer_inspectLayer = inspectLayer;
  $.global.fastLayer_evalJsx = evalJsx;
  $.global.fastLayer_captureFrame = captureFrame;
  $.global.fastLayer_scanExpressionErrors = scanExpressionErrors;
  $.global.fastLayer_smartTrimmedPrecomp = smartTrimmedPrecomp;
  $.global.fastLayer_createCompSizedLayer = createCompSizedLayer;
  $.global.fastLayer_cropCompToBounds = cropCompToBounds;
  $.global.fastLayer_invertLayerOrder = invertLayerOrder;

  $.global.fxConsole_listEffectsAndPresets = listEffectsAndPresets;
  $.global.fxConsole_applyItem = applyEffectOrPresetOrExpr;
  $.global.fxConsole_captureSnapshot = captureFxSnapshot;
  $.global.fxConsole_applySnapshot = applyFxSnapshot;
  $.global.fxConsole_syncUserPresets = syncUserPresets;

  $.global.randomizer_applyTransform = applyRandomTransform;
  $.global.randomizer_applyEffects = applyRandomEffects;
  $.global.randomizer_applyGradient = applyRandomGradient;

  $.global.AE_FastLayer = {
    smartCenterNull: smartCenterNull,
    moveAnchorGrid: moveAnchorGrid,
    alignLayersGrid: alignLayersGrid,
    alignLayersZ: alignLayersZ,
    stepCti: stepCti,
    jumpCti: jumpCti,
    trimLayersToWorkArea: trimLayersToWorkArea,
    batchRenameLayers: batchRenameLayers,
    getProjectTree: getProjectTree,
    selectLayers: selectLayers,
    inspectLayer: inspectLayer,
    evalJsx: evalJsx,
    captureFrame: captureFrame,
    scanExpressionErrors: scanExpressionErrors
  };

  $.global.AE_CompTools = {
    smartTrimmedPrecomp: smartTrimmedPrecomp,
    createCompSizedLayer: createCompSizedLayer,
    cropCompToBounds: cropCompToBounds,
    invertLayerOrder: invertLayerOrder
  };

  $.global.AE_FxConsole = {
    listEffectsAndPresets: listEffectsAndPresets,
    applyItem: applyEffectOrPresetOrExpr,
    captureSnapshot: captureFxSnapshot,
    applySnapshot: applyFxSnapshot,
    syncUserPresets: syncUserPresets
  };

  $.global.AE_Randomizer = {
    applyTransform: applyRandomTransform,
    applyEffects: applyRandomEffects,
    applyGradient: applyRandomGradient
  };
}
