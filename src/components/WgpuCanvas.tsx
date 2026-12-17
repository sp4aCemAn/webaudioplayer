"use client";

import { useEffect, useRef, useState } from "react";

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

export default function WgpuCanvas({ className }: WgpuCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  // Serialises start/release work per component so a StrictMode remount or a
  // retry can never start a second renderer on the same canvas before the
  // previous attempt has either been stopped or ruled out.
  const queueRef = useRef<Promise<void>>(Promise.resolve());
  const [status, setStatus] = useState<Status>({ kind: "loading" });
  const [attempt, setAttempt] = useState(0);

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
        releaseWgpuHandle(handle);
      }
    };
  }, [attempt]);

  const handleRetry = () => {
    setStatus({ kind: "loading" });
    setAttempt((value) => value + 1);
  };

  return (
    <main className={`wgpu ${className ?? ""}`.trim()}>
      <canvas
        ref={canvasRef}
        className="wgpu__canvas"
        role="img"
        aria-label="Animated WebGPU render of a rotating Mandelbulb fractal raymarched with signed distance functions"
      />

      <header className="hud">
        <h1 className="hud__title">wgpu mandelbulb</h1>
        <span
          className={`hud__status hud__status--${status.kind}`}
          role="status"
          aria-live="polite"
        >
          {status.kind === "loading"
            ? "Loading…"
            : status.kind === "ready"
              ? "Ready"
              : "Unavailable"}
        </span>
      </header>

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
    </main>
  );
}
