"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";

import { getAudioEngine } from "@/lib/audio/engine";
import type { Track } from "@/lib/audio/types";
import { usePlayer } from "@/lib/audio/usePlayer";

import { AddFilesButton } from "./AddFilesButton";
import { Icon } from "./icons";
import "./PlaylistPanel.css";

function formatDuration(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "--:--";
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const ss = String(secs).padStart(2, "0");
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, "0")}:${ss}`;
  }
  return `${minutes}:${ss}`;
}

function optionId(track: Track): string {
  return `playlist-option-${track.id}`;
}

export function PlaylistPanel({
  className,
  open = false,
  onClose,
}: {
  className?: string;
  open?: boolean;
  onClose?: () => void;
}) {
  const player = usePlayer();
  const engine = getAudioEngine();
  const tracks = player.tracks;
  const currentId = player.currentId;
  const isPlaying = player.status === "playing";

  const [activeId, setActiveId] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());

  const effectiveActiveId =
    activeId && tracks.some((track) => track.id === activeId)
      ? activeId
      : currentId && tracks.some((track) => track.id === currentId)
        ? currentId
        : (tracks[0]?.id ?? null);

  const activeIndex = effectiveActiveId
    ? tracks.findIndex((track) => track.id === effectiveActiveId)
    : -1;

  const scrollRowIntoView = (id: string | null) => {
    if (!id) return;
    const row = rowRefs.current.get(id);
    if (row) row.scrollIntoView({ block: "nearest" });
  };

  useEffect(() => {
    if (!currentId) return;
    const row = rowRefs.current.get(currentId);
    if (row) row.scrollIntoView({ block: "nearest" });
  }, [currentId, tracks.length]);

  const removeTrack = (id: string, index: number) => {
    const neighbor = tracks[index + 1] ?? tracks[index - 1] ?? null;
    if (effectiveActiveId === id) {
      setActiveId(neighbor ? neighbor.id : null);
    }
    engine.removeTrack(id);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (tracks.length === 0) return;
    const key = event.key;

    if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
      event.preventDefault();
      let nextIndex = activeIndex;
      if (key === "ArrowDown") nextIndex = Math.min(tracks.length - 1, Math.max(0, activeIndex) + 1);
      else if (key === "ArrowUp") nextIndex = Math.max(0, (activeIndex < 0 ? tracks.length : activeIndex) - 1);
      else if (key === "Home") nextIndex = 0;
      else nextIndex = tracks.length - 1;
      const nextTrack = tracks[nextIndex];
      if (nextTrack) {
        setActiveId(nextTrack.id);
        scrollRowIntoView(nextTrack.id);
      }
      return;
    }

    if (key === "Enter") {
      if (effectiveActiveId) {
        event.preventDefault();
        engine.playTrack(effectiveActiveId);
      }
      return;
    }

    if (key === "Delete" || key === "Backspace") {
      if (effectiveActiveId && activeIndex >= 0) {
        event.preventDefault();
        removeTrack(effectiveActiveId, activeIndex);
      }
    }
  };

  return (
    <aside
      id="playlist-panel"
      className={`playlist-panel${open ? " playlist-panel--open" : ""}${className ? ` ${className}` : ""}`}
    >
      <header className="playlist-panel__header">
        <h2 className="playlist-panel__title">Playlist</h2>
        <span className="playlist-panel__count">
          {tracks.length} {tracks.length === 1 ? "track" : "tracks"}
        </span>
        <div className="playlist-panel__actions">
          <AddFilesButton />
          <button
            type="button"
            className="wmp-btn playlist-panel__clear"
            disabled={tracks.length === 0}
            onClick={() => engine.clearPlaylist()}
          >
            <Icon name="clear" size={12} />
            <span>Clear</span>
          </button>
          {onClose ? (
            <button
              type="button"
              className="playlist-panel__close"
              aria-label="Close playlist"
              onClick={onClose}
            >
              <Icon name="remove" size={12} />
            </button>
          ) : null}
        </div>
      </header>

      {tracks.length === 0 ? (
        <div className="playlist-panel__body playlist-panel__body--empty">
          <div className="playlist-panel__empty wmp-panel">
            <Icon name="music" size={32} className="playlist-panel__empty-icon" />
            <p className="playlist-panel__empty-title">Drop audio files anywhere</p>
            <p className="playlist-panel__empty-hint">
              Or add files from this device. Nothing is uploaded.
            </p>
            <AddFilesButton variant="primary" />
          </div>
        </div>
      ) : (
        <div
          ref={listRef}
          id="playlist-list"
          className="playlist-panel__list wmp-scroll"
          role="listbox"
          aria-label="Playlist"
          tabIndex={0}
          aria-activedescendant={
            effectiveActiveId ? `playlist-option-${effectiveActiveId}` : undefined
          }
          onKeyDown={handleKeyDown}
        >
          {tracks.map((track, index) => {
            const isCurrent = track.id === currentId;
            const isActive = track.id === effectiveActiveId;
            const rowClasses = [
              "playlist-row",
              isCurrent ? "playlist-row--current" : "",
              isActive ? "playlist-row--active" : "",
            ]
              .filter(Boolean)
              .join(" ");

            return (
              <div
                key={track.id}
                ref={(node) => {
                  if (node) rowRefs.current.set(track.id, node);
                  else rowRefs.current.delete(track.id);
                }}
                id={optionId(track)}
                role="option"
                aria-selected={isCurrent}
                className={rowClasses}
                data-track-id={track.id}
                title={track.artist ? `${track.artist} — ${track.title}` : track.title}
                onClick={() => engine.playTrack(track.id)}
              >
                <span className="playlist-row__state" aria-hidden="true">
                  {isCurrent && isPlaying ? (
                    <span className="playlist-row__eq">
                      <span className="playlist-row__eq-bar" />
                      <span className="playlist-row__eq-bar" />
                      <span className="playlist-row__eq-bar" />
                    </span>
                  ) : isCurrent ? (
                    <Icon name="play" size={11} className="playlist-row__play-icon" />
                  ) : (
                    <span className="playlist-row__index">{index + 1}</span>
                  )}
                </span>
                <span className="playlist-row__text">
                  <span className="playlist-row__title">{track.title}</span>
                  {track.artist ? (
                    <span className="playlist-row__artist">{track.artist}</span>
                  ) : null}
                </span>
                <span className="playlist-row__duration">
                  {formatDuration(track.duration)}
                </span>
                <button
                  type="button"
                  className="playlist-row__remove"
                  aria-label={`Remove ${track.title}`}
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    removeTrack(track.id, index);
                  }}
                >
                  <Icon name="remove" size={11} />
                </button>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
}
