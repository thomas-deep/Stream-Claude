import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon } from "../renderer";
import { projectName } from "../util/project-name";

const CHECK = `<path d="M40 76 l20 20 l44 -44" stroke="white" stroke-width="14" fill="none" stroke-linecap="round"/>`;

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
      act.setImage(actionIcon(active ? COLORS.idle : COLORS.inactive, CHECK));
    }
  }
}
