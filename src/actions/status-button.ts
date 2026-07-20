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
