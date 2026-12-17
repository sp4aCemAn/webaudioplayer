// Mode 1 — Bars & Waves: 64 log-spaced spectrum bars along the bottom, a
// mirrored reflection, and a centre ring that reacts to level/spectrum and
// breathes gently while idle. Mode-private symbols use the SPEC_ prefix.

const SPEC_ACCENT_LO: vec3<f32> = vec3<f32>(0.05, 0.22, 0.65);
const SPEC_ACCENT_HI: vec3<f32> = vec3<f32>(0.25, 0.65, 1.0);
const SPEC_TIP_COLOR: vec3<f32> = vec3<f32>(0.85, 0.95, 1.0);
const SPEC_BG_GLOW: vec3<f32> = vec3<f32>(0.05, 0.10, 0.24);
const SPEC_BASELINE: f32 = 0.10;
const SPEC_VIGNETTE_STRENGTH: f32 = 0.55;

@fragment
fn fs_spectrum(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.resolution.x / max(u.resolution.y, 1.0), 0.0001);
    let level = clamp(u.audio.x, 0.0, 1.0);
    let beat = u.params.y;
    let playing = clamp(u.params.z, 0.0, 1.0);

    // Backdrop glow reacts to the beat.
    var col = backdrop(input.uv, aspect, SPEC_BG_GLOW * (1.0 + 1.5 * beat));

    // --- 64 spectrum bars along the bottom --------------------------------
    let bar_x = input.uv.x * 64.0;
    let bar_idx = u32(clamp(floor(bar_x), 0.0, 63.0));
    let local_x = fract(bar_x) - 0.5;
    let width_mask = 1.0 - smoothstep(0.36, 0.42, abs(local_x));

    let spec = clamp(spectrum_bin(bar_idx), 0.0, 1.0);
    let bar_h = 0.5 * spec;
    let yb = input.uv.y - SPEC_BASELINE;

    if (width_mask > 0.001 && bar_h > 0.001) {
        // Bar body: accent_lo at the baseline to accent_hi at the tip.
        let t = clamp(yb / bar_h, 0.0, 1.0);
        let bar_col = mix(SPEC_ACCENT_LO, SPEC_ACCENT_HI, t);
        let body = select(0.0, 1.0, yb >= 0.0 && yb <= bar_h);

        // White-hot tip and a soft glow above it.
        let tip = exp(-abs(yb - bar_h) * 70.0);
        let glow = exp(-max(yb - bar_h, 0.0) * 18.0) * select(0.0, 1.0, yb > bar_h);

        // Mirrored reflection below the baseline at 25% height/intensity.
        let refl_h = bar_h * 0.25;
        let refl = select(0.0, 1.0, yb < 0.0 && yb >= -refl_h);
        let refl_fade = 1.0 - clamp((-yb) / max(refl_h, 0.0001), 0.0, 1.0);

        col = col + bar_col * body * width_mask;
        col = col + SPEC_TIP_COLOR * tip * width_mask * 0.8;
        col = col + SPEC_ACCENT_HI * glow * width_mask * (0.25 + 0.5 * spec);
        col = col + bar_col * refl * refl_fade * width_mask * 0.25;
    }

    // --- Centre ring -------------------------------------------------------
    let p = vec2<f32>((input.uv.x - 0.5) * aspect, input.uv.y - 0.5);
    let r = length(p);
    let angle = fract(atan2(p.y, p.x) / 6.2831853 + 0.5);
    let ring_idx = min(u32(angle * 64.0), 63u);
    let ring_spec = clamp(spectrum_bin(ring_idx), 0.0, 1.0);

    let idle_radius = 0.30 + 0.012 * sin(u.time * 1.2);
    let active_radius = 0.30 + 0.035 * level + 0.09 * ring_spec;
    let radius = mix(idle_radius, active_radius, playing);

    let ring_d = abs(r - radius);
    let ring_line = exp(-ring_d * 80.0);
    let ring_halo = exp(-ring_d * 12.0) * 0.18;
    let ring_gain = mix(0.4, 0.72 + 0.55 * level, playing) * (1.0 + 0.5 * beat);
    let ring_col = mix(SPEC_ACCENT_HI, SPEC_TIP_COLOR, ring_line);
    col = col + ring_col * (ring_line + ring_halo) * ring_gain;

    // Common finishing pass: vignette -> tonemap -> mode fade-in.
    let vig = clamp(vignette(input.uv, aspect, SPEC_VIGNETTE_STRENGTH), 0.0, 1.0);
    col = tonemap(col * vig);
    col = col * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(col, 1.0);
}
