import { EventEmitter } from "node:events";
import streamDeck from "@elgato/streamdeck";
import { transition } from "./state-machine";
import type { FrontendApp, HookEventName, HookPayload, PendingPermission, SessionSnapshot, SessionState } from "./types";
import { State } from "./types";
import { extractModel } from "./util/transcript";

const PRUNE_INTERVAL_MS = 60 * 1000;
const DEFAULT_SESSION_TTL_MS = 60 * 60 * 1000;

export interface SessionManagerOptions {
  /** Idle retention before a session is dropped. Defaults to 60 minutes. */
  sessionTtlMs?: number;
  /**
   * Resolves the frontend app hosting a PID (platform-specific, injected so
   * this module stays platform-free). Ran once per session PID.
   */
  detectFrontend?: (pid: number) => Promise<FrontendApp | null>;
}

/**
 * Session registry with an explicit selection model:
 * exactly one session → always auto-selected; two or more → selection only
 * changes via selectSession(). Incoming permission requests never steal it.
 */
export class SessionManager extends EventEmitter {
  private readonly sessions = new Map<string, SessionState>();
  private pruneTimer: ReturnType<typeof setInterval> | null = null;
  private selectedId: string | null = null;
  private readonly sessionTtlMs: number;
  private readonly detectFrontend?: (pid: number) => Promise<FrontendApp | null>;
  /** PID a frontend detection was last started for, per session (dedup). */
  private readonly frontendDetectPid = new Map<string, number>();

  constructor(options: SessionManagerOptions = {}) {
    super();
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
    this.detectFrontend = options.detectFrontend;
    // 7 action types × 2 events + slot binder + headroom
    this.setMaxListeners(30);
  }

  start(): void {
    this.pruneTimer = setInterval(() => this.pruneStale(), PRUNE_INTERVAL_MS);
  }

  stop(): void {
    if (this.pruneTimer) {
      clearInterval(this.pruneTimer);
      this.pruneTimer = null;
    }
    for (const session of this.sessions.values()) {
      this.clearPendingPermission(session);
    }
    this.sessions.clear();
    this.frontendDetectPid.clear();
    this.selectedId = null;
  }

  get selectedSession(): SessionState | undefined {
    return this.selectedId ? this.sessions.get(this.selectedId) : undefined;
  }

  /** Explicit user selection (slot key press). Unknown ids are ignored. */
  selectSession(id: string): void {
    if (!this.sessions.has(id) || this.selectedId === id) return;
    this.selectedId = id;
    this.emit("selectionChanged", this.sessions.get(id));
  }

  /** All sessions in arrival order. */
  allSessions(): SessionState[] {
    return [...this.sessions.values()];
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  getSnapshot(): SessionSnapshot[] {
    return [...this.sessions.values()].map((s) => ({
      id: s.id,
      state: s.state,
      cwd: s.cwd,
      permissionMode: s.permissionMode,
      currentTool: s.currentTool,
      activeWork: s.activeWork,
      lastError: s.lastError,
      model: s.model,
      pid: s.pid,
      lastActivity: s.lastActivity,
      hasPendingPermission: !!s.pendingPermission,
      pendingPermissionToolName: s.pendingPermission?.toolName ?? null,
      permissionDeadline: s.pendingPermission?.deadline ?? null,
      selected: s.id === this.selectedId,
      frontendApp: s.frontend?.appName ?? null,
    }));
  }

  handleEvent(event: HookEventName, payload: HookPayload): SessionState | undefined {
    const id = payload.session_id;
    if (!id) return undefined;

    let session = this.sessions.get(id);

    if (!session) {
      // Auto-create on any event (missed SessionStart or plugin restart).
      // Starts as IDLE so subsequent events transition normally.
      session = {
        id,
        state: State.IDLE,
        cwd: payload.cwd ?? "unknown",
        permissionMode: payload.permission_mode ?? "default",
        currentTool: null,
        activeWork: 0,
        lastError: null,
        model: payload.model ?? null,
        pendingPermission: null,
        pid: null,
        frontend: null,
        lastActivity: Date.now(),
        createdAt: Date.now(),
      };
      this.sessions.set(id, session);
      this.syncSelection();

      if (!session.model && payload.transcript_path) {
        extractModel(payload.transcript_path).then((model) => {
          const s = this.sessions.get(id);
          if (model && s && !s.model) {
            s.model = model;
            this.emit("sessionUpdated", s, event);
          }
        });
      }
    }

    session.lastActivity = Date.now();
    if (payload.model) session.model = payload.model;
    if (payload.permission_mode) session.permissionMode = payload.permission_mode;

    const prevState = session.state;
    let nextState = transition(session.state, event);

    // Guard: while a plugin-held permission is pending, parallel tool events
    // must not kick the session out of AWAITING_PERMISSION (would auto-deny).
    if (
      session.pendingPermission &&
      prevState === State.AWAITING_PERMISSION &&
      nextState !== null &&
      nextState !== State.AWAITING_PERMISSION &&
      event !== "PermissionRequest" &&
      event !== "Stop" &&
      event !== "StopFailure" &&
      event !== "SessionEnd"
    ) {
      nextState = null;
    }

    if (nextState !== null) {
      if (prevState === State.IDLE && nextState !== State.IDLE) {
        session.lastError = null;
      }
      session.state = nextState;
    }

    streamDeck.logger.info(`Event: ${event} session=${id} prev=${prevState} next=${session.state}`);

    // Left AWAITING_PERMISSION via a non-resolution path (e.g. approved in
    // the terminal): clean up the stale pending permission.
    if (prevState === State.AWAITING_PERMISSION && session.state !== State.AWAITING_PERMISSION && session.pendingPermission) {
      // SessionEnd has its own clearPendingPermission call in the switch statement;
      // only apply event-aware messages to Stop/StopFailure/PermissionRequest re-entry.
      if (event !== "SessionEnd") {
        const denyMessage =
          event === "StopFailure" ? "Agent stopped due to error"
          : event === "Stop" ? "Turn ended before the permission was answered"
          : "Superseded outside the plugin";
        this.clearPendingPermission(session, denyMessage);
      }
    }

    switch (event) {
      case "PreToolUse":
        session.currentTool = payload.tool_name ?? null;
        break;
      case "PostToolUse":
        session.currentTool = null;
        break;
      case "PostToolUseFailure":
        session.currentTool = null;
        session.lastError = payload.error ?? "Tool failed";
        break;
      case "SubagentStart":
      case "TaskCreated":
        session.activeWork++;
        break;
      case "SubagentStop":
      case "TaskCompleted":
        session.activeWork = Math.max(0, session.activeWork - 1);
        break;
      case "Stop":
        session.currentTool = null;
        break;
      case "StopFailure":
        session.currentTool = null;
        session.lastError = payload.error ?? "Agent stopped due to error";
        break;
      case "SessionEnd":
        this.clearPendingPermission(session);
        this.emit("sessionUpdated", session, event);
        this.sessions.delete(id);
        this.frontendDetectPid.delete(id);
        this.syncSelection();
        return session;
    }

    this.emit("sessionUpdated", session, event);
    return session;
  }

  setSessionPid(sessionId: string, pid: number): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.pid = pid;
    // Detect the hosting frontend once per PID; cached on the session.
    // The map guards against re-running while a detection is in flight.
    if (this.detectFrontend && this.frontendDetectPid.get(sessionId) !== pid) {
      this.frontendDetectPid.set(sessionId, pid);
      this.detectFrontend(pid).then((frontend) => {
        const s = this.sessions.get(sessionId);
        if (frontend && s) s.frontend = frontend;
      }).catch(() => {});
    }
  }

  /** SIGINT the selected session's Claude Code process. */
  interruptSelectedSession(): boolean {
    const session = this.selectedSession;
    if (!session?.pid) return false;
    if (session.state === State.DISCONNECTED || session.state === State.IDLE) return false;
    try {
      process.kill(session.pid, "SIGINT");
      return true;
    } catch {
      return false;
    }
  }

  setPendingPermission(sessionId: string, pending: PendingPermission): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    this.clearPendingPermission(session, "Superseded by a newer permission request");
    session.pendingPermission = pending;
    this.emit("sessionUpdated", session, "PermissionRequest");
  }

  /** Clear pending state without writing the response (timeout path). */
  clearPendingPermissionById(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session?.pendingPermission) return;
    clearTimeout(session.pendingPermission.timer);
    session.pendingPermission = null;
    session.state = State.PROCESSING;
    this.emit("sessionUpdated", session, "PermissionRequest");
  }

  resolvePermissionAlwaysAllow(sessionId: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session?.pendingPermission) return false;

    const { res, timer, toolName } = session.pendingPermission;
    clearTimeout(timer);

    if (!res.writableEnded) {
      const body = {
        hookSpecificOutput: {
          hookEventName: "PermissionRequest",
          decision: {
            behavior: "allow",
            updatedPermissions: [{
              type: "addRules",
              rules: [{ toolName: toolName ?? "*", ruleContent: "*" }],
              behavior: "allow",
              destination: "session",
            }],
          },
        },
      };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    }

    session.pendingPermission = null;
    session.state = State.PROCESSING;
    this.emit("sessionUpdated", session, "PermissionRequest");
    return true;
  }

  resolvePermission(sessionId: string, allow: boolean, reason?: string): boolean {
    const session = this.sessions.get(sessionId);
    if (!session?.pendingPermission) return false;

    const { res, timer } = session.pendingPermission;
    clearTimeout(timer);

    if (!res.writableEnded) {
      const body = allow
        ? { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "allow" } } }
        : { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: reason ?? "Denied via Stream Deck" } } };
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(body));
    }

    session.pendingPermission = null;
    session.state = State.PROCESSING;
    this.emit("sessionUpdated", session, "PermissionRequest");
    return true;
  }

  private clearPendingPermission(session: SessionState, message = "Session ended"): void {
    if (!session.pendingPermission) return;
    clearTimeout(session.pendingPermission.timer);
    try {
      if (!session.pendingPermission.res.writableEnded) {
        const body = { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message } } };
        session.pendingPermission.res.writeHead(200, { "Content-Type": "application/json" });
        session.pendingPermission.res.end(JSON.stringify(body));
      }
    } catch (err) {
      streamDeck.logger.warn(`Failed to write deny response for session=${session.id}: ${err}`);
    }
    session.pendingPermission = null;
  }

  /**
   * Selection invariants (spec §5):
   * - exactly one session → it is selected;
   * - selected session gone → selection cleared (unless the single-session
   *   rule immediately re-selects the survivor).
   */
  private syncSelection(): void {
    if (this.sessions.size === 1) {
      const only = [...this.sessions.values()][0];
      if (this.selectedId !== only.id) {
        this.selectedId = only.id;
        this.emit("selectionChanged", only);
      }
      return;
    }
    if (this.selectedId && !this.sessions.has(this.selectedId)) {
      this.selectedId = null;
      this.emit("selectionChanged", undefined);
    }
  }

  private pruneStale(): void {
    const now = Date.now();
    const staleIds: string[] = [];
    for (const [id, session] of this.sessions) {
      if (now - session.lastActivity > this.sessionTtlMs) staleIds.push(id);
    }
    for (const id of staleIds) {
      const session = this.sessions.get(id)!;
      this.clearPendingPermission(session);
      this.emit("sessionUpdated", { ...session, state: State.DISCONNECTED }, "SessionEnd");
      this.sessions.delete(id);
      this.frontendDetectPid.delete(id);
    }
    if (staleIds.length > 0) this.syncSelection();
  }
}
