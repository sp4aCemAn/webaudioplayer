# wgpu-game

A minimal browser game scaffold: a Next.js 16 App Router shell (static export) hosting a canvas
that renders a rotating **Mandelbulb** fractal, raymarched with signed distance functions (SDFs), in
a Rust **wgpu** crate compiled to WebAssembly and drawn with WebGPU.

- `src/` — Next.js shell and canvas host UI
- `wasm/` — Rust crate using `wgpu` 27, built with `wasm-pack --target no-modules`; the scene lives
  in `wasm/src/shader.wgsl`
- `public/wasm/` — generated wasm artifacts (`wgpu_game.js`, `wgpu_game_bg.wasm`), gitignored

## Prerequisites

- **Browser:** a WebGPU-capable browser (recent Chrome/Edge/Chromium, or Safari/Firefox with
  WebGPU enabled). The Rust/WebGPU renderer only runs in a real browser with WebGPU.
- **Node.js:** >= 20.9 (Node 22 or 24 recommended) and npm.
- **Rust:** 1.90+ (wgpu 27 MSRV is 1.88) with the `wasm32-unknown-unknown` target, plus
  `wasm-pack` 0.15.2.
  ```bash
  rustup target add wasm32-unknown-unknown
  cargo install wasm-pack --locked   # or install the 0.15.2 release binary
  ```
- **Docker** with BuildKit and Docker Compose v2 (optional, for containerized dev/prod).

## Quickstart (local)

```bash
npm install
npm run build:wasm   # produces public/wasm/wgpu_game.js + wgpu_game_bg.wasm
npm run dev          # http://localhost:3000
```

`npm run build` produces a static export in `out/`.

## Tweaking the scene

The Mandelbulb is rendered by a single raymarching fragment shader in
`wasm/src/shader.wgsl`. The tunable constants at the top of that file control the
Mandelbulb (power and iteration count), the raymarcher (step limit), the camera and
rotation speed, and the palette. Edit them, rebuild the wasm (`npm run build:wasm`
or `make wasm`), and reload the page.

## Docker & Make targets

Run `make` (or `make help`) to list targets.

| Target | What it does |
| --- | --- |
| `make install` | `npm ci` locally |
| `make wasm` | Build the wasm bundle locally (`bash scripts/build-wasm.sh`) |
| `make dev` | Build wasm locally, then `npm run dev` |
| `make run` | Start the Compose dev stack (bind-mounts repo to `/app`, rebuilds wasm in-container, Next dev on port 3000) |
| `make down` | Stop the Compose dev stack and remove its volumes |
| `make lint` / `make typecheck` | Run ESLint / `tsc --noEmit` |
| `make check` | `npm run lint && npm run typecheck && npm run build` |
| `make build` | Build the production nginx image as `wgpu-game:latest` |
| `make serve` / `make prod` | Build and run the production image on port 8080 |
| `make clean` | Remove `out/`, `.next/`, `public/wasm/`, `wasm/target/` (keeps `node_modules`) |
| `make distclean` | `make clean` plus remove `node_modules` |

The Compose dev service uses target `dev` (Alpine with Node 22 + Rust 1.90 + wasm-pack) and keeps
`node_modules`, `.next`, `public/wasm`, `wasm/target` and cargo caches in anonymous volumes so
host artifacts never confuse the container.

### Production image

`Dockerfile` is multi-stage:

1. **`rust-wasm-toolchain` / `wasm`** — Rust 1.90 Alpine + wasm-pack 0.15.2 builds `public/wasm`.
2. **`deps`** — Node 24 Alpine installs dependencies from `package-lock.json` with BuildKit cache mounts.
3. **`builder`** — copies `node_modules`, source and the wasm output, runs `npm run build` → `out/`.
4. **`runner`** — `nginx:1.28.0-alpine3.21`, non-root `nginx` user, port 8080, custom `nginx.conf`
   serving the static export (application/wasm MIME type, gzip, immutable hashed `_next/static`
   assets, revalidated wasm/js, 404 page).
5. **`dev`** — Node + Rust/wasm-pack toolchain for `docker compose` development.

```bash
make build
make serve            # http://localhost:8080
# or directly:
docker build --target runner -t wgpu-game:latest .
docker run --rm -p 8080:8080 wgpu-game:latest
```

## Verification / gates

```bash
npm ci
npm run lint
npm run typecheck
npm run build:wasm
npm run build
docker compose config -q
```

**GPU behavior needs a real browser check.** CI, curl, and headless static checks can verify the
Next shell loads and that `public/wasm/wgpu_game.js` / `wgpu_game_bg.wasm` are served with the
right MIME types, but actually rendering the wgpu canvas requires opening the app in a
WebGPU-capable browser (and checking the browser console for adapter/device errors).

## CI / GitHub Pages

`.github/workflows/nextjs.yml` deploys the static export to GitHub Pages on pushes to `main`:
it sets up Node 22, Rust 1.90 with the `wasm32-unknown-unknown` target, and wasm-pack 0.15.2,
runs `npm run build:wasm` before `npm run build`, and uploads `./out`.

`next.config.ts` supports an optional `NEXT_PUBLIC_BASE_PATH` for project sites served under a
subpath. The workflow sets `base_path: ""` in `actions/configure-pages` because production is
served from the root of a custom domain; remove that override for a `/<repo>` project site so
configure-pages supplies the base path.

## Project layout

```
src/                  Next.js App Router source (canvas shell UI)
wasm/                 Rust wgpu crate (built with wasm-pack --target no-modules)
scripts/build-wasm.sh Builds wasm/ into public/wasm/
public/wasm/          Generated wasm artifacts (gitignored)
Dockerfile            wasm / deps / builder / runner / dev stages
nginx.conf            Unprivileged static server config for the production image
docker-compose.yaml   Dev service (port 3000)
Makefile              Local and Docker workflow shortcuts
.github/workflows/    GitHub Pages deploy workflow
```
