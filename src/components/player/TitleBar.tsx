"use client";

import { usePlayer } from "@/lib/audio/usePlayer";

import { Icon } from "./icons";
import "./TitleBar.css";

function trackLabel(title: string, artist: string | null): string {
  return artist ? `${title} — ${artist}` : title;
}

export function TitleBar({ className }: { className?: string }) {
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
    </header>
  );
}
