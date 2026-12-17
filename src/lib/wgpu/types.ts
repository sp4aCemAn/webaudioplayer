/**
 * Minimal TypeScript view of the API exposed by the wasm-bindgen generated
 * `public/wasm/wgpu_game.js` / `wgpu_game.d.ts`.
 */

/** Inputs accepted by the generated wasm-bindgen initialiser. */
export type WgpuInitInput =
  | RequestInfo
  | URL
  | Response
  | BufferSource
  | WebAssembly.Module;

/** Handle to a running renderer; stops the rAF loop and releases GPU resources. */
export interface WgpuHandle {
  free(): void;
  [Symbol.dispose](): void;
  /** Whether the handle has already been stopped (or the device was lost). */
  is_stopped(): boolean;
  /** Stop the animation loop and release GPU resources. Idempotent. */
  stop(): void;
  /** Alias for `stop()`. */
  destroy(): void;
  /** 0 = Mandelbulb, 1 = Warp Tunnel, 2 = Neon Plasma, 3 = Julia. No-op once stopped. */
  set_mode(mode: number): void;
  /** Smoothed 0..1 values. No-op once stopped. */
  set_audio(level: number, bass: number, mid: number, treble: number, beat: number): void;
  /** Up to 64 log-spaced bins (0..1); missing bins are zeroed, extras ignored. */
  set_spectrum(bins: Float32Array | readonly number[]): void;
  /** Drives idle animations. No-op once stopped. */
  set_playing(playing: boolean): void;
  /** Dev visualizer slider: mode 0..3, index 0..7 (0..3 = mode_params, 4..7 = extra_params; see lib/visualizer/params.ts). */
  set_dev_param(mode: number, index: number, value: number): void;
}

/** Shape of the global `wasm_bindgen` value defined by the classic script. */
export interface WgpuWasmBindgen {
  (moduleOrPath?: {
    module_or_path: WgpuInitInput | Promise<WgpuInitInput>;
  }): Promise<unknown>;
  /** Initialise WebGPU on `canvas` and start the render loop. */
  start(canvas: HTMLCanvasElement): Promise<WgpuHandle>;
}
