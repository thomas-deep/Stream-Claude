import type { IncomingMessage, ServerResponse } from "node:http";

export enum State {
  DISCONNECTED = "DISCONNECTED",
  IDLE = "IDLE",
  PROCESSING = "PROCESSING",
  AWAITING_PERMISSION = "AWAITING_PERMISSION",
  AWAITING_ELICITATION = "AWAITING_ELICITATION",
}

export type HookEventName =
  | "SessionStart"
  | "SessionEnd"
  | "UserPromptSubmit"
  | "PreToolUse"
  | "PostToolUse"
  | "PostToolUseFailure"
  | "Stop"
  | "StopFailure"
  | "PermissionRequest"
  | "Notification"
  | "SubagentStart"
  | "SubagentStop"
  | "TaskCreated"
  | "TaskCompleted"
  | "Elicitation"
  | "ElicitationResult";

export interface HookPayload {
  /** Unique session identifier */
  session_id: string;
  /** Working directory of the Claude Code session */
  cwd?: string;
  /** Permission mode (e.g. "default", "plan", "bypassPermissions") */
  permission_mode?: string;
  /** Tool name for PreToolUse/PostToolUse events */
  tool_name?: string;
  /** Error message for PostToolUseFailure */
  error?: string;
  /** Notification text */
  message?: string;
  /** Model identifier (present on SessionStart) */
  model?: string;
  /** Path to the session transcript JSONL file */
  transcript_path?: string;
}

export interface PendingPermission {
  req: IncomingMessage;
  res: ServerResponse;
  toolName?: string;
  /** Timeout handle — cleared on resolution or cleanup. */
  timer: ReturnType<typeof setTimeout>;
  /** Epoch ms when the hold-open times out; drives the on-key countdown. */
  deadline: number;
}

/** A detected frontend application hosting a Claude Code session. */
export interface FrontendApp {
  /** Name for AppleScript `tell application` (e.g. "Visual Studio Code"). */
  appName: string;
  /** Name System Events reports (e.g. "Code"). */
  processName: string;
}

export interface SessionState {
  id: string;
  state: State;
  cwd: string;
  permissionMode: string;
  currentTool: string | null;
  activeWork: number;
  lastError: string | null;
  model: string | null;
  pendingPermission: PendingPermission | null;
  /** PID of the Claude Code process, resolved from hook connection. */
  pid: number | null;
  /** Frontend app hosting this session, detected from the PID's ancestors. */
  frontend: FrontendApp | null;
  /** Epoch ms of last hook event, used for stale-session pruning. */
  lastActivity: number;
  /** Epoch ms of session creation, used as stable arrival-order tiebreak. */
  createdAt: number;
}

/**
 * Serializable view of a session for the /debug/sessions endpoint.
 * Strips the PendingPermission's live req/res/timer references.
 */
export interface SessionSnapshot {
  id: string;
  state: State;
  cwd: string;
  permissionMode: string;
  currentTool: string | null;
  activeWork: number;
  lastError: string | null;
  model: string | null;
  pid: number | null;
  lastActivity: number;
  hasPendingPermission: boolean;
  pendingPermissionToolName: string | null;
  permissionDeadline: number | null;
  selected: boolean;
  frontendApp: string | null;
}
