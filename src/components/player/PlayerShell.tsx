"use client";

import { useCallback, useState } from "react";

import { getAudioEngine } from "@/lib/audio/engine";
import { VISUALIZER_MODES, type VisualizerModeId } from "@/lib/visualizer/modes";

import { addFilesWithFeedback } from "./addFiles";
import { DropOverlay } from "./DropOverlay";
import { PlaylistPanel } from "./PlaylistPanel";
import { TitleBar } from "./TitleBar";
import { Toasts } from "./Toasts";
import { Toolbar } from "./Toolbar";
import { TransportBar } from "./TransportBar";
import { VisualizerPanel } from "./VisualizerPanel";
import { useDragAndDrop } from "./useDragAndDrop";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";

export default function PlayerShell() {
  const engine = getAudioEngine();
  const [mode, setMode] = useState<VisualizerModeId>(0);

  const handleFiles = useCallback(
    (files: FileList | readonly File[]) => addFilesWithFeedback(engine, files),
    [engine],
  );
  const dragging = useDragAndDrop(handleFiles);

  const cycleMode = useCallback(
    () => setMode((current) => ((current + 1) % VISUALIZER_MODES.length) as VisualizerModeId),
    [],
  );
  useKeyboardShortcuts(engine, { onCycleMode: cycleMode });

  return (
    <main className="player" data-dragging={dragging ? "true" : "false"}>
      <TitleBar className="player__title" />
      <Toolbar className="player__toolbar" mode={mode} onModeChange={setMode} />
      <VisualizerPanel className="player__visualizer" mode={mode} />
      <TransportBar className="player__transport" />
      <PlaylistPanel className="player__playlist" />
      <DropOverlay visible={dragging} />
      <Toasts />
    </main>
  );
}
