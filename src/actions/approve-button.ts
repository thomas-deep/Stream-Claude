import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon, actionIconFilled } from "../renderer";
import { projectName } from "../util/project-name";

const CHECK = `<path d="M4 12l6 6L20 6"/>`;

@action({ UUID: "ai.deepmentation.streamclaude.approve" })
export class ApproveButton extends ManagedAction {
  override onKeyDown(_ev: KeyDownEvent): void {
    const session = this.manager?.selectedSession;
    if (session?.pendingPermission) this.manager.resolvePermission(session.id, true);
  }

  protected render(): void {
    const session = this.manager?.selectedSession;
    const active = !!session?.pendingPermission;
    for (const act of this.actions) {
      act.setTitle(active ? `Approve\n${projectName(session!.cwd)}` : "Approve");
      act.setImage(active ? actionIconFilled(COLORS.idle, CHECK) : actionIcon(COLORS.inactive, CHECK));
    }
  }
}
