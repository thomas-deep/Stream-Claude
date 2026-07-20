/** Display name for a session: the basename of its working directory. */
export function projectName(cwd: string): string {
  return cwd.split("/").filter(Boolean).pop() ?? "?";
}
