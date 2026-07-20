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
