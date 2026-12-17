"use client";

import type { Track } from "@/lib/audio/types";
import { usePlayer } from "@/lib/audio/usePlayer";

import { formatClock } from "./time";
import "./TrackMetaPanel.css";

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return "—";
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb < 10 ? 2 : 1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function fileExtension(filename: string): string {
  const dot = filename.lastIndexOf(".");
  if (dot < 0 || dot === filename.length - 1) return "";
  return filename.slice(dot + 1).toUpperCase();
}

function formatType(track: Track): string {
  const ext = fileExtension(track.file.name);
  const mime = track.mimeType.trim();
  if (ext && mime) return `${ext} · ${mime}`;
  return ext || mime || "—";
}

function formatModified(timestamp: number): string {
  if (!Number.isFinite(timestamp)) return "—";
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return date.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return date.toISOString();
  }
}

function MetaField({
  label,
  value,
  emphasized = false,
}: {
  label: string;
  value: string;
  emphasized?: boolean;
}) {
  return (
    <div className={`track-meta__field${emphasized ? " track-meta__field--primary" : ""}`}>
      <dt className="track-meta__label">{label}</dt>
      <dd className="track-meta__value" title={value}>
        {value}
      </dd>
    </div>
  );
}

export function TrackMetaPanel({ className }: { className?: string }) {
  const player = usePlayer();
  const track = player.currentId
    ? (player.tracks.find((entry) => entry.id === player.currentId) ?? null)
    : null;

  const classes = `track-meta${className ? ` ${className}` : ""}`;

  return (
    <aside className={classes} aria-label="File metadata">
      <header className="track-meta__header">
        <h2 className="track-meta__heading">File metadata</h2>
      </header>
      {track ? (
        <dl className="track-meta__list wmp-scroll">
          <MetaField label="Title" value={track.title || "—"} emphasized />
          <MetaField label="Artist" value={track.artist || "—"} emphasized />
          <MetaField label="Album" value={track.album || "—"} />
          <MetaField label="Year" value={track.year || "—"} />
          <MetaField label="Genre" value={track.genre || "—"} />
          <MetaField
            label="Duration"
            value={
              track.duration !== null &&
              Number.isFinite(track.duration) &&
              track.duration >= 0
                ? formatClock(track.duration)
                : "--:--"
            }
          />
          <MetaField label="Format" value={formatType(track)} />
          <MetaField label="File name" value={track.file.name || "—"} />
          <MetaField label="Size" value={formatFileSize(track.file.size)} />
          <MetaField label="Modified" value={formatModified(track.file.lastModified)} />
        </dl>
      ) : (
        <p className="track-meta__empty">No track selected</p>
      )}
    </aside>
  );
}
