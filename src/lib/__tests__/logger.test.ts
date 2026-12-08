import { debugLog, errorLog, warnLog } from "@/lib/logger";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("logger", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("forwards arguments to console.log, console.warn, and console.error when debug logging is enabled", () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});

    debugLog("debug-msg", { a: 1 });
    warnLog("warn-msg", { b: 2 });
    errorLog("error-msg", new Error("boom"));

    expect(logSpy).toHaveBeenCalledWith("debug-msg", { a: 1 });
    expect(warnSpy).toHaveBeenCalledWith("warn-msg", { b: 2 });
    expect(errorSpy).toHaveBeenCalledWith("error-msg", expect.any(Error));
  });
});
