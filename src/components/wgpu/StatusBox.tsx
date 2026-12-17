export type StatusBoxKind = "loading" | "ready" | "error";

/**
 * Minimal, sharp-edged translucent status box over the visualizer.
 * Loading/error show concise text in the tiny box; a ready renderer shows
 * nothing at all (the canvas aria-label describes the visualizer).
 */
export function StatusBox({ kind }: { kind: StatusBoxKind }) {
  if (kind === "ready") {
    return null;
  }

  return (
    <div className={`hud hud--${kind}`}>
      <span className="hud__text" role="status" aria-live="polite">
        {kind === "loading" ? "Loading…" : "Unavailable"}
      </span>
    </div>
  );
}
