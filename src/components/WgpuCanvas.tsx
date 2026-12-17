"use client";

import { useEffect, useRef, useState } from "react";

import { DevSettings } from "@/components/wgpu/DevSettings";
import { StatusBox } from "@/components/wgpu/StatusBox";
import { useDevSettings } from "@/components/wgpu/useDevSettings";
import { getAudioEngine } from "@/lib/audio/engine";
import {
  formatWgpuError,
  releaseWgpuHandle,
  startWasm,
  type WgpuHandle,
} from "@/lib/wgpu/loader";
import type { VisualizerModeId } from "@/lib/visualizer/modes";

type Status =
  | { kind: "loading" }
  | { kind: "ready" }
  | { kind: "error"; message: string };

interface WgpuCanvasProps {
  mode?: VisualizerModeId;
  className?: string;
}

const ARIA_LABELS: Record<VisualizerModeId, string> = {
  0: "Animated WebGPU render of a rotating Mandelbulb fractal raymarched with signed distance functions",
  1: "Audio-reactive WebGPU render of a neon warp tunnel with glowing rings and star streaks rushing into a vanishing point",
  2: "Audio-reactive WebGPU render of neon plasma with domain-warped noise",
  3: "Audio-reactive WebGPU render of a Julia set fractal",
};

export default function WgpuCanvas({ mode = 0, className }: WgpuCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Live handle for the current renderer, shared with the mode/audio effects.
  const handleRef = useRef<WgpuHandle | null>(null);
  // Serialises start/release work per component so a StrictMode remount or a
  // retry can never start a second renderer on the same canvas before the
  // previous attempt has either been stopped or ruled out.
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);
  const devSettings = useDevSettings();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) {
      return;
    }

    let cancelled = false;
    let activeHandle: WgpuHandle | null = null;

    const task = async () => {
      try {
        // Check before starting: if cleanup already happened while this task
        // was queued, there is no need to touch WebGPU at all.
        if (cancelled) {
          return;
        }
        const handle = await startWasm(canvas);
        if (cancelled) {
          // Cleanup ran while `start()` was in flight. Release the freshly
          // resolved handle immediately so nothing leaks.
          releaseWgpuHandle(handle);
          return;
        }
        activeHandle = handle;
        handleRef.current = handle;
        setStatus({ kind: "ready" });
      } catch (error) {
        if (!cancelled) {
          setStatus({ kind: "error", message: formatWgpuError(error) });
        }
      }
    };

    // Chain onto the previous attempt so its handle is stopped/freed before
    // this attempt calls `start()` on the same canvas.
    const run = queueRef.current.then(task);
    queueRef.current = run.catch(() => undefined);

    return () => {
      cancelled = true;
      if (activeHandle) {
        const handle = activeHandle;
        activeHandle = null;
        if (handleRef.current === handle) {
          handleRef.current = null;
        }
        releaseWgpuHandle(handle);
      }
    };
  }, [attempt]);

  // Mode switches swap the active render pipeline without restarting.
  useEffect(() => {
    if (status.kind !== "ready") {
      return;
    }
    const handle = handleRef.current;
    if (!handle || handle.is_stopped()) {
      return;
    }
    handle.set_mode(mode);
  }, [mode, status]);

  // Bridge the audio engine's analysis frames and playback status into wasm.
  // Subscriptions only run while the renderer is ready; nothing here triggers
  // React state updates.
  useEffect(() => {
    if (status.kind !== "ready") {
      return;
    }
    const handle = handleRef.current;
    if (!handle || handle.is_stopped()) {
      return;
    }

    const engine = getAudioEngine();
    let disposed = false;

    const pushPlaying = () => {
      if (disposed || handle.is_stopped()) {
        return;
      }
      handle.set_playing(engine.snapshot.status === "playing");
    };

    pushPlaying();

    const unsubscribeAnalysis = engine.subscribeAnalysis((frame) => {
      if (disposed || handle.is_stopped()) {
        return;
      }
      handle.set_audio(frame.level, frame.bass, frame.mid, frame.treble, frame.beat);
      handle.set_spectrum(frame.spectrum);
    });

    const unsubscribeEngine = engine.subscribe(pushPlaying);

    return () => {
      disposed = true;
      unsubscribeAnalysis();
      unsubscribeEngine();
    };
  }, [status]);

  const handleRetry = () => {
    setStatus({ kind: "loading" });
    setAttempt((value) => value + 1);
  };

  return (
    <div className={`wgpu ${className ?? ""}`.trim()}>
      <canvas
        ref={canvasRef}
        className="wgpu__canvas"
        role="img"
        aria-label={ARIA_LABELS[mode]}
      />

      {devSettings.showStatusBox ? <StatusBox kind={status.kind} /> : null}

      <DevSettings
        enabled={devSettings.enabled}
        open={devSettings.open}
        mode={mode}
        statusKind={status.kind}
        canvasRef={canvasRef}
        showStatusBox={devSettings.showStatusBox}
        onToggleOpen={devSettings.toggleOpen}
        onClose={devSettings.close}
        onDisable={devSettings.disable}
        onShowStatusBoxChange={devSettings.setShowStatusBox}
      />

      {status.kind === "error" ? (
        <section className="error-panel" role="alert">
          <p className="error-panel__title">Unable to start WebGPU</p>
          <p className="error-panel__message">{status.message}</p>
          <p className="error-panel__hint">
            This demo needs WebGPU. Try a current WebGPU-capable browser over
            HTTPS or localhost.
          </p>
          <button
            type="button"
            className="error-panel__retry"
            onClick={handleRetry}
          >
            Try again
          </button>
        </section>
      ) : null}
    </div>
  );
}
