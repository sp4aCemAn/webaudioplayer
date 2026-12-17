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
}

/** Shape of the global `wasm_bindgen` value defined by the classic script. */
export interface WgpuWasmBindgen {
  (moduleOrPath?: {
    module_or_path: WgpuInitInput | Promise<WgpuInitInput>;
  }): Promise<unknown>;
  /** Initialise WebGPU on `canvas` and start the render loop. */
  start(canvas: HTMLCanvasElement): Promise<WgpuHandle>;
}
