"use client";

import { useCallback, useEffect, useRef, useState } from "react";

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
import { VISUALIZER_MODES, type VisualizerModeId } from "@/lib/visualizer/modes";
import { createDefaultParamValues } from "@/lib/visualizer/params";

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
  1: "Audio-reactive WebGPU render of a raymarched warp tunnel with glowing inward heat-map dents and flowing contour curves",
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
  // Dev slider values per visualizer mode. Initialised deterministically from
  // the Phase 0 defaults so SSR/first-client render match; the ref mirrors the
  // latest values for wasm pushes without stale closures.
  const [paramValues, setParamValues] = useState<
    Record<VisualizerModeId, number[]>
  >(createDefaultParamValues);
  const paramValuesRef = useRef(paramValues);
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

  // Mode switches swap the active render pipeline without restarting, and
  // re-apply that mode's stored slider values to the live renderer.
  useEffect(() => {
    if (status.kind !== "ready") {
      return;
    }
    const handle = handleRef.current;
    if (!handle || handle.is_stopped()) {
      return;
    }
    handle.set_mode(mode);
    const values = paramValuesRef.current[mode];
    if (!values) {
      return;
    }
    for (let index = 0; index < values.length; index += 1) {
      handle.set_dev_param(mode, index, values[index]);
    }
  }, [mode, status]);

  // Whenever a renderer becomes ready (including retries / StrictMode
  // remounts), push every mode's current slider values so wasm and React state
  // stay in sync.
  useEffect(() => {
    if (status.kind !== "ready") {
      return;
    }
    const handle = handleRef.current;
    if (!handle || handle.is_stopped()) {
      return;
    }
    const allValues = paramValuesRef.current;
    for (const entry of VISUALIZER_MODES) {
      const values = allValues[entry.id];
      if (!values) {
        continue;
      }
      for (let index = 0; index < values.length; index += 1) {
        handle.set_dev_param(entry.id, index, values[index]);
      }
    }
  }, [status]);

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

  const handleParamChange = useCallback(
    (index: number, value: number) => {
      if (!Number.isFinite(value)) {
        return;
      }
      const previous = paramValuesRef.current;
      const currentValues = previous[mode];
      if (!currentValues || index < 0 || index >= currentValues.length) {
        return;
      }
      if (currentValues[index] === value) {
        return;
      }
      const nextModeValues = currentValues.slice();
      nextModeValues[index] = value;
      const next = { ...previous, [mode]: nextModeValues };
      paramValuesRef.current = next;
      setParamValues(next);

      const handle = handleRef.current;
      if (handle && !handle.is_stopped()) {
        handle.set_dev_param(mode, index, value);
      }
    },
    [mode],
  );

  const handleResetParams = useCallback(() => {
    const defaults = createDefaultParamValues();
    const previous = paramValuesRef.current;
    const nextModeValues = defaults[mode];
    const next = { ...previous, [mode]: nextModeValues };
    paramValuesRef.current = next;
    setParamValues(next);

    const handle = handleRef.current;
    if (handle && !handle.is_stopped()) {
      for (let index = 0; index < nextModeValues.length; index += 1) {
        handle.set_dev_param(mode, index, nextModeValues[index]);
      }
    }
  }, [mode]);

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

      {status.kind === "ready" ? (
        <span className="sr-only" role="status" aria-live="polite">
          Visualizer ready
        </span>
      ) : null}

      {devSettings.showStatusBox ? <StatusBox kind={status.kind} /> : null}

      <DevSettings
        enabled={devSettings.enabled}
        open={devSettings.open}
        mode={mode}
        statusKind={status.kind}
        canvasRef={canvasRef}
        showStatusBox={devSettings.showStatusBox}
        paramValues={paramValues[mode]}
        onParamChange={handleParamChange}
        onResetParams={handleResetParams}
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
