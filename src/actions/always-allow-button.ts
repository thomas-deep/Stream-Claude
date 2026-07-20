import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon } from "../renderer";
import { projectName } from "../util/project-name";

const DOUBLE_CHECK =
  `<path d="M28 76 l16 16 l32 -32" stroke="white" stroke-width="11" fill="none" stroke-linecap="round"/>` +
  `<path d="M66 76 l16 16 l32 -32" stroke="white" stroke-width="11" fill="none" stroke-linecap="round"/>`;

@action({ UUID: "ai.deepmentation.streamclaude.always-allow" })
export class AlwaysAllowButton extends ManagedAction {
  override onKeyDown(_ev: KeyDownEvent): void {
    const session = this.manager?.selectedSession;
    if (session?.pendingPermission) this.manager.resolvePermissionAlwaysAllow(session.id);
  }

  protected render(): void {
    const session = this.manager?.selectedSession;
    const active = !!session?.pendingPermission;
    for (const act of this.actions) {
      act.setTitle(active ? `Always\n${projectName(session!.cwd)}` : "Always");
      act.setImage(actionIcon(active ? COLORS.permission : COLORS.inactive, DOUBLE_CHECK));
    }
  }
}
