import streamDeck, { action, type KeyDownEvent, type WillAppearEvent, type WillDisappearEvent } from "@elgato/streamdeck";
import { ManagedAction, getBinder } from "./base";
import { DEFAULT_FRONTEND, focusApp } from "../platform/macos";
import { PULSE_SCALES, slotImage } from "../renderer";
import { projectName } from "../util/project-name";
import { State } from "../types";
import type { SessionState } from "../types";

const PULSE_INTERVAL_MS = 200;

/** Ticks per 1-second countdown refresh (1000 / PULSE_INTERVAL_MS). */
const COUNTDOWN_EVERY = 5;

/** Max characters per title line before we force a break. */
const LINE_MAX = 9;

/**
 * Force line breaks into long names: the Stream Deck never wraps titles,
 * it only shrinks the font. Prefer breaking after -, _, . or space;
 * fall back to a hard break. At most two lines; overflow gets an ellipsis.
 */
export function wrapName(name: string, max = LINE_MAX): string {
  if (name.length <= max) return name;
  let breakAt = -1;
  for (let i = 1; i <= max && i < name.length; i++) {
    if ("-_. ".includes(name[i - 1])) breakAt = i;
  }
  if (breakAt === -1) breakAt = max;
  let rest = name.slice(breakAt);
  if (rest.length > max) rest = `${rest.slice(0, max - 1)}…`;
  return `${name.slice(0, breakAt)}\n${rest}`;
}

function slotTitle(session: SessionState, now: number): string {
  const name = wrapName(projectName(session.cwd));
  switch (session.state) {
    case State.PROCESSING:
      return session.currentTool ? `${name}\n${session.currentTool}` : name;
    case State.AWAITING_PERMISSION: {
      const deadline = session.pendingPermission?.deadline;
      const secs = deadline ? Math.max(0, Math.ceil((deadline - now) / 1000)) : 0;
      return `${session.pendingPermission?.toolName ?? "?"}? ${secs}s\n${name}`;
    }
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
      await focusApp(hit.session.frontend ?? DEFAULT_FRONTEND);
    } catch (err) {
      streamDeck.logger.debug(`focusApp failed: ${err}`);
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
        act.setImage(slotImage({ state: null, selected: false }));
        continue;
      }
      act.setTitle(slotTitle(session, now));
      act.setImage(slotImage({
        state: session.state,
        selected: session.id === selectedId,
        pulseScale: session.state === State.PROCESSING ? pulse : 1,
      }));
    }
  }
}
