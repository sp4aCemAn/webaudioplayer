import type { WgpuWasmBindgen } from "./types";

// `wgpu_game.js` is a classic script that starts with `let wasm_bindgen;`.
// In a browser that creates a global lexical binding rather than a property on
// `window`, so client code has to reference the unqualified identifier.
declare global {
  var wasm_bindgen: WgpuWasmBindgen;
}

export {};
