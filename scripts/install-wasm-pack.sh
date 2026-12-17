#!/usr/bin/env bash
# Install a checksum-verified wasm-pack release binary for Linux.
#
# Usage: scripts/install-wasm-pack.sh [version] [install-dir]
# Defaults: version=0.15.2, install-dir=$HOME/.cargo/bin
set -euo pipefail

VERSION="${1:-0.15.2}"
INSTALL_DIR="${2:-${HOME}/.cargo/bin}"

if [ "$(uname -s)" != "Linux" ]; then
  echo "error: this installer only supports Linux (got $(uname -s))." >&2
  echo "       Install wasm-pack with: cargo install wasm-pack --version ${VERSION} --locked" >&2
  exit 1
fi

case "$(uname -m)" in
  x86_64) ARCH="x86_64" ;;
  aarch64|arm64) ARCH="aarch64" ;;
  *)
    echo "error: unsupported architecture: $(uname -m)" >&2
    exit 1
    ;;
esac

# SHA-256 of the official GitHub release tarball for each supported target.
case "${VERSION}:${ARCH}" in
  0.15.2:x86_64)
    SHA256="2de6f571dc0dcaa5e141930310b2ac63be16d93712f74897c110399a16203adf"
    ;;
  0.15.2:aarch64)
    SHA256="67add01f837e0f1596606dd03aa7ff923dbc66abc2504ae2b480c31d6702307a"
    ;;
  *)
    echo "error: no pinned SHA-256 for wasm-pack ${VERSION} on ${ARCH}." >&2
    exit 1
    ;;
esac

ASSET="wasm-pack-v${VERSION}-${ARCH}-unknown-linux-musl.tar.gz"
URL="https://github.com/wasm-bindgen/wasm-pack/releases/download/v${VERSION}/${ASSET}"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "==> Downloading ${URL}"
curl -fsSL "${URL}" -o "${TMP_DIR}/${ASSET}"

if command -v sha256sum >/dev/null 2>&1; then
  printf '%s  %s\n' "${SHA256}" "${TMP_DIR}/${ASSET}" | sha256sum -c -
else
  printf '%s  %s\n' "${SHA256}" "${TMP_DIR}/${ASSET}" | shasum -a 256 -c -
fi

tar -xzf "${TMP_DIR}/${ASSET}" -C "${TMP_DIR}"
mkdir -p "${INSTALL_DIR}"
mv "${TMP_DIR}/wasm-pack-v${VERSION}-${ARCH}-unknown-linux-musl/wasm-pack" "${INSTALL_DIR}/wasm-pack"
"${INSTALL_DIR}/wasm-pack" --version
