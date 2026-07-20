import { action, type KeyDownEvent } from "@elgato/streamdeck";
import { ManagedAction } from "./base";
import { COLORS, actionIcon, actionIconFilled } from "../renderer";
import { projectName } from "../util/project-name";

const DOUBLE_CHECK = `<path d="M18 6 7 17l-5-5"/><path d="m22 10-7.5 7.5L13 16"/>`;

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
      act.setImage(active ? actionIconFilled(COLORS.permission, DOUBLE_CHECK) : actionIcon(COLORS.inactive, DOUBLE_CHECK));
    }
  }
}
