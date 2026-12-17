/** Pure playback order decisions. No runtime imports. */

import type { RepeatMode } from "./types";

/**
 * Decide the next track id.
 *
 * Linear mode (`shuffleBag === null`): the following id, wrapping only when
 * `wrap` is true (manual next) or repeat is `"all"`.
 *
 * Shuffle mode (`shuffleBag` is the array of remaining unplayed ids): the next
 * id from the bag. When the bag is exhausted: repeat `"all"` or `wrap` starts a
 * new cycle (deterministic fallback: first id that is not the current one);
 * otherwise returns null.
 */
export function pickNext(
  ids: readonly string[],
  currentId: string | null,
  shuffleBag: readonly string[] | null,
  repeat: RepeatMode,
  wrap: boolean,
): string | null {
  if (ids.length === 0) return null;

  if (shuffleBag !== null) {
    const candidate = shuffleBag.find((id) => id !== currentId && ids.includes(id));
    if (candidate !== undefined) return candidate;

    if (repeat === "all" || wrap) {
      const other = ids.find((id) => id !== currentId);
      return other ?? ids[0];
    }
    return null;
  }

  if (currentId === null) return ids[0];
  const index = ids.indexOf(currentId);
  if (index < 0) return ids[0];
  if (index + 1 < ids.length) return ids[index + 1];
  if (wrap || repeat === "all") return ids[0];
  return null;
}

export type PrevDecision = { kind: "restart" } | { kind: "id"; id: string };

/**
 * Decide what previous-track does. Past 3 seconds restarts the current track;
 * otherwise walks backwards through play history (valid ids only), falling
 * back to the previous playlist index (wrapping at the start).
 */
export function pickPrev(
  ids: readonly string[],
  currentId: string | null,
  history: readonly string[],
  positionSeconds: number,
): PrevDecision {
  if (ids.length === 0) return { kind: "restart" };

  if (currentId === null) return { kind: "id", id: ids[0] };

  if (positionSeconds > 3) return { kind: "restart" };

  for (let i = history.length - 1; i >= 0; i -= 1) {
    const candidate = history[i];
    if (candidate !== currentId && ids.includes(candidate)) {
      return { kind: "id", id: candidate };
    }
  }

  const index = ids.indexOf(currentId);
  if (index < 0) return { kind: "id", id: ids[0] };
  if (index > 0) return { kind: "id", id: ids[index - 1] };
  return { kind: "id", id: ids[ids.length - 1] };
}
