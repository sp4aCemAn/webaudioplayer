export type StatusBoxKind = "loading" | "ready" | "error";

/**
 * Minimal, sharp-edged translucent status box over the visualizer.
 * Ready shows only a flat square indicator (screen readers get live text);
 * loading/error show concise text in the same tiny box.
 */
export function StatusBox({ kind }: { kind: StatusBoxKind }) {
  if (kind === "ready") {
    return (
      <div className="hud hud--ready">
        <span className="hud__dot" aria-hidden="true" />
        <span className="sr-only" role="status" aria-live="polite">
          Visualizer ready
        </span>
      </div>
    );
  }

  return (
    <div className={`hud hud--${kind}`}>
      <span className="hud__text" role="status" aria-live="polite">
        {kind === "loading" ? "Loading…" : "Unavailable"}
      </span>
    </div>
  );
}
