"use client";

import { useCallback, useEffect, useState } from "react";

const DEV_ENABLED_KEY = "player:dev";
const STATUS_BOX_KEY = "player:dev:status-box";

// Text-entry controls swallow Ctrl+D so typing shortcuts never toggle the dev
// panel. Non-text inputs (range sliders, checkboxes, buttons) stay transparent
// so the shortcut still works while a dev slider or status-box checkbox has
// focus in compact/embed layouts, where there is no visible toggle button.
const EDITABLE_SELECTOR = [
  "textarea",
  "select",
  "[contenteditable]:not([contenteditable='false'])",
  "input:not([type='range']):not([type='checkbox']):not([type='radio']):not([type='button']):not([type='submit']):not([type='reset']):not([type='file']):not([type='color']):not([type='image']):not([type='hidden'])",
].join(", ");

function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private mode / blocked storage: dev settings still work for this session.
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return target.closest(EDITABLE_SELECTOR) !== null;
}

function resolveInitialEnabled(): boolean {
  const stored = readStorage(DEV_ENABLED_KEY);
  if (stored === "1") {
    return true;
  }
  if (stored === "0") {
    return false;
  }
  try {
    const params = new URLSearchParams(window.location.search);
    if (params.get("dev") === "1") {
      return true;
    }
  } catch {
    // Ignore malformed URLs; fall through to the build-time default.
  }
  return process.env.NODE_ENV !== "production";
}

export interface DevSettingsState {
  enabled: boolean;
  open: boolean;
  showStatusBox: boolean;
  toggleOpen: () => void;
  close: () => void;
  disable: () => void;
  setShowStatusBox: (next: boolean) => void;
}

/**
 * Dev-settings surface state. Starts disabled/closed on the server and first
 * client render so prerendered markup matches hydration, then resolves the
 * persisted preference / URL flag / NODE_ENV default after mount.
 *
 * Ctrl+D (Cmd+D on macOS) toggles the panel; when dev settings are disabled
 * the shortcut enables and opens them (persisting `player:dev=1`).
 */
export function useDevSettings(): DevSettingsState {
  const [enabled, setEnabled] = useState(false);
  const [open, setOpen] = useState(false);
  const [showStatusBox, setShowStatusBoxState] = useState(true);

  useEffect(() => {
    // Read client-only preferences after mount (and out of the effect body)
    // so the server/first-client render stays identical for hydration.
    const timer = window.setTimeout(() => {
      setEnabled(resolveInitialEnabled());
      setShowStatusBoxState(readStorage(STATUS_BOX_KEY) !== "0");
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) {
        return;
      }
      // Ctrl or Meta only (not both, no Alt/Shift).
      if (event.ctrlKey === event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      if (!event.ctrlKey && !event.metaKey) {
        return;
      }
      if (event.code !== "KeyD" && event.key.toLowerCase() !== "d") {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }

      event.preventDefault();
      if (!enabled) {
        setEnabled(true);
        setOpen(true);
        writeStorage(DEV_ENABLED_KEY, "1");
        return;
      }
      setOpen((value) => !value);
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [enabled]);

  const toggleOpen = useCallback(() => {
    if (!enabled) {
      setEnabled(true);
      setOpen(true);
      writeStorage(DEV_ENABLED_KEY, "1");
      return;
    }
    setOpen((value) => !value);
  }, [enabled]);

  const close = useCallback(() => {
    setOpen(false);
  }, []);

  const disable = useCallback(() => {
    setEnabled(false);
    setOpen(false);
    writeStorage(DEV_ENABLED_KEY, "0");
  }, []);

  const setShowStatusBox = useCallback((next: boolean) => {
    setShowStatusBoxState(next);
    writeStorage(STATUS_BOX_KEY, next ? "1" : "0");
  }, []);

  return {
    enabled,
    open,
    showStatusBox,
    toggleOpen,
    close,
    disable,
    setShowStatusBox,
  };
}
