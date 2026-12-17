# Project Review — security, architecture, maintainability, DRY

Date: 2026-12-17
Scope: 85 tracked files (~70 reviewable text files). Binary assets (`src/app/*.png`, `favicon.ico`), lockfiles (`package-lock.json`, `wasm/Cargo.lock`) and `next-env.d.ts` are excluded from scoring (generated/lock content).
Method: 7 parallel read-only review agents, grouped by area. Each file scored 1–10 (10 best) on Security, Architecture, Maintainability, DRY; Overall = rounded average. Tests scored separately where relevant.

## Overall scorecard (by area)

| Area                                        | Files | Mean Overall | Weakest dimension                                                            |
| ------------------------------------------- | ----- | ------------ | ---------------------------------------------------------------------------- |
| Audio library (`src/lib/audio`)             | 14    | 8.3          | Tests (stateful modules untested)                                            |
| Player components (`src/components/player`) | 25    | 8.5          | DRY (CSS/constants duplication)                                              |
| WebGPU / visualizer                         | 10    | 8.6          | DRY (param/default triplication)                                             |
| WASM (Rust + WGSL)                          | 7     | 8.0          | DRY / Maintainability (lib.rs, tunnel.wgsl)                                  |
| App + tooling config                        | 8     | 7.4          | Security (no headers possible in static export), DRY (globals.css)           |
| Infra / CI                                  | 8     | 7.4          | Security (unpinned Actions, unverified wasm-pack download, no nginx headers) |
| Docs                                        | 6     | 7.7          | Maintainability (stale claims, 320 vs 448 uniform)                           |

## Per-file scores

### `src/lib/audio/`

| File              | Sec | Arch | Maint | DRY | Tests | Overall |
| ----------------- | --- | ---- | ----- | --- | ----- | ------- |
| engine.ts         | 8   | 5    | 6     | 5   | 2     | 5       |
| metadata.ts       | 10  | 8    | 8     | 7   | 10    | 9       |
| analysis.ts       | 9   | 9    | 8     | 8   | 10    | 9       |
| analysis.test.ts  | 9   | 9    | 9     | 9   | 10    | 9       |
| metadata.test.ts  | 9   | 9    | 9     | 9   | 10    | 9       |
| types.ts          | 9   | 10   | 9     | 9   | 2     | 8       |
| sequencer.ts      | 9   | 9    | 9     | 8   | 10    | 9       |
| sequencer.test.ts | 9   | 9    | 9     | 9   | 9     | 9       |
| files.ts          | 9   | 9    | 9     | 8   | 10    | 9       |
| files.test.ts     | 9   | 9    | 9     | 9   | 9     | 9       |
| format.ts         | 9   | 9    | 9     | 9   | 10    | 9       |
| format.test.ts    | 9   | 9    | 9     | 9   | 9     | 9       |
| probe.ts          | 9   | 8    | 8     | 9   | 2     | 7       |
| usePlayer.ts      | 9   | 9    | 10    | 10  | 2     | 8       |

Key findings:

- `engine.ts` (1227 lines) is a god class: playback, Web Audio graph, prefs persistence, shuffle state, error routing, analysis loop. Zero tests on the riskiest logic (shuffle bag, error auto-skip, repeat-one, history). `try { currentTime = 0 } catch {}` copy-pasted 5x; `typeof window` guard ~20x; `findNextPlayable` overlaps pure `pickNext`.
- `engine.ts` stores the live `tracks` array in snapshots despite `readonly Track[]` contract (`types.ts`).
- `SPECTRUM_BIN_COUNT` (types.ts:3) and `SPECTRUM_BINS` (analysis.ts:5) are two sources of truth for 64.
- `probe.ts` has no timeout: a stalled audio element can starve the 2-slot queue forever. Concurrency `2` is magic; no tests.
- `metadata.ts` parsing is well guarded (bounds, loop caps, head/tail-only reads); minor DRY (`bytesMatch`/`bytesEqual`, `ascii`/`decodeLatin1`, WAV chunk walk x2), 149-entry `ID3V1_GENRES` table inline.
- `analysis.ts`: zero per-frame allocations, good; magic tuning constants left unnamed; `AnalysisState` mirrors its `frame` fields (drift hazard).

### `src/components/player/`

| File                       | Sec | Arch | Maint | DRY | Overall |
| -------------------------- | --- | ---- | ----- | --- | ------- |
| AddFilesButton.tsx / .css  | 9   | 9    | 9     | 8.5 | 9       |
| DropOverlay.tsx / .css     | 9   | 8.5  | 9     | 8.5 | 9       |
| PlayerShell.tsx            | 9   | 8    | 8     | 8   | 8       |
| PlaylistPanel.tsx / .css   | 9   | 8    | 7.5   | 7   | 8       |
| TitleBar.tsx / .css        | 9   | 8.5  | 8.5   | 8   | 8       |
| Toasts.tsx / .css          | 9   | 9    | 9     | 8.5 | 9       |
| toastStore.ts              | 9   | 9    | 9     | 9   | 9       |
| Toolbar.tsx / .css         | 9   | 8    | 7.5   | 7.5 | 8       |
| TrackMetaPanel.tsx / .css  | 9   | 8    | 8.5   | 8.5 | 8       |
| TransportBar.tsx / .css    | 9   | 7.5  | 6.5   | 6.5 | 7       |
| VisualizerPanel.tsx / .css | 9   | 9    | 9     | 8   | 9       |
| addFiles.ts                | 9   | 9    | 9     | 9   | 9       |
| icons.tsx                  | 9   | 9    | 9     | 9   | 9       |
| time.ts                    | 9   | 9    | 9     | 9   | 9       |
| useDragAndDrop.ts          | 9   | 9    | 9     | 9   | 9       |
| useKeyboardShortcuts.ts    | 9   | 8    | 8     | 7   | 8       |

Key findings:

- No XSS surface: no `dangerouslySetInnerHTML`, all user metadata via React text nodes; drag-drop never uploads.
- Raised-button styling implemented 4x (TitleBar, PlaylistPanel, Toolbar, TransportBar); `#5b78a8→#31496f` gradient duplicated verbatim; ~40 hardcoded hex/rgba despite tokens in `globals.css`.
- `Toolbar.css`: internally redundant media blocks (520px block subsumed by combined 520/height block; 300px block duplicated). `TransportBar.css`: 4 overlapping breakpoint blocks.
- `formatDuration` (PlaylistPanel) near-duplicates `formatClock` (time.ts); `SEEK_STEP_SECONDS`/`VOLUME_STEP`/`clamp` duplicated between `TransportBar.tsx` and `useKeyboardShortcuts.ts`.
- Empty-state copy ("Drop audio files anywhere" + hint) lives in 3 files; `.sr-only` pattern re-implemented in 3 CSS files.
- `TrackMetaPanel.css` styles the parent `.player` grid (specificity hack).
- TransportBar mixes reactive snapshot with imperative `engine.snapshot.*` reads; two hand-rolled slider drag implementations (~80 lines) could be a `useSliderDrag` hook.
- Keyboard handling split across 3 independent listeners (useKeyboardShortcuts, PlayerShell Escape, component-local); implicit exclusion matrix.
- PlaylistPanel dead `listRef`; `optionId()` helper bypassed at L168.

### `src/components/WgpuCanvas.tsx`, `src/components/wgpu/`, `src/lib/wgpu/`, `src/lib/visualizer/`

| File                 | Sec | Arch | Maint | DRY | Overall |
| -------------------- | --- | ---- | ----- | --- | ------- |
| WgpuCanvas.tsx       | 9   | 9    | 8     | 7   | 8       |
| DevSettings.tsx      | 9   | 8    | 8     | 8   | 8       |
| DevSettings.css      | 10  | 8    | 6     | 5   | 7       |
| StatusBox.tsx        | 10  | 9    | 9     | 7   | 9       |
| useDevSettings.ts    | 8   | 8    | 8     | 7   | 8       |
| loader.ts            | 9   | 9    | 9     | 9   | 9       |
| types.ts             | 10  | 8    | 9     | 9   | 9       |
| wasm-bindgen.d.ts    | 10  | 9    | 9     | 10  | 10      |
| visualizer/modes.ts  | 10  | 9    | 9     | 8   | 9       |
| visualizer/params.ts | 10  | 8    | 8     | 7   | 8       |

Key findings:

- Async init/StrictMode/retry races handled with care; no untrusted-input surface.
- `loader.ts` has no timeout on script/wasm init; a failed load that already defined the sticky `wasm_bindgen` global short-circuits retry consistency.
- `DevSettings.css` repeats rgba literals and `border-radius: 0` ~12x; two overlapping media blocks.
- `useDevSettings.ts` `setTimeout(…, 0)` hydration hack; enable/open/persist sequence duplicated; Escape lives in `DevSettings.tsx` without `defaultPrevented` checks.
- `?dev=1` enables the dev panel in production too (intentional, undocumented gate).
- Defaults/min/max for dev params duplicated across TS `params.ts`, Rust `DEV_DEFAULTS`, and WGSL comments; no validation `min ≤ default ≤ max`.
- Mode ids re-enumerated in `ARIA_LABELS` (WgpuCanvas) and `params.ts`.

### `wasm/`

| File                     | Sec | Arch | Maint | DRY | Overall |
| ------------------------ | --- | ---- | ----- | --- | ------- |
| wasm/src/lib.rs          | 8   | 8    | 7     | 6   | 7       |
| wasm/Cargo.toml          | 7   | 8    | 8     | 8   | 8       |
| wasm/src/common.wgsl     | 9   | 9    | 9     | 9   | 9       |
| wasm/src/mandelbulb.wgsl | 8   | 8    | 8     | 7   | 8       |
| wasm/src/tunnel.wgsl     | 8   | 8    | 6     | 7   | 7       |
| wasm/src/plasma.wgsl     | 9   | 9    | 8     | 8   | 9       |
| wasm/src/julia.wgsl      | 8   | 8    | 8     | 7   | 8       |

Key findings:

- Uniform layout verified byte-for-byte across Rust, WGSL, TS — but sync is comment-only, no shared constant/test; manual offsets 320/384 duplicated in `lib.rs` (L356–361, L620–625).
- Duplicated DPR/size computation in `lib.rs` L500–517 vs L267–303. Dead uniform fields `params.x`, `misc.z/.w`. `elapsed` f64→f32 loses precision after hours.
- `tunnel.wgsl` `fs_tunnel` ~195 lines; six near-identical heat-lobe lines; `JULIA_TAU`/`TUNNEL_TAU` duplicate a `TAU` that belongs in `common.wgsl`.
- Boilerplate repeated in all 4 mode shaders: `aspect` clamp, audio clamp block, finishing pass.
- `Cargo.toml`: exact pins without rationale, mixed pin styles, no `[dev-dependencies]`/unit tests; `panic = "abort"` + opt-level "s" + LTO good.
- `mandelbulb.wgsl` NaN check misses `+inf` (benign — degrades to miss).

### App + tooling config

| File                | Sec | Arch | Maint | DRY | Overall |
| ------------------- | --- | ---- | ----- | --- | ------- |
| src/app/layout.tsx  | 7   | 8    | 7     | 8   | 8       |
| src/app/page.tsx    | 8   | 8    | 9     | 9   | 8       |
| src/app/globals.css | 7   | 7    | 6     | 5   | 6       |
| next.config.ts      | 4   | 7    | 7     | 8   | 7       |
| eslint.config.mjs   | 7   | 8    | 8     | 8   | 8       |
| tsconfig.json       | 7   | 7    | 7     | 8   | 7       |
| package.json        | 6   | 7    | 7     | 7   | 7       |
| next-env.d.ts       | 8   | 9    | 9     | 10  | 9       |

Key findings:

- `output: "export"` means no security headers via Next — must come from host (`nginx.conf` currently has none).
- `globals.css`: `.error-panel__retry` duplicates ~90% of `.wmp-btn`; 5 fragmented media blocks; token architecture otherwise good.
- `tsconfig`: `strict: true`, but no `noUncheckedIndexedAccess` (valuable here).
- `package.json`: `next` exact-pinned 16.4.5 vs `eslint-config-next ^16.4.6` drift; `next start` dead under static export.
- `AGENTS.md` is committed generated Next.js content — intentional (`2cf3113`), no project-specific instructions.

### Infra / CI

| File                         | Sec | Arch | Maint | DRY | Overall |
| ---------------------------- | --- | ---- | ----- | --- | ------- |
| Dockerfile                   | 8   | 9    | 8     | 7   | 8       |
| docker-compose.yaml          | 6   | 8    | 8     | 6   | 7       |
| nginx.conf                   | 6   | 8    | 8     | 9   | 8       |
| Makefile                     | 8   | 8    | 8     | 7   | 8       |
| scripts/build-wasm.sh        | 9   | 9    | 9     | 8   | 9       |
| .github/workflows/nextjs.yml | 5   | 7    | 7     | 6   | 6       |
| .dockerignore                | 8   | 9    | 9     | 8   | 9       |
| .gitignore                   | 7   | 6    | 4     | 4   | 5       |

Key findings:

- `nginx.conf`: no CSP, X-Content-Type-Options, X-Frame-Options/frame-ancestors, Referrer-Policy, Permissions-Policy; no TLS/HSTS block (defensible if terminated upstream, undocumented); no IPv6 listen.
- CI: all 8 Actions pinned by mutable tag (not SHA); build job inherits `pages: write` + `id-token: write` unnecessarily; no `timeout-minutes`.
- wasm-pack downloaded via `curl | tar` with no checksum verification (Dockerfile + CI), version 0.15.2 hard-coded in 2+ places.
- Base images tag-pinned, not digest-pinned; Node 22 (CI, dev stage) vs Node 24 (Docker production) divergence.
- Compose: bind-mounts whole repo into a root container; `command` duplicates Dockerfile CMD; port 3001 vs Makefile 8080.
- `.gitignore`: `*.spec` ignores all spec files; dead Python template block; duplicated rules.

### Docs

| File                               | Sec | Arch | Maint | DRY | Overall |
| ---------------------------------- | --- | ---- | ----- | --- | ------- |
| README.md                          | 9   | 9    | 7     | 6   | 8       |
| docs/lms/audio-player.md           | 8   | 9    | 6     | 6   | 7       |
| docs/lms/embed-github-pages.md     | 10  | 9    | 8     | 6   | 8       |
| docs/lms/julia-visualizer.md       | 9   | 8    | 6     | 6   | 7       |
| docs/lms/visualizer-overlay-dev.md | 8   | 8    | 7     | 7   | 8       |
| docs/lms/warp-tunnel.md            | 8   | 9    | 9     | 8   | 9       |

Key findings:

- README says 27 tests; actual 43. README lists only tunnel dev sliders; all 4 modes have sliders.
- `audio-player.md` §1.4 says 3 modes; code has 4 (Julia). §3.1/§3.4 omit `metadata.ts`/`metadata.test.ts`; doc still says "no ID3".
- `julia-visualizer.md` body contradicts its header: body says 320-byte uniform (now 448) and "no settings panel" (now has 4 dev sliders).
- `visualizer-overlay-dev.md`: TODO "reconcile exact key name" already resolved (`player:dev:status-box`).
- README and `embed-github-pages.md` duplicate the entire Pages/iframe narrative.
- Doc security guidance (sandbox/CORS) is accurate and careful; no secrets committed.

## Priority fixes

1. Add security headers to `nginx.conf` (CSP with `wasm-unsafe-eval`, nosniff, frame-ancestors, Referrer-Policy, Permissions-Policy).
2. SHA-pin GitHub Actions; scope `build` job permissions to `contents: read`; add timeouts.
3. Verify wasm-pack downloads (sha256) via one shared install script; digest-pin base images; align Node version across CI/Docker.
4. Remove `*.spec` and the Python block from `.gitignore`.
5. Extract `engine.ts` collaborators (`AnalyserGraph`, `PrefsStore`, `ShuffleState`) and add tests for shuffle/error-skip; add a timeout to `probe.ts`.
6. Unify `SPECTRUM_BIN_COUNT`; dedupe `formatDuration`/`formatClock`, `SEEK_STEP_SECONDS`/`VOLUME_STEP`/`clamp`; consolidate duplicated button CSS into tokens/shared class.
7. Enforce the uniform/param ABI (offsets, defaults) with a shared check/test; move duplicated WGSL helpers (`aspect`, audio clamp, finishing pass, `TAU`) into `common.wgsl`; split `fs_tunnel`.
8. Update docs for 448-byte uniform, 4 modes, metadata.ts, 43 tests, dev sliders, `player:dev:status-box`.
9. `tsconfig`: add `noUncheckedIndexedAccess`; align `eslint-config-next` with `next` version; drop dead `next start`.
