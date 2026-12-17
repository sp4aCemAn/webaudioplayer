// Mode 2 — Neon Plasma: domain-warped fbm through a cosine palette. Bass
// widens the warp, level shifts the time offset, mid shifts the hue and the
// beat brightens the whole field. Mode-private symbols use the PLASMA_ prefix.
//
// Dev sliders (u.mode_params[2], defaults 1 / 1 / 0 / 1):
//   .x warp  — multiplier on the domain-warp strength (1 + 1.2*bass), >= 0;
//              0 disables domain warping, 2 doubles it.
//   .y scale — multiplier on spatial frequency (PLASMA_SCALE), clamped >= 0.05.
//   .z hue   — additive cosine-palette phase offset (0..1 = one full hue cycle).
//   .w speed — multiplier on animation time t, clamped >= 0; 0 freezes drift
//              and audio-driven time offsets.
// At default values every expression reduces to the original constants.

const PLASMA_BG_GLOW: vec3<f32> = vec3<f32>(0.06, 0.04, 0.20);
const PLASMA_VIGNETTE_STRENGTH: f32 = 0.50;
const PLASMA_SCALE: f32 = 1.6;

@fragment
fn fs_plasma(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.resolution.x / max(u.resolution.y, 1.0), 0.0001);
    let level = clamp(u.audio.x, 0.0, 1.0);
    let bass = clamp(u.audio.y, 0.0, 1.0);
    let mid = clamp(u.audio.z, 0.0, 1.0);
    let beat = u.params.y;

    // Dev sliders for mode 2 (defaults: warp 1, scale 1, hue 0, speed 1).
    let warp_param = max(u.mode_params[2].x, 0.0);
    let scale_param = max(u.mode_params[2].y, 0.05);
    let hue_offset = u.mode_params[2].z;
    let speed_param = max(u.mode_params[2].w, 0.0);

    // Aspect-correct screen coords centred on the canvas.
    let p = vec2<f32>(
        (input.uv.x - 0.5) * aspect * 2.0,
        (input.uv.y - 0.5) * 2.0,
    ) * PLASMA_SCALE * scale_param;

    let warp = (1.0 + 1.2 * bass) * warp_param;
    let t = (u.time * 0.22 + 0.25 * level) * speed_param;

    // Domain-warped fbm: q -> r -> f. Idle time drifts the whole field slowly.
    let q = fbm(p + vec2<f32>(t * 0.35, t * 0.25) + vec2<f32>(0.0, 3.1));
    let r = fbm(
        p + warp * 2.0 * vec2<f32>(q, q)
        + vec2<f32>(5.2, 1.3)
        + vec2<f32>(t * 0.15, -t * 0.10)
    );
    let f = fbm(
        p + warp * 1.6 * vec2<f32>(r, r)
        + vec2<f32>(1.7, 9.2)
        + vec2<f32>(0.0, t * 0.12)
    );

    let hue = f * 1.15 + t * 0.08 + 0.3 * mid + hue_offset;
    let brightness = (0.55 + 0.55 * f + 0.35 * level) * (1.0 + 0.8 * beat);

    var col = palette(hue) * brightness;
    col = col + backdrop(input.uv, aspect, PLASMA_BG_GLOW * (1.0 + 1.5 * beat)) * 0.35;

    // Common finishing pass: vignette -> tonemap -> mode fade-in.
    let vig = clamp(vignette(input.uv, aspect, PLASMA_VIGNETTE_STRENGTH), 0.0, 1.0);
    col = tonemap(col * vig);
    col = col * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(col, 1.0);
}
