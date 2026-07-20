import streamDeck, { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { State } from "../types";
import { COLORS, actionIcon } from "../renderer";

@action({ UUID: "de.deepmentation.streamclaude.stop" })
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
