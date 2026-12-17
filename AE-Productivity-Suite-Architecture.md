---
title: AE Productivity Suite & Local AE MCP Bridge Architecture
tags:
  - after-effects
  - cep
  - mcp
  - bolt-cep
  - extendscript
phase: Phase 1.5+ (Milestones 1–3 & P1.5 UX Polish Implemented: Hardening, Anchor & Align v2, 2-Tier Nav, FX-Console Polish & Keybind Settings)
target_hosts: After Effects 2024-2026+
ws_endpoint: ws://127.0.0.1:8765
---

# AE Productivity Suite & Local AE MCP Bridge — Architecture

## 1. Overview, Positioning & Implemented Scope (Milestones 1–3 + P1.5 UX Polish)

The **AE Productivity Suite** is a Bolt CEP-compatible plugin and local **Model Context Protocol (MCP)** telemetry & control bridge for **Adobe After Effects 2024–2026+**, designed for real-time automation, visual inspection, and expression debugging with **Antigravity / Gemini**.

### Product Positioning & 3-Tier Feature Classification
The suite separates workflow automation, self-contained effects, and one-click multi-layer rigs into three distinct UX tiers, backed by the **AE MCP Bridge (`ws://127.0.0.1:8765`)**:

1. **Tier 1 — Panel-First Tools (Bolt CEP Compact Panel + Pop-up Launcher)**:
   - For operations that mutate multiple layers, timeline timing, keyframes, or project/comp settings (which AE Effects cannot natively control):
   - **Implemented**: **`Align | Comp | Layer`** utilities, **`FX-Console`** fuzzy search & A/B snapshot pop-up (`<Type>Modeless</Type>` CEP window + optional Windows Win32 frameless/pre-warmed helper `AeFxConsoleHelper.exe` + `fx-catalog-cache.json` + `.ffx` User Preset Sync + standalone hotkey `.jsx` scripts + `Keybind Settings` section), **`Toolbox`** 5-tab UI scaffolds (`Curve`, `EXR`, `Staircase`, `Palette`, `Audio`), and **CTI Stepper** (`← ⏳ →`).
   - **Planned (P2/P3)**: **`Parameter & Universal Effect Randomizer`** (`Utilities` → `Randomizer`: Mode A Transforms, Mode B Universal Effect `1D/2D/3D`, Mode C Gradient Color Randomizer), full **`Value Graph Curve Pad`** editor & keyframe micro-tools, **`Staircase Stagger`**, **`Text-to-Shape Decomposer`**, **`Luma Matte Overlay Builder`**, **`SVG / Vector Clean & Ground`**, **`Universal Nested Audio`**, and **`WIP Breakdown & Render`**.
2. **Tier 2 — Effect-First Flagships (Layer-Applied Effects with On-Demand "Open Designer" UI — Planned P2/P3)**:
   - Self-contained systems where all keyframeable parameters live directly in AE's **Effect Controls Panel**, and an on-demand trigger launches a dedicated visual Designer modal:
   - **Tier A (Custom Pseudo-Effect `.ffx` + CEP Modeless Designer — Planned P2/P3)**: **Kinetic Text Designer & Animator** (`AE_Suite_KineticText`, applied to a Text Layer to drive Text Animators/Expressions + visual preset/curve designer) and **MoGraph Cloner Controller** (`AE_Suite_Cloner`). Because `.ffx` Pseudo-Effects only expose parameter types (Slider/Checkbox/Dropdown/Color/Point) and cannot render native clickable buttons inside Effect Controls, the Designer opens via a **Selection-Aware Context Button** in the CEP Top Utility Strip whenever a layer with `AE_Suite_KineticText` or `AE_Suite_Cloner` is selected (with an optional P3 pass-through C++ `.aex` shell using `PF_ADD_BUTTON` + `PF_ADD_ARBITRARY2` for native `"Options..."` parity).
   - **Tier B (Native C++ `.aex` + `PF_ADD_ARBITRARY2` — Planned P3)**: **Procedural Visual / GPU Shader Flagships** (custom Glow, Particles, luminance-driven Pixel/CRT effects) with native `PF_ADD_BUTTON` / `Options...` triggers.
3. **Tier 3 — Hybrid Generators (Panel One-Click Build → Effect Controls Rig — Planned P2)**:
   - The CEP Panel executes multi-layer setup once, leaving ongoing artist controls inside AE's **Effect Controls Panel** on a master controller layer:
   - **EXR `EXtractoR` Pass Splitter**, **Rigging & Path Workbench (3D Camera / Path Rig)**, and **Master Palette (`PALETTE_CTRL`)**.
- **AE MCP Telemetry (`ws://127.0.0.1:8765`)**: Local Node.js MCP Server exposing `ae://status`, `ae://console/output`, `ae://console/problems`, and `get_project_tree` (plus v2 control/visual inspection tools) for Antigravity/Gemini real-time debugging.

Milestones 1–3 + P1.5 UX Polish (**Phase 1 + Phase 1.5 Hardening, Anchor & Align v2, 2-Tier Nav, FX-Console UX Polish & Keybind Section**) are fully implemented across all three runtime tiers:

1. **ExtendScript ES3 Engine (`src/jsx/ae/*.ts` -> `dist/cep/jsx/index.jsx`)**:
   - **Shared ES3 Helper Layer (`src/jsx/ae/aeUtils.ts`)**: Centralizes pure-ES3 utilities (`toJson` / depth-capped `serializeEs3`, `withUndoGroup`, `getSeparatedAxisProp`, `resolveAnchorFactors`, `getLayerType`), **Parent-Chain 2D Affine Matrix Math** (`getLayerLocalToParentMatrix`, `multiplyMatrix2D`, `getParentChainMatrix`, `getLayerWorldMatrix`, `transformPoint2D`, `worldToParentDelta`, `getLayerVisualWorldBounds`, `offsetLayerPosition`, `offsetLayerPositionAllKeys`), and **3D Z-Axis Helpers** (`isThreeDLayer`, `readLayerScaleZ`, `getLayerPositionZ`, `getParentChainScaleZ`, `getLayerWorldZ`, `offsetLayerZ`).
   - **Fast Layer & MCP v2 Engine (`src/jsx/ae/fastLayer.ts`)**:
     - `smartCenterNull(options?)` — creates a centroid-aligned Null (`CTRL_Null`), places it above the topmost selected layer, and preserves child world transforms via `setParentWithJump()`.
     - `moveAnchorGrid(position, options?)` — moves anchor points across the 9-grid (`tl`..`br`) + `'bottom'` while compensating `Position` in parent-local space (`useWorldSpace = false`) for `sourceRectAtTime()`, scale, 2D Z-rotation, 3D Z preservation, and `dimensionsSeparated`, with `key`, `nullMode`, and `forEachLayer` support.
     - `alignLayersGrid(mode, position, options?)` — aligns selected layers' parent-chain-aware 4-corner visual bounding boxes to `comp`, `selection`, or `target` (explicit `targetLayerIndex` or legacy `selected[0]`), with `key`, `nullMode`, and `forEachLayer` (per-layer Nulls or 1 shared Null + pull + `setParentWithJump()`).
     - `alignLayersZ(mode, zAlign, options?)` — aligns flat 3D layers along Z (`'front'`, `'mid'`, `'back'`) across `comp`, `selection`, or `target`, supporting `zSpread`, `key`, `nullMode` (3D Nulls), and `forEachLayer`.
     - `stepCti(direction, unit)` & `jumpCti(kind)` — zero-undo-group timeline navigation (`frame`, `ten_frames`, `second`; `comp_start`, `comp_end`, `prev_in`, `next_in` with `1e-4`s NTSC epsilon).
     - `trimLayersToWorkArea()` & `batchRenameLayers(prefix, startIndex?)` — trims layers to Work Area or renames `<prefix>_01`, `<prefix>_02`, ...
     - `getProjectTree(compName?)`, `selectLayers(options?)`, `inspectLayer(options?)`, `evalJsx(code, undoLabel?)`, `captureFrame(options?)`, and `scanExpressionErrors(compName?)` — full read/write MCP v2 control and diagnostic primitives.
   - **Comp & Pre-Comp Utilities (`src/jsx/ae/compTools.ts`)**:
     - `smartTrimmedPrecomp(options?)` — pre-composes selected layers trimmed tightly to `[minIn, maxOut]` ± `handleFrames`, resets inherited `workAreaStart` before shortening `precomp.duration`, and aligns the outer precomp layer.
     - `createCompSizedLayer(kind, options?)` — modal-free creation of `'adjustment'`, `'bg_solid'`, `'bg_shape'`, `'null'`, and `'guide'` (Rule-of-Thirds + 90%/80% Safe-Zone vectors) trimmed to the Work Area.
     - `cropCompToBounds(mode, padding?)` — crops comp to `'roi'` or `'selection'` bounds, clamping dimensions to `[4, 30000]` and offsetting unparented top-level layers across all keyframes (`offsetLayerPositionAllKeys`).
     - `invertLayerOrder()` — reverses stacking order of selected layers in place without disturbing unselected slots.
   - **FX-Console & `.ffx` Sync Backend (`src/jsx/ae/fxConsole.ts`)**:
     - `listEffectsAndPresets(options?)` (read-only) — enumerates `app.effects`, recursively scans AE `User Presets` (depth cap `4`) and `options.presetDirs` for `*.ffx` files, and appends curated built-in ES3 expression snippets.
     - `applyEffectOrPresetOrExpr(item)` (single `withUndoGroup`) — applies effects (`ADBE Effect Parade`), `.ffx` presets (`layer.applyPreset()`), or expressions to selected layers/properties.
     - `captureFxSnapshot()` (read-only) & `applyFxSnapshot(snapshot)` (single `withUndoGroup`) — captures and restores `selected[0]`'s effect parade and readable parameter values for A/B comparison.
     - `syncUserPresets(options?)` (zero undo groups) — copies bundled `*.ffx` presets from `<extensionRoot>/presets` into `<User Presets>/AE_Suite/` (auto-resolving AE release year via `2000 + major`).
   - **Export Surface (`src/jsx/index.ts`)**: Binds all **18** `$.global.fastLayer_*` functions, **5** `$.global.fxConsole_*` functions, `$.global.AE_FastLayer` (14 methods), `$.global.AE_CompTools` (4 methods), and `$.global.AE_FxConsole` (5 methods).
2. **Bolt CEP React/TypeScript Panel, Modeless Launcher & Win32 Helper (`src/js/`, `src/win32/`, `scripts/` & `public/`)**:
   - Ultra-compact `#1d1d1d` dark UI (`FastLayerBar.tsx`, `CompToolsSection.tsx`, `LayerToolsSection.tsx`, `ToolboxSection.tsx`, `KeybindSettingsSection.tsx`, `FxConsoleModal.tsx`, `styles.css`) using `color-scheme: dark` and strictly fluid CSS units (`rem`, `%`, `fr`, `clamp()`, zero `px` rules including `::-webkit-scrollbar`) and inline SVG icons.
   - **2-Tier Compact Navigation**: Top workspace switcher (**`Utilities`** | **`Toolbox`**) + persistent header utility cluster (**`Keybind Settings`** gear toggle `aria-label="Keybind Settings"`, live MCP status dot, collapse chevron — header `FX` button removed in favor of `Keybind Settings` → `Launch FX-Console` fallback and `.jsx` hotkey triggers):
     - **`Utilities`** → **`Align`** (4-mode strip `Anchor | Comp | Selection | Target`, `Target Layer` dropdown + refresh, 9-grid + `Bottom`, `3D` Z column `Front | Mid | Back` + `Z-Spread`, persisted `Key` / `Null` / `For Each Layer` toggles, and bottom CTI Stepper `← ⏳ →` + `?` help) | **`Comp`** (`Smart Pre-Comp`, `Safe Guide`, `Crop ROI`, `Crop Sel`, `Invert Order`) | **`Layer`** (`Adj Layer`, `BG Solid`, `Comp Null`, `BG Shape`, `Trim Work Area`, `Batch Rename`, `Sync Status`; standalone `Center Null + Parent` UI button removed in favor of `Align` `Null` mode while `smart_center_null` remains on MCP).
     - **`Toolbox`** → 5 P2/P3 roadmap UI scaffolds (**`Curve`** | **`EXR`** | **`Staircase`** | **`Palette`** | **`Audio`**).
   - **FX-Console Pop-up & Win32 Window Polish (`FxConsoleModal.tsx`, `App.tsx`, `win32FxWindow.ts`, `fxCatalogCache.ts`, `src/win32/AeFxConsoleHelper.cs`, `scripts/build-win32.mjs`, `public/fx-console.html`, `public/scripts/*.jsx`)**: `<Type>Modeless</Type>` CEP window (`com.ae.productivity.suite.fxconsole`, explicitly NOT `<Type>Custom</Type>`) paired on Windows with `AeFxConsoleHelper.exe` (`WS_CAPTION` strip, `SW_HIDE`/`SW_SHOW` pre-warming, DPI-aware cursor-clamped placement) and pure-CEP fallbacks (`setWindowTitle("FX-Console")`, `color-scheme: dark`, `rem` scrollbars, in-panel drawer fallback). Includes `fx-catalog-cache.json` + `CSXSEvent` delivery/invalidation, `applyItem` + `100ms` (`FX_BLUR_DISMISS_DEBOUNCE_MS`) blur auto-dismiss guarded by `isBusyRef` / `isEditingAlias`, and zero-reselection re-open lifecycle.
   - **Single-Writer Atomic Persistence (`src/js/lib/configStore.ts` & `src/js/lib/fxCatalogCache.ts`)**: `ConfigStore` persists `SuiteConfigV1` to `Folder.userData/AEProductivitySuite/config.json` via serialized Promise queue + advisory `.lock` + disk re-read + unique temp-file atomic rename (`alignPrefs`, `fxConsole`, `palette`, `customCurves`, and optional `keybinds?: { fxConsole?: string; alignCenter?: string }`), alongside `PresetSchemaV1` (`*.aepreset.json`) validation (`validatePresetSchema`). `FxCatalogCacheStore` persists the FX catalog separately to `Folder.userData/AEProductivitySuite/fx-catalog-cache.json`.
   - **Hardened Bridge (`src/js/lib/cepBridge.ts`)**: Serialized FIFO `evalQueue` wrapping `evalJsx` / `evalJsxQuiet`, per-instance `sessionId` + `focused` telemetry, auto-sync `ae://status` + expression scan on connect (`autoSyncOnConnect`), deduplication via `reportedExprErrors`, and all 10 `rpc_request` handlers.
3. **Node.js MCP Server (`src/mcp/mcpServer.ts`)**:
   - Hosts `WebSocketServer` on `ws://127.0.0.1:8765` (`AE_MCP_WS_PORT` override) with **WebSocket `Origin` guard** (`isAllowedWebSocketOrigin`), **Multi-Window AE Session Guard** (`sessions` Map tracking `sessionId`, `focused`, `hasActiveComp`, and automatic fallback selection), **per-tool RPC timeouts** (`30000ms` for `capture_frame`/`eval_jsx`, `5000ms` default), and clean `StdioServerTransport` shutdown (`installProcessShutdownHandlers`).
   - Exposes MCP resources `ae://status`, `ae://console/output` (FIFO `500`), `ae://console/problems` (FIFO `200`, including `propertyPath` & `expression`) and **10 `zod`-validated MCP tools**.

---

## 2. 3-Tier AE MCP Bridge v2 Flowchart

```mermaid
flowchart LR
  subgraph Tier1["Tier 1: Adobe After Effects Host - ES3 ExtendScript"]
    JSX["dist/cep/jsx/index.jsx - IIFE ES5/ES3 Bundle"]
    UTILS["aeUtils.ts: toJson/serializeEs3, withUndoGroup, Parent-Chain Matrix & 3D Z, offsetAllKeys"]
    FL["fastLayer.ts: Anchor/Align 9-Grid + 3D Z, CTI Step/Jump, Null, Trim, Rename, MCP v2 Ops"]
    CT["compTools.ts: Smart Pre-Comp, Comp Creators, Crop ROI/Sel, Invert Order"]
    FX["fxConsole.ts: Effects/FFX/Expr Catalog, Apply, A/B Snapshot, User Preset Sync"]
    ER["EvalResult JSON: ok, action, durationMs, data, error"]
    JSX --> UTILS
    UTILS --> FL
    UTILS --> CT
    UTILS --> FX
    FL --> ER
    CT --> ER
    FX --> ER
  end

  subgraph Tier2["Tier 2: Bolt CEP Panel + Modeless FX-Console - React 18 / TS / Vite"]
    UI["FastLayerBar + Sections + KeybindSettingsSection + FxConsoleModal + configStore + fxCatalogCache + win32FxWindow"]
    BR["cepBridge.ts - CepMcpBridge (FIFO evalQueue, sessionId/focus, Auto-Sync, 10 RPC Handlers)"]
    EVAL["__adobe_cep__.evalScript / CSInterface Fallback"]
    WS_C["WebSocket Client - ws://127.0.0.1:8765 (Main Panel)"]
    UI -->|"User Action"| BR
    BR -->|"Invoke $.global.fastLayer_* / fxConsole_*"| EVAL
    EVAL <-->|"EvalScript Call and EvalResult JSON"| JSX
    BR -->|"hello / status / console / problem / rpc_response"| WS_C
    WS_C -->|"rpc_request: 10 MCP v2 Methods"| BR
  end

  subgraph Tier3["Tier 3: Node.js MCP Server - src/mcp/mcpServer.ts"]
    WSS["WebSocketServer - 127.0.0.1:8765 (Origin Guard + Multi-Window Session Guard + Per-Tool Timeouts)"]
    STATE["In-Memory State: AeStatusPayload, ConsoleOutput FIFO 500, Problems FIFO 200"]
    MCP["McpServer - StdioServerTransport + Clean stdin/transport Shutdown"]
    RES["Resources: ae://status, ae://console/output, ae://console/problems"]
    TOOLS["10 MCP Tools: Tree, Inspect, Eval, Capture PNG, Expr Scan, Fast Layer Ops"]
    WS_C <-->|"JSON Wire Frames"| WSS
    WSS -->|"hello / status"| STATE
    WSS -->|"console: jsx_timing, error, expr_error, log, warn"| STATE
    WSS -->|"problem + auto-derived error/expr_error"| STATE
    WSS <-->|"rpc_request / rpc_response"| MCP
    STATE --> RES
    MCP --> TOOLS
  end

  subgraph Client["Tier 4: AI Client - Antigravity / Gemini"]
    AI["Antigravity / Gemini MCP Host"]
  end

  RES -->|"Read Status, Console & Problems"| AI
  TOOLS <-->|"MCP stdio JSON-RPC + Image Blocks"| AI
```

### Real-Time Wire Protocol (`ws://127.0.0.1:8765`)

| Direction | Frame `type` | Key Fields | Server / Bridge Handling |
| --- | --- | --- | --- |
| CEP -> MCP | `hello` / `status` | `payload: { sessionId, focused, aeVersion, activeComp, bitDepth, pluginState, viewport }` | Tracks per-socket session in `sessions` Map; promotes `activeClient` only when focused/active (avoiding multi-window hijack) and updates `AeStatusPayload`. Sent automatically on connect, window `focus`/`blur`, and `refreshStatusFromAe()`. |
| CEP -> MCP | `console` | `payload: { level, source, message, action?, durationMs?, meta? }` | Appends `ConsoleEntry` to `consoleOutput` (max `500`). If `level` is `'error'` or `'expr_error'`, derives a `ProblemEntry` (propagating `meta.comp`, `meta.layer`, `meta.line`, `meta.propertyPath`, `meta.expression`) into `problems`. |
| CEP -> MCP | `problem` | `payload: { severity, source, message, layer?, comp?, line?, action?, propertyPath?, expression? }` | Appends `ProblemEntry` directly to `problems` (max `200`). |
| MCP -> CEP | `rpc_request` | `requestId, method, params?` | Dispatched to `activeClient` with per-tool timeout (`30000ms` for `capture_frame`/`eval_jsx`, `5000ms` default). CEP serializes `evalScript` via FIFO `evalQueue`, validates parameters via `buildRpcScript()`, invokes `$.global.fastLayer_*`, and returns `rpc_response`. |
| CEP -> MCP | `rpc_response` | `requestId, ok, data?, error?` | Resolves or rejects matching entry in `pendingRpcs` and clears its timeout timer. On `get_project_tree` / `scan_expression_errors`, CEP also updates status / `reportedExprErrors`. |

### MCP v2 Tools & RPC Endpoints (`MCP -> CEP -> ExtendScript`)

| MCP Tool (`mcpServer.ts`) | `zod` Input Parameters | WebSocket `method` | ExtendScript Entrypoint (`$.global.*`) | Undo Group |
| --- | --- | --- | --- | --- |
| `get_project_tree` | `{ compName?: string }` | `get_project_tree` | `fastLayer_getProjectTree(compName)` | Read-only (0) |
| `smart_center_null` | `{ name?: string, parentSelected?: boolean }` | `smart_center_null` | `fastLayer_smartCenterNull(options)` | Single |
| `move_anchor_grid` | `{ position: 'tl' \| 'tc' \| ... \| 'bottom' }` | `move_anchor_grid` | `fastLayer_moveAnchorGrid(position)` | Single |
| `trim_layers_to_work_area` | `{}` | `trim_layers_to_work_area` | `fastLayer_trimLayersToWorkArea()` | Single |
| `batch_rename_layers` | `{ prefix: string, startIndex?: number }` | `batch_rename_layers` | `fastLayer_batchRenameLayers(prefix, startIndex)` | Single |
| `select_layers` | `{ compName?, layerIndices?, layerNames?, deselectOthers? }` | `select_layers` | `fastLayer_selectLayers(options)` | Single |
| `inspect_layer` | `{ compName?, layerIndex?, layerName? }` | `inspect_layer` | `fastLayer_inspectLayer(options)` | Read-only (0) |
| `eval_jsx` | `{ code: string, undoLabel?: string }` | `eval_jsx` | `fastLayer_evalJsx(code, undoLabel)` | Single |
| `capture_frame` | `{ compName?, time?, outputPath?, returnBase64? }` | `capture_frame` | `fastLayer_captureFrame(options)` | Read-only (0) |
| `scan_expression_errors` | `{ compName?: string }` | `scan_expression_errors` | `fastLayer_scanExpressionErrors(compName)` | Read-only (0) |

> [!TIP]
> **`capture_frame` Temp Cleanup & Image Blocks**: When `outputPath` is omitted, `mcpServer.ts` allocates a temporary path under `os.tmpdir()/ae-mcp-frames/frame-<uuid>.png`, instructs AE to render via `comp.saveFrameToPng()`, returns both the JSON metadata (`text`) and base64 PNG (`image`, when `returnBase64 !== false`), and deletes the temp PNG in a `finally` block (user-supplied `outputPath` files are kept).

---

## 3. Math, Design Notes & Edge-Case Analysis

### Step 1: Coordinate Derivations

#### A. Layer Bounds, Transform Extraction & Visual AABB (`aeUtils.ts`)

At composition time $t = \text{comp.time}$:

1. **Local Bounds (`getLayerBounds(layer, t)`)**:
   - Attempts `rect = layer.sourceRectAtTime(t, false)`.
   - If `rect` is valid with `rect.width > 0 || rect.height > 0`, returns:
     $$\text{bounds} = \{ \text{left}: \text{rect.left},\ \text{top}: \text{rect.top},\ \text{width}: \text{rect.width},\ \text{height}: \text{rect.height} \}$$
   - Otherwise (e.g., `CameraLayer`, `LightLayer`, `NullLayer`, or zero-rect layers), falls back to:
     $$\text{bounds} = \{ \text{left}: 0,\ \text{top}: 0,\ \text{width}: \text{layer.width} \lor 0,\ \text{height}: \text{layer.height} \lor 0 \}$$
2. **Current Anchor (`readAnchorPoint`) & Scale (`readLayerScale`)**:
   $$\mathbf{a}_{\text{old}} = (a_x, a_y[, a_z]), \qquad s_x = \frac{\text{Scale}[0]}{100}, \quad s_y = \frac{\text{Scale}[1]}{100}$$
3. **2D Z-Rotation (`readLayerRotationZ`)**:
   - Reads `'ADBE Rotate Z'` / `'Rotation'` (with `'Z Rotation'` fallback) in degrees $\theta$, converted to radians $\phi = \frac{\theta \cdot \pi}{180}$, $c = \cos(\phi)$, $s = \sin(\phi)$.
4. **Parent-Chain 2D Affine Matrix & Visual World Bounds (`getLayerVisualWorldBounds`, `aeUtils.ts`)**:
   - Because ExtendScript has no `toComp()` method, each layer's local-to-parent 2D affine 6-tuple $[a, b, c, d, t_x, t_y]$ is built in `getLayerLocalToParentMatrix(layer, t)` as $M_L = T(P) \cdot R(\phi) \cdot S(s_x, s_y) \cdot T(-a_x, -a_y)$:
     $$a = s_x c, \quad b = s_x s, \quad c_{\text{mat}} = -s_y s, \quad d = s_y c, \quad t_x = P_x - (a \cdot a_x + c_{\text{mat}} \cdot a_y), \quad t_y = P_y - (b \cdot a_x + d \cdot a_y)$$
   - `getParentChainMatrix(layer, t)` walks `while (cur)` up `layer.parent` (with cycle detection and max depth `64`), composing $M_{\text{parent}} = M_{\text{cur}} \cdot M_{\text{parent}}$ via `multiplyMatrix2D()`, and `getLayerWorldMatrix(layer, t)` yields $M_{\text{world}} = M_{\text{parent}} \cdot M_L$.
   - Transforming the 4 local `getLayerBounds(layer, t)` corners with `transformPoint2D()` and taking $\min/\max$ yields `{ left, top, width, height, right, bottom, centerX, centerY }`.
   - **Inverse Parent Delta (`worldToParentDelta`) & Keyframe Safety**: When `offsetLayerPosition(layer, t, dx, dy, useWorldSpace)` or `offsetLayerPositionAllKeys(layer, dx, dy, fallbackTime, useWorldSpace)` is called with `useWorldSpace !== false` on a parented layer, $(dx, dy)$ is multiplied by the inverse $2\times 2$ submatrix of `pm = getParentChainMatrix(layer, t)` (evaluated per keyframe `keyTime(k)` when keyframed; returning `[0, 0]` if $|\det(\text{pm})| \le 10^{-8}$). `moveAnchorGrid` passes `useWorldSpace = false` because anchor-point compensation lives in the layer's parent-local coordinate space.

5. **3D Z-Axis Math (`getLayerWorldZ`, `offsetLayerZ`, `aeUtils.ts`)**:
   - Standard AE 3D layers are flat (`0` Z-thickness). `getLayerWorldZ(layer, t)` composes the 1D affine transform $z_{\text{world}} = P_z + (z_{\text{child}} - A_z) \cdot (S_z / 100)$ up the parent chain (cycle/depth-64 guarded, supporting `dimensionsSeparated` via `ADBE Position_2`).
   - `offsetLayerZ(layer, t, dz, useAllKeys)` divides world `dz` by `getParentChainScaleZ(layer, t)` (skipping cleanly when $|\text{parentScaleZ}| \le 10^{-8}$) and preserves X/Y across static values or all keyframes `1..numKeys`.

#### B. 9-Grid Anchor & Align v2 (`moveAnchorGrid`, `alignLayersGrid`, `alignLayersZ`) + CTI Stepper

1. **Normalized Grid Factors (`resolveAnchorFactors(position)`)**:
   - $n_x \in \{0, 0.5, 1\}$ (`l`, `c`, `r`), $n_y \in \{0, 0.5, 1\}$ (`t`, `m`, `b`); `'bottom'` maps identically to `'bc'`: $(n_x, n_y) = (0.5, 1)$.
2. **Anchor Mode (`moveAnchorGrid(position, options?)`)**:
   - Computes $a_{x,\text{new}} = \text{left} + \text{width} \cdot n_x$, $a_{y,\text{new}} = \text{top} + \text{height} \cdot n_y$ (preserving $a_{z,\text{old}}$ if 3D) and compensates `Position` in parent-local space (`useWorldSpace = false`) via $+R(\phi) \cdot S \cdot (\Delta a_x, \Delta a_y)^T$:
     $$\begin{bmatrix} \Delta P_x \\ \Delta P_y \end{bmatrix} = \begin{bmatrix} \Delta x \cdot s_x \cdot c - \Delta y \cdot s_y \cdot s \\ \Delta x \cdot s_x \cdot s + \Delta y \cdot s_y \cdot c \end{bmatrix}$$
   - When `options.key === true`, shifts all Anchor and Position keyframes; when `options.nullMode === true`, creates per-layer or shared `CTRL_*` Nulls at the target anchor point and parents via `setParentWithJump()`.
3. **2D Align Modes (`alignLayersGrid(mode, position, options?)`)**:
   - Resolves the reference box $\text{refBox}$:
     - `'comp'`: $\{ \text{left}: 0,\ \text{top}: 0,\ \text{width}: \text{comp.width},\ \text{height}: \text{comp.height} \}$.
     - `'selection'`: union AABB across all selected layers' `getLayerVisualWorldBounds`.
     - `'target'`: uses explicit `options.targetLayerIndex` (`1..numLayers`, aligning all selected non-target layers) or legacy `selected[0]` stationary when omitted.
   - For each aligned layer $j$, offsets `Position` in world space (`useWorldSpace = true`, or across all keyframes via `offsetLayerPositionAllKeys()` when `options.key === true`) by:
     $$\Delta P_x = (\text{refBox.left} + \text{refBox.width} \cdot n_x) - (\text{box}_j.\text{left} + \text{box}_j.\text{width} \cdot n_x)$$
     $$\Delta P_y = (\text{refBox.top} + \text{refBox.height} \cdot n_y) - (\text{box}_j.\text{top} + \text{box}_j.\text{height} \cdot n_y)$$
   - When `options.nullMode === true`: `forEachLayer === true` creates one `CTRL_<layer>` Null per selected layer at its own `(nx, ny)` point and parents it; `forEachLayer === false` creates **1 shared `CTRL_Null`** at `refBox`'s `(nx, ny)` point, pulls/aligns aligned layers to that Null, and parents them via `setParentWithJump()`.
4. **3D Z Alignment (`alignLayersZ(mode, zAlign, options?)`)**:
   - Operates on selected `threeDLayer === true` layers (`'front'` = $\min Z$, `'back'` = $\max Z$, `'mid'` = $(\min Z + \max Z)/2$; `'comp'` target Z = `0`). Applies optional `zSpread` step offset $i \cdot (\text{zAlign} === \text{'back'} ? -\text{zSpread} : \text{zSpread})$ and supports `key`, `nullMode` (3D Nulls), and `forEachLayer`.
5. **CTI Stepper (`stepCti` & `jumpCti`)**:
   - Zero-undo-group timeline navigation clamped to `[0, comp.duration]` (`comp_end` lands on `Math.max(0, duration - 1 / frameRate)`). `prev_in` / `next_in` use a `1e-4`s tolerance so NTSC rates (`23.976` / `29.97` fps) never stall on the current layer's `inPoint`.

#### C. Smart Center Null (`smartCenterNull`) & Comp Tools (`compTools.ts`)

1. **Smart Center Null**: Computes the bounding-box centroid $(c_x, c_y)$ across each selected layer's visual center `(bounds.centerX, bounds.centerY)`, creates `CTRL_Null` above the topmost selected layer (`moveBefore`), sets its Position, and parents selected layers via `setParentWithJump(nullLayer)`.
2. **Smart Trimmed Pre-Comp (`smartTrimmedPrecomp`)**:
   - Computes $\text{trimStart} = \max(0, \min_i(\text{inPoint}_i) - h / \text{fps})$ and $\text{trimEnd} = \min(\text{comp.duration}, \max_i(\text{outPoint}_i) + h / \text{fps})$, validating $\text{trimEnd} - \text{trimStart} \ge 1/\text{fps}$.
   - Calls `comp.layers.precompose(sortedIndices, name, true)`, shifts inner layers by $-\text{trimStart}$, resets `precomp.workAreaStart = 0; precomp.workAreaDuration = newDuration` before setting `precomp.duration = newDuration`, and sets the outer precomp layer to `startTime = trimStart`, `inPoint = trimStart`, `outPoint = trimEnd`.
3. **Crop Comp to Bounds (`cropCompToBounds`)**:
   - Resolves `cropLeft, cropTop, cropWidth, cropHeight` from `comp.regionOfInterest` (array `[l, t, r, b]` or object `{ left, top, width, height }`) or selected layers' union AABB $\pm\ \text{padding}$.
   - Clamps integer dimensions to $[4, 30000]$, shifts **only unparented top-level layers** (`!layer.parent`) across all keyframes (`1..numKeys`) by $(-\text{cropLeft}, -\text{cropTop})$ via `offsetLayerPositionAllKeys()`, and sets `comp.width` / `comp.height`.
4. **Invert Layer Order (`invertLayerOrder`)**:
   - Reverses only the selected indices in an in-memory layer list and applies moves bottom-up (`moveToEnd` then `moveBefore`) so unselected layers stay in their exact relative slots.

#### D. FX-Console & `.ffx` User Preset Sync (`fxConsole.ts`, `FxConsoleModal.tsx`, `win32FxWindow.ts`, `fxCatalogCache.ts`, `AeFxConsoleHelper.cs`)

1. **AE User Presets Folder Resolution & Auto-Sync**:
   - `resolveUserPresetsFolder()` maps `app.version` major (`parseInt(aeApp.version, 10)`) to the AE release year via `2000 + major` (e.g., `"25.1.0x68"` → `2025`), resolving `Folder.myDocuments/Adobe/After Effects <year>/User Presets` (with fallback scan across `After Effects *` folders).
   - `syncUserPresets()` copies bundled `*.ffx` files from `dist/cep/presets/` into `<User Presets>/AE_Suite/` on startup (and on demand via **Sync .ffx**) with zero undo groups.
2. **Modeless Manifest, Win32 Frameless Helper & Pure-CEP Fallback (`public/CSXS/manifest.xml`, `AeFxConsoleHelper.cs`, `win32FxWindow.ts`)**:
   - `com.ae.productivity.suite.fxconsole` (`public/fx-console.html`, `<title>FX-Console</title>`) MUST remain **`<Type>Modeless</Type>`** with `<AutoVisible>false</AutoVisible>` — **explicitly NOT `<Type>Custom</Type>`** (which is reserved for invisible background extensions and risks AE freezes).
   - **Windows Win32 Helper (`src/win32/AeFxConsoleHelper.cs` → `dist/cep/bin/AeFxConsoleHelper.exe`)**: Compiled automatically after Vite build by `scripts/build-win32.mjs` (`npm run build:win32`) using `.NET Framework 4.x csc.exe` when present on Windows (skipping gracefully with exit `0` on non-Windows or when `csc.exe` is unavailable). Invoked via CEP Node.js `child_process.execFile` (`Win32FxWindowController` in `src/js/lib/win32FxWindow.ts`, `1500ms` timeout, pure-browser/jsdom graceful fallback `{ ok: false, fallback: true }` without static `node:*` imports):
     - Enables DPI awareness (`SetProcessDpiAwarenessContext((IntPtr)(-4))` `PER_MONITOR_AWARE_V2`, fallback `SetProcessDPIAware()`).
     - Filters `EnumWindows` strictly by exact `Ordinal` window title (`"FX-Console"` default, fallback `"AE Suite FX-Console"`) **and** owning process name (`CEPHtmlEngine` or `AfterFX`, case-insensitive).
     - `show`: strips `WS_CAPTION` (`0x00C00000`) + applies `DWMWA_USE_IMMERSIVE_DARK_MODE` (`20`), reads cursor via `GetCursorPos` and monitor work area via `MonitorFromPoint` + `GetMonitorInfo` (`rcWork`), clamps `(x, y)` cleanly inside `rcWork`, shows via `SetWindowPos(..., SWP_SHOWWINDOW)` + `ShowWindow(..., SW_SHOW)`, and acquires foreground focus across AE's thread lock via `AttachThreadInput` + `BringWindowToTop` + `SetForegroundWindow`.
     - `hide`: calls `ShowWindow(..., SW_HIDE)` so the Chromium view stays pre-warmed for zero-latency re-open; also supports `frameless` and `status`.
   - **Pure-CEP Fallback**: When the Win32 helper is unavailable (non-Windows or missing `.exe`), `App.tsx` sets the window title via `cep.invokeSync('setWindowTitle', 'FX-Console')` (with `setWindowTitle` / `CSInterface` fallbacks), `styles.css` enforces `color-scheme: dark` and `rem`-based `::-webkit-scrollbar` (`0px` rule intact), and `handleCloseModeless()` falls back to `cep.closeExtension()` (or toggles the in-panel drawer outside CEP).
3. **Catalog Cache & `CSXSEvent` Invalidation (`src/js/lib/fxCatalogCache.ts`)**:
   - `FxCatalogCacheStore` stores `FxCatalogCacheV1` (`{ schemaVersion: 1, updatedAt, invalidated, items }`) separately from `config.json` at `Folder.userData/AEProductivitySuite/fx-catalog-cache.json` (atomic temp-file + rename, `localStorage` & in-memory fallbacks).
   - Main Panel startup (`App.tsx`) runs `fxConsole_syncUserPresets()`, invalidates cache if new `.ffx` files synced, warms `fxConsole_listEffectsAndPresets()` if cache is missing/invalidated, and broadcasts `FX_CONSOLE_CATALOG_EVENT` (`com.ae.productivity.suite.fxconsole.catalog`).
   - `FxConsoleModal` reads `fxCatalogCache.readCache()` on mount/re-open and listens to `FX_CONSOLE_CATALOG_EVENT` (`update` / `invalidate`), avoiding redundant `evalScript` catalog scans unless empty or invalidated. Clicking **Sync .ffx** or **Refresh FX Catalog** invalidates disk cache, broadcasts `invalidate`, re-fetches `fxConsole_listEffectsAndPresets()`, writes fresh cache, and broadcasts `update`.
4. **Auto-Dismiss, Debounced `blur` & Pre-Warmed Re-Open Lifecycle (`App.tsx`, `FxConsoleModal.tsx`)**:
   - `App.tsx` skips `cepBridge.connect()` in `modeless` mode (avoiding duplicate WebSocket clients competing for `activeClient`).
   - **Apply Auto-Dismiss**: `applyItem()` calls `dismissNow()` (`onClose()`) immediately when `result.ok === true`; on `result.ok === false`, the window remains open and displays the error in `fx-console-feedback`.
   - **Debounced `blur` Guard**: In `modeless` mode, `window` `'blur'` starts a `100ms` (`FX_BLUR_DISMISS_DEBOUNCE_MS`) timer to call `dismissNow()`, **suppressed** whenever `isBusyRef.current === true` (across `applyItem`, `handleCaptureSnapshot`, `handleApplySnapshot`, `handleSyncPresets`, `handleRefreshCatalog`), `editingAliasIdRef.current !== null` (`isEditingAlias`), or `dismissedRef.current === true`; cancelled immediately on `window` `'focus'`, `openSignal`, busy/alias start, or unmount.
   - **Zero-Reselection Re-Open**: Main Panel `openOrToggleFxConsole()` pushes cached catalog via `FX_CONSOLE_CATALOG_EVENT`, calls `win32Controller.showAtCursor()` (or `requestOpenExtension`), and dispatches `FX_CONSOLE_SHOW_EVENT` (`com.ae.productivity.suite.fxconsole.show`). If the Main Panel is closed when `AE_Suite_FX_Console.jsx` fires `FX_CONSOLE_OPEN_EVENT`, Modeless `App.tsx` uses a `50ms` (`OPEN_FALLBACK_DELAY_MS`) timer to call `showAtCursor()` itself and increment `openSignal`. On `openSignal` (or `focus` while `isDismissedRef.current === true`), `FxConsoleModal` resets `query = ''`, `selectedIndex = 0`, and alias editing state, focuses `searchInputRef`, re-reads `pins`/`aliases` from `config.json`, and checks `fxCatalogCache` — never requiring layer reselection.

---

### Step 2: Beginner-Friendly Design Notes (Why AE Requires These Patterns)

Why does `src/jsx/ae/aeUtils.ts` look different from modern browser JavaScript?

| Pattern / API | Why After Effects ExtendScript Requires It |
| --- | --- |
| **`setParentWithJump(nullLayer)`** | Plain `layer.parent = nullLayer` re-interprets child coordinates in the new parent's local space, making layers visibly jump. `setParentWithJump()` automatically converts child Position, Scale, and Rotation so visuals stay locked. |
| **`dimensionsSeparated` (`ADBE Position_0/1/2`)** | When an artist clicks *Separate Dimensions*, reading/writing `[x, y]` on `ADBE Position` throws or does nothing. `aeUtils.ts` checks `posProp.dimensionsSeparated === true` and routes reads/writes to `ADBE Position_0` (X), `ADBE Position_1` (Y), and leaves `ADBE Position_2` (Z) untouched. |
| **`sourceRectAtTime(t, false)`** | Text and Shape layers report `layer.width/height` as the entire comp size, not the drawn artwork. `sourceRectAtTime` returns the tight `{ left, top, width, height }` of the glyphs/paths at time $t$ (with `layer.width/height` fallback for Nulls, Cameras, and Lights). |
| **`try / finally` `endUndoGroup()`** | Every `beginUndoGroup()` in AE must be paired with `endUndoGroup()`. If validation throws mid-script without `finally`, AE's undo stack stays permanently corrupt for the rest of the session. `withUndoGroup()` opens the group once and guarantees closing it in `finally`. |
| **Pure ES3 Loops (`var`, `for`, `trimStr`)** | AE runs an ES3 ExtendScript engine: `const`, `let`, `=>`, `Array.isArray`, `.map`, `.forEach`, `Object.keys`, and `.trim()` are missing or crash at runtime. Note also that AE properties & keyframes are **1-based** (`1..numLayers`, `1..numProperties`, `1..numKeys`), not 0-based! |

---

### Step 3: Runtime Bugs Prevented Across Tiers

| # | Runtime Bug | Failure Mode | Prevention in Suite |
| --- | --- | --- | --- |
| 1 | **Unbalanced `endUndoGroup()` on error** | Mid-action errors leave AE's undo stack broken. | `withUndoGroup()` in `aeUtils.ts` wraps all mutating entrypoints (`try/finally` close); read-only entrypoints (`getProjectTree`, `inspectLayer`, `captureFrame`, `scanExpressionErrors`) open zero undo groups. |
| 2 | **Keyframed `setValue()` & `dimensionsSeparated` crashes** | `setValue()` throws when `numKeys > 0`; writing `[x, y]` fails on separated X/Y axes. | `writePropValue()` uses `setValueAtTime()` when keyframed; `offsetLayerPositionAllKeys()` iterates `1..numKeys` (`setValueAtKey` with `setValueAtTime` fallback); separated axes route to `ADBE Position_0/1`. |
| 3 | **`precompose()` inherited `workAreaStart` crash** | Shortening `precomp.duration` throws if inherited `workAreaStart + workAreaDuration > newDuration`. | `smartTrimmedPrecomp()` resets `precomp.workAreaStart = 0; precomp.workAreaDuration = newDuration;` *before* setting `precomp.duration = newDuration`. |
| 4 | **`NO_VALUE`/`CUSTOM_VALUE` & host-object stack overflow** | Inspecting group/custom props throws; returning AE host objects from `eval_jsx` overflows ES3 JSON serialization. | `hasReadablePropValue()`, `safeReadExprFields()`, and `serializeEs3()` wrap every property read in `try/catch` and cap recursion at depth `8` / `200` keys per object. |
| 5 | **`saveFrameToPng` at `time === duration` & orphan `8765` server** | `saveFrameToPng(comp.duration, file)` fails in AE; orphaned `mcpServer.js` causes `EADDRINUSE` on IDE restart. | `captureFrame()` clamps `targetTime < comp.duration` and polls `file.exists` up to `500ms`; `installProcessShutdownHandlers()` hooks `stdin` `end`/`close`/`error`, `stdout` `EPIPE`, and `transport.onclose` to close the WS server cleanly. |

---

## 4. Architecture & Compliance Checks

### Strict ES3 ExtendScript Compliance (`src/jsx/**/*.ts`)
- **Typecheck & Bundle**: `tsconfig.jsx.json` (`target: "ES5"`, `lib: ["ES5"]`, `strict: true`) + `esbuild src/jsx/index.ts --bundle --format=iife --target=es5 --outfile=dist/cep/jsx/index.jsx`. Zero `import`/`export` tokens in emitted `.jsx`.
- **Safe `eval_jsx` Wrapper**: `evalJsx(code, undoLabel?)` first tries `new Function('app', 'activeComp', 'return (' + trimmedCode + ')')` so single expressions return their value automatically, falling back on `SyntaxError` to statement-block compilation inside a single `withUndoGroup`.

### Execution & Compliance Mandate
- **Web Stack Only**: Bolt CEP + React 18 + TypeScript + Vite (`base: './'`, `format: 'iife'`). Zero ScriptUI (`Window('palette', ...)`) and zero blocking modals (`window.prompt`, `window.alert`, `window.confirm`).
- **Fluid HiDPI CSS (`#1d1d1d`)**: `color-scheme: dark` with strictly `rem`, `%`, `fr`, `clamp()` and **zero** fixed `px` rules (including `::-webkit-scrollbar` rules, enforced by `tests/fastLayerBar.test.tsx` across `src/js/styles.css`, `FastLayerBar.tsx`, `CompToolsSection.tsx`, `LayerToolsSection.tsx`, `ToolboxSection.tsx`, `KeybindSettingsSection.tsx`, and verified on `FxConsoleModal.tsx`).
- **2-Tier Compact Utility Navigation (`Utilities` | `Toolbox` — Implemented + Planned `Randomizer` Sub-Tab)**: The main Bolt CEP panel stays compact via a top **Workspace Switcher** (`Utilities` | `Toolbox`) + persistent header utility cluster (**`Keybind Settings`** gear toggle `aria-label="Keybind Settings"` / MCP dot / collapse chevron; header `FX` button removed in favor of `Keybind Settings` → `Launch FX-Console` fallback and `.jsx` hotkeys), with contextual sub-tabs inside each workspace:
  - **`Utilities`**: **`Align`** | **`Comp`** (`Smart Pre-Comp`, `Safe Guide`, `Crop ROI`, `Crop Sel`, `Invert Order`, and *Planned P3* `WIP Breakdown, Render & Versioning`) | **`Layer`** (`Adj Layer`, `BG Solid`, `Comp Null`, `BG Shape`, `Trim Work Area`, `Batch Rename`, `Sync Status`, and *Planned P2* `Text-to-Shape Decomposer`, `Luma Matte Overlay Builder`, `SVG / Vector Clean & Ground`) | **`Randomizer`** *(*Planned P2* — `src/js/components/RandomizerSection.tsx`; displays compact `Random` with `title="Randomizer"` / fluid `clamp()` on narrow panes)*.
  - **`Toolbox`** *(kept strictly at 5 sub-tabs — P2/P3 UI scaffolds currently in place)*: `Curve` | `EXR` | `Staircase` | `Palette` | `Audio`.
  - Advanced Flagship studios do **not** live as permanent main panel tabs—they launch on demand from Layer-Applied Effects via the selection-aware context trigger.
- **Two-Tier Flagship Effect-First Strategy (Planned — P2/P3)**:
  - **Tier A (Rig / Expression Flagships — P2)**: Apply **Custom Pseudo-Effects (`.ffx`)** (`AE_Suite_KineticText`, `AE_Suite_Cloner`) to layers so all keyframeable controls (Slider/Checkbox/Dropdown/Color/Point) live natively inside AE's Effect Controls Panel. Because AE `.ffx` Pseudo-Effects cannot render native clickable buttons inside Effect Controls, the `<Type>Modeless</Type>` CEP Designer launches via a **Selection-Aware Context Button** in the CEP Top Utility Strip whenever a layer with `AE_Suite_KineticText` or `AE_Suite_Cloner` is selected, passing **`{ compId, layerIndex, effectIndex, effectMatchName }`** so parameter reads/writes stay bound to the target layer even if selection changes (with an optional P3 pass-through C++ `.aex` shell using `PF_ADD_BUTTON` + `PF_ADD_ARBITRARY2` for native `"Options..."` dialog parity).
  - **Tier B (GPU / Pixel Flagships — P3)**: Build **native After Effects C++ SDK plugins (`.aex`)** using `PF_ADD_ARBITRARY2` to store complex Designer state inside the `.aep` file, `PF_ADD_BUTTON` / `Options...` to launch the interactive Designer UI on demand, and native Effect Controls parameters for keyframing.
- **Strict ES3 ExtendScript + Single UndoGroup**: Pure ES3 syntax in `src/jsx/**/*.ts` (`var`, `for`, zero `Object.keys`/`.map`/`.forEach`/`.trim`), wrapped in a single `app.beginUndoGroup()` / `try-finally` `app.endUndoGroup()` per mutating action.
- **Autonomous Execution Mode (When Triggered)**: Stays in planning mode while designing; once `"Execute"` is triggered, runs end-to-end autonomously across implementation, typecheck, build, and tests.

### MCP Bridge Reliability (`src/js/lib/cepBridge.ts` & `src/mcp/mcpServer.ts`)
- **Active-Socket Guard (`activeClient` & `isSocketActiveAndOpen`)**: Stale WebSocket close events never clear a newer session; connect-time `refreshStatusFromAe()` validates payload shape and socket identity before emitting `status` or expression errors.
- **Multi-Window AE Session Guard (Implemented — `mcpServer.ts` & `cepBridge.ts`)**: `CepMcpBridge` emits a per-instance `sessionId` and `window` `focus`/`blur` telemetry (`focused`) in `hello`/`status` frames; `mcpServer.ts` tracks sockets in a `sessions` Map (preferring the panel whose AE host currently has focus / an active comp, with automatic fallback promotion on disconnect) so opening two AE instances or project windows does not hijack `activeClient`.
- **Serialized `evalScript` Queue (Implemented — `cepBridge.ts`)**: `enqueueEval()` serializes all `evalJsx()` and `evalJsxQuiet()` calls in a strict Promise FIFO `evalQueue` so concurrent CEP UI actions and MCP RPC calls never collide inside AE's single-threaded ExtendScript engine.
- **Per-Tool RPC Timeouts (Implemented — `mcpServer.ts`)**: `DEFAULT_TOOL_TIMEOUTS_MS` allocates `30000ms` for `capture_frame` and `eval_jsx` and `5000ms` default for lightweight inspection/layer actions (with `toolTimeoutsMs`, `rpcTimeoutMs`, and per-call `timeoutOverrideMs` overrides).
- **WebSocket Origin Guard (Implemented — `mcpServer.ts`)**: `verifyClient` + `isAllowedWebSocketOrigin()` rejects external `http://`/`https://` `Origin` headers (including `http://localhost`) with HTTP `403` on `ws://127.0.0.1:8765` upgrades, allowing only empty/`null`/`file://` origins to prevent Cross-Site WebSocket Hijacking of `eval_jsx`.
- **Persistent Expression Error Deduplication**: `reportedExprErrors` (`Set<string>` keyed by `${comp}::${layerIndex}::${propertyPath}::${expressionError}`) prevents reconnect storms from flooding `ae://console/problems`, while deleting resolved keys so re-broken expressions re-report.
- **`stderr`-Only Internal Logs**: `mcpServer.ts` writes diagnostics exclusively to `process.stderr`, reserving `stdout` for MCP JSON-RPC frames.

### Platform Persistence, Presets & Hotkeys (Implemented — Milestones 1, 3 & P1.5 Polish)
- **Single-Writer Atomic Config (`Folder.userData/AEProductivitySuite/config.json` — Implemented in `src/js/lib/configStore.ts`)**: `ConfigStore` resolves `window.__adobe_cep__.getSystemPath('userData')` (with OS/Node and `localStorage`/in-memory fallbacks), serializes writes via an internal `writeQueue` Promise chain + advisory `.lock` file, re-reads `config.json` from disk inside `updateConfig()` so separate CEF processes (`panel` and Modeless `fxconsole`) never clobber each other, and writes via unique temp-file + atomic `renameSync` (`SuiteConfigV1`, with optional `keybinds?: KeybindPrefs` and planned optional `randomizerPrefs?: { ..., gradients?: Array<{ id, name, stops }> }` omitted by default for full backwards compatibility):
  ```json
  {
    "schemaVersion": 1,
    "alignPrefs": { "mode": "anchor", "key": false, "nullMode": false, "forEachLayer": false, "zSpread": 0 },
    "fxConsole": { "pinnedIds": [], "aliases": {} },
    "palette": { "swatches": [] },
    "customCurves": [],
    "keybinds": { "fxConsole": "Ctrl+Space", "alignCenter": "Ctrl+Alt+C" }
  }
  ```
- **Separate FX Catalog Cache (`Folder.userData/AEProductivitySuite/fx-catalog-cache.json` — Implemented in `src/js/lib/fxCatalogCache.ts`)**: `FxCatalogCacheStore` caches `FxCatalogCacheV1` (`{ schemaVersion: 1, updatedAt, invalidated, items }`) outside `config.json` using atomic temp-file + rename (with `localStorage` / in-memory fallbacks) and coordinates Main Panel ↔ Modeless FX-Console updates/invalidations via `dispatchCepEvent` / `parseCepEventData` (`FX_CONSOLE_OPEN_EVENT`, `FX_CONSOLE_SHOW_EVENT`, `FX_CONSOLE_CATALOG_EVENT`).
- **Portable Preset JSON Schema (`*.aepreset.json` — Schema & Validator Implemented in `src/js/lib/configStore.ts`)**: Versioned `PresetSchemaV1` type and `validatePresetSchema()` validator implemented for future P2/P3 Flagship presets and custom curve packs:
  ```json
  {
    "schemaVersion": 1,
    "presetType": "kinetic_text",
    "id": "preset-id",
    "name": "Preset Name",
    "category": "Category",
    "tags": [],
    "params": {},
    "keyframes": []
  }
  ```
  *(Where `presetType` is `'kinetic_text' | 'value_graph' | 'cloner'`.)*
- **FX-Console Launch, Win32 Window Control & AE Keyboard Shortcut Strategy**:
  - **P1 / P1.5 (CEP Modeless + `.jsx` Hotkey Launcher + `KeybindSettingsSection.tsx` + Optional Win32 Helper — Implemented)**:
    - Standalone ES3 hotkey scripts (`public/scripts/AE_Suite_FX_Console.jsx`, `public/scripts/AE_Suite_Align_Center.jsx`) bindable via AE's `Edit > Keyboard Shortcuts`, where `AE_Suite_FX_Console.jsx` fires `CSXSEvent` (`com.ae.productivity.suite.fxconsole.open` via `PlugPlugExternalObject`) to show & focus the `<Type>Modeless</Type>` CEP window (`com.ae.productivity.suite.fxconsole`, explicitly NOT `<Type>Custom</Type>`).
    - `KeybindSettingsSection.tsx` (toggled via the header **`Keybind Settings`** gear button, replacing the removed header `FX` button) lets artists edit/persist `keybinds.fxConsole` and `keybinds.alignCenter` in `config.json` (using `dirtyKeybindsRef` to avoid hydration races), displays the `.jsx` binding paths and `registerKeyEventsInterest()` / P3 AEGP notes, and provides a **`Launch FX-Console`** fallback button.
    - On Windows, `src/win32/AeFxConsoleHelper.cs` (built by `scripts/build-win32.mjs` → `dist/cep/bin/AeFxConsoleHelper.exe` when `csc.exe` is present) + `src/js/lib/win32FxWindow.ts` strip `WS_CAPTION`, toggle `SW_HIDE`/`SW_SHOW` pre-warming, and clamp cursor-relative placement inside active monitor `rcWork`, degrading cleanly to pure CEP (`setWindowTitle("FX-Console")`, `color-scheme: dark`, `rem` scrollbars) on non-Windows or when the helper is absent.
    - *(Note: CEP `registerKeyEventsInterest()` only captures keys while a CEP panel has OS focus; native global `Ctrl+Space` capture while AE's timeline/comp viewer has focus is a P3 C++ AEGP `.aex` feature unless an optional Windows global-hotkey helper is enabled.)*
  - **Optional P3 (AEGP Hotkey Shim — Planned)**: Minimal C++ AEGP plugin shim deployed to `MediaCore\AESuite\` for zero-latency global `Ctrl+Space` invocation even when no CEP panel has OS focus.

### Polyglot Architecture & Unified IPC Bus (`ae-suite-ipc/v1` — Planned)
- **Right-Tool-Per-Feature Matrix**:
  - **React / TypeScript (Bolt CEP)**: All UIs, Designers, Keybind settings, and Utility panels.
  - **ExtendScript ES3 (`.jsx`)**: AE DOM, timeline, keyframes, track mattes, `EXtractoR` / EXR comp setup.
  - **C++ (`.aex` / `.plugin`) + GPU Shaders**: AEGP global hotkeys, native frameless window support, Tier 2B GPU effects, and Effect Controls custom UI (`PF_ADD_ARBITRARY2`, `PF_ADD_BUTTON`).
  - **Node.js / TypeScript**: Local IPC router, single-writer atomic `config.json`, portable presets (`*.aepreset.json`), and MCP Server (`:8765`).
  - **Optional Future Workers**: **Rust** (high-speed DSP / catalog indexing) and **Python** (Blender / C4D / Octane MV bridges & local AI inference).
- **Canonical JSON Envelope (`schemas/ipc-contracts.json`)**: Single source of truth for `ae-suite-ipc/v1` (`{ protocol, id, type, source, target, topic, payload, timeoutMs, ts }`), validated via `zod` in TS, structs in C++, `pydantic` in Python, and lightweight guards in ES3.
- **Offline-Independent Transports**: Decouple the local suite router (localhost WebSocket with Origin + Session Token, or Windows Named Pipe `\\.\pipe\ae-suite-bus`) from the external MCP Server so internal modules communicate even when Antigravity/MCP is offline. Use `evalQueue` for `CEP ↔ JSX`, `ExternalObject("lib:...")` + `CSXSEvent`/`AEGP_ExecuteScript()` for `JSX ↔ C++`, and file paths / Shared Memory (`MapViewOfFile`/`mmap`) / `PF_EffectWorld` for large binary/pixel data (never raw pixel arrays inside JSON frames).
- **Cross-Language Safety & Capability Discovery**: Marshal all mutating AE calls from background threads onto AE's main thread (`evalQueue` or `AEGP_RegisterIdleHook`), and advertise runtime capabilities on connect (`hasAegp`, `hasGpuAex`, `hasPython`, `hasRust`) so optional native/worker modules degrade gracefully when absent.

### P3 Native Binary & Deployment Paths (Planned)
- **Native C++ `.aex` (AEGP Hotkey Shim, Tier 2B GPU Effects, Optional Tier 2A Pass-Through Shell)**: Deploy to `C:\Program Files\Adobe\Common\Plug-ins\7.0\MediaCore\AESuite\` (cross-version shared MediaCore path for AE 2024–2026+; requires Windows Admin/UAC during P3 install). **Never** place `.aex` startup hooks or effects inside `Scripts\ScriptUI Panels\` (reserved strictly for `.jsx`/`.jsxbin` launchers).
- **CEP UI & Modeless Windows**: Stay in `%APPDATA%\Adobe\CEP\extensions\ae-productivity-suite\` (non-elevated; Zero-ScriptUI rule intact).
- **Presets & Hotkey Scripts**: `.ffx` presets sync into `Documents\Adobe\After Effects <year>\User Presets\AE_Suite\`; standalone `.jsx` hotkey wrappers deploy to `Support Files\Scripts\` (source/build output in `dist/cep/scripts/`).

---

## 5. Folder Structure & Core Modules Roadmap

### Workspace Folder Structure

```text
ae-productivity-suite/
├── AE-Productivity-Suite-Architecture.md
├── cep.config.ts                       # CEP extension ID, AEFT [24.0,99.9], wsPort 8765
├── index.html                          # Vite / Bolt CEP main panel entry HTML
├── package.json                        # build (+ build:win32), build:jsx (esbuild IIFE ES5), mcp:build, mcp:start, test
├── tsconfig.json                       # React/TS UI config
├── tsconfig.jsx.json                   # ExtendScript source typecheck config
├── tsconfig.mcp.json                   # Node.js MCP server build/typecheck config
├── vite.config.ts                      # Vite classic IIFE build outputting dist/cep
├── scripts/
│   └── build-win32.mjs                 # Compiles AeFxConsoleHelper.cs with .NET csc.exe (skips cleanly if unavailable)
├── public/
│   ├── .debug                          # Chrome DevTools CEP debug ports (panel: 8861, fxconsole: 8862)
│   ├── fx-console.html                 # Modeless FX-Console window entry HTML (<title>FX-Console</title>, data-view="fx-console")
│   ├── CSXS/
│   │   └── manifest.xml                # CEP 7.0 manifest (Panel + <Type>Modeless</Type> FX-Console for AEFT [24.0,99.9])
│   ├── presets/
│   │   └── .gitkeep                    # Bundled .ffx preset drop-in directory (synced to User Presets/AE_Suite)
│   └── scripts/
│       ├── AE_Suite_Align_Center.jsx   # Standalone ES3 hotkey script (Comp Center align)
│       └── AE_Suite_FX_Console.jsx     # Standalone ES3 hotkey script (CSXSEvent FX-Console trigger)
├── src/
│   ├── js/
│   │   ├── App.tsx                     # Root router (Panel vs. Modeless FX-Console + Win32 show/hide + cache warm-up + CSXSEvent)
│   │   ├── main.tsx                    # React 18 mount
│   │   ├── styles.css                  # AE #1d1d1d dark theme, color-scheme: dark, fluid units (0px), rem scrollbars, Keybind & FX-Console styles
│   │   ├── components/
│   │   │   ├── FastLayerBar.tsx        # 2-tier shell (Utilities | Toolbox), Align v2, CTI Stepper, Keybind Settings toggle & Status Dot
│   │   │   ├── CompToolsSection.tsx    # Smart Pre-Comp inputs + Safe Guide, Crop ROI/Sel & Invert Order
│   │   │   ├── LayerToolsSection.tsx   # Adj Layer, BG Solid, Comp Null, BG Shape, Trim, Batch Rename & Sync Status
│   │   │   ├── ToolboxSection.tsx      # 5-tab P2/P3 Toolbox scaffolds (Curve, EXR, Staircase, Palette, Audio)
│   │   │   ├── KeybindSettingsSection.tsx # Keybind prefs (config.json), .jsx/AEGP binding notes & Launch FX-Console fallback
│   │   │   └── FxConsoleModal.tsx      # FX-Console search, pins/aliases, A/B snapshot, catalog cache, 100ms blur/apply auto-dismiss
│   │   └── lib/
│   │       ├── cepBridge.ts            # CepMcpBridge (FIFO evalQueue, sessionId/focus, auto-sync, 10 RPC handlers)
│   │       ├── configStore.ts          # Single-writer atomic config.json persistence (with keybinds?) + PresetSchemaV1 validator
│   │       ├── fxCatalogCache.ts       # fx-catalog-cache.json persistence + CSXSEvent dispatch/parse helpers
│   │       └── win32FxWindow.ts        # Win32FxWindowController wrapping AeFxConsoleHelper.exe with pure-CEP fallback
│   ├── win32/
│   │   └── AeFxConsoleHelper.cs        # Win32 C# helper: WS_CAPTION strip, SW_HIDE/SW_SHOW, AttachThreadInput focus & rcWork clamp
│   ├── jsx/
│   │   ├── index.ts                    # Binds $.global.fastLayer_* (18), fxConsole_* (5), AE_FastLayer, AE_CompTools, AE_FxConsole
│   │   └── ae/
│   │       ├── aeUtils.ts              # ES3 helpers (JSON, undo, parent-chain 2D matrix, 3D Z, separated dims, key offsets)
│   │       ├── fastLayer.ts            # Anchor/Align v2 (2D/3D), CTI Stepper, Null, Trim, Rename & MCP v2 tools
│   │       ├── compTools.ts            # Smart Pre-Comp, Comp-Sized Creators, Crop ROI/Sel, Invert Order
│   │       └── fxConsole.ts            # Effects/FFX/Expr catalog, apply, A/B snapshot & .ffx User Preset Sync
│   └── mcp/
│       └── mcpServer.ts                # Hardened Node.js MCP Server v2 (Origin guard, session guard, timeouts, 10 tools)
├── dist/
│   ├── cep/
│   │   ├── .debug
│   │   ├── index.html                  # Loads ./assets/main.js via <script defer>
│   │   ├── fx-console.html             # Modeless FX-Console entry HTML loading ./assets/main.js
│   │   ├── bin/
│   │   │   └── AeFxConsoleHelper.exe   # Optional compiled Win32 helper (built on Windows when csc.exe is available)
│   │   ├── CSXS/
│   │   │   └── manifest.xml
│   │   ├── assets/
│   │   │   └── main.js                 # Classic IIFE React + CSS bundle
│   │   ├── jsx/
│   │   │   └── index.jsx               # Compiled ES5/ES3 IIFE ExtendScript bundle
│   │   ├── presets/                    # Bundled .ffx preset assets
│   │   └── scripts/                    # Standalone ES3 hotkey .jsx scripts
│   └── mcp/
│       └── mcpServer.js                # Compiled MCP server
└── tests/
    ├── cepBridge.test.ts               # FIFO evalQueue, sessionId/focus, auto-sync, expr error dedup, 10 RPC routes
    ├── compTools.test.ts               # Smart Pre-Comp, Creators, Crop ROI/Sel key offsets, Invert Order
    ├── configStore.test.ts             # Atomic config.json writes, dual-process re-read, keybinds? sanitization, PresetSchemaV1
    ├── fastLayer.test.ts               # Parent-chain matrix, 3D Z, CTI nav, 9-Grid Anchor/Align, Null, MCP v2 JSX ops
    ├── fastLayerBar.test.tsx           # 0px CSS, 0-ScriptUI/0-modal UI, 2-tier nav, Align v2, CTI Stepper, Keybind Settings
    ├── fxCatalogCache.test.ts          # fx-catalog-cache.json atomic writes, invalidation, CSXSEvent dispatch/parse
    ├── fxConsole.test.ts               # Effects/FFX/Expr catalog, apply, A/B snapshot, .ffx sync, Modeless manifest, ES3 scripts
    ├── fxConsoleModal.test.tsx         # Fuzzy search, pins/aliases, cache/CSXSEvent, blur/apply guard, re-open, 0px CSS
    ├── mcpServer.test.ts               # WS Origin guard, multi-window session guard, per-tool timeouts, 10 MCP tools
    └── win32FxWindow.test.ts           # Helper path resolution, Win32 CLI flags, fallback safety, C# source/build-win32 checks
```

### Core Modules Roadmap (P1–P3)

| Phase & Status | Module | Scope |
| --- | --- | --- |
| **P1 — Implemented** | **Fast Layer Core** | Smart Center Null + `setParentWithJump()`, Trim to Work Area, 9-Grid Anchor + `Bottom`, Batch Rename (`<prefix>_01`). |
| **P1 — Implemented** | **AE MCP Bridge v1 (Telemetry)** | Node.js MCP Server (`ws://127.0.0.1:8765` + stdio) exposing `ae://status`, `ae://console/output`, `ae://console/problems`, and `get_project_tree`. |
| **P1.5 — Implemented** | **AE MCP Bridge v2 (Control & Visual AI)** | Shared `aeUtils.ts`, `stdin`/transport clean shutdown, `ae://status` auto-sync on connect, `select_layers`, `inspect_layer`, `eval_jsx`, `capture_frame` (`saveFrameToPng` + base64 PNG + temp cleanup), `scan_expression_errors` (persistent dedup), and Fast Layer MCP action tools (`smart_center_null`, `move_anchor_grid`, `trim_layers_to_work_area`, `batch_rename_layers`). |
| **P1.5 — Implemented** | **Core Hardening & Persistence (Milestone 1)** | Parent-chain 2D affine matrix math + inverse parent transforms in `aeUtils.ts`, serialized FIFO `evalQueue` + `sessionId`/`focused` telemetry in `cepBridge.ts`, WebSocket `Origin` guard + per-tool RPC timeouts (`30000ms` for `capture_frame`/`eval_jsx`, `5000ms` default) + Multi-Window AE Session Guard in `mcpServer.ts`, and single-writer atomic `Folder.userData/AEProductivitySuite/config.json` + `PresetSchemaV1` (`*.aepreset.json`) in `configStore.ts`. |
| **P1.5 — Implemented** | **Anchor & Align v2 (`Align` Tab — `LayerSherpa` Parity)** | Renamed `Anchor` → **`Align`** with: (1) parent-chain matrix visual bounds & world-space position offsets, (2) explicit **`Target Layer` dropdown** (`1. LayerName...`) + refresh, (3) **`3D` Z-axis column** (`Front` \| `Mid` \| `Back` + persisted `Z-Spread` input), (4) **`Key` checkbox** (`offsetLayerPositionAllKeys()` / `offsetLayerZ(..., true)`), (5) **`Null` + `For Each Layer` checkboxes** (replacing the standalone `Center Null + Parent` UI button: `ForEach=true` creates per-layer `CTRL_*` Nulls; `ForEach=false` creates 1 shared `CTRL_Null`, pulls/aligns layers to it, and parents via `setParentWithJump()`), (6) bottom **CTI Stepper (`← ⏳ →`)** with modifier jumps (`±1f`, `Ctrl ±10f`, `Alt ±1s`, `Shift` prev/next `inPoint`, `Meta` start/end) + `?` tooltip, and (7) atomic persisted `alignPrefs` in `config.json` + standalone `AE_Suite_Align_Center.jsx` hotkey script. |
| **P1.5 — Implemented** | **Comp & Pre-Comp Utilities (`Comp` Tab)** | `CompToolsSection.tsx` + `compTools.ts`: Smart Trimmed Pre-Comp (+ handle frames), `Safe Guide`, `Crop ROI`, `Crop Sel`, and `Invert Order`. |
| **P1.5 — Implemented** | **2-Tier Compact Utility Navigation (`Utilities` \| `Toolbox`)** | Top workspace switcher (`Utilities` \| `Toolbox`) + persistent header `Keybind Settings` gear toggle / MCP status dot / collapse chevron: **`Utilities`** → **`Align`** \| **`Comp`** \| **`Layer`** (`LayerToolsSection.tsx`: `Adj Layer`, `BG Solid`, `Comp Null`, `BG Shape`, `Trim Work Area`, `Batch Rename`, `Sync Status`) *(+ Planned P2 **`Randomizer`** sub-tab)*; **`Toolbox`** *(kept strictly at 5 sub-tabs)* → **`Curve`** \| **`EXR`** \| **`Staircase`** \| **`Palette`** \| **`Audio`**. |
| **P1 — Implemented** | **FX-Console Pop-up (Tier 1 — Panel-First Launcher)** | `fxConsole.ts` + `FxConsoleModal.tsx`: Fuzzy search across AE Effects / `.ffx` presets / Expressions, Pin (`★`) favorites & inline aliases (atomic `config.json`), A/B Effect Snapshot capture/diff/restore, **`.ffx` User Preset Sync** (auto-deploy bundled `.ffx` presets into `<User Presets>/AE_Suite/`), and **2-stage hotkey launcher** (`public/scripts/AE_Suite_FX_Console.jsx` firing `CSXSEvent` via `PlugPlugExternalObject` to launch `<Type>Modeless</Type>` `fx-console.html`, plus in-panel drawer fallback). *(Optional P3 C++ AEGP global `Ctrl+Space` shim remains Planned.)* |
| **P1.5 (Polish) — Implemented** | **FX-Console UX Polish & Keybind Section** | Live-AE usability polish while keeping **`<Type>Modeless</Type>`** (**explicitly NOT `<Type>Custom</Type>`**): (1) **Frameless, Pre-Warmed Show/Hide & Cursor Placement** — `src/win32/AeFxConsoleHelper.cs` (compiled by `scripts/build-win32.mjs` via `npm run build:win32` when `csc.exe` is present) + `src/js/lib/win32FxWindow.ts` strip `WS_CAPTION`, toggle `SW_HIDE`/`SW_SHOW`, acquire foreground focus via `AttachThreadInput`, and clamp `GetCursorPos` inside active monitor `rcWork` (strict `CEPHtmlEngine`/`AfterFX` process filter); pure-CEP fallback uses `setWindowTitle("FX-Console")`, `color-scheme: dark`, and `rem`-based `::-webkit-scrollbar` (`0px` rule intact); (2) **Catalog Cache & Invalidation** — `src/js/lib/fxCatalogCache.ts` persists `Folder.userData/AEProductivitySuite/fx-catalog-cache.json` and syncs/invalidates via `CSXSEvent` on startup, `Sync .ffx`, and manual refresh (`Refresh FX Catalog`); (3) **Blur & Apply Auto-Dismiss Guard** — auto-closes on `applyItem` `ok: true` (stays open on `ok: false`) and `100ms` (`FX_BLUR_DISMISS_DEBOUNCE_MS`) `blur` debounce suppressed by `isBusyRef` / `isEditingAlias`; (4) **Re-Open Without Layer Reselection** — `App.tsx` + `FxConsoleModal.tsx` (`openSignal`, `isDismissedRef`, `OPEN_FALLBACK_DELAY_MS` closed-panel fallback) reset query/selection, focus search, and refresh pins/aliases/cache without layer reselection; (5) **Keybind Settings Section** — header `FX` button removed in favor of `Keybind Settings` gear toggle (`KeybindSettingsSection.tsx`) persisting optional `SuiteConfigV1.keybinds` (`configStore.ts`), `.jsx` & `registerKeyEventsInterest()` / P3 AEGP notes, and **`Launch FX-Console`** fallback button. |
| **P2/P3 — Planned** | **Unified IPC Bus (`ae-suite-ipc/v1`) & Polyglot Workers** | Canonical JSON envelope (`schemas/ipc-contracts.json`) over offline-independent localhost WS (Origin + Token) or Named Pipe `\\.\pipe\ae-suite-bus` decoupling internal module IPC from MCP `:8765`, capability discovery (`hasAegp`, `hasGpuAex`, `hasPython`, `hasRust`), main-thread marshaling (`evalQueue` / `AEGP_RegisterIdleHook`), binary/pixel transfer via file paths / Shared Memory / `PF_EffectWorld`, and optional P3 MediaCore (`.aex`), Rust, and Python workers. |
| **P2 — Planned** | **Parameter & Universal Effect Randomizer (`Utilities` → `Randomizer`, Tier 1 Panel-First)** | Distinct from `Staircase` (ordered temporal staggering/sequencing/fading). **Files**: pure-ES3 `src/jsx/ae/randomizer.ts` (`$.global.randomizer_*` / `$.global.AE_Randomizer`) reusing `aeUtils.ts` (`withUndoGroup`, `getSeparatedAxisProp`) + deterministic ES3 seeded PRNG (LCG/Mulberry32); `src/js/components/RandomizerSection.tsx` (`0px` fluid CSS, zero ScriptUI/modals, wired in `FastLayerBar.tsx` under `Utilities` as `Randomizer` / compact `Random` with `title="Randomizer"`); optional backwards-compatible `randomizerPrefs?` (incl. `gradients?: Array<{ id, name, stops }>`) in `SuiteConfigV1`; tests in `tests/randomizer.test.ts` + `tests/fastLayerBar.test.tsx`. **Bounds & Safety**: strict `[min, max]` (`min + r * (max - min)` clamped; inline warning/swap if `min > max`), `try/catch` clamp to AE `hasMin`/`minValue` & `hasMax`/`maxValue`, `setValueAtTime` / optional `Key` mode for all keyframes, single `withUndoGroup()`, `Seed` + `Re-roll`, footer applied/skipped counts, optional future MCP `randomize_values`. **Mode A (General / Transforms)**: `Size / Scale` (Layer `Scale` + optional `Uniform` lock, Shape `Size` `[w, h]`), `Position` (2D & 3D layers with `X/Y/Z` toggles, `dimensionsSeparated`-safe `ADBE Position_0/1/2`, preserving Z on 2D layers), `Opacity`, `Rotation`, 3D `Orientation`, `Anchor Point` *(optional future `Spacing + Jitter` w/ Floor Lock & Z-Spread)*. **Mode B (Universal Effect Randomizer via `comp.selectedProperties`)**: filters writable numeric `PropertyType.PROPERTY` nodes (skipping `PropertyGroup`, `NO_VALUE`, `CUSTOM_VALUE`, `COLOR`, non-numeric); `1D`/`2D`/`3D` checkboxes with mixed-selection smart dispatch (`OneD` scalar, `TwoD`/`TwoD_SPATIAL` `[rx, ry]` or `[r, r]` when `Link Axes / Uniform`, `ThreeD`/`ThreeD_SPATIAL` `[rx, ry, rz]` or `[r, r, r]`) dispatching per property by `propertyValueType`; shared `Min`/`Max` + expandable `X/Y/Z` overrides; optional Cross-Layer Matching by `matchName` path. **Mode C (Gradient Color Randomizer)**: `0px` fluid CSS interactive `linear-gradient` stop editor (`{ pos: 0..1, hex }`, min 2 stops, inline `<input type="color">`/hex, saved presets in `randomizerPrefs.gradients`, optional future "Load from Palette" hook); sampling modes `Smooth` (interpolated RGB), `Stops Only` (discrete stop pick), `Spread` (index-ordered ramp + jitter); 4 color targets: (1) selected `PropertyValueType.COLOR` props (`[r, g, b, a]` `0..1` preserving alpha + optional Cross-Layer Match), (2) Shape Layers (`ADBE Root Vectors Group` recursive `ADBE Vector Fill Color`/`Stroke Color`, `Fill\|Stroke\|Both`, `Per Layer` vs. `Per Shape Group`), (3) Text Layers (`ADBE Text Document` `fillColor`/`strokeColor` 3-element `[r, g, b]` `0..1` w/ `applyFill`/`applyStroke`), (4) Other colorable layers (default safe `Generate > Fill` `ADBE Fill` per layer; optional Solid-source `mainSource.color` w/ duplicate-safe warning); shared ES3 seeded PRNG (`Seed` + `Re-roll`), Hex-to-float `0..1`, keyframe-aware writes, single `withUndoGroup()`, footer applied/skipped count. |
| **P2 — Planned** | **Kinetic Text Designer & Animator (Tier 2A — Effect-First Flagship)** | Layer-applied **Custom Pseudo-Effect (`.ffx`)** (`AE_Suite_KineticText`) on a Text Layer driving Text Animators/Expressions directly from AE's Effect Controls Panel (Slider/Checkbox/Dropdown/Color/Point). Launches a `<Type>Modeless</Type>` CEP Designer via a **Selection-Aware Context Button** passing **`{ compId, layerIndex, effectIndex, effectMatchName }`** so parameter reads/writes stay bound to the target layer even if selection changes (optional P3 pass-through `.aex` shell with `PF_ADD_BUTTON` + `PF_ADD_ARBITRARY2`), backed by **`*.aepreset.json`** (`PresetSchemaV1` already implemented). |
| **P2 — Planned** | **Value Graph Pad & Keyframe Micro-Tools (`Toolbox` → `Curve`, Tier 1)** | *`Curve` tab UI scaffold & `customCurves` / `PresetSchemaV1` storage ready.* Full implementation adds compact interactive SVG Bézier ease curve pad, 1-click Ease Presets (`Expo Out`, `Quart InOut`, `Back Out`, `Linear`, `Hold`), Separate Dimensions ease math, Copy/Paste curve, Keyframe Nudge (`±1`/`±5`/`±10f`), Reverse Keyframes, 1-Frame Flash/Cut, and Zero/Reset Transforms. |
| **P2 — Planned** | **Pipeline Quick-Tools (`Toolbox` → `EXR`, Tier 3 Hybrid)** | *`EXR` tab UI scaffold ready.* Full implementation adds 1-click **Color Depth / Linearize toggle** (2D 8/16-bpc vs. 3D 32-bpc Linear EXR working space) with optional **"Match Live Viewer Tone"** toggle (`Lumetri Color` Exposure `-0.35`), **`32-bpc HDR Clamp Guard`**, and **Multi-layer EXR `EXtractoR` pass splitter** (`Beauty` → `Beauty.A`, `Emission` → `Add`, `Z-Depth` / `Cryptomatte` setups). |
| **P2 — Planned** | **Staircase Stagger & Sequence (`Toolbox` → `Staircase`, Tier 1)** | *`Staircase` tab UI scaffold ready.* Full implementation ports `Amax-Staircase` to Bolt CEP + ES3 JSX: block division (`Qty`, `Label Color` + Merge, `All`, `Individual`), `Inside`/`Outside`/`Both` scope, Stagger (selection order or 2D spatial sort by center/`sourceRectAtTime` edge), Easing distribution, Sequence + Opacity Fade In/Out, Randomise, Frames/Seconds/Minutes units, Round to Frame, and Move to CTI. |
| **P2 — Planned** | **Layer Workflow Micro-Tools (`Utilities` → `Layer`, Tier 1/3)** | **`Text-to-Shape Decomposer (`GG_Bunkai`-style)`** (`Undivided`, `Line`, `Word`, `Character`, `Path Parts` + centered per-piece anchors + optional `Precompose Results`), **`Luma Matte Overlay Builder`** (1-click duplicate luminance driver with `Levels` 32-bpc `Clip to Output`, `Fast Box Blur` feather, and `Luma Track Matte` wired to selected overlay), and **`SVG / Vector Clean & Ground`** (convert `.svg`/`.ai` to Shape Layers, strip solid white BG paths, snap anchor to `bottom`, optional `3D Layer`). |
| **P2 — Planned** | **Universal Nested Audio Sync (`Toolbox` → `Audio`, Tier 1)** | *`Audio` tab UI scaffold ready.* Full implementation propagates source audio + markers into nested pre-comps with offset/stretch/`Time Remap` compensation, plus one-click `Refresh` and `Remove` cleanup. |
| **P2 — Planned** | **Rigging & Path Workbench (Tier 3 Hybrid Generator)** | One-click panel build → Effect Controls rig: 3D Camera Rig (`CAM_Orbit`/`CAM_Dolly`/`CAM_Target` DOF link), Path/Mask Point Nulls (Points Follow Nulls / Nulls Follow Points / Trace), and Auto-Link Properties to `CTRL_Master` sliders/checkboxes/colors. |
| **P2 — Planned** | **Master Palette & Label Bar (`Toolbox` → `Palette`, Tier 3 Hybrid)** | *`Palette` tab UI scaffold & `palette.swatches` config schema ready.* Full implementation adds 5–8 project swatches wired to `PALETTE_CTRL` `Color Control` effects in Effect Controls (live Shape/Text Fill & Stroke updates) plus a 16-color AE Layer Label quick strip. |
| **P3 — Planned** | **WIP Breakdown, Render & Versioning (`Utilities` → `Comp`, Tier 1)** | Generate editable Work Area breakdown comps with vector overlays (bounds, anchors, motion paths, Nulls, 3D axes, nested pre-comp tracking), split/grid layouts (`1×2`, `2×2`–`5×5` with `Start (s)`), optional HUD/timecode, 1-click Render Queue presets, and Increment & Save (`_v02`, `_v03`). |
| **P3 — Planned** | **MoGraph Cloner & Procedural Visual Flagships (Tier 2A/2B — Effect-First)** | **Tier 2A (Pseudo-Effect `.ffx` + CEP Designer)**: `AE_Suite_Cloner` Controller + Spring / Wiggle / Loop expression rigs, opened via the **Selection-Aware Context Button** passing `{ compId, layerIndex, effectIndex, effectMatchName }` (or optional P3 pass-through `.aex` shell using `PF_ADD_BUTTON` + `PF_ADD_ARBITRARY2`). **Tier 2B (Native C++ `.aex` + `PF_ADD_ARBITRARY2`)**: Procedural Visual / GPU Shader Flagships (custom Glow, Particles, luminance-driven Pixel/CRT effects) with `PF_ADD_BUTTON` / `Options...` launching the Designer modal and native Effect Controls keyframing. |

---

## 6. Installation & Beginner-Friendly Feature Usage Guide (After Effects 2026)

### A. Installation, Build & Panel Access
- **Build & Test Commands**:
  - Typecheck all 3 targets: `npm run typecheck`
  - Build CEP panel + ES3 `.jsx` + optional Win32 helper: `npm run build` (`vite build && npm run build:jsx && npm run build:win32`; skips Win32 helper cleanly when non-Windows or `csc.exe` is unavailable)
  - Build MCP server: `npm run mcp:build`
  - Run automated suite: `npm test`
- **CEP Extension Link**: `%APPDATA%\Adobe\CEP\extensions\ae-productivity-suite` is junction-linked to `dist\cep\` (running `npm run build` updates AE automatically).
- **Unsigned CEP Mode**: `HKCU:\Software\Adobe\CSXS.11` and `CSXS.12` have `PlayerDebugMode = 1`.
- **Open in AE**: Launch **Adobe After Effects 2026** and open **Window → Extensions → AE Productivity Suite**.
- **Optional DevTools**: Open `http://localhost:8861` (main panel) or `http://localhost:8862` (Modeless FX-Console) in Chrome while open (configured in `public/.debug`).
- **MCP Server Connection**: Configure your Antigravity / Gemini MCP client to launch `node "<project>\dist\mcp\mcpServer.js"`.

### B. Panel Header, 2-Tier Navigation & Live Diagnostics
- **Top Workspace Switcher (`Utilities` | `Toolbox`)**:
  - **`Utilities`**: Reveals sub-tabs **`Align`** | **`Comp`** | **`Layer`**.
  - **`Toolbox`**: Reveals the 5 P2/P3 roadmap module scaffolds (**`Curve`** | **`EXR`** | **`Staircase`** | **`Palette`** | **`Audio`**).
  - Clicking the **currently active sub-tab** again (or the top-right chevron) collapses/expands the panel body.
- **Persistent Utility Cluster**:
  - **`Keybind Settings` Gear Toggle** (`aria-label="Keybind Settings"`): Opens the compact **Keybinds & Settings** view inside the panel body (auto-expanding if collapsed) to edit `keybinds` in `config.json`, review `.jsx` hotkey paths, or click **`Launch FX-Console`**. Clicking any workspace or sub-tab returns from settings to that tool tab.
  - **MCP Status Dot**:
    - **Green (`connected`)**: Connected to `mcpServer.js` over `ws://127.0.0.1:8765`. Automatically syncs `ae://status` and scans active comp expressions on connect.
    - **Amber (`connecting`)**: Attempting WebSocket handshake.
    - **Red (`disconnected`)**: MCP server offline. All AE buttons in `Utilities` still work normally offline.
- **Footer Feedback & Timing Badge**: Displays `<action>: OK` (or a clear error message) alongside execution time (`durationMs`, e.g., `11ms`).

### C. `Utilities` → `Align` Tab — Anchor & Align v2
1. **4-Mode Strip (`Anchor` | `Comp` | `Selection` | `Target`)** *(persisted in `config.json`)*:
   - **`Anchor` (Default)**: Moves each selected layer's Anchor Point to the chosen 9-grid corner/edge/center or `Bottom` while compensating `Position` in parent-local space for Scale and 2D Z-Rotation so the layer stays still.
   - **`Comp`**: Aligns each selected layer's parent-chain-aware visual bounding box to the active Composition frame.
   - **`Selection`**: Aligns selected layers to each other inside their combined selection bounding box.
   - **`Target`**: Displays the **`Target Layer` dropdown** (`1. LayerName...` + **Refresh `↻`**). Pick any comp layer as the reference, or leave on **Auto (First Selected)** to lock `selected[0]`.
2. **2D 9-Grid + `Bottom` & `3D` Z-Axis Column**:
   - Click any 2D cell (`tl`..`br` or `Bottom`) to reposition anchors or align layers in XY.
   - In `Comp`, `Selection`, or `Target` mode, use the **`3D`** column (**`Front`** | **`Mid`** | **`Back`** + **`Z-Spread`** numeric input, persisted in `config.json`) to align flat 3D layers in Z-depth with optional per-layer Z-step spacing.
3. **Persisted Checkboxes (`Key`, `Null`, `For Each Layer`)**:
   - **`Key`**: Shifts all existing keyframes (`1..numKeys`) instead of only the current time.
   - **`Null` + `For Each Layer`**:
     - `Null = true, For Each Layer = true`: Creates one `CTRL_<layer>` Null per selected layer at its clicked side/corner (2D or 3D) and parents each layer to its own Null.
     - `Null = true, For Each Layer = false`: Creates **1 shared `CTRL_Null`** at the active reference point, pulls/aligns selected layers to that Null, and parents them via `setParentWithJump()`.
4. **Bottom CTI Stepper (`← ⏳ →` + `?`)**:
   - **Click**: `±1f` · **Ctrl**: `±10f` · **Alt**: `±1s` · **Shift**: Prev/Next layer `inPoint` · **Win/Meta**: Comp Start/End. Click **`?`** to toggle inline modifier help.
   - Every mutating grid action runs in a single undo group (`Ctrl+Z` reverts at once); CTI stepping opens zero undo groups.

### D. `Utilities` → `Comp` Tab — Composition & Pre-Comp Utilities
1. **Smart Pre-Comp (`Pre-Comp Name...` + `Handle frames`)**:
   - Select one or more layers, optionally type a custom name and extra handle frames (e.g., `5` frames before/after), and click **Smart Pre-Comp**.
   - Pre-composes the layers, trims the new pre-comp tightly to their `[minIn, maxOut]` span ± handles, shifts inner layers to start at `0`, and places the outer pre-comp layer at the exact same timeline range.
2. **Safe Guide**: Adds a non-rendering Guide Shape Layer at the top of the stack with **90% Action Safe**, **80% Title Safe**, and **Rule-of-Thirds** vector lines trimmed to the Work Area.
3. **Crop Comp (`Crop ROI` / `Crop Sel`)**:
   - **Crop ROI**: Draw a Region of Interest box in AE's Comp Viewer and click **Crop ROI** to resize the comp to that box without moving your artwork visually.
   - **Crop Sel**: Select one or more layers and click **Crop Sel** to crop the comp tightly around their visual bounding box (automatically shifts unparented top-level layers across all keyframes).
4. **Invert Order**:
   - Select 2 or more layers (even non-adjacent layers) and click **Invert Order** to flip their stacking order in place while keeping unselected layers right where they are.

### E. `Utilities` → `Layer` Tab — Layer Creators & Quick Actions
1. **Comp-Sized Creators (Modal-Free, Trimmed to Work Area)**:
   - **Adj Layer**: Adds a comp-sized Adjustment Layer at the top of the layer stack.
   - **BG Solid**: Adds a dark comp-sized Background Solid (`#1c1c1c`) at the bottom of the stack.
   - **Comp Null**: Adds a Null Layer centered at `[comp.width / 2, comp.height / 2]`.
   - **BG Shape**: Adds a comp-sized Background Shape Layer at the bottom of the stack.
2. **Trim Work Area**: Sets `inPoint` / `outPoint` of selected layers to `[workAreaStart, workAreaStart + workAreaDuration]`.
3. **Batch Rename**: Enter a prefix in **Prefix...** (defaults to `Layer`) and click **Batch Rename** to rename selected layers sequentially as `<prefix>_01`, `<prefix>_02`, ... (empty/whitespace prefixes warn inline without pop-up dialogs).
4. **Sync Status**: Manually triggers a read-only `fastLayer_getProjectTree()` sync to refresh `ae://status` on demand (connect-time sync also runs automatically).
*(Note: The standalone `Center Null + Parent` UI button was replaced by `Align` → `Null` mode; `smart_center_null` remains available on MCP and `$.global.fastLayer_smartCenterNull`.)*

### F. `Toolbox` Workspace (5 Roadmap Sub-Tabs)
- Switch to **`Toolbox`** to view the 5 planned P2/P3 module scaffolds (**`Curve`**, **`EXR`**, **`Staircase`**, **`Palette`**, **`Audio`**).

### G. `FX-Console` Pop-up, Keybind Settings, `.ffx` Sync & Win32 Helper
1. **Launching FX-Console & Keybind Settings**:
   - Bind `dist/cep/scripts/AE_Suite_FX_Console.jsx` via AE's **Edit → Keyboard Shortcuts** to trigger `CSXSEvent` (`com.ae.productivity.suite.fxconsole.open`) and open/show the `<Type>Modeless</Type>` FX-Console window (`com.ae.productivity.suite.fxconsole`).
   - Or click the **`Keybind Settings`** gear button (`aria-label="Keybind Settings"`) in the panel header and click **`Launch FX-Console`** (which also serves as the fallback launcher in browser/drawer mode). Inside **Keybinds & Settings**, you can record/save **`FX-Console Keybind`** and **`Align Center Keybind`** metadata into `config.json` (`keybinds?: { fxConsole?: string; alignCenter?: string }`). *(Note: CEP `registerKeyEventsInterest()` only captures keys while a CEP panel has OS focus; native global `Ctrl+Space` capture while AE's viewer/timeline is focused is a P3 C++ AEGP `.aex` feature unless an optional Windows global-hotkey helper is enabled.)*
   - You can also bind `dist/cep/scripts/AE_Suite_Align_Center.jsx` to a native AE shortcut to center selected layers to the composition in one step.
2. **Frameless Win32 Pre-Warming, Catalog Cache & Auto-Dismiss**:
   - On Windows (when `dist/cep/bin/AeFxConsoleHelper.exe` is built), FX-Console strips the white OS `WS_CAPTION` bar, opens clamped near the cursor on the active monitor (`GetCursorPos` + `MonitorFromPoint` `rcWork`), and hides via `SW_HIDE` instead of destroying the window so subsequent opens (`SW_SHOW`) appear instantly with search focused and query/selection reset — without requiring layer reselection. On non-Windows or without the `.exe`, it falls back cleanly to pure CEP (`setWindowTitle("FX-Console")`, `color-scheme: dark`, `rem` scrollbars).
   - Effects, `.ffx` presets, and expressions are cached separately at `Folder.userData/AEProductivitySuite/fx-catalog-cache.json` (`fxCatalogCache.ts`) and synced via `CSXSEvent` on startup, **`Sync .ffx`**, and manual **Refresh** (`Refresh FX Catalog`).
   - Pressing `Enter` or clicking an item auto-dismisses FX-Console when `applyItem` succeeds (`ok: true`) and keeps it open with inline feedback on failure (`ok: false`). Clicking outside dismisses after a `100ms` (`FX_BLUR_DISMISS_DEBOUNCE_MS`) blur debounce, automatically suppressed while applying/syncing/snapshotting (`isBusyRef`) or editing an alias (`isEditingAlias`). Press **`Esc`** anytime to dismiss.
3. **Fuzzy Search, Pins & Aliases**:
   - Type to fuzzy-search AE Effects (`app.effects`), `.ffx` presets (`User Presets`), and built-in ES3 Expressions. Use `ArrowUp`/`ArrowDown` + `Enter` (or click) to apply to selected layers/properties.
   - Click **`★`** to pin favorites to the top and the **pencil** icon to assign quick search aliases (both persisted atomically to `Folder.userData/AEProductivitySuite/config.json`).
4. **A/B Effect Snapshots**:
   - Capture **`Capture A`** and **`Capture B`** on a selected layer to inspect inline effect/parameter diffs, and click **`Apply A`** / **`Apply B`** to restore or toggle states in a single undo group.
5. **`.ffx` User Preset Sync**:
   - Bundled `.ffx` presets placed in `public/presets/` (copied to `dist/cep/presets/`) sync automatically on panel startup—or manually via **`Sync .ffx`** (which also invalidates & refreshes `fx-catalog-cache.json`)—into `Documents/Adobe/After Effects <year>/User Presets/AE_Suite/`.

### H. Using the AE MCP Bridge v2 from Antigravity / Gemini
When `mcpServer.js` is running and the panel status dot is **green**:
- **Live Telemetry Resources**:
  - `ae://status` — AE version, active comp, bit depth, plugin state, viewport size, and `connected` status (auto-synced on connect).
  - `ae://console/output` — FIFO stream (`500` entries) of React logs, `.jsx` execution timings (`jsx_timing`), runtime errors, and expression errors.
  - `ae://console/problems` — FIFO stream (`200` entries) of structured errors, including auto-detected expression errors (`comp`, `layer`, `propertyPath`, `expression`, `message`).
- **Project, Inspection & Debugging Tools**:
  - `get_project_tree({ compName? })` — lists compositions and layers (`index`, `name`, `type`, `selected`, `inPoint`, `outPoint`, `enabled`, `parentIndex`, `dimensionsSeparated`).
  - `select_layers({ compName?, layerIndices?, layerNames?, deselectOthers? })` — selects layers by 1-based index or exact name in one undo step.
  - `inspect_layer({ compName?, layerIndex?, layerName? })` — reads full transform properties (including separated X/Y/Z axes), up to `100` keyframes per property, applied effects, bounds, and expressions.
  - `scan_expression_errors({ compName? })` — walks all layers and nested property groups (up to depth `12`) to report broken expressions.
  - `capture_frame({ compName?, time?, outputPath?, returnBase64? })` — renders a frame via `saveFrameToPng` and returns an inline PNG image block for visual review (cleaning up auto-generated temp files automatically; `30000ms` timeout).
  - `eval_jsx({ code, undoLabel? })` — runs custom ES3 ExtendScript receiving `(app, activeComp)` inside a single `try/finally` undo group (`30000ms` timeout).
- **Fast Layer Automation Tools**:
  - `smart_center_null({ name?, parentSelected? })`, `move_anchor_grid({ position })`, `trim_layers_to_work_area()`, and `batch_rename_layers({ prefix, startIndex? })`.

> [!NOTE]
> **Remaining Planned Roadmap (Not Yet Implemented)**: With Milestones 1–3 and P1.5 UX Polish complete (`Core Hardening & Persistence`, `Anchor & Align v2`, `2-Tier Utilities | Toolbox Navigation` with 5-tab `Toolbox` scaffolds, `FX-Console Pop-up` + `.ffx` User Preset Sync, and `FX-Console UX Polish & Keybind Section` with `<Type>Modeless</Type>` + Win32 `AeFxConsoleHelper.exe` + `fx-catalog-cache.json` + `KeybindSettingsSection.tsx`), the remaining **Planned** items are: `Parameter & Universal Effect Randomizer` (`Utilities` → `Randomizer`, Modes A/B/C — P2), `Unified IPC Bus (ae-suite-ipc/v1)` & Polyglot Workers (P2/P3), `Kinetic Text Designer & Animator` (P2), `Value Graph Pad & Keyframe Micro-Tools` full editor (P2), `Pipeline Quick-Tools / EXR` (P2), `Staircase Stagger & Sequence` (P2), `Layer Workflow Micro-Tools` (`Text-to-Shape Decomposer`, `Luma Matte Overlay Builder`, `SVG / Vector Clean & Ground` — P2), `Universal Nested Audio Sync` (P2), `Rigging & Path Workbench` (P2), `Master Palette & Label Bar` full rig (P2), `WIP Breakdown, Render & Versioning` (P3), `MoGraph Cloner & Procedural Visual Flagships` (P3), and P3 MediaCore `.aex` AEGP / GPU deployments.
