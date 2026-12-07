import { useEffect, useState } from "react";

function getVisualViewportHeight() {
  return typeof window === "undefined" ? undefined : window.visualViewport?.height;
}

export function useVisualViewportHeight() {
  const [height, setHeight] = useState<number | undefined>(getVisualViewportHeight);

  useEffect(() => {
    let frameId: number | null = null;
    const viewport = window.visualViewport;

    const updateHeight = () => {
      if (frameId !== null) window.cancelAnimationFrame(frameId);

      frameId = window.requestAnimationFrame(() => {
        frameId = null;
        setHeight(getVisualViewportHeight());
      });
    };

    window.addEventListener("resize", updateHeight);
    viewport?.addEventListener("resize", updateHeight);

    return () => {
      window.removeEventListener("resize", updateHeight);
      viewport?.removeEventListener("resize", updateHeight);
      if (frameId !== null) window.cancelAnimationFrame(frameId);
    };
  }, []);

  return height;
}
