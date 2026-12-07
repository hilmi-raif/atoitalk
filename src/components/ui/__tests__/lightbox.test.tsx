import { registerAppBackHandler } from "@/hooks/use-overlay-history";
import { act, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { GlobalLightbox } from "../lightbox";

vi.mock("yet-another-react-lightbox", () => ({
  default: ({
    open,
    close,
    on,
    animation,
  }: {
    open: boolean;
    close: () => void;
    on?: { click?: (props: { index: number }) => void };
    animation?: { fade?: number; swipe?: number };
  }) =>
    open ? (
      <div
        data-testid="lightbox"
        data-fade-duration={animation?.fade}
        data-swipe-duration={animation?.swipe}
        onClick={close}
      >
        <button
          className="yarl__slide"
          data-testid="lightbox-slide"
          onClick={() => on?.click?.({ index: 0 })}
          onPointerUp={() => close()}
        />
      </div>
    ) : null,
}));
vi.mock("yet-another-react-lightbox/plugins/thumbnails", () => ({ default: {} }));
vi.mock("yet-another-react-lightbox/plugins/zoom", () => ({ default: {} }));

describe("GlobalLightbox back button navigation", () => {
  it("closes immediately on popstate without navigating browser history", () => {
    const backSpy = vi.spyOn(window.history, "back");
    registerAppBackHandler(vi.fn(), { url: "/" });
    const close = vi.fn();

    const { rerender } = render(<GlobalLightbox open={false} close={close} slides={[]} />);
    expect(backSpy).not.toHaveBeenCalled();

    rerender(<GlobalLightbox open={true} close={close} slides={[{ src: "img.jpg" }]} />);
    expect(backSpy).not.toHaveBeenCalled();

    // simulate mobile back button
    window.dispatchEvent(new PopStateEvent("popstate"));
    expect(close).toHaveBeenCalledTimes(1);

    // closing after popstate must not navigate back again
    rerender(<GlobalLightbox open={false} close={close} slides={[{ src: "img.jpg" }]} />);
    expect(backSpy).not.toHaveBeenCalled();

    backSpy.mockRestore();
    registerAppBackHandler(null);
  });

  it("does not leave stale Back behavior after a UI close", async () => {
    const pushSpy = vi.spyOn(window.history, "pushState");
    const backSpy = vi.spyOn(window.history, "back");
    const appBack = vi.fn();
    registerAppBackHandler(appBack, { url: "/" });
    const close = vi.fn();

    const { rerender } = render(
      <GlobalLightbox open={true} close={close} slides={[{ src: "img.jpg" }]} />
    );

    // close through the interface without popstate
    rerender(<GlobalLightbox open={false} close={close} slides={[{ src: "img.jpg" }]} />);
    await act(async () => {
      await Promise.resolve();
    });
    act(() => window.dispatchEvent(new PopStateEvent("popstate")));
    expect(appBack).toHaveBeenCalledOnce();
    expect(pushSpy).toHaveBeenCalledOnce(); // restore the app back trap
    expect(backSpy).not.toHaveBeenCalled();

    pushSpy.mockRestore();
    backSpy.mockRestore();
    registerAppBackHandler(null);
  });

  it("matches dialog open-close timing while preserving swipe completion timing", () => {
    const { getByTestId } = render(
      <GlobalLightbox open close={() => {}} slides={[{ src: "img.jpg" }]} />
    );

    expect(Number(getByTestId("lightbox").getAttribute("data-fade-duration"))).toBe(200);
    expect(Number(getByTestId("lightbox").getAttribute("data-swipe-duration"))).toBeGreaterThan(0);
  });

  it("does not let the backdrop pointer-up click reopen the underlying thumbnail", () => {
    vi.useFakeTimers();
    try {
      const close = vi.fn();
      const reopen = vi.fn();
      const { getByTestId, rerender } = render(
        <div onClick={reopen}>
          <button data-testid="thumbnail" />
          <GlobalLightbox open close={close} slides={[{ src: "img.jpg" }]} />
        </div>
      );

      const slide = getByTestId("lightbox-slide");
      slide.dispatchEvent(
        new PointerEvent("pointerdown", {
          bubbles: true,
          pointerId: 1,
          clientX: 24,
          clientY: 32,
        })
      );
      slide.dispatchEvent(
        new PointerEvent("pointerup", {
          bubbles: true,
          pointerId: 1,
          clientX: 24,
          clientY: 32,
        })
      );
      expect(vi.getTimerCount()).toBe(1);

      rerender(
        <div onClick={reopen}>
          <button data-testid="thumbnail" />
          <GlobalLightbox open={false} close={close} slides={[{ src: "img.jpg" }]} />
        </div>
      );
      expect(vi.getTimerCount()).toBe(0);

      getByTestId("thumbnail").dispatchEvent(
        new MouseEvent("click", { bubbles: true, detail: 1, clientX: 24, clientY: 32 })
      );

      expect(close).toHaveBeenCalledOnce();
      expect(reopen).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });
});
