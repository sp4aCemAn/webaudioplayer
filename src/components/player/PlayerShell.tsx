"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getAudioEngine } from "@/lib/audio/engine";
import { fetchSongFile } from "@/lib/audio/srcFetch";
import { validateSrcParam } from "@/lib/audio/srcParam";
import { VISUALIZER_MODES, type VisualizerModeId } from "@/lib/visualizer/modes";

import { addFilesWithFeedback } from "./addFiles";
import { DropOverlay } from "./DropOverlay";
import { dismissToast, pushToast } from "./toastStore";
import { PlaylistPanel } from "./PlaylistPanel";
import { TitleBar } from "./TitleBar";
import { Toasts } from "./Toasts";
import { Toolbar } from "./Toolbar";
import { TrackMetaPanel } from "./TrackMetaPanel";
import { TransportBar } from "./TransportBar";
import { VisualizerPanel } from "./VisualizerPanel";
import { useDragAndDrop } from "./useDragAndDrop";
import { useKeyboardShortcuts } from "./useKeyboardShortcuts";

export default function PlayerShell() {
  const engine = getAudioEngine();
  const [mode, setMode] = useState<VisualizerModeId>(VISUALIZER_MODES[0].id);
  const [playlistOpen, setPlaylistOpen] = useState(false);
  const playlistToggleRef = useRef<HTMLButtonElement>(null);

  const handleFiles = useCallback(
    (files: FileList | readonly File[]) => addFilesWithFeedback(engine, files),
    [engine],
  );
  const dragging = useDragAndDrop(handleFiles);

  // Load a remote song named by ?src= after mount, feeding the File through
  // the same intake as drag/drop and file-picker adds. Never autoplays.
  useEffect(() => {
    let raw: string | null;
    try {
      raw = new URLSearchParams(window.location.search).get("src");
    } catch {
      return;
    }
    if (raw === null) return;

    const validation = validateSrcParam(raw);
    if (!validation.ok) {
      pushToast(validation.reason, "error");
      return;
    }

    const controller = new AbortController();
    const loadingToastId = pushToast("Loading song…", "info");
    void fetchSongFile(validation.url, controller.signal)
      .then((file) => {
        dismissToast(loadingToastId);
        if (controller.signal.aborted) return;
        handleFiles([file]);
      })
      .catch((error: unknown) => {
        dismissToast(loadingToastId);
        if (controller.signal.aborted) return;
        const message = error instanceof Error && error.message ? error.message : "unknown error";
        pushToast(`Couldn't load song: ${message}`, "error");
      });

    return () => {
      controller.abort();
      dismissToast(loadingToastId);
    };
  }, [handleFiles]);

  const cycleMode = useCallback(
    () => setMode((current) => ((current + 1) % VISUALIZER_MODES.length) as VisualizerModeId),
    [],
  );
  const openPlaylist = useCallback(() => setPlaylistOpen(true), []);
  useKeyboardShortcuts(engine, {
    onCycleMode: cycleMode,
    onOpenPlaylist: openPlaylist,
  });

  const togglePlaylist = useCallback(() => {
    setPlaylistOpen((open) => !open);
  }, []);

  const closePlaylist = useCallback(() => {
    setPlaylistOpen(false);
    // Only the compact drawer renders the toggle; on desktop the ref is hidden.
    if (window.matchMedia("(max-width: 520px), (max-height: 520px)").matches) {
      playlistToggleRef.current?.focus();
    }
  }, []);

  // Move focus into the compact playlist drawer when it opens so keyboard
  // users land on the list (or the empty-state add button).
  useEffect(() => {
    if (!playlistOpen) return;
    const panel = document.getElementById("playlist-panel");
    if (!panel) return;
    const list = panel.querySelector<HTMLElement>("#playlist-list");
    if (list) {
      list.focus();
      return;
    }
    const emptyAction = panel.querySelector<HTMLElement>(
      ".playlist-panel__body--empty button",
    );
    if (emptyAction) {
      emptyAction.focus();
      return;
    }
    panel.querySelector<HTMLElement>(".playlist-panel__close")?.focus();
  }, [playlistOpen]);

  // Escape closes the compact drawer and returns focus to its toggle.
  useEffect(() => {
    if (!playlistOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      closePlaylist();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [playlistOpen, closePlaylist]);

  return (
    <main className="player player--has-meta" data-dragging={dragging ? "true" : "false"}>
      <TitleBar
        className="player__title"
        playlistOpen={playlistOpen}
        onTogglePlaylist={togglePlaylist}
        playlistToggleRef={playlistToggleRef}
      />
      <Toolbar className="player__toolbar" mode={mode} onModeChange={setMode} />
      <VisualizerPanel className="player__visualizer" mode={mode} />
      <TrackMetaPanel className="player__meta" />
      <TransportBar className="player__transport" />
      <PlaylistPanel
        className="player__playlist"
        open={playlistOpen}
        onClose={closePlaylist}
      />
      <DropOverlay visible={dragging} />
      <Toasts />
    </main>
  );
}
