import type { WgpuHandle, WgpuWasmBindgen } from "./types";

export type { WgpuHandle } from "./types";

// Keep this as a literal `process.env.NEXT_PUBLIC_...` access so Next.js can
// inline the value into the client bundle at build time. Strip trailing
// slashes so GitHub Pages base paths never produce `//wasm/...`.
const BASE_PATH = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").replace(/\/+$/, "");

export const WASM_SCRIPT_URL = `${BASE_PATH}/wasm/wgpu_game.js`;
export const WASM_BINARY_URL = `${BASE_PATH}/wasm/wgpu_game_bg.wasm`;

const SCRIPT_ATTRIBUTE = "data-wgpu-game-script";

// Module-scoped caches: shared by every component instance and by React
// StrictMode's mount -> cleanup -> mount cycle, so we only inject the script
// and instantiate the wasm module once.
let scriptPromise: Promise<void> | null = null;
let initPromise: Promise<WgpuWasmBindgen> | null = null;

/**
 * Load the classic wasm-bindgen JS glue as a `<script>` tag.
 *
 * The script defines a top-level lexical `wasm_bindgen` binding, which is why
 * it cannot be imported as an ES module. On failure the script is removed and
 * the cached promise cleared so a later attempt can retry.
 */
export function loadWasmScript(): Promise<void> {
  if (scriptPromise) {
    return scriptPromise;
  }

  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("The WebGPU module can only be loaded in a browser."),
    );
  }

  if (typeof wasm_bindgen !== "undefined") {
    scriptPromise = Promise.resolve();
    return scriptPromise;
  }

  scriptPromise = new Promise<void>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>(
      `script[${SCRIPT_ATTRIBUTE}]`,
    );
    const script = existing ?? document.createElement("script");
    let settled = false;

    const fail = (message: string) => {
      if (settled) {
        return;
      }
      settled = true;
      script.remove();
      scriptPromise = null;
      reject(new Error(message));
    };

    script.addEventListener(
      "load",
      () => {
        if (settled) {
          return;
        }
        if (typeof wasm_bindgen === "undefined") {
          fail(
            `Loaded ${WASM_SCRIPT_URL}, but the WebGPU module did not register itself.`,
          );
          return;
        }
        settled = true;
        resolve();
      },
      { once: true },
    );

    script.addEventListener(
      "error",
      () => {
        fail(`Failed to load the WebGPU module script from ${WASM_SCRIPT_URL}.`);
      },
      { once: true },
    );

    if (!existing) {
      script.src = WASM_SCRIPT_URL;
      script.async = true;
      script.setAttribute(SCRIPT_ATTRIBUTE, "true");
      document.head.appendChild(script);
    }
  });

  return scriptPromise;
}

/**
 * Load the script and instantiate the wasm module once. Failures reset the
 * cache so a retry can re-attempt both the script and wasm fetch.
 */
export function initWasm(): Promise<WgpuWasmBindgen> {
  if (initPromise) {
    return initPromise;
  }

  const attempt = (async () => {
    await loadWasmScript();
    if (typeof wasm_bindgen === "undefined") {
      throw new Error(
        `The WebGPU module script (${WASM_SCRIPT_URL}) did not define wasm_bindgen.`,
      );
    }
    await wasm_bindgen({ module_or_path: WASM_BINARY_URL });
    return wasm_bindgen;
  })();

  initPromise = attempt;
  // Clear the cache if this attempt fails so a retry can try again. The
  // rejection itself is still delivered to callers awaiting `attempt`.
  attempt.catch(() => {
    if (initPromise === attempt) {
      initPromise = null;
    }
  });

  return attempt;
}

/** Initialise wasm (if needed) and start rendering on `canvas`. */
export async function startWasm(canvas: HTMLCanvasElement): Promise<WgpuHandle> {
  const bindgen = await initWasm();
  return bindgen.start(canvas);
}

/** Stop the render loop and release the wasm handle. Never throws. */
export function releaseWgpuHandle(handle: WgpuHandle): void {
  try {
    handle.stop();
  } catch (error) {
    console.error("Failed to stop the wgpu render loop:", error);
  }
  try {
    handle.free();
  } catch (error) {
    console.error("Failed to free the wgpu handle:", error);
  }
}

/** Turn an unknown thrown value into a readable message for the UI. */
export function formatWgpuError(error: unknown): string {
  if (error instanceof Error) {
    const message = error.message.trim();
    if (message) {
      return message;
    }
    return error.name || "Unknown WebGPU error";
  }
  if (typeof error === "string" && error.trim()) {
    return error.trim();
  }
  return "Unknown WebGPU error";
}
