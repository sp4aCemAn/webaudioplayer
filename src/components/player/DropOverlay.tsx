"use client";

import { Icon } from "./icons";
import "./DropOverlay.css";

export function DropOverlay({ visible }: { visible: boolean }) {
  return (
    <div
      className={`drop-overlay${visible ? " drop-overlay--visible" : ""}`}
      aria-hidden={!visible}
    >
      <div className="drop-overlay__frame">
        <Icon name="music" size={40} className="drop-overlay__icon" />
        <p className="drop-overlay__headline">Drop audio files to add to the playlist</p>
        <p className="drop-overlay__hint">
          MP3, M4A, AAC, OGG, Opus, WAV, FLAC · files never leave this device
        </p>
      </div>
    </div>
  );
}
