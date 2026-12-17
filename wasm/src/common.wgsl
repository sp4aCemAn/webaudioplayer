// Shared uniforms, vertex stage and helpers for all visualizer modes.
//
// This file is concatenated ahead of the mode shaders in lib.rs, so every
// mode shader sees `Uniforms`, `u`, `VsOut`, `vs_main` and the helpers below.
// Mode-private symbols are prefixed (`bulb_`/`BULB_`, `tunnel_`/`TUNNEL_`,
// `plasma_`/`PLASMA_`, `julia_`/`JULIA_`) to avoid collisions in the
// concatenated module.

struct Uniforms {
    resolution: vec2<f32>,              // offset 0,  size 8
    time: f32,                          // offset 8,  size 4
    dt: f32,                            // offset 12, size 4
    audio: vec4<f32>,                   // offset 16, size 16: level, bass, mid, treble
    params: vec4<f32>,                  // offset 32, size 16: mode, beat, playing, mode_fade
    misc: vec4<f32>,                    // offset 48, size 16: x = ∫level dt, y = ∫mid dt
    spectrum: array<vec4<f32>, 16>,     // offset 64, size 256: 64 log bins
    mode_params: array<vec4<f32>, 4>,   // offset 320, size 64: dev sliders 0..3 per mode
    extra_params: array<vec4<f32>, 4>,  // offset 384, size 64: dev sliders 4..7 per mode
};                                      // total 448 bytes (16-byte aligned)

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> VsOut {
    // Oversized full-screen triangle: (-1,-1), (3,-1), (-1,3).
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>(3.0, -1.0),
        vec2<f32>(-1.0, 3.0),
    );
    let p = positions[vertex_index];
    var out: VsOut;
    out.position = vec4<f32>(p, 0.0, 1.0);
    out.uv = p * 0.5 + vec2<f32>(0.5, 0.5);
    return out;
}

/// ACES-style filmic tone mapping for linear colour.
fn tonemap(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

/// Vignette multiplier centred on the canvas, aspect-corrected.
fn vignette(uv: vec2<f32>, aspect: f32, strength: f32) -> f32 {
    let q = vec2<f32>((uv.x - 0.5) * aspect, uv.y - 0.5);
    return 1.0 - strength * smoothstep(0.1, 0.9, dot(q, q) * 1.4);
}

/// Deep gradient backdrop with a soft radial glow behind the centre.
fn backdrop(uv: vec2<f32>, aspect: f32, glow: vec3<f32>) -> vec3<f32> {
    let top = vec3<f32>(0.012, 0.016, 0.045);
    let bottom = vec3<f32>(0.004, 0.005, 0.014);
    var col = mix(bottom, top, smoothstep(0.0, 1.0, uv.y));
    let q = vec2<f32>((uv.x - 0.5) * aspect, uv.y - 0.5);
    let g = exp(-dot(q, q) * 5.0);
    col = col + glow * g;
    return col;
}

/// Cheap 2D hash returning 0..1.
fn hash21(p: vec2<f32>) -> f32 {
    var q = fract(p * vec2<f32>(123.34, 456.21));
    let n = dot(q, q + vec2<f32>(45.32, 45.32));
    q = q + vec2<f32>(n, n);
    return fract(q.x * q.y);
}

/// Smooth value noise in 0..1.
fn value_noise(p: vec2<f32>) -> f32 {
    let i = floor(p);
    let f = fract(p);
    let w = f * f * (3.0 - 2.0 * f);
    let a = hash21(i);
    let b = hash21(i + vec2<f32>(1.0, 0.0));
    let c = hash21(i + vec2<f32>(0.0, 1.0));
    let d = hash21(i + vec2<f32>(1.0, 1.0));
    return mix(mix(a, b, w.x), mix(c, d, w.x), w.y);
}

/// Four-octave fractal Brownian motion in roughly 0..1.
fn fbm(p: vec2<f32>) -> f32 {
    var value = 0.0;
    var amp = 0.5;
    var q = p;
    for (var i = 0; i < 4; i = i + 1) {
        value = value + amp * value_noise(q);
        q = q * 2.02 + vec2<f32>(1.7, 9.2);
        amp = amp * 0.5;
    }
    return value;
}

/// Inigo Quilez cosine palette.
fn palette(t: f32) -> vec3<f32> {
    let a = vec3<f32>(0.5, 0.5, 0.5);
    let b = vec3<f32>(0.5, 0.5, 0.5);
    let c = vec3<f32>(1.0, 1.0, 1.0);
    let d = vec3<f32>(0.0, 0.33, 0.67);
    return a + b * cos(6.2831853 * (c * t + d));
}

/// Read one of the 64 spectrum bins (i is clamped to 0..63).
fn spectrum_bin(i: u32) -> f32 {
    let idx = min(i, 63u);
    let b = u.spectrum[idx / 4u];
    let k = idx % 4u;
    return select(select(select(b.w, b.z, k == 2u), b.y, k == 1u), b.x, k == 0u);
}
