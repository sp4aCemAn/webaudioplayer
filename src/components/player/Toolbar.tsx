"use client";

import { useRef, type KeyboardEvent } from "react";

import { VISUALIZER_MODES, type VisualizerModeId } from "@/lib/visualizer/modes";

import "./Toolbar.css";

export function Toolbar({
  className,
  mode,
  onModeChange,
}: {
  className?: string;
  mode: VisualizerModeId;
  onModeChange: (mode: VisualizerModeId) => void;
}) {
  const buttonsRef = useRef<(HTMLButtonElement | null)[]>([]);
  const selectedIndex = Math.max(
    0,
    VISUALIZER_MODES.findIndex((entry) => entry.id === mode),
  );

  const selectAndFocus = (index: number) => {
    const count = VISUALIZER_MODES.length;
    const nextIndex = ((index % count) + count) % count;
    const next = VISUALIZER_MODES[nextIndex];
    onModeChange(next.id);
    buttonsRef.current[nextIndex]?.focus();
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    let nextIndex: number;
    switch (event.key) {
      case "ArrowRight":
      case "ArrowDown":
        nextIndex = selectedIndex + 1;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        nextIndex = selectedIndex - 1;
        break;
      case "Home":
        nextIndex = 0;
        break;
      case "End":
        nextIndex = VISUALIZER_MODES.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    selectAndFocus(nextIndex);
  };

  return (
    <div className={`toolbar ${className ?? ""}`.trim()}>
      <span className="toolbar__label" id="visualizer-mode-label">
        Visualizer
      </span>
      <div
        className="toolbar__segmented"
        role="radiogroup"
        aria-labelledby="visualizer-mode-label"
        onKeyDown={handleKeyDown}
      >
        {VISUALIZER_MODES.map((entry, index) => {
          const checked = entry.id === mode;
          return (
            <button
              key={entry.key}
              ref={(element) => {
                buttonsRef.current[index] = element;
              }}
              type="button"
              role="radio"
              aria-checked={checked}
              tabIndex={checked ? 0 : -1}
              className={`toolbar__segment${checked ? " toolbar__segment--active" : ""}`}
              onClick={() => onModeChange(entry.id)}
            >
              {entry.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
