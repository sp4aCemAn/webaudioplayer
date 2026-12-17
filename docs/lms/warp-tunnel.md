# Warp Tunnel visualizer (mode 1) — living spec

| Field | Value |
|---|---|
| Status | Implemented — mode 1 in `wasm/src/tunnel.wgsl` / `src/lib/visualizer/modes.ts` |
| Entry point | `fs_tunnel` (WGSL, shared uniform buffer, no storage buffers) |
| Architecture | [`audio-player.md`](audio-player.md) (historical plan for modes 0–2) |
| Date | 2026-12-16 |

## 1. Overview

Mode **1 "Warp Tunnel"** is an SDF raymarched tube the camera looks down. The
wall is deformed **inward only** by a smooth Gaussian-blurred heat field driven
by the angular audio spectrum and the gated level/bass/mid/treble/beat signals.
Shading uses a restrained thermal palette (deep navy → indigo → blue → cyan →
restrained magenta accents) plus a few thin, anti-aliased contour curves that
crawl along the surface. Idle keeps a calm slow drift; audio deepens the inward
dents, lifts the heat readout and brightens the curves.

All mode-private symbols use the `TUNNEL_` / `tunnel_` prefix.

## 2. Tube, inward deformation & raymarch

- Polar coordinates around the tube axis: `r = length(p.xy)`, angle
  `a = atan2(p.y, p.x) / TAU + 0.5` (turns).
- Signed field: `d(p) = R(a, z) - r` (positive inside, zero on the wall).
  `R` is the base radius `TUNNEL_R0 = 1` minus an inward depth:

  ```
  dent      = pow(clamp(heat, 0, 1), sharpness) * smoothstep(0, 0.10, heat)
  pulse     = 1 + 0.20*bass + 0.28*beat
  base_amp  = warp * 0.38 * pulse * min(size, 1) / sqrt(max(sharpness, 1))
  throat    = exp(-p.z / 4.0)                       // exponential far-throat fade
  inward    = base_amp * throat * dent
  radius    = softMaxMin(1.0 - inward, 0.56, knee 0.06)
  ```

  The wall can only move toward the axis, never bulge past `R0`; heat ≈ 0
  leaves `R = R0`. `warp = 0` short-circuits to the smooth cylinder. Scaling
  amplitude with small `size` / large `sharpness` keeps slopes gentle, and the
  exponential throat fade keeps `R/z` from folding, so deep dents do not
  produce grazing dark shards around the core. The soft floor gives a
  continuous gradient at the radius floor.
- Raymarch: sphere-trace inside the tube (80 steps max, max distance 15) using
  the first-order distance `(R - r) / sqrt(1 + |grad R|²)`. Inside the
  guaranteed-clear inner cylinder `r < 0.56 - 0.06` the field returns the safe
  lower bound `0.56 - r` as a step hint (never a hit), which also avoids the
  axis singularity. Sign-crossing overshoot from curvature is refined by a
  3-step secant search. Normals come from the analytic gradient of `F = R - r`
  (`-rhat + dR/darc * e_theta + dR/dz * zhat`).
- Far-end continuity: rays that miss the wall return the backdrop + subtle core
  glow; hits fade through depth fog **to that exact far colour** by the max
  distance, so there is no hit/miss seam. The palette heat and curve brightness
  fade to a calm uniform throat tone between `z = 2.8` and `5.5` (`TUNNEL_FAR_HEAT
  = 0.18`), keeping the central core clean and ring-free.

## 3. Heat field, curves & shading

- Heat field (`tunnel_heat_grad`): six wrapped Gaussian lobes over `(a, z)`
  (base angular sigma 0.070 turns, axial sigma 3.40 world, axial period 12)
  whose amplitudes follow the smoothed 32-sample angular spectrum
  (`mix(0.45, spec, live)`), plus gentle always-positive integer-frequency sine
  undulation. It drifts slowly with time/speed and scrolls with `flow` (idle
  crawl + ∫level + ∫mid, scaled by speed). Soft saturation is
  `heat = 1 - exp(-2.0 * raw)` (smooth rounded peaks, finite derivatives).
  Audio boost = `1 + 0.20*level + 0.25*bass + 0.30*beat`.
- Curves: primary contour helical phase
  `shapedHeat*1.6 + a*3 + z*0.95 - td*0.55`, secondary sparse phase
  `shapedHeat*0.8 - a*2 + z*0.9*hs + td*0.55*0.65`; analytic pixel-footprint
  anti-aliasing fades them gracefully when under-sampled. Soft cyan/magenta
  lines (not white), faded out toward the throat, `curves = 0` hides them.
- Lighting: headlight + two side keys on a lighting-only bump-gained normal
  (`TUNNEL_SHADING_BUMP = 4.5`) so smooth inward dents read as shaded folds
  without steeper geometry; low bounded emissive palette glow, gentle
  specular and fresnel rim. Palette maps deep navy → indigo → blue → cyan →
  restrained magenta (no white-hot blowout). Audio lifts heat readout and dent
  depth/pulse.

## 4. Dev sliders & uniform contract

Uniform layout (`wasm/src/common.wgsl`, total **448 bytes**, 16-byte aligned):
`mode_params: array<vec4<f32>, 4>` at offset 320 (sliders 0..3 per mode) and
`extra_params: array<vec4<f32>, 4>` at offset 384 (sliders 4..7 per mode).
`set_dev_param(mode, index, value)` accepts `mode` 0..3 and `index` 0..7;
indices 0..3 write `mode_params`, 4..7 write `extra_params`. Defaults live in
`DEV_DEFAULTS` (`wasm/src/lib.rs`) and `VISUALIZER_PARAMS`
(`src/lib/visualizer/params.ts`). Other modes leave extra params at 0.

Mode 1 sliders (`u.mode_params[1]` x/y/z/w, `u.extra_params[1]` x/y):

| # | id | Label | Range (step 0.01) | Default | Effect |
|---|---|---|---|---|---|
| 0 | `warp` | Warp | 0 .. 2 | 1 | Inward dent depth multiplier; 0 = smooth undeformed tube. |
| 1 | `heat` | Heat Scale | 0.5 .. 3 | 1 | Spatial frequency/scale of the heat field and dents. |
| 2 | `speed` | Speed | 0 .. 3 | 1 | Flow/crawl speed; 0 freezes motion. |
| 3 | `curves` | Curves | 0 .. 2 | 1 | Curve brightness/intensity; 0 hides curves. |
| 4 | `size` | Size | 0.5 .. 2.5 | 1 | Deformation/heat blob feature size (Gaussian width; small sizes scale depth too). |
| 5 | `sharpness` | Sharpness | 0.2 .. 3 | 1 | Dent/ridge/curve sharpness/steepness (`pow` shaping + curve width). |

Shader-side clamps guard non-finite or out-of-range values (`tunnel_sane`),
and the soft radius floor + saturating heat field keep extreme combinations
bounded (no NaN, black or explosion). Mode 1 extra params `.z/.w` are reserved.
