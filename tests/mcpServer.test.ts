import { EventEmitter } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WebSocket from 'ws';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  createAeMcpServer,
  DEFAULT_TOOL_TIMEOUTS_MS,
  installProcessShutdownHandlers,
  isAllowedWebSocketOrigin,
  type AeMcpServerController,
  type AeStatusPayload,
  type CaptureFramePayload,
  type ConsoleEntry,
  type EvalJsxPayload,
  type ExpressionScanPayload,
  type LayerInspectPayload,
  type ProblemEntry,
  type ProjectTreePayload,
  type SelectLayersPayload
} from '../src/mcp/mcpServer.js';

interface TestHarness {
  controller: AeMcpServerController;
  wsUrl: string;
  mcpClient: Client;
}

const activeHarnesses: TestHarness[] = [];
const openSockets = new Set<WebSocket>();

async function setupServer(options?: {
  rpcTimeoutMs?: number;
  toolTimeoutsMs?: Record<string, number>;
  maxConsoleEntries?: number;
  maxProblemEntries?: number;
}): Promise<TestHarness> {
  const controller = createAeMcpServer({
    wsPort: 0,
    wsHost: '127.0.0.1',
    rpcTimeoutMs: options?.rpcTimeoutMs ?? 150,
    toolTimeoutsMs: options?.toolTimeoutsMs,
    maxConsoleEntries: options?.maxConsoleEntries,
    maxProblemEntries: options?.maxProblemEntries
  });

  const { wsPort, wsHost } = await controller.start();
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  const mcpClient = new Client(
    { name: 'ae-mcp-test-client', version: '1.0.0' },
    { capabilities: {} }
  );

  await Promise.all([
    controller.mcp.connect(serverTransport),
    mcpClient.connect(clientTransport)
  ]);

  const harness: TestHarness = {
    controller,
    wsUrl: `ws://${wsHost}:${wsPort}`,
    mcpClient
  };
  activeHarnesses.push(harness);
  return harness;
}

function connectWsClient(url: string, origin?: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, origin !== undefined ? { headers: { Origin: origin } } : undefined);
    openSockets.add(ws);
    ws.once('open', () => resolve(ws));
    ws.once('unexpected-response', (_req, res) => {
      openSockets.delete(ws);
      try {
        ws.terminate();
      } catch {
        // ignore
      }
      reject(new Error(`HTTP ${res.statusCode ?? 0}: ${res.statusMessage ?? 'Rejected'}`));
    });
    ws.once('error', (err) => reject(err));
  });
}

function closeWsClient(ws: WebSocket): Promise<void> {
  if (ws.readyState === WebSocket.CLOSED) {
    return Promise.resolve();
  }
  return new Promise((resolve) => {
    ws.once('close', () => resolve());
    ws.close();
  });
}

async function waitForCondition(
  predicate: () => boolean,
  timeoutMs = 1500,
  intervalMs = 15
): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
}

async function readJsonResource<T>(client: Client, uri: string): Promise<T> {
  const res = await client.readResource({ uri });
  const textContent = res.contents[0];
  if (!textContent || !('text' in textContent)) {
    throw new Error(`Expected text resource content for ${uri}`);
  }
  return JSON.parse(textContent.text) as T;
}

afterEach(async () => {
  for (const ws of openSockets) {
    try {
      ws.terminate();
    } catch {
      // ignore cleanup error
    }
  }
  openSockets.clear();

  while (activeHarnesses.length > 0) {
    const harness = activeHarnesses.pop()!;
    try {
      await harness.mcpClient.close();
    } catch {
      // ignore cleanup error
    }
    try {
      await harness.controller.stop();
    } catch {
      // ignore cleanup error
    }
  }
});

describe('AE MCP Server (Node + WS + InMemoryTransport)', () => {
  it('exposes initial disconnected ae://status and updates on hello/status frames', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer();

    const initialStatus = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(initialStatus.connected).toBe(false);
    expect(initialStatus.aeVersion).toBeNull();
    expect(initialStatus.activeComp).toBeNull();
    expect(initialStatus.bitDepth).toBeNull();
    expect(initialStatus.pluginState).toBe('idle');
    expect(initialStatus.viewport).toBeNull();

    const ws = await connectWsClient(wsUrl);
    ws.send(
      JSON.stringify({
        type: 'hello',
        timestamp: '2026-01-01T00:00:00.000Z',
        payload: {
          aeVersion: '25.1.0',
          activeComp: 'Main_Comp',
          bitDepth: 16,
          pluginState: 'idle',
          viewport: { width: 420, height: 240, zoom: 1 }
        }
      })
    );

    await waitForCondition(() => controller.getStatus().connected === true);

    const afterHello = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(afterHello).toMatchObject({
      connected: true,
      aeVersion: '25.1.0',
      activeComp: 'Main_Comp',
      bitDepth: 16,
      pluginState: 'idle',
      viewport: { width: 420, height: 240, zoom: 1 }
    });

    ws.send(
      JSON.stringify({
        type: 'status',
        timestamp: '2026-01-01T00:00:05.000Z',
        payload: {
          activeComp: 'Title_Card',
          pluginState: 'busy'
        }
      })
    );

    await waitForCondition(() => controller.getStatus().activeComp === 'Title_Card');
    const afterStatus = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(afterStatus.connected).toBe(true);
    expect(afterStatus.activeComp).toBe('Title_Card');
    expect(afterStatus.pluginState).toBe('busy');
    expect(afterStatus.aeVersion).toBe('25.1.0');
  });

  it('ingests console frames, mirrors error/expr_error into problems, and ingests explicit problems', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer({
      maxConsoleEntries: 10,
      maxProblemEntries: 10
    });
    const ws = await connectWsClient(wsUrl);
    ws.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => controller.getStatus().connected);

    ws.send(
      JSON.stringify({
        type: 'console',
        timestamp: '2026-01-01T00:01:00.000Z',
        payload: {
          level: 'log',
          source: 'react',
          message: 'Panel mounted'
        }
      })
    );
    ws.send(
      JSON.stringify({
        type: 'console',
        timestamp: '2026-01-01T00:01:01.000Z',
        payload: {
          level: 'jsx_timing',
          source: 'jsx',
          action: 'moveAnchorGrid',
          durationMs: 12,
          message: 'moveAnchorGrid completed in 12ms'
        }
      })
    );
    ws.send(
      JSON.stringify({
        type: 'console',
        timestamp: '2026-01-01T00:01:02.000Z',
        payload: {
          level: 'error',
          source: 'jsx',
          action: 'smartCenterNull',
          message: 'No active composition selected',
          meta: { comp: 'Main', line: 42 }
        }
      })
    );
    ws.send(
      JSON.stringify({
        type: 'console',
        timestamp: '2026-01-01T00:01:03.000Z',
        payload: {
          level: 'expr_error',
          source: 'expression',
          message: 'ReferenceError: missingSlider is not defined',
          meta: { layer: 'CTRL_Null', comp: 'Main', line: 3 }
        }
      })
    );
    ws.send(
      JSON.stringify({
        type: 'problem',
        timestamp: '2026-01-01T00:01:04.000Z',
        payload: {
          severity: 'warning',
          source: 'cep',
          message: 'Slow ExtendScript response',
          comp: 'Main',
          layer: 'BG_Solid',
          action: 'trimLayersToWorkArea'
        }
      })
    );

    // Also send malformed JSON to ensure server ignores it gracefully without crashing
    ws.send('{not-valid-json');

    await waitForCondition(
      () => controller.getConsoleOutput().length === 4 && controller.getProblems().length === 3
    );

    const consoleEntries = await readJsonResource<ConsoleEntry[]>(mcpClient, 'ae://console/output');
    expect(consoleEntries).toHaveLength(4);
    expect(consoleEntries.map((e) => e.level)).toEqual(['log', 'jsx_timing', 'error', 'expr_error']);
    expect(consoleEntries[1]).toMatchObject({
      source: 'jsx',
      action: 'moveAnchorGrid',
      durationMs: 12
    });

    const problemEntries = await readJsonResource<ProblemEntry[]>(mcpClient, 'ae://console/problems');
    expect(problemEntries).toHaveLength(3);
    expect(problemEntries[0]).toMatchObject({
      severity: 'error',
      source: 'jsx',
      message: 'No active composition selected',
      action: 'smartCenterNull',
      comp: 'Main',
      line: 42
    });
    expect(problemEntries[1]).toMatchObject({
      severity: 'error',
      source: 'expression',
      message: 'ReferenceError: missingSlider is not defined',
      layer: 'CTRL_Null',
      comp: 'Main',
      line: 3
    });
    expect(problemEntries[2]).toMatchObject({
      severity: 'warning',
      source: 'cep',
      message: 'Slow ExtendScript response',
      layer: 'BG_Solid',
      comp: 'Main',
      action: 'trimLayersToWorkArea'
    });
  });

  it('handles get_project_tree RPC roundtrip success and rpc_response.ok === false via MCP tool', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer();
    const ws = await connectWsClient(wsUrl);
    ws.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => controller.getStatus().connected);

    const sampleTree: ProjectTreePayload = {
      aeVersion: '25.1.0',
      bitDepth: 16,
      activeComp: 'Hero_Comp',
      comps: [
        {
          name: 'Hero_Comp',
          width: 1920,
          height: 1080,
          duration: 10,
          frameRate: 24,
          layers: [
            {
              index: 1,
              name: 'Title',
              type: 'TextLayer',
              selected: false,
              inPoint: 0,
              outPoint: 10,
              enabled: true,
              parentIndex: null,
              dimensionsSeparated: true
            }
          ]
        }
      ]
    };

    let mode: 'ok' | 'fail' = 'ok';
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as {
        type: string;
        requestId: string;
        method: string;
        params?: { compName?: string };
      };
      if (msg.type === 'rpc_request' && msg.method === 'get_project_tree') {
        if (mode === 'ok') {
          expect(msg.params).toEqual({ compName: 'Hero_Comp' });
          ws.send(
            JSON.stringify({
              type: 'rpc_response',
              requestId: msg.requestId,
              ok: true,
              data: sampleTree
            })
          );
        } else {
          ws.send(
            JSON.stringify({
              type: 'rpc_response',
              requestId: msg.requestId,
              ok: false,
              error: 'AE project locked'
            })
          );
        }
      }
    });

    const successResult = await mcpClient.callTool({
      name: 'get_project_tree',
      arguments: { compName: 'Hero_Comp' }
    });
    expect(successResult.isError).not.toBe(true);
    const contentItem = successResult.content[0];
    expect(contentItem).toBeDefined();
    expect(contentItem.type).toBe('text');
    if (contentItem.type === 'text') {
      expect(JSON.parse(contentItem.text)).toEqual(sampleTree);
    }

    mode = 'fail';
    const failResult = await mcpClient.callTool({
      name: 'get_project_tree',
      arguments: {}
    });
    expect(failResult.isError).toBe(true);
    const failContent = failResult.content[0];
    if (failContent.type === 'text') {
      expect(failContent.text).toContain('AE project locked');
    }
  });

  it('returns MCP errors when CEP is disconnected or RPC times out', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer({ rpcTimeoutMs: 150 });

    const disconnectedRes = await mcpClient.callTool({
      name: 'get_project_tree',
      arguments: {}
    });
    expect(disconnectedRes.isError).toBe(true);
    if (disconnectedRes.content[0]?.type === 'text') {
      expect(disconnectedRes.content[0].text).toContain('CEP bridge not connected');
    }

    const ws = await connectWsClient(wsUrl);
    ws.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => controller.getStatus().connected);

    // Do not reply to rpc_request -> should hit 150ms timeout
    const timeoutRes = await mcpClient.callTool({
      name: 'get_project_tree',
      arguments: {}
    });
    expect(timeoutRes.isError).toBe(true);
    if (timeoutRes.content[0]?.type === 'text') {
      expect(timeoutRes.content[0].text).toContain('RPC timeout waiting for get_project_tree');
    }
  });

  it('keeps connected: true when a stale CEP socket closes after a newer socket reconnects', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer();

    const oldSocket = await connectWsClient(wsUrl);
    oldSocket.send(
      JSON.stringify({
        type: 'hello',
        timestamp: new Date().toISOString(),
        payload: { aeVersion: '24.6.0', activeComp: 'Old_Comp' }
      })
    );
    await waitForCondition(() => controller.getStatus().activeComp === 'Old_Comp');

    const newSocket = await connectWsClient(wsUrl);
    newSocket.send(
      JSON.stringify({
        type: 'hello',
        timestamp: new Date().toISOString(),
        payload: { aeVersion: '25.1.0', activeComp: 'New_Comp' }
      })
    );
    await waitForCondition(() => controller.getStatus().activeComp === 'New_Comp');

    // Closing the stale socket must NOT mark connected: false
    await closeWsClient(oldSocket);
    // Give close handler a tick to run
    await new Promise((r) => setTimeout(r, 40));

    const status = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(status.connected).toBe(true);
    expect(status.activeComp).toBe('New_Comp');
    expect(status.aeVersion).toBe('25.1.0');

    // Closing the active socket MUST mark connected: false
    await closeWsClient(newSocket);
    await waitForCondition(() => controller.getStatus().connected === false);
    expect(controller.getStatus().connected).toBe(false);
  });

  it('propagates meta.propertyPath and meta.expression into ae://console/problems', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer();
    const ws = await connectWsClient(wsUrl);
    ws.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => controller.getStatus().connected);

    ws.send(
      JSON.stringify({
        type: 'console',
        timestamp: '2026-01-01T00:02:00.000Z',
        payload: {
          level: 'expr_error',
          source: 'expression',
          action: 'scanExpressionErrors',
          message: 'ReferenceError: missingCtrl is not defined',
          meta: {
            comp: 'Main_Comp',
            layer: 'Title_Text',
            line: 2,
            propertyPath: 'Transform > Position',
            expression: 'thisComp.layer("missingCtrl").transform.position'
          }
        }
      })
    );
    ws.send(
      JSON.stringify({
        type: 'problem',
        timestamp: '2026-01-01T00:02:01.000Z',
        payload: {
          severity: 'error',
          source: 'expression',
          message: 'Division by zero',
          comp: 'Main_Comp',
          layer: 'Gauge',
          propertyPath: 'Effects > Slider > Slider',
          expression: '100 / 0'
        }
      })
    );

    await waitForCondition(() => controller.getProblems().length === 2);
    const problemEntries = await readJsonResource<ProblemEntry[]>(mcpClient, 'ae://console/problems');
    expect(problemEntries[0]).toMatchObject({
      severity: 'error',
      source: 'expression',
      comp: 'Main_Comp',
      layer: 'Title_Text',
      line: 2,
      action: 'scanExpressionErrors',
      propertyPath: 'Transform > Position',
      expression: 'thisComp.layer("missingCtrl").transform.position'
    });
    expect(problemEntries[1]).toMatchObject({
      severity: 'error',
      source: 'expression',
      comp: 'Main_Comp',
      layer: 'Gauge',
      propertyPath: 'Effects > Slider > Slider',
      expression: '100 / 0'
    });
  });

  it('dispatches all Milestone 1 MCP tools and handles capture_frame base64 + temp file cleanup', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer();
    const ws = await connectWsClient(wsUrl);
    ws.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => controller.getStatus().connected);

    const samplePngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d
    ]);
    const receivedRpcs: Array<{ method: string; params?: Record<string, unknown> }> = [];
    const seenCapturePaths: string[] = [];

    const sampleInspect: LayerInspectPayload = {
      compName: 'Hero_Comp',
      index: 2,
      name: 'Title',
      type: 'TextLayer',
      selected: true,
      enabled: true,
      solo: false,
      locked: false,
      shy: false,
      threeDLayer: false,
      inPoint: 0,
      outPoint: 10,
      startTime: 0,
      parentIndex: 1,
      dimensionsSeparated: false,
      bounds: { left: 0, top: 0, width: 300, height: 80 },
      transform: {},
      effects: [],
      expressions: []
    };

    const sampleSelect: SelectLayersPayload = {
      compName: 'Hero_Comp',
      selectedCount: 2,
      selectedIndices: [1, 3],
      selectedNames: ['BG', 'FG']
    };

    const sampleScan: ExpressionScanPayload = {
      compName: 'Hero_Comp',
      scannedLayers: 3,
      errors: [
        {
          comp: 'Hero_Comp',
          layerIndex: 2,
          layerName: 'Title',
          propertyPath: 'Transform > Opacity',
          expressionError: 'SyntaxError',
          expression: '1 +'
        }
      ]
    };

    const mockResponses: Record<string, (params?: Record<string, unknown>) => unknown> = {
      smart_center_null: () => ({ nullName: 'Master_CTRL', nullIndex: 1, center: [960, 540], parentedCount: 2 }),
      move_anchor_grid: () => ({ position: 'mc', updatedCount: 1 }),
      trim_layers_to_work_area: () => ({ workAreaStart: 1, workAreaEnd: 5, trimmedCount: 2 }),
      batch_rename_layers: () => ({ prefix: 'Shot', renamedCount: 2, names: ['Shot_03', 'Shot_04'] }),
      select_layers: () => sampleSelect,
      inspect_layer: () => sampleInspect,
      eval_jsx: (): EvalJsxPayload => ({ result: 4 }),
      scan_expression_errors: () => sampleScan,
      capture_frame: (params): CaptureFramePayload => {
        const outPath = String(params?.outputPath ?? '');
        seenCapturePaths.push(outPath);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        fs.writeFileSync(outPath, samplePngBytes);
        return {
          compName: String(params?.compName ?? 'Hero_Comp'),
          time: typeof params?.time === 'number' ? params.time : 1,
          width: 1920,
          height: 1080,
          filePath: outPath
        };
      }
    };

    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as {
        type: string;
        requestId: string;
        method: string;
        params?: Record<string, unknown>;
      };
      if (msg.type === 'rpc_request') {
        receivedRpcs.push({ method: msg.method, params: msg.params });
        const builder = mockResponses[msg.method];
        if (builder) {
          ws.send(
            JSON.stringify({
              type: 'rpc_response',
              requestId: msg.requestId,
              ok: true,
              data: builder(msg.params)
            })
          );
        }
      }
    });

    const toolCases: Array<{
      name: string;
      args: Record<string, unknown>;
      expectedParams?: Record<string, unknown>;
      expectedPayload: unknown;
    }> = [
      {
        name: 'smart_center_null',
        args: { name: 'Master_CTRL', parentSelected: true },
        expectedParams: { name: 'Master_CTRL', parentSelected: true },
        expectedPayload: { nullName: 'Master_CTRL', nullIndex: 1, center: [960, 540], parentedCount: 2 }
      },
      {
        name: 'move_anchor_grid',
        args: { position: 'mc' },
        expectedParams: { position: 'mc' },
        expectedPayload: { position: 'mc', updatedCount: 1 }
      },
      {
        name: 'trim_layers_to_work_area',
        args: {},
        expectedParams: undefined,
        expectedPayload: { workAreaStart: 1, workAreaEnd: 5, trimmedCount: 2 }
      },
      {
        name: 'batch_rename_layers',
        args: { prefix: 'Shot', startIndex: 3 },
        expectedParams: { prefix: 'Shot', startIndex: 3 },
        expectedPayload: { prefix: 'Shot', renamedCount: 2, names: ['Shot_03', 'Shot_04'] }
      },
      {
        name: 'select_layers',
        args: { compName: 'Hero_Comp', layerIndices: [1, 3], layerNames: ['BG'], deselectOthers: false },
        expectedParams: { compName: 'Hero_Comp', layerIndices: [1, 3], layerNames: ['BG'], deselectOthers: false },
        expectedPayload: sampleSelect
      },
      {
        name: 'inspect_layer',
        args: { compName: 'Hero_Comp', layerIndex: 2 },
        expectedParams: { compName: 'Hero_Comp', layerIndex: 2 },
        expectedPayload: sampleInspect
      },
      {
        name: 'eval_jsx',
        args: { code: 'activeComp.numLayers', undoLabel: 'CountLayers' },
        expectedParams: { code: 'activeComp.numLayers', undoLabel: 'CountLayers' },
        expectedPayload: { result: 4 }
      },
      {
        name: 'scan_expression_errors',
        args: { compName: 'Hero_Comp' },
        expectedParams: { compName: 'Hero_Comp' },
        expectedPayload: sampleScan
      }
    ];

    for (const tc of toolCases) {
      const res = await mcpClient.callTool({ name: tc.name, arguments: tc.args });
      expect(res.isError).not.toBe(true);
      expect(res.content[0]?.type).toBe('text');
      if (res.content[0]?.type === 'text') {
        expect(JSON.parse(res.content[0].text)).toEqual(tc.expectedPayload);
      }
    }

    expect(receivedRpcs.map((r) => ({ method: r.method, params: r.params }))).toEqual(
      toolCases.map((tc) => ({ method: tc.name, params: tc.expectedParams }))
    );

    // capture_frame without outputPath -> generates temp file, returns text + base64 PNG image, and cleans up temp file
    const autoCaptureRes = await mcpClient.callTool({
      name: 'capture_frame',
      arguments: { compName: 'Hero_Comp', time: 2.5 }
    });
    expect(autoCaptureRes.isError).not.toBe(true);
    expect(autoCaptureRes.content).toHaveLength(2);
    const autoTempPath = seenCapturePaths[0];
    expect(autoTempPath).toContain('ae-mcp-frames');
    expect(fs.existsSync(autoTempPath)).toBe(false);
    expect(autoCaptureRes.content[0]?.type).toBe('text');
    if (autoCaptureRes.content[0]?.type === 'text') {
      expect(JSON.parse(autoCaptureRes.content[0].text)).toEqual({
        compName: 'Hero_Comp',
        time: 2.5,
        width: 1920,
        height: 1080,
        filePath: autoTempPath
      });
    }
    expect(autoCaptureRes.content[1]).toEqual({
      type: 'image',
      mimeType: 'image/png',
      data: samplePngBytes.toString('base64')
    });

    // capture_frame with explicit outputPath + returnBase64: false preserves the user-supplied file
    const explicitDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ae-mcp-explicit-'));
    const explicitPath = path.join(explicitDir, 'kept.png');
    try {
      const explicitRes = await mcpClient.callTool({
        name: 'capture_frame',
        arguments: { outputPath: explicitPath, returnBase64: false }
      });
      expect(explicitRes.isError).not.toBe(true);
      expect(explicitRes.content).toHaveLength(1);
      expect(explicitRes.content[0]?.type).toBe('text');
      expect(fs.existsSync(explicitPath)).toBe(true);
    } finally {
      fs.rmSync(explicitDir, { recursive: true, force: true });
    }
  });

  it('releases WebSocket port cleanly on transport.onclose and stdin EOF/close shutdown', async () => {
    // 1. transport.onclose triggers stop() and releases WS port
    const c1 = createAeMcpServer({ wsPort: 0, wsHost: '127.0.0.1' });
    const { wsPort: port1, wsHost: host1 } = await c1.start();
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'close-test-client', version: '1.0.0' }, { capabilities: {} });

    await Promise.all([c1.connectStdio(serverTransport), client.connect(clientTransport)]);
    const ws1 = await connectWsClient(`ws://${host1}:${port1}`);
    ws1.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => c1.getStatus().connected === true);

    await client.close();
    await waitForCondition(() => c1.getStatus().connected === false);

    // Rebinding the exact same port proves the WebSocketServer was closed cleanly
    const rebind1 = createAeMcpServer({ wsPort: port1, wsHost: host1 });
    const rebound1 = await rebind1.start();
    expect(rebound1.wsPort).toBe(port1);
    await rebind1.stop();

    // 2. installProcessShutdownHandlers releases WS port cleanly on stdin EOF ('end') and is idempotent on 'close'
    const c2 = createAeMcpServer({ wsPort: 0, wsHost: '127.0.0.1' });
    const { wsPort: port2, wsHost: host2 } = await c2.start();
    const ws2 = await connectWsClient(`ws://${host2}:${port2}`);
    ws2.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => c2.getStatus().connected === true);

    const stdin = new EventEmitter();
    const stdout = new EventEmitter();
    const proc = new EventEmitter();
    const exit = vi.fn();
    installProcessShutdownHandlers(c2, { stdin, stdout, proc, exit, forceExitTimeoutMs: 500 });

    stdin.emit('end');
    stdin.emit('close');

    await waitForCondition(() => exit.mock.calls.length === 1);
    expect(exit).toHaveBeenCalledWith(0);
    expect(c2.getStatus().connected).toBe(false);

    const rebind2 = createAeMcpServer({ wsPort: port2, wsHost: host2 });
    const rebound2 = await rebind2.start();
    expect(rebound2.wsPort).toBe(port2);
    await rebind2.stop();
  });

  it('enforces WebSocket Origin guard: rejects http:// origins (403) and allows file://, null, and absent Origin', async () => {
    expect(isAllowedWebSocketOrigin(undefined)).toBe(true);
    expect(isAllowedWebSocketOrigin('')).toBe(true);
    expect(isAllowedWebSocketOrigin('null')).toBe(true);
    expect(isAllowedWebSocketOrigin('file:///C:/cep/index.html')).toBe(true);
    expect(isAllowedWebSocketOrigin('http://evil.example')).toBe(false);
    expect(isAllowedWebSocketOrigin('http://localhost:3000')).toBe(false);
    expect(isAllowedWebSocketOrigin('https://attacker.test')).toBe(false);

    const { wsUrl } = await setupServer();

    await expect(connectWsClient(wsUrl, 'http://evil.example')).rejects.toThrow('HTTP 403');
    await expect(connectWsClient(wsUrl, 'http://localhost:3000')).rejects.toThrow('HTTP 403');
    await expect(connectWsClient(wsUrl, 'https://example.com')).rejects.toThrow('HTTP 403');

    const wsFile = await connectWsClient(wsUrl, 'file:///C:/cep/index.html');
    expect(wsFile.readyState).toBe(WebSocket.OPEN);
    await closeWsClient(wsFile);

    const wsNull = await connectWsClient(wsUrl, 'null');
    expect(wsNull.readyState).toBe(WebSocket.OPEN);
    await closeWsClient(wsNull);

    const wsNoOrigin = await connectWsClient(wsUrl);
    expect(wsNoOrigin.readyState).toBe(WebSocket.OPEN);
    await closeWsClient(wsNoOrigin);
  });

  it('applies DEFAULT_TOOL_TIMEOUTS_MS, toolTimeoutsMs, and per-call timeoutOverrideMs', async () => {
    expect(DEFAULT_TOOL_TIMEOUTS_MS).toEqual({
      capture_frame: 30000,
      eval_jsx: 30000
    });

    // Configure rpcTimeoutMs: 400 with toolTimeoutsMs override for capture_frame: 50
    const { controller, wsUrl } = await setupServer({
      rpcTimeoutMs: 400,
      toolTimeoutsMs: { capture_frame: 50, get_project_tree: 250 }
    });

    const ws = await connectWsClient(wsUrl);
    ws.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
    await waitForCondition(() => controller.getStatus().connected);

    // Reply slowly (110ms) to capture_frame and get_project_tree:
    // - capture_frame (50ms timeout) must time out
    // - get_project_tree (250ms timeout) must succeed
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as {
        type: string;
        requestId: string;
        method: string;
      };
      if (msg.type === 'rpc_request') {
        setTimeout(() => {
          if (ws.readyState === WebSocket.OPEN) {
            ws.send(
              JSON.stringify({
                type: 'rpc_response',
                requestId: msg.requestId,
                ok: true,
                data: { method: msg.method }
              })
            );
          }
        }, 110);
      }
    });

    await expect(controller.callRpc('capture_frame')).rejects.toThrow(
      'RPC timeout waiting for capture_frame (50ms)'
    );

    const treeOk = await controller.callRpc<{ method: string }>('get_project_tree');
    expect(treeOk).toEqual({ method: 'get_project_tree' });

    // Per-call timeoutOverrideMs (30ms) overrides toolTimeoutsMs (250ms) and rpcTimeoutMs (400ms)
    await expect(controller.callRpc('get_project_tree', undefined, 30)).rejects.toThrow(
      'RPC timeout waiting for get_project_tree (30ms)'
    );

    // Server with no rpcTimeoutMs uses DEFAULT_RPC_TIMEOUT_MS (5000ms) vs DEFAULT_TOOL_TIMEOUTS_MS (30000ms)
    const defaultCtrl = createAeMcpServer({ wsPort: 0, wsHost: '127.0.0.1' });
    const { wsPort: defPort, wsHost: defHost } = await defaultCtrl.start();
    try {
      const defWs = await connectWsClient(`ws://${defHost}:${defPort}`);
      defWs.send(JSON.stringify({ type: 'hello', timestamp: new Date().toISOString(), payload: {} }));
      await waitForCondition(() => defaultCtrl.getStatus().connected);
      await expect(defaultCtrl.callRpc('eval_jsx', { code: '1' }, 25)).rejects.toThrow(
        'RPC timeout waiting for eval_jsx (25ms)'
      );
      await closeWsClient(defWs);
    } finally {
      await defaultCtrl.stop();
    }
  });

  it('guards activeClient across multi-window AE sessions, promotes on focus, and fails over on close', async () => {
    const { controller, wsUrl, mcpClient } = await setupServer();

    const winA = await connectWsClient(wsUrl);
    const winARpcs: string[] = [];
    winA.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as {
        type: string;
        requestId: string;
        method: string;
      };
      if (msg.type === 'rpc_request') {
        winARpcs.push(msg.method);
        winA.send(
          JSON.stringify({
            type: 'rpc_response',
            requestId: msg.requestId,
            ok: true,
            data: { window: 'A' }
          })
        );
      }
    });

    winA.send(
      JSON.stringify({
        type: 'hello',
        timestamp: '2026-01-01T00:00:00.000Z',
        payload: {
          sessionId: 'win-a',
          focused: true,
          aeVersion: '25.1.0',
          activeComp: 'Comp_A',
          bitDepth: 16
        }
      })
    );
    await waitForCondition(() => controller.getStatus().activeComp === 'Comp_A');

    // Second window connects unfocused: must NOT hijack activeClient or ae://status
    const winB = await connectWsClient(wsUrl);
    const winBRpcs: string[] = [];
    winB.on('message', (raw) => {
      const msg = JSON.parse(raw.toString('utf8')) as {
        type: string;
        requestId: string;
        method: string;
      };
      if (msg.type === 'rpc_request') {
        winBRpcs.push(msg.method);
        winB.send(
          JSON.stringify({
            type: 'rpc_response',
            requestId: msg.requestId,
            ok: true,
            data: { window: 'B' }
          })
        );
      }
    });

    winB.send(
      JSON.stringify({
        type: 'hello',
        timestamp: '2026-01-01T00:00:01.000Z',
        payload: {
          sessionId: 'win-b',
          focused: false,
          aeVersion: '25.2.0',
          activeComp: 'Comp_B',
          bitDepth: 32
        }
      })
    );
    await new Promise((r) => setTimeout(r, 40));

    const statusWhileBUnfocused = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(statusWhileBUnfocused.connected).toBe(true);
    expect(statusWhileBUnfocused.activeComp).toBe('Comp_A');
    expect(statusWhileBUnfocused.aeVersion).toBe('25.1.0');
    expect(statusWhileBUnfocused.sessionId).toBe('win-a');
    expect(statusWhileBUnfocused.focused).toBe(true);

    const rpcBeforeFocus = await controller.callRpc<{ window: string }>('get_project_tree');
    expect(rpcBeforeFocus).toEqual({ window: 'A' });
    expect(winARpcs).toHaveLength(1);
    expect(winBRpcs).toHaveLength(0);

    // winB gains focus -> becomes activeClient and updates ae://status
    winB.send(
      JSON.stringify({
        type: 'status',
        timestamp: '2026-01-01T00:00:02.000Z',
        payload: {
          sessionId: 'win-b',
          focused: true
        }
      })
    );
    await waitForCondition(() => controller.getStatus().activeComp === 'Comp_B');

    const statusAfterBFocus = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(statusAfterBFocus.activeComp).toBe('Comp_B');
    expect(statusAfterBFocus.aeVersion).toBe('25.2.0');
    expect(statusAfterBFocus.bitDepth).toBe(32);
    expect(statusAfterBFocus.sessionId).toBe('win-b');
    expect(statusAfterBFocus.focused).toBe(true);

    const rpcAfterFocus = await controller.callRpc<{ window: string }>('get_project_tree');
    expect(rpcAfterFocus).toEqual({ window: 'B' });
    expect(winBRpcs).toHaveLength(1);

    // winB (activeClient) closes -> fails over to winA and restores Comp_A snapshot
    await closeWsClient(winB);
    await waitForCondition(() => controller.getStatus().activeComp === 'Comp_A');

    const statusAfterFailover = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(statusAfterFailover.connected).toBe(true);
    expect(statusAfterFailover.activeComp).toBe('Comp_A');
    expect(statusAfterFailover.aeVersion).toBe('25.1.0');
    expect(statusAfterFailover.sessionId).toBe('win-a');
    expect(statusAfterFailover.focused).toBe(true);

    const rpcAfterFailover = await controller.callRpc<{ window: string }>('get_project_tree');
    expect(rpcAfterFailover).toEqual({ window: 'A' });
    expect(winARpcs).toHaveLength(2);

    // Closing remaining session marks connected: false and resets sessionId/focused
    await closeWsClient(winA);
    await waitForCondition(() => controller.getStatus().connected === false);
    const statusAfterDisconnect = await readJsonResource<AeStatusPayload>(mcpClient, 'ae://status');
    expect(statusAfterDisconnect.connected).toBe(false);
    expect(statusAfterDisconnect.sessionId).toBeNull();
    expect(statusAfterDisconnect.focused).toBe(false);
  });
});
