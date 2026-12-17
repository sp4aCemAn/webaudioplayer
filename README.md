# Web Audio Player

A local-only **audio player** with a Windows Media Player–inspired interface and
audio-reactive WebGPU visualizers, built as a Next.js 16 static-export shell hosting a Rust
**wgpu** crate compiled to WebAssembly.

check it out here: [github pages site](https://sp4aceman.github.io/webaudioplayer/)

- Drag & drop local audio files anywhere onto the window (or use **Add files**) to build a
  playlist. Files stay on the device — playlist entries use in-memory object URLs; nothing is
  uploaded or sent over the network.
- Classic WMP-style chrome: blue-steel title/toolbar, central "Now Playing" visualization,
  silver transport bar, and a playlist panel, with responsive desktop/mobile layout.
- Four WebGPU visualizers that react to the audio spectrum and beat: **Mandelbulb** (raymarched
  signed-distance-field fractal), **Warp Tunnel**, **Neon Plasma**, and **Julia** (audio-reactive
  Julia set fractal transposed from the `audiovisualizer` project).
- Playback uses a single native `HTMLAudioElement` routed through Web Audio
  (`AnalyserNode` before a `GainNode`) when available, falling back to element volume if Web Audio
  is unavailable.

## Project layout

```
src/
  app/                    Next.js App Router shell (static export)
  components/player/      WMP chrome: title bar, toolbar, visualizer panel, transport bar,
                          playlist, drag/drop overlay, toasts, icons, shortcuts
  components/WgpuCanvas.tsx  WebGPU canvas lifecycle + audio/mode bridge
  components/wgpu/        Visualizer status box + developer settings overlay components
  lib/audio/              Player engine, analysis, file intake, sequencing, formatting, tests
  lib/visualizer/modes.ts Visualizer mode ids/labels
  lib/wgpu/               Classic-script wasm loader, types, ambient bindings
wasm/                     Rust wgpu 27 crate (wasm-pack --target no-modules)
  src/lib.rs              wgpu render pipelines, 448-byte uniform packing, handle API
  src/common.wgsl         Shared uniforms, vertex shader, tonemap/backdrop/noise/palette
  src/mandelbulb.wgsl     Mandelbulb SDF raymarcher (mode 0)
  src/tunnel.wgsl         Warp Tunnel (mode 1)
  src/plasma.wgsl         Neon Plasma (mode 2)
  src/julia.wgsl          Julia set fractal (mode 3)
scripts/build-wasm.sh     Builds wasm/ into public/wasm/
public/wasm/              Generated wasm artifacts (gitignored)
docs/lms/audio-player.md  Architecture/implementation plan for the audio player (LMS)
docs/lms/julia-visualizer.md  Living spec for the Julia visualizer (mode 3)
docs/lms/warp-tunnel.md Living spec for the Warp Tunnel visualizer (mode 1)
docs/lms/visualizer-overlay-dev.md  Living spec for the status box + Ctrl+D developer settings
docs/lms/embed-github-pages.md      Living spec for GitHub Pages hosting + iframe embed compatibility
Dockerfile                wasm / deps / builder / runner / dev stages
nginx.conf                Unprivileged static server config for the production image
docker-compose.yaml       Dev service (host port 3001 → container 3000)
Makefile                  Local and Docker workflow shortcuts
.github/workflows/        GitHub Pages deploy workflow
```

## Prerequisites

- **Browser:** a WebGPU-capable browser (recent Chrome/Edge/Chromium, or Safari/Firefox with
  WebGPU enabled) for the visualizers. The player and audio still work without WebGPU (the canvas
  shows its error panel with retry). Audio playback also needs a user gesture (click a track or
  Play).
- **Node.js:** >= 20.9 (Node 22 or 24 recommended) and npm. Node 22.20+ can run the `.ts` unit
  tests natively (no test framework dependency).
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

Docker dev stack: `make run` (starts Next dev on **http://localhost:3001**; `--force-recreate`
after pulling changes). `make down` stops it and removes the project's volumes.

## Using the player

- **Add audio:** drag audio files anywhere onto the page, or click **Add files** (file picker,
  multi-select). Supported depending on browser: MP3, M4A, AAC, OGG/OGA, Opus, WAV, WebM, FLAC.
  Skipped/unsupported files and duplicates show a toast; the rest join the playlist.
- **Playback:** single-click a track or press Play; use the transport bar for previous, play/pause,
  stop, next, seek, volume, mute, shuffle and repeat (off → all → one). Unplayable tracks show an
  error toast and skip to the next playable track.
- **Visualizer modes:** switch with the toolbar buttons or `V`; tracks/playback are unaffected.
- **Preferences:** volume, mute, shuffle and repeat persist in `localStorage` (`player:prefs`).
- **Clear/remove:** the playlist header has Clear; each row reveals a remove button on hover/focus.
- **Load a song from a URL (`?src=`):** `?src=<https URL>` fetches one audio file and adds it to the
  playlist without autoplaying. The URL must be `https:`, have no credentials or explicit port, and
  point at `sp4aceman.com` or `sp4aceman.github.io` with a `.mp3`, `.m4a`, `.ogg`, `.wav` or `.flac`
  path. The response must be `audio/*` or `application/octet-stream`, must allow CORS (`fetch` is
  cross-origin, `credentials: 'omit'`, no redirects), and must be at most 50 MiB. Invalid or failed
  loads show a toast (`Couldn't load song: ...`) and leave the playlist unchanged. The allowlists
  live in `src/lib/audio/srcParam.ts`.
- **Visualizer status box:** the old blurred `WGPU <MODE> ● Ready` HUD pill is replaced by a small
  sharp-edged translucent box over the visualizer (no border radius, backdrop blur or shadow). When
  the WebGPU renderer is ready it shows only a tiny flat square status indicator (with screen-reader
  text "Visualizer ready"); while loading or unavailable it shows short text (`Loading…` /
  `Unavailable`) in the same box. The error panel with retry remains for WebGPU failures.
- **Developer settings (`Ctrl+D` / `Cmd+D`):** enabled by default in non-production builds
  (`NODE_ENV !== "production"`, i.e. dev server / Docker dev), or via `?dev=1` in the URL, or a
  persisted `localStorage` key `player:dev` = `"1"`. When enabled, a small sharp translucent
  camera-controller-style icon button sits bottom-right inside the visualizer; clicking it or
  pressing `Ctrl+D` toggles a small sharp-edged popover showing the current visualizer mode, canvas
  size / drawing-buffer pixels / DPR, WebGPU status, FPS estimate, and a persisted "Status box"
  show/hide toggle (plus a "Ctrl+D to toggle" hint). `Escape` closes the panel. Both the button and
  panel are hidden in compact/embed layouts (`max-width: 520px` or `max-height: 520px`). See
  [`docs/lms/visualizer-overlay-dev.md`](docs/lms/visualizer-overlay-dev.md).

### Keyboard shortcuts

Shortcuts are ignored while typing or while a button/link/slider has focus; inside the playlist,
arrow keys navigate the list while transport shortcuts still work. `Ctrl+D` (or `Cmd+D` on macOS)
is ignored while typing in an input/textarea/select/contenteditable, calls `preventDefault()` when
handled, enables developer settings if they are currently off (persisting `player:dev`), and
toggles the developer settings panel; `Escape` closes the panel.

| Key                                          | Action                                                                                  |
| -------------------------------------------- | --------------------------------------------------------------------------------------- |
| `Space`                                      | Play / pause                                                                            |
| `←` / `→`                                    | Seek −/+ 5 s (when not navigating the playlist)                                         |
| `↑` / `↓`                                    | Volume +/− 5%                                                                           |
| `M`                                          | Mute / unmute                                                                           |
| `N` / `P`                                    | Next / previous track                                                                   |
| `S`                                          | Toggle shuffle                                                                          |
| `R`                                          | Cycle repeat (off → all → one)                                                          |
| `V`                                          | Cycle visualizer mode                                                                   |
| `L`                                          | Focus the playlist                                                                      |
| `Ctrl+D` (`Cmd+D` on macOS)                  | Toggle developer settings panel (ignored while typing; hidden in compact/embed layouts) |
| `Escape`                                     | Close the developer settings panel                                                      |
| `↑` / `↓`, `Home` / `End`, `Enter`, `Delete` | Playlist navigation/play/remove when the playlist is focused                            |

## Tweaking the scene / visualizers

All shader code is in `wasm/src/*.wgsl`:

- `common.wgsl` — shared uniform layout, full-screen vertex shader, tone mapping, backdrop and
  noise/palette helpers.
- `mandelbulb.wgsl` — SDF distance estimator/raymarcher (`MANDELBULB_POWER`, `MAX_ITERATIONS`,
  `MAX_STEPS`, camera/rotation/palette constants at the top). Audio drives rotation boost, bass
  scale pulse, beat camera push-in, rim/glow/colour shifts.
- `tunnel.wgsl` — SDF raymarched warp tunnel: heat-map blobs dent the tube wall inward (never outward) and carry a few flowing contour curves, with a soft deep-navy/blue/cyan/magenta palette reacting to level/bass/mid/treble/beat and the angular spectrum. Dev sliders (6): Warp, Heat Scale, Speed, Curves, Size, Sharpness; see [`docs/lms/warp-tunnel.md`](docs/lms/warp-tunnel.md).
- `plasma.wgsl` — domain-warped fbm plasma driven by bass/level/mid/beat.
- `julia.wgsl` — escape-time Julia set fractal (mode 3, transposed from `audiovisualizer`) with
  tunables as constants at the top (max iterations, colour spread, orbit speed, bass zoom, radius
  scale). Audio drives zoom, orbit/parameter `c`, hue, palette spread and brightness; see
  [`docs/lms/julia-visualizer.md`](docs/lms/julia-visualizer.md).

Edit them, rebuild the wasm (`npm run build:wasm` or `make wasm`), and reload. In the Docker dev
stack, rebuild inside the container and reload:

```bash
docker compose exec dev bash scripts/build-wasm.sh
# or restart the container, which rebuilds wasm on start:
docker compose restart dev
```

## Docker & Make targets

Run `make` (or `make help`) to list targets.

| Target                                       | What it does                                                                                                     |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `make install`                               | `npm ci` locally                                                                                                 |
| `make wasm`                                  | Build the wasm bundle locally (`bash scripts/build-wasm.sh`)                                                     |
| `make dev`                                   | Build wasm locally, then `npm run dev` on port 3000                                                              |
| `make run`                                   | Start the Compose dev stack (bind-mounts repo to `/app`, rebuilds wasm in-container, Next dev on host port 3001) |
| `make down`                                  | Stop the Compose dev stack and remove its volumes                                                                |
| `make lint` / `make typecheck` / `make test` | Run ESLint / `tsc --noEmit` / Node unit tests                                                                    |
| `make check`                                 | `npm run check` (lint + typecheck + unit tests + production build)                                               |
| `make build`                                 | Build the production nginx image as `wgpu-game:latest`                                                           |
| `make serve` / `make prod`                   | Build and run the production image (`PORT=8080` by default; e.g. `make serve PORT=18080`)                        |
| `make clean`                                 | Remove `out/`, `.next/`, `public/wasm/`, `wasm/target/` (keeps `node_modules`)                                   |
| `make distclean`                             | `make clean` plus remove `node_modules`                                                                          |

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
make serve            # http://localhost:8080 (PORT=18080 if 8080 is taken)
# or directly:
docker build --target runner -t wgpu-game:latest .
docker run --rm -p 8080:8080 wgpu-game:latest
```

## Verification / gates

```bash
npm ci
npm run lint
npm run typecheck
npm test            # 27 Node tests for audio helpers/analysis/sequencing
npm run build:wasm
npm run build
docker compose config -q
```

`npm run check` runs lint, typecheck, unit tests and the production build together.

**Browser behavior needs a real check.** Unit tests cover the pure audio helpers; real audio
decoding/playback, Web Audio analysis, drag-and-drop, keyboard shortcuts, layout and WebGPU
visualizers must be exercised in a WebGPU-capable browser (see
`docs/lms/audio-player.md` for the acceptance checklist). The coordinator verified the full flow
in headless Chrome with WebGPU and generated WAV files.

## CI / GitHub Pages

`.github/workflows/nextjs.yml` builds the static export on pushes to `main` (and manual
`workflow_dispatch`) and deploys it to GitHub Pages. It sets up Node 22, Rust 1.90 with the
`wasm32-unknown-unknown` target, and wasm-pack 0.15.2, runs `npm run build:wasm` before
`npm run build`, and uploads `./out` with `actions/upload-pages-artifact@v5` /
`actions/deploy-pages@v5`.

Current deployment target (project-site repo `sp4aCemAn/webaudioplayer`):

- **URL:** `https://sp4aCemAn.github.io/webaudioplayer/` (no custom domain)
- **Base path:** `/webaudioplayer` (from `configure-pages`' `base_path` output)
- **Required repo setting:** **Settings → Pages → Build and deployment → Source: GitHub
  Actions**. The first workflow run failed at `Setup Pages` (`Get Pages site failed ... Not
Found`) because no Pages site existed for the repository. `GITHUB_TOKEN` cannot create a Pages
  site, so either enable the source manually once in Settings, or add a repository secret
  `PAGES_TOKEN` (PAT with `repo` or `pages: write`; GitHub App with `administration: write` +
  `pages: write`) so `configure-pages` (`enablement: true`) can enable it automatically.
- **Actions runtime:** all actions are current Node 24 majors (`checkout@v7`,
  `setup-node@v7`, `configure-pages@v6`, `cache@v6`, `upload-pages-artifact@v5`,
  `deploy-pages@v5`), avoiding the Node 20 deprecation warnings. `out/` is uploaded as-is;
  Actions artifact deployments are not Jekyll-processed, so no `.nojekyll` is needed.

### Base path (project site vs custom domain)

`actions/configure-pages@v6` derives its `base_path` **output** from the repository's Pages site
URL, and the workflow passes that to `NEXT_PUBLIC_BASE_PATH`. Both `next.config.ts` (Next
`basePath`) and `src/lib/wgpu/loader.ts` (client wasm loader) read that env var, so every asset URL
is prefixed consistently:

| Pages setup                                      | `configure-pages` `base_path`      | Public URL                          |
| ------------------------------------------------ | ---------------------------------- | ----------------------------------- |
| Project site (default, no custom domain)         | `/<repo>` (`/webaudioplayer` here) | `https://<owner>.github.io/<repo>/` |
| Custom domain configured in **Settings → Pages** | `""`                               | `https://<your-domain>/`            |

Notes:

- The workflow intentionally does not pass `with: base_path: ...` (not an input of
  `configure-pages`; `base_path` is an output) or `static_site_generator: next` (that generator
  only understands `next.config.js`/`.mjs` and would create a conflicting `next.config.js` beside
  this repo's `next.config.ts`).
- To move to a custom-domain root later, configure the custom domain in **Settings → Pages** (and
  DNS); `configure-pages` will then report an empty `base_path` and the same workflow builds a
  root-path site. No workflow edit is required.
- `origin` is `git@github:sp4aCemAn/webaudioplayer.git` (the app repo, separate from the personal
  site repo `site.git` at `sp4aceman.com`). Do not push this app's workflow to the site repo.

Local project-site smoke test (serve `out/` so `/webaudioplayer/...` maps to `out/`):

```bash
npm run build:wasm
NEXT_PUBLIC_BASE_PATH=/webaudioplayer npm run build
# serve ./out under the /webaudioplayer/ subpath and open http://127.0.0.1:<port>/webaudioplayer/
```

`next-env.d.ts` is generated/tracked as usual; do not commit `out/`, `.next/`, `public/wasm/`, or
`wasm/target/`.

### Embedding in another origin (for example the personal site `/coolstuff` page)

The static export is iframe-friendly; the personal site's current `GridEmbed` frame attributes
already work:

```html
<iframe
  src="https://<owner>.github.io/<repo>/"
  title="Media Player"
  style="border: 0; width: 100%; aspect-ratio: 16 / 9"
  loading="lazy"
  referrerpolicy="strict-origin-when-cross-origin"
  sandbox="allow-scripts allow-popups"
></iframe>
```

- The site's opaque-origin sandbox (`sandbox="allow-scripts allow-popups"`, no `allow-same-origin`,
  no `allow` attribute) was browser-verified in headless Chrome 158: Next chunks hydrate, wasm
  loads, WebGPU renders, the file picker/upload works, and audio plays after clicking a track.
- **GitHub Pages is required for the opaque sandbox to load wasm:** `wasm-bindgen` fetches
  `wgpu_game_bg.wasm` with `fetch()`, which from an opaque (`Origin: null`) origin needs CORS.
  GitHub Pages sends `Access-Control-Allow-Origin: *` on content responses, so it works there; a
  plain static host without CORS headers fails with a CORS error (`Unable to start WebGPU / Failed
to fetch`). The same applies to adding `X-Frame-Options`/`frame-ancestors` on a self-hosted
  reverse proxy — GitHub Pages currently sends neither.
- No `allow` attribute is required in tested Chrome (`allow="autoplay; webgpu"` is optional
  future-proofing). Do not add `allow-same-origin`: it weakens the site's sandbox isolation; the
  app catches the resulting `localStorage` `SecurityError` in opaque origins, so settings simply
  do not persist (dev settings stay hidden in production/compact embeds).
- To start with a bundled/default song in the embed, put the file on a CORS-enabled HTTPS host
  (the site repo's `public/music/` works) and add `?src=<percent-encoded https URL>` to the iframe's
  `src`; for example
  `https://sp4aceman.github.io/webaudioplayer/?src=https%3A%2F%2Fsp4aceman.com%2Fmusic%2F7-3.m4a`.
  The player validates the URL, fetches it and adds it to the playlist; playback still waits for a
  user click.
- The app switches to its compact layout at `max-width: 520px` or `max-height: 520px` (playlist
  becomes a drawer; works from 240×180). See
  [`docs/lms/embed-github-pages.md`](docs/lms/embed-github-pages.md) for the full test matrix and
  site-side follow-ups.

## Docs

- [`docs/lms/audio-player.md`](docs/lms/audio-player.md) — audio-player architecture and
  implementation plan (GLM-5.4 plan, implemented by DeepSeek V4.1 Flash 1214 workstreams).
- [`docs/lms/julia-visualizer.md`](docs/lms/julia-visualizer.md) — living spec for the transposed
  Julia visualizer (mode 3): math, audio-reactive dynamics, tunables and integration notes.
- [`docs/lms/visualizer-overlay-dev.md`](docs/lms/visualizer-overlay-dev.md) — living spec for the
  sharp translucent visualizer status box and `Ctrl+D` developer settings: states, gating,
  placement, responsive hiding, accessibility, persistence keys and verification checklist.
- [`docs/lms/embed-github-pages.md`](docs/lms/embed-github-pages.md) — living spec for GitHub Pages
  hosting (project site vs custom-domain base path) and iframe embed compatibility: required
  sandbox/`allow` attributes, CORS requirement for opaque origins, browser test matrix, site-side
  follow-ups, checklist and gates.
