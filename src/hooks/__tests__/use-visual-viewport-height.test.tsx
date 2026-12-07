import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useVisualViewportHeight } from "../use-visual-viewport-height";

describe("useVisualViewportHeight", () => {
  const originalVisualViewport = window.visualViewport;
  const originalRequestAnimationFrame = window.requestAnimationFrame;
  const originalCancelAnimationFrame = window.cancelAnimationFrame;

  afterEach(() => {
    Object.defineProperty(window, "visualViewport", {
      configurable: true,
      value: originalVisualViewport,
    });
    window.requestAnimationFrame = originalRequestAnimationFrame;
    window.cancelAnimationFrame = originalCancelAnimationFrame;
    vi.restoreAllMocks();
  });

  it("returns the current visual viewport height and updates after viewport changes", () => {
    const viewport = new EventTarget() as VisualViewport;
    Object.defineProperty(viewport, "height", { configurable: true, value: 700 });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });

    let frame: FrameRequestCallback | undefined;
    window.requestAnimationFrame = vi.fn((callback) => {
      frame = callback;
      return 1;
    });

    const { result } = renderHook(() => useVisualViewportHeight());
    expect(result.current).toBe(700);

    act(() => {
      Object.defineProperty(viewport, "height", { configurable: true, value: 480 });
      viewport.dispatchEvent(new Event("resize"));
      frame?.(0);
    });

    expect(result.current).toBe(480);
  });

  it("falls back to undefined when visualViewport is unavailable", () => {
    Object.defineProperty(window, "visualViewport", { configurable: true, value: undefined });
    const { result } = renderHook(() => useVisualViewportHeight());
    expect(result.current).toBeUndefined();
  });

  it("rechecks the visual viewport after a window resize", () => {
    const viewport = new EventTarget() as VisualViewport;
    Object.defineProperty(viewport, "height", { configurable: true, value: 700 });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    let frame: FrameRequestCallback | undefined;
    window.requestAnimationFrame = vi.fn((callback) => {
      frame = callback;
      return 1;
    });
    const { result } = renderHook(() => useVisualViewportHeight());

    act(() => {
      Object.defineProperty(viewport, "height", { configurable: true, value: 650 });
      window.dispatchEvent(new Event("resize"));
      frame?.(0);
    });

    expect(result.current).toBe(650);
  });

  it("removes resize listeners and cancels a pending frame on unmount", () => {
    const viewport = new EventTarget() as VisualViewport;
    Object.defineProperty(viewport, "height", { configurable: true, value: 700 });
    Object.defineProperty(window, "visualViewport", { configurable: true, value: viewport });
    window.requestAnimationFrame = vi.fn(() => 23);
    window.cancelAnimationFrame = vi.fn();
    const removeWindowListener = vi.spyOn(window, "removeEventListener");
    const removeViewportListener = vi.spyOn(viewport, "removeEventListener");

    const { unmount } = renderHook(() => useVisualViewportHeight());
    act(() => viewport.dispatchEvent(new Event("resize")));
    unmount();

    expect(removeWindowListener).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(removeViewportListener).toHaveBeenCalledWith("resize", expect.any(Function));
    expect(window.cancelAnimationFrame).toHaveBeenCalledWith(23);
  });
});
