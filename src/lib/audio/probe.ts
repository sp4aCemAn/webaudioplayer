/** Background duration probing using temporary detached Audio elements. */

import type { Track } from "./types";

interface ProbeItem {
  id: string;
  url: string;
}

/**
 * Probe metadata for `tracks` with at most two concurrent temporary audio
 * elements. Calls `onDuration(id, seconds)` only for finite durations.
 */
export function probeDurations(
  tracks: readonly Track[],
  onDuration: (id: string, seconds: number) => void,
): void {
  if (typeof Audio === "undefined") return;
  if (tracks.length === 0) return;

  const queue: ProbeItem[] = tracks.map((track) => ({ id: track.id, url: track.url }));
  let nextIndex = 0;
  let active = 0;

  const pump = (): void => {
    while (active < 2 && nextIndex < queue.length) {
      const item = queue[nextIndex];
      nextIndex += 1;
      active += 1;
      start(item);
    }
  };

  const start = (item: ProbeItem): void => {
    const el = new Audio();
    el.preload = "metadata";
    let finished = false;

    const finish = (seconds: number | null): void => {
      if (finished) return;
      finished = true;
      el.removeEventListener("loadedmetadata", handleMetadata);
      el.removeEventListener("error", handleError);
      try {
        el.removeAttribute("src");
        el.load();
      } catch {
        // Element cleanup is best-effort.
      }
      if (seconds !== null) onDuration(item.id, seconds);
      active -= 1;
      pump();
    };

    const handleMetadata = (): void => {
      const duration = el.duration;
      finish(typeof duration === "number" && Number.isFinite(duration) ? duration : null);
    };

    const handleError = (): void => {
      finish(null);
    };

    el.addEventListener("loadedmetadata", handleMetadata);
    el.addEventListener("error", handleError);
    el.src = item.url;
    try {
      el.load();
    } catch {
      finish(null);
    }
  };

  pump();
}
