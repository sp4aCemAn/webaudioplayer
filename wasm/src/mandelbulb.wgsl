// Mode 0 — rotating Mandelbulb: raymarched signed distance field.
//
// The scene is drawn by a full-screen triangle whose fragment shader casts one
// camera ray per pixel, sphere-traces it against a Mandelbulb distance
// estimator, and shades the hit. With all audio inputs at zero this reduces to
// the original power-8 Mandelbulb look; audio also morphs the bulb's
// proportions directly in the SDF domain: dynamic triplex power, anisotropic
// stretch/squeeze, an XZ twist along height and a sine domain wobble (bass
// sustains the wobble, beat gives a sharp morph pulse, mid/treble add shape
// character). Audio additionally adds rotation energy, a bass scale pulse, a beat
// camera push-in, rim/glow boosts and a body colour shift.
//
// Units: the Mandelbulb is centred at the origin with a radius of roughly 1.2.
// All colours are linear-space values; the GPU performs linear -> sRGB on write.
//
// Dev sliders (u.mode_params[0], defaults 8 / 1 / 1 / 2.9):
//   .x power  — base triplex exponent in the dynamic power formula (clamped >= 1);
//               audio bass/beat/mid/treble offsets still add on top.
//   .y spin   — multiplier on object spin/tumble AND the audio rotation boost
//               (u.misc.x); 0 freezes the object (camera orbit is separate).
//   .z morph  — multiplier on all audio-driven SDF morphology (dynamic power
//               offsets, anisotropic stretch/squeeze, twist, wobble, and the DE
//               damping derived from them); 0 leaves the static bulb shape.
//               The bass scale pulse and beat camera push-in are separate.
//   .w camera — base orbit radius replacing BULB_CAMERA_DISTANCE (clamped >= 1),
//               still multiplied by portrait fit and beat push-in.
// At default values every expression reduces to the original constants.

// ---------------------------------------------------------------------------
// Tunable constants (mode-private: BULB_ prefix)
// ---------------------------------------------------------------------------

// --- Mandelbulb SDF ---------------------------------------------------------
// Default triplex exponent; overridden live by mode_params[0].x (power slider).
const BULB_MANDELBULB_POWER: f32 = 8.0;
const BULB_MAX_ITERATIONS: i32 = 8; // Fractal iterations per distance estimate.
const BULB_ESCAPE_RADIUS: f32 = 2.0; // Bail-out radius of the triplex iteration.

// --- Audio-driven morphology (proportions) ----------------------------------
// Every term is zero (or an identity transform) when all audio inputs are 0,
// so silence falls back to the power-8 Mandelbulb above.
// Dynamic triplex power: base + bass/beat/mid/treble offsets, clamped to a
// safe range. Bass/beat raise the power (spikier lobes); mid lowers it
// (blobbier, rounder bulb); treble adds a little crisp detail.
const BULB_POWER_MIN: f32 = 4.5;
const BULB_POWER_MAX: f32 = 13.0;
const BULB_BASS_POWER: f32 = 1.8;
const BULB_BEAT_POWER: f32 = 2.4;
const BULB_MID_POWER: f32 = -1.0;
const BULB_TREBLE_POWER: f32 = 0.5;

// Anisotropic stretch/squash: stretch Y while squeezing XZ on bass/beat, and
// let mid skew X against Z for an asymmetric silhouette. Per-axis domain
// scales are clamped so the shape never collapses; the SDF distance is scaled
// by the smallest axis scale to stay conservative for sphere tracing.
const BULB_STRETCH_BASS_Y: f32 = 0.22;
const BULB_STRETCH_BEAT_Y: f32 = 0.26;
const BULB_SQUEEZE_BASS_XZ: f32 = 0.10;
const BULB_SQUEEZE_BEAT_XZ: f32 = 0.12;
const BULB_ASYMMETRY_MID: f32 = 0.10;
const BULB_SCALE_MIN: f32 = 0.65;

// Twist: rotate the XZ cross-section around Y by p.y * twist, with a slow
// time wobble so sustained audio keeps swirling. Clamped to a maximum shear.
const BULB_TWIST_BASS: f32 = 0.55;
const BULB_TWIST_BEAT: f32 = 0.85;
const BULB_TWIST_MID: f32 = 0.30;
const BULB_TWIST_TIME_SPEED: f32 = 1.7;
const BULB_TWIST_TIME_AMOUNT: f32 = 0.20;
const BULB_TWIST_MAX: f32 = 1.1;
const BULB_TWIST_DE_DAMP: f32 = 0.45; // Conservative DE shrink per rad of twist.

// Domain wobble/ripple: p += amp * sin(freq * p + phase) per axis, with a
// drifting phase. Amplitude blends all four bands; zero at silence.
const BULB_WOBBLE_BASS: f32 = 0.035;
const BULB_WOBBLE_BEAT: f32 = 0.045;
const BULB_WOBBLE_LEVEL: f32 = 0.015;
const BULB_WOBBLE_TREBLE: f32 = 0.012;
const BULB_WOBBLE_FREQ: f32 = 3.2;
const BULB_WOBBLE_SPEED: f32 = 2.3;
const BULB_WOBBLE_DAMP: f32 = 0.6; // Conservative DE shrink for the warp Lipschitz bound.

// --- Sphere tracing ---------------------------------------------------------
const BULB_MAX_STEPS: i32 = 96; // Max march steps per ray.
const BULB_MAX_DISTANCE: f32 = 12.0; // Give up and return the background past this t.
const BULB_STEP_SCALE: f32 = 0.9; // Conservative step factor.
const BULB_SURFACE_EPSILON: f32 = 0.001; // Hit threshold (relative to distance t).
const BULB_NORMAL_EPSILON: f32 = 0.0015; // SDF gradient sample offset for normals.

// --- Camera -----------------------------------------------------------------
const BULB_FOV: f32 = 0.9; // Vertical field of view in radians.
const BULB_CAMERA_DISTANCE: f32 = 2.9; // Orbit radius around the origin.
const BULB_CAMERA_PORTRAIT_FIT: f32 = 1.0; // Pull camera back on narrow canvases.
const BULB_CAMERA_ELEVATION: f32 = 0.28; // Base camera height angle (radians).
const BULB_CAMERA_TARGET: vec3<f32> = vec3<f32>(0.0, 0.0, 0.0);
const BULB_ORBIT_SPEED: f32 = 0.35; // Radians/second the camera orbits the bulb.
const BULB_ORBIT_BOB: f32 = 0.10; // How much the camera height drifts up/down.
const BULB_ORBIT_BOB_SPEED: f32 = 0.21;

// --- Object rotation (in the SDF domain) ------------------------------------
const BULB_OBJECT_SPIN_SPEED: f32 = 0.5; // Radians/second spin around Y.
const BULB_OBJECT_TUMBLE_SPEED: f32 = 0.17; // Slower tilt around X.

// --- Lighting & shading -----------------------------------------------------
const BULB_LIGHT_DIRECTION: vec3<f32> = vec3<f32>(0.55, 0.72, 0.42);
const BULB_LIGHT_COLOR: vec3<f32> = vec3<f32>(1.0, 0.92, 0.80);
const BULB_RIM_COLOR: vec3<f32> = vec3<f32>(0.22, 0.58, 1.0);
const BULB_RIM_INTENSITY: f32 = 0.85;
const BULB_SPECULAR_POWER: f32 = 36.0;
const BULB_SPECULAR_INTENSITY: f32 = 0.55;
const BULB_AMBIENT_SKY: vec3<f32> = vec3<f32>(0.10, 0.14, 0.24);
const BULB_AMBIENT_GROUND: vec3<f32> = vec3<f32>(0.03, 0.025, 0.02);

// Surface palette: warm copper/gold body that picks up a cool rim/fill.
const BULB_SURFACE_DARK: vec3<f32> = vec3<f32>(0.45, 0.13, 0.06);
const BULB_SURFACE_LIGHT: vec3<f32> = vec3<f32>(0.98, 0.66, 0.28);

// --- Ambient occlusion & soft shadows ---------------------------------------
const BULB_AO_SAMPLES: i32 = 4;
const BULB_AO_DISTANCE: f32 = 0.25;
const BULB_AO_STRENGTH: f32 = 2.2;
const BULB_SHADOW_STEPS: i32 = 16;
const BULB_SHADOW_SOFTNESS: f32 = 14.0;
const BULB_SHADOW_MIN_STEP: f32 = 0.02;

// --- Atmosphere / background ------------------------------------------------
const BULB_BG_GLOW: vec3<f32> = vec3<f32>(0.07, 0.12, 0.26);
const BULB_FOG_COLOR: vec3<f32> = vec3<f32>(0.015, 0.022, 0.055);
const BULB_FOG_DENSITY: f32 = 0.055;
const BULB_VIGNETTE_STRENGTH: f32 = 0.45;

// ---------------------------------------------------------------------------
// Signed distance field
// ---------------------------------------------------------------------------

/// Rotate a vector around the Y axis by `angle` radians.
fn bulb_rotate_y(v: vec3<f32>, angle: f32) -> vec3<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return vec3<f32>(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
}

/// Rotate a vector around the X axis by `angle` radians.
fn bulb_rotate_x(v: vec3<f32>, angle: f32) -> vec3<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return vec3<f32>(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
}

/// Mandelbulb distance estimator with audio-driven triplex power.
///
/// Audio reactivity: the domain point is divided by 1 + 0.06 * bass (scale
/// pulse) and the Y spin is boosted by the audio-integrated rotation misc.x.
/// The domain is then morphed by an anisotropic stretch/squash, an XZ twist
/// along height and a sine wobble, and the triplex exponent itself shifts with
/// bass/beat/mid/treble. The returned distance is damped conservatively for
/// the domain transforms so sphere tracing stays stable. With audio at zero
/// every morph term vanishes and this is the original estimator.
fn bulb_mandelbulb_de(p_world: vec3<f32>) -> f32 {
    let level = clamp(u.audio.x, 0.0, 1.0);
    let bass = clamp(u.audio.y, 0.0, 1.0);
    let mid = clamp(u.audio.z, 0.0, 1.0);
    let treble = clamp(u.audio.w, 0.0, 1.0);
    let beat = clamp(u.params.y, 0.0, 1.0);

    // Dev sliders for mode 0 (defaults: power 8, spin 1, morph 1, camera 2.9).
    let power_param = max(u.mode_params[0].x, 1.0);
    let spin = max(u.mode_params[0].y, 0.0);
    let morph = max(u.mode_params[0].z, 0.0);

    let scale_pulse = 1.0 + 0.06 * bass;
    let p_scaled = p_world / scale_pulse;

    // Spin about Y, plus a slower tumble about X so more of the bulb is seen.
    // The spin slider scales the object rotation (including the audio boost);
    // 0 freezes the object while the camera keeps orbiting.
    let p_spun = bulb_rotate_y(
        p_scaled,
        u.time * BULB_OBJECT_SPIN_SPEED * spin + u.misc.x * 0.6 * spin,
    );
    var p = bulb_rotate_x(p_spun, u.time * BULB_OBJECT_TUMBLE_SPEED * spin);

    // Anisotropic stretch/squash: stretch Y on bass/beat, squeeze XZ, and let
    // mid skew X against Z. Squeezing the domain makes the bulb taller.
    let s_y = max(
        BULB_SCALE_MIN,
        1.0 + morph * (bass * BULB_STRETCH_BASS_Y + beat * BULB_STRETCH_BEAT_Y),
    );
    let s_xz = 1.0 - morph * (bass * BULB_SQUEEZE_BASS_XZ + beat * BULB_SQUEEZE_BEAT_XZ);
    let s_x = max(BULB_SCALE_MIN, s_xz + morph * mid * BULB_ASYMMETRY_MID);
    let s_z = max(BULB_SCALE_MIN, s_xz - morph * mid * BULB_ASYMMETRY_MID);
    p = vec3<f32>(p.x / s_x, p.y / s_y, p.z / s_z);

    // Twist the XZ cross-section proportional to height.
    let twist_osc = 1.0 + BULB_TWIST_TIME_AMOUNT * sin(u.time * BULB_TWIST_TIME_SPEED);
    let twist = clamp(
        morph * (bass * BULB_TWIST_BASS + beat * BULB_TWIST_BEAT + mid * BULB_TWIST_MID)
            * twist_osc,
        -BULB_TWIST_MAX,
        BULB_TWIST_MAX,
    );
    p = bulb_rotate_y(p, p.y * twist);

    // Sine domain wobble/ripple (amplitude is zero at silence).
    let wobble_amp = morph * (
        bass * BULB_WOBBLE_BASS
            + beat * BULB_WOBBLE_BEAT
            + level * BULB_WOBBLE_LEVEL
            + treble * BULB_WOBBLE_TREBLE
    );
    let wobble_phase = u.time * BULB_WOBBLE_SPEED;
    let wp = p;
    p = wp + wobble_amp * vec3<f32>(
        sin(wp.y * BULB_WOBBLE_FREQ + wobble_phase),
        sin(wp.z * BULB_WOBBLE_FREQ + wobble_phase * 1.3),
        sin(wp.x * BULB_WOBBLE_FREQ + wobble_phase * 0.7),
    );

    // Conservative distance damping for the non-rigid domain transforms.
    let min_scale = min(s_x, min(s_y, s_z));
    let wobble_lip = 1.0 + wobble_amp * BULB_WOBBLE_FREQ * BULB_WOBBLE_DAMP;
    let twist_lip = 1.0 + abs(twist) * BULB_TWIST_DE_DAMP;
    let de_scale = min_scale / (wobble_lip * twist_lip);

    // Dynamic triplex power: equals the power slider (default 8) at silence;
    // the morph slider scales the audio offsets. Clamp bounds widen if the
    // slider base sits outside the default safe range.
    let power_min = min(BULB_POWER_MIN, power_param);
    let power_max = max(BULB_POWER_MAX, power_param);
    let power = clamp(
        power_param
            + morph * (
                bass * BULB_BASS_POWER
                    + beat * BULB_BEAT_POWER
                    + mid * BULB_MID_POWER
                    + treble * BULB_TREBLE_POWER
            ),
        power_min,
        power_max,
    );

    // Triplex iteration: z -> z^power + p, tracking the derivative dr.
    var z = p;
    var dr = 1.0;

    for (var i = 0; i < BULB_MAX_ITERATIONS; i = i + 1) {
        let r = length(z);
        if (r > BULB_ESCAPE_RADIUS) {
            break;
        }
        let r_safe = max(r, 1e-6);
        // Spherical coordinates of z.
        let theta = acos(clamp(z.z / r_safe, -1.0, 1.0));
        let phi = atan2(z.y, z.x);

        let r_pow = pow(r_safe, power);
        // Derivative of z^power along the iteration: power * r^(power-1) * dr + 1.
        dr = r_pow * power * dr / r_safe + 1.0;

        let theta_p = theta * power;
        let phi_p = phi * power;
        let sin_theta = sin(theta_p);

        z = r_pow * vec3<f32>(
            sin_theta * cos(phi_p),
            sin_theta * sin(phi_p),
            cos(theta_p),
        ) + p;
    }

    // Final radius guards against log(0) / division by zero at the origin.
    let final_r = max(length(z), 1e-6);
    let dist = 0.5 * log(final_r) * final_r / max(dr, 1e-6) * de_scale;
    // Keep the estimate finite even for extreme parameter choices.
    return select(dist, 0.0, !(dist == dist));
}

// ---------------------------------------------------------------------------
// Sphere tracing & geometry helpers
// ---------------------------------------------------------------------------

/// March from `ro` along normalised `rd`. Returns hit distance or -1.0 on miss.
fn bulb_raymarch(ro: vec3<f32>, rd: vec3<f32>) -> f32 {
    var t = 0.0;
    for (var i = 0; i < BULB_MAX_STEPS; i = i + 1) {
        let p = ro + rd * t;
        let d = bulb_mandelbulb_de(p);

        // Relative epsilon gives more precision near the camera and cheaper
        // hits far away.
        if (d < BULB_SURFACE_EPSILON * max(t, 0.25)) {
            return t;
        }
        // Never step backwards or by zero, even if the DE returns a negative
        // value (which only happens inside the solid).
        t = t + max(d * BULB_STEP_SCALE, 0.0005);
        if (t > BULB_MAX_DISTANCE) {
            break;
        }
    }
    return -1.0;
}

/// Surface normal from the SDF gradient using the tetrahedron technique
/// (4 SDF samples instead of 6 for central differences).
fn bulb_calc_normal(p: vec3<f32>) -> vec3<f32> {
    let h = BULB_NORMAL_EPSILON;
    let k = vec2<f32>(1.0, -1.0);
    return normalize(
        k.xyy * bulb_mandelbulb_de(p + k.xyy * h)
        + k.yyx * bulb_mandelbulb_de(p + k.yyx * h)
        + k.yxy * bulb_mandelbulb_de(p + k.yxy * h)
        + k.xxx * bulb_mandelbulb_de(p + k.xxx * h)
    );
}

/// Cheap ambient occlusion by sampling the SDF a few times along the normal.
fn bulb_calc_ao(p: vec3<f32>, n: vec3<f32>) -> f32 {
    var occ = 0.0;
    var weight = 1.0;
    for (var i = 1; i <= BULB_AO_SAMPLES; i = i + 1) {
        let h = BULB_AO_DISTANCE * f32(i) / f32(BULB_AO_SAMPLES);
        let d = bulb_mandelbulb_de(p + n * h);
        occ += max(h - d, 0.0) * weight;
        weight *= 0.5;
    }
    return clamp(1.0 - BULB_AO_STRENGTH * occ, 0.0, 1.0);
}

/// Soft shadow along `rd` from `ro`, hardening as the ray approaches its target.
fn bulb_soft_shadow(ro: vec3<f32>, rd: vec3<f32>, mint: f32, maxt: f32) -> f32 {
    var res = 1.0;
    var t = mint;
    for (var i = 0; i < BULB_SHADOW_STEPS; i = i + 1) {
        let h = bulb_mandelbulb_de(ro + rd * t);
        if (h < 0.0008) {
            return 0.0;
        }
        res = min(res, BULB_SHADOW_SOFTNESS * h / t);
        t = t + clamp(h, BULB_SHADOW_MIN_STEP, 0.25);
        if (t > maxt) {
            break;
        }
    }
    return clamp(res, 0.0, 1.0);
}

// ---------------------------------------------------------------------------
// Fragment shader (entry point: fs_mandelbulb)
// ---------------------------------------------------------------------------

@fragment
fn fs_mandelbulb(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.resolution.x / max(u.resolution.y, 1.0), 0.0001);

    // Screen coordinates in [-1, 1], y pointing up, aspect-corrected so the
    // bulb stays round on wide or tall canvases.
    let ndc = input.uv * 2.0 - vec2<f32>(1.0, 1.0);
    let screen = vec2<f32>(ndc.x * aspect, ndc.y);

    // --- Orbit camera -------------------------------------------------------
    // The camera circles the origin and gently bobs up and down. On portrait
    // canvases (aspect < 1) pull the camera back proportionally. Beat pushes
    // the camera in slightly.
    let orbit_angle = u.time * BULB_ORBIT_SPEED;
    let elevation = BULB_CAMERA_ELEVATION + BULB_ORBIT_BOB * sin(u.time * BULB_ORBIT_BOB_SPEED);
    let cos_elev = cos(elevation);
    let beat = u.params.y;
    // Camera slider replaces the base orbit radius (clamped >= 1); portrait
    // fit and beat push-in still apply on top.
    let camera_distance = max(u.mode_params[0].w, 1.0);
    let fit_distance = camera_distance
        * max(1.0, BULB_CAMERA_PORTRAIT_FIT / aspect)
        * (1.0 - 0.03 * beat);
    let cam_origin = vec3<f32>(
        sin(orbit_angle) * fit_distance * cos_elev,
        sin(elevation) * fit_distance,
        cos(orbit_angle) * fit_distance * cos_elev,
    );

    // Camera basis (forward / right / up).
    let forward = normalize(BULB_CAMERA_TARGET - cam_origin);
    let world_up = vec3<f32>(0.0, 1.0, 0.0);
    let right = normalize(cross(forward, world_up));
    let up = cross(right, forward);

    // Perspective ray with vertical FOV; scaling x by aspect keeps pixels
    // square (no stretching on ultrawide or portrait canvases).
    let half_height = tan(BULB_FOV * 0.5);
    let ray_dir = normalize(
        forward
        + right * (screen.x * half_height)
        + up * (screen.y * half_height)
    );

    // Backdrop with an audio-reactive glow behind the bulb.
    let bg_glow = BULB_BG_GLOW * (1.0 + 2.0 * beat);
    let bg = backdrop(input.uv, aspect, bg_glow);

    // --- Raymarch -----------------------------------------------------------
    var color: vec3<f32>;
    let hit_t = bulb_raymarch(cam_origin, ray_dir);

    if (hit_t < 0.0) {
        color = bg;
    } else {
        let pos = cam_origin + ray_dir * hit_t;
        let normal = bulb_calc_normal(pos);
        let view_dir = -ray_dir;
        let light_dir = normalize(BULB_LIGHT_DIRECTION);

        // Warm body colour that shifts with the surface orientation. Mid
        // energy shifts the body toward a cool blue.
        let albedo_base = mix(
            BULB_SURFACE_DARK,
            BULB_SURFACE_LIGHT,
            smoothstep(-0.7, 0.85, normal.y),
        );
        let albedo = mix(albedo_base, vec3<f32>(0.3, 0.6, 1.0), 0.35 * u.audio.z);

        // Ambient occlusion and soft key-light shadow.
        let ao = bulb_calc_ao(pos, normal);
        let shadow = bulb_soft_shadow(pos + normal * 0.015, light_dir, 0.02, BULB_MAX_DISTANCE);

        // Lambert diffuse from the key light.
        let ndl = max(dot(normal, light_dir), 0.0);
        let diffuse = BULB_LIGHT_COLOR * ndl * shadow * 1.25;

        // Cool fill light from the opposite side for colour contrast.
        let fill_dir = normalize(vec3<f32>(-0.6, 0.25, -0.75));
        let fill = BULB_RIM_COLOR * max(dot(normal, fill_dir), 0.0) * 0.28 * ao;

        // Blinn-Phong specular highlight.
        let half_vec = normalize(light_dir + view_dir);
        let spec = pow(max(dot(normal, half_vec), 0.0), BULB_SPECULAR_POWER)
            * BULB_SPECULAR_INTENSITY * shadow * ao;

        // Fresnel-style rim light in a cool blue, boosted by treble.
        let fresnel = pow(1.0 - max(dot(normal, view_dir), 0.0), 3.0);
        let rim = BULB_RIM_COLOR * fresnel * BULB_RIM_INTENSITY
            * (1.0 + 1.5 * u.audio.w) * (0.35 + 0.65 * ao);

        // Hemisphere ambient: cool from above, warm/dark from below.
        let sky_mix = 0.5 + 0.5 * normal.y;
        let ambient = mix(BULB_AMBIENT_GROUND, BULB_AMBIENT_SKY, sky_mix) * ao;

        var lit = albedo * (ambient + diffuse + fill)
            + BULB_LIGHT_COLOR * spec
            + rim;

        // Subtle distance fog blends far parts into the backdrop.
        let fog = 1.0 - exp(-BULB_FOG_DENSITY * max(hit_t - fit_distance + 1.2, 0.0) * 2.0);
        lit = mix(lit, BULB_FOG_COLOR + bg * 0.5, clamp(fog, 0.0, 0.6));

        color = lit;
    }

    // Common finishing pass: vignette -> tonemap -> mode fade-in.
    let vig = clamp(vignette(input.uv, aspect, BULB_VIGNETTE_STRENGTH), 0.0, 1.0);
    color = tonemap(color * vig);
    color = color * smoothstep(0.0, 1.0, u.params.w);
    return vec4<f32>(color, 1.0);
}
