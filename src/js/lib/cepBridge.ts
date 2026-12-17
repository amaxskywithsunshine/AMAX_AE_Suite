export interface EvalErrorInfo {
  message: string;
  name?: string;
  line?: number;
}

export interface EvalResult<T = unknown> {
  ok: boolean;
  action: string;
  durationMs: number;
  data: T | null;
  error: EvalErrorInfo | null;
}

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

export interface AeViewportInfo {
  width: number;
  height: number;
  zoom?: number;
}

export interface AeStatusPayload {
  connected: boolean;
  aeVersion: string | null;
  activeComp: string | null;
  bitDepth: number | null;
  pluginState: 'idle' | 'busy' | 'error';
  viewport: AeViewportInfo | null;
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

export type ConnectionStatus = 'connected' | 'connecting' | 'disconnected';

export interface StatusFramePayload {
  aeVersion?: string | null;
  activeComp?: string | null;
  bitDepth?: number | null;
  pluginState?: 'idle' | 'busy' | 'error';
  viewport?: AeViewportInfo | null;
  sessionId?: string | null;
  focused?: boolean;
}

export interface WsLike {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  onopen?: ((event: unknown) => void) | null;
  onmessage?: ((event: { data: unknown }) => void) | null;
  onerror?: ((event: unknown) => void) | null;
  onclose?: ((event: unknown) => void) | null;
  addEventListener?: (type: string, listener: (event: unknown) => void) => void;
}

export type EvalScriptFn = (script: string, callback: (result: string) => void) => void;

export interface CepMcpBridgeOptions {
  wsUrl?: string;
  wsFactory?: (url: string) => WsLike;
  evalScriptImpl?: EvalScriptFn;
  reconnectIntervalMs?: number;
  autoSyncOnConnect?: boolean;
  sessionId?: string;
}

interface AdobeCepGlobal {
  evalScript?: EvalScriptFn;
}

interface CsInterfaceConstructor {
  new (): { evalScript: EvalScriptFn };
}

declare global {
  interface Window {
    __adobe_cep__?: AdobeCepGlobal;
    CSInterface?: CsInterfaceConstructor;
  }
}

const DEFAULT_WS_URL = 'ws://127.0.0.1:8765';
const WS_OPEN = 1;

function nowMs(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidProjectTreePayload(value: unknown): value is ProjectTreePayload {
  return isRecord(value) && 'activeComp' in value && Array.isArray(value.comps);
}

function isValidExpressionScanPayload(value: unknown): value is ExpressionScanPayload {
  return isRecord(value) && Array.isArray(value.errors);
}

function inferActionName(script: string): string {
  const match = /^\s*([a-zA-Z0-9_$.]+)\s*\(/.exec(script);
  return match ? match[1] : 'evalJsx';
}

function defaultViewport(): AeViewportInfo | null {
  if (typeof window === 'undefined') {
    return null;
  }
  return {
    width: window.innerWidth,
    height: window.innerHeight
  };
}

/**
 * Generates a unique per-instance session identifier for multi-window AE session tracking.
 */
function generateSessionId(): string {
  if (typeof globalThis !== 'undefined' && typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  return `session-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function initialFocusState(): boolean {
  if (typeof document !== 'undefined' && typeof document.hasFocus === 'function') {
    return document.hasFocus();
  }
  return false;
}

/**
 * Parses a raw string returned by CEP evalScript into an EvalResult<T>.
 * Returns either a structured EvalResult or a descriptive failure reason.
 */
function parseRawEvalResult<T>(
  rawResult: string,
  fallbackAction: string,
  elapsedMs: number
): { result: EvalResult<T>; parseFailureName?: string } {
  if (typeof rawResult !== 'string') {
    return {
      result: {
        ok: false,
        action: fallbackAction,
        durationMs: elapsedMs,
        data: null,
        error: { message: 'Empty or non-string ExtendScript response', name: 'EvalScriptError' }
      },
      parseFailureName: 'EvalScriptError'
    };
  }

  const trimmed = rawResult.trim();
  // Adobe CEP returns the literal string "EvalScript error." when ExtendScript throws uncaught.
  if (trimmed === '' || trimmed === 'EvalScript error.') {
    const message =
      trimmed === 'EvalScript error.' ? 'EvalScript error.' : 'Empty ExtendScript response';
    return {
      result: {
        ok: false,
        action: fallbackAction,
        durationMs: elapsedMs,
        data: null,
        error: { message, name: 'EvalScriptError' }
      },
      parseFailureName: 'EvalScriptError'
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return {
      result: {
        ok: false,
        action: fallbackAction,
        durationMs: elapsedMs,
        data: null,
        error: {
          message: `Unparseable ExtendScript JSON payload: ${trimmed.slice(0, 120)}`,
          name: 'EvalParseError'
        }
      },
      parseFailureName: 'EvalParseError'
    };
  }

  if (!isRecord(parsed) || typeof parsed.ok !== 'boolean') {
    return {
      result: {
        ok: false,
        action: fallbackAction,
        durationMs: elapsedMs,
        data: null,
        error: { message: 'Invalid EvalResult payload shape from ExtendScript', name: 'EvalResultShapeError' }
      },
      parseFailureName: 'EvalResultShapeError'
    };
  }

  const resolvedAction =
    typeof parsed.action === 'string' && parsed.action.length > 0 ? parsed.action : fallbackAction;
  const durationMs = typeof parsed.durationMs === 'number' ? parsed.durationMs : elapsedMs;

  return {
    result: {
      ok: parsed.ok,
      action: resolvedAction,
      durationMs,
      data: ('data' in parsed ? parsed.data : null) as T | null,
      error: isRecord(parsed.error)
        ? {
            message:
              typeof parsed.error.message === 'string' ? parsed.error.message : 'ExtendScript error',
            name: typeof parsed.error.name === 'string' ? parsed.error.name : undefined,
            line: typeof parsed.error.line === 'number' ? parsed.error.line : undefined
          }
        : null
    }
  };
}

/**
 * Picks only defined keys matching the allowed schema before forwarding RPC options to ExtendScript.
 */
function pickOptionalRecord(
  params: Record<string, unknown> | undefined,
  keys: readonly string[]
): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (!params) {
    return out;
  }
  for (const key of keys) {
    if (params[key] !== undefined) {
      out[key] = params[key];
    }
  }
  return out;
}

/**
 * CEP WebSocket & ExtendScript bridge connecting the React panel to the Node MCP server.
 */
export class CepMcpBridge {
  private readonly wsUrl: string;
  private readonly wsFactory?: (url: string) => WsLike;
  private readonly evalScriptImpl?: EvalScriptFn;
  private readonly reconnectIntervalMs: number;
  private readonly autoSyncOnConnect: boolean;
  private readonly sessionId: string;
  private focused: boolean;
  private focusListenersAttached = false;
  private ws: WsLike | null = null;
  private status: ConnectionStatus = 'disconnected';
  private shouldReconnect = false;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly listeners = new Set<(status: ConnectionStatus) => void>();
  private readonly reportedExprErrors = new Set<string>();
  private csInterfaceInstance: { evalScript: EvalScriptFn } | null = null;
  // Serializes all ExtendScript calls (UI clicks, quiet auto-sync, MCP RPCs) strictly FIFO.
  private evalQueue: Promise<void> = Promise.resolve();
  private evalPendingCount = 0;
  private lastStatus: StatusFramePayload;

  constructor(options: CepMcpBridgeOptions = {}) {
    this.wsUrl = options.wsUrl ?? DEFAULT_WS_URL;
    this.wsFactory = options.wsFactory;
    this.evalScriptImpl = options.evalScriptImpl;
    this.reconnectIntervalMs = options.reconnectIntervalMs ?? 2500;
    this.autoSyncOnConnect = options.autoSyncOnConnect ?? true;
    this.sessionId =
      typeof options.sessionId === 'string' && options.sessionId.length > 0
        ? options.sessionId
        : generateSessionId();
    this.focused = initialFocusState();
    this.lastStatus = {
      aeVersion: null,
      activeComp: null,
      bitDepth: null,
      pluginState: 'idle',
      viewport: defaultViewport(),
      sessionId: this.sessionId,
      focused: this.focused
    };
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public getStatus(): ConnectionStatus {
    return this.status;
  }

  public subscribeStatus(cb: (status: ConnectionStatus) => void): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  public connect(): void {
    this.shouldReconnect = true;
    this.clearReconnectTimer();
    this.setupFocusListeners();

    if (this.ws && (this.status === 'connected' || this.status === 'connecting')) {
      return;
    }

    this.setStatus('connecting');

    let socket: WsLike;
    try {
      if (this.wsFactory) {
        socket = this.wsFactory(this.wsUrl);
      } else if (typeof WebSocket !== 'undefined') {
        socket = new WebSocket(this.wsUrl) as unknown as WsLike;
      } else {
        this.setStatus('disconnected');
        return;
      }
    } catch {
      this.setStatus('disconnected');
      this.scheduleReconnect();
      return;
    }

    this.ws = socket;

    const handleOpen = (): void => {
      if (this.ws !== socket) {
        return;
      }
      this.clearReconnectTimer();
      this.setStatus('connected');
      this.sendFrame({
        type: 'hello',
        timestamp: new Date().toISOString(),
        payload: this.buildStatusPayload()
      });

      // Populate live AE version/comp/bitDepth and active expression errors quietly on connect.
      if (this.autoSyncOnConnect && this.resolveEvalScript()) {
        void this.refreshStatusFromAe(socket);
      }
    };

    const handleMessage = (event: unknown): void => {
      if (this.ws !== socket) {
        return;
      }
      void this.handleIncomingMessage(event, socket);
    };

    const handleError = (): void => {
      if (this.ws !== socket) {
        return;
      }
      // Socket error will typically be followed by close; avoid throwing unhandled errors.
    };

    const handleClose = (): void => {
      if (this.ws !== socket) {
        return;
      }
      this.ws = null;
      this.setStatus('disconnected');
      this.scheduleReconnect();
    };

    if (typeof socket.addEventListener === 'function' && !('onopen' in socket)) {
      socket.addEventListener('open', handleOpen);
      socket.addEventListener('message', handleMessage);
      socket.addEventListener('error', handleError);
      socket.addEventListener('close', handleClose);
    } else {
      socket.onopen = handleOpen;
      socket.onmessage = handleMessage;
      socket.onerror = handleError;
      socket.onclose = handleClose;
    }
  }

  public disconnect(): void {
    this.shouldReconnect = false;
    this.clearReconnectTimer();
    this.teardownFocusListeners();
    const socket = this.ws;
    this.ws = null;
    this.setStatus('disconnected');
    if (socket) {
      try {
        socket.close();
      } catch {
        // Ignore errors on socket close.
      }
    }
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private scheduleReconnect(): void {
    if (!this.shouldReconnect || this.reconnectIntervalMs <= 0 || this.reconnectTimer !== null) {
      return;
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (this.shouldReconnect && !this.ws) {
        this.connect();
      }
    }, this.reconnectIntervalMs);
  }

  public syncStatus(patch?: Partial<StatusFramePayload>): void {
    if (typeof patch?.focused === 'boolean') {
      this.focused = patch.focused;
    }
    this.lastStatus = {
      ...this.lastStatus,
      viewport: this.lastStatus.viewport ?? defaultViewport(),
      ...patch,
      sessionId: this.sessionId,
      focused: this.focused
    };

    this.sendFrame({
      type: 'status',
      timestamp: new Date().toISOString(),
      payload: this.buildStatusPayload()
    });
  }

  private buildStatusPayload(): StatusFramePayload {
    return {
      ...this.lastStatus,
      sessionId: this.sessionId,
      focused: this.focused,
      viewport: this.lastStatus.viewport ?? defaultViewport()
    };
  }

  private readonly handleWindowFocus = (): void => {
    this.focused = true;
    this.lastStatus = {
      ...this.lastStatus,
      sessionId: this.sessionId,
      focused: true
    };
    if (this.isSocketActiveAndOpen()) {
      this.sendFrame({
        type: 'status',
        timestamp: new Date().toISOString(),
        payload: this.buildStatusPayload()
      });
    }
  };

  private readonly handleWindowBlur = (): void => {
    this.focused = false;
    this.lastStatus = {
      ...this.lastStatus,
      sessionId: this.sessionId,
      focused: false
    };
    if (this.isSocketActiveAndOpen()) {
      this.sendFrame({
        type: 'status',
        timestamp: new Date().toISOString(),
        payload: this.buildStatusPayload()
      });
    }
  };

  private setupFocusListeners(): void {
    if (
      this.focusListenersAttached ||
      typeof window === 'undefined' ||
      typeof window.addEventListener !== 'function'
    ) {
      return;
    }
    window.addEventListener('focus', this.handleWindowFocus);
    window.addEventListener('blur', this.handleWindowBlur);
    this.focusListenersAttached = true;
  }

  private teardownFocusListeners(): void {
    if (
      !this.focusListenersAttached ||
      typeof window === 'undefined' ||
      typeof window.removeEventListener !== 'function'
    ) {
      return;
    }
    window.removeEventListener('focus', this.handleWindowFocus);
    window.removeEventListener('blur', this.handleWindowBlur);
    this.focusListenersAttached = false;
  }

  public logUi(level: ConsoleLevel, message: string, meta?: Record<string, unknown>): void {
    this.sendFrame({
      type: 'console',
      timestamp: new Date().toISOString(),
      payload: {
        level,
        source: 'react',
        message,
        ...(meta ? { meta } : {})
      }
    });
  }

  /**
   * Queries After Effects quietly (no jsx_timing or error frames) to update status
   * and report any newly broken expressions when a WebSocket session opens.
   */
  public async refreshStatusFromAe(expectedSocket?: WsLike): Promise<void> {
    const treeResult = await this.evalJsxQuiet<ProjectTreePayload>('fastLayer_getProjectTree()');
    if (!treeResult || !treeResult.ok || !isValidProjectTreePayload(treeResult.data)) {
      return;
    }
    if (!this.isSocketActiveAndOpen(expectedSocket)) {
      return;
    }

    this.updateStatusFromTree(treeResult.data);
    this.sendFrame(
      {
        type: 'status',
        timestamp: new Date().toISOString(),
        payload: this.buildStatusPayload()
      },
      expectedSocket
    );

    if (typeof treeResult.data.activeComp === 'string' && treeResult.data.activeComp.length > 0) {
      await this.scanExpressionErrorsQuiet(undefined, expectedSocket);
    }
  }

  /**
   * Executes an ExtendScript task strictly FIFO on `evalQueue`.
   * Reserves the queue slot synchronously before invoking `task()` so even
   * re-entrant synchronous calls inside `evalScriptImpl` serialize strictly FIFO,
   * and recovers cleanly if any task throws or rejects.
   */
  private enqueueEval<R>(task: () => Promise<R>): Promise<R> {
    const wasIdle = this.evalPendingCount === 0;
    this.evalPendingCount += 1;

    let releaseTurn!: () => void;
    const turnDone = new Promise<void>((resolve) => {
      releaseTurn = resolve;
    });

    const previousTail = this.evalQueue;
    // Reserve this slot before running task() so re-entrant callers chain behind it.
    this.evalQueue = previousTail
      .then(() => turnDone)
      .finally(() => {
        this.evalPendingCount = Math.max(0, this.evalPendingCount - 1);
      });

    const executeTurn = (): Promise<R> => {
      let run: Promise<R>;
      try {
        run = Promise.resolve(task());
      } catch (err) {
        run = Promise.reject(err);
      }
      return run.finally(() => {
        releaseTurn();
      });
    };

    if (wasIdle) {
      // Queue was idle: start immediately so synchronous evalScript mocks receive the call right away.
      return executeTurn();
    }

    return previousTail.then(() => executeTurn());
  }

  public evalJsx<T = unknown>(script: string): Promise<EvalResult<T>> {
    const action = inferActionName(script);
    const evalFn = this.resolveEvalScript();

    if (!evalFn) {
      const durationMs = 0;
      const message = 'ExtendScript host unavailable (window.__adobe_cep__ / CSInterface missing)';
      this.emitJsxFailure(action, durationMs, message);
      return Promise.resolve({
        ok: false,
        action,
        durationMs,
        data: null,
        error: { message, name: 'CepUnavailableError' }
      });
    }

    return this.enqueueEval<EvalResult<T>>(
      () =>
        new Promise<EvalResult<T>>((resolve) => {
          const startMs = nowMs();
          const handleRaw = (rawResult: string): void => {
            const elapsedMs = Math.max(0, Math.round(nowMs() - startMs));
            const { result, parseFailureName } = parseRawEvalResult<T>(rawResult, action, elapsedMs);

            if (parseFailureName) {
              this.emitJsxFailure(action, elapsedMs, result.error?.message || 'ExtendScript error');
              resolve(result);
              return;
            }

            if (result.ok) {
              this.sendFrame({
                type: 'console',
                timestamp: new Date().toISOString(),
                payload: {
                  level: 'jsx_timing',
                  source: 'jsx',
                  action: result.action,
                  durationMs: result.durationMs,
                  message: `${result.action} completed in ${result.durationMs}ms`
                }
              });
            } else {
              const errMessage = result.error?.message || 'ExtendScript action failed';
              this.emitJsxFailure(result.action, result.durationMs, errMessage, result.error?.line);
            }

            resolve(result);
          };

          try {
            evalFn(script, handleRaw);
          } catch (err) {
            const elapsedMs = Math.max(0, Math.round(nowMs() - startMs));
            const message = err instanceof Error ? err.message : String(err);
            this.emitJsxFailure(action, elapsedMs, message);
            resolve({
              ok: false,
              action,
              durationMs: elapsedMs,
              data: null,
              error: { message, name: err instanceof Error ? err.name : 'EvalScriptInvokeError' }
            });
          }
        })
    );
  }

  /**
   * Executes an ExtendScript snippet without emitting telemetry frames.
   * Used by background auto-sync and startup housekeeping so polling/sync stays quiet.
   */
  public evalJsxQuiet<T = unknown>(script: string): Promise<EvalResult<T> | null> {
    const evalFn = this.resolveEvalScript();
    if (!evalFn) {
      return Promise.resolve(null);
    }

    const action = inferActionName(script);

    return this.enqueueEval<EvalResult<T> | null>(
      () =>
        new Promise<EvalResult<T> | null>((resolve) => {
          const startMs = nowMs();
          try {
            evalFn(script, (rawResult: string) => {
              const elapsedMs = Math.max(0, Math.round(nowMs() - startMs));
              const { result, parseFailureName } = parseRawEvalResult<T>(rawResult, action, elapsedMs);
              resolve(parseFailureName ? null : result);
            });
          } catch {
            resolve(null);
          }
        })
    );
  }

  private async scanExpressionErrorsQuiet(
    compName?: string,
    expectedSocket?: WsLike
  ): Promise<ExpressionScanPayload | null> {
    const script =
      compName !== undefined
        ? `fastLayer_scanExpressionErrors(${JSON.stringify(compName)})`
        : 'fastLayer_scanExpressionErrors()';

    const scanResult = await this.evalJsxQuiet<ExpressionScanPayload>(script);
    if (!scanResult || !scanResult.ok || !isValidExpressionScanPayload(scanResult.data)) {
      return null;
    }
    if (!this.isSocketActiveAndOpen(expectedSocket)) {
      return scanResult.data;
    }

    this.reconcileAndEmitExpressionErrors(scanResult.data.errors, expectedSocket);
    return scanResult.data;
  }

  /**
   * Deduplicates active expression errors across reconnects while deleting resolved keys
   * so fixed-then-rebroken expressions report again.
   */
  private reconcileAndEmitExpressionErrors(
    errors: ExpressionErrorInfo[],
    expectedSocket?: WsLike
  ): void {
    const activeKeys = new Set<string>();

    for (const item of errors) {
      if (!isRecord(item) || typeof item.expressionError !== 'string' || item.expressionError === '') {
        continue;
      }

      const comp = typeof item.comp === 'string' ? item.comp : '';
      const layerIndex = typeof item.layerIndex === 'number' ? item.layerIndex : 0;
      const layerName = typeof item.layerName === 'string' ? item.layerName : '';
      const propertyPath = typeof item.propertyPath === 'string' ? item.propertyPath : '';
      const expressionError = item.expressionError;
      const expression = typeof item.expression === 'string' ? item.expression : '';

      const key = `${comp}::${layerIndex}::${propertyPath}::${expressionError}`;
      activeKeys.add(key);

      if (!this.reportedExprErrors.has(key)) {
        this.reportedExprErrors.add(key);
        this.sendFrame(
          {
            type: 'console',
            timestamp: new Date().toISOString(),
            payload: {
              level: 'expr_error',
              source: 'expression',
              action: 'scanExpressionErrors',
              message: expressionError,
              meta: {
                comp,
                layer: layerName,
                layerIndex,
                propertyPath,
                expression
              }
            }
          },
          expectedSocket
        );
      }
    }

    for (const existingKey of this.reportedExprErrors) {
      if (!activeKeys.has(existingKey)) {
        this.reportedExprErrors.delete(existingKey);
      }
    }
  }

  private updateStatusFromTree(tree: ProjectTreePayload): void {
    this.lastStatus = {
      ...this.lastStatus,
      aeVersion: tree.aeVersion ?? null,
      bitDepth: tree.bitDepth ?? null,
      activeComp: tree.activeComp ?? null,
      viewport: this.lastStatus.viewport ?? defaultViewport()
    };
  }

  private resolveEvalScript(): EvalScriptFn | null {
    if (this.evalScriptImpl) {
      return this.evalScriptImpl;
    }
    if (typeof window === 'undefined') {
      return null;
    }
    const adobeCep = window.__adobe_cep__;
    if (adobeCep && typeof adobeCep.evalScript === 'function') {
      return (script, cb) => adobeCep.evalScript!(script, cb);
    }
    if (typeof window.CSInterface === 'function') {
      if (!this.csInterfaceInstance) {
        this.csInterfaceInstance = new window.CSInterface();
      }
      const cs = this.csInterfaceInstance;
      return (script, cb) => cs.evalScript(script, cb);
    }
    return null;
  }

  private emitJsxFailure(action: string, durationMs: number, message: string, line?: number): void {
    const timestamp = new Date().toISOString();
    this.sendFrame({
      type: 'console',
      timestamp,
      payload: {
        level: 'error',
        source: 'jsx',
        action,
        durationMs,
        message
      }
    });
    this.sendFrame({
      type: 'problem',
      timestamp,
      payload: {
        severity: 'error',
        source: 'jsx',
        action,
        message,
        ...(typeof line === 'number' ? { line } : {})
      }
    });
  }

  private buildRpcScript(
    method: string,
    params: Record<string, unknown> | undefined
  ): { script?: string; error?: string } {
    switch (method) {
      case 'get_project_tree': {
        const compName = typeof params?.compName === 'string' ? params.compName : undefined;
        return {
          script:
            compName !== undefined
              ? `fastLayer_getProjectTree(${JSON.stringify(compName)})`
              : 'fastLayer_getProjectTree()'
        };
      }
      case 'smart_center_null': {
        const opts = pickOptionalRecord(params, ['name', 'parentSelected']);
        return {
          script:
            Object.keys(opts).length > 0
              ? `fastLayer_smartCenterNull(${JSON.stringify(opts)})`
              : 'fastLayer_smartCenterNull()'
        };
      }
      case 'move_anchor_grid': {
        if (typeof params?.position !== 'string' || params.position.length === 0) {
          return { error: 'Missing required parameter: position' };
        }
        return {
          script: `fastLayer_moveAnchorGrid(${JSON.stringify(params.position)})`
        };
      }
      case 'trim_layers_to_work_area': {
        return { script: 'fastLayer_trimLayersToWorkArea()' };
      }
      case 'batch_rename_layers': {
        if (typeof params?.prefix !== 'string') {
          return { error: 'Missing required parameter: prefix' };
        }
        if (typeof params.startIndex === 'number') {
          return {
            script: `fastLayer_batchRenameLayers(${JSON.stringify(params.prefix)}, ${JSON.stringify(params.startIndex)})`
          };
        }
        return {
          script: `fastLayer_batchRenameLayers(${JSON.stringify(params.prefix)})`
        };
      }
      case 'select_layers': {
        const opts = pickOptionalRecord(params, [
          'compName',
          'layerIndices',
          'layerNames',
          'deselectOthers'
        ]);
        return {
          script:
            Object.keys(opts).length > 0
              ? `fastLayer_selectLayers(${JSON.stringify(opts)})`
              : 'fastLayer_selectLayers()'
        };
      }
      case 'inspect_layer': {
        const opts = pickOptionalRecord(params, ['compName', 'layerIndex', 'layerName']);
        return {
          script:
            Object.keys(opts).length > 0
              ? `fastLayer_inspectLayer(${JSON.stringify(opts)})`
              : 'fastLayer_inspectLayer()'
        };
      }
      case 'eval_jsx': {
        if (typeof params?.code !== 'string') {
          return { error: 'Missing required parameter: code' };
        }
        if (typeof params.undoLabel === 'string') {
          return {
            script: `fastLayer_evalJsx(${JSON.stringify(params.code)}, ${JSON.stringify(params.undoLabel)})`
          };
        }
        return {
          script: `fastLayer_evalJsx(${JSON.stringify(params.code)})`
        };
      }
      case 'capture_frame': {
        const opts = pickOptionalRecord(params, ['compName', 'time', 'outputPath']);
        return {
          script:
            Object.keys(opts).length > 0
              ? `fastLayer_captureFrame(${JSON.stringify(opts)})`
              : 'fastLayer_captureFrame()'
        };
      }
      case 'scan_expression_errors': {
        const compName = typeof params?.compName === 'string' ? params.compName : undefined;
        return {
          script:
            compName !== undefined
              ? `fastLayer_scanExpressionErrors(${JSON.stringify(compName)})`
              : 'fastLayer_scanExpressionErrors()'
        };
      }
      default:
        return { error: `Unsupported RPC method: ${method}` };
    }
  }

  private async handleIncomingMessage(event: unknown, socket: WsLike): Promise<void> {
    const rawData = isRecord(event) && 'data' in event ? event.data : event;
    if (typeof rawData !== 'string') {
      return;
    }

    let msg: unknown;
    try {
      msg = JSON.parse(rawData);
    } catch {
      return;
    }

    if (!isRecord(msg)) {
      return;
    }

    if (msg.type === 'rpc_request' && typeof msg.requestId === 'string') {
      const method = typeof msg.method === 'string' ? msg.method : 'unknown';
      const params = isRecord(msg.params) ? msg.params : undefined;
      const { script, error } = this.buildRpcScript(method, params);

      if (!script) {
        this.sendFrame(
          {
            type: 'rpc_response',
            requestId: msg.requestId,
            ok: false,
            error: error || `Unsupported RPC method: ${method}`
          },
          socket
        );
        return;
      }

      const result = await this.evalJsx<unknown>(script);

      if (result.ok) {
        if (method === 'get_project_tree' && isValidProjectTreePayload(result.data)) {
          this.updateStatusFromTree(result.data);
        } else if (
          method === 'scan_expression_errors' &&
          isValidExpressionScanPayload(result.data)
        ) {
          this.reconcileAndEmitExpressionErrors(result.data.errors, socket);
        }

        this.sendFrame(
          {
            type: 'rpc_response',
            requestId: msg.requestId,
            ok: true,
            data: result.data
          },
          socket
        );
      } else {
        this.sendFrame(
          {
            type: 'rpc_response',
            requestId: msg.requestId,
            ok: false,
            error: result.error?.message || `RPC failed: ${method}`
          },
          socket
        );
      }
    }
  }

  private setStatus(next: ConnectionStatus): void {
    if (this.status === next) {
      return;
    }
    this.status = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  private isSocketActiveAndOpen(expectedSocket?: WsLike): boolean {
    const socket = this.ws;
    if (!socket || socket.readyState !== WS_OPEN) {
      return false;
    }
    if (expectedSocket && socket !== expectedSocket) {
      return false;
    }
    return true;
  }

  private sendFrame(frame: Record<string, unknown>, expectedSocket?: WsLike): void {
    if (!this.isSocketActiveAndOpen(expectedSocket)) {
      return;
    }
    try {
      this.ws!.send(JSON.stringify(frame));
    } catch {
      // Ignore send errors if socket transitions mid-frame.
    }
  }
}

export const cepBridge = new CepMcpBridge();
