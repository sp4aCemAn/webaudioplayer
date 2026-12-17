import type { VisualizerModeId } from "./modes";

/** A dev-settings slider for one visualizer parameter. */
export interface VisualizerParamDef {
  id: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
}

/**
 * Dev slider definitions per visualizer mode. Index 0..3 maps to
 * `Uniforms.mode_params[mode]` (x, y, z, w); index 4..7 maps to
 * `Uniforms.extra_params[mode]` (x, y, z, w). Keep defaults in sync with
 * `DEV_DEFAULTS` in `wasm/src/lib.rs`.
 */
export const VISUALIZER_PARAMS: Record<
  VisualizerModeId,
  readonly VisualizerParamDef[]
> = {
  0: [
    { id: "power", label: "Power", min: 4, max: 12, step: 0.1, default: 8 },
    { id: "spin", label: "Spin", min: 0, max: 2, step: 0.01, default: 1 },
    { id: "morph", label: "Morph", min: 0, max: 2, step: 0.01, default: 1 },
    { id: "camera", label: "Camera", min: 2.2, max: 4, step: 0.01, default: 2.9 },
  ],
  1: [
    { id: "warp", label: "Warp", min: 0, max: 2, step: 0.01, default: 1 },
    { id: "heat", label: "Heat Scale", min: 0.5, max: 3, step: 0.01, default: 1 },
    { id: "speed", label: "Speed", min: 0, max: 3, step: 0.01, default: 1 },
    { id: "curves", label: "Curves", min: 0, max: 2, step: 0.01, default: 1 },
    { id: "size", label: "Size", min: 0.5, max: 2.5, step: 0.01, default: 1 },
    { id: "sharpness", label: "Sharpness", min: 0.2, max: 3, step: 0.01, default: 1 },
  ],
  2: [
    { id: "warp", label: "Warp", min: 0, max: 2, step: 0.01, default: 1 },
    { id: "scale", label: "Scale", min: 0.5, max: 3, step: 0.01, default: 1 },
    { id: "hue", label: "Hue", min: 0, max: 1, step: 0.01, default: 0 },
    { id: "speed", label: "Speed", min: 0, max: 2, step: 0.01, default: 1 },
  ],
  3: [
    { id: "brightness", label: "Brightness", min: 0.6, max: 2, step: 0.01, default: 1 },
    { id: "orbit", label: "Orbit Speed", min: 0, max: 6, step: 0.01, default: 3 },
    { id: "spread", label: "Color Spread", min: 0, max: 1.2, step: 0.01, default: 0.6 },
    { id: "zoom", label: "Bass Zoom", min: 0, max: 1.6, step: 0.01, default: 0.8 },
  ],
};

/** Fresh default slider values for every visualizer mode. */
export function createDefaultParamValues(): Record<VisualizerModeId, number[]> {
  return {
    0: VISUALIZER_PARAMS[0].map((param) => param.default),
    1: VISUALIZER_PARAMS[1].map((param) => param.default),
    2: VISUALIZER_PARAMS[2].map((param) => param.default),
    3: VISUALIZER_PARAMS[3].map((param) => param.default),
  };
}
