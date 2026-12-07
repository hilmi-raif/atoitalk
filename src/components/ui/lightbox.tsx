import { useOverlayHistory } from "@/hooks/use-overlay-history";
import { useEffect, useRef } from "react";
import Lightbox, { Slide } from "yet-another-react-lightbox";
import Thumbnails from "yet-another-react-lightbox/plugins/thumbnails";
import "yet-another-react-lightbox/plugins/thumbnails.css";
import Zoom from "yet-another-react-lightbox/plugins/zoom";
import "yet-another-react-lightbox/styles.css";

interface GlobalLightboxProps {
  open: boolean;
  close: () => void;
  slides: Slide[];
  index?: number;
  onIndexChange?: (index: number) => void;
  showThumbnails?: boolean;
}

export function GlobalLightbox({
  open,
  close,
  slides,
  index = 0,
  onIndexChange,
  showThumbnails = false,
}: GlobalLightboxProps) {
  const plugins = [Zoom, ...(showThumbnails && slides.length > 1 ? [Thumbnails] : [])];
  const backdropPointerRef = useRef<{ target: EventTarget; x: number; y: number } | null>(null);
  const suppressClickRef = useRef<((event: MouseEvent) => void) | null>(null);
  const suppressClickTimerRef = useRef<number | null>(null);
  const removeClickSuppression = () => {
    if (suppressClickRef.current) {
      window.removeEventListener("click", suppressClickRef.current, true);
      suppressClickRef.current = null;
    }
    if (suppressClickTimerRef.current !== null) {
      window.clearTimeout(suppressClickTimerRef.current);
      suppressClickTimerRef.current = null;
    }
  };
  useOverlayHistory(open, close);

  useEffect(() => {
    if (!open) {
      removeClickSuppression();
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target;
      backdropPointerRef.current =
        target instanceof HTMLElement &&
        (target.classList.contains("yarl__slide") ||
          target.classList.contains("yarl__slide_wrapper"))
          ? { target, x: event.clientX, y: event.clientY }
          : null;
    };

    const handlePointerUp = (event: PointerEvent) => {
      const pointer = backdropPointerRef.current;
      if (!pointer || event.target !== pointer.target) {
        backdropPointerRef.current = null;
        return;
      }

      const suppressClick = (clickEvent: MouseEvent) => {
        removeClickSuppression();
        if (
          clickEvent.detail === 0 ||
          clickEvent.clientX !== pointer.x ||
          clickEvent.clientY !== pointer.y
        ) {
          return;
        }
        clickEvent.preventDefault();
        clickEvent.stopImmediatePropagation();
      };
      suppressClickRef.current = suppressClick;
      window.addEventListener("click", suppressClick, true);
      suppressClickTimerRef.current = window.setTimeout(removeClickSuppression, 500);
      backdropPointerRef.current = null;
    };

    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("pointerup", handlePointerUp, true);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("pointerup", handlePointerUp, true);
      removeClickSuppression();
      backdropPointerRef.current = null;
    };
  }, [open]);

  return (
    <Lightbox
      open={open}
      close={close}
      index={index}
      slides={slides}
      plugins={plugins}
      controller={{ closeOnBackdropClick: true }}
      animation={{ fade: 200, swipe: 500 }}
      zoom={{
        scrollToZoom: true,
        maxZoomPixelRatio: 5,
      }}
      carousel={{ finite: true }}
      render={{
        buttonPrev: slides.length <= 1 ? () => null : undefined,
        buttonNext: slides.length <= 1 ? () => null : undefined,
      }}
      on={{
        view: onIndexChange ? ({ index: newIndex }) => onIndexChange(newIndex) : undefined,
      }}
      styles={{
        root: { zIndex: 2147483647, pointerEvents: "auto" },
        container: { backgroundColor: "#000", zIndex: 2147483647 },
      }}
    />
  );
}
