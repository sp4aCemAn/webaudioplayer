"use client";

import {
  useEffect,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { getAudioEngine } from "@/lib/audio/engine";
import { usePlayer } from "@/lib/audio/usePlayer";

import { Icon } from "./icons";
import { formatClock } from "./time";
import "./TransportBar.css";

const SEEK_STEP_SECONDS = 5;
const VOLUME_STEP = 0.05;
const LABEL_INTERVAL_MS = 250;
const SEEK_HOLD_MS = 200;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function fractionFromPointer(element: HTMLElement | null, clientX: number): number {
  if (!element) {
    return 0;
  }
  const rect = element.getBoundingClientRect();
  if (rect.width <= 0) {
    return 0;
  }
  return clamp((clientX - rect.left) / rect.width, 0, 1);
}

function setProgress(element: HTMLElement | null, fraction: number): void {
  if (!element) {
    return;
  }
  element.style.setProperty("--progress", clamp(fraction, 0, 1).toFixed(4));
}

// Browsers may auto-release pointer capture before pointerup/pointercancel runs,
// and hasPointerCapture can still report true for a pointer that is no longer
// active; releasePointerCapture then throws NotFoundError. Capture release is
// best-effort cleanup, so ignore that failure and let the drag finish.
function releasePointerCaptureSafely(
  element: HTMLElement,
  pointerId: number,
): void {
  try {
    if (element.hasPointerCapture(pointerId)) {
      element.releasePointerCapture(pointerId);
    }
  } catch (error) {
    if (error instanceof DOMException) {
      if (
        error.name === "NotFoundError" ||
        error.name === "InvalidPointerId"
      ) {
        return;
      }
    }
    throw error;
  }
}

export function TransportBar({ className }: { className?: string }) {
  const engine = getAudioEngine();
  const snapshot = usePlayer();
  const {
    tracks,
    currentId,
    status,
    duration: snapshotDuration,
    volume,
    muted,
    shuffle,
    repeat,
  } = snapshot;

  const currentTrack = currentId
    ? tracks.find((track) => track.id === currentId) ?? null
    : null;
  const hasTrack = currentTrack !== null;
  const duration =
    snapshotDuration > 0 ? snapshotDuration : currentTrack?.duration ?? 0;

  const seekRef = useRef<HTMLDivElement>(null);
  const volumeRef = useRef<HTMLDivElement>(null);
  const durationRef = useRef(duration);
  const seekDragRef = useRef<{ active: boolean; time: number; pendingSeek: number | null }>({
    active: false,
    time: 0,
    pendingSeek: null,
  });
  const seekHoldRef = useRef<{ time: number; until: number } | null>(null);
  const volumeDragRef = useRef(false);
  const pendingVolumeRef = useRef<number | null>(null);
  const volumeFrameRef = useRef(0);
  const [displayTime, setDisplayTime] = useState(0);

  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);

  useEffect(() => {
    if (!volumeDragRef.current) {
      setProgress(volumeRef.current, volume);
    }
  }, [volume]);

  // Drives the seek bar at display refresh rate via engine.position and writes
  // --progress straight to the DOM; time labels update at most 4 times/second.
  useEffect(() => {
    let frame = 0;
    let lastLabelMs = 0;
    let lastProgress = -1;

    const tick = (now: number) => {
      const total = durationRef.current;
      const drag = seekDragRef.current;
      let time: number;

      if (drag.active) {
        time = drag.time;
        if (drag.pendingSeek !== null) {
          const pending = drag.pendingSeek;
          drag.pendingSeek = null;
          engine.seek(pending);
        }
      } else if (seekHoldRef.current && now <= seekHoldRef.current.until) {
        time = total > 0 ? clamp(seekHoldRef.current.time, 0, total) : 0;
      } else {
        seekHoldRef.current = null;
        time = total > 0 ? clamp(engine.position, 0, total) : 0;
      }

      const fraction = total > 0 ? clamp(time / total, 0, 1) : 0;
      const rounded = Math.round(fraction * 10000) / 10000;
      if (rounded !== lastProgress) {
        lastProgress = rounded;
        setProgress(seekRef.current, rounded);
      }

      if (now - lastLabelMs >= LABEL_INTERVAL_MS) {
        lastLabelMs = now;
        setDisplayTime((previous) =>
          Math.abs(previous - time) >= 0.05 ? time : previous,
        );
      }

      frame = requestAnimationFrame(tick);
    };

    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [engine]);

  useEffect(
    () => () => {
      if (volumeFrameRef.current !== 0) {
        cancelAnimationFrame(volumeFrameRef.current);
      }
    },
    [],
  );

  const applyVolume = (value: number) => {
    const next = clamp(Math.round(value * 100) / 100, 0, 1);
    engine.setVolume(next);
    if (next > 0 && engine.snapshot.muted) {
      engine.setMuted(false);
    }
  };

  const flushVolume = () => {
    volumeFrameRef.current = 0;
    const pending = pendingVolumeRef.current;
    pendingVolumeRef.current = null;
    if (pending !== null) {
      applyVolume(pending);
    }
  };

  const queueVolume = (value: number) => {
    const next = clamp(Math.round(value * 100) / 100, 0, 1);
    pendingVolumeRef.current = next;
    setProgress(volumeRef.current, next);
    if (volumeFrameRef.current === 0) {
      volumeFrameRef.current = requestAnimationFrame(flushVolume);
    }
  };

  const commitSeek = (time: number) => {
    const total = durationRef.current;
    const target = total > 0 ? clamp(time, 0, total) : 0;
    engine.seek(target);
    seekHoldRef.current = { time: target, until: performance.now() + SEEK_HOLD_MS };
    setDisplayTime(target);
    setProgress(seekRef.current, total > 0 ? target / total : 0);
  };

  const handleSeekPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (duration <= 0) {
      return;
    }
    if (event.button !== 0 && event.pointerType === "mouse") {
      return;
    }
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    const time = fractionFromPointer(seekRef.current, event.clientX) * duration;
    seekDragRef.current = { active: true, time, pendingSeek: time };
    seekHoldRef.current = null;
    setDisplayTime(time);
    setProgress(seekRef.current, time / duration);
  };

  const handleSeekPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!seekDragRef.current.active) {
      return;
    }
    const total = durationRef.current;
    if (total <= 0) {
      return;
    }
    const time = fractionFromPointer(seekRef.current, event.clientX) * total;
    seekDragRef.current.time = time;
    seekDragRef.current.pendingSeek = time;
  };

  const finishSeekDrag = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!seekDragRef.current.active) {
      return;
    }
    const total = durationRef.current;
    let time = seekDragRef.current.time;
    if (!cancelled && total > 0) {
      time = fractionFromPointer(seekRef.current, event.clientX) * total;
    }
    seekDragRef.current.active = false;
    seekDragRef.current.pendingSeek = null;
    releasePointerCaptureSafely(event.currentTarget, event.pointerId);
    commitSeek(time);
  };

  const handleSeekLostPointerCapture = () => {
    if (!seekDragRef.current.active) {
      return;
    }
    const time = seekDragRef.current.time;
    seekDragRef.current.active = false;
    seekDragRef.current.pendingSeek = null;
    commitSeek(time);
  };

  const currentSeekTime = (total: number): number => {
    if (seekDragRef.current.active) {
      return seekDragRef.current.time;
    }
    if (seekHoldRef.current && performance.now() <= seekHoldRef.current.until) {
      return seekHoldRef.current.time;
    }
    return clamp(engine.position, 0, total);
  };

  const handleSeekKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const total = durationRef.current;
    if (total <= 0) {
      return;
    }
    const base = currentSeekTime(total);
    let target: number;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown":
        target = base - SEEK_STEP_SECONDS;
        break;
      case "ArrowRight":
      case "ArrowUp":
        target = base + SEEK_STEP_SECONDS;
        break;
      case "Home":
        target = 0;
        break;
      case "End":
        target = total;
        break;
      default:
        return;
    }
    event.preventDefault();
    commitSeek(clamp(target, 0, total));
  };

  const handleVolumePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 && event.pointerType === "mouse") {
      return;
    }
    event.preventDefault();
    event.currentTarget.focus();
    event.currentTarget.setPointerCapture(event.pointerId);
    volumeDragRef.current = true;
    queueVolume(fractionFromPointer(volumeRef.current, event.clientX));
  };

  const handleVolumePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!volumeDragRef.current) {
      return;
    }
    queueVolume(fractionFromPointer(volumeRef.current, event.clientX));
  };

  const finishVolumeDrag = (event: PointerEvent<HTMLDivElement>, cancelled: boolean) => {
    if (!volumeDragRef.current) {
      return;
    }
    volumeDragRef.current = false;
    releasePointerCaptureSafely(event.currentTarget, event.pointerId);
    if (volumeFrameRef.current !== 0) {
      cancelAnimationFrame(volumeFrameRef.current);
      volumeFrameRef.current = 0;
    }
    const value = cancelled
      ? pendingVolumeRef.current ?? engine.snapshot.volume
      : fractionFromPointer(volumeRef.current, event.clientX);
    pendingVolumeRef.current = null;
    applyVolume(value);
    setProgress(volumeRef.current, clamp(value, 0, 1));
  };

  const handleVolumeLostPointerCapture = () => {
    if (!volumeDragRef.current) {
      return;
    }
    volumeDragRef.current = false;
    if (volumeFrameRef.current !== 0) {
      cancelAnimationFrame(volumeFrameRef.current);
      volumeFrameRef.current = 0;
    }
    const value = pendingVolumeRef.current ?? engine.snapshot.volume;
    pendingVolumeRef.current = null;
    applyVolume(value);
    setProgress(volumeRef.current, clamp(value, 0, 1));
  };

  const handleVolumeKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let target: number;
    switch (event.key) {
      case "ArrowLeft":
      case "ArrowDown":
        target = volume - VOLUME_STEP;
        break;
      case "ArrowRight":
      case "ArrowUp":
        target = volume + VOLUME_STEP;
        break;
      case "Home":
        target = 0;
        break;
      case "End":
        target = 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const next = clamp(Math.round(target * 100) / 100, 0, 1);
    applyVolume(next);
    setProgress(volumeRef.current, next);
  };

  const playing = status === "playing";
  const seekDisabled = !hasTrack || duration <= 0;
  const seekMax = Math.max(0, Math.round(duration));
  const seekNow = clamp(Math.round(displayTime), 0, seekMax);
  const volumePercent = Math.round(volume * 100);

  return (
    <footer className={`transport-bar ${className ?? ""}`.trim()}>
      <div className="transport-bar__row transport-bar__row--seek">
        <span className="transport-bar__time transport-bar__time--elapsed">
          {formatClock(displayTime)}
        </span>
        <div
          ref={seekRef}
          className={`slider transport-bar__seek${seekDisabled ? " slider--disabled" : ""}`}
          role="slider"
          tabIndex={0}
          aria-label="Seek"
          aria-orientation="horizontal"
          aria-valuemin={0}
          aria-valuemax={seekMax}
          aria-valuenow={seekNow}
          aria-valuetext={`${formatClock(displayTime)} of ${formatClock(duration)}`}
          aria-disabled={seekDisabled}
          onPointerDown={handleSeekPointerDown}
          onPointerMove={handleSeekPointerMove}
          onPointerUp={(event) => finishSeekDrag(event, false)}
          onPointerCancel={(event) => finishSeekDrag(event, true)}
          onLostPointerCapture={handleSeekLostPointerCapture}
          onKeyDown={handleSeekKeyDown}
        >
          <div className="slider__track" aria-hidden="true">
            <div className="slider__fill" />
          </div>
          <div className="slider__thumb" aria-hidden="true" />
        </div>
        <span className="transport-bar__time transport-bar__time--total">
          {formatClock(duration)}
        </span>
      </div>

      <div className="transport-bar__row transport-bar__row--controls">
        <div className="transport-bar__group transport-bar__group--left">
          <button
            type="button"
            className={`transport-bar__btn${shuffle ? " transport-bar__btn--active" : ""}`}
            aria-label="Shuffle"
            aria-pressed={shuffle}
            disabled={!hasTrack}
            onClick={() => engine.toggleShuffle()}
          >
            <Icon name="shuffle" size={15} />
          </button>
          <button
            type="button"
            className={`transport-bar__btn${repeat !== "off" ? " transport-bar__btn--active" : ""}`}
            aria-label={`Repeat: ${repeat}`}
            aria-pressed={repeat !== "off"}
            disabled={!hasTrack}
            onClick={() => engine.cycleRepeat()}
          >
            <Icon name={repeat === "one" ? "repeatOne" : "repeat"} size={15} />
          </button>
        </div>

        <div className="transport-bar__group transport-bar__group--center">
          <button
            type="button"
            className="transport-bar__btn"
            aria-label="Previous"
            disabled={!hasTrack}
            onClick={() => engine.prev()}
          >
            <Icon name="prev" size={15} />
          </button>
          <button
            type="button"
            className="transport-bar__play"
            aria-label={playing ? "Pause" : "Play"}
            disabled={!hasTrack}
            onClick={() => engine.togglePlay()}
          >
            <Icon name={playing ? "pause" : "play"} size={18} />
          </button>
          <button
            type="button"
            className="transport-bar__btn"
            aria-label="Stop"
            disabled={!hasTrack || status === "idle"}
            onClick={() => engine.stop()}
          >
            <Icon name="stop" size={14} />
          </button>
          <button
            type="button"
            className="transport-bar__btn"
            aria-label="Next"
            disabled={!hasTrack}
            onClick={() => engine.next()}
          >
            <Icon name="next" size={15} />
          </button>
        </div>

        <div className="transport-bar__group transport-bar__group--right">
          <button
            type="button"
            className={`transport-bar__btn${muted ? " transport-bar__btn--active" : ""}`}
            aria-label={muted ? "Unmute" : "Mute"}
            aria-pressed={muted}
            onClick={() => engine.toggleMute()}
          >
            <Icon name={muted ? "volumeMute" : "volume"} size={15} />
          </button>
          <div
            ref={volumeRef}
            className="slider transport-bar__volume"
            role="slider"
            tabIndex={0}
            aria-label="Volume"
            aria-orientation="horizontal"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={volumePercent}
            aria-valuetext={`${volumePercent}%`}
            onPointerDown={handleVolumePointerDown}
            onPointerMove={handleVolumePointerMove}
            onPointerUp={(event) => finishVolumeDrag(event, false)}
            onPointerCancel={(event) => finishVolumeDrag(event, true)}
            onLostPointerCapture={handleVolumeLostPointerCapture}
            onKeyDown={handleVolumeKeyDown}
          >
            <div className="slider__track" aria-hidden="true">
              <div className="slider__fill" />
            </div>
            <div className="slider__thumb" aria-hidden="true" />
          </div>
          <span className="transport-bar__volume-label">{volumePercent}%</span>
        </div>
      </div>
    </footer>
  );
}
