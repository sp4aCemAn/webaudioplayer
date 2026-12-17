// Mode 1 — Warp Tunnel: a neon cyber tunnel flythrough rendered in polar
// perspective. Concentric ring gates and segmented wall struts rush toward the
// camera into a glowing vanishing point, with a star-streak field, angular
// spectrum-lit wall panels and a restrained navy/cyan/blue/magenta/gold
// palette. Idle playback keeps a calm slow drift.
// Mode-private symbols use the TUNNEL_ / tunnel_ prefix.

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

// Perspective tunnel flow.
const TUNNEL_TAU: f32 = 6.283185307179586;
const TUNNEL_DEPTH_SCALE: f32 = 2.40;    // base depth scale (1/r -> ring coords)
const TUNNEL_IDLE_SPEED: f32 = 0.55;     // calm idle drift (depth units / s)
const TUNNEL_LEVEL_SPEED: f32 = 1.90;    // extra depth / unit of ∫level dt
const TUNNEL_MID_SPEED: f32 = 0.70;      // extra depth / unit of ∫mid dt
const TUNNEL_BASS_SCALE: f32 = 0.10;     // bass widens perspective (zoom rush)
const TUNNEL_BEAT_SCALE: f32 = 0.22;     // beat zoom kick

// Camera sway & roll.
const TUNNEL_SWAY: f32 = 0.022;          // drifting centre offset (uv units)
const TUNNEL_SWAY_SPEED_X: f32 = 0.31;
const TUNNEL_SWAY_SPEED_Y: f32 = 0.23;
const TUNNEL_ROLL: f32 = 0.035;          // subtle bank angle (radians)
const TUNNEL_ROLL_SPEED: f32 = 0.17;

// Tunnel geometry.
const TUNNEL_SECTORS: u32 = 24u;         // radial wall struts around the tunnel
const TUNNEL_ANGLE_SAMPLES: u32 = 32u;   // smooth spectrum samples around the ring
const TUNNEL_RING_WIDTH: f32 = 0.016;    // ring line half-width (depth cells)
const TUNNEL_RING_GLOW: f32 = 0.070;     // ring halo falloff (depth cells)
const TUNNEL_WALL_WIDTH: f32 = 0.016;    // strut half-width (sector cells)
const TUNNEL_WALL_GLOW: f32 = 0.080;     // strut halo falloff (sector cells)
const TUNNEL_MINOR_RING: f32 = 0.35;     // mid-cell ring brightness fraction

// Core / vanishing point.
const TUNNEL_CORE_FADE_START: f32 = 0.12; // walls start fading near centre
const TUNNEL_CORE_FADE_END: f32 = 0.48;   // walls fully gone inside core
const TUNNEL_CORE_WHITE: f32 = 0.85;      // hot centre white falloff gain
const TUNNEL_CORE_WHITE_FALLOFF: f32 = 24.0;
const TUNNEL_CORE_HALO: f32 = 0.32;       // wide tinted halo gain
const TUNNEL_CORE_HALO_FALLOFF: f32 = 6.5;
const TUNNEL_CORE_BASE: f32 = 0.55;       // idle core brightness
const TUNNEL_CORE_LEVEL: f32 = 0.28;
const TUNNEL_CORE_BASS: f32 = 0.30;
const TUNNEL_CORE_BEAT: f32 = 0.45;
const TUNNEL_FLARE_Y: f32 = 70.0;         // horizontal anamorphic flare falloff
const TUNNEL_FLARE_X: f32 = 3.0;
const TUNNEL_FLARE_GAIN: f32 = 0.22;

// Wall / ring lighting.
const TUNNEL_RING_GAIN: f32 = 0.85;
const TUNNEL_WALL_GAIN: f32 = 0.55;
const TUNNEL_PANEL_GAIN: f32 = 0.085;
const TUNNEL_PANEL_BASE: f32 = 0.018;
const TUNNEL_SPEC_GAIN: f32 = 0.55;      // angular spectrum brightness modulation
const TUNNEL_BASS_LIGHT: f32 = 0.65;     // bass wall/ring pulse
const TUNNEL_BEAT_LIGHT: f32 = 0.90;     // beat wall/ring flash
const TUNNEL_EDGE_SHADE: f32 = 0.20;     // panel recess falloff (cell units)
const TUNNEL_HUE_DRIFT: f32 = 0.015;     // slow palette drift (turns / s)

// Star streak field.
const TUNNEL_STAR_ANG: u32 = 28u;        // angular cells (wraps seamlessly)
const TUNNEL_STAR_DEPTH0: f32 = 3.0;     // near layer depth density
const TUNNEL_STAR_DEPTH1: f32 = 5.5;     // far layer depth density
const TUNNEL_STAR_WIDTH: f32 = 0.085;    // star half-width (angle cells)
const TUNNEL_STAR_LENGTH: f32 = 0.42;    // star half-length (depth cells)
const TUNNEL_STAR_THRESHOLD: f32 = 0.80; // cell occupancy threshold
const TUNNEL_STAR_GAIN: f32 = 0.55;
const TUNNEL_STAR_BASE: f32 = 0.38;      // idle star brightness
const TUNNEL_STAR_LEVEL: f32 = 0.30;
const TUNNEL_STAR_TREBLE: f32 = 0.75;
const TUNNEL_STAR_BEAT: f32 = 0.35;
const TUNNEL_STAR_TREBLE_LENGTH: f32 = 0.9; // treble stretches radial streaks
const TUNNEL_STAR_CORE_FADE_START: f32 = 0.10;
const TUNNEL_STAR_CORE_FADE_END: f32 = 0.32;

// Palette & finishing.
const TUNNEL_CYAN: vec3<f32> = vec3<f32>(0.10, 0.78, 1.00);
const TUNNEL_BLUE: vec3<f32> = vec3<f32>(0.16, 0.34, 1.00);
const TUNNEL_MAGENTA: vec3<f32> = vec3<f32>(0.95, 0.22, 0.80);
const TUNNEL_GOLD: vec3<f32> = vec3<f32>(1.00, 0.68, 0.22);
const TUNNEL_WHITE: vec3<f32> = vec3<f32>(0.86, 0.96, 1.00);
const TUNNEL_BG_GLOW: vec3<f32> = vec3<f32>(0.025, 0.055, 0.14);
const TUNNEL_VIGNETTE_STRENGTH: f32 = 0.42;

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Cyclic accent palette: cyan -> electric blue -> magenta -> gold -> cyan.
fn tunnel_tint(h: f32) -> vec3<f32> {
    let t = fract(h);
    var c = mix(TUNNEL_CYAN, TUNNEL_BLUE, smoothstep(0.00, 0.30, t));
    c = mix(c, TUNNEL_MAGENTA, smoothstep(0.30, 0.62, t));
    c = mix(c, TUNNEL_GOLD, smoothstep(0.62, 0.86, t));
    c = mix(c, TUNNEL_CYAN, smoothstep(0.86, 1.00, t));
    return c;
}

/// One smoothed angular spectrum sample (32 samples across the 64 log bins).
fn tunnel_spec_sample(sample: u32) -> f32 {
    let i = min(sample, TUNNEL_ANGLE_SAMPLES - 1u);
    let center = i * 2u;
    let lo = select(center - 1u, 0u, center == 0u);
    let hi = min(center + 1u, 63u);
    return 0.25 * spectrum_bin(lo) + 0.5 * spectrum_bin(center) + 0.25 * spectrum_bin(hi);
}

/// Smoothly interpolated, periodic angular spectrum around the tunnel.
fn tunnel_spectrum_angle(angle_frac: f32) -> f32 {
    let pos = fract(angle_frac) * f32(TUNNEL_ANGLE_SAMPLES);
    let i0 = u32(floor(pos)) % TUNNEL_ANGLE_SAMPLES;
    let i1 = (i0 + 1u) % TUNNEL_ANGLE_SAMPLES;
    let ft = fract(pos);
    let s = ft * ft * (3.0 - 2.0 * ft);
    return mix(tunnel_spec_sample(i0), tunnel_spec_sample(i1), s);
}

/// Anti-aliased line coverage from a cell-space distance and its pixel half-
/// footprint `aa`. Never thinner than one pixel so far lines stay visible.
fn tunnel_line(dist: f32, half_width: f32, aa: f32) -> f32 {
    let w = max(half_width, aa);
    let edge = max(aa, 1e-5);
    return 1.0 - smoothstep(w - edge, w + edge, dist);
}

/// One layer of radially stretched star streaks in polar unwrapped space.
/// `fw_u` / `fw_z` are analytic per-pixel footprints in angle/depth units
/// (seam-free at the angle wrap).
fn tunnel_star_layer(
    angle_frac: f32,
    z: f32,
    t: f32,
    fw_u: f32,
    fw_z: f32,
    depth_density: f32,
    layer_seed: f32,
    streak_len: f32,
) -> vec3<f32> {
    let su = angle_frac * f32(TUNNEL_STAR_ANG);
    let sv = z * depth_density + layer_seed * 13.7;
    let cu = floor(su);
    let cv = floor(sv);
    let cell = vec2<f32>(cu % f32(TUNNEL_STAR_ANG), cv);
    let seed = hash21(cell + vec2<f32>(layer_seed * 17.0, layer_seed * 29.0));
    let present = step(TUNNEL_STAR_THRESHOLD, seed);
    let r1 = hash21(cell * 1.371 + vec2<f32>(5.3, 9.1) + layer_seed);
    let r2 = hash21(cell * 0.731 + vec2<f32>(2.9, 7.7) + layer_seed);

    let px = 0.25 + 0.50 * r1;
    let py = 0.20 + 0.60 * r2;
    let du = fract(su) - px;
    let dv = fract(sv) - py;

    let sw = TUNNEL_STAR_WIDTH;
    let sl = TUNNEL_STAR_LENGTH * streak_len;
    let dd = vec2<f32>(du / sw, dv / sl);
    let d2 = dot(dd, dd);

    // Fade stars out before the pixel footprint exceeds their size.
    let fw = length(vec2<f32>(fw_u / sw, fw_z * depth_density / sl));
    let fade = 1.0 - smoothstep(0.35, 1.10, fw);
    let core = exp(-d2 * 2.5);
    let bright = clamp((seed - TUNNEL_STAR_THRESHOLD) / (1.0 - TUNNEL_STAR_THRESHOLD), 0.0, 1.0);
    let twinkle = 0.65 + 0.35 * sin(t * (1.2 + 2.4 * r1) + seed * 43.0);
    let tint = mix(TUNNEL_WHITE, tunnel_tint(seed * 3.7 + 0.08), 0.55);
    return tint * (core * fade * present * bright * twinkle);
}

// ---------------------------------------------------------------------------
// Fragment
// ---------------------------------------------------------------------------

@fragment
fn fs_tunnel(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.resolution.x / max(u.resolution.y, 1.0), 0.0001);
    // One pixel in aspect-corrected uv units (q.y spans -0.5..0.5).
    let px = max(1.0 / max(u.resolution.y, 1.0), 1e-5);

    let t = u.time;
    let level = clamp(u.audio.x, 0.0, 1.0);
    let bass = clamp(u.audio.y, 0.0, 1.0);
    let mid = clamp(u.audio.z, 0.0, 1.0);
    let treble = clamp(u.audio.w, 0.0, 1.0);
    let beat = clamp(u.params.y, 0.0, 1.0);
    let playing = clamp(u.params.z, 0.0, 1.0);

    // Audio terms are gated by playback so the tunnel rests calmly when idle.
    let live = playing;
    let level_l = level * live;
    let bass_l = bass * live;
    let mid_l = mid * live;
    let treble_l = treble * live;
    let beat_l = beat * live;

    // --- Camera & polar tunnel coordinates ---------------------------------
    var q = vec2<f32>((input.uv.x - 0.5) * aspect, input.uv.y - 0.5);
    q = q - vec2<f32>(
        sin(t * TUNNEL_SWAY_SPEED_X),
        cos(t * TUNNEL_SWAY_SPEED_Y),
    ) * TUNNEL_SWAY;
    let roll = TUNNEL_ROLL * sin(t * TUNNEL_ROLL_SPEED);
    let cr = cos(roll);
    let sr = sin(roll);
    q = vec2<f32>(q.x * cr - q.y * sr, q.x * sr + q.y * cr);

    let r = max(length(q), 0.03);
    // angle in turns, 0..1 with the seam behind the camera -x axis.
    let angle_frac = fract(atan2(q.y, q.x) / TUNNEL_TAU + 0.5);

    // Analytic pixel footprints (seam-free, no derivative divergence at atan).
    let fw_angle = px / (r * TUNNEL_TAU);
    let fw_r = px;

    // --- Depth flow --------------------------------------------------------
    let depth_scale = TUNNEL_DEPTH_SCALE
        * (1.0 + TUNNEL_BASS_SCALE * bass_l + TUNNEL_BEAT_SCALE * beat_l);
    // Smooth monotonic flow: idle drift plus ∫level and ∫mid from u.misc.
    let advance = t * TUNNEL_IDLE_SPEED
        + u.misc.x * TUNNEL_LEVEL_SPEED
        + u.misc.y * TUNNEL_MID_SPEED;
    let z = depth_scale / r + advance;

    // Depth and angular cell derivatives (for anti-aliasing / moire fade).
    let fw_z = depth_scale * fw_r * 1.25 / max(r * r, 0.0015);
    let su = angle_frac * f32(TUNNEL_SECTORS);
    let fw_su = fw_angle * f32(TUNNEL_SECTORS);
    let fw_star_u = fw_angle * f32(TUNNEL_STAR_ANG);

    let ring_fade = 1.0 - smoothstep(0.25, 0.65, fw_z);
    let wall_fade = 1.0 - smoothstep(0.25, 0.65, fw_su);
    let core_fade = smoothstep(TUNNEL_CORE_FADE_START, TUNNEL_CORE_FADE_END, r);

    // --- Angular spectrum --------------------------------------------------
    let spec_a = tunnel_spectrum_angle(angle_frac);
    let spec_bright = 1.0 + TUNNEL_SPEC_GAIN * spec_a * live;

    // --- Backdrop ----------------------------------------------------------
    let beat_glow = 1.0 + 0.9 * beat_l + 0.35 * level_l;
    var col = backdrop(input.uv, aspect, TUNNEL_BG_GLOW * beat_glow);

    // --- Tunnel walls ------------------------------------------------------
    let hue_base = angle_frac + t * TUNNEL_HUE_DRIFT + spec_a * 0.18 * live;
    let wall_tint = tunnel_tint(hue_base);
    let ring_tint = tunnel_tint(angle_frac * 0.5 + 0.12 + t * TUNNEL_HUE_DRIFT * 1.3
        + spec_a * 0.24 * live);

    // Panel grid in (depth cell, sector cell) space.
    let fz = fract(z);
    let dz_edge = min(fz, 1.0 - fz);
    let fs = fract(su);
    let ds_edge = min(fs, 1.0 - fs);
    let cell_z = floor(z);
    let sector = u32(floor(su) % f32(TUNNEL_SECTORS));

    let edge_shade = smoothstep(0.0, TUNNEL_EDGE_SHADE, dz_edge)
        * smoothstep(0.0, TUNNEL_EDGE_SHADE, ds_edge);
    let cell_hash = hash21(vec2<f32>(f32(sector), cell_z % 64.0) + vec2<f32>(3.1, 7.7));
    let shimmer = 0.5 + 0.5 * sin(t * 1.3 + cell_hash * TUNNEL_TAU + cell_z * 0.7);

    let light_pulse = 1.0 + TUNNEL_BASS_LIGHT * bass_l + TUNNEL_BEAT_LIGHT * beat_l;

    // Recessed panel fill, tinted and lit by the angular spectrum.
    let panel_fill = mix(TUNNEL_PANEL_BASE, TUNNEL_PANEL_GAIN, spec_a * 0.85)
        * (0.55 + 0.45 * cell_hash * spec_a + 0.20 * shimmer);
    col = col + wall_tint * edge_shade * panel_fill * spec_bright * light_pulse
        * core_fade * ring_fade * wall_fade;

    // Subtle panel light bar across the middle of each depth cell.
    let bar_d = abs(fz - 0.5);
    let bar = exp(-bar_d / 0.040) * (1.0 - smoothstep(0.25, 0.65, fw_z));
    col = col + wall_tint * bar * edge_shade
        * (0.035 + 0.075 * spec_a) * (1.0 + 0.5 * beat_l)
        * core_fade * ring_fade * wall_fade;

    // Ring gates: primary at cell boundaries, dimmer mid-cell rings.
    let primary = tunnel_line(dz_edge, TUNNEL_RING_WIDTH, 0.5 * fw_z);
    let mid_d = abs(fz - 0.5);
    let minor = tunnel_line(mid_d, TUNNEL_RING_WIDTH * 0.65, 0.5 * fw_z)
        * TUNNEL_MINOR_RING;

    let ring_line = (primary + minor) * ring_fade;
    let ring_glow = (exp(-dz_edge / TUNNEL_RING_GLOW)
        + TUNNEL_MINOR_RING * exp(-mid_d / TUNNEL_RING_GLOW) * 0.7)
        * ring_fade;
    let ring_gain = TUNNEL_RING_GAIN * (0.72 + 0.28 * spec_a) * spec_bright * light_pulse;
    let ring_col = mix(ring_tint, TUNNEL_WHITE, 0.20 + 0.25 * beat_l);
    col = col + ring_col * (ring_line * 0.95 + ring_glow * 0.22) * ring_gain
        * core_fade * wall_fade;

    // Radial wall struts.
    let wall_line = tunnel_line(ds_edge, TUNNEL_WALL_WIDTH, 0.5 * fw_su) * wall_fade;
    let wall_glow = exp(-ds_edge / TUNNEL_WALL_GLOW) * wall_fade;
    let wall_gain = TUNNEL_WALL_GAIN * (0.55 + 0.65 * spec_a) * spec_bright * light_pulse;
    col = col + wall_tint * (wall_line * 0.85 + wall_glow * 0.16) * wall_gain
        * core_fade * ring_fade;

    // --- Star streaks ------------------------------------------------------
    let star_core_fade = smoothstep(
        TUNNEL_STAR_CORE_FADE_START,
        TUNNEL_STAR_CORE_FADE_END,
        r,
    );
    let streak_len = 1.0 + TUNNEL_STAR_TREBLE_LENGTH * treble_l;
    var stars = tunnel_star_layer(
        angle_frac, z, t, fw_star_u, fw_z, TUNNEL_STAR_DEPTH0, 1.0, streak_len,
    );
    stars = stars + tunnel_star_layer(
        angle_frac, z, t, fw_star_u, fw_z, TUNNEL_STAR_DEPTH1, 2.0, streak_len,
    );
    let star_gain = TUNNEL_STAR_GAIN * (TUNNEL_STAR_BASE
        + TUNNEL_STAR_LEVEL * level_l
        + TUNNEL_STAR_TREBLE * treble_l
        + TUNNEL_STAR_BEAT * beat_l);
    col = col + stars * star_gain * star_core_fade;

    // --- Vanishing point core glow ----------------------------------------
    let core_gain = TUNNEL_CORE_BASE
        + TUNNEL_CORE_LEVEL * level_l
        + TUNNEL_CORE_BASS * bass_l
        + TUNNEL_CORE_BEAT * beat_l
        + 0.10 * mid_l;
    let core_halo_col = mix(tunnel_tint(0.06 + t * TUNNEL_HUE_DRIFT * 2.0 + 0.05 * beat_l), TUNNEL_WHITE, 0.35);
    let core_white = exp(-r * TUNNEL_CORE_WHITE_FALLOFF) * TUNNEL_CORE_WHITE;
    let core_halo = exp(-r * TUNNEL_CORE_HALO_FALLOFF) * TUNNEL_CORE_HALO;
    // Thin horizontal anamorphic flare through the vanishing point.
    let flare = exp(-abs(q.y) * TUNNEL_FLARE_Y) * exp(-abs(q.x) * TUNNEL_FLARE_X)
        * TUNNEL_FLARE_GAIN;
    let core_col = TUNNEL_WHITE * core_white + core_halo_col * core_halo + core_halo_col * flare;
    col = col + core_col * core_gain;

    // Common finishing pass: vignette -> tonemap -> mode fade-in.
    let vig = clamp(vignette(input.uv, aspect, TUNNEL_VIGNETTE_STRENGTH), 0.0, 1.0);
    col = tonemap(col * vig);
    col = col * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(col, 1.0);
}
