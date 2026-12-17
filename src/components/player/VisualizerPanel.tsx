// STUB: replaced by the player-chrome workstream.
import type { VisualizerModeId } from "@/lib/visualizer/modes";

export function VisualizerPanel({
  className,
  mode,
}: {
  className?: string;
  mode: VisualizerModeId;
}) {
  void mode;
  return <div className={`visualizer-panel ${className ?? ""}`.trim()} />;
}
