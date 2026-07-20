import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon, actionIconFilled } from "../renderer";
import { projectName } from "../util/project-name";

const CROSS = `<path d="M18 6 6 18M6 6l12 12"/>`;

@action({ UUID: "ai.deepmentation.streamclaude.deny" })
export class DenyButton extends ManagedAction {
  override onKeyDown(_ev: KeyDownEvent): void {
    const session = this.manager?.selectedSession;
    if (session?.pendingPermission) this.manager.resolvePermission(session.id, false);
  }

  protected render(): void {
    const session = this.manager?.selectedSession;
    const active = !!session?.pendingPermission;
    for (const act of this.actions) {
      act.setTitle(active ? `Deny\n${projectName(session!.cwd)}` : "Deny");
      act.setImage(active ? actionIconFilled(COLORS.danger, CROSS) : actionIcon(COLORS.inactive, CROSS));
    }
  }
}
