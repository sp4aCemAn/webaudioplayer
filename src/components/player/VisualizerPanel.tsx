"use client";

import WgpuCanvas from "@/components/WgpuCanvas";
import { usePlayer } from "@/lib/audio/usePlayer";
import type { VisualizerModeId } from "@/lib/visualizer/modes";

import { AddFilesButton } from "./AddFilesButton";
import { Icon } from "./icons";
import "./VisualizerPanel.css";

export function VisualizerPanel({
  className,
  mode,
}: {
  className?: string;
  mode: VisualizerModeId;
}) {
  const { tracks } = usePlayer();
  const isEmpty = tracks.length === 0;

  return (
    <section className={`visualizer-panel ${className ?? ""}`.trim()} aria-label="Visualizer">
      <WgpuCanvas className="visualizer__canvas" mode={mode} />
      {isEmpty ? (
        <div className="visualizer__empty">
          <div className="wmp-panel visualizer__card">
            <span className="visualizer__card-icon" aria-hidden="true">
              <Icon name="music" size={28} />
            </span>
            <h2 className="visualizer__card-title">Drop audio files anywhere</h2>
            <AddFilesButton variant="primary" />
            <p className="visualizer__card-hint">
              MP3, M4A, AAC, OGG, Opus, WAV, FLAC · files never leave this device
            </p>
          </div>
        </div>
      ) : null}
    </section>
  );
}
