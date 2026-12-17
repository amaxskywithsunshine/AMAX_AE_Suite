import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  ConfigStore,
  DEFAULT_SUITE_CONFIG,
  createConfigStore,
  normalizeConfig,
  validatePresetSchema,
  type FsLike,
  type PresetSchemaV1,
  type StorageLike,
  type SuiteConfigV1
} from '../src/js/lib/configStore.js';

const tempDirs: string[] = [];

function createTempConfigPath(): { dir: string; configPath: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-suite-config-'));
  tempDirs.push(dir);
  return {
    dir,
    configPath: path.join(dir, 'AEProductivitySuite', 'config.json')
  };
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('ConfigStore & PresetSchemaV1', () => {
  it('performs atomic temp-file + rename writes in a real temp directory with zero .tmp leftovers and exact SuiteConfigV1 schema', async () => {
    const { configPath } = createTempConfigPath();
    const store = createConfigStore({ configPath, fsImpl: fs });

    expect(store.getConfigPath()).toBe(configPath);
    expect(await store.readConfig()).toEqual(DEFAULT_SUITE_CONFIG);

    const written = await store.writeConfig({
      schemaVersion: 1,
      alignPrefs: {
        mode: 'target',
        key: true,
        nullMode: true,
        forEachLayer: false,
        zSpread: 12.5
      },
      fxConsole: {
        pinnedIds: ['fx:ADBE Gaussian Blur 2'],
        aliases: { 'fx:ADBE Gaussian Blur 2': 'gb' }
      },
      palette: {
        swatches: ['#ff5500', '#1d1d1d']
      },
      customCurves: [
        { id: 'c1', name: 'Snappy', x1: 0.2, y1: 0.9, x2: 0.3, y2: 1 }
      ]
    });

    expect(fs.existsSync(configPath)).toBe(true);
    const parentFiles = fs.readdirSync(path.dirname(configPath));
    expect(parentFiles).toEqual(['config.json']);
    expect(parentFiles.some((f) => f.endsWith('.tmp'))).toBe(false);

    const onDisk = JSON.parse(fs.readFileSync(configPath, 'utf8')) as SuiteConfigV1;
    expect(onDisk).toEqual(written);
    expect(onDisk).toEqual({
      schemaVersion: 1,
      alignPrefs: {
        mode: 'target',
        key: true,
        nullMode: true,
        forEachLayer: false,
        zSpread: 12.5
      },
      fxConsole: {
        pinnedIds: ['fx:ADBE Gaussian Blur 2'],
        aliases: { 'fx:ADBE Gaussian Blur 2': 'gb' }
      },
      palette: {
        swatches: ['#ff5500', '#1d1d1d']
      },
      customCurves: [
        { id: 'c1', name: 'Snappy', x1: 0.2, y1: 0.9, x2: 0.3, y2: 1 }
      ]
    });

    // Failed rename cleans up its temp file instead of leaking .tmp files
    const { configPath: errConfigPath } = createTempConfigPath();
    const failingFs: FsLike = {
      existsSync: (p) => fs.existsSync(p),
      readFileSync: (p, enc) => fs.readFileSync(p, enc),
      writeFileSync: (p, data, enc) => fs.writeFileSync(p, data, enc),
      mkdirSync: (p, opts) => fs.mkdirSync(p, opts),
      renameSync: () => {
        throw new Error('Simulated rename EPERM');
      },
      unlinkSync: (p) => fs.unlinkSync(p)
    };
    const errStore = new ConfigStore({ configPath: errConfigPath, fsImpl: failingFs, processPid: 99 });
    await expect(errStore.writeConfig({ alignPrefs: { ...DEFAULT_SUITE_CONFIG.alignPrefs, key: true } })).rejects.toThrow(
      'Simulated rename EPERM'
    );
    expect(fs.readdirSync(path.dirname(errConfigPath))).toEqual([]);
  });

  it('serializes concurrent updateConfig calls and re-reads disk state between writes (dual-process safety)', async () => {
    const { configPath } = createTempConfigPath();
    const panelStore = createConfigStore({ configPath, fsImpl: fs, processPid: 1001 });
    const fxWindowStore = createConfigStore({ configPath, fsImpl: fs, processPid: 1002 });

    // 1. Concurrent updates on the same store serialize cleanly without clobbering sibling keys
    await Promise.all([
      panelStore.updateConfig((cur) => ({
        alignPrefs: { ...cur.alignPrefs, mode: 'selection', key: true }
      })),
      panelStore.updateConfig((cur) => ({
        fxConsole: { ...cur.fxConsole, pinnedIds: ['fx:ADBE Fill'] }
      })),
      panelStore.updateConfig((cur) => ({
        palette: { swatches: ['#00aaff'] }
      })),
      panelStore.updateConfig((cur) => ({
        customCurves: [{ id: 'ease', name: 'Ease', x1: 0.25, y1: 0.1, x2: 0.25, y2: 1 }]
      }))
    ]);

    const afterConcurrent = await panelStore.readConfig();
    expect(afterConcurrent.alignPrefs.mode).toBe('selection');
    expect(afterConcurrent.alignPrefs.key).toBe(true);
    expect(afterConcurrent.fxConsole.pinnedIds).toEqual(['fx:ADBE Fill']);
    expect(afterConcurrent.palette.swatches).toEqual(['#00aaff']);
    expect(afterConcurrent.customCurves).toHaveLength(1);

    // 2. Verify queued updateConfig calls execute strictly sequentially (p2 does not read/start until p1 finishes writing)
    // and that subsequent updates re-read disk state written by another process (fxWindowStore) without clobbering it.
    let releaseFirst!: () => void;
    const firstGate = new Promise<void>((resolve) => {
      releaseFirst = resolve;
    });
    const order: string[] = [];

    const p1 = panelStore.updateConfig(async (cur) => {
      order.push('p1:start');
      await firstGate;
      order.push('p1:end');
      return { alignPrefs: { ...cur.alignPrefs, nullMode: true } };
    });
    const p2 = panelStore.updateConfig((cur) => {
      order.push('p2:run');
      expect(cur.alignPrefs.nullMode).toBe(true);
      return {
        palette: { swatches: [...cur.palette.swatches, '#ffffff'] }
      };
    });

    await new Promise((r) => setTimeout(r, 10));
    expect(order).toEqual(['p1:start']);

    releaseFirst();
    await Promise.all([p1, p2]);
    expect(order).toEqual(['p1:start', 'p1:end', 'p2:run']);

    // External process (fxWindowStore) updates fxConsole on disk between panelStore writes:
    await fxWindowStore.updateConfig((cur) => ({
      fxConsole: {
        pinnedIds: [...cur.fxConsole.pinnedIds, 'fx:ADBE Glow'],
        aliases: { ...cur.fxConsole.aliases, 'fx:ADBE Glow': 'glw' }
      }
    }));

    // panelStore re-reads disk state before applying its patch, preserving fxWindowStore's sibling keys
    const finalCfg = await panelStore.updateConfig((cur) => ({
      alignPrefs: { ...cur.alignPrefs, zSpread: 25 }
    }));
    expect(finalCfg.alignPrefs.nullMode).toBe(true);
    expect(finalCfg.alignPrefs.zSpread).toBe(25);
    expect(finalCfg.fxConsole.pinnedIds).toEqual(['fx:ADBE Fill', 'fx:ADBE Glow']);
    expect(finalCfg.fxConsole.aliases).toEqual({ 'fx:ADBE Glow': 'glw' });
    expect(finalCfg.palette.swatches).toEqual(['#00aaff', '#ffffff']);
    expect(fs.readdirSync(path.dirname(configPath))).toEqual(['config.json']);
  });

  it('normalizeConfig merges partial/corrupt JSON safely with DEFAULT_SUITE_CONFIG', async () => {
    expect(normalizeConfig(null)).toEqual(DEFAULT_SUITE_CONFIG);
    expect(normalizeConfig('bad-string')).toEqual(DEFAULT_SUITE_CONFIG);
    expect(normalizeConfig([1, 2, 3])).toEqual(DEFAULT_SUITE_CONFIG);

    const malicious = JSON.parse(
      '{"schemaVersion":999,"alignPrefs":{"mode":"invalid_mode","key":"yes","nullMode":true,"zSpread":null},"fxConsole":{"pinnedIds":["a","",123,"a"],"aliases":{"__proto__":"evil","constructor":"evil","valid":"v"}},"palette":{"swatches":["","#112233",42]},"customCurves":[{"id":"","name":"bad","x1":0,"y1":0,"x2":1,"y2":1},{"id":"ok","name":"Valid","x1":0.1,"y1":0.2,"x2":0.8,"y2":0.9},{"id":"nan","name":"NaN","x1":null,"y1":0,"x2":1,"y2":1}]}'
    );

    const normalized = normalizeConfig(malicious);
    expect(normalized).toEqual({
      schemaVersion: 1,
      alignPrefs: {
        mode: 'anchor',
        key: false,
        nullMode: true,
        forEachLayer: false,
        zSpread: 0
      },
      fxConsole: {
        pinnedIds: ['a'],
        aliases: { valid: 'v' }
      },
      palette: {
        swatches: ['#112233']
      },
      customCurves: [
        { id: 'ok', name: 'Valid', x1: 0.1, y1: 0.2, x2: 0.8, y2: 0.9 }
      ]
    });
    expect(Object.prototype.hasOwnProperty.call(normalized.fxConsole.aliases, '__proto__')).toBe(false);

    // Corrupt JSON on disk falls back cleanly to DEFAULT_SUITE_CONFIG without throwing
    const { configPath } = createTempConfigPath();
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    fs.writeFileSync(configPath, '{not-valid-json', 'utf8');
    const store = createConfigStore({ configPath, fsImpl: fs });
    expect(await store.readConfig()).toEqual(DEFAULT_SUITE_CONFIG);
  });

  it('falls back cleanly to localStorage and in-memory storage when fsImpl is null', async () => {
    const backing = new Map<string, string>();
    const mockStorage: StorageLike = {
      getItem: (k) => backing.get(k) ?? null,
      setItem: (k, v) => {
        backing.set(k, v);
      }
    };

    const storageStore = createConfigStore({
      configPath: '/virtual/AEProductivitySuite/config.json',
      fsImpl: null,
      storage: mockStorage,
      storageKey: 'test:suite:config'
    });

    expect(await storageStore.readConfig()).toEqual(DEFAULT_SUITE_CONFIG);
    await storageStore.updateConfig((cur) => ({
      alignPrefs: { ...cur.alignPrefs, mode: 'comp', forEachLayer: true }
    }));

    expect(backing.has('test:suite:config')).toBe(true);
    const reloaded = await storageStore.readConfig();
    expect(reloaded.alignPrefs.mode).toBe('comp');
    expect(reloaded.alignPrefs.forEachLayer).toBe(true);

    // Pure memory fallback when both fsImpl and storage are null
    const memStore = createConfigStore({
      fsImpl: null,
      storage: null
    });
    expect(await memStore.readConfig()).toEqual(DEFAULT_SUITE_CONFIG);
    await memStore.updateConfig(() => ({
      palette: { swatches: ['#abcdef'] }
    }));
    expect((await memStore.readConfig()).palette.swatches).toEqual(['#abcdef']);
  });

  it('validatePresetSchema accepts valid kinetic_text, value_graph, and cloner PresetSchemaV1 payloads and rejects invalid ones', () => {
    const validCases: PresetSchemaV1[] = [
      {
        schemaVersion: 1,
        presetType: 'kinetic_text',
        id: 'kt-slide-up',
        name: 'Slide Up Overshoot',
        category: 'Text',
        tags: ['kinetic', 'overshoot'],
        params: { durationFrames: 18, distanceY: 60 },
        keyframes: [{ time: 0, value: [0, 60] }, { time: 0.75, value: [0, 0] }]
      },
      {
        schemaVersion: 1,
        presetType: 'value_graph',
        id: 'vg-snap',
        name: 'Snap Out',
        category: 'Curves',
        tags: [],
        params: { x1: 0.16, y1: 1, x2: 0.3, y2: 1 },
        keyframes: []
      },
      {
        schemaVersion: 1,
        presetType: 'cloner',
        id: 'cl-radial',
        name: 'Radial Ring',
        category: 'Generators',
        tags: ['grid', 'radial'],
        params: { count: 8, radius: 240 },
        keyframes: [{ frame: 0, angle: 0 }]
      }
    ];

    for (const preset of validCases) {
      const res = validatePresetSchema(preset);
      expect(res.valid).toBe(true);
      expect(res.errors).toEqual([]);
      expect(res.preset).toEqual(preset);
      // Returned preset is cloned, not the exact input reference
      expect(res.preset).not.toBe(preset);
    }

    const invalidCases: Array<{ raw: unknown; expectedSubstr: string }> = [
      { raw: null, expectedSubstr: 'JSON object' },
      { raw: [], expectedSubstr: 'JSON object' },
      { raw: { ...validCases[0], schemaVersion: 2 }, expectedSubstr: 'schemaVersion' },
      { raw: { ...validCases[0], presetType: 'audio_fx' }, expectedSubstr: 'presetType' },
      { raw: { ...validCases[0], id: '   ' }, expectedSubstr: 'id must be' },
      { raw: { ...validCases[0], name: '' }, expectedSubstr: 'name must be' },
      { raw: { ...validCases[0], category: 123 }, expectedSubstr: 'category must be' },
      { raw: { ...validCases[0], tags: ['ok', 42] }, expectedSubstr: 'tags must be' },
      { raw: { ...validCases[0], params: null }, expectedSubstr: 'params must be' },
      { raw: { ...validCases[0], keyframes: ['bad'] }, expectedSubstr: 'keyframes must be' }
    ];

    for (const inv of invalidCases) {
      const res = validatePresetSchema(inv.raw);
      expect(res.valid).toBe(false);
      expect(res.preset).toBeNull();
      expect(res.errors.some((e) => e.includes(inv.expectedSubstr))).toBe(true);
    }
  });

  it('serializes concurrent multi-instance Promise.all updates and a 20-call interleaved stress test with zero .tmp/.lock leftovers', async () => {
    const { configPath } = createTempConfigPath();
    const storeA = createConfigStore({ configPath, fsImpl: fs, processPid: 2001 });
    const storeB = createConfigStore({ configPath, fsImpl: fs, processPid: 2002 });

    // 1. Concurrent Promise.all across two instances writing disjoint keys (with async delay in storeA)
    const [resA, resB] = await Promise.all([
      storeA.updateConfig(async (cur) => {
        await new Promise((r) => setTimeout(r, 15));
        return { alignPrefs: { ...cur.alignPrefs, mode: 'target', key: true } };
      }),
      storeB.updateConfig((cur) => ({
        fxConsole: {
          pinnedIds: [...cur.fxConsole.pinnedIds, 'fx:ADBE Glo2'],
          aliases: { ...cur.fxConsole.aliases, 'fx:ADBE Glo2': 'glow' }
        }
      }))
    ]);

    expect(resA.alignPrefs.mode).toBe('target');
    expect(resB.fxConsole.pinnedIds).toContain('fx:ADBE Glo2');

    const afterPair = await storeA.readConfig();
    expect(afterPair.alignPrefs.mode).toBe('target');
    expect(afterPair.alignPrefs.key).toBe(true);
    expect(afterPair.fxConsole.pinnedIds).toEqual(['fx:ADBE Glo2']);
    expect(afterPair.fxConsole.aliases).toEqual({ 'fx:ADBE Glo2': 'glow' });

    // 2. 20-call interleaved stress test (10 storeA alignPrefs/palette + 10 storeB fxConsole updates)
    const stressCalls: Array<Promise<SuiteConfigV1>> = [];
    for (let i = 0; i < 10; i++) {
      stressCalls.push(
        storeA.updateConfig((cur) => ({
          alignPrefs: { ...cur.alignPrefs, zSpread: i + 1 },
          palette: { swatches: [...cur.palette.swatches, `#00000${i}`] }
        }))
      );
      stressCalls.push(
        storeB.updateConfig((cur) => ({
          fxConsole: {
            pinnedIds: [...cur.fxConsole.pinnedIds, `fx:stress_${i}`],
            aliases: { ...cur.fxConsole.aliases, [`fx:stress_${i}`]: `s${i}` }
          }
        }))
      );
    }

    await Promise.all(stressCalls);

    const finalCfg = await storeA.readConfig();
    expect(finalCfg.alignPrefs.mode).toBe('target');
    expect(finalCfg.alignPrefs.key).toBe(true);
    expect(finalCfg.alignPrefs.zSpread).toBe(10);
    expect(finalCfg.palette.swatches).toHaveLength(10);
    expect(finalCfg.fxConsole.pinnedIds).toHaveLength(11);
    for (let i = 0; i < 10; i++) {
      expect(finalCfg.fxConsole.pinnedIds).toContain(`fx:stress_${i}`);
      expect(finalCfg.fxConsole.aliases[`fx:stress_${i}`]).toBe(`s${i}`);
    }

    // Zero .tmp or .lock leftovers in directory
    expect(fs.readdirSync(path.dirname(configPath))).toEqual(['config.json']);
  });

  it('normalizes optional keybinds (trimming, omitting empty/whitespace and non-objects, preserving legacy schema when absent, and surviving sibling updateConfig writes)', async () => {
    // 1. Legacy schema without keybinds does not inject a keybinds property
    expect('keybinds' in DEFAULT_SUITE_CONFIG).toBe(false);
    expect('keybinds' in normalizeConfig({})).toBe(false);
    expect('keybinds' in normalizeConfig({ keybinds: null })).toBe(false);
    expect('keybinds' in normalizeConfig({ keybinds: ['Ctrl+Space'] })).toBe(false);
    expect('keybinds' in normalizeConfig({ keybinds: 'Ctrl+Space' })).toBe(false);

    // 2. Empty / whitespace-only strings are discarded; keybinds is omitted when neither remains
    expect('keybinds' in normalizeConfig({ keybinds: { fxConsole: '   ', alignCenter: '' } })).toBe(false);
    expect('keybinds' in normalizeConfig({ keybinds: { fxConsole: 123, alignCenter: true } })).toBe(false);

    // 3. Partial keybinds trim values and omit empty sibling field
    const partial = normalizeConfig({
      keybinds: { fxConsole: '  Ctrl+Space  ', alignCenter: '   ' }
    });
    expect(partial.keybinds).toEqual({ fxConsole: 'Ctrl+Space' });
    expect('alignCenter' in partial.keybinds!).toBe(false);

    // 4. Persistence, sibling updateConfig preservation, and clean removal when cleared
    const { configPath } = createTempConfigPath();
    const store = createConfigStore({ configPath, fsImpl: fs });

    const withKeybinds = await store.updateConfig(() => ({
      keybinds: { fxConsole: ' Ctrl+Space ', alignCenter: ' Ctrl+Alt+C ' }
    }));
    expect(withKeybinds.keybinds).toEqual({
      fxConsole: 'Ctrl+Space',
      alignCenter: 'Ctrl+Alt+C'
    });

    const afterSibling = await store.updateConfig((cur) => ({
      alignPrefs: { ...cur.alignPrefs, mode: 'comp', key: true }
    }));
    expect(afterSibling.alignPrefs.mode).toBe('comp');
    expect(afterSibling.keybinds).toEqual({
      fxConsole: 'Ctrl+Space',
      alignCenter: 'Ctrl+Alt+C'
    });

    const afterClear = await store.updateConfig(() => ({
      keybinds: { fxConsole: '   ', alignCenter: '' }
    }));
    expect('keybinds' in afterClear).toBe(false);

    const rawOnDisk = JSON.parse(fs.readFileSync(configPath, 'utf8')) as Record<string, unknown>;
    expect('keybinds' in rawOnDisk).toBe(false);
  });

  it('normalizes and persists optional randomizerPrefs (modes, clamped spreadJitter/stops, deduplicated gradient presets) while preserving legacy schemas', async () => {
    expect('randomizerPrefs' in DEFAULT_SUITE_CONFIG).toBe(false);
    expect('randomizerPrefs' in normalizeConfig({})).toBe(false);

    const dirty = {
      randomizerPrefs: {
        activeMode: 'invalid',
        seed: 42.9,
        key: true,
        transform: {
          target: 'position',
          valueMode: 'offset',
          delta: 35,
          axisX: true,
          axisY: false,
          axisZ: true
        },
        effect: {
          enable1D: true,
          enable2D: false,
          enable3D: true,
          linkAxes: true,
          crossLayerMatch: true
        },
        gradient: {
          target: 'shape_layers',
          samplingMode: 'spread',
          spreadJitter: 9.5, // clamps to 0.5
          activeStops: [
            { pos: -0.5, hex: '#ABC' },
            { pos: 1.5, hex: '#112233' },
            { pos: 0.5, hex: 'not-hex' }
          ]
        },
        gradients: [
          {
            id: 'g1',
            name: 'Neon',
            stops: [
              { pos: 0, hex: '#00f' },
              { pos: 1, hex: '#f0f' }
            ]
          },
          {
            id: 'g1',
            name: 'Duplicate',
            stops: [
              { pos: 0, hex: '#000' },
              { pos: 1, hex: '#fff' }
            ]
          },
          {
            id: 'too-few',
            name: 'Invalid',
            stops: [{ pos: 0, hex: '#000' }]
          }
        ]
      }
    };

    const normalized = normalizeConfig(dirty);
    expect(normalized.randomizerPrefs).toEqual({
      seed: 42,
      key: true,
      transform: {
        target: 'position',
        valueMode: 'offset',
        delta: 35,
        axisX: true,
        axisY: false,
        axisZ: true
      },
      effect: {
        enable1D: true,
        enable2D: false,
        enable3D: true,
        linkAxes: true,
        crossLayerMatch: true
      },
      gradient: {
        target: 'shape_layers',
        samplingMode: 'spread',
        spreadJitter: 0.5,
        activeStops: [
          { pos: 0, hex: '#aabbcc' },
          { pos: 1, hex: '#112233' }
        ]
      },
      gradients: [
        {
          id: 'g1',
          name: 'Neon',
          stops: [
            { pos: 0, hex: '#0000ff' },
            { pos: 1, hex: '#ff00ff' }
          ]
        }
      ]
    });

    const { configPath } = createTempConfigPath();
    const store = createConfigStore({ configPath, fsImpl: fs });
    await store.updateConfig(() => ({
      randomizerPrefs: normalized.randomizerPrefs
    }));
    const sibling = await store.updateConfig((cur) => ({
      alignPrefs: { ...cur.alignPrefs, mode: 'comp' }
    }));
    expect(sibling.randomizerPrefs).toEqual(normalized.randomizerPrefs);
  });
});
