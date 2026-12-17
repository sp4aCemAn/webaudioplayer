// Mode 1 — Warp Tunnel: an SDF raymarched tube whose wall is pushed inward by
// smooth Gaussian-blurred heat blobs driven by the audio spectrum. The wall is
// shaded with a restrained deep-navy → blue/cyan → magenta thermal palette and
// crossed by a few flowing anti-aliased contour curves. Mode-private symbols
// use the TUNNEL_ / tunnel_ prefix.
//
// Dev sliders:
//   u.mode_params[1] (defaults 1, 1, 1, 1):
//     .x warp      — inward deformation depth multiplier (0..2); 0 gives the
//                    smooth undeformed tube.
//     .y heat      — spatial frequency/scale of the heat field (0.05..3).
//     .z speed     — flow/crawl speed multiplier (0..3); 0 freezes motion.
//     .w curves    — curve brightness/intensity (0..2); 0 hides all curves.
//   u.extra_params[1] (defaults 1, 1, 0, 0):
//     .x size      — deformation/heat blob feature size (Gaussian width, 0.5..2.5).
//     .y sharpness — dent/ridge/curve sharpness/steepness (0.2..3).
//     .z/.w        — reserved, unused.
//
// Inward-only deformation: R(theta, z) = R0 - depth(heat) with a soft floor,
// so the wall can only dent toward the tube axis, never bulge past R0.

// ---------------------------------------------------------------------------
// Tunables
// ---------------------------------------------------------------------------

const TUNNEL_TAU: f32 = 6.283185307179586;

// --- Tube geometry & raymarch -------------------------------------------------
const TUNNEL_R0: f32 = 1.0;              // Undeformed tube radius.
const TUNNEL_MIN_RADIUS: f32 = 0.56;     // Smooth lower bound for dented radius.
const TUNNEL_SOFT_FLOOR: f32 = 0.06;     // Soft-max knee near TUNNEL_MIN_RADIUS.
const TUNNEL_INWARD_DEPTH: f32 = 0.38;   // Max inward depth at heat=1, warp=1.
const TUNNEL_DENT_GATE: f32 = 0.10;      // Smooth heat threshold below which wall stays at R0.
const TUNNEL_HEAT_SAT: f32 = 2.0;        // Soft saturation gain (dents stay smooth).
const TUNNEL_SHADING_BUMP: f32 = 4.5;    // Lighting-only exaggeration of dent normals.
const TUNNEL_THROAT_LENGTH: f32 = 4.0;   // Exponential inward-dent fade toward the throat.
const TUNNEL_COLOR_FADE_START: f32 = 2.8; // Far heat/curve fade begins (z).
const TUNNEL_COLOR_FADE_END: f32 = 5.5;   // Far throat fully calm and curve-free (z).
const TUNNEL_FAR_HEAT: f32 = 0.18;       // Calm uniform palette heat beyond the fade.
const TUNNEL_MAX_STEPS: i32 = 80;        // Sphere-trace step cap.
const TUNNEL_MAX_DISTANCE: f32 = 15.0;   // Give up past this distance (far glow).
const TUNNEL_STEP_SCALE: f32 = 0.85;     // Sphere-trace step fraction of SDF distance.
const TUNNEL_SURFACE_EPS: f32 = 0.0016;  // Hit threshold (scaled with distance).

// --- Camera -------------------------------------------------------------------
const TUNNEL_FOV_TAN: f32 = 0.58;        // tan(half vertical FOV).
const TUNNEL_SWAY: f32 = 0.025;           // Camera drift off the tube axis.
const TUNNEL_SWAY_SPEED_X: f32 = 0.31;
const TUNNEL_SWAY_SPEED_Y: f32 = 0.23;
const TUNNEL_SWAY2: f32 = 0.010;
const TUNNEL_ROLL: f32 = 0.045;          // Subtle bank angle (radians).
const TUNNEL_ROLL_SPEED: f32 = 0.17;

// --- Flow speed (distance units / second) -------------------------------------
const TUNNEL_IDLE_SPEED: f32 = 0.85;     // Calm idle crawl along the tube.
const TUNNEL_LEVEL_SPEED: f32 = 2.30;    // Flow from ∫level dt.
const TUNNEL_MID_SPEED: f32 = 0.85;      // Flow from ∫mid dt.

// --- Heat / deformation field -------------------------------------------------
const TUNNEL_HEAT_PERIOD: f32 = 12.0;    // Axial repeat length of the heat field.
const TUNNEL_LOBE_SIGMA_A: f32 = 0.070;  // Lobe angular sigma (turns) at size=1.
const TUNNEL_LOBE_SIGMA_Z: f32 = 3.40;   // Lobe axial sigma (world units) at size=1.
const TUNNEL_LOBE_GAIN: f32 = 1.15;      // Lobe sum gain.
const TUNNEL_LOBE_DRIFT_A: f32 = 0.024;  // Angular drift per lobe (turns / s).
const TUNNEL_LOBE_DRIFT_Z: f32 = 0.090;  // Axial drift per lobe (periods / s).
const TUNNEL_BASS_WARP: f32 = 0.20;      // Bass deepens inward dents.
const TUNNEL_BEAT_WARP: f32 = 0.28;      // Beat pulse deepens inward dents.
const TUNNEL_LEVEL_HEAT: f32 = 0.20;     // Level lifts heat field magnitude.
const TUNNEL_BASS_HEAT: f32 = 0.25;      // Bass lifts heat field magnitude.
const TUNNEL_BEAT_HEAT: f32 = 0.30;      // Beat lifts heat field magnitude.
const TUNNEL_SPEC_DEPTH: u32 = 32u;      // Angular spectrum samples (2 bins each).

// --- Crawling curves ----------------------------------------------------------
const TUNNEL_CURVE_BANDS: f32 = 1.6;     // Contour lines per unit of shaped heat.
const TUNNEL_CURVE_ANG: f32 = 3.0;       // Primary angular line count (integer).
const TUNNEL_CURVE_TWIST: f32 = 0.95;    // Helical twist along z (phase / unit).
const TUNNEL_CURVE_FLOW: f32 = 0.55;     // Extra crawl rate of curves (phase / s).
const TUNNEL_CURVE2_ANG: f32 = 2.0;      // Secondary angular line count (integer).
const TUNNEL_CURVE2_Z: f32 = 0.90;       // Secondary axial twist (phase / unit / heat scale).
const TUNNEL_CURVE_WIDTH: f32 = 0.008;   // Primary line half-width (phase units).
const TUNNEL_CURVE_WIDTH2: f32 = 0.0055; // Secondary line half-width.
const TUNNEL_CURVE_GAIN: f32 = 0.52;     // Primary curve brightness.
const TUNNEL_CURVE_GAIN2: f32 = 0.16;    // Secondary curve brightness.
const TUNNEL_CURVE_TREBLE: f32 = 0.30;   // Treble boosts curve glow.

// --- Lighting / palette -------------------------------------------------------
const TUNNEL_LIGHT1: vec3<f32> = vec3<f32>(0.55, 0.50, -0.65);
const TUNNEL_LIGHT2: vec3<f32> = vec3<f32>(-0.60, 0.30, -0.70);
const TUNNEL_H_DEEP: vec3<f32> = vec3<f32>(0.006, 0.011, 0.038);
const TUNNEL_H_INDIGO: vec3<f32> = vec3<f32>(0.028, 0.038, 0.172);
const TUNNEL_H_BLUE: vec3<f32> = vec3<f32>(0.025, 0.150, 0.530);
const TUNNEL_H_CYAN: vec3<f32> = vec3<f32>(0.046, 0.420, 0.680);
const TUNNEL_H_MAGENTA: vec3<f32> = vec3<f32>(0.500, 0.120, 0.520);
const TUNNEL_CYAN_LINE: vec3<f32> = vec3<f32>(0.32, 0.70, 0.95);
const TUNNEL_MAGENTA_LINE: vec3<f32> = vec3<f32>(0.72, 0.30, 0.68);
const TUNNEL_SPEC_COLOR: vec3<f32> = vec3<f32>(0.45, 0.68, 0.95);
const TUNNEL_CORE_COLOR: vec3<f32> = vec3<f32>(0.36, 0.60, 0.95);

// --- Atmosphere / finishing ---------------------------------------------------
const TUNNEL_BG_GLOW: vec3<f32> = vec3<f32>(0.018, 0.036, 0.100);
const TUNNEL_FAR_CORE_FALLOFF: f32 = 200.0;
const TUNNEL_FAR_HALO_FALLOFF: f32 = 42.0;
const TUNNEL_FOG_POWER: f32 = 2.2;
const TUNNEL_FOG_GAIN: f32 = 5.5;
const TUNNEL_VIGNETTE_STRENGTH: f32 = 0.42;

// ---------------------------------------------------------------------------
// Shared per-frame context
// ---------------------------------------------------------------------------

struct TunnelCtx {
    t: f32,            // Raw time.
    td: f32,           // Time scaled by speed (internal drift).
    flow: f32,         // Spatial scroll along z (already includes speed).
    warp: f32,         // Inward depth multiplier slider 0..2.
    heat_scale: f32,   // Spatial frequency slider 0.05..3.
    curves: f32,       // Curve intensity slider 0..2.
    size: f32,         // Blob feature size slider 0.5..2.5.
    sharpness: f32,    // Dent/ridge sharpness slider 0.2..3.
    level: f32,        // Gated audio bands (0 when idle).
    bass: f32,
    mid: f32,
    treble: f32,
    beat: f32,
    live: f32,         // Playback gate 0..1.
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
/// Returns vec3(value, d/da, d/dz_raw) so the geometry can build an analytic
/// gradient/normal and a proper distance estimate in the same pass.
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
    hs: f32,
    live: f32,
) -> vec3<f32> {
    let ca_w = fract(ca + TUNNEL_LOBE_DRIFT_A * td * drift);
    let cz_w = fract(cz + TUNNEL_LOBE_DRIFT_Z * td * drift);
    let da = fract(a - ca_w + 0.5) - 0.5;
    let dz = (fract(uz - cz_w + 0.5) - 0.5) * period_z;
    let spec = mix(0.45, tunnel_spec_angle(ca_w), live);
    let g = exp(-(da * da) / (sa * sa) - (dz * dz) / (sz * sz));
    let val = amp * spec * g;
    let d_da = val * (-2.0 * da / (sa * sa));
    let d_dz = val * (-2.0 * dz / (sz * sz)) * hs;
    return vec3<f32>(val, d_da, d_dz);
}

/// Smooth Gaussian-blurred heat field wrapped around the tube, softly saturated
/// to 0..1 (~0 where no lobe is present). `a` is angle in turns, `z_raw` is
/// world-space z along the tube. Returns vec3(heat, d heat/da, d heat/dz_raw).
fn tunnel_heat_grad(a: f32, z_raw: f32, ctx: TunnelCtx) -> vec3<f32> {
    let hs = ctx.heat_scale;
    let size = ctx.size;
    let zs = z_raw + ctx.flow;
    let uz = zs * hs / TUNNEL_HEAT_PERIOD;
    let period_z = TUNNEL_HEAT_PERIOD / hs;
    // Heat scale compresses the blobs sub-linearly so extreme settings stay
    // smooth enough for sphere tracing; size scales the Gaussian widths.
    let inv_sc = 1.0 / pow(max(hs, 1.0), 0.35);
    let sa = max(TUNNEL_LOBE_SIGMA_A * size * inv_sc, 0.042);
    let sz = max(TUNNEL_LOBE_SIGMA_Z * size * inv_sc, 0.30);

    // Keep the lobe sum comparable when low heat scale widens/overlaps them,
    // and damp large blobs / lift small ones with size.
    let norm = clamp(sqrt(hs), 0.35, 1.0) / sqrt(max(size, 0.25)) * TUNNEL_LOBE_GAIN;
    var lobe_sum = vec3<f32>(0.0);
    lobe_sum = lobe_sum + tunnel_lobe(a, uz, ctx.td, 0.06, 0.12, 0.90, 0.85, sa, sz, period_z, hs, ctx.live);
    lobe_sum = lobe_sum + tunnel_lobe(a, uz, ctx.td, 0.22, 0.56, -0.70, 0.70, sa, sz, period_z, hs, ctx.live);
    lobe_sum = lobe_sum + tunnel_lobe(a, uz, ctx.td, 0.41, 0.31, 1.20, 0.80, sa, sz, period_z, hs, ctx.live);
    lobe_sum = lobe_sum + tunnel_lobe(a, uz, ctx.td, 0.57, 0.78, -1.00, 0.72, sa, sz, period_z, hs, ctx.live);
    lobe_sum = lobe_sum + tunnel_lobe(a, uz, ctx.td, 0.73, 0.44, 0.60, 0.82, sa, sz, period_z, hs, ctx.live);
    lobe_sum = lobe_sum + tunnel_lobe(a, uz, ctx.td, 0.90, 0.90, -1.30, 0.66, sa, sz, period_z, hs, ctx.live);
    lobe_sum = lobe_sum * norm;

    // Gentle seamless undulation (integer angular frequencies, always >= 0),
    // with matching analytic derivatives.
    let p1 = TUNNEL_TAU * a * 2.0 + zs * 0.75 * hs + ctx.td * 0.30;
    let p2 = TUNNEL_TAU * a * 3.0 - zs * 1.05 * hs + ctx.td * 0.20 + 1.7;
    let p3 = TUNNEL_TAU * a * 1.0 + zs * 0.45 * hs - ctx.td * 0.24 + 0.6;
    let c1 = cos(p1);
    let c2 = cos(p2);
    let c3 = cos(p3);
    let wob = 0.050 * (0.5 + 0.5 * sin(p1))
        + 0.035 * (0.5 + 0.5 * sin(p2))
        + 0.035 * (0.5 + 0.5 * sin(p3));
    let wob_da = 0.050 * 0.5 * c1 * TUNNEL_TAU * 2.0
        + 0.035 * 0.5 * c2 * TUNNEL_TAU * 3.0
        + 0.035 * 0.5 * c3 * TUNNEL_TAU;
    let wob_dz = 0.050 * 0.5 * c1 * 0.75 * hs
        + 0.035 * 0.5 * c2 * (-1.05 * hs)
        + 0.035 * 0.5 * c3 * (0.45 * hs);
    let wob_gain = 0.70 + 0.50 * ctx.live;
    var raw = vec3<f32>(
        lobe_sum.x + wob * wob_gain,
        lobe_sum.y + wob_da * wob_gain,
        lobe_sum.z + wob_dz * wob_gain,
    );
    raw = raw * (1.0
        + TUNNEL_LEVEL_HEAT * ctx.level
        + TUNNEL_BASS_HEAT * ctx.bass
        + TUNNEL_BEAT_HEAT * ctx.beat);

    // Smooth saturation: rounded peaks, zero derivative ceiling, no hard clip.
    // Derivatives include the saturation factor exp(-TUNNEL_HEAT_SAT * raw).
    let raw_clamped = max(raw, vec3<f32>(0.0));
    let e = exp(-raw_clamped.x * TUNNEL_HEAT_SAT);
    let heat = 1.0 - e;
    let fac = select(0.0, e * TUNNEL_HEAT_SAT, raw.x > 0.0);
    return vec3<f32>(heat, fac * raw_clamped.y, fac * raw_clamped.z);
}

/// Scalar heat wrapper for colour/curve sampling.
fn tunnel_heat(a: f32, z_raw: f32, ctx: TunnelCtx) -> f32 {
    return tunnel_heat_grad(a, z_raw, ctx).x;
}

/// Sharpness-shaped dent profile: broader/flatter for sharpness < 1, narrower
/// and pointier for sharpness > 1. A small smooth gate keeps heat≈0 undeformed.
fn tunnel_dent(h01: f32, ctx: TunnelCtx) -> f32 {
    let s = clamp(h01, 0.0, 1.0);
    let gate = smoothstep(0.0, TUNNEL_DENT_GATE, s);
    return pow(s, ctx.sharpness) * gate;
}

/// Field sample: approximate signed distance (positive inside) plus gradient of
/// the implicit field, from which the inward-facing normal is derived.
struct TunnelField {
    dist: f32,
    grad: vec3<f32>,
};

/// Inward-only radial tube field R(theta, z) - r with an analytic gradient and
/// first-order distance estimate `(R - r) / |grad F|`. Deformation decays
/// exponentially toward the far throat so the central opening stays a smooth
/// clean tube (no occluding shard rings) while near/mid-wall dents stay crisp.
fn tunnel_field(p: vec3<f32>, ctx: TunnelCtx) -> TunnelField {
    let r = max(length(p.xy), 1e-4);
    let rhat = p.xy / r;
    let radial_in = vec3<f32>(-rhat, 0.0);
    if (ctx.warp <= 0.0001) {
        return TunnelField(TUNNEL_R0 - r, radial_in);
    }
    // Inside the guaranteed-clear cylinder r < MIN_RADIUS - SOFT_FLOOR the
    // wall can never be touched (R >= MIN_RADIUS); MIN - r is a safe lower
    // bound on distance and avoids the axis singularity entirely.
    if (r < TUNNEL_MIN_RADIUS - TUNNEL_SOFT_FLOOR) {
        return TunnelField(TUNNEL_MIN_RADIUS - r, radial_in);
    }

    let a = atan2(p.y, p.x) / TUNNEL_TAU + 0.5;
    let hgrad = tunnel_heat_grad(a, p.z, ctx);
    let h = clamp(hgrad.x, 0.0, 1.0);

    // Dent profile and d(dent)/dh.
    let gate = smoothstep(0.0, TUNNEL_DENT_GATE, h);
    let s_pow = pow(h, ctx.sharpness);
    let dent = s_pow * gate;
    var dgate = 0.0;
    if (h > 0.0 && h < TUNNEL_DENT_GATE) {
        let t = h / TUNNEL_DENT_GATE;
        dgate = (6.0 * t - 6.0 * t * t) / TUNNEL_DENT_GATE;
    }
    var ddent = 0.0;
    if (h > 1e-5) {
        ddent = ctx.sharpness * pow(h, ctx.sharpness - 1.0) * gate + s_pow * dgate;
    }

    // Exponential throat fade: gentle positive recovery slope that stays well
    // below the tube's R/z horizon, so deep dents never fold into shards.
    let throat = exp(-p.z / TUNNEL_THROAT_LENGTH);
    let dthroat_dz = -throat / TUNNEL_THROAT_LENGTH;

    let pulse = 1.0 + TUNNEL_BASS_WARP * ctx.bass + TUNNEL_BEAT_WARP * ctx.beat;
    // Small features and sharper peaks are scaled down so their slope stays
    // fold-free (no grazing dark shards) while still looking crisp.
    let base_amp = ctx.warp * TUNNEL_INWARD_DEPTH * pulse
        * min(ctx.size, 1.0) / sqrt(max(ctx.sharpness, 1.0));
    let amp = base_amp * throat;
    let inward = amp * dent;

    // Smooth lower floor: radius = softmax(R0 - inward, MIN_RADIUS).
    let over = TUNNEL_R0 - inward - TUNNEL_MIN_RADIUS;
    let root = sqrt(over * over + TUNNEL_SOFT_FLOOR * TUNNEL_SOFT_FLOOR);
    let radius = TUNNEL_MIN_RADIUS + 0.5 * (over + root);
    let floor_slope = 0.5 * (1.0 + over / max(root, 1e-5));

    // Analytic derivatives of radius wrt angle (turns) and world z.
    let d_in_da = amp * ddent * hgrad.y;
    let d_in_dz = base_amp * (throat * ddent * hgrad.z + dent * dthroat_dz);
    let dR_da = -floor_slope * d_in_da;
    let dR_dz = -floor_slope * d_in_dz;
    let dR_darc = dR_da / (TUNNEL_TAU * r);
    let g2 = dR_darc * dR_darc + dR_dz * dR_dz;
    let dist = (radius - r) / sqrt(1.0 + g2);

    // grad F = -rhat + (dR/darc) e_theta + (dR/dz) zhat.
    let e_theta = vec2<f32>(-rhat.y, rhat.x);
    let grad_xy = -rhat + e_theta * dR_darc;
    return TunnelField(dist, vec3<f32>(grad_xy.x, grad_xy.y, dR_dz));
}

/// Sphere-trace from `ro` along normalised `rd`. Returns hit distance or -1.0.
/// Uses the first-order SDF distance for fast convergence; any sign-crossing
/// overshoot from curvature is refined with a short secant search so hits
/// always land on the surface (no missed shards or dark crescents).
fn tunnel_raymarch(ro: vec3<f32>, rd: vec3<f32>, ctx: TunnelCtx) -> f32 {
    var t = 0.0;
    var prev_t = 0.0;
    var prev_d = 1.0;
    for (var i = 0; i < TUNNEL_MAX_STEPS; i = i + 1) {
        let p = ro + rd * t;
        let f = tunnel_field(p, ctx);
        let eps = TUNNEL_SURFACE_EPS * (0.6 + 0.10 * t);
        // In the guaranteed-clear inner cylinder the field value is only a
        // lower-bound step hint, not a surface hit (avoid false axis hits).
        let safe_inner = ctx.warp > 0.0001
            && length(p.xy) < TUNNEL_MIN_RADIUS - TUNNEL_SOFT_FLOOR;
        if (!safe_inner && f.dist <= eps) {
            if (f.dist >= 0.0) {
                return t;
            }
            var lo_t = prev_t;
            var lo_d = prev_d;
            var hi_t = t;
            var hi_d = f.dist;
            for (var j = 0; j < 3; j = j + 1) {
                let denom = max(lo_d - hi_d, 1e-5);
                let frac = clamp(lo_d / denom, 0.05, 0.95);
                let mid_t = mix(lo_t, hi_t, frac);
                let mid_d = tunnel_field(ro + rd * mid_t, ctx).dist;
                if (mid_d > 0.0) {
                    lo_t = mid_t;
                    lo_d = mid_d;
                } else {
                    hi_t = mid_t;
                    hi_d = mid_d;
                }
            }
            return mix(lo_t, hi_t, 0.5);
        }
        prev_t = t;
        prev_d = f.dist;
        t = t + max(f.dist * TUNNEL_STEP_SCALE, 0.004 + 0.003 * t);
        if (t > TUNNEL_MAX_DISTANCE) {
            break;
        }
    }
    return -1.0;
}

/// Inward-facing surface normal from the analytic field gradient.
fn tunnel_normal(p: vec3<f32>, ctx: TunnelCtx) -> vec3<f32> {
    let g = tunnel_field(p, ctx).grad;
    let len = length(g);
    return select(vec3<f32>(0.0, 0.0, -1.0), g / max(len, 1e-5), len > 1e-6);
}

/// Thermal heat-map palette: deep navy -> indigo -> blue -> cyan -> restrained
/// magenta accent (no white-hot blowout).
fn tunnel_heat_palette(h: f32) -> vec3<f32> {
    let x = clamp(h, 0.0, 1.0);
    var c = mix(TUNNEL_H_DEEP, TUNNEL_H_INDIGO, smoothstep(0.00, 0.30, x));
    c = mix(c, TUNNEL_H_BLUE, smoothstep(0.22, 0.55, x));
    c = mix(c, TUNNEL_H_CYAN, smoothstep(0.52, 0.82, x));
    c = mix(c, TUNNEL_H_MAGENTA, 0.62 * smoothstep(0.84, 1.00, x));
    return c;
}

/// Primary crawling contour phase (iso-lines of the shaped heat field with a
/// helical twist). Integer angular multiples keep the seam at a = 0/1 invisible.
fn tunnel_phase1(a: f32, zs: f32, heat: f32, td: f32) -> f32 {
    return heat * TUNNEL_CURVE_BANDS
        + a * TUNNEL_CURVE_ANG
        + zs * TUNNEL_CURVE_TWIST
        - td * TUNNEL_CURVE_FLOW;
}

/// Fainter secondary family of sparse helical ridge lines.
fn tunnel_phase2(a: f32, zs: f32, heat: f32, td: f32, hs: f32) -> f32 {
    return heat * (TUNNEL_CURVE_BANDS * 0.5)
        - a * TUNNEL_CURVE2_ANG
        + zs * TUNNEL_CURVE2_Z * hs
        + td * TUNNEL_CURVE_FLOW * 0.65;
}

/// Anti-aliased line coverage in phase space with analytic footprint `aa`
/// (half pixel footprint in phase units). Fades gracefully once under-sampled.
fn tunnel_curve_line(phase: f32, half_width: f32, aa: f32) -> f32 {
    let d = abs(fract(phase + 0.5) - 0.5);
    let w = max(half_width, aa * 0.75);
    let e = max(aa, 1e-4);
    let cover = 1.0 - smoothstep(w - e, w + e, d);
    let halo = exp(-(d * d) / (w * w * 7.0));
    let ratio = aa / max(half_width, 1e-4);
    let fade = 1.0 / (1.0 + ratio * ratio * 1.2);
    return (cover + 0.22 * halo) * fade;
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

    // --- Dev sliders (mode_params[1]: warp, heat, speed, curves; -----------
    //     extra_params[1]: size, sharpness) ----------------------------------
    let mp = u.mode_params[1];
    let ep = u.extra_params[1];
    let warp = clamp(tunnel_sane(mp.x, 1.0), 0.0, 2.0);
    let heat_scale = clamp(tunnel_sane(mp.y, 1.0), 0.05, 3.0);
    let speed = clamp(tunnel_sane(mp.z, 1.0), 0.0, 3.0);
    let curves = clamp(tunnel_sane(mp.w, 1.0), 0.0, 2.0);
    let size = clamp(tunnel_sane(ep.x, 1.0), 0.5, 2.5);
    let sharpness = clamp(tunnel_sane(ep.y, 1.0), 0.2, 3.0);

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
    ctx.size = size;
    ctx.sharpness = sharpness;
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
    let bg_gain = 1.0 + 0.45 * beat_l + 0.25 * level_l;
    let bg = backdrop(input.uv, aspect, TUNNEL_BG_GLOW * bg_gain);
    let ang = length(rd.xy) / max(rd.z, 0.05);
    let core = exp(-ang * ang * TUNNEL_FAR_CORE_FALLOFF);
    let halo = exp(-ang * ang * TUNNEL_FAR_HALO_FALLOFF);
    let glow_gain = 0.55 + 0.25 * level_l + 0.35 * bass_l + 0.45 * beat_l + 0.12 * mid_l;
    let glow_tint = mix(
        TUNNEL_H_BLUE,
        TUNNEL_H_MAGENTA,
        0.30 + 0.18 * sin(t * 0.23 + 0.7),
    );
    let far_glow = (TUNNEL_CORE_COLOR * core * 0.30 + glow_tint * halo * 0.10) * glow_gain;
    let far_col = bg + far_glow;

    // --- Raymarch the SDF tube ---------------------------------------------
    let hit_t = tunnel_raymarch(ro, rd, ctx);
    var col = far_col;

    if (hit_t > 0.0) {
        let p = ro + rd * hit_t;
        let n = tunnel_normal(p, ctx);
        let view_dir = -rd;
        // Lighting-only bump gain: exaggerate the tangential dent component
        // of the smooth analytic normal so dents read clearly as lit/shaded
        // folds without steepening the geometry itself.
        let rhat = p.xy / max(length(p.xy), 1e-4);
        let n0 = vec3<f32>(-rhat, 0.0);
        let n_tan = n - n0 * dot(n, n0);
        let n_lit = normalize(n0 + n_tan * TUNNEL_SHADING_BUMP);

        let r_hit = max(length(p.xy), 1e-4);
        let a = atan2(p.y, p.x) / TUNNEL_TAU + 0.5;
        let zs = p.z + ctx.flow;
        let heat_raw = tunnel_heat(a, p.z, ctx);
        let far_fade = smoothstep(TUNNEL_COLOR_FADE_START, TUNNEL_COLOR_FADE_END, p.z);
        let heat_c = tunnel_dent(heat_raw, ctx);
        // Palette uses the pre-gain thermal scale so colours stay calm while
        // the geometry dent saturates more strongly.
        let heat_pal = 1.0 - pow(1.0 - clamp(heat_raw, 0.0, 0.995), 1.0 / TUNNEL_HEAT_SAT);

        // Palette readout: heat variation calms to a uniform throat tone far
        // down the tube, so the central core is clean concentric depth glow
        // (no busy dark rings / shards). Audio lifts toward magenta accents.
        let heat_col = mix(heat_pal, TUNNEL_FAR_HEAT, far_fade);
        let hm = clamp(
            pow(heat_col, 0.90) * (0.92 + 0.14 * bass_l + 0.18 * beat_l + 0.08 * level_l),
            0.0,
            1.0,
        );
        let pal = tunnel_heat_palette(hm);

        // Interior lighting: a soft headlight keeps the smooth tube evenly
        // readable and makes inward dents show as lit/shaded folds; a side key
        // adds form, with a bounded emissive glow, low specular and fresnel rim.
        let l1 = normalize(TUNNEL_LIGHT1);
        let l2 = normalize(TUNNEL_LIGHT2);
        let nd_head = clamp(dot(n_lit, view_dir), 0.0, 1.0);
        let ndl1 = max(dot(n_lit, l1), 0.0);
        let ndl2 = max(dot(n_lit, l2), 0.0);
        let fres = pow(1.0 - nd_head, 3.0);

        let head_term = 0.22 * nd_head + 0.16 * pow(nd_head, 4.0);
        let diffuse = 0.09 + head_term + 1.15 * ndl1 + 0.85 * ndl2;
        let glow_hi = smoothstep(0.35, 0.95, hm);
        let body = pal * diffuse;
        let emissive = pal * (0.08 + 0.15 * glow_hi)
            * (0.90 + 0.14 * level_l + 0.20 * beat_l + 0.10 * bass_l);
        let half_vec = normalize(l1 + view_dir);
        let spec = TUNNEL_SPEC_COLOR
            * pow(max(dot(n_lit, half_vec), 0.0), 8.0) * 0.16;
        let rim_col = mix(
            TUNNEL_H_BLUE,
            TUNNEL_H_CYAN,
            0.5 + 0.5 * sin(TUNNEL_TAU * a * 2.0 + zs * 0.35),
        );
        let rim = rim_col * fres * (0.22 + 0.18 * treble_l + 0.12 * beat_l);

        col = body + emissive + spec + rim;

        // --- Crawling contour & ridge curves --------------------------------
        let facing = max(dot(rd, n), 0.25);
        let footprint = hit_t * (2.0 * TUNNEL_FOV_TAN) * px / facing;
        let fw_a = max(footprint / (TUNNEL_TAU * r_hit), 1e-4);
        let fw_z = max(footprint, 1e-4);

        let curve_far = 1.0 - smoothstep(TUNNEL_COLOR_FADE_START, TUNNEL_COLOR_FADE_END, p.z);
        if (curves > 0.001 && curve_far > 0.002) {
            // Neighbouring shaped-heat samples for an analytic phase footprint.
            let heat_a = tunnel_dent(tunnel_heat(a + fw_a, p.z, ctx), ctx);
            let heat_z = tunnel_dent(tunnel_heat(a, p.z + fw_z, ctx), ctx);

            let ph1 = tunnel_phase1(a, zs, heat_c, ctx.td);
            let ph1a = tunnel_phase1(a + fw_a, zs, heat_a, ctx.td);
            let ph1z = tunnel_phase1(a, zs + fw_z, heat_z, ctx.td);
            let aa1 = abs(ph1a - ph1) + abs(ph1z - ph1);

            let ph2 = tunnel_phase2(a, zs, heat_c, ctx.td, heat_scale);
            let ph2a = tunnel_phase2(a + fw_a, zs, heat_a, ctx.td, heat_scale);
            let ph2z = tunnel_phase2(a, zs + fw_z, heat_z, ctx.td, heat_scale);
            let aa2 = abs(ph2a - ph2) + abs(ph2z - ph2);

            let width_scale = clamp(1.0 / sqrt(max(sharpness, 0.05)), 0.75, 1.5);
            let sharpen = 1.0 - 0.15 * treble_l;
            let line1 = tunnel_curve_line(
                ph1, TUNNEL_CURVE_WIDTH * width_scale * sharpen, aa1,
            );
            let line2 = tunnel_curve_line(
                ph2, TUNNEL_CURVE_WIDTH2 * width_scale * sharpen, aa2,
            );

            let c1 = mix(TUNNEL_CYAN_LINE, TUNNEL_H_CYAN, 0.30 * hm);
            let c2 = mix(TUNNEL_MAGENTA_LINE, TUNNEL_H_INDIGO, 0.35 * hm);
            let curve_gain = curves * (1.0 + TUNNEL_CURVE_TREBLE * treble_l) * curve_far;
            let curve_boost = 0.85 + 0.20 * level_l + 0.30 * beat_l;
            col = col + c1 * line1 * TUNNEL_CURVE_GAIN * curve_gain * curve_boost;
            col = col + c2 * line2 * TUNNEL_CURVE_GAIN2 * curve_gain * curve_boost;
        }

        // Depth fog fades the far throat into the exact backdrop/far glow, so
        // hit/miss boundaries at the max distance are seamless (no shards).
        let fog = 1.0 - exp(-pow(hit_t / TUNNEL_MAX_DISTANCE, TUNNEL_FOG_POWER) * TUNNEL_FOG_GAIN);
        col = mix(col, far_col, clamp(fog, 0.0, 1.0));
    }

    // Common finishing pass: vignette -> tonemap -> mode fade-in.
    let vig = clamp(vignette(input.uv, aspect, TUNNEL_VIGNETTE_STRENGTH), 0.0, 1.0);
    col = tonemap(col * vig);
    col = col * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(col, 1.0);
}
