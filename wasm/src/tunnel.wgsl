// Mode 1 — Warp Tunnel: an SDF raymarched tube whose wall is organically
// warped inward/outward by a smooth Gaussian-blurred heat-map field driven by
// the audio spectrum. The wall is shaded with a thermal palette and crossed by
// flowing, anti-aliased contour/ridge curves. One sliders vector
// (`u.mode_params[1]`) controls warp, heat scale, flow speed and curve gain.
// Mode-private symbols use the TUNNEL_ / tunnel_ prefix.

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

const TUNNEL_TAU: f32 = 6.283185307179586;

// --- Tube geometry & raymarch -------------------------------------------------
const TUNNEL_R0: f32 = 1.0;              // Undeformed tube radius.
const TUNNEL_MIN_RADIUS: f32 = 0.45;     // Safety floor for warped radius.
const TUNNEL_WARP_AMP: f32 = 0.36;       // Radius displacement at heat=1, warp=1.
const TUNNEL_HEAT_BIAS: f32 = 0.32;      // Heat value that leaves R = R0 (so +/-).
const TUNNEL_HEAT_WARP_MAX: f32 = 1.25;  // Soft ceiling on heat driving radius.
const TUNNEL_MAX_STEPS: i32 = 72;        // Sphere-trace step cap.
const TUNNEL_MAX_DISTANCE: f32 = 16.0;   // Give up past this distance (far glow).
const TUNNEL_STEP_SCALE: f32 = 0.75;     // Base step factor (scaled by warp Lipschitz).
const TUNNEL_SURFACE_EPS: f32 = 0.0018;  // Hit threshold (scaled with distance).
const TUNNEL_NORMAL_EPS: f32 = 0.0035;   // Tetrahedron normal offset.

// --- Camera -------------------------------------------------------------------
const TUNNEL_FOV_TAN: f32 = 0.58;        // tan(half vertical FOV).
const TUNNEL_SWAY: f32 = 0.17;           // Camera drift off the tube axis.
const TUNNEL_SWAY_SPEED_X: f32 = 0.31;
const TUNNEL_SWAY_SPEED_Y: f32 = 0.23;
const TUNNEL_SWAY2: f32 = 0.055;
const TUNNEL_ROLL: f32 = 0.045;          // Subtle bank angle (radians).
const TUNNEL_ROLL_SPEED: f32 = 0.17;

// --- Flow speed (distance units / second) -------------------------------------
const TUNNEL_IDLE_SPEED: f32 = 0.85;     // Calm idle crawl along the tube.
const TUNNEL_LEVEL_SPEED: f32 = 2.30;    // Flow from ∫level dt.
const TUNNEL_MID_SPEED: f32 = 0.85;      // Flow from ∫mid dt.

// --- Heat / deformation field -------------------------------------------------
const TUNNEL_HEAT_PERIOD: f32 = 4.0;     // Axial repeat length of the heat field.
const TUNNEL_HEAT_BASE: f32 = 0.09;      // Soft background level under the lobes.
const TUNNEL_LOBE_SIGMA_A: f32 = 0.065;  // Lobe angular sigma (turns).
const TUNNEL_LOBE_SIGMA_Z: f32 = 0.60;   // Lobe axial sigma (world units).
const TUNNEL_LOBE_GAIN: f32 = 1.45;      // Lobe sum gain.
const TUNNEL_LOBE_DRIFT_A: f32 = 0.028;  // Angular drift per lobe (turns / s).
const TUNNEL_LOBE_DRIFT_Z: f32 = 0.070;  // Axial drift per lobe (periods / s).
const TUNNEL_BASS_WARP: f32 = 0.55;      // Bass widens warped radius.
const TUNNEL_BEAT_WARP: f32 = 0.75;      // Beat pulse widens warped radius.
const TUNNEL_BASS_HEAT: f32 = 0.22;      // Bass lifts field magnitude.
const TUNNEL_BEAT_HEAT: f32 = 0.30;      // Beat lifts field magnitude.
const TUNNEL_SPEC_DEPTH: u32 = 32u;      // Angular spectrum samples (2 bins each).

// --- Crawling curves ----------------------------------------------------------
const TUNNEL_CURVE_BANDS: f32 = 6.0;     // Contour lines per unit of heat.
const TUNNEL_CURVE_ANG: f32 = 7.0;       // Primary angular line count (integer).
const TUNNEL_CURVE_TWIST: f32 = 1.80;    // Helical twist along z (phase / unit).
const TUNNEL_CURVE_FLOW: f32 = 0.90;     // Extra crawl rate of curves (phase / s).
const TUNNEL_CURVE2_ANG: f32 = 11.0;     // Secondary angular line count (integer).
const TUNNEL_CURVE2_Z: f32 = 3.20;       // Secondary axial twist (phase / unit / heat scale).
const TUNNEL_CURVE_WIDTH: f32 = 0.018;   // Primary line half-width (phase units).
const TUNNEL_CURVE_WIDTH2: f32 = 0.012;  // Secondary line half-width.
const TUNNEL_CURVE_GAIN: f32 = 1.55;     // Primary curve brightness.
const TUNNEL_CURVE_GAIN2: f32 = 0.70;    // Secondary curve brightness.
const TUNNEL_CURVE_TREBLE: f32 = 0.55;   // Treble boosts curve glow.

// --- Lighting / palette -------------------------------------------------------
const TUNNEL_LIGHT1: vec3<f32> = vec3<f32>(0.35, 0.55, -0.75);
const TUNNEL_LIGHT2: vec3<f32> = vec3<f32>(-0.55, -0.25, -0.80);
const TUNNEL_H_DEEP: vec3<f32> = vec3<f32>(0.012, 0.014, 0.065);
const TUNNEL_H_BLUE: vec3<f32> = vec3<f32>(0.030, 0.220, 0.720);
const TUNNEL_H_TEAL: vec3<f32> = vec3<f32>(0.040, 0.720, 0.860);
const TUNNEL_H_MAGENTA: vec3<f32> = vec3<f32>(0.820, 0.160, 0.720);
const TUNNEL_H_ORANGE: vec3<f32> = vec3<f32>(1.000, 0.440, 0.140);
const TUNNEL_H_WHITE: vec3<f32> = vec3<f32>(1.000, 0.950, 0.860);
const TUNNEL_CYAN_LINE: vec3<f32> = vec3<f32>(0.35, 0.95, 1.00);
const TUNNEL_MAGENTA_LINE: vec3<f32> = vec3<f32>(1.00, 0.35, 0.85);

// --- Atmosphere / finishing ---------------------------------------------------
const TUNNEL_BG_GLOW: vec3<f32> = vec3<f32>(0.020, 0.045, 0.120);
const TUNNEL_FAR_CORE_FALLOFF: f32 = 180.0;
const TUNNEL_FAR_HALO_FALLOFF: f32 = 42.0;
const TUNNEL_FOG_DENSITY: f32 = 0.050;
const TUNNEL_FOG_COLOR: vec3<f32> = vec3<f32>(0.010, 0.016, 0.048);
const TUNNEL_VIGNETTE_STRENGTH: f32 = 0.42;

// ---------------------------------------------------------------------------
// Shared per-frame context
// ---------------------------------------------------------------------------

struct TunnelCtx {
    t: f32,          // Raw time.
    td: f32,         // Time scaled by speed (internal drift).
    flow: f32,       // Spatial scroll along z (already includes speed).
    warp: f32,       // 0..2 slider.
    heat_scale: f32, // 0.05..3 slider.
    curves: f32,     // 0..2 slider.
    level: f32,      // Gated audio bands (0 when idle).
    bass: f32,
    mid: f32,
    treble: f32,
    beat: f32,
    live: f32,       // Playback gate 0..1.
};

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/// Replace non-finite slider values with a sane fallback.
fn tunnel_sane(v: f32, fallback: f32) -> f32 {
    return select(fallback, v, v == v && abs(v) < 1e20);
}

/// Smoothed angular spectrum sample (32 samples across the 64 log bins).
fn tunnel_spec_sample(sample: u32) -> f32 {
    let i = min(sample, TUNNEL_SPEC_DEPTH - 1u);
    let center = i * 2u;
    let lo = select(center - 1u, 0u, center == 0u);
    let hi = min(center + 1u, 63u);
    return 0.25 * spectrum_bin(lo) + 0.5 * spectrum_bin(center) + 0.25 * spectrum_bin(hi);
}

/// Smoothly interpolated periodic angular spectrum (angle in turns).
fn tunnel_spec_angle(angle_frac: f32) -> f32 {
    let pos = fract(angle_frac) * f32(TUNNEL_SPEC_DEPTH);
    let i0 = u32(floor(pos)) % TUNNEL_SPEC_DEPTH;
    let i1 = (i0 + 1u) % TUNNEL_SPEC_DEPTH;
    let ft = fract(pos);
    let s = ft * ft * (3.0 - 2.0 * ft);
    return mix(tunnel_spec_sample(i0), tunnel_spec_sample(i1), s);
}

/// One Gaussian heat lobe wrapped around the tube (angle in turns, `uz` in
/// axial period units). Amplitude follows the angular spectrum at the lobe.
fn tunnel_lobe(
    a: f32,
    uz: f32,
    td: f32,
    ca: f32,
    cz: f32,
    drift: f32,
    amp: f32,
    sa: f32,
    sz: f32,
    period_z: f32,
    live: f32,
) -> f32 {
    let ca_w = fract(ca + TUNNEL_LOBE_DRIFT_A * td * drift);
    let cz_w = fract(cz + TUNNEL_LOBE_DRIFT_Z * td * drift);
    let da = fract(a - ca_w + 0.5) - 0.5;
    let dz = (fract(uz - cz_w + 0.5) - 0.5) * period_z;
    let spec = mix(0.45, tunnel_spec_angle(ca_w), live);
    let g = exp(-(da * da) / (sa * sa) - (dz * dz) / (sz * sz));
    return amp * spec * g;
}

/// Smooth Gaussian-blurred heat field wrapped around the tube (roughly 0..1).
/// `a` is angle in turns, `z_raw` is world-space z along the tube.
fn tunnel_heat(a: f32, z_raw: f32, ctx: TunnelCtx) -> f32 {
    let hs = ctx.heat_scale;
    let zs = z_raw + ctx.flow;
    let uz = zs * hs / TUNNEL_HEAT_PERIOD;
    let period_z = TUNNEL_HEAT_PERIOD / hs;
    // Heat scale compresses the blobs sub-linearly so extreme settings stay
    // smooth enough for sphere tracing.
    let inv_sc = 1.0 / pow(max(hs, 1.0), 0.35);
    let sa = TUNNEL_LOBE_SIGMA_A * inv_sc;
    let sz = TUNNEL_LOBE_SIGMA_Z * inv_sc;

    // Keep the lobe sum comparable when low heat scale widens/overlaps them.
    let norm = clamp(sqrt(hs), 0.35, 1.0);
    var h = 0.0;
    h = h + tunnel_lobe(a, uz, ctx.td, 0.06, 0.12, 0.90, 0.85, sa, sz, period_z, ctx.live);
    h = h + tunnel_lobe(a, uz, ctx.td, 0.22, 0.56, -0.70, 0.70, sa, sz, period_z, ctx.live);
    h = h + tunnel_lobe(a, uz, ctx.td, 0.41, 0.31, 1.20, 0.80, sa, sz, period_z, ctx.live);
    h = h + tunnel_lobe(a, uz, ctx.td, 0.57, 0.78, -1.00, 0.72, sa, sz, period_z, ctx.live);
    h = h + tunnel_lobe(a, uz, ctx.td, 0.73, 0.44, 0.60, 0.82, sa, sz, period_z, ctx.live);
    h = h + tunnel_lobe(a, uz, ctx.td, 0.90, 0.90, -1.30, 0.66, sa, sz, period_z, ctx.live);
    h = h * norm * TUNNEL_LOBE_GAIN;

    // Gentle seamless sine octaves (integer angular frequencies).
    let wave = 0.045 * sin(TUNNEL_TAU * a * 2.0 + zs * 0.95 * hs + ctx.td * 0.35)
        + 0.030 * sin(TUNNEL_TAU * a * 3.0 - zs * 1.35 * hs + ctx.td * 0.22 + 1.7)
        + 0.035 * sin(TUNNEL_TAU * a * 1.0 + zs * 0.55 * hs - ctx.td * 0.28 + 0.6);
    h = h + TUNNEL_HEAT_BASE + wave * (0.85 + 0.5 * ctx.live);

    let boost = 1.0 + TUNNEL_BASS_HEAT * ctx.bass + TUNNEL_BEAT_HEAT * ctx.beat;
    return max(h * boost, 0.0);
}

/// Signed distance-ish field inside the tube: positive inside, shrinks to zero
/// at the warped wall. Warping is radial: R(theta, z) - r.
fn tunnel_map(p: vec3<f32>, ctx: TunnelCtx) -> f32 {
    let r = max(length(p.xy), 1e-4);
    if (ctx.warp <= 0.0001) {
        return TUNNEL_R0 - r;
    }
    let a = atan2(p.y, p.x) / TUNNEL_TAU + 0.5;
    let heat = min(tunnel_heat(a, p.z, ctx), TUNNEL_HEAT_WARP_MAX);
    let pulse = 1.0 + TUNNEL_BASS_WARP * ctx.bass + TUNNEL_BEAT_WARP * ctx.beat;
    let radius = TUNNEL_R0 + ctx.warp * (heat - TUNNEL_HEAT_BIAS) * TUNNEL_WARP_AMP * pulse;
    return max(radius, TUNNEL_MIN_RADIUS) - r;
}

/// Sphere-trace from `ro` along normalised `rd`. Returns hit distance or -1.0.
fn tunnel_raymarch(ro: vec3<f32>, rd: vec3<f32>, ctx: TunnelCtx) -> f32 {
    // Conservative Lipschitz shrink: higher warp / heat scale steepens the field.
    let lip = 1.0 + ctx.warp * (0.50 + 0.22 * ctx.heat_scale);
    let step_scale = TUNNEL_STEP_SCALE / lip;
    var t = 0.0;
    for (var i = 0; i < TUNNEL_MAX_STEPS; i = i + 1) {
        let p = ro + rd * t;
        let d = tunnel_map(p, ctx);
        let eps = TUNNEL_SURFACE_EPS * (0.6 + 0.10 * t);
        if (d < eps) {
            return t;
        }
        // Distance-growing minimum step prevents grazing rays from crawling
        // forever; the smooth tube tolerates the tiny overshoot.
        t = t + max(d * step_scale, 0.004 + 0.003 * t);
        if (t > TUNNEL_MAX_DISTANCE) {
            break;
        }
    }
    return -1.0;
}

/// Inward-facing surface normal from the SDF gradient (tetrahedron technique).
fn tunnel_normal(p: vec3<f32>, ctx: TunnelCtx) -> vec3<f32> {
    let h = TUNNEL_NORMAL_EPS;
    let k = vec2<f32>(1.0, -1.0);
    let g = k.xyy * tunnel_map(p + k.xyy * h, ctx)
        + k.yyx * tunnel_map(p + k.yyx * h, ctx)
        + k.yxy * tunnel_map(p + k.yxy * h, ctx)
        + k.xxx * tunnel_map(p + k.xxx * h, ctx);
    let len = length(g);
    return select(vec3<f32>(0.0, 0.0, 1.0), g / max(len, 1e-5), len > 1e-6);
}

/// Thermal heat-map palette: deep blue -> blue -> cyan/teal -> magenta ->
/// orange -> white-hot.
fn tunnel_heat_palette(h: f32) -> vec3<f32> {
    let x = clamp(h, 0.0, 1.0);
    var c = mix(TUNNEL_H_DEEP, TUNNEL_H_BLUE, smoothstep(0.00, 0.24, x));
    c = mix(c, TUNNEL_H_TEAL, smoothstep(0.20, 0.46, x));
    c = mix(c, TUNNEL_H_MAGENTA, smoothstep(0.44, 0.68, x));
    c = mix(c, TUNNEL_H_ORANGE, smoothstep(0.66, 0.86, x));
    c = mix(c, TUNNEL_H_WHITE, smoothstep(0.84, 1.00, x));
    return c;
}

/// Primary crawling contour phase (iso-lines of the heat field with a helical
/// twist). Integer angular multiples keep the seam at a = 0/1 invisible.
fn tunnel_phase1(a: f32, zs: f32, heat: f32, td: f32) -> f32 {
    return heat * TUNNEL_CURVE_BANDS
        + a * TUNNEL_CURVE_ANG
        + zs * TUNNEL_CURVE_TWIST
        - td * TUNNEL_CURVE_FLOW;
}

/// Fainter secondary family of helical ridge lines.
fn tunnel_phase2(a: f32, zs: f32, heat: f32, td: f32, hs: f32) -> f32 {
    return heat * (TUNNEL_CURVE_BANDS * 0.55)
        - a * TUNNEL_CURVE2_ANG
        + zs * TUNNEL_CURVE2_Z * hs
        + td * TUNNEL_CURVE_FLOW * 0.7;
}

/// Anti-aliased line coverage in phase space with analytic footprint `aa`
/// (half pixel footprint in phase units). Fades gracefully once under-sampled.
fn tunnel_curve_line(phase: f32, half_width: f32, aa: f32) -> f32 {
    let d = abs(fract(phase + 0.5) - 0.5);
    let w = max(half_width, aa * 0.7);
    let e = max(aa, 1e-4);
    let cover = 1.0 - smoothstep(w - e, w + e, d);
    let halo = exp(-(d * d) / (half_width * half_width * 7.0));
    let ratio = aa / max(half_width, 1e-4);
    let fade = 1.0 / (1.0 + ratio * ratio * 1.5);
    return (cover + 0.25 * halo) * fade;
}

// ---------------------------------------------------------------------------
// Fragment (entry point: fs_tunnel)
// ---------------------------------------------------------------------------

@fragment
fn fs_tunnel(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.resolution.x / max(u.resolution.y, 1.0), 0.0001);
    let px = max(1.0 / max(u.resolution.y, 1.0), 1e-5);
    let t = u.time;

    // --- Audio (gated by playback so idle rests calmly) ---------------------
    let live = clamp(u.params.z, 0.0, 1.0);
    let level_l = clamp(u.audio.x, 0.0, 1.0) * live;
    let bass_l = clamp(u.audio.y, 0.0, 1.0) * live;
    let mid_l = clamp(u.audio.z, 0.0, 1.0) * live;
    let treble_l = clamp(u.audio.w, 0.0, 1.0) * live;
    let beat_l = clamp(u.params.y, 0.0, 1.0) * live;

    // --- Dev sliders (u.mode_params[1]: warp, heat scale, speed, curves) ----
    let mp = u.mode_params[1];
    let warp = clamp(tunnel_sane(mp.x, 1.0), 0.0, 2.0);
    let heat_scale = clamp(tunnel_sane(mp.y, 1.0), 0.05, 3.0);
    let speed = clamp(tunnel_sane(mp.z, 1.0), 0.0, 3.0);
    let curves = clamp(tunnel_sane(mp.w, 1.0), 0.0, 2.0);

    // Smooth monotonic scroll along the tube (idle drift + ∫level + ∫mid).
    let flow = (t * TUNNEL_IDLE_SPEED
        + (u.misc.x * TUNNEL_LEVEL_SPEED + u.misc.y * TUNNEL_MID_SPEED) * live) * speed;

    var ctx: TunnelCtx;
    ctx.t = t;
    ctx.td = t * speed;
    ctx.flow = flow;
    ctx.warp = warp;
    ctx.heat_scale = heat_scale;
    ctx.curves = curves;
    ctx.level = level_l;
    ctx.bass = bass_l;
    ctx.mid = mid_l;
    ctx.treble = treble_l;
    ctx.beat = beat_l;
    ctx.live = live;

    // --- Camera inside the tube --------------------------------------------
    let sway = vec3<f32>(
        sin(t * TUNNEL_SWAY_SPEED_X) * TUNNEL_SWAY
            + sin(t * TUNNEL_SWAY_SPEED_Y * 0.55 + 1.3) * TUNNEL_SWAY2,
        cos(t * TUNNEL_SWAY_SPEED_Y) * TUNNEL_SWAY * 0.8,
        0.0,
    );
    let ro = sway;

    var q = vec2<f32>((input.uv.x - 0.5) * aspect, input.uv.y - 0.5);
    let roll = TUNNEL_ROLL * sin(t * TUNNEL_ROLL_SPEED);
    let cr = cos(roll);
    let sr = sin(roll);
    q = vec2<f32>(q.x * cr - q.y * sr, q.x * sr + q.y * cr);
    let rd = normalize(vec3<f32>(
        q.x * 2.0 * TUNNEL_FOV_TAN,
        q.y * 2.0 * TUNNEL_FOV_TAN,
        1.0,
    ));

    // --- Far-end glow & backdrop -------------------------------------------
    let bg_gain = 1.0 + 0.5 * beat_l + 0.3 * level_l;
    let bg = backdrop(input.uv, aspect, TUNNEL_BG_GLOW * bg_gain);
    let ang = length(rd.xy) / max(rd.z, 0.05);
    let core = exp(-ang * ang * TUNNEL_FAR_CORE_FALLOFF);
    let halo = exp(-ang * ang * TUNNEL_FAR_HALO_FALLOFF);
    let glow_gain = 0.55 + 0.30 * level_l + 0.45 * bass_l + 0.65 * beat_l + 0.15 * mid_l;
    let glow_tint = mix(
        TUNNEL_H_TEAL,
        TUNNEL_H_MAGENTA,
        0.25 + 0.20 * sin(t * 0.23 + 0.7),
    );
    let far_glow = (TUNNEL_H_WHITE * core * 0.65 + glow_tint * halo * 0.16) * glow_gain;
    let far_col = bg + far_glow;

    // --- Raymarch the SDF tube ---------------------------------------------
    let hit_t = tunnel_raymarch(ro, rd, ctx);
    var col = far_col;

    if (hit_t > 0.0) {
        let p = ro + rd * hit_t;
        let n = tunnel_normal(p, ctx);
        let view_dir = -rd;

        let r_hit = max(length(p.xy), 1e-4);
        let a = atan2(p.y, p.x) / TUNNEL_TAU + 0.5;
        let zs = p.z + ctx.flow;
        let heat = tunnel_heat(a, p.z, ctx);

        // Audio lifts the heat-map readout so peaks run white-hot.
        let hm = 1.0 - exp(-heat * (1.15 + 0.15 * bass_l + 0.15 * beat_l));
        let pal = tunnel_heat_palette(hm);

        // Simple interior lighting: key + cool fill + fresnel rim + emissive.
        let l1 = normalize(TUNNEL_LIGHT1);
        let l2 = normalize(TUNNEL_LIGHT2);
        let ndl1 = max(dot(n, l1), 0.0);
        let ndl2 = max(dot(n, l2), 0.0);
        let fres = pow(1.0 - clamp(dot(n, view_dir), 0.0, 1.0), 3.0);

        let body = pal * (0.30 + 0.50 * ndl1 + 0.16 * ndl2);
        let glow_hi = smoothstep(0.30, 0.92, hm);
        let emissive = pal * (0.24 + 0.78 * glow_hi)
            * (0.75 + 0.25 * level_l + 0.40 * beat_l + 0.15 * bass_l);
        let half_vec = normalize(l1 + view_dir);
        let spec = TUNNEL_H_WHITE
            * pow(max(dot(n, half_vec), 0.0), 28.0) * 0.35;
        let rim_col = mix(TUNNEL_H_TEAL, TUNNEL_H_MAGENTA, 0.5 + 0.5 * sin(TUNNEL_TAU * a * 2.0 + zs * 0.4));
        let rim = rim_col * fres * (0.35 + 0.50 * treble_l + 0.25 * beat_l);

        col = body + emissive + spec + rim;

        // --- Crawling contour & ridge curves --------------------------------
        let facing = max(dot(rd, n), 0.20);
        let footprint = hit_t * (2.0 * TUNNEL_FOV_TAN) * px / facing;
        let fw_a = max(footprint / (TUNNEL_TAU * r_hit), 1e-4);
        let fw_z = max(footprint, 1e-4);

        if (curves > 0.001) {
            // Neighbouring heat samples for an analytic phase footprint.
            let heat_a = tunnel_heat(a + fw_a, p.z, ctx);
            let heat_z = tunnel_heat(a, p.z + fw_z, ctx);

            let ph1 = tunnel_phase1(a, zs, heat, ctx.td);
            let ph1a = tunnel_phase1(a + fw_a, zs, heat_a, ctx.td);
            let ph1z = tunnel_phase1(a, zs + fw_z, heat_z, ctx.td);
            let aa1 = abs(ph1a - ph1) + abs(ph1z - ph1);

            let ph2 = tunnel_phase2(a, zs, heat, ctx.td, heat_scale);
            let ph2a = tunnel_phase2(a + fw_a, zs, heat_a, ctx.td, heat_scale);
            let ph2z = tunnel_phase2(a, zs + fw_z, heat_z, ctx.td, heat_scale);
            let aa2 = abs(ph2a - ph2) + abs(ph2z - ph2);

            let sharpen = 1.0 - 0.30 * treble_l;
            let line1 = tunnel_curve_line(ph1, TUNNEL_CURVE_WIDTH * sharpen, aa1);
            let line2 = tunnel_curve_line(ph2, TUNNEL_CURVE_WIDTH2 * sharpen, aa2);

            let c1 = mix(TUNNEL_CYAN_LINE, TUNNEL_H_WHITE, 0.25 + 0.50 * hm);
            let c2 = mix(TUNNEL_MAGENTA_LINE, TUNNEL_H_TEAL, 0.25 + 0.5 * hm);
            let curve_gain = curves * (1.0 + TUNNEL_CURVE_TREBLE * treble_l);
            let curve_boost = 0.80 + 0.35 * level_l + 0.55 * beat_l;
            col = col + c1 * line1 * TUNNEL_CURVE_GAIN * curve_gain * curve_boost;
            col = col + c2 * line2 * TUNNEL_CURVE_GAIN2 * curve_gain * curve_boost;
        }

        // Depth fog blends the far throat into the glowing core.
        let fog = 1.0 - exp(-hit_t * TUNNEL_FOG_DENSITY);
        let fog_target = TUNNEL_FOG_COLOR + far_glow * 0.45;
        col = mix(col, fog_target, clamp(fog, 0.0, 0.85));
    }

    // Common finishing pass: vignette -> tonemap -> mode fade-in.
    let vig = clamp(vignette(input.uv, aspect, TUNNEL_VIGNETTE_STRENGTH), 0.0, 1.0);
    col = tonemap(col * vig);
    col = col * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(col, 1.0);
}
