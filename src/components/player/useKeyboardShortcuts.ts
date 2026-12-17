"use client";

import { useEffect } from "react";

import type { AudioEngine } from "@/lib/audio/types";

const SEEK_STEP_SECONDS = 5;
const VOLUME_STEP = 0.05;

const IGNORE_SELECTOR = [
  "input",
  "textarea",
  "select",
  "button",
  "a",
  "[contenteditable]",
  '[role="slider"]',
].join(", ");

const PLAYLIST_SELECTOR = '[role="listbox"], [role="option"]';

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function matchesTarget(target: EventTarget | null, selector: string): boolean {
  if (!(target instanceof Element)) {
    return false;
  }
  return target.closest(selector) !== null;
}

function isEditableTarget(target: EventTarget | null): boolean {
  return matchesTarget(target, IGNORE_SELECTOR);
}

export function useKeyboardShortcuts(
  engine: AudioEngine,
  opts: { onCycleMode: () => void; onOpenPlaylist?: () => void },
): void {
  const { onCycleMode, onOpenPlaylist } = opts;

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) {
        return;
      }
      if (isEditableTarget(event.target)) {
        return;
      }

      const key = event.key;
      // Inside the playlist, arrows/Home/End belong to the list's own
      // roving-focus navigation. Transport shortcuts (Space, M, N, P, S, R,
      // V, L) still work so clicking a track and pressing Space pauses it.
      if (
        matchesTarget(event.target, PLAYLIST_SELECTOR) &&
        (key.startsWith("Arrow") || key === "Home" || key === "End")
      ) {
        return;
      }

      if (key === " " || event.code === "Space") {
        if (event.repeat) {
          return;
        }
        event.preventDefault();
        engine.togglePlay();
        return;
      }

      switch (key) {
        case "ArrowLeft":
          event.preventDefault();
          if (engine.snapshot.duration > 0) {
            engine.seek(
              clamp(engine.position - SEEK_STEP_SECONDS, 0, engine.snapshot.duration),
            );
          }
          return;
        case "ArrowRight":
          event.preventDefault();
          if (engine.snapshot.duration > 0) {
            engine.seek(
              clamp(engine.position + SEEK_STEP_SECONDS, 0, engine.snapshot.duration),
            );
          }
          return;
        case "ArrowUp": {
          event.preventDefault();
          const next = clamp(
            Math.round((engine.snapshot.volume + VOLUME_STEP) * 100) / 100,
            0,
            1,
          );
          engine.setVolume(next);
          if (next > 0 && engine.snapshot.muted) {
            engine.setMuted(false);
          }
          return;
        }
        case "ArrowDown": {
          event.preventDefault();
          const next = clamp(
            Math.round((engine.snapshot.volume - VOLUME_STEP) * 100) / 100,
            0,
            1,
          );
          engine.setVolume(next);
          if (next > 0 && engine.snapshot.muted) {
            engine.setMuted(false);
          }
          return;
        }
        default:
          break;
      }

      if (event.repeat) {
        return;
      }

      switch (key.toLowerCase()) {
        case "m":
          event.preventDefault();
          engine.toggleMute();
          return;
        case "n":
          event.preventDefault();
          engine.next();
          return;
        case "p":
          event.preventDefault();
          engine.prev();
          return;
        case "s":
          event.preventDefault();
          engine.toggleShuffle();
          return;
        case "r":
          event.preventDefault();
          engine.cycleRepeat();
          return;
        case "v":
          event.preventDefault();
          onCycleMode();
          return;
        case "l": {
          const playlist = document.getElementById("playlist-list");
          if (playlist instanceof HTMLElement) {
            event.preventDefault();
            onOpenPlaylist?.();
            playlist.focus();
          } else if (onOpenPlaylist) {
            event.preventDefault();
            onOpenPlaylist();
          }
          return;
        }
        default:
          return;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [engine, onCycleMode, onOpenPlaylist]);
}
