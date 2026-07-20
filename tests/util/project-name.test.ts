import { describe, expect, it } from "vitest";
import { projectName } from "../../src/util/project-name";

describe("projectName", () => {
  it("returns the basename of a path", () => {
    expect(projectName("/Users/thomas/Programmierung/Stream-Claude")).toBe("Stream-Claude");
  });
  it("tolerates trailing slashes", () => {
    expect(projectName("/tmp/foo/")).toBe("foo");
  });
  it("falls back for empty or unknown cwd", () => {
    expect(projectName("")).toBe("?");
    expect(projectName("unknown")).toBe("unknown");
  });
});
