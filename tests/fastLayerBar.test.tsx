import fs from 'node:fs';
import path from 'node:path';
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FastLayerBar } from '../src/js/components/FastLayerBar';
import { CepMcpBridge, type WsLike } from '../src/js/lib/cepBridge';
import { createConfigStore } from '../src/js/lib/configStore';

class TestSocket implements WsLike {
  public readyState = 0;
  public sent: string[] = [];
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  public onclose: ((event: unknown) => void) | null = null;

  public send(data: string): void {
    this.sent.push(data);
  }

  public close(): void {
    this.readyState = 3;
    this.onclose?.({});
  }

  public open(): void {
    this.readyState = 1;
    this.onopen?.({});
  }
}

function makeIsolatedStore() {
  return createConfigStore({ fsImpl: null, storage: null });
}

afterEach(() => {
  cleanup();
});

describe('FastLayerBar & AE 2024-2026+ UI Compliance (jsdom)', () => {
  it('enforces #1d1d1d dark theme, fluid CSS units (zero px rules), auto-fit grid, and zero ScriptUI/modals across all UI components', () => {
    const cssPath = path.resolve(process.cwd(), 'src/js/styles.css');
    const componentPaths = [
      path.resolve(process.cwd(), 'src/js/App.tsx'),
      path.resolve(process.cwd(), 'src/js/components/FastLayerBar.tsx'),
      path.resolve(process.cwd(), 'src/js/components/KeybindSettingsSection.tsx'),
      path.resolve(process.cwd(), 'src/js/components/FxConsoleModal.tsx'),
      path.resolve(process.cwd(), 'src/js/components/CompToolsSection.tsx'),
      path.resolve(process.cwd(), 'src/js/components/LayerToolsSection.tsx'),
      path.resolve(process.cwd(), 'src/js/components/RandomizerSection.tsx'),
      path.resolve(process.cwd(), 'src/js/components/ToolboxSection.tsx')
    ];
    const css = fs.readFileSync(cssPath, 'utf8');

    expect(css).toContain('#1d1d1d');
    expect(css).toContain('color-scheme: dark');
    expect(css).toContain('::-webkit-scrollbar');
    expect(css).toContain('rem');
    expect(css).toContain('%');
    expect(css).toContain('fr');
    expect(css).toContain('clamp(');
    expect(css).toContain('auto-fit');
    // Zero fixed px rules in styles.css
    expect(css).not.toMatch(/\dpx\b/);

    for (const componentPath of componentPaths) {
      const componentSrc = fs.readFileSync(componentPath, 'utf8');
      expect(componentSrc).not.toMatch(/\dpx\b/);
      // Never use ScriptUI or blocking window.prompt/alert/confirm
      expect(componentSrc).not.toMatch(/Window\s*\(\s*['"]palette['"]/);
      expect(componentSrc).not.toMatch(/\bwindow\.(prompt|alert|confirm)\b/);
    }
  });

  it('renders 2-tier navigation (Utilities | Toolbox), FX trigger button, live MCP status dot, and collapsible body', () => {
    let socket!: TestSocket;
    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      wsFactory: () => {
        socket = new TestSocket();
        return socket;
      }
    });
    const onOpenFxConsole = vi.fn();

    const { container } = render(
      <FastLayerBar bridge={bridge} configStore={makeIsolatedStore()} onOpenFxConsole={onOpenFxConsole} />
    );

    // Live MCP status dot transitions
    const statusDot = screen.getByTestId('mcp-status-dot');
    expect(statusDot).toHaveAttribute('data-status', 'disconnected');

    act(() => {
      bridge.connect();
    });
    expect(statusDot).toHaveAttribute('data-status', 'connecting');

    act(() => {
      socket.open();
    });
    expect(statusDot).toHaveAttribute('data-status', 'connected');

    // Header FX button is removed; Keybind Settings button toggles KeybindSettingsSection -> Launch FX-Console
    expect(screen.queryByRole('button', { name: 'Open FX Console' })).toBeNull();
    const settingsBtn = screen.getByRole('button', { name: 'Keybind Settings' });
    expect(settingsBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(settingsBtn);
    expect(settingsBtn).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByTestId('keybind-settings-section')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Launch FX-Console' }));
    expect(onOpenFxConsole).toHaveBeenCalledTimes(1);

    // Clicking a workspace or sub-tab closes Keybind Settings
    fireEvent.click(screen.getByRole('tab', { name: 'Align' }));
    expect(screen.queryByTestId('keybind-settings-section')).toBeNull();
    expect(settingsBtn).toHaveAttribute('aria-expanded', 'false');

    // Workspace tabs: Utilities | Toolbox
    const workspaceList = screen.getByRole('tablist', { name: 'Workspaces' });
    expect(within(workspaceList).getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Utilities',
      'Toolbox'
    ]);

    // Utilities sub-tabs: Align | Comp | Layer | Random (title="Randomizer")
    const sectionList = screen.getByRole('tablist', { name: 'Section Tabs' });
    expect(within(sectionList).getAllByRole('tab').map((t) => t.textContent)).toEqual([
      'Align',
      'Comp',
      'Layer',
      'Random'
    ]);
    expect(screen.getByRole('tab', { name: 'Randomizer' })).toHaveAttribute('title', 'Randomizer');

    // 9-grid + Bottom anchor buttons with inline SVGs, title, aria-label
    const anchorPositions = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br', 'bottom'];
    for (const pos of anchorPositions) {
      const btn = container.querySelector(`button[data-anchor="${pos}"]`) as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      expect(btn?.getAttribute('title')).toBeTruthy();
      expect(btn?.getAttribute('aria-label')).toBeTruthy();
      expect(btn?.querySelector('svg.ae-icon')).not.toBeNull();
    }

    // Collapsible panel behavior
    const collapseBtn = screen.getByRole('button', { name: 'Collapse Fast Layer panel' });
    expect(collapseBtn).toHaveAttribute('aria-expanded', 'true');
    fireEvent.click(collapseBtn);
    expect(screen.queryByRole('tabpanel')).toBeNull();

    const expandBtn = screen.getByRole('button', { name: 'Expand Fast Layer panel' });
    expect(expandBtn).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(expandBtn);
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();

    // Switching to Toolbox renders strictly 5 sub-tabs (Curve, EXR, Staircase, Palette, Audio)
    fireEvent.click(screen.getByRole('tab', { name: 'Toolbox' }));
    const toolboxTabs = within(screen.getByRole('tablist', { name: 'Section Tabs' })).getAllByRole('tab');
    expect(toolboxTabs.map((t) => t.textContent)).toEqual([
      'Curve',
      'EXR',
      'Staircase',
      'Palette',
      'Audio'
    ]);
    // Curve is active by default when switching to Toolbox; clicking subsequent tabs switches cards
    expect(screen.getByTestId('toolbox-curve')).toBeInTheDocument();
    for (const [tabId, label] of [
      ['exr', 'EXR'],
      ['staircase', 'Staircase'],
      ['palette', 'Palette'],
      ['audio', 'Audio'],
      ['curve', 'Curve']
    ] as const) {
      fireEvent.click(screen.getByRole('tab', { name: label }));
      expect(screen.getByTestId(`toolbox-${tabId}`)).toBeInTheDocument();
    }

    // Switching back to Utilities -> Layer renders inline Batch Rename prefix input (no prompt)
    fireEvent.click(screen.getByRole('tab', { name: 'Utilities' }));
    fireEvent.click(screen.getByRole('tab', { name: 'Layer' }));
    expect(screen.getByLabelText('Batch rename prefix')).toBeInTheDocument();
  });

  it('dispatches Align v2 scripts, Target Layer dropdown, 3D Z column, persisted checkboxes, and CTI Stepper modifier precedence', async () => {
    const dispatchedScripts: string[] = [];
    let treeLayers = [
      { index: 1, name: 'Guide_Ref', type: 'ShapeLayer', inPoint: 0, outPoint: 10, enabled: true, parentIndex: null, dimensionsSeparated: false },
      { index: 2, name: 'Title_Text', type: 'TextLayer', inPoint: 0, outPoint: 10, enabled: true, parentIndex: null, dimensionsSeparated: false }
    ];

    const evalImpl = vi.fn((script: string, cb: (res: string) => void) => {
      dispatchedScripts.push(script);
      if (script.startsWith('fastLayer_getProjectTree')) {
        cb(
          JSON.stringify({
            ok: true,
            action: 'getProjectTree',
            durationMs: 3,
            data: {
              aeVersion: '25.2.0',
              bitDepth: 16,
              activeComp: 'Main_Comp',
              comps: [
                {
                  name: 'Main_Comp',
                  width: 1920,
                  height: 1080,
                  duration: 10,
                  frameRate: 24,
                  layers: treeLayers
                }
              ]
            },
            error: null
          })
        );
        return;
      }
      cb(
        JSON.stringify({
          ok: true,
          action: 'mockAction',
          durationMs: 7,
          data: {},
          error: null
        })
      );
    });

    const store = makeIsolatedStore();
    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: evalImpl
    });

    const { container, unmount } = render(<FastLayerBar bridge={bridge} configStore={store} />);

    // Default Anchor mode: 3D Z buttons disabled
    const anchorBtn = screen.getByRole('button', { name: 'Anchor' });
    const compBtn = screen.getByRole('button', { name: 'Comp' });
    const selectionBtn = screen.getByRole('button', { name: 'Selection' });
    const targetBtn = screen.getByRole('button', { name: 'Target' });

    expect(anchorBtn).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Align Z Front' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Align Z Mid' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Align Z Back' })).toBeDisabled();

    for (const mode of ['anchor', 'comp', 'selection', 'target']) {
      const btn = container.querySelector(`button[data-mode="${mode}"]`) as HTMLButtonElement | null;
      expect(btn).not.toBeNull();
      expect(btn?.getAttribute('title')).toBeTruthy();
      expect(btn?.querySelector('svg.ae-icon')).not.toBeNull();
    }

    // Anchor click passes { key: false, nullMode: false, forEachLayer: false }
    fireEvent.click(screen.getByRole('button', { name: 'Anchor Top Left' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain(
        'fastLayer_moveAnchorGrid("tl", {"key":false,"nullMode":false,"forEachLayer":false})'
      );
    });
    expect(screen.getByTestId('ae-timing-badge')).toHaveTextContent('7ms');

    // Toggle Key, Null, For Each Layer checkboxes & Z-Spread -> persisted in ConfigStore
    fireEvent.click(screen.getByLabelText('Key'));
    fireEvent.click(screen.getByLabelText('Null'));
    fireEvent.click(screen.getByLabelText('For Each Layer'));
    fireEvent.change(screen.getByLabelText('Z-Spread'), { target: { value: '25' } });

    // Switch to Target mode -> auto-loads Target Layer dropdown
    fireEvent.click(targetBtn);
    const targetSelect = await screen.findByLabelText('Target Layer');
    await waitFor(() => {
      expect(within(targetSelect).getByText('1. Guide_Ref')).toBeInTheDocument();
      expect(within(targetSelect).getByText('2. Title_Text')).toBeInTheDocument();
    });

    // Refresh button updates Target Layer options
    treeLayers = [
      ...treeLayers,
      { index: 3, name: 'Badge_Null', type: 'NullLayer', inPoint: 0, outPoint: 10, enabled: true, parentIndex: null, dimensionsSeparated: false }
    ];
    fireEvent.click(screen.getByRole('button', { name: 'Refresh Target Layers' }));
    await waitFor(() => {
      expect(within(targetSelect).getByText('3. Badge_Null')).toBeInTheDocument();
    });

    // Select Target Layer index 2 and dispatch Align + Align Z
    fireEvent.change(targetSelect, { target: { value: '2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Align to Target Middle Center' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain(
        'fastLayer_alignLayersGrid("target", "mc", {"key":true,"nullMode":true,"forEachLayer":true,"targetLayerIndex":2})'
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Align Z Front' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain(
        'fastLayer_alignLayersZ("target", "front", {"zSpread":25,"key":true,"nullMode":true,"forEachLayer":true,"targetLayerIndex":2})'
      );
    });

    // Switch to Comp & Selection modes
    fireEvent.click(compBtn);
    expect(compBtn).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Align to Comp Bottom' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain(
        'fastLayer_alignLayersGrid("comp", "bottom", {"key":true,"nullMode":true,"forEachLayer":true})'
      );
    });

    fireEvent.click(selectionBtn);
    fireEvent.click(screen.getByRole('button', { name: 'Align Z Back' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain(
        'fastLayer_alignLayersZ("selection", "back", {"zSpread":25,"key":true,"nullMode":true,"forEachLayer":true})'
      );
    });

    // Verify ConfigStore persisted all alignPrefs and hydrates on remount
    await waitFor(async () => {
      const saved = await store.readConfig();
      expect(saved.alignPrefs).toEqual({
        mode: 'selection',
        key: true,
        nullMode: true,
        forEachLayer: true,
        zSpread: 25
      });
    });

    unmount();
    render(<FastLayerBar bridge={bridge} configStore={store} />);
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Selection' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByLabelText('Key')).toBeChecked();
      expect(screen.getByLabelText('Null')).toBeChecked();
      expect(screen.getByLabelText('For Each Layer')).toBeChecked();
      expect(screen.getByLabelText('Z-Spread')).toHaveValue(25);
    });

    // CTI Stepper modifier precedence: Meta > Shift > Alt > Ctrl > default
    const backBtn = screen.getByRole('button', { name: 'Step CTI Backward' });
    const fwdBtn = screen.getByRole('button', { name: 'Step CTI Forward' });

    const ctiCases: Array<{
      btn: HTMLElement;
      init?: MouseEventInit;
      expected: string;
    }> = [
      { btn: backBtn, expected: 'fastLayer_stepCti(-1, "frame")' },
      { btn: fwdBtn, init: { ctrlKey: true }, expected: 'fastLayer_stepCti(1, "ten_frames")' },
      { btn: backBtn, init: { altKey: true, ctrlKey: true }, expected: 'fastLayer_stepCti(-1, "second")' },
      { btn: fwdBtn, init: { shiftKey: true, altKey: true, ctrlKey: true }, expected: 'fastLayer_jumpCti("next_in")' },
      { btn: backBtn, init: { shiftKey: true }, expected: 'fastLayer_jumpCti("prev_in")' },
      { btn: backBtn, init: { metaKey: true, shiftKey: true, altKey: true, ctrlKey: true }, expected: 'fastLayer_jumpCti("comp_start")' },
      { btn: fwdBtn, init: { metaKey: true }, expected: 'fastLayer_jumpCti("comp_end")' }
    ];

    for (const c of ctiCases) {
      fireEvent.click(c.btn, c.init);
      await waitFor(() => {
        expect(dispatchedScripts).toContain(c.expected);
      });
    }

    // Help (?) toggle
    expect(screen.queryByTestId('cti-help-text')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'CTI Stepper Help' }));
    expect(screen.getByTestId('cti-help-text')).toBeInTheDocument();
  });

  it('dispatches Comp tab actions (Smart Pre-Comp, Safe Guide, Crop ROI, Crop Sel, Invert Order) and Layer tab actions without Center Null + Parent button', async () => {
    const dispatchedScripts: string[] = [];
    const evalImpl = vi.fn((script: string, cb: (res: string) => void) => {
      dispatchedScripts.push(script);
      if (script.startsWith('fastLayer_getProjectTree')) {
        cb(
          JSON.stringify({
            ok: true,
            action: 'getProjectTree',
            durationMs: 4,
            data: { aeVersion: '25.2.0', bitDepth: 16, activeComp: 'Main_Comp', comps: [] },
            error: null
          })
        );
        return;
      }
      cb(
        JSON.stringify({
          ok: true,
          action: 'mockAction',
          durationMs: 6,
          data: {},
          error: null
        })
      );
    });

    let socket!: TestSocket;
    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      wsFactory: () => {
        socket = new TestSocket();
        return socket;
      },
      evalScriptImpl: evalImpl
    });
    bridge.connect();
    socket.open();

    const promptSpy = vi.spyOn(window, 'prompt');
    render(<FastLayerBar bridge={bridge} configStore={makeIsolatedStore()} />);

    // 1. Comp tab
    fireEvent.click(screen.getByRole('tab', { name: 'Comp' }));
    const nameInput = screen.getByLabelText('Pre-Comp name');
    const handleInput = screen.getByLabelText('Handle frames');

    fireEvent.click(screen.getByRole('button', { name: 'Smart Pre-Comp' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain('fastLayer_smartTrimmedPrecomp({"handleFrames":0})');
    });

    const trickyName = 'Hero "Cut" \\ \'v1\'';
    fireEvent.change(nameInput, { target: { value: `  ${trickyName}  ` } });
    fireEvent.change(handleInput, { target: { value: '12' } });
    fireEvent.click(screen.getByRole('button', { name: 'Smart Pre-Comp' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain(
        `fastLayer_smartTrimmedPrecomp(${JSON.stringify({ handleFrames: 12, name: trickyName })})`
      );
    });

    const compButtons: Array<{ label: string; expectedScript: string }> = [
      { label: 'Safe Guide', expectedScript: 'fastLayer_createCompSizedLayer("guide")' },
      { label: 'Crop ROI', expectedScript: 'fastLayer_cropCompToBounds("roi", 0)' },
      { label: 'Crop Sel', expectedScript: 'fastLayer_cropCompToBounds("selection", 0)' },
      { label: 'Invert Order', expectedScript: 'fastLayer_invertLayerOrder()' }
    ];
    for (const item of compButtons) {
      const btn = screen.getByRole('button', { name: item.label });
      expect(btn.getAttribute('title')).toBeTruthy();
      expect(btn.querySelector('svg.ae-icon')).not.toBeNull();
      fireEvent.click(btn);
      await waitFor(() => {
        expect(dispatchedScripts).toContain(item.expectedScript);
      });
    }

    // 2. Layer tab (renamed from Actions; Center Null + Parent UI button removed)
    fireEvent.click(screen.getByRole('tab', { name: 'Layer' }));
    expect(screen.queryByRole('button', { name: 'Center Null + Parent' })).toBeNull();

    const layerButtons: Array<{ label: string; expectedScript: string }> = [
      { label: 'Adj Layer', expectedScript: 'fastLayer_createCompSizedLayer("adjustment")' },
      { label: 'BG Solid', expectedScript: 'fastLayer_createCompSizedLayer("bg_solid")' },
      { label: 'Comp Null', expectedScript: 'fastLayer_createCompSizedLayer("null")' },
      { label: 'BG Shape', expectedScript: 'fastLayer_createCompSizedLayer("bg_shape")' },
      { label: 'Trim Work Area', expectedScript: 'fastLayer_trimLayersToWorkArea()' }
    ];
    for (const item of layerButtons) {
      const btn = screen.getByRole('button', { name: item.label });
      expect(btn.getAttribute('title')).toBeTruthy();
      expect(btn.querySelector('svg.ae-icon')).not.toBeNull();
      fireEvent.click(btn);
      await waitFor(() => {
        expect(dispatchedScripts).toContain(item.expectedScript);
      });
    }

    // Inline Batch Rename validation
    const prefixInput = screen.getByLabelText('Batch rename prefix');
    fireEvent.change(prefixInput, { target: { value: '   ' } });
    const countBefore = dispatchedScripts.length;
    fireEvent.click(screen.getByRole('button', { name: 'Batch Rename' }));
    expect(dispatchedScripts.length).toBe(countBefore);
    expect(screen.getByTestId('ae-feedback')).toHaveTextContent('Enter a non-empty rename prefix');

    fireEvent.change(prefixInput, { target: { value: '  ShotPlate  ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Batch Rename' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain('fastLayer_batchRenameLayers("ShotPlate")');
    });

    // Sync Status
    socket.sent.length = 0;
    fireEvent.click(screen.getByRole('button', { name: 'Sync Status' }));
    await waitFor(() => {
      expect(dispatchedScripts).toContain('fastLayer_getProjectTree()');
    });
    expect(socket.sent.some((raw) => raw.includes('"type":"status"'))).toBe(true);

    expect(promptSpy).not.toHaveBeenCalled();
    promptSpy.mockRestore();
  });

  it('KeybindSettingsSection expands collapsed panel, protects early edits with dirtyKeybindsRef, persists keybinds, and renders binding notes', async () => {
    const store = makeIsolatedStore();
    let resolveRead!: (cfg: Awaited<ReturnType<typeof store.readConfig>>) => void;
    const deferredRead = new Promise<Awaited<ReturnType<typeof store.readConfig>>>((resolve) => {
      resolveRead = resolve;
    });
    const origReadConfig = store.readConfig.bind(store);
    const onOpenFxConsole = vi.fn();

    const bridge = new CepMcpBridge({ autoSyncOnConnect: false });
    const { unmount } = render(
      <FastLayerBar bridge={bridge} configStore={store} onOpenFxConsole={onOpenFxConsole} />
    );

    // Wait for FastLayerBar's initial readConfig() to settle, then defer KeybindSettingsSection's readConfig()
    await act(async () => {
      await Promise.resolve();
    });
    const readSpy = vi.spyOn(store, 'readConfig').mockImplementationOnce(() => deferredRead);

    // Collapse panel first, then click Keybind Settings -> automatically expands panel & opens settings
    fireEvent.click(screen.getByRole('button', { name: 'Collapse Fast Layer panel' }));
    expect(screen.queryByRole('tabpanel')).toBeNull();

    const settingsBtn = screen.getByRole('button', { name: 'Keybind Settings' });
    fireEvent.click(settingsBtn);
    expect(screen.getByRole('tabpanel')).toBeInTheDocument();
    expect(screen.getByTestId('keybind-settings-section')).toBeInTheDocument();

    const fxInput = screen.getByLabelText('FX-Console keybind');
    const alignInput = screen.getByLabelText('Align Center keybind');
    expect(fxInput).toHaveAttribute('placeholder', 'Ctrl+Space');
    expect(alignInput).toHaveAttribute('placeholder', 'Ctrl+Alt+C');

    // Edit fxConsole before initial readConfig() resolves -> dirtyKeybindsRef prevents hydration overwrite
    fireEvent.change(fxInput, { target: { value: 'Ctrl+Shift+Space' } });
    await act(async () => {
      resolveRead({
        schemaVersion: 1,
        alignPrefs: { mode: 'anchor', key: false, nullMode: false, forEachLayer: false, zSpread: 0 },
        fxConsole: { pinnedIds: [], aliases: {} },
        palette: { swatches: [] },
        customCurves: [],
        keybinds: { fxConsole: 'OldBind', alignCenter: 'Ctrl+Alt+C' }
      });
      await Promise.resolve();
    });

    expect(fxInput).toHaveValue('Ctrl+Shift+Space');
    expect(alignInput).toHaveValue('Ctrl+Alt+C');

    readSpy.mockImplementation(origReadConfig);
    fireEvent.change(alignInput, { target: { value: 'Ctrl+Alt+X' } });

    await waitFor(async () => {
      const saved = await store.readConfig();
      expect(saved.keybinds).toEqual({
        fxConsole: 'Ctrl+Shift+Space',
        alignCenter: 'Ctrl+Alt+X'
      });
    });

    // Notes document .jsx scripts, registerKeyEventsInterest(), and P3 AEGP .aex
    const section = screen.getByTestId('keybind-settings-section');
    expect(section).toHaveTextContent('dist/cep/scripts/AE_Suite_FX_Console.jsx');
    expect(section).toHaveTextContent('dist/cep/scripts/AE_Suite_Align_Center.jsx');
    expect(section).toHaveTextContent('registerKeyEventsInterest()');
    expect(section).toHaveTextContent('P3 C++ AEGP .aex');

    fireEvent.click(screen.getByRole('button', { name: 'Launch FX-Console' }));
    expect(onOpenFxConsole).toHaveBeenCalledTimes(1);

    // Switching workspace tab closes Keybind Settings
    fireEvent.click(screen.getByRole('tab', { name: 'Toolbox' }));
    expect(screen.queryByTestId('keybind-settings-section')).toBeNull();
    expect(screen.getByTestId('toolbox-curve')).toBeInTheDocument();

    // Remounting hydrates persisted keybinds
    readSpy.mockRestore();
    unmount();
    render(<FastLayerBar bridge={bridge} configStore={store} onOpenFxConsole={onOpenFxConsole} />);
    fireEvent.click(screen.getByRole('button', { name: 'Keybind Settings' }));
    await waitFor(() => {
      expect(screen.getByLabelText('FX-Console keybind')).toHaveValue('Ctrl+Shift+Space');
      expect(screen.getByLabelText('Align Center keybind')).toHaveValue('Ctrl+Alt+X');
    });

    // Clearing both inputs omits keybinds from saved config cleanly
    fireEvent.change(screen.getByLabelText('FX-Console keybind'), { target: { value: '   ' } });
    fireEvent.change(screen.getByLabelText('Align Center keybind'), { target: { value: '' } });
    await waitFor(async () => {
      const saved = await store.readConfig();
      expect(saved.keybinds).toBeUndefined();
    });
  });

  it('RandomizerSection dispatches Mode A/B/C scripts, handles gradient stops/presets/palette, surfaces counts/warnings, and persists randomizerPrefs', async () => {
    const dispatchedScripts: string[] = [];
    const store = makeIsolatedStore();
    await store.updateConfig(() => ({
      palette: { swatches: ['#112233', '#445566', '#778899'] }
    }));

    const evalImpl = vi.fn((script: string, cb: (res: string) => void) => {
      dispatchedScripts.push(script);
      cb(
        JSON.stringify({
          ok: true,
          action: script.split('(')[0],
          durationMs: 9,
          data: {
            mode: script.includes('Effects')
              ? 'effect'
              : script.includes('Gradient')
                ? 'gradient'
                : 'transform',
            applied: 3,
            skipped: 1,
            warnings: ['Skipped locked layer: BG_Lock'],
            seed: 777
          },
          error: null
        })
      );
    });

    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: evalImpl
    });

    const { unmount } = render(<FastLayerBar bridge={bridge} configStore={store} />);

    // Open Utilities -> Random (Randomizer)
    fireEvent.click(screen.getByRole('tab', { name: 'Randomizer' }));
    expect(screen.getByTestId('randomizer-section')).toBeInTheDocument();

    // Shared Seed + Key controls
    fireEvent.change(screen.getByLabelText('Randomizer seed'), { target: { value: '777' } });
    fireEvent.click(screen.getByLabelText('Randomizer Keyframes'));

    // Mode A (Transform): validate Min > Max inline warning + Swap, then dispatch
    fireEvent.change(screen.getByLabelText('Transform target'), { target: { value: 'position' } });
    fireEvent.change(screen.getByLabelText('Transform Min'), { target: { value: '200' } });
    fireEvent.change(screen.getByLabelText('Transform Max'), { target: { value: '50' } });
    expect(screen.getByText(/Min > Max/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Swap' }));
    expect(screen.getByLabelText('Transform Min')).toHaveValue(50);
    expect(screen.getByLabelText('Transform Max')).toHaveValue(200);

    fireEvent.click(screen.getByLabelText('Transform Axis Z'));
    fireEvent.click(screen.getByRole('button', { name: 'Randomize Transform' }));

    await waitFor(() => {
      const call = dispatchedScripts.find((s) => s.startsWith('randomizer_applyTransform('));
      expect(call).toBeTruthy();
      const parsed = JSON.parse(call!.slice('randomizer_applyTransform('.length, -1));
      expect(parsed).toMatchObject({
        target: 'position',
        valueMode: 'set',
        min: 50,
        max: 200,
        key: true,
        seed: 777,
        axes: {
          x: { enabled: true },
          y: { enabled: true },
          z: { enabled: true }
        }
      });
    });

    expect(screen.getByTestId('ae-feedback')).toHaveTextContent('Applied 3, Skipped 1');
    expect(screen.getByTestId('randomizer-summary')).toHaveTextContent('Applied: 3');
    expect(screen.getByTestId('randomizer-summary')).toHaveTextContent('Skipped locked layer: BG_Lock');

    // Mode B (Effects): 1D/2D/3D filters + Link Axes + Cross-Layer + Offset X/Y/Z delta override
    fireEvent.click(screen.getByRole('button', { name: 'Randomizer Effects' }));
    fireEvent.click(screen.getByLabelText('Enable 2D properties')); // off
    fireEvent.click(screen.getByLabelText('Link Axes'));
    fireEvent.click(screen.getByLabelText('Effect Cross-Layer Match'));
    fireEvent.change(screen.getByLabelText('Effect value mode'), { target: { value: 'offset' } });
    fireEvent.click(screen.getByLabelText('Effect Axis Overrides'));
    fireEvent.change(screen.getByLabelText('Effect X Delta'), { target: { value: '18' } });
    fireEvent.click(screen.getByRole('button', { name: 'Randomize Effects' }));

    await waitFor(() => {
      const call = dispatchedScripts.find((s) => s.startsWith('randomizer_applyEffects('));
      expect(call).toBeTruthy();
      const parsed = JSON.parse(call!.slice('randomizer_applyEffects('.length, -1));
      expect(parsed).toMatchObject({
        valueMode: 'offset',
        enable1D: true,
        enable2D: false,
        enable3D: true,
        linkAxes: true,
        crossLayerMatch: true,
        key: true,
        seed: 777,
        axisOverrides: {
          useOverrides: true,
          x: { delta: 18 }
        }
      });
    });

    // Mode C (Gradient): Palette load, Add/Remove stop, Save preset, Dispatch
    fireEvent.click(screen.getByRole('button', { name: 'Randomizer Gradient' }));
    expect(screen.getByTestId('gradient-preview-bar').style.background).toContain('linear-gradient');

    fireEvent.click(screen.getByRole('button', { name: 'Load gradient from palette' }));
    expect(screen.getByLabelText('Stop 3 hex')).toHaveValue('#778899');

    // Empty preset name triggers inline warning without throwing
    fireEvent.click(screen.getByRole('button', { name: 'Save gradient preset' }));
    expect(screen.getByTestId('ae-feedback')).toHaveTextContent('Enter a gradient preset name');

    fireEvent.change(screen.getByLabelText('New gradient preset name'), {
      target: { value: 'Brand Tri' }
    });
    fireEvent.click(screen.getByRole('button', { name: 'Save gradient preset' }));

    fireEvent.change(screen.getByLabelText('Gradient sampling mode'), {
      target: { value: 'spread' }
    });
    fireEvent.change(screen.getByLabelText('Spread jitter'), { target: { value: '0.25' } });
    fireEvent.click(screen.getByRole('button', { name: 'Randomize Gradient' }));

    await waitFor(() => {
      const call = dispatchedScripts.find((s) => s.startsWith('randomizer_applyGradient('));
      expect(call).toBeTruthy();
      const parsed = JSON.parse(call!.slice('randomizer_applyGradient('.length, -1));
      expect(parsed.samplingMode).toBe('spread');
      expect(parsed.spreadJitter).toBe(0.25);
      expect(parsed.stops).toHaveLength(3);
      expect(parsed.key).toBe(true);
    });

    // Persistence & hydration across unmount/remount
    await waitFor(async () => {
      const saved = await store.readConfig();
      expect(saved.randomizerPrefs?.activeMode).toBe('gradient');
      expect(saved.randomizerPrefs?.seed).toBe(777);
      expect(saved.randomizerPrefs?.key).toBe(true);
      expect(saved.randomizerPrefs?.gradients?.some((g) => g.name === 'Brand Tri')).toBe(true);
    });

    unmount();
    render(<FastLayerBar bridge={bridge} configStore={store} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Randomizer' }));
    await waitFor(() => {
      expect(screen.getByTestId('randomizer-gradient-panel')).toBeInTheDocument();
      expect(screen.getByLabelText('Randomizer seed')).toHaveValue(777);
      expect(screen.getByLabelText('Randomizer Keyframes')).toBeChecked();
    });
  });
});
