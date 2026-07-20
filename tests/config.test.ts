import { describe, expect, it } from "vitest";
import { PERMISSION_TIMEOUT_MS, debugFromEnv, parseIntEnv, portFromEnv, sessionTtlMsFromEnv } from "../src/config";

describe("config", () => {
  it("parses positive integers and rejects garbage", () => {
    expect(parseIntEnv("9300", 9210)).toBe(9300);
    expect(parseIntEnv(undefined, 9210)).toBe(9210);
    expect(parseIntEnv("abc", 9210)).toBe(9210);
    expect(parseIntEnv("-5", 9210)).toBe(9210);
    expect(parseIntEnv("0", 9210)).toBe(9210);
  });

  it("reads port with default 9210", () => {
    expect(portFromEnv({})).toBe(9210);
    expect(portFromEnv({ STREAMCLAUDE_PORT: "9300" })).toBe(9300);
  });

  it("reads session TTL in minutes, returns ms, default 60 min", () => {
    expect(sessionTtlMsFromEnv({})).toBe(60 * 60 * 1000);
    expect(sessionTtlMsFromEnv({ STREAMCLAUDE_SESSION_TTL_MIN: "5" })).toBe(5 * 60 * 1000);
  });

  it("debug only on exactly '1'", () => {
    expect(debugFromEnv({})).toBe(false);
    expect(debugFromEnv({ STREAMCLAUDE_DEBUG: "1" })).toBe(true);
    expect(debugFromEnv({ STREAMCLAUDE_DEBUG: "true" })).toBe(false);
  });

  it("permission timeout is 120s", () => {
    expect(PERMISSION_TIMEOUT_MS).toBe(120_000);
  });
});
