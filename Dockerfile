# syntax=docker/dockerfile:1.7

# ============================================
# Stage: rust-wasm-toolchain
# Shared Rust 1.90 + wasm-pack toolchain for the wasm and dev stages.
#
# wgpu 27 requires Rust >= 1.88, so Alpine's packaged rust (1.87) is too old.
# The official Rust image ships rustup; wasm-pack 0.15.2 is installed from its
# static musl release and selects the musl wasm-bindgen build on Linux for
# both x86_64 and aarch64 (0.13/0.14 picked glibc builds that fail on Alpine).
# ============================================
FROM docker.io/library/rust:1.90-alpine3.22@sha256:b4b54b176a74db7e5c68fdfe6029be39a02ccbcfe72b6e5a3e18e2c61b57ae26 AS rust-wasm-toolchain

ARG WASM_PACK_VERSION=0.15.2

COPY scripts/install-wasm-pack.sh /tmp/install-wasm-pack.sh

RUN apk add --no-cache bash curl ca-certificates musl-dev \
    && rustup target add wasm32-unknown-unknown \
    && bash /tmp/install-wasm-pack.sh "${WASM_PACK_VERSION}" /usr/local/bin \
    && rm -f /tmp/install-wasm-pack.sh

# ============================================
# Stage: wasm
# Compiles wasm/ into public/wasm using scripts/build-wasm.sh.
# ============================================
FROM rust-wasm-toolchain AS wasm

WORKDIR /app

COPY wasm/ ./wasm/
COPY scripts/build-wasm.sh ./scripts/build-wasm.sh

RUN --mount=type=cache,target=/usr/local/cargo/registry,sharing=locked \
    --mount=type=cache,target=/usr/local/cargo/git,sharing=locked \
    --mount=type=cache,target=/app/wasm/target,sharing=locked \
    mkdir -p public/wasm \
    && bash scripts/build-wasm.sh \
    && test -f public/wasm/wgpu_game.js \
    && test -f public/wasm/wgpu_game_bg.wasm

# ============================================
# Stage: deps
# Installs Node dependencies from the lockfile with a warm npm cache.
# ============================================
FROM docker.io/library/node:24-alpine3.22@sha256:191c9f0080fcbbc6547a85dc0ff7988072214a355aabdc1d2ec55a7dae5eea8a AS deps

WORKDIR /app

COPY package.json package-lock.json ./

RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    npm ci --no-audit --no-fund

# ============================================
# Stage: builder
# Builds the static Next.js export into out/.
# ============================================
FROM docker.io/library/node:24-alpine3.22@sha256:191c9f0080fcbbc6547a85dc0ff7988072214a355aabdc1d2ec55a7dae5eea8a AS builder

WORKDIR /app

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1

COPY --from=deps /app/node_modules ./node_modules
COPY . .
COPY --from=wasm /app/public/wasm ./public/wasm

RUN --mount=type=cache,target=/app/.next/cache,sharing=locked \
    npm run build \
    && test -f out/index.html

# ============================================
# Stage: runner
# Serves the static export with unprivileged nginx on port 8080.
# ============================================
FROM docker.io/library/nginx:1.28.0-alpine3.21@sha256:30f1c0d78e0ad60901648be663a710bdadf19e4c10ac6782c235200619158284 AS runner

COPY nginx.conf /etc/nginx/nginx.conf
COPY --from=builder --chown=nginx:nginx /app/out /usr/share/nginx/html

USER nginx

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
    CMD wget -q -O /dev/null http://127.0.0.1:8080/ || exit 1

CMD ["nginx", "-c", "/etc/nginx/nginx.conf", "-g", "daemon off;"]

# ============================================
# Stage: dev
# Node.js (Alpine 3.22 packages Node 22, satisfying Next 16's >= 20.9) plus
# the Rust/wasm-pack toolchain so compose can rebuild the wasm in-container.
# ============================================
FROM rust-wasm-toolchain AS dev

RUN apk add --no-cache nodejs npm \
    && node --version \
    && npm --version

WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1 \
    HOSTNAME=0.0.0.0

COPY package.json package-lock.json ./

RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    npm ci --no-audit --no-fund

EXPOSE 3000

CMD ["bash", "-c", "bash scripts/build-wasm.sh && npm run dev"]
