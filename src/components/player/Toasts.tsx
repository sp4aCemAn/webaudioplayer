"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

import { usePlayer } from "@/lib/audio/usePlayer";

import { Icon } from "./icons";
import {
  dismissToast,
  getToastsServerSnapshot,
  getToastsSnapshot,
  pushToast,
  subscribeToasts,
} from "./toastStore";
import "./Toasts.css";

export function Toasts() {
  const toasts = useSyncExternalStore(
    subscribeToasts,
    getToastsSnapshot,
    getToastsServerSnapshot,
  );
  const player = usePlayer();
  const lastErrorSeqRef = useRef<number>(player.error?.seq ?? 0);

  const error = player.error;
  const tracks = player.tracks;
  useEffect(() => {
    if (!error) return;
    if (error.seq <= lastErrorSeqRef.current) return;
    lastErrorSeqRef.current = error.seq;
    const track = error.trackId
      ? tracks.find((item) => item.id === error.trackId)
      : undefined;
    const name = track ? track.title || track.file.name : "track";
    pushToast(`Can't play ${name}: ${error.message}`, "error");
  }, [error, tracks]);

  if (toasts.length === 0) return null;

  return (
    <div className="toasts">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`toast toast--${toast.kind}`}
          role={toast.kind === "error" ? "alert" : "status"}
          aria-live={toast.kind === "error" ? "assertive" : "polite"}
        >
          <span className="toast__bar" aria-hidden="true" />
          <Icon
            name={toast.kind === "error" ? "warning" : "music"}
            size={15}
            className="toast__icon"
          />
          <span className="toast__text">{toast.text}</span>
          <button
            type="button"
            className="toast__close"
            aria-label="Dismiss notification"
            onClick={() => dismissToast(toast.id)}
          >
            <Icon name="remove" size={12} />
          </button>
        </div>
      ))}
    </div>
  );
}
