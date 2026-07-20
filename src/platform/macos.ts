import { execFile } from "node:child_process";
import type { FrontendApp } from "../types";

function runAppleScript(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("osascript", ["-e", script], (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

function ps(args: string[]): Promise<string> {
  return new Promise((resolve) => {
    execFile("ps", args, (err, stdout) => resolve(err ? "" : stdout));
  });
}

/** Fallback when a session's frontend could not be detected. */
export const DEFAULT_FRONTEND: FrontendApp = { appName: "Visual Studio Code", processName: "Code" };

/**
 * Known Claude Code frontends, matched against ancestor process paths.
 * `appName` is what `tell application` expects; `processName` is what
 * System Events reports (often different, e.g. VS Code runs as "Code").
 */
const FRONTEND_APPS: ReadonlyArray<FrontendApp & { marker: string }> = [
  { marker: "Visual Studio Code.app", appName: "Visual Studio Code", processName: "Code" },
  { marker: "Claude.app", appName: "Claude", processName: "Claude" },
  { marker: "Ghostty.app", appName: "Ghostty", processName: "Ghostty" },
  { marker: "iTerm.app", appName: "iTerm", processName: "iTerm2" },
  { marker: "Terminal.app", appName: "Terminal", processName: "Terminal" },
];

/**
 * Detect which frontend application a Claude Code process belongs to by
 * walking its ancestor chain (`ps -o ppid=,command=`) until a known .app
 * bundle path shows up. Resolves null when nothing matches (e.g. a bare
 * SSH session) — callers fall back to DEFAULT_FRONTEND.
 */
export async function detectFrontend(pid: number): Promise<FrontendApp | null> {
  let current = pid;
  for (let hop = 0; hop < 20 && current > 1; hop++) {
    const out = await ps(["-o", "ppid=,command=", "-p", String(current)]);
    const m = out.trim().match(/^(\d+)\s+(.*)$/s);
    if (!m) return null;
    const [, ppidStr, command] = m;
    for (const f of FRONTEND_APPS) {
      if (command.includes(f.marker)) {
        return { appName: f.appName, processName: f.processName };
      }
    }
    current = Number.parseInt(ppidStr, 10);
  }
  return null;
}

/**
 * Bring an application to the foreground — but only if it is already
 * running. A plain `activate` would launch the app when absent, which we
 * never want from a hardware key. Resolves false when it is not running.
 */
export async function focusApp(app: FrontendApp): Promise<boolean> {
  const out = await runAppleScript(`
    tell application "System Events"
      if exists (process "${app.processName}") then
        tell application "${app.appName}" to activate
        return "ok"
      end if
    end tell
    return "no"
  `);
  return out === "ok";
}
