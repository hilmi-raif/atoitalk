import { useAutoCaptcha } from "@/hooks/use-auto-captcha";
import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

describe("useAutoCaptcha", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("tracks token verification, error, expiration, and manual reset", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const resetMock = vi.fn();

    const { result } = renderHook(() => useAutoCaptcha());

    expect(result.current.captchaToken).toBeNull();
    expect(result.current.isCaptchaSolving).toBe(true);

    result.current.captchaProps.ref.current = {
      reset: resetMock,
      execute: vi.fn(),
      getResponse: vi.fn(),
    };

    act(() => {
      result.current.captchaProps.onVerify("token-123");
    });

    expect(result.current.captchaToken).toBe("token-123");
    expect(result.current.isCaptchaSolving).toBe(false);

    act(() => {
      result.current.captchaProps.onError();
    });

    expect(result.current.captchaToken).toBeNull();
    expect(result.current.isCaptchaSolving).toBe(true);
    expect(warnSpy).toHaveBeenCalledWith("Captcha failed to load, retrying...");

    act(() => {
      result.current.captchaProps.onVerify("token-456");
      result.current.captchaProps.onExpire();
    });

    expect(result.current.captchaToken).toBeNull();
    expect(result.current.isCaptchaSolving).toBe(true);
    expect(resetMock).toHaveBeenCalledTimes(1);

    act(() => {
      result.current.captchaProps.onVerify("token-789");
      result.current.resetCaptcha();
    });

    expect(result.current.captchaToken).toBeNull();
    expect(result.current.isCaptchaSolving).toBe(true);
    expect(resetMock).toHaveBeenCalledTimes(2);
  });
});
