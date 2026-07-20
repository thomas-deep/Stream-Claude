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
        act.setImage(actionIcon(COLORS.inactive, ""));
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

    const isError = session.state === State.IDLE && !!session.lastError;
    const color = isError ? COLORS.danger : COLORS.inactive;
    const glyph = isError
      ? `<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><path d="M12 9v4"/><path d="M12 17h.01"/>`
      : "";
    for (const act of this.actions) {
      act.setTitle(lines.join("\n"));
      act.setImage(actionIcon(color, glyph));
    }
  }
}
