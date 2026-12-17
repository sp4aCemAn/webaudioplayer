// Mode 3 — Julia: audio-reactive escape-time Julia set ported from the
// audiovisualizer reference (audiovis/fractal.py + fractal_gpu.py).
//
// The full-screen fragment evaluates z = z^2 + c in the complex plane with a
// smooth escape-time palette. Audio drives zoom (bass/beat), the orbit of the
// Julia constant c (level radius, mid orbit speed, hue-linked swing) and the
// palette (hue drift + bass/treble shifts, spread, brightness). The interior
// (non-escaping) set is painted with a dark shifted-hue colour.
//
// Colour space: the reference wrote display-referred sRGB-like colours; our
// surface is sRGB, so the palette colour is decoded sRGB -> linear before
// output and the GPU re-encodes on write.
//
// Brightness deviation from the source: the reference's early-escape value
// floor (0.55 * 0.82 ≈ 0.45 display sRGB) renders as a dark olive/brown on our
// canvas, so we brighten the escaped palette (higher floor/span, higher base
// brightness plus level/bass terms) and lift the value with a shoulder
// `1 - (1 - v)^brightness` that asymptotes at 1 instead of clipping. The
// interior stays dark (slightly lifted) for contrast.
// Mode-private symbols use the JULIA_ / julia_ prefix.
//
// Dev sliders (u.mode_params[3], defaults 1 / 3 / 0.6 / 0.8):
//   .x brightness — multiplier on the brightness lift exponent (clamped >= 0.05)
//                   and on its upper bound; scales the whole soft-shoulder lift.
//   .y orbit  — replaces JULIA_ORBIT_SPEED (3.0) in the c-orbit phase rate,
//               clamped >= 0; 0 freezes orbit phase advance.
//   .z spread — replaces JULIA_COLOR_SPREAD (0.6) base in spread, clamped >= 0;
//               treble * 0.15 still adds on top.
//   .w zoom   — replaces JULIA_Z_BASS (0.8) in the zoom target:
//               0.62 * (1 + bass*zoom + beat*zoom*0.7), clamped >= 0.
// At default values every expression reduces to the original constants.

// ---------------------------------------------------------------------------
// Tunable constants (mirroring audio-visualizer fractal_settings.json)
// ---------------------------------------------------------------------------

const JULIA_MAX_ITER: u32 = 96u;          // max_iter
const JULIA_ESCAPE_R2: f32 = 16.0;        // escape radius 4 -> squared 16
const JULIA_COLOR_SPREAD: f32 = 0.6;      // color_spread
const JULIA_ORBIT_SPEED: f32 = 3.0;       // orbit_speed
const JULIA_BASS_ZOOM: f32 = 0.8;         // bass_zoom
const JULIA_RADIUS_SCALE: f32 = 1.1;      // radius_scale
const JULIA_BASE_HUE_DEG: f32 = 240.0;    // base hue (degrees)
const JULIA_HUE_DRIFT_DEG_S: f32 = 1.5;   // base_hue drift dt * 1.5 deg/s
const JULIA_RADIUS: f32 = 0.7885;         // Julia constant radius
const JULIA_BASE_ZOOM: f32 = 0.62;        // base zoom (and c orbit radius multiplier)
const JULIA_GRID_EXTENT: f32 = 1.15;      // half-extent of the complex plane grid
const JULIA_PALETTE_S: f32 = 0.72;        // colour palette saturation
const JULIA_INTERIOR_HUE_OFFSET: f32 = 198.0; // interior hue = hue + 198 deg
const JULIA_INTERIOR_S: f32 = 0.85;
const JULIA_INTERIOR_V: f32 = 0.07;       // lifted from source 0.05 (still dark)
const JULIA_TAU: f32 = 6.283185307179586;

// --- Audio mappings ---------------------------------------------------------

const JULIA_Z_BASS: f32 = 0.8;            // zoom target: 1 + bass * 0.8 + beat * 0.8 * 0.7
const JULIA_Z_BEAT: f32 = 0.56;           // bass_zoom * 0.7
const JULIA_MIN_ZOOM: f32 = 0.2;          // max(0.2, zoom)
const JULIA_ORBIT_BASE_SPEED: f32 = 0.02; // (0.02 + mid * 0.09) * orbit_speed
const JULIA_ORBIT_MID_SPEED: f32 = 0.09;
const JULIA_SWING_BASE: f32 = 0.3;        // 0.3 + (0.02 + cos(cycle) * 0.06)
const JULIA_SWING_OFFSET: f32 = 0.02;
const JULIA_SWING_AMPLITUDE: f32 = 0.06;
const JULIA_RADIUS_BASE: f32 = 0.8;       // radius = 0.7885 * radius_scale * (0.80 + level * 0.35)
const JULIA_RADIUS_LEVEL: f32 = 0.35;
const JULIA_HUE_BASS: f32 = 140.0;        // + bass * 140
const JULIA_HUE_TREBLE: f32 = 80.0;       // - treble * 80
const JULIA_SPREAD_TREBLE: f32 = 0.15;    // spread = 0.6 + treble * 0.15

// --- Brightness / value curve (brightened deviation from the source) --------
// Escaped palette value before lift: value_curve = clamp(VALUE_BASE + t*VALUE_SPAN, 0, 1)
// (source was 0.55 + t * 0.45). Brightness lifts it via a soft shoulder so
// peaks stay vivid without clipping the gradient flat:
//   vv = 1 - (1 - value_curve)^brightness
const JULIA_VALUE_BASE: f32 = 0.74;       // escaped palette value floor (source 0.55)
const JULIA_VALUE_SPAN: f32 = 0.26;       // value rise across t (source 0.45; tops out at 1.0)
const JULIA_BRIGHTNESS_BASE: f32 = 1.02;  // brightness = min(MAX, BASE + beat*BEAT + treble*TREBLE
const JULIA_BRIGHTNESS_BEAT: f32 = 0.30;  //   + level*LEVEL + bass*BASS)
const JULIA_BRIGHTNESS_TREBLE: f32 = 0.10;
const JULIA_BRIGHTNESS_LEVEL: f32 = 0.12;
const JULIA_BRIGHTNESS_BASS: f32 = 0.06;
const JULIA_BRIGHTNESS_MAX: f32 = 1.60;   // upper bound on the lift exponent (source 1.15 max)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// HSV -> RGB with h in [0, 1), matching the reference WGSL hsv2rgb.
fn julia_hsv2rgb(h: f32, s: f32, v: f32) -> vec3<f32> {
    let hh = h * 6.0;
    let i = u32(floor(hh)) % 6u;
    let ff = hh - floor(hh);
    let pv = v * (1.0 - s);
    let q = v * (1.0 - s * ff);
    let t = v * (1.0 - s * (1.0 - ff));
    switch i {
        case 0u { return vec3<f32>(v, t, pv); }
        case 1u { return vec3<f32>(q, v, pv); }
        case 2u { return vec3<f32>(pv, v, t); }
        case 3u { return vec3<f32>(pv, q, v); }
        case 4u { return vec3<f32>(t, pv, v); }
        default { return vec3<f32>(v, pv, q); }
    }
}

/// Exact sRGB (display) -> linear decode for a non-negative RGB colour.
fn julia_srgb_to_linear(c: vec3<f32>) -> vec3<f32> {
    let x = clamp(c, vec3<f32>(0.0), vec3<f32>(1.0));
    let lo = x / 12.92;
    let hi = pow((x + vec3<f32>(0.055)) / 1.055, vec3<f32>(2.4));
    return select(hi, lo, x <= vec3<f32>(0.04045));
}

// ---------------------------------------------------------------------------
// Fragment shader (entry point: fs_julia)
// ---------------------------------------------------------------------------

@fragment
fn fs_julia(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.resolution.x / max(u.resolution.y, 1.0), 0.0001);
    let level = clamp(u.audio.x, 0.0, 1.0);
    let bass = clamp(u.audio.y, 0.0, 1.0);
    let mid = clamp(u.audio.z, 0.0, 1.0);
    let treble = clamp(u.audio.w, 0.0, 1.0);
    let beat = clamp(u.params.y, 0.0, 1.0);

    // Dev sliders for mode 3 (defaults: brightness 1, orbit 3, spread 0.6, zoom 0.8).
    let bright_param = max(u.mode_params[3].x, 0.05);
    let orbit_param = max(u.mode_params[3].y, 0.0);
    let spread_param = max(u.mode_params[3].z, 0.0);
    let zoom_param = max(u.mode_params[3].w, 0.0);

    // --- Zoom (bass + beat impact) -----------------------------------------
    // Direct target from smoothed audio (source smoothed zoom with dt * 7).
    let target_zoom = JULIA_BASE_ZOOM
        * (1.0 + bass * zoom_param + beat * zoom_param * 0.7);
    let scale = JULIA_BASE_ZOOM / max(JULIA_MIN_ZOOM, target_zoom);

    // --- Palette / hue drift ------------------------------------------------
    // base_hue advances 1.5 deg/s; hue target = base + bass*140 - treble*80.
    let hue_deg = JULIA_BASE_HUE_DEG
        + u.time * JULIA_HUE_DRIFT_DEG_S
        + bass * JULIA_HUE_BASS
        - treble * JULIA_HUE_TREBLE;
    let base_h = fract(hue_deg / 360.0);
    let spread = spread_param + treble * JULIA_SPREAD_TREBLE;
    let brightness = min(
        JULIA_BRIGHTNESS_MAX * bright_param,
        bright_param * (
            JULIA_BRIGHTNESS_BASE
                + beat * JULIA_BRIGHTNESS_BEAT
                + treble * JULIA_BRIGHTNESS_TREBLE
                + level * JULIA_BRIGHTNESS_LEVEL
                + bass * JULIA_BRIGHTNESS_BASS
        ),
    );
    let interior = julia_hsv2rgb(
        fract((hue_deg + JULIA_INTERIOR_HUE_OFFSET) / 360.0),
        JULIA_INTERIOR_S,
        JULIA_INTERIOR_V,
    );

    // --- Julia constant c (audio-driven orbit) ------------------------------
    // orbit_phase = integral of (0.02 + mid * 0.09) * orbit_speed dt.
    // u.misc.x = integral(level dt) is used by Mandelbulb; u.misc.y is
    // integral(mid dt), packed by lib.rs for this orbit accumulator.
    let orbit_phase = u.time * JULIA_ORBIT_BASE_SPEED * orbit_param
        + u.misc.y * JULIA_ORBIT_MID_SPEED * orbit_param;
    let cycle = JULIA_TAU * (hue_deg / 360.0) + orbit_phase;
    let swing = JULIA_SWING_BASE
        + (JULIA_SWING_OFFSET + cos(cycle) * JULIA_SWING_AMPLITUDE);
    let angle = JULIA_TAU * swing;
    let radius = JULIA_RADIUS * JULIA_RADIUS_SCALE
        * (JULIA_RADIUS_BASE + level * JULIA_RADIUS_LEVEL);
    let c = radius * vec2<f32>(cos(angle), sin(angle));

    // --- Coordinates --------------------------------------------------------
    // Source runs left->right, top->bottom (fx, fy in [-1, 1]); our uv.y is
    // bottom->top, so flip y to match orientation.
    let fx = input.uv.x * 2.0 - 1.0;
    let fy = (1.0 - input.uv.y) * 2.0 - 1.0;
    let grid = vec2<f32>(
        JULIA_GRID_EXTENT * aspect * scale,
        JULIA_GRID_EXTENT * scale,
    );

    var zx = fx * grid.x;
    var zy = fy * grid.y;
    let cx = c.x;
    let cy = c.y;

    // --- Escape-time iteration: z = z^2 + c ---------------------------------
    var esc: u32 = 0u;
    var mag: f32 = 1.0;
    for (var i: u32 = 1u; i <= JULIA_MAX_ITER; i = i + 1u) {
        let zx2 = zx * zx;
        let zy2 = zy * zy;
        let nzx = zx2 - zy2 + cx;
        let nzy = 2.0 * zx * zy + cy;
        zx = nzx;
        zy = nzy;
        mag = zx * zx + zy * zy;
        if (mag > JULIA_ESCAPE_R2) {
            esc = i;
            break;
        }
    }

    // --- Shading ------------------------------------------------------------
    var col: vec3<f32>;
    if (esc == 0u) {
        col = interior;
    } else {
        let lz = max(0.5 * log(mag), 0.0001);
        let lz2 = max(lz, 1.0001);
        let nu = f32(esc) + 1.0 - log2(lz2);
        let t = sqrt(clamp(nu / f32(JULIA_MAX_ITER), 0.0, 1.0));
        let hh = fract(base_h + t * spread);
        let value_curve = clamp(JULIA_VALUE_BASE + t * JULIA_VALUE_SPAN, 0.0, 1.0);
        // Soft shoulder lift: 1 - (1 - v)^brightness, asymptotic to 1 so loud
        // peaks brighten the palette without clipping the escape gradient.
        let vv = clamp(1.0 - pow(max(1.0 - value_curve, 0.000001), brightness), 0.0, 1.0);
        col = julia_hsv2rgb(hh, JULIA_PALETTE_S, vv);
    }

    // Palette is display-referred sRGB-like: decode to linear for the sRGB
    // target (no tonemap/vignette, matching the source look), then mode fade.
    let linear = julia_srgb_to_linear(col);
    let faded = linear * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(faded, 1.0);
}
