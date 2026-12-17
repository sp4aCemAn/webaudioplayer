"use client";

import { useEffect, useState, type RefObject } from "react";

import { VISUALIZER_MODES, type VisualizerModeId } from "@/lib/visualizer/modes";
import { VISUALIZER_PARAMS } from "@/lib/visualizer/params";

import type { StatusBoxKind } from "./StatusBox";
import "./DevSettings.css";

interface DevSettingsProps {
  enabled: boolean;
  open: boolean;
  mode: VisualizerModeId;
  statusKind: StatusBoxKind;
  canvasRef: RefObject<HTMLCanvasElement | null>;
  showStatusBox: boolean;
  paramValues?: readonly number[];
  onParamChange?: (index: number, value: number) => void;
  onResetParams?: () => void;
  onToggleOpen: () => void;
  onClose: () => void;
  onDisable: () => void;
  onShowStatusBoxChange: (next: boolean) => void;
}

interface CanvasMetrics {
  cssWidth: number;
  cssHeight: number;
  bufferWidth: number;
  bufferHeight: number;
  dpr: number;
}

const STATUS_LABELS: Record<StatusBoxKind, string> = {
  loading: "Loading…",
  ready: "Ready",
  error: "Unavailable",
};

function formatParamValue(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : "—";
}

function SlidersIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <path
        d="M2 4h12M2 8h12M2 12h12"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <rect x="4.5" y="2.4" width="3" height="3.2" fill="currentColor" />
      <rect x="8.5" y="6.4" width="3" height="3.2" fill="currentColor" />
      <rect x="3.5" y="10.4" width="3" height="3.2" fill="currentColor" />
    </svg>
  );
}

function DevSettingsPanel({
  mode,
  statusKind,
  canvasRef,
  showStatusBox,
  paramValues,
  onParamChange,
  onResetParams,
  onClose,
  onDisable,
  onShowStatusBoxChange,
}: Omit<DevSettingsProps, "enabled" | "open" | "onToggleOpen">) {
  const [metrics, setMetrics] = useState<CanvasMetrics | null>(null);
  const [fps, setFps] = useState<number | null>(null);
  const paramDefs = VISUALIZER_PARAMS[mode];
  const values = paramValues ?? paramDefs.map((param) => param.default);

  // Escape closes the popover (leaves dev settings enabled so Ctrl+D / the
  // button can reopen it).
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      onClose();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose]);

  // Keep canvas / drawing-buffer / DPR readouts current while the panel is open.
  useEffect(() => {
    let raf = 0;
    const read = () => {
      raf = 0;
      const canvas = canvasRef.current;
      if (!canvas) {
        return;
      }
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.round((window.devicePixelRatio || 1) * 100) / 100;
      const next: CanvasMetrics = {
        cssWidth: Math.round(rect.width),
        cssHeight: Math.round(rect.height),
        bufferWidth: canvas.width,
        bufferHeight: canvas.height,
        dpr,
      };
      setMetrics((prev) =>
        prev &&
        prev.cssWidth === next.cssWidth &&
        prev.cssHeight === next.cssHeight &&
        prev.bufferWidth === next.bufferWidth &&
        prev.bufferHeight === next.bufferHeight &&
        prev.dpr === next.dpr
          ? prev
          : next,
      );
    };
    const schedule = () => {
      if (raf === 0) {
        raf = requestAnimationFrame(read);
      }
    };

    schedule();
    const interval = window.setInterval(schedule, 500);
    const canvas = canvasRef.current;
    const observer =
      canvas && typeof ResizeObserver !== "undefined"
        ? new ResizeObserver(schedule)
        : null;
    if (canvas && observer) {
      observer.observe(canvas);
    }
    window.addEventListener("resize", schedule);

    return () => {
      if (raf !== 0) {
        cancelAnimationFrame(raf);
      }
      window.clearInterval(interval);
      observer?.disconnect();
      window.removeEventListener("resize", schedule);
    };
  }, [canvasRef]);

  // Estimate FPS from rAF while WebGPU is ready; pause when the tab is hidden.
  useEffect(() => {
    if (statusKind !== "ready") {
      return;
    }
    let raf = 0;
    let frames = 0;
    let windowStart = performance.now();

    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - windowStart;
      if (elapsed >= 500) {
        setFps(Math.round((frames * 1000) / elapsed));
        frames = 0;
        windowStart = now;
      }
      raf = requestAnimationFrame(tick);
    };

    const stop = () => {
      if (raf !== 0) {
        cancelAnimationFrame(raf);
        raf = 0;
      }
    };

    const start = () => {
      if (raf !== 0 || document.hidden) {
        return;
      }
      frames = 0;
      windowStart = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const handleVisibility = () => {
      if (document.hidden) {
        stop();
      } else {
        start();
      }
    };

    start();
    document.addEventListener("visibilitychange", handleVisibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [statusKind]);

  const modeLabel =
    VISUALIZER_MODES.find((entry) => entry.id === mode)?.label ?? "Unknown";

  return (
    <section
      id="wgpu-dev-panel"
      className="dev-panel"
      role="dialog"
      aria-modal="false"
      aria-labelledby="wgpu-dev-panel-title"
    >
      <div className="dev-panel__head">
        <h2 id="wgpu-dev-panel-title" className="dev-panel__title">
          Dev settings
        </h2>
        <button
          type="button"
          className="dev-panel__close"
          aria-label="Close developer settings"
          onClick={onClose}
        >
          ×
        </button>
      </div>

      <dl className="dev-panel__readouts">
        <div className="dev-panel__row">
          <dt>Mode</dt>
          <dd>{modeLabel}</dd>
        </div>
        <div className="dev-panel__row">
          <dt>Canvas</dt>
          <dd>{metrics ? `${metrics.cssWidth}×${metrics.cssHeight}` : "—"}</dd>
        </div>
        <div className="dev-panel__row">
          <dt>Buffer</dt>
          <dd>
            {metrics ? `${metrics.bufferWidth}×${metrics.bufferHeight}` : "—"}
          </dd>
        </div>
        <div className="dev-panel__row">
          <dt>DPR</dt>
          <dd>{metrics ? metrics.dpr : "—"}</dd>
        </div>
        <div className="dev-panel__row">
          <dt>WebGPU</dt>
          <dd>{STATUS_LABELS[statusKind]}</dd>
        </div>
        <div className="dev-panel__row">
          <dt>FPS</dt>
          <dd>
            {statusKind === "ready" ? (fps === null ? "…" : fps) : "—"}
          </dd>
        </div>
      </dl>

      <label className="dev-panel__toggle">
        <input
          type="checkbox"
          checked={showStatusBox}
          onChange={(event) => onShowStatusBoxChange(event.target.checked)}
        />
        <span>Status box</span>
      </label>

      <section
        className="dev-panel__section"
        aria-labelledby="wgpu-dev-params-title"
      >
        <div className="dev-panel__section-head">
          <h3 id="wgpu-dev-params-title" className="dev-panel__subtitle">
            Visualizer controls
          </h3>
          <button
            type="button"
            className="dev-panel__reset"
            aria-label={`Reset ${modeLabel} controls to defaults`}
            onClick={onResetParams}
          >
            Reset
          </button>
        </div>
        <div className="dev-panel__sliders">
          {paramDefs.map((def, index) => {
            const inputId = `dev-param-${mode}-${def.id}`;
            const value = values[index] ?? def.default;
            const formatted = formatParamValue(value);
            return (
              <div key={`${mode}-${def.id}`} className="dev-param">
                <div className="dev-param__head">
                  <label className="dev-param__label" htmlFor={inputId}>
                    {def.label}
                  </label>
                  <span className="dev-param__value" aria-hidden="true">
                    {formatted}
                  </span>
                </div>
                <input
                  id={inputId}
                  className="dev-param__slider"
                  type="range"
                  min={def.min}
                  max={def.max}
                  step={def.step}
                  value={value}
                  aria-valuetext={formatted}
                  onChange={(event) => {
                    onParamChange?.(index, event.currentTarget.valueAsNumber);
                  }}
                />
              </div>
            );
          })}
        </div>
      </section>

      <div className="dev-panel__foot">
        <span className="dev-panel__hint">Ctrl+D to toggle</span>
        <button
          type="button"
          className="dev-panel__disable"
          aria-label="Disable developer settings"
          onClick={onDisable}
        >
          Disable
        </button>
      </div>
    </section>
  );
}

export function DevSettings(props: DevSettingsProps) {
  const {
    enabled,
    open,
    mode,
    statusKind,
    canvasRef,
    showStatusBox,
    paramValues,
    onParamChange,
    onResetParams,
    onToggleOpen,
    onClose,
    onDisable,
    onShowStatusBoxChange,
  } = props;

  if (!enabled) {
    return null;
  }

  return (
    <>
      {open ? (
        <DevSettingsPanel
          mode={mode}
          statusKind={statusKind}
          canvasRef={canvasRef}
          showStatusBox={showStatusBox}
          paramValues={paramValues}
          onParamChange={onParamChange}
          onResetParams={onResetParams}
          onClose={onClose}
          onDisable={onDisable}
          onShowStatusBoxChange={onShowStatusBoxChange}
        />
      ) : null}
      <button
        type="button"
        className="dev-toggle"
        aria-label="Developer settings"
        aria-expanded={open}
        aria-controls="wgpu-dev-panel"
        onClick={onToggleOpen}
      >
        <SlidersIcon />
      </button>
    </>
  );
}
