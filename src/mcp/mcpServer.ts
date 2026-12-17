import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type { AddressInfo } from 'node:net';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import WebSocket, { WebSocketServer } from 'ws';
import { z } from 'zod';

export type AnchorGridPosition =
  | 'tl'
  | 'tc'
  | 'tr'
  | 'ml'
  | 'mc'
  | 'mr'
  | 'bl'
  | 'bc'
  | 'br'
  | 'bottom';

export interface LayerBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface AeStatusPayload {
  connected: boolean;
  aeVersion: string | null;
  activeComp: string | null;
  bitDepth: number | null;
  pluginState: 'idle' | 'busy' | 'error';
  viewport: { width: number; height: number; zoom?: number } | null;
  sessionId?: string | null;
  focused?: boolean;
  lastUpdated: string;
}

export type ConsoleLevel = 'log' | 'warn' | 'error' | 'jsx_timing' | 'expr_error';

export interface ConsoleEntry {
  id: string;
  timestamp: string;
  level: ConsoleLevel;
  source: 'react' | 'cep' | 'jsx' | 'expression';
  message: string;
  action?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

export interface ProblemEntry {
  id: string;
  timestamp: string;
  severity: 'error' | 'warning';
  source: 'react' | 'cep' | 'jsx' | 'expression';
  message: string;
  layer?: string;
  comp?: string;
  line?: number;
  action?: string;
  propertyPath?: string;
  expression?: string;
}

export interface ProjectLayerNode {
  index: number;
  name: string;
  type: string;
  selected?: boolean;
  inPoint: number;
  outPoint: number;
  enabled: boolean;
  parentIndex: number | null;
  dimensionsSeparated: boolean;
}

export interface ProjectCompNode {
  name: string;
  width: number;
  height: number;
  duration: number;
  frameRate: number;
  layers: ProjectLayerNode[];
}

export interface ProjectTreePayload {
  aeVersion: string | null;
  bitDepth: number | null;
  activeComp: string | null;
  comps: ProjectCompNode[];
}

export interface InspectedKeyframe {
  time: number;
  value: unknown;
}

export interface InspectedProperty {
  name: string;
  matchName: string;
  value: unknown;
  numKeys: number;
  keyframes: InspectedKeyframe[];
  expression: string;
  expressionEnabled: boolean;
  expressionError: string;
}

export interface InspectedEffect {
  index: number;
  name: string;
  matchName: string;
  enabled: boolean;
  properties: Array<{
    name: string;
    matchName: string;
    value: unknown;
    numKeys: number;
    expression: string;
    expressionError: string;
  }>;
}

export interface ExpressionErrorInfo {
  comp: string;
  layerIndex: number;
  layerName: string;
  propertyPath: string;
  expressionError: string;
  expression: string;
}

export interface LayerInspectPayload {
  compName: string;
  index: number;
  name: string;
  type: string;
  selected: boolean;
  enabled: boolean;
  solo: boolean;
  locked: boolean;
  shy: boolean;
  threeDLayer: boolean;
  inPoint: number;
  outPoint: number;
  startTime: number;
  parentIndex: number | null;
  dimensionsSeparated: boolean;
  bounds: LayerBounds;
  transform: Record<string, InspectedProperty>;
  effects: InspectedEffect[];
  expressions: Array<{
    propertyPath: string;
    expression: string;
    expressionEnabled: boolean;
    expressionError: string;
  }>;
}

export interface SelectLayersPayload {
  compName: string;
  selectedCount: number;
  selectedIndices: number[];
  selectedNames: string[];
}

export interface CaptureFramePayload {
  compName: string;
  time: number;
  width: number;
  height: number;
  filePath: string;
}

export interface ExpressionScanPayload {
  compName: string | null;
  scannedLayers: number;
  errors: ExpressionErrorInfo[];
}

export interface EvalJsxPayload {
  result: unknown;
}

export interface AeMcpServerOptions {
  wsPort?: number;
  wsHost?: string;
  rpcTimeoutMs?: number;
  toolTimeoutsMs?: Record<string, number>;
  maxConsoleEntries?: number;
  maxProblemEntries?: number;
}

export interface AeMcpServerController {
  mcp: McpServer;
  start(): Promise<{ wsPort: number; wsHost: string }>;
  connectStdio(customTransport?: Transport): Promise<void>;
  stop(): Promise<void>;
  getStatus(): AeStatusPayload;
  getConsoleOutput(): ConsoleEntry[];
  getProblems(): ProblemEntry[];
  callRpc<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutOverrideMs?: number
  ): Promise<T>;
  requestProjectTree(params?: { compName?: string }): Promise<ProjectTreePayload>;
}

interface PendingRpc {
  method: string;
  resolve: (data: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
  client: WebSocket;
}

interface StatusFramePayload {
  sessionId?: string | null;
  focused?: boolean;
  aeVersion?: string | null;
  activeComp?: string | null;
  bitDepth?: number | null;
  pluginState?: 'idle' | 'busy' | 'error';
  viewport?: { width: number; height: number; zoom?: number } | null;
}

interface ClientSessionInfo {
  sessionId?: string;
  focused?: boolean;
  hasActiveComp: boolean;
  lastSeenAt: number;
  lastSeenSeq: number;
  snapshot: StatusFramePayload;
}

interface ConsoleFramePayload {
  id?: string;
  level: ConsoleLevel;
  source: 'react' | 'cep' | 'jsx' | 'expression';
  message: string;
  action?: string;
  durationMs?: number;
  meta?: Record<string, unknown>;
}

interface ProblemFramePayload {
  id?: string;
  severity: 'error' | 'warning';
  source: 'react' | 'cep' | 'jsx' | 'expression';
  message: string;
  layer?: string;
  comp?: string;
  line?: number;
  action?: string;
  propertyPath?: string;
  expression?: string;
}

type IncomingWireFrame =
  | {
      type: 'hello' | 'status';
      timestamp?: string;
      payload?: StatusFramePayload;
    }
  | {
      type: 'console';
      timestamp?: string;
      payload?: ConsoleFramePayload;
    }
  | {
      type: 'problem';
      timestamp?: string;
      payload?: ProblemFramePayload;
    }
  | {
      type: 'rpc_response';
      requestId?: string;
      ok?: boolean;
      data?: unknown;
      error?: string;
    };

type TextOrImageContent =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

const ANCHOR_POSITIONS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br', 'bottom'] as const;

export const DEFAULT_TOOL_TIMEOUTS_MS: Readonly<Record<string, number>> = {
  capture_frame: 30000,
  eval_jsx: 30000
};
const DEFAULT_RPC_TIMEOUT_MS = 5000;

export function isAllowedWebSocketOrigin(rawOrigin: string | undefined): boolean {
  if (rawOrigin === undefined) return true;
  const trimmed = rawOrigin.trim().toLowerCase();
  return trimmed === '' || trimmed === 'null' || trimmed.startsWith('file://');
}

function logInternalError(context: string, err: unknown): void {
  const detail = err instanceof Error ? err.stack || err.message : String(err);
  process.stderr.write(`[ae-mcp] ${context}: ${detail}\n`);
}

function isEpipeError(err: unknown): boolean {
  return (
    typeof err === 'object' &&
    err !== null &&
    'code' in err &&
    (err as { code?: unknown }).code === 'EPIPE'
  );
}

function pushBounded<T>(buffer: T[], item: T, maxSize: number): void {
  if (maxSize <= 0) return;
  buffer.push(item);
  if (buffer.length > maxSize) {
    buffer.splice(0, buffer.length - maxSize);
  }
}

export function createAeMcpServer(options: AeMcpServerOptions = {}): AeMcpServerController {
  const envPort = Number(process.env.AE_MCP_WS_PORT ?? 8765);
  const configuredPort =
    options.wsPort !== undefined ? options.wsPort : Number.isFinite(envPort) ? envPort : 8765;
  const wsHost = options.wsHost ?? '127.0.0.1';
  const maxConsoleEntries = options.maxConsoleEntries ?? 500;
  const maxProblemEntries = options.maxProblemEntries ?? 200;

  let status: AeStatusPayload = {
    connected: false,
    aeVersion: null,
    activeComp: null,
    bitDepth: null,
    pluginState: 'idle',
    viewport: null,
    sessionId: null,
    focused: false,
    lastUpdated: new Date().toISOString()
  };

  const consoleOutput: ConsoleEntry[] = [];
  const problems: ProblemEntry[] = [];
  const clients = new Set<WebSocket>();
  const sessions = new Map<WebSocket, ClientSessionInfo>();
  const pendingRpcs = new Map<string, PendingRpc>();

  let activeClient: WebSocket | null = null;
  let sessionSeq = 0;
  let wss: WebSocketServer | null = null;
  let boundPort: number | null = null;
  let stdioConnected = false;
  let stoppingPromise: Promise<void> | null = null;

  const mcp = new McpServer({
    name: 'ae-productivity-mcp',
    version: '1.0.0'
  });

  function getStatus(): AeStatusPayload {
    return {
      ...status,
      viewport: status.viewport ? { ...status.viewport } : null
    };
  }

  function getConsoleOutput(): ConsoleEntry[] {
    return consoleOutput.slice();
  }

  function getProblems(): ProblemEntry[] {
    return problems.slice();
  }

  function resolveRpcTimeoutMs(method: string, timeoutOverrideMs?: number): number {
    if (timeoutOverrideMs !== undefined) {
      return timeoutOverrideMs;
    }
    if (
      options.toolTimeoutsMs &&
      Object.prototype.hasOwnProperty.call(options.toolTimeoutsMs, method) &&
      options.toolTimeoutsMs[method] !== undefined
    ) {
      return options.toolTimeoutsMs[method];
    }
    if (options.rpcTimeoutMs !== undefined) {
      return options.rpcTimeoutMs;
    }
    if (Object.prototype.hasOwnProperty.call(DEFAULT_TOOL_TIMEOUTS_MS, method)) {
      return DEFAULT_TOOL_TIMEOUTS_MS[method];
    }
    return DEFAULT_RPC_TIMEOUT_MS;
  }

  function applySnapshotToStatus(snapshot: StatusFramePayload, timestamp?: string): void {
    status = {
      connected: true,
      aeVersion: snapshot.aeVersion ?? null,
      activeComp: snapshot.activeComp ?? null,
      bitDepth: snapshot.bitDepth ?? null,
      pluginState: snapshot.pluginState ?? 'idle',
      viewport: snapshot.viewport ?? null,
      sessionId: snapshot.sessionId ?? null,
      ...(snapshot.focused !== undefined ? { focused: snapshot.focused } : {}),
      lastUpdated: timestamp || new Date().toISOString()
    };
  }

  function handleSessionStatusFrame(
    ws: WebSocket,
    payload: StatusFramePayload | undefined,
    timestamp?: string
  ): void {
    const existing = sessions.get(ws);
    const prevSnapshot = existing?.snapshot ?? {};
    const nextSnapshot: StatusFramePayload = {
      ...prevSnapshot,
      ...(payload?.sessionId !== undefined ? { sessionId: payload.sessionId } : {}),
      ...(payload?.focused !== undefined ? { focused: payload.focused } : {}),
      ...(payload?.aeVersion !== undefined ? { aeVersion: payload.aeVersion } : {}),
      ...(payload?.activeComp !== undefined ? { activeComp: payload.activeComp } : {}),
      ...(payload?.bitDepth !== undefined ? { bitDepth: payload.bitDepth } : {}),
      ...(payload?.pluginState !== undefined ? { pluginState: payload.pluginState } : {}),
      ...(payload?.viewport !== undefined ? { viewport: payload.viewport } : {})
    };

    const incomingSessionId =
      payload?.sessionId !== undefined
        ? typeof payload.sessionId === 'string'
          ? payload.sessionId
          : undefined
        : existing?.sessionId;
    const focused =
      payload?.focused !== undefined ? Boolean(payload.focused) : existing?.focused;
    const hasActiveComp = Boolean(nextSnapshot.activeComp);

    const updatedInfo: ClientSessionInfo = {
      ...(incomingSessionId !== undefined ? { sessionId: incomingSessionId } : {}),
      ...(focused !== undefined ? { focused } : {}),
      hasActiveComp,
      lastSeenAt: Date.now(),
      lastSeenSeq: ++sessionSeq,
      snapshot: nextSnapshot
    };
    sessions.set(ws, updatedInfo);

    let shouldPromote = false;
    if (!activeClient || activeClient.readyState !== WebSocket.OPEN) {
      shouldPromote = true;
    } else if (ws === activeClient) {
      shouldPromote = true;
    } else {
      const cur = sessions.get(activeClient);
      if (incomingSessionId === undefined) {
        shouldPromote = true;
      } else if (cur?.sessionId === incomingSessionId) {
        shouldPromote = true;
      } else if (
        payload?.focused === true ||
        (Boolean(payload?.activeComp) && !cur?.focused && !cur?.hasActiveComp)
      ) {
        shouldPromote = true;
      }
    }

    if (shouldPromote) {
      activeClient = ws;
      applySnapshotToStatus(nextSnapshot, timestamp);
    }
  }

  function selectBestFallbackSession(): [WebSocket, ClientSessionInfo] | null {
    let best: [WebSocket, ClientSessionInfo] | null = null;
    for (const [candidateWs, info] of sessions.entries()) {
      if (candidateWs.readyState !== WebSocket.OPEN) continue;
      if (!best) {
        best = [candidateWs, info];
        continue;
      }
      const bestInfo = best[1];
      const candFocused = info.focused === true ? 1 : 0;
      const bestFocused = bestInfo.focused === true ? 1 : 0;
      if (candFocused !== bestFocused) {
        if (candFocused > bestFocused) best = [candidateWs, info];
        continue;
      }
      const candHasComp = info.hasActiveComp ? 1 : 0;
      const bestHasComp = bestInfo.hasActiveComp ? 1 : 0;
      if (candHasComp !== bestHasComp) {
        if (candHasComp > bestHasComp) best = [candidateWs, info];
        continue;
      }
      if (
        info.lastSeenAt > bestInfo.lastSeenAt ||
        (info.lastSeenAt === bestInfo.lastSeenAt && info.lastSeenSeq > bestInfo.lastSeenSeq)
      ) {
        best = [candidateWs, info];
      }
    }
    return best;
  }

  function appendConsoleEntry(payload: ConsoleFramePayload, timestamp?: string): void {
    const entryTimestamp = timestamp || new Date().toISOString();
    const entry: ConsoleEntry = {
      id: payload.id || randomUUID(),
      timestamp: entryTimestamp,
      level: payload.level,
      source: payload.source,
      message: String(payload.message ?? ''),
      ...(payload.action !== undefined ? { action: payload.action } : {}),
      ...(payload.durationMs !== undefined ? { durationMs: payload.durationMs } : {}),
      ...(payload.meta !== undefined ? { meta: payload.meta } : {})
    };
    pushBounded(consoleOutput, entry, maxConsoleEntries);

    // Mirror error and expression-error console logs into ae://console/problems.
    if (entry.level === 'error' || entry.level === 'expr_error') {
      const meta = entry.meta;
      const derivedProblem: ProblemEntry = {
        id: randomUUID(),
        timestamp: entry.timestamp,
        severity: 'error',
        source: entry.source,
        message: entry.message,
        ...(typeof meta?.layer === 'string' ? { layer: meta.layer } : {}),
        ...(typeof meta?.comp === 'string' ? { comp: meta.comp } : {}),
        ...(typeof meta?.line === 'number' ? { line: meta.line } : {}),
        ...(entry.action !== undefined ? { action: entry.action } : {}),
        ...(typeof meta?.propertyPath === 'string' ? { propertyPath: meta.propertyPath } : {}),
        ...(typeof meta?.expression === 'string' ? { expression: meta.expression } : {})
      };
      pushBounded(problems, derivedProblem, maxProblemEntries);
    }
  }

  function appendProblemEntry(payload: ProblemFramePayload, timestamp?: string): void {
    const entry: ProblemEntry = {
      id: payload.id || randomUUID(),
      timestamp: timestamp || new Date().toISOString(),
      severity: payload.severity,
      source: payload.source,
      message: String(payload.message ?? ''),
      ...(payload.layer !== undefined ? { layer: payload.layer } : {}),
      ...(payload.comp !== undefined ? { comp: payload.comp } : {}),
      ...(payload.line !== undefined ? { line: payload.line } : {}),
      ...(payload.action !== undefined ? { action: payload.action } : {}),
      ...(payload.propertyPath !== undefined ? { propertyPath: payload.propertyPath } : {}),
      ...(payload.expression !== undefined ? { expression: payload.expression } : {})
    };
    pushBounded(problems, entry, maxProblemEntries);
  }

  function handleIncomingFrame(ws: WebSocket, raw: WebSocket.RawData): void {
    let parsed: unknown;
    try {
      const text = typeof raw === 'string' ? raw : raw.toString('utf8');
      parsed = JSON.parse(text);
    } catch (err) {
      logInternalError('Ignoring malformed WebSocket JSON frame', err);
      return;
    }

    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      logInternalError('Ignoring non-object WebSocket frame', typeof parsed);
      return;
    }

    const frame = parsed as IncomingWireFrame;
    switch (frame.type) {
      case 'hello':
      case 'status': {
        handleSessionStatusFrame(ws, frame.payload, frame.timestamp);
        break;
      }
      case 'console': {
        if (!frame.payload || typeof frame.payload.message !== 'string') {
          logInternalError('Ignoring invalid console frame payload', frame);
          return;
        }
        appendConsoleEntry(frame.payload, frame.timestamp);
        break;
      }
      case 'problem': {
        if (!frame.payload || typeof frame.payload.message !== 'string') {
          logInternalError('Ignoring invalid problem frame payload', frame);
          return;
        }
        appendProblemEntry(frame.payload, frame.timestamp);
        break;
      }
      case 'rpc_response': {
        if (!frame.requestId) return;
        const pending = pendingRpcs.get(frame.requestId);
        if (!pending) return;
        clearTimeout(pending.timer);
        pendingRpcs.delete(frame.requestId);
        if (frame.ok === true) {
          pending.resolve(frame.data);
        } else {
          pending.reject(new Error(frame.error || `RPC failed for ${pending.method}`));
        }
        break;
      }
      default: {
        logInternalError('Ignoring unknown WebSocket frame type', (parsed as { type?: unknown }).type);
        break;
      }
    }
  }

  function callRpc<T = unknown>(
    method: string,
    params?: Record<string, unknown>,
    timeoutOverrideMs?: number
  ): Promise<T> {
    const client = activeClient;
    if (!client || client.readyState !== WebSocket.OPEN) {
      return Promise.reject(new Error('CEP bridge not connected'));
    }

    const requestId = randomUUID();
    const timeoutMs = resolveRpcTimeoutMs(method, timeoutOverrideMs);
    const requestFrame = {
      type: 'rpc_request',
      requestId,
      method,
      ...(params !== undefined ? { params } : {})
    };

    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        if (pendingRpcs.delete(requestId)) {
          reject(new Error(`RPC timeout waiting for ${method} (${timeoutMs}ms)`));
        }
      }, timeoutMs);

      pendingRpcs.set(requestId, {
        method,
        resolve: (data) => resolve(data as T),
        reject,
        timer,
        client
      });

      try {
        client.send(JSON.stringify(requestFrame), (sendErr) => {
          if (sendErr) {
            const pending = pendingRpcs.get(requestId);
            if (pending) {
              clearTimeout(pending.timer);
              pendingRpcs.delete(requestId);
              reject(sendErr);
            }
          }
        });
      } catch (err) {
        const pending = pendingRpcs.get(requestId);
        if (pending) {
          clearTimeout(pending.timer);
          pendingRpcs.delete(requestId);
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  function requestProjectTree(params?: { compName?: string }): Promise<ProjectTreePayload> {
    return callRpc<ProjectTreePayload>('get_project_tree', params);
  }

  async function runRpcTool(
    method: string,
    params?: Record<string, unknown>
  ): Promise<{ isError?: boolean; content: Array<{ type: 'text'; text: string }> }> {
    try {
      const payload = await callRpc<unknown>(method, params);
      return {
        content: [
          {
            type: 'text',
            text: JSON.stringify(payload)
          }
        ]
      };
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      return {
        isError: true,
        content: [
          {
            type: 'text',
            text: message
          }
        ]
      };
    }
  }

  mcp.registerResource(
    'ae-status',
    'ae://status',
    {
      title: 'After Effects Status',
      description: 'Live After Effects version, active composition, bit depth, and CEP connection state',
      mimeType: 'application/json'
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(getStatus())
        }
      ]
    })
  );

  mcp.registerResource(
    'ae-console-output',
    'ae://console/output',
    {
      title: 'AE Debug Console Output',
      description: 'FIFO-bounded stream of React, CEP, ExtendScript timing, and expression logs',
      mimeType: 'application/json'
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(getConsoleOutput())
        }
      ]
    })
  );

  mcp.registerResource(
    'ae-console-problems',
    'ae://console/problems',
    {
      title: 'AE Debug Problems',
      description: 'FIFO-bounded stream of errors, ExtendScript failures, and expression errors',
      mimeType: 'application/json'
    },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: 'application/json',
          text: JSON.stringify(getProblems())
        }
      ]
    })
  );

  mcp.registerTool(
    'get_project_tree',
    {
      title: 'Get After Effects Project Tree',
      description: 'Query live After Effects compositions, layer hierarchy, selection, and dimensionsSeparated state via CEP',
      inputSchema: {
        compName: z.string().optional().describe('Optional composition name filter')
      }
    },
    async ({ compName }) =>
      runRpcTool('get_project_tree', compName !== undefined ? { compName } : undefined)
  );

  mcp.registerTool(
    'smart_center_null',
    {
      title: 'Smart Center Null',
      description: 'Create a null layer at the visual centroid of selected layers and optionally parent them to it',
      inputSchema: {
        name: z.string().optional().describe('Optional name for the created null (default CTRL_Null)'),
        parentSelected: z.boolean().optional().describe('Parent selected layers to the created null (default true)')
      }
    },
    async ({ name, parentSelected }) => {
      const params: Record<string, unknown> = {};
      if (name !== undefined) params.name = name;
      if (parentSelected !== undefined) params.parentSelected = parentSelected;
      return runRpcTool('smart_center_null', Object.keys(params).length > 0 ? params : undefined);
    }
  );

  mcp.registerTool(
    'move_anchor_grid',
    {
      title: 'Move Anchor Point (9-Grid)',
      description: 'Move the anchor point of selected layers to a 9-grid position while compensating position in world space',
      inputSchema: {
        position: z.enum(ANCHOR_POSITIONS).describe('Target anchor position: tl, tc, tr, ml, mc, mr, bl, bc, br, or bottom')
      }
    },
    async ({ position }) => runRpcTool('move_anchor_grid', { position })
  );

  mcp.registerTool(
    'trim_layers_to_work_area',
    {
      title: 'Trim Layers to Work Area',
      description: 'Trim selected layers in/out points to match the active composition work area',
      inputSchema: {}
    },
    async () => runRpcTool('trim_layers_to_work_area')
  );

  mcp.registerTool(
    'batch_rename_layers',
    {
      title: 'Batch Rename Selected Layers',
      description: 'Rename selected layers sequentially as prefix_01, prefix_02, ...',
      inputSchema: {
        prefix: z.string().min(1).describe('Non-empty rename prefix'),
        startIndex: z.number().int().optional().describe('Optional starting number (default 1)')
      }
    },
    async ({ prefix, startIndex }) => {
      const params: Record<string, unknown> = { prefix };
      if (startIndex !== undefined) params.startIndex = startIndex;
      return runRpcTool('batch_rename_layers', params);
    }
  );

  mcp.registerTool(
    'select_layers',
    {
      title: 'Select Layers',
      description: 'Select layers in an After Effects composition by 1-based index or exact name',
      inputSchema: {
        compName: z.string().optional().describe('Optional target composition name (defaults to active comp)'),
        layerIndices: z.array(z.number().int().min(1)).optional().describe('1-based layer indices to select'),
        layerNames: z.array(z.string()).optional().describe('Exact layer names to select'),
        deselectOthers: z.boolean().optional().describe('Deselect other layers before selecting (default true)')
      }
    },
    async ({ compName, layerIndices, layerNames, deselectOthers }) => {
      const params: Record<string, unknown> = {};
      if (compName !== undefined) params.compName = compName;
      if (layerIndices !== undefined) params.layerIndices = layerIndices;
      if (layerNames !== undefined) params.layerNames = layerNames;
      if (deselectOthers !== undefined) params.deselectOthers = deselectOthers;
      return runRpcTool('select_layers', Object.keys(params).length > 0 ? params : undefined);
    }
  );

  mcp.registerTool(
    'inspect_layer',
    {
      title: 'Inspect Layer',
      description: 'Inspect layer transform properties, keyframes, effects, bounds, and expressions',
      inputSchema: {
        compName: z.string().optional().describe('Optional composition name (defaults to active comp)'),
        layerIndex: z.number().int().min(1).optional().describe('1-based layer index to inspect'),
        layerName: z.string().optional().describe('Exact layer name to inspect')
      }
    },
    async ({ compName, layerIndex, layerName }) => {
      const params: Record<string, unknown> = {};
      if (compName !== undefined) params.compName = compName;
      if (layerIndex !== undefined) params.layerIndex = layerIndex;
      if (layerName !== undefined) params.layerName = layerName;
      return runRpcTool('inspect_layer', Object.keys(params).length > 0 ? params : undefined);
    }
  );

  mcp.registerTool(
    'eval_jsx',
    {
      title: 'Evaluate ExtendScript (JSX)',
      description: 'Execute ES3 ExtendScript code inside After Effects wrapped in a single undo group',
      inputSchema: {
        code: z.string().min(1).describe('ExtendScript expression or statement block (receives app and activeComp)'),
        undoLabel: z.string().optional().describe('Optional undo group label')
      }
    },
    async ({ code, undoLabel }) => {
      const params: Record<string, unknown> = { code };
      if (undoLabel !== undefined) params.undoLabel = undoLabel;
      return runRpcTool('eval_jsx', params);
    }
  );

  mcp.registerTool(
    'capture_frame',
    {
      title: 'Capture Composition Frame',
      description: 'Render a composition frame to PNG via saveFrameToPng and optionally return it inline as base64',
      inputSchema: {
        compName: z.string().optional().describe('Optional composition name (defaults to active comp)'),
        time: z.number().min(0).optional().describe('Optional time in seconds (defaults to current comp time)'),
        outputPath: z.string().optional().describe('Optional output PNG file path (temp file created and cleaned up when omitted)'),
        returnBase64: z.boolean().optional().describe('Return PNG image content block when true (default true)')
      }
    },
    async ({ compName, time, outputPath, returnBase64 }) => {
      let generatedTempPath: string | null = null;
      let targetOutputPath = outputPath;

      if (!targetOutputPath) {
        const tempDir = path.join(os.tmpdir(), 'ae-mcp-frames');
        await fs.promises.mkdir(tempDir, { recursive: true });
        generatedTempPath = path.join(tempDir, `frame-${randomUUID()}.png`);
        targetOutputPath = generatedTempPath;
      }

      const rpcParams: Record<string, unknown> = {
        outputPath: targetOutputPath
      };
      if (compName !== undefined) rpcParams.compName = compName;
      if (time !== undefined) rpcParams.time = time;

      try {
        const payload = await callRpc<CaptureFramePayload>('capture_frame', rpcParams);
        const content: TextOrImageContent[] = [
          {
            type: 'text',
            text: JSON.stringify(payload)
          }
        ];

        if (returnBase64 !== false) {
          const fileToRead =
            payload && typeof payload.filePath === 'string' && payload.filePath.length > 0
              ? payload.filePath
              : targetOutputPath;
          try {
            const pngBuffer = await fs.promises.readFile(fileToRead);
            if (pngBuffer.length > 0) {
              content.push({
                type: 'image',
                data: pngBuffer.toString('base64'),
                mimeType: 'image/png'
              });
            }
          } catch (readErr) {
            logInternalError('Unable to read captured frame PNG for base64 response', readErr);
          }
        }

        return { content };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        return {
          isError: true,
          content: [
            {
              type: 'text',
              text: message
            }
          ]
        };
      } finally {
        if (generatedTempPath) {
          await fs.promises.unlink(generatedTempPath).catch(() => {});
        }
      }
    }
  );

  mcp.registerTool(
    'scan_expression_errors',
    {
      title: 'Scan Expression Errors',
      description: 'Walk layers and properties in a composition to find active ExtendScript expression errors',
      inputSchema: {
        compName: z.string().optional().describe('Optional composition name (defaults to active comp)')
      }
    },
    async ({ compName }) =>
      runRpcTool('scan_expression_errors', compName !== undefined ? { compName } : undefined)
  );

  async function start(): Promise<{ wsPort: number; wsHost: string }> {
    if (wss && boundPort !== null) {
      return { wsPort: boundPort, wsHost };
    }

    const server = new WebSocketServer({
      host: wsHost,
      port: configuredPort,
      verifyClient: (info, cb) => {
        const rawOrigin = info.req.headers.origin;
        if (isAllowedWebSocketOrigin(rawOrigin)) {
          cb(true);
          return;
        }
        logInternalError('Rejected WebSocket connection from disallowed Origin', rawOrigin);
        cb(false, 403, 'Forbidden WebSocket Origin');
      }
    });
    wss = server;

    server.on('connection', (ws) => {
      clients.add(ws);
      sessions.set(ws, {
        hasActiveComp: false,
        lastSeenAt: Date.now(),
        lastSeenSeq: ++sessionSeq,
        snapshot: {}
      });
      if (!activeClient || activeClient.readyState !== WebSocket.OPEN) {
        activeClient = ws;
      }

      ws.on('message', (raw) => {
        handleIncomingFrame(ws, raw);
      });

      ws.on('error', (err) => {
        logInternalError('WebSocket client error', err);
      });

      ws.on('close', () => {
        clients.delete(ws);
        sessions.delete(ws);

        for (const [reqId, pending] of pendingRpcs.entries()) {
          if (pending.client === ws) {
            clearTimeout(pending.timer);
            pendingRpcs.delete(reqId);
            pending.reject(new Error('CEP bridge disconnected'));
          }
        }

        // Fail over to best remaining open session or mark disconnected if none remain.
        if (ws === activeClient) {
          const fallback = selectBestFallbackSession();
          if (fallback) {
            const [fallbackWs, fallbackInfo] = fallback;
            activeClient = fallbackWs;
            applySnapshotToStatus(fallbackInfo.snapshot);
          } else {
            activeClient = null;
            status = {
              ...status,
              connected: false,
              sessionId: null,
              focused: false,
              lastUpdated: new Date().toISOString()
            };
          }
        }
      });
    });

    server.on('error', (err) => {
      logInternalError('WebSocketServer error', err);
    });

    await new Promise<void>((resolve, reject) => {
      const onListening = () => {
        server.off('error', onStartupError);
        const addr = server.address() as AddressInfo | null;
        boundPort = addr ? addr.port : configuredPort;
        resolve();
      };
      const onStartupError = (err: Error) => {
        server.off('listening', onListening);
        reject(err);
      };
      server.once('listening', onListening);
      server.once('error', onStartupError);
    });

    return { wsPort: boundPort ?? configuredPort, wsHost };
  }

  async function connectStdio(customTransport?: Transport): Promise<void> {
    if (stdioConnected) return;
    const transport = customTransport ?? new StdioServerTransport();
    const prevOnClose = transport.onclose;
    transport.onclose = () => {
      prevOnClose?.();
      void stop();
    };
    await mcp.connect(transport);
    stdioConnected = true;
  }

  async function performStop(): Promise<void> {
    for (const [reqId, pending] of pendingRpcs.entries()) {
      clearTimeout(pending.timer);
      pendingRpcs.delete(reqId);
      pending.reject(new Error('MCP server stopped'));
    }

    for (const client of clients) {
      try {
        client.terminate();
      } catch (err) {
        logInternalError('Failed terminating WebSocket client', err);
      }
    }
    clients.clear();
    sessions.clear();
    activeClient = null;
    status = {
      ...status,
      connected: false,
      sessionId: null,
      focused: false,
      lastUpdated: new Date().toISOString()
    };

    const currentWss = wss;
    wss = null;
    boundPort = null;

    if (currentWss) {
      await new Promise<void>((resolve) => {
        currentWss.close((err) => {
          if (err) logInternalError('WebSocketServer close error', err);
          resolve();
        });
      });
    }

    try {
      await mcp.close();
    } catch (err) {
      logInternalError('MCP server close error', err);
    }
    stdioConnected = false;
  }

  function stop(): Promise<void> {
    if (stoppingPromise) {
      return stoppingPromise;
    }
    stoppingPromise = performStop().finally(() => {
      stoppingPromise = null;
    });
    return stoppingPromise;
  }

  return {
    mcp,
    start,
    connectStdio,
    stop,
    getStatus,
    getConsoleOutput,
    getProblems,
    callRpc,
    requestProjectTree
  };
}

export interface ProcessShutdownHooks {
  stdin?: NodeJS.EventEmitter;
  stdout?: NodeJS.EventEmitter;
  proc?: NodeJS.EventEmitter;
  exit?: (code: number) => void;
  forceExitTimeoutMs?: number;
}

/**
 * Installs idempotent signal, stdin EOF/close/error, and stdout EPIPE shutdown handlers
 * so the Node MCP server releases its WebSocket port promptly when the client exits.
 */
export function installProcessShutdownHandlers(
  controller: AeMcpServerController,
  hooks: ProcessShutdownHooks = {}
): () => Promise<void> {
  const stdin = hooks.stdin ?? process.stdin;
  const stdout = hooks.stdout ?? process.stdout;
  const proc = hooks.proc ?? process;
  const exit = hooks.exit ?? ((code: number) => process.exit(code));
  const forceExitTimeoutMs = hooks.forceExitTimeoutMs ?? 1500;

  let shutdownPromise: Promise<void> | null = null;

  const shutdown = (): Promise<void> => {
    if (shutdownPromise) {
      return shutdownPromise;
    }

    const fallbackTimer = setTimeout(() => {
      logInternalError('Forced exit after shutdown timeout', `${forceExitTimeoutMs}ms`);
      exit(0);
    }, forceExitTimeoutMs);
    if (typeof fallbackTimer.unref === 'function') {
      fallbackTimer.unref();
    }

    shutdownPromise = controller
      .stop()
      .then(() => {
        clearTimeout(fallbackTimer);
        exit(0);
      })
      .catch((err) => {
        clearTimeout(fallbackTimer);
        logInternalError('Error during shutdown', err);
        exit(1);
      });

    return shutdownPromise;
  };

  proc.once('SIGINT', () => void shutdown());
  proc.once('SIGTERM', () => void shutdown());
  stdin.once('end', () => void shutdown());
  stdin.once('close', () => void shutdown());
  stdin.once('error', (err) => {
    if (!isEpipeError(err)) {
      logInternalError('stdin error', err);
    }
    void shutdown();
  });
  stdout.on('error', (err) => {
    if (isEpipeError(err)) {
      void shutdown();
    } else {
      logInternalError('stdout error', err);
    }
  });

  return shutdown;
}

function isMainModule(): boolean {
  if (process.env.AE_MCP_AUTOSTART === '1') {
    return true;
  }
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    return import.meta.url === pathToFileURL(path.resolve(entry)).href;
  } catch {
    return false;
  }
}

if (isMainModule()) {
  const controller = createAeMcpServer();
  installProcessShutdownHandlers(controller);

  controller
    .start()
    .then(() => controller.connectStdio())
    .catch((err) => {
      logInternalError('Fatal startup failure', err);
      process.exit(1);
    });
}
