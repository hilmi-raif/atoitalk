import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { registerAppBackHandler, useOverlayHistory } from "../use-overlay-history";

afterEach(() => {
  cleanup();
  registerAppBackHandler(null);
  vi.restoreAllMocks();
});

it("blocks popstate listeners registered before the app handler", () => {
  // simulates BrowserRouter attaching its capture listener after module import
  const routerListener = vi.fn();
  window.addEventListener("popstate", routerListener, true);
  try {
    registerAppBackHandler(vi.fn());
    renderHook(() => useOverlayHistory(true, vi.fn()));
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(routerListener).not.toHaveBeenCalled();
  } finally {
    window.removeEventListener("popstate", routerListener, true);
  }
});

it("closes only the top layer on Back", () => {
  const parent = vi.fn();
  const child = vi.fn();
  renderHook(() => useOverlayHistory(true, parent));
  renderHook(() => useOverlayHistory(true, child));
  act(() => window.dispatchEvent(new PopStateEvent("popstate")));
  expect(child).toHaveBeenCalledOnce();
  expect(parent).not.toHaveBeenCalled();
  act(() => window.dispatchEvent(new PopStateEvent("popstate")));
  expect(parent).toHaveBeenCalledOnce();
});

it("does not close a nested overlay while any underlying overlay is locked", () => {
  const parent = vi.fn();
  const child = vi.fn();
  renderHook(() => useOverlayHistory(true, parent, true));
  renderHook(() => useOverlayHistory(true, child));

  act(() => window.dispatchEvent(new PopStateEvent("popstate")));

  expect(child).not.toHaveBeenCalled();
  expect(parent).not.toHaveBeenCalled();
});

it("blocks Back during submit then allows it after completion", () => {
  const close = vi.fn();
  const { rerender } = renderHook(({ locked }) => useOverlayHistory(true, close, locked), {
    initialProps: { locked: true },
  });
  act(() => window.dispatchEvent(new PopStateEvent("popstate")));
  expect(close).not.toHaveBeenCalled();
  rerender({ locked: false });
  act(() => window.dispatchEvent(new PopStateEvent("popstate")));
  expect(close).toHaveBeenCalledOnce();
});

it("keeps the top overlay open while the app-wide loading lock is active", () => {
  const close = vi.fn();
  const appBack = vi.fn();
  registerAppBackHandler(appBack, { locked: () => true });
  renderHook(() => useOverlayHistory(true, close));

  act(() => window.dispatchEvent(new PopStateEvent("popstate")));

  expect(close).not.toHaveBeenCalled();
  expect(appBack).not.toHaveBeenCalled();
});

it("does not navigate backward after the overlay navigates to another route", async () => {
  const back = vi.spyOn(history, "back");
  const { unmount } = renderHook(() => useOverlayHistory(true, vi.fn()));
  unmount();
  history.pushState({ idx: 1 }, "", "/login");
  await act(async () => {
    await Promise.resolve();
  });
  expect(back).not.toHaveBeenCalled();
  history.replaceState(null, "", "/");
});

it("delegates Back to the app when no overlay is open", () => {
  const handleBack = vi.fn();
  registerAppBackHandler(handleBack);
  act(() => window.dispatchEvent(new PopStateEvent("popstate")));
  expect(handleBack).toHaveBeenCalledOnce();
});

it("pushes a same-URL history entry on route change so Back cannot expose the previous page", () => {
  const pushSpy = vi.spyOn(history, "pushState");
  history.replaceState(null, "", "/chat");
  registerAppBackHandler(vi.fn(), { url: "/chat" });
  registerAppBackHandler(vi.fn(), { url: "/chat/room" });
  const roomPushes = pushSpy.mock.calls.filter((call) => call[2] === "/chat/room");
  expect(roomPushes.length).toBeGreaterThan(0);
  history.replaceState(null, "", "/");
});
