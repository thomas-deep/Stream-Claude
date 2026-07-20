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

    it("denies a superseded permission with a supersede message", () => {
      const first = withPending();
      const second = pending("Edit");
      m.setPendingPermission("a", second);
      const body = lastBody(first.res) as { hookSpecificOutput: { decision: { behavior: string; message: string } } };
      expect(body.hookSpecificOutput.decision.behavior).toBe("deny");
      expect(body.hookSpecificOutput.decision.message).toBe("Superseded by a newer permission request");
      expect(m.allSessions()[0].pendingPermission?.toolName).toBe("Edit");
    });

    it("StopFailure escapes AWAITING_PERMISSION and clears the pending permission", () => {
      withPending();
      m.handleEvent("StopFailure", { session_id: "a", error: "crashed" });
      expect(m.allSessions()[0].state).toBe(State.IDLE);
      expect(m.allSessions()[0].pendingPermission).toBeNull();
    });

    it("StopFailure denies the held permission with a crash-specific message", () => {
      const p = withPending();
      m.handleEvent("StopFailure", { session_id: "a", error: "crashed" });
      const body = lastBody(p.res) as { hookSpecificOutput: { decision: { behavior: string; message: string } } };
      expect(body.hookSpecificOutput.decision.behavior).toBe("deny");
      expect(body.hookSpecificOutput.decision.message).toBe("Agent stopped due to error");
    });
  });

  describe("frontend detection", () => {
    it("detects and caches the frontend once per PID", async () => {
      let calls = 0;
      const md = new SessionManager({
        detectFrontend: async () => { calls++; return { appName: "Claude", processName: "Claude" }; },
      });
      md.handleEvent("SessionStart", { session_id: "a", cwd: "/p" });
      md.setSessionPid("a", 4711);
      md.setSessionPid("a", 4711); // same PID again → no re-detection
      await new Promise((r) => setTimeout(r, 0));
      expect(md.allSessions()[0].frontend?.appName).toBe("Claude");
      expect(calls).toBe(1);
      expect(md.getSnapshot()[0].frontendApp).toBe("Claude");
      md.stop();
    });

    it("leaves frontend null without a detector", () => {
      m.handleEvent("SessionStart", { session_id: "a" });
      m.setSessionPid("a", 4711);
      expect(m.allSessions()[0].frontend).toBeNull();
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
