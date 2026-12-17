/** Visualizer ids must match the wasm render pipelines (set_mode). */
export const VISUALIZER_MODES = [
  { id: 0, key: "mandelbulb", label: "Mandelbulb" },
  { id: 1, key: "spectrum", label: "Bars & Waves" },
  { id: 2, key: "plasma", label: "Neon Plasma" },
  { id: 3, key: "julia", label: "Julia" },
] as const;

export type VisualizerModeId = (typeof VISUALIZER_MODES)[number]["id"];
