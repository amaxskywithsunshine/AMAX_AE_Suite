import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_WIN32_HELPER_TIMEOUT_MS,
  FX_CONSOLE_WINDOW_TITLE,
  Win32FxWindowController,
  createWin32FxWindowController,
  getSharedWin32FxWindowController,
  resolveWin32HelperPath,
  type Win32ExecFileFn
} from '../src/js/lib/win32FxWindow.js';

const originalWindow = (globalThis as { window?: unknown }).window;

afterEach(() => {
  if (originalWindow === undefined) {
    delete (globalThis as { window?: unknown }).window;
  } else {
    (globalThis as { window?: unknown }).window = originalWindow;
  }
});

describe('win32FxWindow & Win32 Helper', () => {
  it('exports FX_CONSOLE_WINDOW_TITLE and resolves helper path from CEP extension path or dist fallback', () => {
    expect(FX_CONSOLE_WINDOW_TITLE).toBe('FX-Console');
    expect(DEFAULT_WIN32_HELPER_TIMEOUT_MS).toBe(1500);

    expect(resolveWin32HelperPath('C:\\Custom\\AeFxConsoleHelper.exe')).toBe(
      'C:\\Custom\\AeFxConsoleHelper.exe'
    );

    (globalThis as { window?: unknown }).window = {
      __adobe_cep__: {
        getSystemPath: (kind: string) => (kind === 'extension' ? 'C:\\CEP\\extensions\\ae-suite' : '')
      }
    };
    const cepResolved = resolveWin32HelperPath();
    expect(cepResolved.replace(/\\/g, '/')).toBe(
      'C:/CEP/extensions/ae-suite/bin/AeFxConsoleHelper.exe'
    );

    delete (globalThis as { window?: unknown }).window;
    const fallbackResolved = resolveWin32HelperPath();
    expect(fallbackResolved.replace(/\\/g, '/')).toMatch(/\/dist\/cep\/bin\/AeFxConsoleHelper\.exe$/);
  });

  it('checks availability strictly via platform, helper existence, and Node APIs', () => {
    const helperPath = 'C:\\fake\\AeFxConsoleHelper.exe';
    const noopExec: Win32ExecFileFn = (_f, _a, _o, cb) => cb(null, '{}', '');

    const availableCtrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: { existsSync: (p) => p === helperPath },
      execFileImpl: noopExec
    });
    expect(availableCtrl.isAvailable()).toBe(true);

    expect(
      createWin32FxWindowController({
        platform: 'darwin',
        helperPath,
        fsImpl: { existsSync: () => true },
        execFileImpl: noopExec
      }).isAvailable()
    ).toBe(false);

    expect(
      createWin32FxWindowController({
        platform: 'win32',
        helperPath,
        fsImpl: { existsSync: () => false },
        execFileImpl: noopExec
      }).isAvailable()
    ).toBe(false);

    expect(
      createWin32FxWindowController({
        platform: 'win32',
        helperPath,
        fsImpl: null,
        execFileImpl: noopExec
      }).isAvailable()
    ).toBe(false);

    expect(
      createWin32FxWindowController({
        platform: 'win32',
        helperPath,
        fsImpl: { existsSync: () => true },
        execFileImpl: null
      }).isAvailable()
    ).toBe(false);

    expect(getSharedWin32FxWindowController()).toBeInstanceOf(Win32FxWindowController);
  });

  it('invokes showAtCursor, hide, makeFrameless, and getStatus with timeout 1500ms and windowsHide: true', async () => {
    const helperPath = 'C:\\CEP\\bin\\AeFxConsoleHelper.exe';
    const calls: Array<{ file: string; args: string[]; timeout?: number; windowsHide?: boolean }> = [];

    const mockExec: Win32ExecFileFn = (file, args, opts, cb) => {
      calls.push({
        file,
        args,
        timeout: opts.timeout,
        windowsHide: opts.windowsHide
      });

      const cmd = args[0];
      if (cmd === 'show') {
        cb(
          null,
          JSON.stringify({
            ok: true,
            action: 'show',
            hwnd: '0x1234',
            x: 100,
            y: 200,
            width: 440,
            height: 360,
            visible: true
          }),
          ''
        );
      } else if (cmd === 'hide') {
        cb(null, JSON.stringify({ ok: true, action: 'hide', hwnd: '0x1234', visible: false }), '');
      } else if (cmd === 'frameless') {
        cb(null, JSON.stringify({ ok: true, action: 'frameless', hwnd: '0x1234' }), '');
      } else {
        cb(
          null,
          JSON.stringify({
            ok: true,
            action: 'status',
            found: true,
            visible: true,
            hwnd: '0x1234'
          }),
          ''
        );
      }
    };

    const ctrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: { existsSync: () => true },
      execFileImpl: mockExec
    });

    const showRes = await ctrl.showAtCursor({
      width: 440,
      height: 360,
      offsetX: 12,
      offsetY: -8
    });
    expect(showRes).toEqual({
      ok: true,
      action: 'show',
      hwnd: '0x1234',
      x: 100,
      y: 200,
      width: 440,
      height: 360,
      visible: true
    });

    const hideRes = await ctrl.hide();
    expect(hideRes).toEqual({ ok: true, action: 'hide', hwnd: '0x1234', visible: false });

    const framelessRes = await ctrl.makeFrameless();
    expect(framelessRes).toEqual({ ok: true, action: 'frameless', hwnd: '0x1234' });

    const statusRes = await ctrl.getStatus();
    expect(statusRes).toEqual({
      ok: true,
      action: 'status',
      found: true,
      visible: true,
      hwnd: '0x1234'
    });

    expect(calls).toEqual([
      {
        file: helperPath,
        args: [
          'show',
          '--title',
          'FX-Console',
          '--width',
          '440',
          '--height',
          '360',
          '--offset-x',
          '12',
          '--offset-y',
          '-8'
        ],
        timeout: 1500,
        windowsHide: true
      },
      {
        file: helperPath,
        args: ['hide', '--title', 'FX-Console'],
        timeout: 1500,
        windowsHide: true
      },
      {
        file: helperPath,
        args: ['frameless', '--title', 'FX-Console'],
        timeout: 1500,
        windowsHide: true
      },
      {
        file: helperPath,
        args: ['status', '--title', 'FX-Console'],
        timeout: 1500,
        windowsHide: true
      }
    ]);
  });

  it('resolves gracefully without throwing on non-win32, missing exe, spawn errors, non-zero exits, and invalid JSON', async () => {
    const helperPath = 'C:\\CEP\\bin\\AeFxConsoleHelper.exe';

    // 1. Non-Windows
    const macCtrl = createWin32FxWindowController({
      platform: 'darwin',
      helperPath,
      fsImpl: { existsSync: () => true },
      execFileImpl: (_f, _a, _o, cb) => cb(null, '{}', '')
    });
    expect(await macCtrl.showAtCursor()).toMatchObject({ ok: false, action: 'show', fallback: true });
    expect(await macCtrl.hide()).toMatchObject({ ok: false, action: 'hide', fallback: true });

    // 2. Missing exe
    const missingExeCtrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: { existsSync: () => false },
      execFileImpl: (_f, _a, _o, cb) => cb(null, '{}', '')
    });
    const missingRes = await missingExeCtrl.getStatus();
    expect(missingRes.ok).toBe(false);
    expect(missingRes.fallback).toBe(true);
    expect(missingRes.error).toContain('not found');

    // 3. Missing Node APIs
    const noNodeCtrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: null,
      execFileImpl: null
    });
    expect(await noNodeCtrl.makeFrameless()).toMatchObject({
      ok: false,
      action: 'frameless',
      fallback: true
    });

    // 4. Spawn / callback error without JSON
    const spawnErrCtrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: { existsSync: () => true },
      execFileImpl: (_f, _a, _o, cb) => cb(new Error('ENOENT spawn failed'), '', '')
    });
    const spawnErrRes = await spawnErrCtrl.showAtCursor();
    expect(spawnErrRes).toEqual({
      ok: false,
      action: 'show',
      fallback: true,
      error: 'ENOENT spawn failed'
    });

    // 5. Synchronous throw inside execFile
    const syncThrowCtrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: { existsSync: () => true },
      execFileImpl: () => {
        throw new Error('Sync execFile failure');
      }
    });
    expect(await syncThrowCtrl.hide()).toEqual({
      ok: false,
      action: 'hide',
      fallback: true,
      error: 'Sync execFile failure'
    });

    // 6. Non-zero exit with structured JSON error from helper
    const jsonErrCtrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: { existsSync: () => true },
      execFileImpl: (_f, _a, _o, cb) =>
        cb(
          Object.assign(new Error('Command failed'), { code: 1 }),
          '{"ok":false,"action":"show","error":"Window not found"}',
          ''
        )
    });
    expect(await jsonErrCtrl.showAtCursor()).toEqual({
      ok: false,
      action: 'show',
      fallback: true,
      error: 'Window not found'
    });

    // 7. Invalid JSON stdout
    const badJsonCtrl = createWin32FxWindowController({
      platform: 'win32',
      helperPath,
      fsImpl: { existsSync: () => true },
      execFileImpl: (_f, _a, _o, cb) => cb(null, 'not-json-output', '')
    });
    expect(await badJsonCtrl.getStatus()).toEqual({
      ok: false,
      action: 'status',
      fallback: true,
      error: 'Win32 helper returned invalid JSON output'
    });
  });

  it('resolves Node builtins via window.cep_node.require and avoids static/dynamic node:* imports', async () => {
    const src = fs.readFileSync(
      path.resolve(process.cwd(), 'src/js/lib/win32FxWindow.ts'),
      'utf8'
    );
    const codeOnly = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(codeOnly).not.toMatch(/import\s*\(\s*['"]node:/);
    expect(codeOnly).not.toMatch(/from\s+['"]node:/);

    const execMock = vi.fn<Win32ExecFileFn>((_f, _a, _o, cb) => {
      cb(null, '{"ok":true,"action":"status","found":false,"visible":false,"hwnd":null}', '');
    });

    (globalThis as { window?: unknown }).window = {
      __adobe_cep__: {
        getSystemPath: () => 'C:\\CEP\\ext'
      },
      cep_node: {
        require: (id: string) => {
          if (id === 'fs') return { existsSync: () => true };
          if (id === 'child_process') return { execFile: execMock };
          if (id === 'path') return path.win32;
          return null;
        }
      }
    };

    const ctrl = createWin32FxWindowController({ platform: 'win32' });
    expect(ctrl.isAvailable()).toBe(true);
    const status = await ctrl.getStatus();
    expect(status).toEqual({
      ok: true,
      action: 'status',
      found: false,
      visible: false,
      hwnd: null
    });
    expect(execMock).toHaveBeenCalledTimes(1);
    expect(execMock.mock.calls[0]?.[0]).toBe('C:\\CEP\\ext\\bin\\AeFxConsoleHelper.exe');
  });

  it('validates build-win32.mjs skip logic, HTML title, Modeless manifest, and compiles/runs AeFxConsoleHelper.exe on Windows', async () => {
    const { buildWin32Helper, findCscCompiler } = await import('../scripts/build-win32.mjs');

    expect(findCscCompiler({ platform: 'darwin' })).toBeNull();
    expect(
      findCscCompiler({
        platform: 'win32',
        existsSync: () => false
      })
    ).toBeNull();

    const logs: string[] = [];
    const skippedResult = buildWin32Helper({
      platform: 'linux',
      logger: { log: (msg: string) => logs.push(msg) }
    });
    expect(skippedResult.compiled).toBe(false);
    expect(skippedResult.skipped).toBe(true);
    expect(logs[0]).toContain('Skipping Win32 helper compilation');

    // Verify public/fx-console.html & public/CSXS/manifest.xml contracts
    const fxHtml = fs.readFileSync(path.resolve(process.cwd(), 'public/fx-console.html'), 'utf8');
    expect(fxHtml).toContain('<title>FX-Console</title>');
    expect(fxHtml).toContain('<div id="root" data-view="fx-console"></div>');
    expect(fxHtml).toContain('./assets/main.js');

    const manifestXml = fs.readFileSync(
      path.resolve(process.cwd(), 'public/CSXS/manifest.xml'),
      'utf8'
    );
    expect(manifestXml).toContain('com.ae.productivity.suite.fxconsole');
    expect(manifestXml).toContain('<Type>Modeless</Type>');
    expect(manifestXml).not.toContain('<Type>Custom</Type>');

    if (process.platform === 'win32' && findCscCompiler({ platform: 'win32' })) {
      execFileSync(process.execPath, [path.resolve(process.cwd(), 'scripts/build-win32.mjs')], {
        cwd: process.cwd(),
        stdio: 'pipe'
      });

      const exePath = path.resolve(process.cwd(), 'dist/cep/bin/AeFxConsoleHelper.exe');
      expect(fs.existsSync(exePath)).toBe(true);

      const ctrl = createWin32FxWindowController({
        platform: 'win32',
        helperPath: exePath,
        fsImpl: fs,
        execFileImpl: execFile as unknown as Win32ExecFileFn
      });
      expect(ctrl.isAvailable()).toBe(true);

      const status = await ctrl.getStatus('__NonExistent_AE_Test_Window__');
      expect(status).toEqual({
        ok: true,
        action: 'status',
        found: false,
        visible: false,
        hwnd: null
      });

      const showMissing = await ctrl.showAtCursor({ title: '__NonExistent_AE_Test_Window__' });
      expect(showMissing).toEqual({
        ok: false,
        action: 'show',
        fallback: true,
        error: 'Window not found'
      });
    }
  });
});
