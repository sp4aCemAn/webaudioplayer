#!/usr/bin/env bash
# Build the Rust/wgpu WebAssembly crate into public/wasm/.
#
# Emits a classic (no-modules) wasm-bindgen bundle suitable for loading via
# <script src="/wasm/wgpu_game.js"> and initialising with the wasm URL:
#   public/wasm/wgpu_game.js
#   public/wasm/wgpu_game_bg.wasm
#   public/wasm/wgpu_game.d.ts
#
# Works from any working directory; resolves the repo root from this script.
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd -- "${SCRIPT_DIR}/.." && pwd)"
CRATE_DIR="${REPO_ROOT}/wasm"
OUT_DIR="${REPO_ROOT}/public/wasm"
OUT_NAME="wgpu_game"
TARGET="wasm32-unknown-unknown"

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "error: '$1' is required to build the wasm crate but was not found on PATH." >&2
    echo "       $2" >&2
    exit 1
  fi
}

require_cmd wasm-pack "Install it with: cargo install wasm-pack --locked (or use the official installer)."
require_cmd cargo "Install Rust from https://rustup.rs and add the wasm32-unknown-unknown target."

if command -v rustup >/dev/null 2>&1; then
  if ! rustup target list --installed 2>/dev/null | grep -qx "${TARGET}"; then
    echo "error: Rust target '${TARGET}' is not installed." >&2
    echo "       Install it with: rustup target add ${TARGET}" >&2
    exit 1
  fi
fi

if [ ! -f "${CRATE_DIR}/Cargo.toml" ]; then
  echo "error: expected crate manifest at ${CRATE_DIR}/Cargo.toml" >&2
  exit 1
fi

echo "==> Building ${OUT_NAME} (${TARGET}, release, no-modules) -> ${OUT_DIR}"
rm -rf "${OUT_DIR}"
mkdir -p "${OUT_DIR}"

cd "${CRATE_DIR}"
wasm-pack build \
  --release \
  --target no-modules \
  --out-dir "${OUT_DIR}" \
  --out-name "${OUT_NAME}" \
  --no-pack

echo "==> Build complete:"
ls -lh "${OUT_DIR}"
