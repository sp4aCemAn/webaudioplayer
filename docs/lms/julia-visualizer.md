# Julia visualizer (mode 3) — living spec

| Field | Value |
|---|---|
| Status | Implemented — mode 3 in `wasm/src/julia.wgsl` / `src/lib/visualizer/modes.ts`; palette brightened vs source (see §2.3/§5.3); visual parity is a manual browser check |
| Source effect | `~/vsc/audiovisualizer` (`audiovis/fractal_gpu.py`, `audiovis/fractal.py`, `audiovis/app.py`, `fractal_settings.json`) |
| Player architecture | [`audio-player.md`](audio-player.md) (see §4.8 post-plan update) |
| Date | 2026-12-16 |

This is the living spec for the transposed Julia visualizer. The original
plan in [`audio-player.md`](audio-player.md) stays as the historical record
for modes 0–2; this document describes mode 3.

## 1. Overview

Visualizer mode **3 "Julia"** is an audio-reactive escape-time Julia set
fractal transposed from the local `audiovisualizer` Python project:

- Source GPU renderer: `audiovis/fractal_gpu.py` — a WGSL compute pass that
  iterates the Julia set, smooth-colours escaped pixels, and writes an RGBA
  storage buffer that is read back and blitted via pygame.
- Source dynamics/driver: `audiovis/fractal.py` (`FractalScene`) and
  `audiovis/app.py` (hue drift and smoothing) — zoom, orbit, Julia parameter
  `c`, palette hue/spread and brightness respond to audio features.
- Source defaults: `fractal_settings.json`.

In our player it is a fragment shader (`fs_julia`) rendered on the shared
full-screen triangle into the existing WebGPU swapchain, using the shared
320-byte uniform buffer at the time of transposition (now 448 bytes after the
Warp Tunnel Size/Sharpness extension; see [`warp-tunnel.md`](warp-tunnel.md)). Source settings become shader constants at the top
of `wasm/src/julia.wgsl`; there is no settings panel or CPU auto-quality
scaling.

## 2. Math

### 2.1 Escape-time iteration

For each pixel, map the screen position into the complex plane with the
current grid (`grid.x = 1.15 * aspect * scale`, `grid.y = 1.15 * scale`) and
iterate the Julia recurrence:

```
z0 = (fx * grid.x, fy * grid.y)        // fx, fy in [-1, 1] across the canvas
z_{n+1} = z_n^2 + c                    // real: x^2 - y^2 + cx, imag: 2*x*y + cy
```

- Escape radius² is **16** (radius 4). An iteration counts as escaped at the
  first `i` in `1..max_iter` where `|z|² > 16`; `esc = i`, `mag = |z|²`.
- `max_iter = 96`. Pixels that never escape are the interior (dark fill).

### 2.2 Smooth colouring

Escaped pixels get a continuous normalised value `t` from the escape
iteration using the standard log-smoothing correction:

```
lz = max(0.5 * log(mag), 0.0001)
nu = esc + 1 - log2(max(lz, 1.0001))
t  = sqrt(clamp(nu / max_iter, 0, 1))
```

(The source CPU path uses a quantised 256-entry palette; the GPU WGSL path
computes `hsv2rgb` directly per pixel. The transposition follows the GPU
path.)

### 2.3 Palette

Escaped pixels use HSV with fixed saturation `s = 0.72`:

```
base_hue    = hue / 360               // hue in degrees (wrapped)
hh          = fract(base_hue + t * spread)
value_curve = clamp(0.74 + t * 0.26, 0, 1)       // source: 0.55 + t * 0.45
vv          = 1 - (1 - value_curve) ^ brightness // soft shoulder, never clips flat
rgb         = hsv2rgb(hh, 0.72, vv)
```

The source multiplied the value curve directly by `brightness` and clamped,
which left early-escape background pixels at `0.55 * 0.82 ≈ 0.45` display
sRGB (a dark olive/brown) and clipped the upper gradient at loud peaks. Player
brightening: higher value floor/span (`0.74 + 0.26 * t`), higher base
brightness, extra `level`/`bass` contributions, and the shoulder `1 - (1 - v)^k`
which lifts toward 1 asymptotically (at `k = 1` it is the identity, at
`k > 1` it brightens the floor e.g. `0.74 → 0.75` at idle `k = 1.02`,
`0.74 → 0.88` at max `k = 1.60`) while preserving the `t` gradient and
avoiding hard clipping.

Interior pixels use a dark fill: HSV at `hue + 198°` (in degrees), `s = 0.85`,
`v = 0.07` (source `0.05`; slightly lifted so contrast holds against the
brighter palette while staying dark).

## 3. Audio-reactive dynamics

All audio inputs (`level`, `bass`, `mid`, `treble`, `beat`) are the smoothed
0..1 values from the audio engine. The source calls its beat envelope
`impact`; in our uniform it is the engine's `beat` (`u.params.y`, passed via
`set_audio(..., beat)`).

### 3.1 Zoom and grid

```
zoom  = 0.62 * (1 + bass * bass_zoom + beat * bass_zoom * 0.7)   // bass_zoom = 0.8
scale = 0.62 / max(0.2, zoom)
grid  = (1.15 * aspect * scale, 1.15 * scale)
```

The shader applies the zoom target directly to the engine's already-smoothed
`bass` and `beat` values (no extra per-frame `dt * 7` zoom lag). The source
smoothed this target frame-to-frame with
`zoom += (target_zoom - zoom) * min(1, dt * 7.0)`.

### 3.2 Orbit and Julia parameter `c`

```
orbit_phase = time * 0.02 * orbit_speed + misc.y * 0.09 * orbit_speed
cycle       = 2π * (hue_deg / 360) + orbit_phase
swing       = 0.3 + (0.02 + cos(cycle) * 0.06)      // ~0.26..0.38
angle       = 2π * swing
radius      = 0.7885 * radius_scale * (0.80 + level * 0.35)
c           = (radius * cos(angle), radius * sin(angle))
```

`orbit_phase` preserves the source's exact phase integral without persistent
GPU storage: `u.time` supplies `∫ 0.02 dt` and the shared uniform's
`u.misc.y = ∫ mid dt` supplies the audio-driven term. Rust (`wasm/src/lib.rs`)
packs `mid_rot` at offset 52 of `misc` each frame (`mid_rot += dt * mid`)
without changing the 320-byte uniform layout; the existing `misc.x = ∫ level dt`
stays for Mandelbulb. The base term keeps the set drifting slowly while idle.

### 3.3 Hue, spread and brightness

```
hue_deg    = 240 + time * 1.5 + bass * 140 - treble * 80   // degrees
base_hue   = fract(hue_deg / 360)
spread     = color_spread + treble * 0.15
brightness = min(1.60,
    1.02 + beat * 0.30 + treble * 0.10 + level * 0.12 + bass * 0.06)
```

The shader computes `hue_deg` directly from `time` and the engine-smoothed
`bass`/`treble` values (no extra `dt * 6` hue-lag accumulator). The source
smoothed its hue toward the same target with factor `min(1, dt * 6)`. The
wrapped `base_hue` feeds both the palette and the orbit `cycle` term; the
interior hue uses `(hue_deg + 198°) mod 360`. `spread` is the palette hue
sweep across `t`; `brightness` is the exponent of the escaped-pixel value
shoulder `1 - (1 - value_curve)^brightness` (§2.3). Source values were
`min(1.15, 0.82 + beat * 0.28 + treble * 0.12)`; the player adds base
brightness, a higher cap, and `level`/`bass` terms so quiet music stays vivid
and beats still pop.

## 4. Tunables and defaults

Defaults match the source `fractal_settings.json`:

| Tunable | Source key | Default | Role |
|---|---|---:|---|
| Max iterations | `max_iter` | 96 | Escape-time loop cap; also divides `nu` for `t` |
| Colour spread | `color_spread` | 0.6 | Base palette hue sweep; treble adds `+0.15 * treble` |
| Orbit speed | `orbit_speed` | 3.0 | Multiplier on `(0.02 + mid * 0.09)` angular phase speed |
| Bass zoom | `bass_zoom` | 0.8 | Strength of bass/beat zoom kick (`1 + bass*k + beat*k*0.7`) |
| Radius scale | `radius_scale` | 1.1 | Multiplier on Julia parameter orbit radius (`0.7885 * radius_scale`) |

Source-only settings not ported:

| Source key | Default | Why not ported |
|---|---:|---|
| `quality` | 0.7 | Source CPU/upscale render scale; our shader renders at native canvas resolution (DPR clamped by the host) |
| `auto_quality` | false | Source CPU performance tuner; no CPU quality loop in the wgpu player |

In `wasm/src/julia.wgsl` these live as `JULIA_*` shader constants at the top
of the file (e.g. `JULIA_MAX_ITER`, `JULIA_COLOR_SPREAD`, `JULIA_ORBIT_SPEED`,
`JULIA_BASS_ZOOM`, `JULIA_RADIUS_SCALE`), so users can edit constants and
rebuild the wasm. Audio-driven values (`c`, `grid`, `hue_deg`, `spread`,
`brightness`) are derived in-shader from the shared uniform.

Player brightness tunables (deviations from the source, all `JULIA_*`
constants in `wasm/src/julia.wgsl`):

| Constant | Default | Source | Role |
|---|---:|---:|---|
| `JULIA_VALUE_BASE` | 0.74 | 0.55 | Escaped palette value floor before shoulder lift |
| `JULIA_VALUE_SPAN` | 0.26 | 0.45 | Value rise across `t` (tops out at 1.0) |
| `JULIA_BRIGHTNESS_BASE` | 1.02 | 0.82 | Base shoulder exponent |
| `JULIA_BRIGHTNESS_BEAT` | 0.30 | 0.28 | Beat contribution |
| `JULIA_BRIGHTNESS_TREBLE` | 0.10 | 0.12 | Treble contribution |
| `JULIA_BRIGHTNESS_LEVEL` | 0.12 | — | Overall level contribution |
| `JULIA_BRIGHTNESS_BASS` | 0.06 | — | Bass contribution |
| `JULIA_BRIGHTNESS_MAX` | 1.60 | 1.15 | Upper bound on shoulder exponent |
| `JULIA_INTERIOR_V` | 0.07 | 0.05 | Dark interior value (kept dark for contrast) |

## 5. Integration in the wgpu player

### 5.1 Shader and pipeline

- `wasm/src/julia.wgsl` defines `fs_julia`; it is concatenated after
  `common.wgsl` in `SHADER_SRC` and appended to `MODE_ENTRY_POINTS` as mode
  index **3**.
- It renders on the shared full-screen triangle (`vs_main`) into the existing
  render pass, replacing the source's compute pass + storage buffer + readback
  + pygame blit.
- No storage buffers are used (device limits remain
  `downlevel_webgl2_defaults`).
- Modes 0–2 (`fs_mandelbulb`, `fs_tunnel`, `fs_plasma`) are unchanged.

### 5.2 Shared uniform instead of `Params`

The source passes a 64-byte `Params` uniform (`res`, `max_iter`, `c`, `grid`,
`hue`, `interior`) and a storage output buffer. Our fragment shader instead
reads the existing 320-byte uniform:

- `u.resolution` — canvas pixels for aspect ratio and pixel mapping.
- `u.time` — hue drift (`* 1.5°/s`) and orbit base phase (`* 0.02 * orbit_speed`).
- `u.audio` — `level`, `bass`, `mid`, `treble` (already engine-smoothed).
- `u.params` — `mode`, `beat` (source `impact`), `playing`, `mode_fade`.
- `u.misc` — `x = ∫level dt` (Mandelbulb) and `y = ∫mid dt` (Julia orbit
  accumulator, packed as `mid_rot` at offset 52 by `wasm/src/lib.rs`; the
  uniform stays 320 bytes).

Inputs that were uniform fields in the source (`max_iter`, `c`, `grid`,
`hue`, `color_spread`, `interior`) are computed in-shader from constants +
audio/uniform values.

### 5.3 Differences from the source

| Source (`audiovisualizer`) | Player (`typescript1`) |
|---|---|
| WGSL compute shader + RGBA storage buffer + `read_buffer` readback | Fragment shader `fs_julia` on full-screen triangle writing to the swapchain |
| 64-byte `Params` uniform + storage binding | Shared 320-byte uniform, single binding, no storage |
| CPU path with auto-quality, 180° symmetry, temporal reuse, quantised palette | GPU fragment loop only, native resolution, exact HSV palette |
| Settings panel (`fractal_settings.json`) | Constants at top of `wasm/src/julia.wgsl`; rebuild wasm to change |
| Beat envelope named `impact` | Engine `beat` (`u.params.y`) |
| Writes 8-bit display-referred sRGB-like palette values to an RGBA buffer, blitted directly | sRGB target: exact piecewise sRGB→linear decode of the HSV palette/interior, then mode fade only (`* smoothstep(0, 1, u.params.w)`); **no tonemap or vignette**, then the target re-encodes to sRGB |
| Source smooths `zoom` (`dt * 7`) and `hue` (`dt * 6`) across frames | Uses engine-smoothed audio bands directly in the zoom/hue formulas (no extra lag accumulator) |
| Orbit phase accumulated on CPU (`orbit_phase += dt * speed`) | Exact integral preserved via `u.time` and shared uniform `u.misc.y = ∫mid dt` (`mid_rot`, offset 52; 320-byte layout unchanged) |

Note on colour/output: the source palette produces display-referred
(HSV → RGB, effectively sRGB-encoded) colours and blits them directly. Since
our surface is an sRGB target, `fs_julia` decodes the palette/interior colour
to linear with the exact piecewise sRGB→linear transfer function, applies only
the 0.5 s mode fade (`u.params.w`), and lets the GPU re-encode on write. Julia
is the exception to the common `vignette → tonemap` tail used by modes 0–2:
skipping tonemap and vignette preserves the source's contrast and palette
look. The brightening deviation is confined to the palette/value curve
(§2.3, §3.3) — the sRGB transfer tail, fractal math, and audio mappings other
than brightness are unchanged from the source. Browser visual parity is a
manual check.

### 5.4 Mode wiring and UI

- `src/lib/visualizer/modes.ts` adds `{ id: 3, key: "julia", label: "Julia" }`;
  `VISUALIZER_MODES` now has four entries and `V` cycles all four.
- Rust `set_mode` accepts mode `3` (out-of-range fallback remains `0`).
- `WgpuCanvas` HUD title/ARIA label gain a Julia entry (HUD "wgpu julia",
  descriptive ARIA label for the audio-reactive Julia set fractal).
- Toolbar segmented control shows the fourth option; narrow/mobile toolbar
  keeps its existing responsive shrink-to-labels behavior. Mode switching
  still uses the same 0.5 s fade-in and does not restart the renderer.
- Idle/paused behavior follows modes 0–2: audio values decay to zero and the
  visualizer keeps rendering (slow orbit drift and hue drift via `u.time`).

## 6. Build and verification

```bash
npm run build:wasm     # compile wasm/src/julia.wgsl via wasm-pack
npm run check          # lint + typecheck + unit tests + production build
```

Unit tests do not cover GPU rendering; verify visual parity and audio
reactivity manually in a WebGPU-capable browser:
confirm mode 3 appears in the toolbar and via `V`, the fractal renders with
the dark interior and HSV palette, reacts to bass/beat/mid/treble/level, and
modes 0–2 still look and behave as before.
