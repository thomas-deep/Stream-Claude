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
