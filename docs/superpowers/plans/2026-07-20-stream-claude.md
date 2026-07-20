# Stream-Claude Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A Stream Deck plugin showing up to five parallel Claude Code sessions on hardware keys, with select/approve/deny/stop control for the selected session.

**Architecture:** Claude Code HTTP hooks → HookServer (127.0.0.1:9210) → SessionManager (session registry + selection) → SlotBinder (session↔key mapping) → Stream Deck actions. Core modules (state machine, session manager, hook server) are ported from agentsd; slot binder, renderer, platform layer, and actions are new.

**Tech Stack:** TypeScript, @elgato/streamdeck v2, Rollup, Vitest, Node 20+.

**Spec:** `docs/superpowers/specs/2026-07-20-stream-claude-design.md` (approved). The spec is the authority on behavior; this plan is the authority on file layout and task order.

## Global Constraints

- Working directory for all tasks: `/Users/thomas/Programmierung/Stream-Claude` (existing git repo, branch `main`).
- Port source for verbatim copies: `/Users/thomas/Programmierung/agentsd` (read-only — never modify agentsd).
- Code, comments, README, commit messages: **English**. Conventional-commit style (`feat:`, `test:`, `docs:`, `build:`).
- Plugin UUID `ai.deepmentation.streamclaude`; plugin directory `ai.deepmentation.streamclaude.sdPlugin`.
- Default port **9210**; env overrides `STREAMCLAUDE_PORT`, `STREAMCLAUDE_SESSION_TTL_MIN` (default 60), `STREAMCLAUDE_DEBUG`.
- Permission hold-open timeout: **120_000 ms**; timeout sends an explicit deny.
- Pulse animation only for `PROCESSING`; every other state static. Tick 200 ms (5 fps).
- Local only: server binds `127.0.0.1`; no outbound network calls anywhere.
- macOS-specific code lives only in `src/platform/macos.ts`.
- MIT license; attribution to agentsd (Paul Tyng) and claude-deck (etechlead) in `NOTICE` and README.
- After every task: `npm test` and `npx tsc --noEmit` must pass before committing.

## File Structure

```
Stream-Claude/
├── package.json, tsconfig.json, vitest.config.ts, rollup.config.mjs
├── ai.deepmentation.streamclaude.sdPlugin/
│   ├── manifest.json
│   └── imgs/{plugin,slot,status,mode,stop,approve,deny}.svg
├── scripts/hooks.mjs
├── src/
│   ├── plugin.ts            # entry: wiring only
│   ├── config.ts            # env parsing (pure, testable)
│   ├── types.ts             # State, payloads, SessionState
│   ├── state-machine.ts     # ported verbatim
│   ├── session-manager.ts   # ported + new selection/retention model
│   ├── slot-binder.ts       # new: session↔slot assignment
│   ├── hook-server.ts       # ported + deadline field
│   ├── renderer.ts          # new: SVG images (untested per spec)
│   ├── platform/macos.ts    # new: focusVSCode (untested per spec)
│   ├── util/transcript.ts   # ported verbatim
│   ├── util/project-name.ts # new: basename of cwd
│   └── actions/             # base + 7 actions
│       ├── base.ts, session-slot.ts, status-button.ts, mode-button.ts,
│       └── stop-button.ts, approve-button.ts, always-allow-button.ts, deny-button.ts
└── tests/
    ├── setup.ts             # ported verbatim (streamdeck mock)
    ├── state-machine.test.ts        # ported verbatim
    ├── session-manager.test.ts      # new (selection model differs)
    ├── slot-binder.test.ts          # new
    ├── hook-server.test.ts          # new compact suite
    └── util/{transcript,project-name}.test.ts
```

---

### Task 1: Scaffold + types + state machine

**Files:**
- Create: `package.json`, `tsconfig.json`, `vitest.config.ts`
- Create: `src/types.ts`, `src/state-machine.ts`
- Test: `tests/setup.ts`, `tests/state-machine.test.ts`

**Interfaces:**
- Consumes: nothing (first task).
- Produces: `State` enum (5 values), `HookEventName` (16 names), `HookPayload`, `PendingPermission { req; res; toolName?; timer; deadline: number }`, `SessionState { id; state; cwd; permissionMode; currentTool; activeWork; lastError; model; pendingPermission; pid; lastActivity; createdAt }`, `SessionSnapshot`, and `transition(current: State, event: HookEventName): State | null`.

- [ ] **Step 1: Write `package.json`**

```json
{
  "name": "stream-claude",
  "version": "0.1.0",
  "description": "Stream Deck plugin for parallel Claude Code sessions",
  "type": "module",
  "scripts": {
    "build": "rollup -c",
    "watch": "rollup -c -w",
    "link": "streamdeck link ai.deepmentation.streamclaude.sdPlugin",
    "unlink": "streamdeck unlink ai.deepmentation.streamclaude",
    "hooks:install": "node -e \"import('./scripts/hooks.mjs').then(m => m.install())\"",
    "hooks:uninstall": "node -e \"import('./scripts/hooks.mjs').then(m => m.uninstall())\"",
    "test": "vitest run",
    "test:watch": "vitest",
    "typecheck": "tsc --noEmit"
  },
  "author": "thomas-deep",
  "license": "MIT",
  "dependencies": {
    "@elgato/streamdeck": "^2.0.4"
  },
  "devDependencies": {
    "@rollup/plugin-commonjs": "^29.0.2",
    "@rollup/plugin-node-resolve": "^16.0.3",
    "@rollup/plugin-typescript": "^12.3.0",
    "@types/node": "^25.5.0",
    "rollup": "^4.60.0",
    "tslib": "^2.8.1",
    "typescript": "^6.0.2",
    "vitest": "^4.1.6"
  }
}
```

- [ ] **Step 2: Copy build/test config from agentsd, adjust names**

```bash
cd /Users/thomas/Programmierung/Stream-Claude
cp /Users/thomas/Programmierung/agentsd/tsconfig.json .
cp /Users/thomas/Programmierung/agentsd/vitest.config.ts .
mkdir -p tests src/util src/actions src/platform
cp /Users/thomas/Programmierung/agentsd/tests/setup.ts tests/
```

Then edit `tsconfig.json`: change `"outDir"` to `"ai.deepmentation.streamclaude.sdPlugin/bin"`.
Edit `vitest.config.ts`: in `coverage.exclude`, replace `"src/util/applescript.ts"` with `"src/platform/**"` and add `"src/renderer.ts"` (spec: renderer and platform are not unit-tested).

- [ ] **Step 3: Install dependencies**

```bash
npm install
```
Expected: lockfile created, no errors.

- [ ] **Step 4: Write `src/types.ts`**

Copy `/Users/thomas/Programmierung/agentsd/src/types.ts` to `src/types.ts`, then apply exactly two changes:

1. In `PendingPermission`, add after `timer`:
```typescript
  /** Epoch ms when the hold-open times out; drives the on-key countdown. */
  deadline: number;
```
2. In `SessionState`, add after `lastActivity`:
```typescript
  /** Epoch ms of session creation, used as stable arrival-order tiebreak. */
  createdAt: number;
```
And in `SessionSnapshot`, add after `pendingPermissionToolName`:
```typescript
  permissionDeadline: number | null;
  selected: boolean;
```

- [ ] **Step 5: Copy state machine + its test verbatim**

```bash
cp /Users/thomas/Programmierung/agentsd/src/state-machine.ts src/
cp /Users/thomas/Programmierung/agentsd/tests/state-machine.test.ts tests/
```
No edits — the transition function is unchanged.

- [ ] **Step 6: Run tests and typecheck**

Run: `npm test && npx tsc --noEmit`
Expected: state-machine tests PASS, typecheck clean.

- [ ] **Step 7: Commit**

```bash
git add -A
git commit -m "feat: scaffold project, port types and state machine from agentsd"
```

---

### Task 2: Config (env parsing)

**Files:**
- Create: `src/config.ts`
- Test: `tests/config.test.ts`

**Interfaces:**
- Produces: `parseIntEnv(value: string | undefined, fallback: number): number`, `portFromEnv(env?): number` (default 9210), `sessionTtlMsFromEnv(env?): number` (default 3_600_000), `debugFromEnv(env?): boolean`, `PERMISSION_TIMEOUT_MS = 120_000`.

- [ ] **Step 1: Write failing test `tests/config.test.ts`**

```typescript
import { describe, expect, it } from "vitest";
import { PERMISSION_TIMEOUT_MS, debugFromEnv, parseIntEnv, portFromEnv, sessionTtlMsFromEnv } from "../src/config";

describe("config", () => {
  it("parses positive integers and rejects garbage", () => {
    expect(parseIntEnv("9300", 9210)).toBe(9300);
    expect(parseIntEnv(undefined, 9210)).toBe(9210);
    expect(parseIntEnv("abc", 9210)).toBe(9210);
    expect(parseIntEnv("-5", 9210)).toBe(9210);
    expect(parseIntEnv("0", 9210)).toBe(9210);
  });

  it("reads port with default 9210", () => {
    expect(portFromEnv({})).toBe(9210);
    expect(portFromEnv({ STREAMCLAUDE_PORT: "9300" })).toBe(9300);
  });

  it("reads session TTL in minutes, returns ms, default 60 min", () => {
    expect(sessionTtlMsFromEnv({})).toBe(60 * 60 * 1000);
    expect(sessionTtlMsFromEnv({ STREAMCLAUDE_SESSION_TTL_MIN: "5" })).toBe(5 * 60 * 1000);
  });

  it("debug only on exactly '1'", () => {
    expect(debugFromEnv({})).toBe(false);
    expect(debugFromEnv({ STREAMCLAUDE_DEBUG: "1" })).toBe(true);
    expect(debugFromEnv({ STREAMCLAUDE_DEBUG: "true" })).toBe(false);
  });

  it("permission timeout is 120s", () => {
    expect(PERMISSION_TIMEOUT_MS).toBe(120_000);
  });
});
```

- [ ] **Step 2: Run test to verify it fails**

Run: `npx vitest run tests/config.test.ts`
Expected: FAIL — cannot resolve `../src/config`.

- [ ] **Step 3: Write `src/config.ts`**

```typescript
/** Env-based configuration. Pure functions take an env record for testability. */

type Env = Record<string, string | undefined>;

export const DEFAULT_PORT = 9210;
export const DEFAULT_SESSION_TTL_MIN = 60;
export const PERMISSION_TIMEOUT_MS = 120_000;

export function parseIntEnv(value: string | undefined, fallback: number): number {
  const n = Number.parseInt(value ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export function portFromEnv(env: Env = process.env): number {
  return parseIntEnv(env.STREAMCLAUDE_PORT, DEFAULT_PORT);
}

export function sessionTtlMsFromEnv(env: Env = process.env): number {
  return parseIntEnv(env.STREAMCLAUDE_SESSION_TTL_MIN, DEFAULT_SESSION_TTL_MIN) * 60_000;
}

export function debugFromEnv(env: Env = process.env): boolean {
  return env.STREAMCLAUDE_DEBUG === "1";
}
```

- [ ] **Step 4: Run test to verify it passes**

Run: `npx vitest run tests/config.test.ts`
Expected: PASS (5 tests).

- [ ] **Step 5: Commit**

```bash
git add src/config.ts tests/config.test.ts
git commit -m "feat: env configuration with STREAMCLAUDE_* variables"
```

---

### Task 3: Utilities (transcript port + project name)

**Files:**
- Create: `src/util/transcript.ts`, `src/util/project-name.ts`
- Test: `tests/util/transcript.test.ts`, `tests/util/project-name.test.ts`

**Interfaces:**
- Produces: `extractModel(transcriptPath: string): Promise<string | null>` and `projectName(cwd: string): string`.

- [ ] **Step 1: Copy transcript util + test verbatim**

```bash
mkdir -p tests/util
cp /Users/thomas/Programmierung/agentsd/src/util/transcript.ts src/util/
cp /Users/thomas/Programmierung/agentsd/tests/util/transcript.test.ts tests/util/
```

- [ ] **Step 2: Write failing test `tests/util/project-name.test.ts`**

```typescript
import { describe, expect, it } from "vitest";
import { projectName } from "../../src/util/project-name";

describe("projectName", () => {
  it("returns the basename of a path", () => {
    expect(projectName("/Users/thomas/Programmierung/Stream-Claude")).toBe("Stream-Claude");
  });
  it("tolerates trailing slashes", () => {
    expect(projectName("/tmp/foo/")).toBe("foo");
  });
  it("falls back for empty or unknown cwd", () => {
    expect(projectName("")).toBe("?");
    expect(projectName("unknown")).toBe("unknown");
  });
});
```

- [ ] **Step 3: Run to verify it fails**

Run: `npx vitest run tests/util/project-name.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 4: Write `src/util/project-name.ts`**

```typescript
/** Display name for a session: the basename of its working directory. */
export function projectName(cwd: string): string {
  return cwd.split("/").filter(Boolean).pop() ?? "?";
}
```

- [ ] **Step 5: Run all tests**

Run: `npm test`
Expected: PASS (state-machine, config, transcript, project-name).

- [ ] **Step 6: Commit**

```bash
git add src/util tests/util
git commit -m "feat: port transcript model extraction, add projectName helper"
```

---

### Task 4: SessionManager (port with new selection + retention model)

**Files:**
- Create: `src/session-manager.ts`
- Test: `tests/session-manager.test.ts`

**Interfaces:**
- Consumes: `transition` (Task 1), `extractModel` (Task 3), types (Task 1).
- Produces: `class SessionManager extends EventEmitter` with:
  - `constructor(options?: { sessionTtlMs?: number })`
  - `start(): void` / `stop(): void`
  - `get selectedSession(): SessionState | undefined`
  - `selectSession(id: string): void`
  - `allSessions(): SessionState[]` (arrival order)
  - `get sessionCount(): number`
  - `getSnapshot(): SessionSnapshot[]`
  - `handleEvent(event: HookEventName, payload: HookPayload): SessionState | undefined`
  - `setSessionPid(sessionId: string, pid: number): void`
  - `interruptSelectedSession(): boolean`
  - `setPendingPermission(sessionId: string, pending: PendingPermission): void`
  - `clearPendingPermissionById(sessionId: string): void`
  - `resolvePermission(sessionId: string, allow: boolean, reason?: string): boolean`
  - `resolvePermissionAlwaysAllow(sessionId: string): boolean`
  - Events: `"sessionUpdated"` `(session, event)` and `"selectionChanged"` `(session | undefined)`.

Differences vs agentsd, per spec: no `activeIndex`/`cycleSession`/`focusSession`, no permission queue, no auto-foreground; selection is explicit with a single-session automatic rule; pruning applies to **any** state after TTL (default 60 min, constructor-injectable).

- [ ] **Step 1: Write failing tests `tests/session-manager.test.ts`**

```typescript
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SessionManager } from "../src/session-manager";
import type { PendingPermission } from "../src/types";
import { State } from "../src/types";

function mockRes() {
  const res = {
    writableEnded: false,
    writeHead: vi.fn(),
    end: vi.fn(function (this: { writableEnded: boolean }) { this.writableEnded = true; }),
  };
  return res as unknown as PendingPermission["res"] & { writeHead: ReturnType<typeof vi.fn>; end: ReturnType<typeof vi.fn> };
}

function pending(toolName = "Bash"): PendingPermission & { res: ReturnType<typeof mockRes> } {
  return {
    req: {} as PendingPermission["req"],
    res: mockRes(),
    toolName,
    timer: setTimeout(() => {}, 60_000),
    deadline: Date.now() + 120_000,
  } as PendingPermission & { res: ReturnType<typeof mockRes> };
}

function lastBody(res: ReturnType<typeof mockRes>): unknown {
  return JSON.parse((res.end as ReturnType<typeof vi.fn>).mock.calls.at(-1)![0] as string);
}

describe("SessionManager", () => {
  let m: SessionManager;
  beforeEach(() => { m = new SessionManager(); });
  afterEach(() => { m.stop(); });

  describe("session lifecycle", () => {
    it("auto-creates unknown sessions as IDLE", () => {
      const s = m.handleEvent("PreToolUse", { session_id: "a", cwd: "/tmp/proj", tool_name: "Bash" });
      expect(s?.state).toBe(State.PROCESSING); // IDLE then transitioned by the event
      expect(s?.cwd).toBe("/tmp/proj");
      expect(s?.createdAt).toBeGreaterThan(0);
    });

    it("runs the normal happy path", () => {
      m.handleEvent("SessionStart", { session_id: "a", cwd: "/p" });
      expect(m.allSessions()[0].state).toBe(State.IDLE);
      m.handleEvent("UserPromptSubmit", { session_id: "a" });
      expect(m.allSessions()[0].state).toBe(State.PROCESSING);
      m.handleEvent("PreToolUse", { session_id: "a", tool_name: "Edit" });
      expect(m.allSessions()[0].currentTool).toBe("Edit");
      m.handleEvent("PostToolUse", { session_id: "a", tool_name: "Edit" });
      expect(m.allSessions()[0].state).toBe(State.PROCESSING);
      expect(m.allSessions()[0].currentTool).toBeNull();
      m.handleEvent("Stop", { session_id: "a" });
      expect(m.allSessions()[0].state).toBe(State.IDLE);
    });

    it("records and clears lastError", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("UserPromptSubmit", { session_id: "a" });
      m.handleEvent("PostToolUseFailure", { session_id: "a", error: "boom" });
      m.handleEvent("Stop", { session_id: "a" });
      expect(m.allSessions()[0].lastError).toBe("boom");
      m.handleEvent("UserPromptSubmit", { session_id: "a" });
      expect(m.allSessions()[0].lastError).toBeNull();
    });

    it("tracks activeWork via subagent/task events", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("SubagentStart", { session_id: "a" });
      m.handleEvent("TaskCreated", { session_id: "a" });
      expect(m.allSessions()[0].activeWork).toBe(2);
      m.handleEvent("SubagentStop", { session_id: "a" });
      m.handleEvent("TaskCompleted", { session_id: "a" });
      m.handleEvent("TaskCompleted", { session_id: "a" });
      expect(m.allSessions()[0].activeWork).toBe(0); // never negative
    });

    it("removes the session on SessionEnd", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("SessionEnd", { session_id: "a" });
      expect(m.sessionCount).toBe(0);
    });
  });

  describe("selection", () => {
    it("auto-selects a single session", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      expect(m.selectedSession?.id).toBe("a");
    });

    it("keeps the existing selection when a second session appears", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("SessionStart", { session_id: "b" });
      expect(m.selectedSession?.id).toBe("a");
    });

    it("never auto-switches on a permission request with 2+ sessions", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("SessionStart", { session_id: "b" });
      m.handleEvent("PermissionRequest", { session_id: "b", tool_name: "Bash" });
      m.setPendingPermission("b", pending());
      expect(m.selectedSession?.id).toBe("a");
    });

    it("switches via selectSession and emits selectionChanged", () => {
      const seen: (string | undefined)[] = [];
      m.on("selectionChanged", (s) => seen.push(s?.id));
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("SessionStart", { session_id: "b" });
      m.selectSession("b");
      expect(m.selectedSession?.id).toBe("b");
      expect(seen).toEqual(["a", "b"]);
    });

    it("re-engages auto-selection when count drops back to one", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("SessionStart", { session_id: "b" });
      m.selectSession("b");
      m.handleEvent("SessionEnd", { session_id: "b" });
      expect(m.selectedSession?.id).toBe("a");
    });

    it("clears selection when the selected of three sessions ends", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("SessionStart", { session_id: "b" });
      m.handleEvent("SessionStart", { session_id: "c" });
      m.selectSession("b");
      m.handleEvent("SessionEnd", { session_id: "b" });
      expect(m.selectedSession).toBeUndefined();
    });

    it("ignores selectSession for unknown ids", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.selectSession("nope");
      expect(m.selectedSession?.id).toBe("a");
    });
  });

  describe("permissions", () => {
    function withPending(id = "a") {
      m.handleEvent("SessionStart", { session_id: id });
      m.handleEvent("PermissionRequest", { session_id: id, tool_name: "Bash" });
      const p = pending();
      m.setPendingPermission(id, p);
      return p;
    }

    it("moves to AWAITING_PERMISSION and stores the pending", () => {
      withPending();
      const s = m.allSessions()[0];
      expect(s.state).toBe(State.AWAITING_PERMISSION);
      expect(s.pendingPermission?.toolName).toBe("Bash");
    });

    it("approve writes allow body and returns to PROCESSING", () => {
      const p = withPending();
      expect(m.resolvePermission("a", true)).toBe(true);
      const body = lastBody(p.res) as { hookSpecificOutput: { decision: { behavior: string } } };
      expect(body.hookSpecificOutput.decision.behavior).toBe("allow");
      expect(m.allSessions()[0].state).toBe(State.PROCESSING);
      expect(m.allSessions()[0].pendingPermission).toBeNull();
    });

    it("deny writes deny body with message", () => {
      const p = withPending();
      m.resolvePermission("a", false, "no thanks");
      const body = lastBody(p.res) as { hookSpecificOutput: { decision: { behavior: string; message: string } } };
      expect(body.hookSpecificOutput.decision.behavior).toBe("deny");
      expect(body.hookSpecificOutput.decision.message).toBe("no thanks");
    });

    it("always-allow adds a session-scoped rule for the tool", () => {
      const p = withPending();
      m.resolvePermissionAlwaysAllow("a");
      const body = lastBody(p.res) as {
        hookSpecificOutput: { decision: { behavior: string; updatedPermissions: Array<{ rules: Array<{ toolName: string }>; destination: string }> } };
      };
      expect(body.hookSpecificOutput.decision.behavior).toBe("allow");
      expect(body.hookSpecificOutput.decision.updatedPermissions[0].rules[0].toolName).toBe("Bash");
      expect(body.hookSpecificOutput.decision.updatedPermissions[0].destination).toBe("session");
    });

    it("resolve returns false without a pending permission", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      expect(m.resolvePermission("a", true)).toBe(false);
    });

    it("parallel tool events do not kick the session out of AWAITING_PERMISSION", () => {
      withPending();
      m.handleEvent("PostToolUse", { session_id: "a", tool_name: "Read" });
      expect(m.allSessions()[0].state).toBe(State.AWAITING_PERMISSION);
      expect(m.allSessions()[0].pendingPermission).not.toBeNull();
    });

    it("SessionEnd denies the held permission with 'Session ended'", () => {
      const p = withPending();
      m.handleEvent("SessionEnd", { session_id: "a" });
      const body = lastBody(p.res) as { hookSpecificOutput: { decision: { behavior: string; message: string } } };
      expect(body.hookSpecificOutput.decision.behavior).toBe("deny");
      expect(body.hookSpecificOutput.decision.message).toBe("Session ended");
    });

    it("clearPendingPermissionById clears state without writing a response", () => {
      const p = withPending();
      m.clearPendingPermissionById("a");
      expect(p.res.end).not.toHaveBeenCalled();
      expect(m.allSessions()[0].pendingPermission).toBeNull();
      expect(m.allSessions()[0].state).toBe(State.PROCESSING);
    });
  });

  describe("retention", () => {
    beforeEach(() => { vi.useFakeTimers(); });
    afterEach(() => { vi.useRealTimers(); });

    it("prunes sessions after TTL regardless of state", () => {
      const short = new SessionManager({ sessionTtlMs: 1000 });
      short.start();
      short.handleEvent("SessionStart", { session_id: "a" });
      short.handleEvent("UserPromptSubmit", { session_id: "a" }); // PROCESSING
      vi.advanceTimersByTime(62_000); // TTL 1s + prune interval 60s
      expect(short.sessionCount).toBe(0);
      short.stop();
    });

    it("keeps sessions younger than the TTL", () => {
      const long = new SessionManager({ sessionTtlMs: 60 * 60 * 1000 });
      long.start();
      long.handleEvent("SessionStart", { session_id: "a" });
      vi.advanceTimersByTime(10 * 60_000);
      expect(long.sessionCount).toBe(1);
      long.stop();
    });

    it("clears selection when the selected session is pruned", () => {
      const short = new SessionManager({ sessionTtlMs: 1000 });
      short.start();
      short.handleEvent("SessionStart", { session_id: "a" });
      vi.advanceTimersByTime(62_000);
      expect(short.selectedSession).toBeUndefined();
      short.stop();
    });
  });

  describe("snapshot", () => {
    it("serializes pending permission info and selection flag", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.handleEvent("PermissionRequest", { session_id: "a", tool_name: "Bash" });
      m.setPendingPermission("a", pending());
      const snap = m.getSnapshot();
      expect(snap[0].hasPendingPermission).toBe(true);
      expect(snap[0].pendingPermissionToolName).toBe("Bash");
      expect(snap[0].permissionDeadline).toBeGreaterThan(Date.now());
      expect(snap[0].selected).toBe(true);
    });
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/session-manager.test.ts`
Expected: FAIL — `src/session-manager` not found.

- [ ] **Step 3: Write `src/session-manager.ts`**

```typescript
import { EventEmitter } from "node:events";
import streamDeck from "@elgato/streamdeck";
import { transition } from "./state-machine";
import type { HookEventName, HookPayload, PendingPermission, SessionSnapshot, SessionState } from "./types";
import { State } from "./types";
import { extractModel } from "./util/transcript";

const PRUNE_INTERVAL_MS = 60 * 1000;
const DEFAULT_SESSION_TTL_MS = 60 * 60 * 1000;

export interface SessionManagerOptions {
  /** Idle retention before a session is dropped. Defaults to 60 minutes. */
  sessionTtlMs?: number;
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

  constructor(options: SessionManagerOptions = {}) {
    super();
    this.sessionTtlMs = options.sessionTtlMs ?? DEFAULT_SESSION_TTL_MS;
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
      this.clearPendingPermission(session);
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
        this.syncSelection();
        return session;
    }

    this.emit("sessionUpdated", session, event);
    return session;
  }

  setSessionPid(sessionId: string, pid: number): void {
    const session = this.sessions.get(sessionId);
    if (session) session.pid = pid;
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
    this.clearPendingPermission(session);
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

  private clearPendingPermission(session: SessionState): void {
    if (!session.pendingPermission) return;
    clearTimeout(session.pendingPermission.timer);
    try {
      if (!session.pendingPermission.res.writableEnded) {
        const body = { hookSpecificOutput: { hookEventName: "PermissionRequest", decision: { behavior: "deny", message: "Session ended" } } };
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
    }
    if (staleIds.length > 0) this.syncSelection();
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/session-manager.test.ts`
Expected: PASS (all describe blocks).

- [ ] **Step 5: Run full suite + typecheck, commit**

```bash
npm test && npx tsc --noEmit
git add src/session-manager.ts tests/session-manager.test.ts
git commit -m "feat: session manager with explicit selection and 60-min retention"
```

---

### Task 5: SlotBinder

**Files:**
- Create: `src/slot-binder.ts`
- Test: `tests/slot-binder.test.ts`

**Interfaces:**
- Consumes: `SessionManager.allSessions()` (Task 4), `SessionState.lastActivity/createdAt`.
- Produces: `class SlotBinder` with `registerSlot(context: string, column: number): void`, `unregisterSlot(context: string): void`, `assignments(): Array<{ context: string; session: SessionState | null }>`.

Behavior (spec §6): sticky session→slot binding; new sessions fill free slots left-to-right by column in arrival order; on overflow only the N most-recently-active sessions are displayed (ties broken by arrival), so the least-active bound session loses its slot; hidden sessions reappear when they emit activity.

- [ ] **Step 1: Write failing tests `tests/slot-binder.test.ts`**

```typescript
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SessionManager } from "../src/session-manager";
import { SlotBinder } from "../src/slot-binder";

describe("SlotBinder", () => {
  let m: SessionManager;
  let b: SlotBinder;

  beforeEach(() => {
    m = new SessionManager();
    b = new SlotBinder(m);
    for (let col = 0; col < 5; col++) b.registerSlot(`ctx${col}`, col);
  });

  function addSession(id: string) {
    m.handleEvent("SessionStart", { session_id: id, cwd: `/p/${id}` });
  }

  function slotOf(id: string): string | undefined {
    return b.assignments().find((a) => a.session?.id === id)?.context;
  }

  it("assigns sessions to free slots left to right in arrival order", () => {
    addSession("a");
    addSession("b");
    expect(slotOf("a")).toBe("ctx0");
    expect(slotOf("b")).toBe("ctx1");
    expect(b.assignments().filter((a) => a.session === null)).toHaveLength(3);
  });

  it("keeps bindings sticky when other sessions come and go", () => {
    addSession("a");
    addSession("b");
    m.handleEvent("SessionEnd", { session_id: "a" });
    addSession("c");
    expect(slotOf("b")).toBe("ctx1"); // b did not move
    expect(slotOf("c")).toBe("ctx0"); // c took the freed leftmost slot
  });

  it("evicts the least-recently-active session on overflow", () => {
    vi.useFakeTimers();
    for (const id of ["a", "b", "c", "d", "e"]) {
      addSession(id);
      vi.advanceTimersByTime(1000); // distinct lastActivity per session
    }
    addSession("f"); // most recent → displaces "a" (least recent)
    expect(slotOf("a")).toBeUndefined();
    expect(slotOf("f")).toBe("ctx0"); // a's freed slot
    expect(slotOf("b")).toBe("ctx1"); // everyone else stays put
    vi.useRealTimers();
  });

  it("brings a hidden session back when it becomes active again", () => {
    vi.useFakeTimers();
    for (const id of ["a", "b", "c", "d", "e", "f"]) {
      addSession(id);
      vi.advanceTimersByTime(1000);
    }
    // "a" is hidden now; it emits an event and displaces the least-active ("b")
    m.handleEvent("UserPromptSubmit", { session_id: "a" });
    expect(slotOf("a")).toBe("ctx1"); // b's freed slot
    expect(slotOf("b")).toBeUndefined();
    vi.useRealTimers();
  });

  it("handles slot unregistration", () => {
    addSession("a");
    b.unregisterSlot("ctx0");
    expect(b.assignments()).toHaveLength(4);
    expect(slotOf("a")).toBe("ctx1"); // rebound to next free slot
  });

  it("returns empty assignments with no slots registered", () => {
    const empty = new SlotBinder(m);
    expect(empty.assignments()).toEqual([]);
  });
});
```

- [ ] **Step 2: Run to verify it fails**

Run: `npx vitest run tests/slot-binder.test.ts`
Expected: FAIL — module not found.

- [ ] **Step 3: Write `src/slot-binder.ts`**

```typescript
import type { SessionManager } from "./session-manager";
import type { SessionState } from "./types";

/**
 * Maps registered slot keys (Stream Deck action contexts) to sessions.
 *
 * Invariants:
 * - Sticky: a displayed session keeps its slot while it stays displayed.
 * - Newcomers fill free slots left-to-right (by column) in arrival order.
 * - Overflow: only the N most-recently-active sessions are displayed
 *   (N = registered slot count); ties break by arrival order.
 */
export class SlotBinder {
  /** context → column */
  private readonly slots = new Map<string, number>();
  /** sessionId → context */
  private readonly bound = new Map<string, string>();

  constructor(private readonly manager: SessionManager) {}

  registerSlot(context: string, column: number): void {
    this.slots.set(context, column);
  }

  unregisterSlot(context: string): void {
    this.slots.delete(context);
    for (const [sid, ctx] of this.bound) {
      if (ctx === context) this.bound.delete(sid);
    }
  }

  /** Current mapping, one entry per registered slot, ordered by column. */
  assignments(): Array<{ context: string; session: SessionState | null }> {
    const sessions = this.manager.allSessions();

    const displayed = [...sessions]
      .sort((a, b) => b.lastActivity - a.lastActivity || a.createdAt - b.createdAt)
      .slice(0, this.slots.size);
    const displayedIds = new Set(displayed.map((s) => s.id));

    // Drop bindings for sessions no longer displayed (ended, pruned, evicted).
    for (const [sid, ctx] of this.bound) {
      if (!displayedIds.has(sid) || !this.slots.has(ctx)) this.bound.delete(sid);
    }

    // Assign newcomers (arrival order) to free slots (column order).
    const used = new Set(this.bound.values());
    const free = [...this.slots.entries()]
      .filter(([ctx]) => !used.has(ctx))
      .sort((a, b) => a[1] - b[1])
      .map(([ctx]) => ctx);
    const newcomers = displayed
      .filter((s) => !this.bound.has(s.id))
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const s of newcomers) {
      const ctx = free.shift();
      if (!ctx) break;
      this.bound.set(s.id, ctx);
    }

    const byContext = new Map<string, SessionState>();
    for (const s of displayed) {
      const ctx = this.bound.get(s.id);
      if (ctx) byContext.set(ctx, s);
    }
    return [...this.slots.entries()]
      .sort((a, b) => a[1] - b[1])
      .map(([context]) => ({ context, session: byContext.get(context) ?? null }));
  }
}
```

- [ ] **Step 4: Run tests to verify they pass**

Run: `npx vitest run tests/slot-binder.test.ts`
Expected: PASS (6 tests).

- [ ] **Step 5: Full suite + commit**

```bash
npm test && npx tsc --noEmit
git add src/slot-binder.ts tests/slot-binder.test.ts
git commit -m "feat: slot binder with sticky assignment and most-recently-active overflow"
```

---

### Task 6: HookServer (port with deadline)

**Files:**
- Create: `src/hook-server.ts`
- Test: `tests/hook-server.test.ts`

**Interfaces:**
- Consumes: `SessionManager` (Task 4), `PendingPermission.deadline` (Task 1).
- Produces: `class HookServer` with `constructor(sessionManager, port?: number, options?: { debugEnabled?: boolean; permissionTimeoutMs?: number })`, `start(): Promise<void>`, `stop(): Promise<void>`, `get listeningPort(): number | null`.

- [ ] **Step 1: Copy and adapt `src/hook-server.ts`**

```bash
cp /Users/thomas/Programmierung/agentsd/src/hook-server.ts src/
```

Apply exactly two changes:

1. In the constructor options handling, replace the debug default:
```typescript
// old:
this.debugEnabled = options.debugEnabled ?? process.env.AGENTSD_DEBUG === "1";
// new:
this.debugEnabled = options.debugEnabled ?? process.env.STREAMCLAUDE_DEBUG === "1";
```
Also update the `HookServerOptions.debugEnabled` doc comment to mention `STREAMCLAUDE_DEBUG`.

2. In the `PermissionRequest` branch, add the deadline to the pending object:
```typescript
// old:
this.sessionManager.setPendingPermission(payload.session_id, {
  req,
  res,
  toolName: payload.tool_name,
  timer,
});
// new:
this.sessionManager.setPendingPermission(payload.session_id, {
  req,
  res,
  toolName: payload.tool_name,
  timer,
  deadline: Date.now() + this.permissionTimeoutMs,
});
```

Everything else (validation, 1 MB body cap, timeout deny, lsof PID resolution, connection tracking) stays verbatim.

- [ ] **Step 2: Write tests `tests/hook-server.test.ts`**

```typescript
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { HookServer } from "../src/hook-server";
import { SessionManager } from "../src/session-manager";
import { State } from "../src/types";

describe("HookServer", () => {
  let manager: SessionManager;
  let server: HookServer;
  let base: string;

  beforeEach(async () => {
    manager = new SessionManager();
    server = new HookServer(manager, 0, { debugEnabled: true, permissionTimeoutMs: 400 });
    await server.start();
    base = `http://127.0.0.1:${server.listeningPort}`;
  });

  afterEach(async () => {
    await server.stop();
    manager.stop();
  });

  function post(event: string, body: unknown): Promise<Response> {
    return fetch(`${base}/hooks/${event}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
  }

  it("processes a valid event and responds 200 {}", async () => {
    const res = await post("SessionStart", { session_id: "a", cwd: "/p" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(manager.sessionCount).toBe(1);
  });

  it("rejects unknown events with 404", async () => {
    const res = await post("NotAnEvent", { session_id: "a" });
    expect(res.status).toBe(404);
  });

  it("rejects non-POST with 405", async () => {
    const res = await fetch(`${base}/hooks/SessionStart`);
    expect(res.status).toBe(405);
  });

  it("rejects malformed JSON with 400", async () => {
    const res = await fetch(`${base}/hooks/SessionStart`, { method: "POST", body: "{nope" });
    expect(res.status).toBe(400);
  });

  it("rejects oversized bodies with 413", async () => {
    const res = await fetch(`${base}/hooks/SessionStart`, {
      method: "POST",
      body: JSON.stringify({ session_id: "a", pad: "x".repeat(1_100_000) }),
    }).catch(() => null);
    // Server destroys the socket on overflow; fetch may reject or see 413.
    if (res) expect(res.status).toBe(413);
  });

  it("serves the debug snapshot when enabled", async () => {
    await post("SessionStart", { session_id: "a", cwd: "/p" });
    const res = await fetch(`${base}/debug/sessions`);
    expect(res.status).toBe(200);
    const snap = (await res.json()) as Array<{ id: string }>;
    expect(snap[0].id).toBe("a");
  });

  it("holds PermissionRequest open and resolves on approve", async () => {
    await post("SessionStart", { session_id: "a", cwd: "/p" });
    const held = post("PermissionRequest", { session_id: "a", tool_name: "Bash" });

    // Wait until the manager has stored the pending permission.
    await new Promise<void>((resolve) => {
      const check = () => {
        if (manager.allSessions()[0]?.pendingPermission) resolve();
        else setTimeout(check, 10);
      };
      check();
    });
    expect(manager.allSessions()[0].state).toBe(State.AWAITING_PERMISSION);
    expect(manager.allSessions()[0].pendingPermission!.deadline).toBeGreaterThan(Date.now());

    manager.resolvePermission("a", true);
    const res = await held;
    const body = (await res.json()) as { hookSpecificOutput: { decision: { behavior: string } } };
    expect(body.hookSpecificOutput.decision.behavior).toBe("allow");
  });

  it("auto-denies a held PermissionRequest on timeout", async () => {
    await post("SessionStart", { session_id: "a", cwd: "/p" });
    const res = await post("PermissionRequest", { session_id: "a", tool_name: "Bash" });
    const body = (await res.json()) as { hookSpecificOutput: { decision: { behavior: string; message: string } } };
    expect(body.hookSpecificOutput.decision.behavior).toBe("deny");
    expect(body.hookSpecificOutput.decision.message).toBe("Timed out");
    expect(manager.allSessions()[0].pendingPermission).toBeNull();
  });
});
```

- [ ] **Step 3: Run tests**

Run: `npx vitest run tests/hook-server.test.ts`
Expected: PASS (8 tests; the timeout test takes ~400 ms).

- [ ] **Step 4: Full suite + commit**

```bash
npm test && npx tsc --noEmit
git add src/hook-server.ts tests/hook-server.test.ts
git commit -m "feat: port hook server with permission deadline tracking"
```

---

### Task 7: Renderer + platform layer

**Files:**
- Create: `src/renderer.ts`, `src/platform/macos.ts`

**Interfaces:**
- Produces (renderer): `COLORS` record, `PULSE_SCALES: number[]`, `stateColor(state: State | null): string`, `slotImage(opts: { color: string; selected: boolean; pulseScale?: number }): string` (data URI), `actionIcon(color: string, glyph: string): string`, `escapeXml(s: string): string`.
- Produces (platform): `focusVSCode(): Promise<boolean>` — activates VS Code only if its process is running; resolves `false` otherwise.

Per spec §8 neither module gets unit tests (SVG output and osascript are checked manually); both are excluded from coverage (Task 1 Step 2).

- [ ] **Step 1: Write `src/renderer.ts`**

```typescript
import { State } from "./types";

export const COLORS = {
  processing: "#1f6feb",   // blue
  permission: "#d29922",   // gold
  elicitation: "#8957e5",  // purple
  idle: "#2ea043",         // green
  empty: "#21262d",        // dark gray
  inactive: "#555555",     // gray for disabled action buttons
  frame: "#f0f6fc",        // selection frame
  danger: "#da3633",       // red
} as const;

/** Ping-pong pulse scale sequence, advanced one step per 200 ms tick (5 fps). */
export const PULSE_SCALES = [1, 0.92, 0.82, 0.74, 0.82, 0.92];

export function stateColor(state: State | null): string {
  switch (state) {
    case State.PROCESSING: return COLORS.processing;
    case State.AWAITING_PERMISSION: return COLORS.permission;
    case State.AWAITING_ELICITATION: return COLORS.elicitation;
    case State.IDLE: return COLORS.idle;
    default: return COLORS.empty;
  }
}

export function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}

function svgDataUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/**
 * 144×144 slot key image: colored background, a white disc whose radius
 * carries the pulse, and an optional selection frame overlay.
 */
export function slotImage(opts: { color: string; selected: boolean; pulseScale?: number }): string {
  const r = Math.round(30 * (opts.pulseScale ?? 1));
  const frame = opts.selected
    ? `<rect x="5" y="5" width="134" height="134" rx="14" fill="none" stroke="${COLORS.frame}" stroke-width="7"/>`
    : "";
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">` +
    `<rect width="144" height="144" rx="16" fill="${escapeXml(opts.color)}"/>` +
    `<circle cx="72" cy="60" r="${r}" fill="#ffffff" opacity="0.9"/>` +
    frame +
    `</svg>`,
  );
}

/** 144×144 action key image: colored background plus an SVG glyph fragment. */
export function actionIcon(color: string, glyph: string): string {
  return svgDataUri(
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">` +
    `<rect width="144" height="144" rx="16" fill="${escapeXml(color)}"/>` +
    `${glyph}</svg>`,
  );
}
```

- [ ] **Step 2: Write `src/platform/macos.ts`**

```typescript
import { execFile } from "node:child_process";

function runAppleScript(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("osascript", ["-e", script], (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

/**
 * Bring Visual Studio Code to the foreground — but only if it is already
 * running. A plain `activate` would launch the app when absent, which we
 * never want from a hardware key. Resolves false when VS Code is not running.
 */
export async function focusVSCode(): Promise<boolean> {
  const out = await runAppleScript(`
    tell application "System Events"
      if exists (process "Code") then
        tell application "Visual Studio Code" to activate
        return "ok"
      end if
    end tell
    return "no"
  `);
  return out === "ok";
}
```

- [ ] **Step 3: Typecheck + manual render sanity check**

Run: `npx tsc --noEmit`
Expected: clean.

Run a visual sanity check (prints a data URI you can paste into a browser address bar):
```bash
node --input-type=module -e "
import { execSync } from 'node:child_process';
execSync('npx tsc src/renderer.ts src/types.ts --outDir /tmp/sc-render --module es2022 --target es2022 --moduleResolution bundler', {stdio: 'inherit'});
const { slotImage, COLORS } = await import('/tmp/sc-render/renderer.js');
console.log(slotImage({ color: COLORS.processing, selected: true, pulseScale: 0.8 }));
"
```
Expected: a `data:image/svg+xml,...` line. Paste into a browser: blue rounded square, white disc, light frame.

- [ ] **Step 4: Commit**

```bash
git add src/renderer.ts src/platform/macos.ts
git commit -m "feat: SVG renderer and macOS focus-if-running platform layer"
```

---

### Task 8: Actions + plugin entry

**Files:**
- Create: `src/actions/base.ts`, `src/actions/session-slot.ts`, `src/actions/status-button.ts`, `src/actions/mode-button.ts`, `src/actions/stop-button.ts`, `src/actions/approve-button.ts`, `src/actions/always-allow-button.ts`, `src/actions/deny-button.ts`, `src/plugin.ts`

**Interfaces:**
- Consumes: `SessionManager` (Task 4), `SlotBinder` (Task 5), `HookServer` (Task 6), renderer + platform (Task 7), config (Task 2), `projectName` (Task 3).
- Produces: 8 action classes registered in `plugin.ts`. Module-level DI: `setManager(m)`, `setBinder(b)` in `base.ts`.

No unit tests (actions are excluded from coverage per Task 1; they are exercised in the manual smoke test, Task 11).

- [ ] **Step 1: Write `src/actions/base.ts`**

```typescript
import { SingletonAction, type WillAppearEvent } from "@elgato/streamdeck";
import type { SessionManager } from "../session-manager";
import type { SlotBinder } from "../slot-binder";

let _manager: SessionManager;
let _binder: SlotBinder;

export function setManager(m: SessionManager): void {
  _manager = m;
}

export function setBinder(b: SlotBinder): void {
  _binder = b;
}

export function getBinder(): SlotBinder {
  return _binder;
}

/**
 * Base for actions that render from SessionManager state. Binds listeners
 * once on first appearance and re-renders on every session/selection change.
 */
export abstract class ManagedAction extends SingletonAction {
  private listenersBound = false;

  protected get manager(): SessionManager {
    return _manager;
  }

  override onWillAppear(_ev: WillAppearEvent): void {
    if (!this.listenersBound && _manager) {
      _manager.on("sessionUpdated", () => this.render());
      _manager.on("selectionChanged", () => this.render());
      this.listenersBound = true;
    }
    this.render();
  }

  protected abstract render(): void;
}
```

- [ ] **Step 2: Write `src/actions/session-slot.ts`**

```typescript
import streamDeck, { action, type KeyDownEvent, type WillAppearEvent, type WillDisappearEvent } from "@elgato/streamdeck";
import { ManagedAction, getBinder } from "./base";
import { focusVSCode } from "../platform/macos";
import { PULSE_SCALES, slotImage, stateColor } from "../renderer";
import { projectName } from "../util/project-name";
import { State } from "../types";
import type { SessionState } from "../types";

const PULSE_INTERVAL_MS = 200;

/** Ticks per 1-second countdown refresh (1000 / PULSE_INTERVAL_MS). */
const COUNTDOWN_EVERY = 5;

function slotTitle(session: SessionState, now: number): string {
  const name = projectName(session.cwd);
  switch (session.state) {
    case State.PROCESSING:
      return session.currentTool ? `${name}\n${session.currentTool}` : name;
    case State.AWAITING_PERMISSION: {
      const deadline = session.pendingPermission?.deadline;
      const secs = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
      return `${session.pendingPermission?.toolName ?? "?"}?\n${secs}s\n${name}`;
    }
    case State.AWAITING_ELICITATION:
      return `?\n${name}`;
    default:
      return name;
  }
}

@action({ UUID: "ai.deepmentation.streamclaude.slot" })
export class SessionSlot extends ManagedAction {
  private frame = 0;
  private ticker: ReturnType<typeof setInterval> | null = null;

  override onWillAppear(ev: WillAppearEvent): void {
    const coords = (ev.payload as { coordinates?: { column?: number } }).coordinates;
    getBinder().registerSlot(ev.action.id, coords?.column ?? 0);
    if (!this.ticker) {
      this.ticker = setInterval(() => this.tick(), PULSE_INTERVAL_MS);
    }
    super.onWillAppear(ev);
  }

  override onWillDisappear(ev: WillDisappearEvent): void {
    getBinder().unregisterSlot(ev.action.id);
  }

  override async onKeyDown(ev: KeyDownEvent): Promise<void> {
    const hit = getBinder().assignments().find((a) => a.context === ev.action.id);
    if (!hit?.session) return;
    this.manager.selectSession(hit.session.id);
    try {
      await focusVSCode();
    } catch (err) {
      streamDeck.logger.debug(`focusVSCode failed: ${err}`);
    }
  }

  /** Pulse PROCESSING slots every tick; refresh countdowns once per second. */
  private tick(): void {
    this.frame++;
    const assignments = getBinder().assignments();
    const anyProcessing = assignments.some((a) => a.session?.state === State.PROCESSING);
    const countdownDue = this.frame % COUNTDOWN_EVERY === 0 &&
      assignments.some((a) => a.session?.state === State.AWAITING_PERMISSION);
    if (anyProcessing || countdownDue) this.render();
  }

  protected render(): void {
    const now = Date.now();
    const assignments = getBinder().assignments();
    const selectedId = this.manager?.selectedSession?.id;
    const pulse = PULSE_SCALES[this.frame % PULSE_SCALES.length];

    for (const act of this.actions) {
      const session = assignments.find((a) => a.context === act.id)?.session ?? null;
      if (!session) {
        act.setTitle("");
        act.setImage(slotImage({ color: stateColor(null), selected: false }));
        continue;
      }
      act.setTitle(slotTitle(session, now));
      act.setImage(slotImage({
        color: stateColor(session.state),
        selected: session.id === selectedId,
        pulseScale: session.state === State.PROCESSING ? pulse : 1,
      }));
    }
  }
}
```

- [ ] **Step 3: Write `src/actions/status-button.ts`**

```typescript
import { action } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { State } from "../types";
import { COLORS, actionIcon } from "../renderer";

@action({ UUID: "ai.deepmentation.streamclaude.status" })
export class StatusButton extends ManagedAction {
  protected render(): void {
    const session = this.manager?.selectedSession;
    if (!session) {
      for (const act of this.actions) {
        act.setTitle("—");
        act.setImage(actionIcon(COLORS.empty, ""));
      }
      return;
    }

    const lines: string[] = [];
    switch (session.state) {
      case State.PROCESSING:
        lines.push("Working");
        if (session.currentTool) lines.push(session.currentTool);
        break;
      case State.AWAITING_PERMISSION:
        lines.push("Permission?");
        break;
      case State.AWAITING_ELICITATION:
        lines.push("Question?");
        break;
      case State.IDLE:
        lines.push(session.lastError ? "Error" : "Idle");
        break;
      default:
        lines.push(session.state);
    }
    if (session.activeWork > 0) {
      lines.push("", `${session.activeWork} agent${session.activeWork > 1 ? "s" : ""}`);
    }

    const color = session.state === State.IDLE && session.lastError ? COLORS.danger : COLORS.empty;
    for (const act of this.actions) {
      act.setTitle(lines.join("\n"));
      act.setImage(actionIcon(color, ""));
    }
  }
}
```

- [ ] **Step 4: Write `src/actions/mode-button.ts`**

```typescript
import { action } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon } from "../renderer";

const MODE_LABELS: Record<string, string> = {
  default: "Default",
  plan: "Plan",
  acceptEdits: "Accept",
  bypassPermissions: "Auto",
};

function shortModel(model: string | null): string {
  if (!model) return "";
  return model.replace(/^claude-/, "").split("-").slice(0, 2).join("-");
}

@action({ UUID: "ai.deepmentation.streamclaude.mode" })
export class ModeButton extends ManagedAction {
  protected render(): void {
    const session = this.manager?.selectedSession;
    const title = session
      ? [MODE_LABELS[session.permissionMode] ?? session.permissionMode, shortModel(session.model)].filter(Boolean).join("\n")
      : "—";
    for (const act of this.actions) {
      act.setTitle(title);
      act.setImage(actionIcon(COLORS.empty, ""));
    }
  }
}
```

- [ ] **Step 5: Write `src/actions/stop-button.ts`**

```typescript
import streamDeck, { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { State } from "../types";
import { COLORS, actionIcon } from "../renderer";

@action({ UUID: "ai.deepmentation.streamclaude.stop" })
export class StopButton extends ManagedAction {
  override onKeyDown(_ev: KeyDownEvent): void {
    const sent = this.manager?.interruptSelectedSession() ?? false;
    if (!sent) streamDeck.logger.warn("Stop: no selected session or PID not resolved");
  }

  protected render(): void {
    const session = this.manager?.selectedSession;
    const active = session && session.state !== State.DISCONNECTED && session.state !== State.IDLE;
    const icon = actionIcon(
      active ? COLORS.danger : COLORS.inactive,
      `<rect x="44" y="44" width="56" height="56" rx="8" fill="white"/>`,
    );
    for (const act of this.actions) {
      act.setTitle("Stop");
      act.setImage(icon);
    }
  }
}
```

- [ ] **Step 6: Write the three permission buttons**

`src/actions/approve-button.ts`:
```typescript
import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon } from "../renderer";
import { projectName } from "../util/project-name";

const CHECK = `<path d="M40 76 l20 20 l44 -44" stroke="white" stroke-width="14" fill="none" stroke-linecap="round"/>`;

@action({ UUID: "ai.deepmentation.streamclaude.approve" })
export class ApproveButton extends ManagedAction {
  override onKeyDown(_ev: KeyDownEvent): void {
    const session = this.manager?.selectedSession;
    if (session?.pendingPermission) this.manager.resolvePermission(session.id, true);
  }

  protected render(): void {
    const session = this.manager?.selectedSession;
    const active = !!session?.pendingPermission;
    for (const act of this.actions) {
      act.setTitle(active ? `Approve\n${projectName(session!.cwd)}` : "Approve");
      act.setImage(actionIcon(active ? COLORS.idle : COLORS.inactive, CHECK));
    }
  }
}
```

`src/actions/always-allow-button.ts`:
```typescript
import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon } from "../renderer";
import { projectName } from "../util/project-name";

const DOUBLE_CHECK =
  `<path d="M28 76 l16 16 l32 -32" stroke="white" stroke-width="11" fill="none" stroke-linecap="round"/>` +
  `<path d="M66 76 l16 16 l32 -32" stroke="white" stroke-width="11" fill="none" stroke-linecap="round"/>`;

@action({ UUID: "ai.deepmentation.streamclaude.always-allow" })
export class AlwaysAllowButton extends ManagedAction {
  override onKeyDown(_ev: KeyDownEvent): void {
    const session = this.manager?.selectedSession;
    if (session?.pendingPermission) this.manager.resolvePermissionAlwaysAllow(session.id);
  }

  protected render(): void {
    const session = this.manager?.selectedSession;
    const active = !!session?.pendingPermission;
    for (const act of this.actions) {
      act.setTitle(active ? `Always\n${projectName(session!.cwd)}` : "Always");
      act.setImage(actionIcon(active ? COLORS.permission : COLORS.inactive, DOUBLE_CHECK));
    }
  }
}
```

`src/actions/deny-button.ts`:
```typescript
import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon } from "../renderer";
import { projectName } from "../util/project-name";

const CROSS =
  `<path d="M48 48 l48 48 M96 48 l-48 48" stroke="white" stroke-width="14" fill="none" stroke-linecap="round"/>`;

@action({ UUID: "ai.deepmentation.streamclaude.deny" })
export class DenyButton extends ManagedAction {
  override onKeyDown(_ev: KeyDownEvent): void {
    const session = this.manager?.selectedSession;
    if (session?.pendingPermission) this.manager.resolvePermission(session.id, false);
  }

  protected render(): void {
    const session = this.manager?.selectedSession;
    const active = !!session?.pendingPermission;
    for (const act of this.actions) {
      act.setTitle(active ? `Deny\n${projectName(session!.cwd)}` : "Deny");
      act.setImage(actionIcon(active ? COLORS.danger : COLORS.inactive, CROSS));
    }
  }
}
```

- [ ] **Step 7: Write `src/plugin.ts`**

```typescript
import streamDeck from "@elgato/streamdeck";

import { HookServer } from "./hook-server";
import { SessionManager } from "./session-manager";
import { SlotBinder } from "./slot-binder";
import { PERMISSION_TIMEOUT_MS, debugFromEnv, portFromEnv, sessionTtlMsFromEnv } from "./config";
import { setBinder, setManager } from "./actions/base";

import { AlwaysAllowButton } from "./actions/always-allow-button";
import { ApproveButton } from "./actions/approve-button";
import { DenyButton } from "./actions/deny-button";
import { ModeButton } from "./actions/mode-button";
import { SessionSlot } from "./actions/session-slot";
import { StatusButton } from "./actions/status-button";
import { StopButton } from "./actions/stop-button";

// Global error handlers — prevent silent crashes (spec §7).
process.on("uncaughtException", (err) => {
  streamDeck.logger.error(`Uncaught exception: ${err}`);
});
process.on("unhandledRejection", (err) => {
  streamDeck.logger.error(`Unhandled rejection: ${err}`);
});

const sessionManager = new SessionManager({ sessionTtlMs: sessionTtlMsFromEnv() });
const slotBinder = new SlotBinder(sessionManager);
const hookServer = new HookServer(sessionManager, portFromEnv(), {
  debugEnabled: debugFromEnv(),
  permissionTimeoutMs: PERMISSION_TIMEOUT_MS,
});

setManager(sessionManager);
setBinder(slotBinder);

streamDeck.actions.registerAction(new SessionSlot());
streamDeck.actions.registerAction(new StatusButton());
streamDeck.actions.registerAction(new ModeButton());
streamDeck.actions.registerAction(new StopButton());
streamDeck.actions.registerAction(new ApproveButton());
streamDeck.actions.registerAction(new AlwaysAllowButton());
streamDeck.actions.registerAction(new DenyButton());

streamDeck.logger.setLevel("info");

// Port conflicts are logged, not fatal — the plugin keeps running (spec §7).
hookServer.start().then(() => {
  streamDeck.logger.info(`Hook server listening on :${hookServer.listeningPort}`);
}).catch((err) => {
  streamDeck.logger.error(`Failed to start hook server: ${err}`);
});

sessionManager.start();

async function shutdown(): Promise<void> {
  streamDeck.logger.info("Shutting down...");
  sessionManager.stop();
  await hookServer.stop();
}

process.on("SIGTERM", () => { shutdown(); });
process.on("SIGINT", () => { shutdown(); });

streamDeck.connect();
```

- [ ] **Step 8: Typecheck + full suite, commit**

```bash
npx tsc --noEmit && npm test
git add src/actions src/plugin.ts
git commit -m "feat: slot, status, mode, stop and permission actions with plugin wiring"
```

---

### Task 9: Build system (rollup, manifest, icons)

**Files:**
- Create: `rollup.config.mjs`, `ai.deepmentation.streamclaude.sdPlugin/manifest.json`, `ai.deepmentation.streamclaude.sdPlugin/imgs/*.svg`

**Interfaces:**
- Consumes: `src/plugin.ts` (Task 8).
- Produces: `npm run build` → `ai.deepmentation.streamclaude.sdPlugin/bin/plugin.js`.

- [ ] **Step 1: Copy and adapt rollup config**

```bash
cp /Users/thomas/Programmierung/agentsd/rollup.config.mjs .
```
Edit one line: `const sdPlugin = "com.paultyng.agentsd.sdPlugin";` → `const sdPlugin = "ai.deepmentation.streamclaude.sdPlugin";`

- [ ] **Step 2: Write `ai.deepmentation.streamclaude.sdPlugin/manifest.json`**

```json
{
  "$schema": "https://schemas.elgato.com/streamdeck/plugins/manifest.json",
  "Actions": [
    {
      "UUID": "ai.deepmentation.streamclaude.slot",
      "Name": "Session Slot",
      "Icon": "imgs/slot",
      "Tooltip": "Shows one Claude Code session. Press to select it and focus VS Code.",
      "Controllers": ["Keypad"],
      "States": [{ "Image": "imgs/slot", "ShowTitle": true, "TitleAlignment": "bottom", "TitleColor": "#FFFFFF" }]
    },
    {
      "UUID": "ai.deepmentation.streamclaude.status",
      "Name": "Status",
      "Icon": "imgs/status",
      "Tooltip": "State, tool and agent count of the selected session.",
      "Controllers": ["Keypad"],
      "States": [{ "Image": "imgs/status", "ShowTitle": true, "TitleAlignment": "middle", "TitleColor": "#FFFFFF" }]
    },
    {
      "UUID": "ai.deepmentation.streamclaude.mode",
      "Name": "Mode",
      "Icon": "imgs/mode",
      "Tooltip": "Permission mode and model of the selected session.",
      "Controllers": ["Keypad"],
      "States": [{ "Image": "imgs/mode", "ShowTitle": true, "TitleAlignment": "middle", "TitleColor": "#FFFFFF" }]
    },
    {
      "UUID": "ai.deepmentation.streamclaude.stop",
      "Name": "Stop",
      "Icon": "imgs/stop",
      "Tooltip": "Send interrupt (SIGINT) to the selected session.",
      "Controllers": ["Keypad"],
      "States": [{ "Image": "imgs/stop", "ShowTitle": true, "TitleAlignment": "bottom", "TitleColor": "#FFFFFF" }]
    },
    {
      "UUID": "ai.deepmentation.streamclaude.approve",
      "Name": "Approve",
      "Icon": "imgs/approve",
      "Tooltip": "Approve the selected session's pending permission.",
      "Controllers": ["Keypad"],
      "States": [{ "Image": "imgs/approve", "ShowTitle": true, "TitleAlignment": "bottom", "TitleColor": "#FFFFFF" }]
    },
    {
      "UUID": "ai.deepmentation.streamclaude.always-allow",
      "Name": "Always Allow",
      "Icon": "imgs/approve",
      "Tooltip": "Approve and allow this tool for the rest of the session.",
      "Controllers": ["Keypad"],
      "States": [{ "Image": "imgs/approve", "ShowTitle": true, "TitleAlignment": "bottom", "TitleColor": "#FFFFFF" }]
    },
    {
      "UUID": "ai.deepmentation.streamclaude.deny",
      "Name": "Deny",
      "Icon": "imgs/deny",
      "Tooltip": "Deny the selected session's pending permission.",
      "Controllers": ["Keypad"],
      "States": [{ "Image": "imgs/deny", "ShowTitle": true, "TitleAlignment": "bottom", "TitleColor": "#FFFFFF" }]
    }
  ],
  "Author": "thomas-deep",
  "Category": "Stream-Claude",
  "CategoryIcon": "imgs/plugin",
  "CodePath": "bin/plugin.js",
  "Description": "Up to five parallel Claude Code sessions on your Stream Deck: live state, permission approval, and stop control from hardware keys. Inspired by agentsd and claude-deck.",
  "Icon": "imgs/plugin",
  "Name": "Stream-Claude",
  "Nodejs": { "Version": "20", "Debug": "enabled" },
  "OS": [{ "Platform": "mac", "MinimumVersion": "13" }],
  "UUID": "ai.deepmentation.streamclaude",
  "Version": "0.1.0.0",
  "SDKVersion": 2,
  "Software": { "MinimumVersion": "6.6" }
}
```

- [ ] **Step 3: Generate the seven static icons**

```bash
mkdir -p ai.deepmentation.streamclaude.sdPlugin/imgs
cd ai.deepmentation.streamclaude.sdPlugin/imgs
for name in plugin slot status mode stop approve deny; do
  case $name in
    plugin|slot) fill="#1f6feb";;
    status|mode) fill="#30363d";;
    stop|deny)   fill="#da3633";;
    approve)     fill="#2ea043";;
  esac
  cat > "$name.svg" <<EOF
<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144">
  <rect width="144" height="144" rx="16" fill="$fill"/>
  <circle cx="72" cy="72" r="30" fill="#ffffff" opacity="0.9"/>
</svg>
EOF
done
cd ../..
```

- [ ] **Step 4: Build and verify**

Run: `npm run build`
Expected: `created ai.deepmentation.streamclaude.sdPlugin/bin/plugin.js` without errors.

- [ ] **Step 5: Commit**

```bash
git add rollup.config.mjs ai.deepmentation.streamclaude.sdPlugin
git commit -m "build: rollup bundle, Stream Deck manifest and icons"
```

---

### Task 10: Hook install scripts + docs (README, NOTICE, LICENSE)

**Files:**
- Create: `scripts/hooks.mjs`, `README.md`, `NOTICE`, `LICENSE`

**Interfaces:**
- Consumes: port 9210 constant (must match `src/config.ts` DEFAULT_PORT).
- Produces: `npm run hooks:install` / `hooks:uninstall` managing `~/.claude/settings.json`.

- [ ] **Step 1: Copy and adapt `scripts/hooks.mjs`**

```bash
mkdir -p scripts
cp /Users/thomas/Programmierung/agentsd/scripts/hooks.mjs scripts/
```
Edit one line: `const BASE_URL = "http://127.0.0.1:9200/hooks";` → `const BASE_URL = "http://127.0.0.1:9210/hooks";`

The `isOurs` predicate matches on this URL prefix, so agentsd's hooks (port 9200) are never touched — both plugins can coexist.

- [ ] **Step 2: Manual script verification (no side effects on real settings)**

```bash
HOME_BACKUP="$HOME" # not used; verification runs against a scratch HOME
mkdir -p /tmp/sc-hooks-test
HOME=/tmp/sc-hooks-test node -e "import('./scripts/hooks.mjs').then(m => m.install())"
HOME=/tmp/sc-hooks-test node -e "
import('node:fs').then(fs => {
  const s = JSON.parse(fs.readFileSync('/tmp/sc-hooks-test/.claude/settings.json', 'utf8'));
  const events = Object.keys(s.hooks);
  console.log('events:', events.length);
  if (events.length !== 16) process.exit(1);
  if (!s.hooks.PermissionRequest[0].hooks[0].url.includes('9210')) process.exit(1);
  console.log('OK');
})"
HOME=/tmp/sc-hooks-test node -e "import('./scripts/hooks.mjs').then(m => m.uninstall())"
HOME=/tmp/sc-hooks-test node -e "
import('node:fs').then(fs => {
  const s = JSON.parse(fs.readFileSync('/tmp/sc-hooks-test/.claude/settings.json', 'utf8'));
  if (s.hooks) process.exit(1);
  console.log('uninstall OK');
})"
```
Expected: `events: 16`, `OK`, `uninstall OK`.

Note: `~/.claude/settings.json` needs `mkdir -p ~/.claude` to exist — the scratch test works because `install()` writes via `writeFile` after the `.claude` dir exists. If it fails with ENOENT on the scratch HOME, add `await mkdir(dirname(SETTINGS_PATH), { recursive: true });` before `writeFile` in `writeSettings()` — that hardening is wanted anyway.

- [ ] **Step 3: Write `LICENSE` (MIT)**

```
MIT License

Copyright (c) 2026 thomas-deep

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

- [ ] **Step 4: Write `NOTICE`**

```
Stream-Claude
Copyright (c) 2026 thomas-deep

This project incorporates code and concepts from:

agentsd — https://github.com/paultyng/agentsd
Copyright (c) Paul Tyng, MIT License
(state machine, session manager, hook server, hook install scripts, tests)

claude-deck — https://github.com/etechlead/claude-deck
Copyright (c) etechlead, MIT License
(slot pool concept, pulse animation concept)
```

- [ ] **Step 5: Write `README.md`**

```markdown
# Stream-Claude

Up to five parallel [Claude Code](https://claude.ai/code) sessions on your
Stream Deck: live state per key, permission approval, and stop control from
hardware. Fully local — the plugin binds to `127.0.0.1` and makes no outbound
network connections.

## Requirements

- macOS 13+
- Stream Deck app 6.6+ and a Stream Deck device
- Node.js 20+
- Claude Code with HTTP hooks support

## How it works

```
Claude Code hooks → HTTP server (127.0.0.1:9210) → SessionManager → SlotBinder → Stream Deck keys
```

`PermissionRequest` hooks hold the HTTP response open (up to 120 s) so a key
press answers the prompt. On timeout an explicit deny is sent.

## Install

```sh
git clone <repository-url> && cd Stream-Claude
npm install
npm install -g @elgato/cli   # provides the `streamdeck` CLI
npm run build
npm run link                 # register plugin with Stream Deck
npm run hooks:install        # add HTTP hooks to ~/.claude/settings.json
```

Restart the Stream Deck app afterwards. Actions appear under "Stream-Claude".

## Recommended layout (MK.2, 3×5)

| | | | | |
|---|---|---|---|---|
| Slot | Slot | Slot | Slot | Slot |
| Status | Mode | Stop | *Hotkey: next window* | *Hotkey: prev window* |
| *Page ←* | *Page →* | Deny | Always | Approve |

Italic keys are native Stream Deck actions (hotkeys/navigation), not part of
this plugin. Configure `cmd+^` window-cycling hotkeys to flip between VS Code
windows after a slot press brings VS Code to the front.

## Behavior

- **Slot press** selects the session and focuses VS Code (only if it is
  already running — never launches it).
- **Selection**: with exactly one session it is always auto-selected. With
  two or more, selection changes only by pressing a slot — an incoming
  permission request never steals it.
- **Pulse** means the session is working. All other states are static colors:
  gold = permission prompt (with countdown), purple = question, green = idle.
- **Approve / Always / Deny** act on the selected session only and show its
  project name while a permission is pending; gray and inert otherwise.
- **Retention**: a slot frees on session end or after 60 minutes without
  activity.

## Configuration

| Env var | Default | Effect |
|---|---|---|
| `STREAMCLAUDE_PORT` | `9210` | Hook server port |
| `STREAMCLAUDE_SESSION_TTL_MIN` | `60` | Minutes of inactivity before a session is dropped |
| `STREAMCLAUDE_DEBUG` | unset | `1` exposes `GET /debug/sessions` |

## Uninstall

```sh
npm run hooks:uninstall
npm run unlink
```

## Acknowledgments

Stream-Claude stands on the shoulders of
[agentsd](https://github.com/paultyng/agentsd) by Paul Tyng (state machine,
hook server, permission handling) and
[claude-deck](https://github.com/etechlead/claude-deck) by etechlead
(slot pool and pulse animation concept). Both MIT — see `NOTICE`.

## License

MIT — see `LICENSE`.
```

- [ ] **Step 6: Commit**

```bash
git add scripts README.md NOTICE LICENSE
git commit -m "docs: hooks installer, README, NOTICE with attribution, MIT license"
```

---

### Task 11: Manual smoke test (with the user)

**Files:** none — hardware/integration verification. This task needs the user at the machine.

- [ ] **Step 1: Final automated gate**

```bash
npm test && npx tsc --noEmit && npm run build
```
Expected: everything green.

- [ ] **Step 2: Uninstall agentsd (user decision from this session)**

```bash
cd /Users/thomas/Programmierung/agentsd
npm run hooks:uninstall
npm run unlink
cd /Users/thomas/Programmierung/Stream-Claude
```
Expected: agentsd hooks removed from `~/.claude/settings.json`, plugin unregistered.

- [ ] **Step 3: Install Stream-Claude**

```bash
npm run link
npm run hooks:install
```
Then: restart the Stream Deck app. Verify hooks:
```bash
grep -c "9210" ~/.claude/settings.json   # expected: 16
```

- [ ] **Step 4: Place keys (user, in the Stream Deck app)**

Row 1: five "Session Slot" keys. Row 2: Status, Mode, Stop + two native hotkey keys (`cmd+^`, `cmd+shift+^`). Row 3: two native page-nav keys + Deny, Always, Approve.

- [ ] **Step 5: Live checks (user + Claude Code)**

1. Start a Claude Code session in any project → slot 1 turns green with the project name; Status shows Idle.
2. Submit a prompt → slot pulses blue; Status shows Working + tool.
3. Trigger a permission prompt (e.g. a Bash command outside allowed rules) → slot turns static gold with countdown; Approve/Always/Deny show the project name.
4. Press Approve → session continues (slot pulses blue again).
5. Start a second session in another project → second slot fills; selection stays on the first; permission prompts in session 2 do NOT move the frame.
6. Press slot 2 → frame moves, VS Code comes to front.
7. Press Stop during processing → session interrupts.
8. `STREAMCLAUDE_DEBUG=1` (via Stream Deck dev mode) + `curl http://127.0.0.1:9210/debug/sessions` → JSON snapshot.

- [ ] **Step 6: Tag the result**

```bash
git tag v0.1.0
```

---

## Self-Review (completed during planning)

- **Spec coverage:** §1 local-only ✓ (T6 binds 127.0.0.1, no outbound code anywhere); §2 seven actions ✓ (T8/T9); §3 modules ✓ (T1–T8); §4 colors/pulse/countdown/frame ✓ (T7/T8); §5 click/selection/permission buttons/stop ✓ (T4/T8); §6 TTL + overflow ✓ (T4/T5); §7 error cases ✓ (T4 guard + deny-on-end, T6 timeout deny, T8 focus catch + port-conflict log); §8 test plan ✓ (T1–T6 automated, renderer/platform manual per spec); §9 env vars ✓ (T2); §10 hooks install ✓ (T10); §11 deferred items excluded ✓.
- **Placeholder scan:** no TBDs; every code step carries full content; ported files use exact `cp` sources plus explicitly listed edits.
- **Type consistency:** `PendingPermission.deadline` (T1) ↔ hook-server sets it (T6) ↔ slot countdown reads it (T8) ↔ snapshot exposes `permissionDeadline` (T4). `SessionState.createdAt` (T1) ↔ binder tiebreak (T5). `selectionChanged` event name consistent across T4 base listener (T8). `allSessions()` used by binder (T5) and defined in T4.
