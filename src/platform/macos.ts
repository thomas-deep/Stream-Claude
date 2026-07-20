import { execFile } from "node:child_process";

function runAppleScript(script: string): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile("osascript", ["-e", script], (err, stdout) => {
      if (err) reject(err);
      else resolve(stdout.trim());
    });
  });
}

/**
 * Bring Visual Studio Code to the foreground — but only if it is already
 * running. A plain `activate` would launch the app when absent, which we
 * never want from a hardware key. Resolves false when VS Code is not running.
 */
export async function focusVSCode(): Promise<boolean> {
  const out = await runAppleScript(`
    tell application "System Events"
      if exists (process "Code") then
        tell application "Visual Studio Code" to activate
        return "ok"
      end if
    end tell
    return "no"
  `);
  return out === "ok";
}
