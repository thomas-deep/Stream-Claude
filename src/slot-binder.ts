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

  constructor(private readonly manager: SessionManager) {
    manager.on("sessionUpdated", () => this.recompute());
  }

  registerSlot(context: string, column: number): void {
    this.slots.set(context, column);
  }

  unregisterSlot(context: string): void {
    this.slots.delete(context);
    for (const [sid, ctx] of this.bound) {
      if (ctx === context) this.bound.delete(sid);
    }
  }

  private recompute(): void {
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
  }

  /** Current mapping, one entry per registered slot, ordered by column. */
  assignments(): Array<{ context: string; session: SessionState | null }> {
    this.recompute();

    const sessions = this.manager.allSessions();
    const displayed = [...sessions]
      .sort((a, b) => b.lastActivity - a.lastActivity || a.createdAt - b.createdAt)
      .slice(0, this.slots.size);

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
