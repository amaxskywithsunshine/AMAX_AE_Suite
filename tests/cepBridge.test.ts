import { describe, expect, it, vi } from 'vitest';
import {
  CepMcpBridge,
  type ConnectionStatus,
  type ExpressionScanPayload,
  type ProjectTreePayload,
  type WsLike
} from '../src/js/lib/cepBridge';

class MockWebSocket implements WsLike {
  public readyState = 0; // CONNECTING
  public sentFrames: Array<Record<string, unknown>> = [];
  public onopen: ((event: unknown) => void) | null = null;
  public onmessage: ((event: { data: unknown }) => void) | null = null;
  public onerror: ((event: unknown) => void) | null = null;
  public onclose: ((event: unknown) => void) | null = null;

  public send(data: string): void {
    this.sentFrames.push(JSON.parse(data) as Record<string, unknown>);
  }

  public close(): void {
    this.readyState = 3; // CLOSED
    this.onclose?.({});
  }

  public simulateOpen(): void {
    this.readyState = 1; // OPEN
    this.onopen?.({});
  }

  public simulateMessage(payload: unknown): void {
    this.onmessage?.({
      data: typeof payload === 'string' ? payload : JSON.stringify(payload)
    });
  }
}

describe('CepMcpBridge (jsdom)', () => {
  it('tracks WebSocket status transitions and emits hello frame on connect', () => {
    let socket!: MockWebSocket;
    const bridge = new CepMcpBridge({
      wsUrl: 'ws://127.0.0.1:8765',
      wsFactory: () => {
        socket = new MockWebSocket();
        return socket;
      }
    });

    const seen: ConnectionStatus[] = [];
    const unsubscribe = bridge.subscribeStatus((s) => seen.push(s));

    expect(bridge.getStatus()).toBe('disconnected');
    bridge.connect();
    expect(bridge.getStatus()).toBe('connecting');

    socket.simulateOpen();
    expect(bridge.getStatus()).toBe('connected');
    expect(socket.sentFrames).toHaveLength(1);
    expect(socket.sentFrames[0]).toMatchObject({
      type: 'hello'
    });

    bridge.disconnect();
    expect(bridge.getStatus()).toBe('disconnected');
    expect(seen).toEqual(['connecting', 'connected', 'disconnected']);
    unsubscribe();
  });

  it('forwards jsx_timing on valid EvalResult and error/problem frames on EvalScript error sentinel and malformed JSON', async () => {
    let socket!: MockWebSocket;
    let evalMode: 'ok' | 'sentinel' | 'malformed' | 'failedResult' = 'ok';

    const bridge = new CepMcpBridge({
      wsFactory: () => {
        socket = new MockWebSocket();
        return socket;
      },
      evalScriptImpl: (script, cb) => {
        if (evalMode === 'ok') {
          cb(
            JSON.stringify({
              ok: true,
              action: 'moveAnchorGrid',
              durationMs: 7,
              data: { position: 'mc', updatedCount: 1 },
              error: null
            })
          );
        } else if (evalMode === 'sentinel') {
          cb('EvalScript error.');
        } else if (evalMode === 'malformed') {
          cb('{bad-json');
        } else {
          cb(
            JSON.stringify({
              ok: false,
              action: 'smartCenterNull',
              durationMs: 3,
              data: null,
              error: { message: 'No active composition selected', line: 242 }
            })
          );
        }
        void script;
      }
    });

    bridge.connect();
    socket.simulateOpen();
    socket.sentFrames.length = 0;

    // 1. Success -> jsx_timing
    const okRes = await bridge.evalJsx('fastLayer_moveAnchorGrid("mc")');
    expect(okRes.ok).toBe(true);
    expect(okRes.durationMs).toBe(7);
    expect(socket.sentFrames).toHaveLength(1);
    expect(socket.sentFrames[0]).toMatchObject({
      type: 'console',
      payload: {
        level: 'jsx_timing',
        source: 'jsx',
        action: 'moveAnchorGrid',
        durationMs: 7
      }
    });

    // 2. Adobe "EvalScript error." sentinel -> console error + problem
    socket.sentFrames.length = 0;
    evalMode = 'sentinel';
    const sentinelRes = await bridge.evalJsx('fastLayer_trimLayersToWorkArea()');
    expect(sentinelRes.ok).toBe(false);
    expect(sentinelRes.error?.message).toBe('EvalScript error.');
    expect(socket.sentFrames.map((f) => f.type)).toEqual(['console', 'problem']);
    expect(socket.sentFrames[0]).toMatchObject({
      type: 'console',
      payload: {
        level: 'error',
        source: 'jsx',
        action: 'fastLayer_trimLayersToWorkArea',
        message: 'EvalScript error.'
      }
    });
    expect(socket.sentFrames[1]).toMatchObject({
      type: 'problem',
      payload: {
        severity: 'error',
        source: 'jsx',
        action: 'fastLayer_trimLayersToWorkArea',
        message: 'EvalScript error.'
      }
    });

    // 3. Malformed JSON -> ok: false + console error + problem
    socket.sentFrames.length = 0;
    evalMode = 'malformed';
    const malformedRes = await bridge.evalJsx('fastLayer_batchRenameLayers("Shot")');
    expect(malformedRes.ok).toBe(false);
    expect(malformedRes.error?.name).toBe('EvalParseError');
    expect(socket.sentFrames.map((f) => f.type)).toEqual(['console', 'problem']);

    // 4. Structured ok: false from JSX -> console error + problem with line number
    socket.sentFrames.length = 0;
    evalMode = 'failedResult';
    const failedRes = await bridge.evalJsx('fastLayer_smartCenterNull()');
    expect(failedRes.ok).toBe(false);
    expect(socket.sentFrames[1]).toMatchObject({
      type: 'problem',
      payload: {
        severity: 'error',
        source: 'jsx',
        action: 'smartCenterNull',
        message: 'No active composition selected',
        line: 242
      }
    });
  });

  it('handles rpc_request get_project_tree and responds with matching requestId', async () => {
    let socket!: MockWebSocket;
    const evalSpy = vi.fn((_script: string, cb: (res: string) => void) => {
      const payload: ProjectTreePayload = {
        aeVersion: '25.1.0',
        bitDepth: 16,
        activeComp: 'Main_Comp',
        comps: []
      };
      cb(
        JSON.stringify({
          ok: true,
          action: 'getProjectTree',
          durationMs: 4,
          data: payload,
          error: null
        })
      );
    });

    const bridge = new CepMcpBridge({
      wsFactory: () => {
        socket = new MockWebSocket();
        return socket;
      },
      evalScriptImpl: evalSpy
    });

    bridge.connect();
    socket.simulateOpen();
    socket.sentFrames.length = 0;

    socket.simulateMessage({
      type: 'rpc_request',
      requestId: 'req-42',
      method: 'get_project_tree',
      params: { compName: 'Main_Comp' }
    });

    // Wait for async handleIncomingMessage promise to settle
    await vi.waitFor(() => {
      expect(socket.sentFrames.some((f) => f.type === 'rpc_response')).toBe(true);
    });

    expect(evalSpy).toHaveBeenCalledWith('fastLayer_getProjectTree("Main_Comp")', expect.any(Function));
    const rpcResponse = socket.sentFrames.find((f) => f.type === 'rpc_response');
    expect(rpcResponse).toEqual({
      type: 'rpc_response',
      requestId: 'req-42',
      ok: true,
      data: {
        aeVersion: '25.1.0',
        bitDepth: 16,
        activeComp: 'Main_Comp',
        comps: []
      }
    });
  });

  it('automatically reconnects after unexpected socket close until disconnect() is called', () => {
    vi.useFakeTimers();
    try {
      const sockets: MockWebSocket[] = [];
      const bridge = new CepMcpBridge({
        reconnectIntervalMs: 500,
        wsFactory: () => {
          const ws = new MockWebSocket();
          sockets.push(ws);
          return ws;
        }
      });

      bridge.connect();
      expect(sockets).toHaveLength(1);
      expect(bridge.getStatus()).toBe('connecting');

      // Unexpected close (e.g. MCP server not running yet)
      sockets[0].close();
      expect(bridge.getStatus()).toBe('disconnected');

      vi.advanceTimersByTime(500);
      expect(sockets).toHaveLength(2);
      sockets[1].simulateOpen();
      expect(bridge.getStatus()).toBe('connected');

      // Explicit disconnect must stop further reconnect attempts
      bridge.disconnect();
      vi.advanceTimersByTime(1500);
      expect(sockets).toHaveLength(2);
      expect(bridge.getStatus()).toBe('disconnected');
    } finally {
      vi.useRealTimers();
    }
  });

  it('auto-syncs status and expression errors quietly on open, respects autoSyncOnConnect: false, and guards mid-sync socket close', async () => {
    // 1. autoSyncOnConnect enabled (default)
    let socket!: MockWebSocket;
    const calledScripts: string[] = [];
    const bridge = new CepMcpBridge({
      wsFactory: () => {
        socket = new MockWebSocket();
        return socket;
      },
      evalScriptImpl: (script, cb) => {
        calledScripts.push(script);
        if (script.startsWith('fastLayer_getProjectTree')) {
          const tree: ProjectTreePayload = {
            aeVersion: '25.2.0',
            bitDepth: 32,
            activeComp: 'Hero_Comp',
            comps: []
          };
          cb(JSON.stringify({ ok: true, action: 'getProjectTree', durationMs: 2, data: tree, error: null }));
          return;
        }
        if (script.startsWith('fastLayer_scanExpressionErrors')) {
          const scan: ExpressionScanPayload = {
            compName: 'Hero_Comp',
            scannedLayers: 1,
            errors: [
              {
                comp: 'Hero_Comp',
                layerIndex: 1,
                layerName: 'CTRL_Null',
                propertyPath: 'Transform > Position',
                expressionError: 'ReferenceError: badVar',
                expression: 'badVar'
              }
            ]
          };
          cb(JSON.stringify({ ok: true, action: 'scanExpressionErrors', durationMs: 3, data: scan, error: null }));
        }
      }
    });

    bridge.connect();
    socket.simulateOpen();

    await vi.waitFor(() => {
      expect(socket.sentFrames.some((f) => f.type === 'console')).toBe(true);
    });

    expect(calledScripts).toEqual(['fastLayer_getProjectTree()', 'fastLayer_scanExpressionErrors()']);
    // No jsx_timing frames emitted during quiet background sync
    expect(socket.sentFrames.some((f) => f.type === 'console' && (f.payload as Record<string, unknown>)?.level === 'jsx_timing')).toBe(false);
    expect(socket.sentFrames.map((f) => f.type)).toEqual(['hello', 'status', 'console']);
    expect(socket.sentFrames[1]).toMatchObject({
      type: 'status',
      payload: {
        aeVersion: '25.2.0',
        bitDepth: 32,
        activeComp: 'Hero_Comp'
      }
    });
    expect(socket.sentFrames[2]).toMatchObject({
      type: 'console',
      payload: {
        level: 'expr_error',
        source: 'expression',
        action: 'scanExpressionErrors',
        message: 'ReferenceError: badVar',
        meta: {
          comp: 'Hero_Comp',
          layer: 'CTRL_Null',
          layerIndex: 1,
          propertyPath: 'Transform > Position',
          expression: 'badVar'
        }
      }
    });

    // 2. autoSyncOnConnect: false skips ExtendScript auto-sync
    let disabledSocket!: MockWebSocket;
    const disabledEvalSpy = vi.fn();
    const disabledBridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      wsFactory: () => {
        disabledSocket = new MockWebSocket();
        return disabledSocket;
      },
      evalScriptImpl: disabledEvalSpy
    });
    disabledBridge.connect();
    disabledSocket.simulateOpen();
    expect(disabledEvalSpy).not.toHaveBeenCalled();
    expect(disabledSocket.sentFrames.map((f) => f.type)).toEqual(['hello']);

    // 3. Socket closed mid-sync guard (before getProjectTree resolves, and before scanExpressionErrors resolves)
    let guardedSocket!: MockWebSocket;
    let pendingTreeCb: ((res: string) => void) | null = null;
    let pendingScanCb: ((res: string) => void) | null = null;
    const guardedEval = vi.fn((script: string, cb: (res: string) => void) => {
      if (script.startsWith('fastLayer_getProjectTree')) {
        pendingTreeCb = cb;
      } else if (script.startsWith('fastLayer_scanExpressionErrors')) {
        pendingScanCb = cb;
      }
    });
    const guardedBridge = new CepMcpBridge({
      reconnectIntervalMs: 0,
      wsFactory: () => {
        guardedSocket = new MockWebSocket();
        return guardedSocket;
      },
      evalScriptImpl: guardedEval
    });

    // Case 3a: close before getProjectTree returns -> no status, no scan
    guardedBridge.connect();
    const firstSocket = guardedSocket;
    firstSocket.simulateOpen();
    expect(pendingTreeCb).not.toBeNull();
    firstSocket.close();
    pendingTreeCb!(
      JSON.stringify({
        ok: true,
        action: 'getProjectTree',
        durationMs: 1,
        data: { aeVersion: '25.2', bitDepth: 16, activeComp: 'Comp_A', comps: [] },
        error: null
      })
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(firstSocket.sentFrames.map((f) => f.type)).toEqual(['hello']);
    expect(pendingScanCb).toBeNull();

    // Case 3b: close after status sent, before scanExpressionErrors returns -> no expr_error frame sent
    guardedBridge.connect();
    const secondSocket = guardedSocket;
    secondSocket.simulateOpen();
    pendingTreeCb!(
      JSON.stringify({
        ok: true,
        action: 'getProjectTree',
        durationMs: 1,
        data: { aeVersion: '25.2', bitDepth: 16, activeComp: 'Comp_A', comps: [] },
        error: null
      })
    );
    await vi.waitFor(() => expect(pendingScanCb).not.toBeNull());
    secondSocket.close();
    pendingScanCb!(
      JSON.stringify({
        ok: true,
        action: 'scanExpressionErrors',
        durationMs: 1,
        data: {
          compName: 'Comp_A',
          scannedLayers: 1,
          errors: [
            {
              comp: 'Comp_A',
              layerIndex: 1,
              layerName: 'L1',
              propertyPath: 'Transform > Opacity',
              expressionError: 'Error',
              expression: 'bad()'
            }
          ]
        },
        error: null
      })
    );
    await new Promise((r) => setTimeout(r, 15));
    expect(secondSocket.sentFrames.map((f) => f.type)).toEqual(['hello', 'status']);
  });

  it('deduplicates active expression errors across reconnects and re-emits when resolved then re-introduced', async () => {
    const sockets: MockWebSocket[] = [];
    let currentErrors: ExpressionScanPayload['errors'] = [
      {
        comp: 'Main',
        layerIndex: 1,
        layerName: 'CTRL',
        propertyPath: 'Transform > Position',
        expressionError: 'ReferenceError: x is not defined',
        expression: 'x + 1'
      }
    ];

    const bridge = new CepMcpBridge({
      reconnectIntervalMs: 0,
      wsFactory: () => {
        const ws = new MockWebSocket();
        sockets.push(ws);
        return ws;
      },
      evalScriptImpl: (script, cb) => {
        if (script.startsWith('fastLayer_getProjectTree')) {
          cb(
            JSON.stringify({
              ok: true,
              action: 'getProjectTree',
              durationMs: 1,
              data: { aeVersion: '25.1', bitDepth: 16, activeComp: 'Main', comps: [] },
              error: null
            })
          );
        } else if (script.startsWith('fastLayer_scanExpressionErrors')) {
          cb(
            JSON.stringify({
              ok: true,
              action: 'scanExpressionErrors',
              durationMs: 1,
              data: { compName: 'Main', scannedLayers: 1, errors: currentErrors },
              error: null
            })
          );
        }
      }
    });

    // Connect 1: error reported once
    bridge.connect();
    sockets[0].simulateOpen();
    await vi.waitFor(() => {
      expect(sockets[0].sentFrames.filter((f) => f.type === 'console')).toHaveLength(1);
    });
    sockets[0].close();

    // Connect 2 with same error: deduplicated (zero new expr_error frames)
    bridge.connect();
    sockets[1].simulateOpen();
    await vi.waitFor(() => {
      expect(sockets[1].sentFrames.some((f) => f.type === 'status')).toBe(true);
    });
    await new Promise((r) => setTimeout(r, 15));
    expect(sockets[1].sentFrames.filter((f) => f.type === 'console')).toHaveLength(0);

    // Resolve error via scan_expression_errors RPC -> clears reportedExprErrors key
    currentErrors = [];
    sockets[1].simulateMessage({
      type: 'rpc_request',
      requestId: 'scan-clear',
      method: 'scan_expression_errors'
    });
    await vi.waitFor(() => {
      expect(sockets[1].sentFrames.some((f) => f.requestId === 'scan-clear')).toBe(true);
    });

    // Re-introduce the exact same error -> reported again!
    currentErrors = [
      {
        comp: 'Main',
        layerIndex: 1,
        layerName: 'CTRL',
        propertyPath: 'Transform > Position',
        expressionError: 'ReferenceError: x is not defined',
        expression: 'x + 1'
      }
    ];
    sockets[1].simulateMessage({
      type: 'rpc_request',
      requestId: 'scan-rebroken',
      method: 'scan_expression_errors'
    });
    await vi.waitFor(() => {
      expect(sockets[1].sentFrames.some((f) => f.requestId === 'scan-rebroken')).toBe(true);
    });
    const rebrokenExprLogs = sockets[1].sentFrames.filter(
      (f) => f.type === 'console' && (f.payload as Record<string, unknown>)?.level === 'expr_error'
    );
    expect(rebrokenExprLogs).toHaveLength(1);
  });

  it('dispatches all 10 rpc_request methods to matching fastLayer_* JSX calls and rejects invalid params', async () => {
    let socket!: MockWebSocket;
    const evalCalls: string[] = [];
    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      wsFactory: () => {
        socket = new MockWebSocket();
        return socket;
      },
      evalScriptImpl: (script, cb) => {
        evalCalls.push(script);
        cb(
          JSON.stringify({
            ok: true,
            action: 'mockAction',
            durationMs: 1,
            data: { script },
            error: null
          })
        );
      }
    });

    bridge.connect();
    socket.simulateOpen();
    socket.sentFrames.length = 0;

    const rpcCases: Array<{
      method: string;
      params?: Record<string, unknown>;
      expectedScript: string;
    }> = [
      {
        method: 'get_project_tree',
        params: { compName: 'Comp_1' },
        expectedScript: 'fastLayer_getProjectTree("Comp_1")'
      },
      {
        method: 'smart_center_null',
        params: { name: 'Master_CTRL', parentSelected: false },
        expectedScript: 'fastLayer_smartCenterNull({"name":"Master_CTRL","parentSelected":false})'
      },
      {
        method: 'move_anchor_grid',
        params: { position: 'tr' },
        expectedScript: 'fastLayer_moveAnchorGrid("tr")'
      },
      {
        method: 'trim_layers_to_work_area',
        expectedScript: 'fastLayer_trimLayersToWorkArea()'
      },
      {
        method: 'batch_rename_layers',
        params: { prefix: 'Shot', startIndex: 3 },
        expectedScript: 'fastLayer_batchRenameLayers("Shot", 3)'
      },
      {
        method: 'select_layers',
        params: { compName: 'Comp_1', layerIndices: [1, 2], deselectOthers: false },
        expectedScript: 'fastLayer_selectLayers({"compName":"Comp_1","layerIndices":[1,2],"deselectOthers":false})'
      },
      {
        method: 'inspect_layer',
        params: { layerIndex: 2 },
        expectedScript: 'fastLayer_inspectLayer({"layerIndex":2})'
      },
      {
        method: 'eval_jsx',
        params: { code: '1+1', undoLabel: 'Calc' },
        expectedScript: 'fastLayer_evalJsx("1+1", "Calc")'
      },
      {
        method: 'capture_frame',
        params: { compName: 'Comp_1', time: 1.5, outputPath: '/tmp/out.png' },
        expectedScript: 'fastLayer_captureFrame({"compName":"Comp_1","time":1.5,"outputPath":"/tmp/out.png"})'
      },
      {
        method: 'scan_expression_errors',
        params: { compName: 'Comp_1' },
        expectedScript: 'fastLayer_scanExpressionErrors("Comp_1")'
      }
    ];

    for (let i = 0; i < rpcCases.length; i++) {
      const c = rpcCases[i];
      const reqId = `rpc-${i}`;
      socket.simulateMessage({
        type: 'rpc_request',
        requestId: reqId,
        method: c.method,
        ...(c.params ? { params: c.params } : {})
      });
      await vi.waitFor(() => {
        expect(socket.sentFrames.some((f) => f.type === 'rpc_response' && f.requestId === reqId)).toBe(true);
      });
      const resp = socket.sentFrames.find((f) => f.type === 'rpc_response' && f.requestId === reqId);
      expect(resp).toMatchObject({
        type: 'rpc_response',
        requestId: reqId,
        ok: true,
        data: { script: c.expectedScript }
      });
    }

    expect(evalCalls).toEqual(rpcCases.map((c) => c.expectedScript));

    // Invalid params and unsupported method
    const invalidCases = [
      { requestId: 'bad-anchor', method: 'move_anchor_grid', params: {} },
      { requestId: 'bad-rename', method: 'batch_rename_layers', params: {} },
      { requestId: 'bad-eval', method: 'eval_jsx', params: {} },
      { requestId: 'bad-method', method: 'unknown_tool', params: {} }
    ];
    for (const inv of invalidCases) {
      socket.simulateMessage({ type: 'rpc_request', ...inv });
      await vi.waitFor(() => {
        expect(socket.sentFrames.some((f) => f.type === 'rpc_response' && f.requestId === inv.requestId)).toBe(true);
      });
      const resp = socket.sentFrames.find((f) => f.type === 'rpc_response' && f.requestId === inv.requestId);
      expect(resp?.ok).toBe(false);
    }
  });

  it('serializes overlapping evalJsx, quiet auto-sync, and rpc_request calls strictly FIFO and recovers after eval failures', async () => {
    let socket!: MockWebSocket;
    let inFlight = 0;
    let maxConcurrent = 0;
    const events: string[] = [];
    const pendingCallbacks: Array<{ script: string; cb: (res: string) => void }> = [];

    const bridge = new CepMcpBridge({
      autoSyncOnConnect: true,
      wsFactory: () => {
        socket = new MockWebSocket();
        return socket;
      },
      evalScriptImpl: (script, cb) => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        events.push(`start:${script}`);

        if (script.includes('throw_sync')) {
          inFlight -= 1;
          events.push(`throw:${script}`);
          throw new Error('Sync CEP failure');
        }

        pendingCallbacks.push({
          script,
          cb: (res: string) => {
            inFlight -= 1;
            events.push(`end:${script}`);
            cb(res);
          }
        });
      }
    });

    bridge.connect();
    socket.simulateOpen();

    // Connect triggers quiet fastLayer_getProjectTree() first and it is still pending.
    expect(pendingCallbacks).toHaveLength(1);
    expect(pendingCallbacks[0].script).toBe('fastLayer_getProjectTree()');

    // Enqueue overlapping evalJsx (sync throw), rpc_request, and evalJsx while first is still in flight!
    const throwPromise = bridge.evalJsx('throw_sync()');
    socket.simulateMessage({
      type: 'rpc_request',
      requestId: 'fifo-rpc',
      method: 'trim_layers_to_work_area'
    });
    const uiPromise = bridge.evalJsx('fastLayer_moveAnchorGrid("mc")');

    // Allow microtasks from rpc_request handler to enqueue; none of the queued calls may start yet.
    await new Promise((r) => setTimeout(r, 10));
    expect(pendingCallbacks).toHaveLength(1);
    expect(maxConcurrent).toBe(1);

    // 1. Resolve fastLayer_getProjectTree() -> auto-sync finishes (activeComp null -> no scan) -> throw_sync() runs & fails -> rpc_request starts
    pendingCallbacks.shift()!.cb(
      JSON.stringify({
        ok: true,
        action: 'getProjectTree',
        durationMs: 1,
        data: { aeVersion: '25.1', bitDepth: 16, activeComp: null, comps: [] },
        error: null
      })
    );

    const throwRes = await throwPromise;
    expect(throwRes.ok).toBe(false);
    expect(throwRes.error?.message).toBe('Sync CEP failure');

    await vi.waitFor(() => {
      expect(pendingCallbacks).toHaveLength(1);
    });
    expect(pendingCallbacks[0].script).toBe('fastLayer_trimLayersToWorkArea()');
    expect(maxConcurrent).toBe(1);

    // 2. Return "EvalScript error." sentinel for rpc_request -> subsequent uiPromise still executes cleanly!
    pendingCallbacks.shift()!.cb('EvalScript error.');

    await vi.waitFor(() => {
      expect(pendingCallbacks).toHaveLength(1);
    });
    expect(pendingCallbacks[0].script).toBe('fastLayer_moveAnchorGrid("mc")');
    expect(maxConcurrent).toBe(1);

    pendingCallbacks.shift()!.cb(
      JSON.stringify({
        ok: true,
        action: 'moveAnchorGrid',
        durationMs: 2,
        data: { position: 'mc', updatedCount: 1 },
        error: null
      })
    );

    const uiRes = await uiPromise;
    expect(uiRes.ok).toBe(true);
    expect(uiRes.data).toEqual({ position: 'mc', updatedCount: 1 });
    expect(maxConcurrent).toBe(1);
    expect(events).toEqual([
      'start:fastLayer_getProjectTree()',
      'end:fastLayer_getProjectTree()',
      'start:throw_sync()',
      'throw:throw_sync()',
      'start:fastLayer_trimLayersToWorkArea()',
      'end:fastLayer_trimLayersToWorkArea()',
      'start:fastLayer_moveAnchorGrid("mc")',
      'end:fastLayer_moveAnchorGrid("mc")'
    ]);
  });

  it('emits sessionId and focused in hello/status frames and tracks window focus/blur lifecycle', () => {
    let socket!: MockWebSocket;
    const hasFocusSpy = vi.spyOn(document, 'hasFocus').mockReturnValue(true);

    try {
      const bridge = new CepMcpBridge({
        sessionId: 'panel-session-123',
        autoSyncOnConnect: false,
        wsFactory: () => {
          socket = new MockWebSocket();
          return socket;
        }
      });

      expect(bridge.getSessionId()).toBe('panel-session-123');

      bridge.connect();
      socket.simulateOpen();

      expect(socket.sentFrames).toHaveLength(1);
      expect(socket.sentFrames[0]).toMatchObject({
        type: 'hello',
        payload: {
          sessionId: 'panel-session-123',
          focused: true
        }
      });

      // window blur -> emits status with focused: false
      window.dispatchEvent(new Event('blur'));
      expect(socket.sentFrames).toHaveLength(2);
      expect(socket.sentFrames[1]).toMatchObject({
        type: 'status',
        payload: {
          sessionId: 'panel-session-123',
          focused: false
        }
      });

      // window focus -> emits status with focused: true
      window.dispatchEvent(new Event('focus'));
      expect(socket.sentFrames).toHaveLength(3);
      expect(socket.sentFrames[2]).toMatchObject({
        type: 'status',
        payload: {
          sessionId: 'panel-session-123',
          focused: true
        }
      });

      // explicit syncStatus updates focused and preserves sessionId
      bridge.syncStatus({ activeComp: 'Comp_X', focused: false });
      expect(socket.sentFrames).toHaveLength(4);
      expect(socket.sentFrames[3]).toMatchObject({
        type: 'status',
        payload: {
          sessionId: 'panel-session-123',
          focused: false,
          activeComp: 'Comp_X'
        }
      });

      // disconnect cleans up focus/blur listeners
      bridge.disconnect();
      const countAfterDisconnect = socket.sentFrames.length;
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('blur'));
      expect(socket.sentFrames).toHaveLength(countAfterDisconnect);

      // Default auto-generated sessionId when omitted
      const autoBridge = new CepMcpBridge({ autoSyncOnConnect: false });
      expect(typeof autoBridge.getSessionId()).toBe('string');
      expect(autoBridge.getSessionId().length).toBeGreaterThan(0);
    } finally {
      hasFocusSpy.mockRestore();
    }
  });

  it('executes a synchronous re-entrant evalJsx call inside evalScriptImpl strictly after the outer evalJsx finishes', async () => {
    let inFlight = 0;
    let maxConcurrent = 0;
    const events: string[] = [];
    let innerPromise: Promise<unknown> | null = null;

    const bridge = new CepMcpBridge({
      autoSyncOnConnect: false,
      evalScriptImpl: (script, cb) => {
        inFlight += 1;
        maxConcurrent = Math.max(maxConcurrent, inFlight);
        events.push(`enter:${script}`);

        if (script === 'outerOp()') {
          // Synchronous re-entrant call while outerOp() is still executing
          innerPromise = bridge.evalJsx('innerOp()');
        }

        setTimeout(() => {
          events.push(`exit:${script}`);
          inFlight -= 1;
          cb(
            JSON.stringify({
              ok: true,
              action: script,
              durationMs: 1,
              data: { script },
              error: null
            })
          );
        }, 5);
      }
    });

    const outerRes = await bridge.evalJsx('outerOp()');
    expect(outerRes.ok).toBe(true);
    expect(innerPromise).not.toBeNull();
    const innerRes = (await innerPromise!) as { ok: boolean; data: { script: string } };
    expect(innerRes.ok).toBe(true);
    expect(innerRes.data).toEqual({ script: 'innerOp()' });

    expect(maxConcurrent).toBe(1);
    expect(events).toEqual([
      'enter:outerOp()',
      'exit:outerOp()',
      'enter:innerOp()',
      'exit:innerOp()'
    ]);
  });
});
