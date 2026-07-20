import { SingletonAction, type WillAppearEvent } from "@elgato/streamdeck";
import type { SessionManager } from "../session-manager";
import type { SlotBinder } from "../slot-binder";

let _manager: SessionManager;
let _binder: SlotBinder;

export function setManager(m: SessionManager): void {
  _manager = m;
}

export function setBinder(b: SlotBinder): void {
  _binder = b;
}

export function getBinder(): SlotBinder {
  return _binder;
}

/**
 * Base for actions that render from SessionManager state. Binds listeners
 * once on first appearance and re-renders on every session/selection change.
 */
export abstract class ManagedAction extends SingletonAction {
  private listenersBound = false;

  protected get manager(): SessionManager {
    return _manager;
  }

  override onWillAppear(_ev: WillAppearEvent): void {
    if (!this.listenersBound && _manager) {
      _manager.on("sessionUpdated", () => this.render());
      _manager.on("selectionChanged", () => this.render());
      this.listenersBound = true;
    }
    this.render();
  }

  protected abstract render(): void;
}
