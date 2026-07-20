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
    let status: number | "rejected";
    try {
      const res = await fetch(`${base}/hooks/SessionStart`, {
        method: "POST",
        body: JSON.stringify({ session_id: "a", pad: "x".repeat(1_100_000) }),
      });
      status = res.status;
    } catch {
      status = "rejected";
    }
    // Server either responds 413 or destroys the socket mid-body; both prove the cap.
    expect([413, "rejected"]).toContain(status);
  });

  it("serves the debug snapshot when enabled", async () => {
    await post("SessionStart", { session_id: "a", cwd: "/p" });
    const res = await fetch(`${base}/debug/sessions`);
    expect(res.status).toBe(200);
    const snap = (await res.json()) as Array<{ id: string }>;
    expect(snap[0].id).toBe("a");
  });

  it("passes AskUserQuestion through immediately as a question state", async () => {
    await post("SessionStart", { session_id: "a", cwd: "/p" });
    const res = await post("PermissionRequest", { session_id: "a", tool_name: "AskUserQuestion" });
    // Responds instantly with {} — never held, never a decision.
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({});
    expect(manager.allSessions()[0].state).toBe(State.AWAITING_ELICITATION);
    expect(manager.allSessions()[0].pendingPermission).toBeNull();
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

  it("defaults to port 9210 when no port is given", () => {
    // Assert the wiring without binding: the real plugin may already be
    // running on 9210 while the suite runs, which would make a bind flaky.
    const m2 = new SessionManager();
    const s2 = new HookServer(m2);
    expect((s2 as unknown as { port: number }).port).toBe(9210);
    m2.stop();
  });
});
