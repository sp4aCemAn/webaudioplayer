"use client";

import type { RefObject } from "react";

import { usePlayer } from "@/lib/audio/usePlayer";

import { Icon } from "./icons";
import "./TitleBar.css";

function trackLabel(title: string, artist: string | null): string {
  return artist ? `${title} — ${artist}` : title;
}

export function TitleBar({
  className,
  playlistOpen = false,
  onTogglePlaylist,
  playlistToggleRef,
}: {
  className?: string;
  playlistOpen?: boolean;
  onTogglePlaylist?: () => void;
  playlistToggleRef?: RefObject<HTMLButtonElement | null>;
}) {
  const { tracks, currentId } = usePlayer();
  const current = currentId
    ? tracks.find((track) => track.id === currentId) ?? null
    : null;
  const nowPlaying = current ? trackLabel(current.title, current.artist) : "Ready";
  const countLabel = `${tracks.length} ${tracks.length === 1 ? "track" : "tracks"}`;

  return (
    <header className={`title-bar ${className ?? ""}`.trim()}>
      <div className="title-bar__brand">
        <Icon name="music" className="title-bar__glyph" size={16} />
        <span className="title-bar__app">Media Player</span>
      </div>
      <span className="title-bar__sep" aria-hidden="true">
        │
      </span>
      <span
        className={`title-bar__current${current ? "" : " title-bar__current--idle"}`}
        title={nowPlaying}
      >
        {nowPlaying}
      </span>
      <span className="sr-only" aria-live="polite">
        {current ? `Now playing: ${nowPlaying}` : "No track selected"}
      </span>
      <span className="title-bar__count">{countLabel}</span>
      {onTogglePlaylist ? (
        <button
          ref={playlistToggleRef}
          type="button"
          className="title-bar__playlist-toggle"
          aria-expanded={playlistOpen}
          aria-controls="playlist-panel"
          onClick={onTogglePlaylist}
        >
          <Icon name="music" size={13} className="title-bar__playlist-toggle-icon" />
          <span className="title-bar__playlist-toggle-label">Playlist</span>
        </button>
      ) : null}
    </header>
  );
}
