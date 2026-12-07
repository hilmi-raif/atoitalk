import { useLayoutEffect, useRef, useState } from "react";

type OverlayLayer = {
  id: number;
  close: () => void;
  locked: () => boolean;
};

let nextLayerId = 0;
let overlays: OverlayLayer[] = [];
let backHandler: (() => void) | null = null;
let backLocked: () => boolean = () => false;
let currentAppEntry: { url: string; state: unknown } | null = null;
let listening = false;
let initialized = false;

function restoreAppEntry() {
  if (!currentAppEntry) return;
  history.pushState(currentAppEntry.state, "", currentAppEntry.url);
}

function handlePopState(event: PopStateEvent) {
  event.stopImmediatePropagation();
  restoreAppEntry();

  const top = overlays.at(-1);
  if (top) {
    if (overlays.some((layer) => layer.locked()) || backLocked()) return;
    overlays = overlays.filter((layer) => layer !== top);
    top.close();
    return;
  }

  if (!backLocked()) backHandler?.();
}

function ensureBackListener() {
  if (listening || typeof window === "undefined") return;
  // capture before BrowserRouter so popstate never mutates browser history on its own
  window.addEventListener("popstate", handlePopState, true);
  listening = true;
}

// attach at module load so this capture listener precedes React Router
ensureBackListener();

export function registerAppBackHandler(
  handler: (() => void) | null,
  options?: { url?: string; locked?: () => boolean }
) {
  backHandler = handler;
  backLocked = options?.locked ?? (() => false);
  if (options?.url) {
    if (!initialized) {
      const state = { ...((history.state as object | null) ?? {}), atoitalkBackTrap: true };
      history.pushState(state, "", options.url);
      currentAppEntry = { url: options.url, state };
      initialized = true;
    } else if (currentAppEntry?.url !== options.url) {
      const state = { ...((history.state as object | null) ?? {}), atoitalkBackTrap: true };
      // push a same URL entry so back stays within the current route
      history.pushState(state, "", options.url);
      currentAppEntry = { url: options.url, state };
    } else {
      currentAppEntry = { url: options.url, state: history.state };
    }
  }
  ensureBackListener();
}

export function useOverlayState({
  open,
  defaultOpen = false,
  onOpenChange,
  dismissible = true,
  active = true,
}: {
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  dismissible?: boolean;
  active?: boolean;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const visible = open ?? internalOpen;
  const changeOpen = (next: boolean) => {
    if (!next && !dismissible) return;
    setInternalOpen(next);
    onOpenChange?.(next);
  };
  useOverlayHistory(active && visible, () => changeOpen(false), !dismissible);
  return [visible, changeOpen] as const;
}

export function useOverlayHistory(open: boolean, close: () => void, locked = false) {
  const current = useRef({ close, locked });
  current.current = { close, locked };

  useLayoutEffect(() => {
    if (!open) return;
    ensureBackListener();

    const layer: OverlayLayer = {
      id: ++nextLayerId,
      close: () => current.current.close(),
      locked: () => current.current.locked,
    };
    overlays.push(layer);

    return () => {
      overlays = overlays.filter((entry) => entry !== layer);
    };
  }, [open]);
}
