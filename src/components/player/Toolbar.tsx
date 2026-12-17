// STUB: replaced by the player-chrome workstream.
import type { VisualizerModeId } from "@/lib/visualizer/modes";

export function Toolbar({
  className,
  mode,
  onModeChange,
}: {
  className?: string;
  mode: VisualizerModeId;
  onModeChange: (mode: VisualizerModeId) => void;
}) {
  void mode;
  void onModeChange;
  return <div className={`toolbar ${className ?? ""}`.trim()} />;
}
