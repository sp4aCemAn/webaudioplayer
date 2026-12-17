"use client";

import { useSyncExternalStore } from "react";

import { getAudioEngine } from "./engine";
import type { PlayerSnapshot } from "./types";

/** Re-renders only when the engine publishes a new snapshot object. */
export function usePlayer(): PlayerSnapshot {
  const engine = getAudioEngine();
  return useSyncExternalStore(
    engine.subscribe,
    () => engine.snapshot,
    () => engine.snapshot,
  );
}
