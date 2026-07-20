import streamDeck from "@elgato/streamdeck";

import { HookServer } from "./hook-server";
import { SessionManager } from "./session-manager";
import { SlotBinder } from "./slot-binder";
import { PERMISSION_TIMEOUT_MS, debugFromEnv, portFromEnv, sessionTtlMsFromEnv } from "./config";
import { setBinder, setManager } from "./actions/base";
import { detectFrontend } from "./platform/macos";

import { AlwaysAllowButton } from "./actions/always-allow-button";
import { ApproveButton } from "./actions/approve-button";
import { DenyButton } from "./actions/deny-button";
import { ModeButton } from "./actions/mode-button";
import { SessionSlot } from "./actions/session-slot";
import { StatusButton } from "./actions/status-button";
import { StopButton } from "./actions/stop-button";

// Global error handlers — prevent silent crashes (spec §7).
process.on("uncaughtException", (err) => {
  streamDeck.logger.error(`Uncaught exception: ${err}`);
});
process.on("unhandledRejection", (err) => {
  streamDeck.logger.error(`Unhandled rejection: ${err}`);
});

const sessionManager = new SessionManager({ sessionTtlMs: sessionTtlMsFromEnv(), detectFrontend });
const slotBinder = new SlotBinder(sessionManager);
const hookServer = new HookServer(sessionManager, portFromEnv(), {
  debugEnabled: debugFromEnv(),
  permissionTimeoutMs: PERMISSION_TIMEOUT_MS,
});

setManager(sessionManager);
setBinder(slotBinder);

streamDeck.actions.registerAction(new SessionSlot());
streamDeck.actions.registerAction(new StatusButton());
streamDeck.actions.registerAction(new ModeButton());
streamDeck.actions.registerAction(new StopButton());
streamDeck.actions.registerAction(new ApproveButton());
streamDeck.actions.registerAction(new AlwaysAllowButton());
streamDeck.actions.registerAction(new DenyButton());

streamDeck.logger.setLevel("info");

// Port conflicts are logged, not fatal — the plugin keeps running (spec §7).
hookServer.start().then(() => {
  streamDeck.logger.info(`Hook server listening on :${hookServer.listeningPort}`);
}).catch((err) => {
  streamDeck.logger.error(`Failed to start hook server: ${err}`);
});

sessionManager.start();

async function shutdown(): Promise<void> {
  streamDeck.logger.info("Shutting down...");
  sessionManager.stop();
  await hookServer.stop();
}

process.on("SIGTERM", () => { shutdown().finally(() => process.exit(0)); });
process.on("SIGINT", () => { shutdown().finally(() => process.exit(0)); });

streamDeck.connect();
