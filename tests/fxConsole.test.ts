import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { buildSync } from 'esbuild';
import { afterEach, describe, expect, it } from 'vitest';
import {
  applyEffectOrPresetOrExpr,
  applyFxSnapshot,
  captureFxSnapshot,
  listEffectsAndPresets,
  syncUserPresets,
  type ApplyFxItemData,
  type ApplyFxSnapshotData,
  type EvalResult,
  type FxSnapshotData,
  type ListEffectsAndPresetsData,
  type SyncUserPresetsData
} from '../src/jsx/index.js';

const tempDirs: string[] = [];

function makeTempDir(prefix = 'ae-fxconsole-'): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function parseEval<T>(raw: string): EvalResult<T> {
  return JSON.parse(raw) as EvalResult<T>;
}

function installRealFsAeMocks(): void {
  class RealMockFile {
    public fsName: string;
    public name: string;
    public displayName: string;

    constructor(filePath: string) {
      this.fsName = path.resolve(filePath);
      this.name = path.basename(this.fsName);
      this.displayName = this.name;
    }

    public get exists(): boolean {
      return fs.existsSync(this.fsName) && fs.statSync(this.fsName).isFile();
    }

    public get parent(): RealMockFolder {
      return new RealMockFolder(path.dirname(this.fsName));
    }

    public copy(dest: RealMockFile | string): boolean {
      const destPath = typeof dest === 'string' ? dest : dest.fsName;
      fs.mkdirSync(path.dirname(destPath), { recursive: true });
      fs.copyFileSync(this.fsName, destPath);
      return true;
    }
  }

  class RealMockFolder {
    public fsName: string;
    public name: string;
    public displayName: string;

    constructor(folderPath: string) {
      this.fsName = path.resolve(folderPath);
      this.name = path.basename(this.fsName);
      this.displayName = this.name;
    }

    public get exists(): boolean {
      return fs.existsSync(this.fsName) && fs.statSync(this.fsName).isDirectory();
    }

    public get parent(): RealMockFolder {
      return new RealMockFolder(path.dirname(this.fsName));
    }

    public create(): boolean {
      fs.mkdirSync(this.fsName, { recursive: true });
      return true;
    }

    public getFiles(): Array<RealMockFile | RealMockFolder> {
      if (!this.exists) {
        return [];
      }
      const entries = fs.readdirSync(this.fsName, { withFileTypes: true });
      return entries.map((entry) => {
        const full = path.join(this.fsName, entry.name);
        return entry.isDirectory() ? new RealMockFolder(full) : new RealMockFile(full);
      });
    }
  }

  const g = globalThis as Record<string, unknown>;
  g.File = RealMockFile;
  g.Folder = RealMockFolder;
}

interface MockAppCounters {
  beginUndoCalls: string[];
  endUndoCount: number;
}

function installFxApp(options?: {
  version?: string;
  effects?: Array<{ matchName: string; displayName?: string; category?: string }>;
  activeComp?: unknown;
}): MockAppCounters {
  const counters: MockAppCounters = {
    beginUndoCalls: [],
    endUndoCount: 0
  };
  (globalThis as Record<string, unknown>).app = {
    version: options?.version ?? '25.1.0x68',
    effects: options?.effects ?? [],
    beginUndoGroup: (label: string) => {
      counters.beginUndoCalls.push(label);
    },
    endUndoGroup: () => {
      counters.endUndoCount++;
    },
    project: {
      activeItem: options?.activeComp ?? null
    }
  };
  return counters;
}

afterEach(() => {
  const g = globalThis as Record<string, unknown>;
  delete g.app;
  delete g.File;
  delete g.Folder;
  delete g.$;
  delete g.PropertyValueType;
  delete g.PropertyType;

  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ExtendScript FX-Console & User Preset Sync (AE Host Mock)', () => {
  it('listEffectsAndPresets enumerates app.effects, scans User Presets + presetDirs up to depth 4, appends expressions, and opens zero undo groups', () => {
    installFxAppMocksWithDocs: {
      const root = makeTempDir('ae-docs-');
      const docsDir = path.join(root, 'Documents');
      const userPresetsDir = path.join(docsDir, 'Adobe', 'After Effects 2025', 'User Presets');
      const extraDir = path.join(root, 'CustomPresets');

      // User Presets (depth 0 -> depth 5)
      fs.mkdirSync(path.join(userPresetsDir, 'AE_Suite'), { recursive: true });
      fs.writeFileSync(path.join(userPresetsDir, 'AE_Suite', 'HeroGlow.ffx'), 'ffx');
      fs.writeFileSync(path.join(userPresetsDir, 'AE_Suite', 'Readme.txt'), 'ignore');

      // Depth 4 inside extraDir should be included; depth 5 must be excluded (MAX_PRESET_SCAN_DEPTH = 4)
      const depth4Dir = path.join(extraDir, 'd1', 'd2', 'd3', 'd4');
      const depth5Dir = path.join(depth4Dir, 'd5');
      fs.mkdirSync(depth5Dir, { recursive: true });
      fs.writeFileSync(path.join(depth4Dir, 'IncludedAtDepth4.FFX'), 'ffx');
      fs.writeFileSync(path.join(depth5Dir, 'ExcludedAtDepth5.ffx'), 'ffx');

      installRealFsAeMocks();
      const g = globalThis as Record<string, unknown>;
      const FolderCtor = g.Folder as new (p: string) => unknown;
      (FolderCtor as unknown as { myDocuments: unknown }).myDocuments = new FolderCtor(docsDir);

      const counters = installFxApp({
        version: '25.1.0x68',
        effects: [
          { matchName: 'ADBE Gaussian Blur 2', displayName: 'Gaussian Blur', category: 'Blur & Sharpen' },
          { matchName: 'ADBE Glo2', displayName: 'Glow', category: 'Stylize' }
        ]
      });

      const res = parseEval<ListEffectsAndPresetsData>(
        listEffectsAndPresets({ presetDirs: [extraDir] })
      );

      expect(res.ok).toBe(true);
      expect(res.action).toBe('listEffectsAndPresets');
      expect(res.data?.counts.effects).toBe(2);
      expect(res.data?.counts.presets).toBe(2);
      expect(res.data?.counts.expressions).toBeGreaterThanOrEqual(5);

      const names = res.data!.items.map((i) => i.name);
      expect(names).toContain('Gaussian Blur');
      expect(names).toContain('Glow');
      expect(names).toContain('HeroGlow');
      expect(names).toContain('IncludedAtDepth4');
      expect(names).not.toContain('ExcludedAtDepth5');
      expect(names).not.toContain('Readme.txt');
      expect(names).toContain('Wiggle');
      expect(res.data?.items.some((i) => i.kind === 'expression' && i.id === 'expr:wiggle')).toBe(true);

      expect(counters.beginUndoCalls).toHaveLength(0);
      expect(counters.endUndoCount).toBe(0);
      break installFxAppMocksWithDocs;
    }
  });

  it('applyEffectOrPresetOrExpr applies effects, .ffx presets, and expressions (selectedProperties + fallback) inside a single undo group', () => {
    const tmp = makeTempDir('ae-apply-');
    const presetPath = path.join(tmp, 'TextPop.ffx');
    fs.writeFileSync(presetPath, 'preset-bytes');
    installRealFsAeMocks();

    const addedEffects: string[] = [];
    const appliedPresets: string[] = [];

    const posProp = {
      dimensionsSeparated: false,
      canSetExpression: true,
      expression: '',
      expressionEnabled: false
    };
    const sepXProp = {
      canSetExpression: true,
      expression: '',
      expressionEnabled: false
    };
    const sepYProp = {
      canSetExpression: true,
      expression: '',
      expressionEnabled: false
    };
    const sepPosProp = {
      dimensionsSeparated: true,
      canSetExpression: false,
      property: (k: string) =>
        k === 'ADBE Position_0' ? sepXProp : k === 'ADBE Position_1' ? sepYProp : null
    };

    const effectParade = {
      canAddProperty: (m: string) => m !== 'ADBE Unsupported',
      addProperty: (m: string) => {
        addedEffects.push(m);
        return { matchName: m, name: m };
      }
    };

    const layer1 = {
      name: 'Hero',
      transform: {
        property: (k: string) => (k === 'ADBE Position' || k === 'Position' ? posProp : null)
      },
      property: (k: string) => {
        if (k === 'ADBE Effect Parade' || k === 'Effects') return effectParade;
        if (k === 'ADBE Transform Group') return layer1.transform;
        return null;
      },
      applyPreset: (fileObj: { fsName: string }) => {
        appliedPresets.push(fileObj.fsName);
      }
    };

    const layer2Sep = {
      name: 'SepLayer',
      transform: {
        property: (k: string) => {
          if (k === 'ADBE Position' || k === 'Position') return sepPosProp;
          if (k === 'ADBE Position_0') return sepXProp;
          if (k === 'ADBE Position_1') return sepYProp;
          return null;
        }
      },
      property: (k: string) => (k === 'ADBE Transform Group' ? layer2Sep.transform : null)
    };

    const selectedProp = {
      canSetExpression: true,
      expression: '',
      expressionEnabled: false
    };

    const comp = {
      numLayers: 2,
      layers: {},
      layer: (i: number) => (i === 1 ? layer1 : layer2Sep),
      selectedLayers: [layer1] as unknown[],
      selectedProperties: [selectedProp] as unknown[]
    };

    const counters = installFxApp({ activeComp: comp });

    // 1. Effect apply
    const fxRes = parseEval<ApplyFxItemData>(
      applyEffectOrPresetOrExpr({
        kind: 'effect',
        name: 'Gaussian Blur',
        matchName: 'ADBE Gaussian Blur 2'
      })
    );
    expect(fxRes.ok).toBe(true);
    expect(fxRes.data).toEqual({
      kind: 'effect',
      name: 'Gaussian Blur',
      appliedCount: 1,
      layerCount: 1
    });
    expect(addedEffects).toEqual(['ADBE Gaussian Blur 2']);

    // Unsupported effect -> ok: false, balanced undo
    const badFx = parseEval(
      applyEffectOrPresetOrExpr({ kind: 'effect', name: 'Bad', matchName: 'ADBE Unsupported' })
    );
    expect(badFx.ok).toBe(false);
    expect(badFx.error?.message).toContain('Cannot add effect');

    // 2. Preset apply (valid + missing file error)
    const presetRes = parseEval<ApplyFxItemData>(
      applyEffectOrPresetOrExpr({ kind: 'preset', name: 'TextPop', filePath: presetPath })
    );
    expect(presetRes.ok).toBe(true);
    expect(appliedPresets).toEqual([path.resolve(presetPath)]);

    const missingPresetRes = parseEval(
      applyEffectOrPresetOrExpr({ kind: 'preset', name: 'Missing', filePath: path.join(tmp, 'none.ffx') })
    );
    expect(missingPresetRes.ok).toBe(false);
    expect(missingPresetRes.error?.message).toContain('does not exist');

    // 3a. Expression apply via comp.selectedProperties
    const exprSelectedRes = parseEval<ApplyFxItemData>(
      applyEffectOrPresetOrExpr({
        kind: 'expression',
        name: 'Wiggle',
        expression: 'wiggle(4, 25);',
        targetProperty: 'ADBE Position'
      })
    );
    expect(exprSelectedRes.ok).toBe(true);
    expect(selectedProp.expression).toBe('wiggle(4, 25);');
    expect(selectedProp.expressionEnabled).toBe(true);

    // 3b. Expression fallback to targetProperty (including dimensionsSeparated X/Y)
    comp.selectedProperties = [];
    comp.selectedLayers = [layer1, layer2Sep];
    const exprFallbackRes = parseEval<ApplyFxItemData>(
      applyEffectOrPresetOrExpr({
        kind: 'expression',
        name: 'Loop',
        expression: 'loopOut("cycle");',
        targetProperty: 'ADBE Position'
      })
    );
    expect(exprFallbackRes.ok).toBe(true);
    expect(exprFallbackRes.data?.appliedCount).toBe(3); // posProp + sepXProp + sepYProp
    expect(posProp.expression).toBe('loopOut("cycle");');
    expect(sepXProp.expression).toBe('loopOut("cycle");');
    expect(sepYProp.expression).toBe('loopOut("cycle");');

    expect(counters.beginUndoCalls).toHaveLength(6);
    expect(counters.endUndoCount).toBe(6);
  });

  it('captureFxSnapshot (0 undo groups, skips NO_VALUE/CUSTOM_VALUE) and applyFxSnapshot (1 undo group) round-trip effect state', () => {
    const g = globalThis as Record<string, unknown>;
    g.PropertyValueType = {
      NO_VALUE: 'NO_VALUE',
      CUSTOM_VALUE: 'CUSTOM_VALUE',
      OneD: 'OneD'
    };
    g.PropertyType = {
      PROPERTY: 'PROPERTY',
      NAMED_GROUP: 'NAMED_GROUP'
    };

    const makeLiveEffect = (opts: { matchName: string; name: string; enabled: boolean; radius: number }) => {
      const radiusProp = {
        name: 'Blurriness',
        matchName: 'ADBE Gaussian Blur 2-0001',
        propertyType: 'PROPERTY',
        propertyValueType: 'OneD',
        value: opts.radius,
        canSetValue: true,
        setValue(v: number) {
          this.value = v;
        }
      };
      const noValProp = {
        name: 'Reset Group',
        matchName: 'ADBE Group',
        propertyType: 'PROPERTY',
        propertyValueType: 'NO_VALUE',
        get value() {
          throw new Error('NO_VALUE');
        }
      };
      const customValProp = {
        name: 'Custom Blob',
        matchName: 'ADBE Custom',
        propertyType: 'PROPERTY',
        propertyValueType: 'CUSTOM_VALUE',
        get value() {
          throw new Error('CUSTOM_VALUE');
        }
      };
      return {
        matchName: opts.matchName,
        name: opts.name,
        enabled: opts.enabled,
        numProperties: 3,
        property(key: number | string) {
          if (key === 1 || key === radiusProp.matchName || key === radiusProp.name) return radiusProp;
          if (key === 2) return noValProp;
          if (key === 3) return customValProp;
          return null;
        },
        remove() {
          const idx = effectList.indexOf(this);
          if (idx >= 0) effectList.splice(idx, 1);
        }
      };
    };

    const effectList = [
      makeLiveEffect({ matchName: 'ADBE Gaussian Blur 2', name: 'Soft Blur', enabled: true, radius: 18 }),
      makeLiveEffect({ matchName: 'ADBE Glo2', name: 'Hero Glow', enabled: false, radius: 42 })
    ];

    const parade = {
      get numProperties() {
        return effectList.length;
      },
      property: (i: number) => effectList[i - 1] ?? null,
      addProperty: (matchName: string) => {
        const fx = makeLiveEffect({ matchName, name: matchName, enabled: true, radius: 0 });
        effectList.push(fx);
        return fx;
      }
    };

    const layer = {
      index: 1,
      name: 'Title',
      property: (k: string) => (k === 'ADBE Effect Parade' || k === 'Effects' ? parade : null)
    };
    const comp = {
      name: 'Snap_Comp',
      numLayers: 1,
      layers: {},
      layer: () => layer,
      selectedLayers: [layer]
    };

    const counters = installFxApp({ activeComp: comp });

    // Capture opens ZERO undo groups
    const snapRes = parseEval<FxSnapshotData>(captureFxSnapshot());
    expect(snapRes.ok).toBe(true);
    expect(counters.beginUndoCalls).toHaveLength(0);
    expect(counters.endUndoCount).toBe(0);

    const snapshot = snapRes.data!;
    expect(snapshot.effects).toHaveLength(2);
    expect(snapshot.effects[0].params).toEqual([
      { index: 1, matchName: 'ADBE Gaussian Blur 2-0001', name: 'Blurriness', value: 18 }
    ]);

    // Mutate parade (clear and add unrelated effect), then restore snapshot A
    effectList.length = 0;
    parade.addProperty('ADBE Invert');
    expect(effectList).toHaveLength(1);

    const applyRes = parseEval<ApplyFxSnapshotData>(applyFxSnapshot(snapshot));
    expect(applyRes.ok).toBe(true);
    expect(applyRes.data?.restoredCount).toBe(2);
    expect(counters.beginUndoCalls).toHaveLength(1);
    expect(counters.endUndoCount).toBe(1);

    expect(effectList).toHaveLength(2);
    expect(effectList[0].name).toBe('Soft Blur');
    expect(effectList[0].enabled).toBe(true);
    expect((effectList[0].property(1) as { value: number }).value).toBe(18);
    expect(effectList[1].name).toBe('Hero Glow');
    expect(effectList[1].enabled).toBe(false);
    expect((effectList[1].property(1) as { value: number }).value).toBe(42);
  });

  it('syncUserPresets copies .ffx files to targetDir, skips missing sourceDir gracefully, and opens zero undo groups', () => {
    installRealFsAeMocks();
    const counters = installFxApp();

    const root = makeTempDir('ae-sync-');
    const sourceDir = path.join(root, 'bundled_presets');
    const targetDir = path.join(root, 'Documents', 'Adobe', 'After Effects 2025', 'User Presets', 'AE_Suite');
    fs.mkdirSync(sourceDir, { recursive: true });
    fs.writeFileSync(path.join(sourceDir, 'KineticSlide.ffx'), 'slide-data');
    fs.writeFileSync(path.join(sourceDir, 'BounceScale.FFX'), 'bounce-data');
    fs.writeFileSync(path.join(sourceDir, '.gitkeep'), '');

    const syncRes = parseEval<SyncUserPresetsData>(syncUserPresets({ sourceDir, targetDir }));
    expect(syncRes.ok).toBe(true);
    expect(syncRes.data?.skipped).toBe(false);
    expect(syncRes.data?.synced.sort()).toEqual(['BounceScale.FFX', 'KineticSlide.ffx']);
    expect(fs.readFileSync(path.join(targetDir, 'KineticSlide.ffx'), 'utf8')).toBe('slide-data');
    expect(fs.readFileSync(path.join(targetDir, 'BounceScale.FFX'), 'utf8')).toBe('bounce-data');
    expect(fs.existsSync(path.join(targetDir, '.gitkeep'))).toBe(false);

    // Missing sourceDir skips cleanly without error
    const missingRes = parseEval<SyncUserPresetsData>(
      syncUserPresets({ sourceDir: path.join(root, 'does_not_exist'), targetDir })
    );
    expect(missingRes.ok).toBe(true);
    expect(missingRes.data?.skipped).toBe(true);
    expect(missingRes.data?.synced).toEqual([]);

    expect(counters.beginUndoCalls).toHaveLength(0);
    expect(counters.endUndoCount).toBe(0);
  });

  it('binds $.global.fxConsole_* and AE_FxConsole, validates ES3 hotkey scripts & graceful fallbacks, and verifies Modeless manifest/HTML', () => {
    // 1. Compiled JSX bundle exposes $.global.fxConsole_* and $.global.AE_FxConsole
    const built = buildSync({
      entryPoints: ['src/jsx/index.ts'],
      bundle: true,
      format: 'iife',
      target: 'es5',
      write: false
    });
    const jsxCode = built.outputFiles[0]?.text ?? '';
    const bundleSandbox: { $: { global: Record<string, unknown> } } = { $: { global: {} } };
    vm.runInNewContext(jsxCode, bundleSandbox);

    expect(typeof bundleSandbox.$.global.fxConsole_listEffectsAndPresets).toBe('function');
    expect(typeof bundleSandbox.$.global.fxConsole_applyItem).toBe('function');
    expect(typeof bundleSandbox.$.global.fxConsole_captureSnapshot).toBe('function');
    expect(typeof bundleSandbox.$.global.fxConsole_applySnapshot).toBe('function');
    expect(typeof bundleSandbox.$.global.fxConsole_syncUserPresets).toBe('function');

    const aeFxConsole = bundleSandbox.$.global.AE_FxConsole as Record<string, unknown>;
    expect(typeof aeFxConsole.listEffectsAndPresets).toBe('function');
    expect(typeof aeFxConsole.applyItem).toBe('function');
    expect(typeof aeFxConsole.captureSnapshot).toBe('function');
    expect(typeof aeFxConsole.applySnapshot).toBe('function');
    expect(typeof aeFxConsole.syncUserPresets).toBe('function');

    // 2. Standalone hotkey scripts pass ES3 static safety checks and handle missing/present globals cleanly
    const fxHotkeyPath = path.resolve(process.cwd(), 'public/scripts/AE_Suite_FX_Console.jsx');
    const alignHotkeyPath = path.resolve(process.cwd(), 'public/scripts/AE_Suite_Align_Center.jsx');

    for (const scriptPath of [fxHotkeyPath, alignHotkeyPath]) {
      const src = fs.readFileSync(scriptPath, 'utf8');
      const withoutComments = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
      expect(withoutComments).not.toMatch(/\bimport\b|\bexport\b/);
      expect(withoutComments).not.toMatch(/\b(const|let|class)\b/);
      expect(withoutComments).not.toContain('=>');
      expect(withoutComments).not.toContain('`');
      expect(withoutComments).not.toMatch(/\bObject\.(keys|entries|values|assign)\b/);
      expect(withoutComments).not.toMatch(/\bArray\.isArray\b/);
      expect(withoutComments).not.toMatch(/\.(map|forEach|filter|trim|indexOf)\s*\(/);
      expect(withoutComments).not.toMatch(/\b(Promise|Map|Set)\b/);
    }

    const fxHotkeySrc = fs.readFileSync(fxHotkeyPath, 'utf8');
    // Fallback when PlugPlugExternalObject is unavailable -> must not throw
    expect(() =>
      vm.runInNewContext(fxHotkeySrc, {
        ExternalObject: () => {
          throw new Error('Missing PlugPlug');
        }
      })
    ).not.toThrow();

    // Dispatches CSXSEvent when PlugPlugExternalObject provides CSXSEvent
    const dispatchedEvents: Array<{ type: string; data: string }> = [];
    const fxCtx: Record<string, unknown> = {
      ExternalObject: function () {
        fxCtx.CSXSEvent = class MockCSXSEvent {
          public type = '';
          public data = '';
          public dispatch(): void {
            dispatchedEvents.push({ type: this.type, data: this.data });
          }
        };
      }
    };
    vm.runInNewContext(fxHotkeySrc, fxCtx);
    expect(dispatchedEvents).toEqual([
      { type: 'com.ae.productivity.suite.fxconsole.open', data: '{}' }
    ]);

    const alignHotkeySrc = fs.readFileSync(alignHotkeyPath, 'utf8');
    // Fallback when panel JSX has not been evaluated -> must not throw
    expect(() => vm.runInNewContext(alignHotkeySrc, { $: { global: {} } })).not.toThrow();

    const alignCalls: Array<[string, string]> = [];
    vm.runInNewContext(alignHotkeySrc, {
      $: {
        global: {
          fastLayer_alignLayersGrid: (mode: string, pos: string) => {
            alignCalls.push([mode, pos]);
          }
        }
      }
    });
    expect(alignCalls).toEqual([['comp', 'mc']]);

    // 3. Manifest & Modeless HTML compliance
    const manifestXml = fs.readFileSync(
      path.resolve(process.cwd(), 'public/CSXS/manifest.xml'),
      'utf8'
    );
    expect(manifestXml).toContain('com.ae.productivity.suite.fxconsole');
    expect(manifestXml).toContain('<MainPath>./fx-console.html</MainPath>');
    expect(manifestXml).toContain('<ScriptPath>./jsx/index.jsx</ScriptPath>');
    expect(manifestXml).toContain('<AutoVisible>false</AutoVisible>');
    expect(manifestXml).toContain('<Type>Modeless</Type>');
    expect(manifestXml).not.toContain('<Type>Custom</Type>');

    const fxHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/fx-console.html'), 'utf8');
    expect(fxHtml).toContain('data-view="fx-console"');
    expect(fxHtml).toContain('./assets/main.js');
    expect(fxHtml).not.toContain('style.css');
  });
});
