// Rotating Mandelbulb — raymarched signed distance field (SDF) demo.
//
// Everything interesting lives in this one file. The scene is drawn by a
// full-screen triangle whose fragment shader casts one camera ray per pixel,
// sphere-traces it against a Mandelbulb distance estimator, and shades the hit.
//
// If you want to experiment with SDFs:
//   1. Change `mandelbulb_de` (or add your own distance function).
//   2. Tweak the constants below (power, iteration count, colours, camera...).
//   3. Optional primitives can be combined with `min` (union), `max` (intersect)
//      or `smin` (smooth union) inside `map`.
//
// Units: the Mandelbulb is centred at the origin with a radius of roughly 1.2.
// The render target is sRGB, so all colours below are linear-space values; the
// GPU performs the linear -> sRGB conversion when writing the pixel.

// ---------------------------------------------------------------------------
// Tunable constants (mess around with these!)
// ---------------------------------------------------------------------------

// --- Mandelbulb SDF ---------------------------------------------------------
const MANDELBULB_POWER: f32 = 8.0; // Triplex exponent. Try 3, 4, 8, 9, 12...
const MAX_ITERATIONS: i32 = 8; // Fractal iterations per distance estimate.
const ESCAPE_RADIUS: f32 = 2.0; // Bail-out radius of the triplex iteration.

// --- Sphere tracing ---------------------------------------------------------
const MAX_STEPS: i32 = 96; // Max march steps per ray. Lower = faster, softer edges.
const MAX_DISTANCE: f32 = 12.0; // Give up and return the background past this t.
const STEP_SCALE: f32 = 0.9; // < 1 is safer/more conservative than the raw DE.
const SURFACE_EPSILON: f32 = 0.001; // Hit threshold (relative to distance t).
const NORMAL_EPSILON: f32 = 0.0015; // SDF gradient sample offset for normals.

// --- Camera -----------------------------------------------------------------
const FOV: f32 = 0.9; // Vertical field of view in radians (~52 degrees).
const CAMERA_DISTANCE: f32 = 2.9; // Orbit radius around the origin (landscape framing).
const CAMERA_PORTRAIT_FIT: f32 = 1.0; // On narrow canvases pull the camera back so
// the bulb still fits horizontally: effective distance = CAMERA_DISTANCE *
// max(1, CAMERA_PORTRAIT_FIT / aspect). Aspect >= 1 is unaffected.
const CAMERA_ELEVATION: f32 = 0.28; // Base camera height angle (radians).
const CAMERA_TARGET: vec3<f32> = vec3<f32>(0.0, 0.0, 0.0);
const ORBIT_SPEED: f32 = 0.35; // Radians/second the camera orbits the bulb.
const ORBIT_BOB: f32 = 0.10; // How much the camera height drifts up/down.
const ORBIT_BOB_SPEED: f32 = 0.21;

// --- Object rotation (in the SDF domain) ------------------------------------
const OBJECT_SPIN_SPEED: f32 = 0.5; // Radians/second spin around Y.
const OBJECT_TUMBLE_SPEED: f32 = 0.17; // Slower tilt around X.

// --- Lighting & shading -----------------------------------------------------
const LIGHT_DIRECTION: vec3<f32> = vec3<f32>(0.55, 0.72, 0.42);
const LIGHT_COLOR: vec3<f32> = vec3<f32>(1.0, 0.92, 0.80);
const RIM_COLOR: vec3<f32> = vec3<f32>(0.22, 0.58, 1.0);
const RIM_INTENSITY: f32 = 0.85;
const SPECULAR_POWER: f32 = 36.0;
const SPECULAR_INTENSITY: f32 = 0.55;
const AMBIENT_SKY: vec3<f32> = vec3<f32>(0.10, 0.14, 0.24);
const AMBIENT_GROUND: vec3<f32> = vec3<f32>(0.03, 0.025, 0.02);

// Surface palette: warm copper/gold body that picks up a cool rim/fill.
const SURFACE_DARK: vec3<f32> = vec3<f32>(0.45, 0.13, 0.06);
const SURFACE_LIGHT: vec3<f32> = vec3<f32>(0.98, 0.66, 0.28);

// --- Ambient occlusion & soft shadows ---------------------------------------
const AO_SAMPLES: i32 = 4; // Extra SDF samples along the normal.
const AO_DISTANCE: f32 = 0.25;
const AO_STRENGTH: f32 = 2.2;
const SHADOW_STEPS: i32 = 16; // Set to 0-ish via MIN for faster frames.
const SHADOW_SOFTNESS: f32 = 14.0; // Higher = sharper penumbra.
const SHADOW_MIN_STEP: f32 = 0.02;

// --- Atmosphere / background ------------------------------------------------
const BG_TOP: vec3<f32> = vec3<f32>(0.012, 0.016, 0.045);
const BG_BOTTOM: vec3<f32> = vec3<f32>(0.004, 0.005, 0.014);
const BG_GLOW: vec3<f32> = vec3<f32>(0.07, 0.12, 0.26);
const FOG_COLOR: vec3<f32> = vec3<f32>(0.015, 0.022, 0.055);
const FOG_DENSITY: f32 = 0.055;
const VIGNETTE_STRENGTH: f32 = 0.45;

// ---------------------------------------------------------------------------
// Uniforms (must match the 16-byte buffer written in lib.rs)
// ---------------------------------------------------------------------------

struct Uniforms {
    time: f32,
    aspect: f32,
    _pad0: f32,
    _pad1: f32,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VsOut {
    @builtin(position) position: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

// ---------------------------------------------------------------------------
// Vertex shader: one oversized triangle covering the whole viewport
// ---------------------------------------------------------------------------

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> VsOut {
    // Clip-space triangle: (-1,-1), (3,-1), (-1,3).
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

// ---------------------------------------------------------------------------
// Signed distance field
// ---------------------------------------------------------------------------

/// Rotate a vector around the Y axis by `angle` radians.
fn rotate_y(v: vec3<f32>, angle: f32) -> vec3<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return vec3<f32>(c * v.x - s * v.z, v.y, s * v.x + c * v.z);
}

/// Rotate a vector around the X axis by `angle` radians.
fn rotate_x(v: vec3<f32>, angle: f32) -> vec3<f32> {
    let c = cos(angle);
    let s = sin(angle);
    return vec3<f32>(v.x, c * v.y - s * v.z, s * v.y + c * v.z);
}

/// Mandelbulb distance estimator for triplex power `MANDELBULB_POWER`.
///
/// Returns a conservative lower bound on the distance to the fractal surface
/// (the standard log(r) * r / dr estimate). Negative values mean the point is
/// inside the bulb. The object rotation is done by rotating the input domain,
/// which is mathematically equivalent to rotating the rendered solid.
fn mandelbulb_de(p_world: vec3<f32>) -> f32 {
    // Spin about Y, plus a slower tumble about X so more of the bulb is seen.
    let p_spun = rotate_y(p_world, u.time * OBJECT_SPIN_SPEED);
    let p = rotate_x(p_spun, u.time * OBJECT_TUMBLE_SPEED);

    // Triplex iteration: z -> z^power + p, tracking the derivative dr.
    var z = p;
    var dr = 1.0;

    for (var i = 0; i < MAX_ITERATIONS; i = i + 1) {
        let r = length(z);
        if (r > ESCAPE_RADIUS) {
            break;
        }
        let r_safe = max(r, 1e-6);
        // Spherical coordinates of z.
        let theta = acos(clamp(z.z / r_safe, -1.0, 1.0));
        let phi = atan2(z.y, z.x);

        let r_pow = pow(r_safe, MANDELBULB_POWER);
        // Derivative of z^power along the iteration: power * r^(power-1) * dr + 1.
        dr = r_pow * MANDELBULB_POWER * dr / r_safe + 1.0;

        let theta_p = theta * MANDELBULB_POWER;
        let phi_p = phi * MANDELBULB_POWER;
        let sin_theta = sin(theta_p);

        z = r_pow * vec3<f32>(
            sin_theta * cos(phi_p),
            sin_theta * sin(phi_p),
            cos(theta_p),
        ) + p;
    }

    // Final radius guards against log(0) / division by zero at the origin.
    let final_r = max(length(z), 1e-6);
    let dist = 0.5 * log(final_r) * final_r / max(dr, 1e-6);
    // Keep the estimate finite even for extreme parameter choices.
    return select(dist, 0.0, !(dist == dist));
}

// ---------------------------------------------------------------------------
// Sphere tracing & geometry helpers
// ---------------------------------------------------------------------------

/// March from `ro` along normalised `rd`. Returns hit distance or -1.0 on miss.
fn raymarch(ro: vec3<f32>, rd: vec3<f32>) -> f32 {
    var t = 0.0;
    for (var i = 0; i < MAX_STEPS; i = i + 1) {
        let p = ro + rd * t;
        let d = mandelbulb_de(p);

        // Relative epsilon gives more precision near the camera and cheaper
        // hits far away.
        if (d < SURFACE_EPSILON * max(t, 0.25)) {
            return t;
        }
        // Never step backwards or by zero, even if the DE returns a negative
        // value (which only happens inside the solid).
        t = t + max(d * STEP_SCALE, 0.0005);
        if (t > MAX_DISTANCE) {
            break;
        }
    }
    return -1.0;
}

/// Surface normal from the SDF gradient using the tetrahedron technique
/// (4 SDF samples instead of 6 for central differences).
fn calc_normal(p: vec3<f32>) -> vec3<f32> {
    let h = NORMAL_EPSILON;
    let k = vec2<f32>(1.0, -1.0);
    return normalize(
        k.xyy * mandelbulb_de(p + k.xyy * h)
        + k.yyx * mandelbulb_de(p + k.yyx * h)
        + k.yxy * mandelbulb_de(p + k.yxy * h)
        + k.xxx * mandelbulb_de(p + k.xxx * h)
    );
}

/// Cheap ambient occlusion by sampling the SDF a few times along the normal.
fn calc_ao(p: vec3<f32>, n: vec3<f32>) -> f32 {
    var occ = 0.0;
    var weight = 1.0;
    for (var i = 1; i <= AO_SAMPLES; i = i + 1) {
        let h = AO_DISTANCE * f32(i) / f32(AO_SAMPLES);
        let d = mandelbulb_de(p + n * h);
        occ += max(h - d, 0.0) * weight;
        weight *= 0.5;
    }
    return clamp(1.0 - AO_STRENGTH * occ, 0.0, 1.0);
}

/// Soft shadow along `rd` from `ro`, hardening as the ray approaches its target.
fn soft_shadow(ro: vec3<f32>, rd: vec3<f32>, mint: f32, maxt: f32) -> f32 {
    var res = 1.0;
    var t = mint;
    for (var i = 0; i < SHADOW_STEPS; i = i + 1) {
        let h = mandelbulb_de(ro + rd * t);
        if (h < 0.0008) {
            return 0.0;
        }
        res = min(res, SHADOW_SOFTNESS * h / t);
        t = t + clamp(h, SHADOW_MIN_STEP, 0.25);
        if (t > maxt) {
            break;
        }
    }
    return clamp(res, 0.0, 1.0);
}

// ---------------------------------------------------------------------------
// Background & tone mapping
// ---------------------------------------------------------------------------

/// Deep gradient backdrop with a soft glow behind the bulb and a vignette.
fn background(uv: vec2<f32>, aspect: f32) -> vec3<f32> {
    // Vertical gradient: uv.y is 0 at the bottom of the canvas, 1 at the top.
    var col = mix(BG_BOTTOM, BG_TOP, smoothstep(0.0, 1.0, uv.y));

    // Radial glow centred on the bulb (aspect-corrected screen coords).
    let q = vec2<f32>((uv.x - 0.5) * aspect, uv.y - 0.5);
    let glow = exp(-dot(q, q) * 5.0);
    col = col + BG_GLOW * glow;

    // Vignette darkens the corners.
    let vig = 1.0 - VIGNETTE_STRENGTH * smoothstep(0.1, 0.9, dot(q, q) * 1.4);
    return col * clamp(vig, 0.0, 1.0);
}

/// ACES-style filmic tone mapping for linear colour (keeps highlights from
/// clipping and keeps the scene from looking overexposed).
fn tonemap(x: vec3<f32>) -> vec3<f32> {
    let a = 2.51;
    let b = 0.03;
    let c = 2.43;
    let d = 0.59;
    let e = 0.14;
    return clamp((x * (a * x + b)) / (x * (c * x + d) + e), vec3<f32>(0.0), vec3<f32>(1.0));
}

// ---------------------------------------------------------------------------
// Fragment shader
// ---------------------------------------------------------------------------

@fragment
fn fs_main(input: VsOut) -> @location(0) vec4<f32> {
    let aspect = max(u.aspect, 0.0001);

    // Screen coordinates in [-1, 1], y pointing up, aspect-corrected so the
    // bulb stays round on wide or tall canvases.
    let ndc = input.uv * 2.0 - vec2<f32>(1.0, 1.0);
    let screen = vec2<f32>(ndc.x * aspect, ndc.y);

    // --- Orbit camera -------------------------------------------------------
    // The camera circles the origin and gently bobs up and down. On portrait
    // canvases (aspect < 1) the horizontal FOV is narrower, so we pull the
    // camera back proportionally to keep the whole Mandelbulb in frame.
    let orbit_angle = u.time * ORBIT_SPEED;
    let elevation = CAMERA_ELEVATION + ORBIT_BOB * sin(u.time * ORBIT_BOB_SPEED);
    let cos_elev = cos(elevation);
    let fit_distance = CAMERA_DISTANCE * max(1.0, CAMERA_PORTRAIT_FIT / aspect);
    let cam_origin = vec3<f32>(
        sin(orbit_angle) * fit_distance * cos_elev,
        sin(elevation) * fit_distance,
        cos(orbit_angle) * fit_distance * cos_elev,
    );

    // Camera basis (forward / right / up).
    let forward = normalize(CAMERA_TARGET - cam_origin);
    let world_up = vec3<f32>(0.0, 1.0, 0.0);
    let right = normalize(cross(forward, world_up));
    let up = cross(right, forward);

    // Perspective ray with vertical FOV; scaling x by aspect keeps pixels
    // square (no stretching on ultrawide or portrait canvases).
    let half_height = tan(FOV * 0.5);
    let ray_dir = normalize(
        forward
        + right * (screen.x * half_height)
        + up * (screen.y * half_height)
    );

    // --- Raymarch -----------------------------------------------------------
    var color: vec3<f32>;
    let hit_t = raymarch(cam_origin, ray_dir);

    if (hit_t < 0.0) {
        color = background(input.uv, aspect);
    } else {
        let pos = cam_origin + ray_dir * hit_t;
        let normal = calc_normal(pos);
        let view_dir = -ray_dir;
        let light_dir = normalize(LIGHT_DIRECTION);

        // Warm body colour that shifts with the surface orientation.
        let albedo = mix(SURFACE_DARK, SURFACE_LIGHT, smoothstep(-0.7, 0.85, normal.y));

        // Ambient occlusion and soft key-light shadow.
        let ao = calc_ao(pos, normal);
        let shadow = soft_shadow(pos + normal * 0.015, light_dir, 0.02, MAX_DISTANCE);

        // Lambert diffuse from the key light.
        let ndl = max(dot(normal, light_dir), 0.0);
        let diffuse = LIGHT_COLOR * ndl * shadow * 1.25;

        // Cool fill light from the opposite side for colour contrast.
        let fill_dir = normalize(vec3<f32>(-0.6, 0.25, -0.75));
        let fill = RIM_COLOR * max(dot(normal, fill_dir), 0.0) * 0.28 * ao;

        // Blinn-Phong specular highlight.
        let half_vec = normalize(light_dir + view_dir);
        let spec = pow(max(dot(normal, half_vec), 0.0), SPECULAR_POWER)
            * SPECULAR_INTENSITY * shadow * ao;

        // Fresnel-style rim light in a cool blue.
        let fresnel = pow(1.0 - max(dot(normal, view_dir), 0.0), 3.0);
        let rim = RIM_COLOR * fresnel * RIM_INTENSITY * (0.35 + 0.65 * ao);

        // Hemisphere ambient: cool from above, warm/dark from below.
        let sky_mix = 0.5 + 0.5 * normal.y;
        let ambient = mix(AMBIENT_GROUND, AMBIENT_SKY, sky_mix) * ao;

        var lit = albedo * (ambient + diffuse + fill)
            + LIGHT_COLOR * spec
            + rim;

        // Subtle distance fog blends far parts into the backdrop.
        let bg = background(input.uv, aspect);
        let fog = 1.0 - exp(-FOG_DENSITY * max(hit_t - fit_distance + 1.2, 0.0) * 2.0);
        lit = mix(lit, FOG_COLOR + bg * 0.5, clamp(fog, 0.0, 0.6));

        color = tonemap(lit);
    }

    return vec4<f32>(color, 1.0);
}
