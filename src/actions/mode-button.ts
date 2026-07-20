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
      act.setImage(actionIcon(COLORS.inactive, ""));
    }
  }
}
