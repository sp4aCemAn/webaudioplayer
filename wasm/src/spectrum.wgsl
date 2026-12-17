// Mode 1 — Bars & Waves: 64 log-spaced spectrum bars along the bottom with a
// restrained reflection, and two smooth centre rings (a spectrum-reactive outer
// ring and a bass/mid-reactive inner ring) that breathe gently while idle.
// Mode-private symbols use the SPEC_ / spec_ prefix.

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

// Bars layout & response.
const SPEC_BAR_COUNT: u32 = 64u;
const SPEC_BAR_MARGIN_X: f32 = 0.045;   // side margin, fraction of width
const SPEC_BAR_GAP: f32 = 0.20;         // gap between bars, fraction of slot
const SPEC_BASELINE: f32 = 0.105;       // baseline y (uv, 0 = bottom)
const SPEC_BAR_MAX_H: f32 = 0.25;       // max active bar height (uv)
const SPEC_BAR_MIN_H: f32 = 0.0035;     // resting stub height while playing
const SPEC_BAR_CURVE: f32 = 0.85;       // height curve: pow(spec, curve)
const SPEC_BIN_SMOOTH: f32 = 0.18;      // neighbour blend weight for bins
const SPEC_BAR_RADIUS: f32 = 0.42;      // top corner rounding, fraction of hw

// Idle animation (playing == 0).
const SPEC_IDLE_BAR_H: f32 = 0.018;
const SPEC_IDLE_BAR_SPEED: f32 = 1.15;
const SPEC_IDLE_RING_SPEED: f32 = 1.05;
const SPEC_IDLE_OUTER_RADIUS: f32 = 0.235;
const SPEC_IDLE_OUTER_BREATH: f32 = 0.007;
const SPEC_IDLE_INNER_RADIUS: f32 = 0.155;
const SPEC_IDLE_INNER_BREATH: f32 = 0.005;

// Centre rings.
const SPEC_RING_CENTER_Y: f32 = 0.575;
const SPEC_RING_ACTIVE_RADIUS: f32 = 0.235;
const SPEC_RING_SPEC_GAIN: f32 = 0.070;     // spectrum contour outward push
const SPEC_RING_LEVEL_GAIN: f32 = 0.020;
const SPEC_RING_BEAT_KICK: f32 = 0.008;
const SPEC_INNER_ACTIVE_RADIUS: f32 = 0.145;
const SPEC_INNER_BASS_GAIN: f32 = 0.030;
const SPEC_INNER_MID_GAIN: f32 = 0.015;
const SPEC_INNER_BEAT_KICK: f32 = 0.008;
const SPEC_RING_LINE_HALF: f32 = 0.0012;
const SPEC_INNER_LINE_HALF: f32 = 0.0009;
const SPEC_RING_HALO_FALLOFF: f32 = 65.0;
const SPEC_RING_HALO_GAIN: f32 = 0.11;
const SPEC_RING_GLOW_FALLOFF: f32 = 18.0;
const SPEC_RING_GLOW_GAIN: f32 = 0.035;
const SPEC_INNER_HALO_FALLOFF: f32 = 75.0;
const SPEC_INNER_HALO_GAIN: f32 = 0.05;

// Bar styling.
const SPEC_TIP_BAND: f32 = 0.12;        // top fraction tinted toward tip white
const SPEC_TIP_MIX: f32 = 0.62;
const SPEC_TIP_GLOW_FALLOFF: f32 = 55.0;
const SPEC_TIP_GLOW_GAIN: f32 = 0.12;
const SPEC_TIP_GLOW_SPREAD: f32 = 1.8;
const SPEC_REFL_SCALE: f32 = 0.38;      // reflection height / bar height
const SPEC_REFL_STRENGTH: f32 = 0.15;
const SPEC_REFL_MARGIN_BOTTOM: f32 = 0.015;
const SPEC_RAIL_HALF: f32 = 0.0008;     // baseline rail half-thickness (uv)

// Palette & finishing.
const SPEC_ACCENT_LO: vec3<f32> = vec3<f32>(0.05, 0.20, 0.60);
const SPEC_ACCENT_HI: vec3<f32> = vec3<f32>(0.30, 0.72, 1.00);
const SPEC_TIP_COLOR: vec3<f32> = vec3<f32>(0.88, 0.96, 1.00);
const SPEC_BG_GLOW: vec3<f32> = vec3<f32>(0.022, 0.050, 0.125);
const SPEC_VIGNETTE_STRENGTH: f32 = 0.45;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Clamped spectrum bin in 0..1.
fn spec_bin(i: u32) -> f32 {
    return clamp(spectrum_bin(min(i, SPEC_BAR_COUNT - 1u)), 0.0, 1.0);
}

/// Three-tap smoothed spectrum bin (clamped at the ends).
fn spec_bin_smooth(i: u32) -> f32 {
    let prev = select(i - 1u, 0u, i == 0u);
    let next = min(i + 1u, SPEC_BAR_COUNT - 1u);
    let center = spec_bin(i);
    let neighbors = spec_bin(prev) + spec_bin(next);
    return max(
        center * (1.0 - 2.0 * SPEC_BIN_SMOOTH) + neighbors * SPEC_BIN_SMOOTH,
        0.0,
    );
}

/// Signed distance to a rounded box centred at the origin.
/// `radius` must be <= min(half_size.x, half_size.y).
fn spec_round_box(p: vec2<f32>, half_size: vec2<f32>, radius: f32) -> f32 {
    let q = abs(p) - (half_size - vec2<f32>(radius));
    return length(max(q, vec2<f32>(0.0))) + min(max(q.x, q.y), 0.0) - radius;
}

/// Anti-aliased line coverage for a signed distance `d` and half-thickness.
fn spec_line(d: f32, half_width: f32, px: f32) -> f32 {
    return 1.0 - smoothstep(-px, px, d - half_width);
}

// ---------------------------------------------------------------------------
// Fragment
// ---------------------------------------------------------------------------

@fragment
fn fs_spectrum(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.resolution.x / max(u.resolution.y, 1.0), 0.0001);
    // In the isotropic (aspect-corrected) spaces used below, one pixel is
    // exactly 1 / height uv units wide and tall.
    let px = max(1.0 / max(u.resolution.y, 1.0), 1e-5);

    let uv = input.uv;
    let level = clamp(u.audio.x, 0.0, 1.0);
    let bass = clamp(u.audio.y, 0.0, 1.0);
    let mid = clamp(u.audio.z, 0.0, 1.0);
    let beat = clamp(u.params.y, 0.0, 1.0);
    let playing = clamp(u.params.z, 0.0, 1.0);

    // Deep-navy backdrop with a restrained beat-reactive centre glow.
    var col = backdrop(uv, aspect, SPEC_BG_GLOW * (1.0 + 1.1 * beat * playing));

    // --- Bars layout -------------------------------------------------------
    let yy = uv.y - SPEC_BASELINE;
    let span = 1.0 - 2.0 * SPEC_BAR_MARGIN_X;
    let sx = (uv.x - SPEC_BAR_MARGIN_X) / span;
    // Soft clip just outside the bar field so clamping cannot leak glow.
    let span_mask = smoothstep(-0.001, 0.001, sx)
        * (1.0 - smoothstep(0.999, 1.001, sx));

    let bar_pos = clamp(sx * f32(SPEC_BAR_COUNT), 0.0, f32(SPEC_BAR_COUNT) - 0.0001);
    let bar_idx = u32(floor(bar_pos));
    let local = fract(bar_pos) - 0.5;
    let slot_w = span / f32(SPEC_BAR_COUNT);
    let xs = local * slot_w * aspect;       // aspect-corrected x from bar centre
    let hw = 0.5 * (1.0 - SPEC_BAR_GAP) * slot_w * aspect;

    let spec = spec_bin_smooth(bar_idx);
    let active_h = SPEC_BAR_MIN_H
        + SPEC_BAR_MAX_H * pow(max(spec, 1e-5), SPEC_BAR_CURVE);
    let idle_h = SPEC_IDLE_BAR_H
        * (0.62 + 0.38 * sin(u.time * SPEC_IDLE_BAR_SPEED + f32(bar_idx) * 0.44));
    let bar_h = mix(idle_h, active_h, playing);

    // Baseline rail (subtle, fades at the ends).
    let rail_fade = smoothstep(0.0, 0.03, sx) * (1.0 - smoothstep(0.97, 1.0, sx));
    let rail = spec_line(abs(yy), SPEC_RAIL_HALF, px) * rail_fade;
    let rail_gain = 0.10 + 0.10 * level * playing + 0.08 * beat * playing;
    col = col + SPEC_ACCENT_HI * rail * rail_gain;

    // Mirrored reflection below the baseline: low intensity, soft fade, no
    // muddy white smear.
    let refl_h = min(bar_h * SPEC_REFL_SCALE, SPEC_BASELINE - SPEC_REFL_MARGIN_BOTTOM);
    let refl_d = spec_round_box(
        vec2<f32>(xs, yy + 0.5 * refl_h),
        vec2<f32>(hw, 0.5 * refl_h),
        0.0,
    );
    let refl_cov = (1.0 - smoothstep(-px, px, refl_d)) * span_mask;
    let refl_t = clamp(-yy / max(refl_h, 1e-4), 0.0, 1.0);
    let refl_fade = (1.0 - refl_t) * (1.0 - refl_t);
    let refl_col = mix(SPEC_ACCENT_LO, SPEC_ACCENT_HI, 0.35);
    col = col + refl_col * refl_cov * refl_fade * SPEC_REFL_STRENGTH
        * mix(0.5, 1.0, playing);

    // Bar body: rounded-top rectangle with crisp AA, gradient to the tip.
    let half_h = 0.5 * bar_h;
    let radius = min(hw * SPEC_BAR_RADIUS, half_h);
    let body_d = spec_round_box(
        vec2<f32>(xs, yy - half_h),
        vec2<f32>(hw, half_h),
        radius,
    );
    let body_cov = (1.0 - smoothstep(-px, px, body_d)) * span_mask;
    let t = clamp(yy / max(bar_h, 1e-4), 0.0, 1.0);
    let grad = mix(SPEC_ACCENT_LO, SPEC_ACCENT_HI, smoothstep(0.0, 1.0, t));
    let tip_band = smoothstep(1.0 - SPEC_TIP_BAND, 1.0, t);
    let tip_mix = SPEC_TIP_MIX * tip_band * mix(0.35, 1.0, playing);
    let body_col = mix(grad, SPEC_TIP_COLOR, tip_mix);
    let bar_gain = mix(0.5, 1.0, playing) * (0.78 + 0.22 * spec)
        * (1.0 + 0.10 * beat * playing);
    col = col + body_col * body_cov * bar_gain;

    // Soft glow just above each bar tip, tightly bounded in x.
    let nx = xs / max(hw, 1e-4);
    let glow_x = exp(-nx * nx * SPEC_TIP_GLOW_SPREAD);
    let above = max(yy - bar_h, 0.0);
    let glow_y = exp(-above * SPEC_TIP_GLOW_FALLOFF)
        * smoothstep(0.0, 0.0015, yy - bar_h);
    let tip_glow = glow_x * glow_y * SPEC_TIP_GLOW_GAIN * span_mask
        * mix(0.35, 1.0, playing) * (0.35 + 0.65 * spec);
    col = col + SPEC_ACCENT_HI * tip_glow;

    // --- Centre rings ------------------------------------------------------
    let q = vec2<f32>((uv.x - 0.5) * aspect, uv.y - SPEC_RING_CENTER_Y);
    let r = length(q);
    // Keep both rings inside narrow canvases without affecting wide ones.
    let fit = min(1.0, max(aspect * 0.88, 0.35));

    // Smooth angular spectrum contour: smoothstep-interpolated adjacent bins
    // around the full circle (periodic via wrap at bin 63 -> 0), so there are
    // no blocky steps or seams.
    let angle = fract(atan2(q.y, q.x + 1e-6) / 6.2831853 + 0.5);
    let fa = angle * f32(SPEC_BAR_COUNT);
    let i0 = min(u32(floor(fa)), SPEC_BAR_COUNT - 1u);
    let i1 = (i0 + 1u) % SPEC_BAR_COUNT;
    let ft = fract(fa);
    let fs = ft * ft * (3.0 - 2.0 * ft);
    let ring_spec = mix(spec_bin_smooth(i0), spec_bin_smooth(i1), fs);

    let idle_outer = SPEC_IDLE_OUTER_RADIUS
        + SPEC_IDLE_OUTER_BREATH * sin(u.time * SPEC_IDLE_RING_SPEED);
    let active_outer = SPEC_RING_ACTIVE_RADIUS + SPEC_RING_SPEC_GAIN * ring_spec
        + SPEC_RING_LEVEL_GAIN * level + SPEC_RING_BEAT_KICK * beat;
    let outer_r = mix(idle_outer, active_outer, playing) * fit;

    let idle_inner = SPEC_IDLE_INNER_RADIUS
        + SPEC_IDLE_INNER_BREATH * sin(u.time * SPEC_IDLE_RING_SPEED + 0.9);
    let active_inner = SPEC_INNER_ACTIVE_RADIUS + SPEC_INNER_BASS_GAIN * bass
        + SPEC_INNER_MID_GAIN * mid + SPEC_INNER_BEAT_KICK * beat;
    let inner_r = mix(idle_inner, active_inner, playing) * fit;

    // Outer ring: thin crisp line, tight halo + faint wide ambient glow.
    let d_outer = abs(r - outer_r);
    let outer_line = spec_line(d_outer, SPEC_RING_LINE_HALF, px);
    let outer_halo = exp(-d_outer * SPEC_RING_HALO_FALLOFF) * SPEC_RING_HALO_GAIN
        + exp(-d_outer * SPEC_RING_GLOW_FALLOFF) * SPEC_RING_GLOW_GAIN;
    let outer_gain = mix(0.38, 0.78 + 0.28 * level, playing)
        * (1.0 + 0.35 * beat * playing);
    let outer_col = mix(SPEC_ACCENT_HI, SPEC_TIP_COLOR, 0.55 + 0.25 * ring_spec);
    col = col + outer_col * outer_line * outer_gain
        + SPEC_ACCENT_HI * outer_halo * outer_gain * (1.0 + 0.5 * beat * playing);

    // Inner ring: quieter concentric accent reacting to bass/mid.
    let d_inner = abs(r - inner_r);
    let inner_line = spec_line(d_inner, SPEC_INNER_LINE_HALF, px);
    let inner_halo = exp(-d_inner * SPEC_INNER_HALO_FALLOFF) * SPEC_INNER_HALO_GAIN;
    let inner_gain = mix(0.22, 0.36 + 0.20 * mid, playing)
        * (1.0 + 0.2 * beat * playing);
    let inner_col = mix(SPEC_ACCENT_HI, SPEC_TIP_COLOR, 0.25 + 0.2 * bass);
    col = col + inner_col * inner_line * inner_gain
        + SPEC_ACCENT_HI * inner_halo * inner_gain;

    // Common finishing pass: vignette -> tonemap -> mode fade-in.
    let vig = clamp(vignette(uv, aspect, SPEC_VIGNETTE_STRENGTH), 0.0, 1.0);
    col = tonemap(col * vig);
    col = col * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(col, 1.0);
}
