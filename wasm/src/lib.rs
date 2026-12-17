//! WebGPU ("wgpu") audio-reactive visualizer compiled to WebAssembly.
//!
//! The crate exposes a small, self-contained JS API intended for the Next.js
//! frontend:
//!
//! * [`start`] — async: initialises WebGPU for a given `<canvas>` and starts a
//!   `requestAnimationFrame` render loop.
//! * [`WgpuHandle`] — returned by `start`; call [`WgpuHandle::stop`] (or its
//!   alias [`WgpuHandle::destroy`]) to cancel the loop and release GPU
//!   resources. Both methods are idempotent and safe to call from React
//!   cleanup / StrictMode double-invocation.
//! * [`WgpuHandle::set_mode`], [`WgpuHandle::set_audio`],
//!   [`WgpuHandle::set_spectrum`], [`WgpuHandle::set_playing`] and
//!   [`WgpuHandle::set_dev_param`] — live controls for the four render
//!   pipelines (Mandelbulb, Warp Tunnel, Neon Plasma, Julia) sharing one
//!   448-byte uniform buffer. All are no-ops once stopped.

use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::rc::Rc;

use wasm_bindgen::prelude::*;
use wasm_bindgen::JsCast;
use web_sys::HtmlCanvasElement;

/// Background clear colour: a visible deep indigo (deliberately non-black).
const CLEAR_COLOR: wgpu::Color = wgpu::Color {
    r: 0.10,
    g: 0.11,
    b: 0.20,
    a: 1.0,
};

/// All visualizer shaders concatenated into one WGSL module: common uniforms,
/// vertex stage and helpers, followed by the four mode fragments. Embedded
/// into the wasm binary at compile time.
const SHADER_SRC: &str = concat!(
    include_str!("common.wgsl"),
    "\n",
    include_str!("mandelbulb.wgsl"),
    "\n",
    include_str!("tunnel.wgsl"),
    "\n",
    include_str!("plasma.wgsl"),
    "\n",
    include_str!("julia.wgsl"),
);

/// Byte size of the single uniform buffer shared by all modes.
const UNIFORM_SIZE: usize = 448;

/// Dev slider modes (0..=3) and params per mode (8): indices 0..=3 pack into
/// `Uniforms.mode_params[mode]` (offset 320), indices 4..=7 into
/// `Uniforms.extra_params[mode]` (offset 384). Keep in sync with
/// `src/lib/visualizer/params.ts` and `DEV_DEFAULTS`.
const DEV_MODE_COUNT: usize = 4;
const DEV_PARAM_COUNT: usize = 8;
const DEV_DEFAULTS: [[f32; 8]; 4] = [
    // 0 Mandelbulb: power, spin, morph, camera (extra params unused)
    [8.0, 1.0, 1.0, 2.9, 0.0, 0.0, 0.0, 0.0],
    // 1 Warp Tunnel: warp, heat scale, speed, curves | size, sharpness, -, -
    [1.0, 1.0, 1.0, 1.0, 1.0, 1.0, 0.0, 0.0],
    // 2 Neon Plasma: warp, scale, hue, speed (extra params unused)
    [1.0, 1.0, 0.0, 1.0, 0.0, 0.0, 0.0, 0.0],
    // 3 Julia: brightness, orbit speed, color spread, bass zoom (extra unused)
    [1.0, 3.0, 0.6, 0.8, 0.0, 0.0, 0.0, 0.0],
];

/// Number of spectrum bins copied from JS and stored in the uniform buffer.
const SPECTRUM_BINS: usize = 64;

/// Fragment entry points, indexed by visualizer mode id.
const MODE_ENTRY_POINTS: [&str; 4] = [
    "fs_mandelbulb",
    "fs_tunnel",
    "fs_plasma",
    "fs_julia",
];

/// Write one little-endian f32 into a packed uniform byte buffer.
fn put_f32(bytes: &mut [u8; UNIFORM_SIZE], offset: usize, value: f32) {
    bytes[offset..offset + 4].copy_from_slice(&value.to_le_bytes());
}

/// Sanitise an audio/spectrum value to a finite 0..1 scalar.
fn clamp_unit(value: f32) -> f32 {
    if value.is_finite() {
        value.clamp(0.0, 1.0)
    } else {
        0.0
    }
}

/// Clone the `Rc<RefCell<App>>` for `id` out of `APPS` and run `f` on it.
/// Does nothing when the app is gone or the render loop has stopped.
fn with_app(id: u32, f: impl FnOnce(&mut App)) {
    let app = APPS.with(|apps| apps.borrow().get(&id).cloned());
    if let Some(app) = app {
        if let Ok(mut app) = app.try_borrow_mut() {
            if !app.stopped {
                f(&mut app);
            }
        }
    }
}

thread_local! {
    /// Active render loops keyed by handle id. The RAF closure only captures
    /// the id (not the `Rc`), avoiding reference cycles.
    static APPS: RefCell<HashMap<u32, Rc<RefCell<App>>>> = RefCell::new(HashMap::new());
    static NEXT_ID: Cell<u32> = Cell::new(1);
}

fn js_error(message: impl AsRef<str>) -> JsValue {
    js_sys::Error::new(message.as_ref()).into()
}

/// Handle to a running render loop. Keep it and call `stop()` (or `destroy()`)
/// when the canvas is unmounted.
#[wasm_bindgen]
pub struct WgpuHandle {
    id: Option<u32>,
}

#[wasm_bindgen]
impl WgpuHandle {
    /// Stop the animation loop and release GPU resources. Idempotent.
    pub fn stop(&mut self) {
        if let Some(id) = self.id.take() {
            stop_app(id);
        }
    }

    /// Alias for [`WgpuHandle::stop`].
    pub fn destroy(&mut self) {
        self.stop();
    }

    /// Whether the handle has already been stopped (or the device was lost).
    pub fn is_stopped(&self) -> bool {
        self.id.is_none()
    }

    /// Switch visualizer mode: 0 = Mandelbulb, 1 = Warp Tunnel, 2 = Neon
    /// Plasma, 3 = Julia. Values above 3 fall back to 0. No-op once stopped.
    pub fn set_mode(&mut self, mode: u32) {
        let Some(id) = self.id else {
            return;
        };
        with_app(id, |app| {
            let next = if mode > 3 { 0 } else { mode as usize };
            if app.mode != next {
                app.mode = next;
                // Restart the 0.5 s fade-in for the newly selected mode.
                app.mode_time = 0.0;
            }
        });
    }

    /// Smoothed 0..1 audio analysis values. No-op once stopped.
    pub fn set_audio(&mut self, level: f32, bass: f32, mid: f32, treble: f32, beat: f32) {
        let Some(id) = self.id else {
            return;
        };
        with_app(id, |app| {
            app.audio = [
                clamp_unit(level),
                clamp_unit(bass),
                clamp_unit(mid),
                clamp_unit(treble),
            ];
            app.beat = clamp_unit(beat);
        });
    }

    /// Up to 64 log-spaced spectrum bins (0..1). Missing bins are zeroed,
    /// extras ignored, values clamped. No-op once stopped.
    pub fn set_spectrum(&mut self, bins: &[f32]) {
        let Some(id) = self.id else {
            return;
        };
        with_app(id, |app| {
            let count = bins.len().min(SPECTRUM_BINS);
            for (index, slot) in app.spectrum.iter_mut().enumerate() {
                *slot = if index < count {
                    clamp_unit(bins[index])
                } else {
                    0.0
                };
            }
        });
    }

    /// Set one dev visualizer slider: `mode` 0..3, `index` 0..7. Indices 0..3
    /// write `Uniforms.mode_params[mode]` (x/y/z/w); indices 4..7 write
    /// `Uniforms.extra_params[mode]` (x/y/z/w). Values are stored verbatim
    /// (finite only; slider ranges live in the UI). No-op once stopped.
    pub fn set_dev_param(&mut self, mode: u32, index: u32, value: f32) {
        let Some(id) = self.id else {
            return;
        };
        if !value.is_finite() || mode as usize >= DEV_MODE_COUNT || index as usize >= DEV_PARAM_COUNT {
            return;
        }
        with_app(id, |app| {
            app.dev_params[mode as usize][index as usize] = value;
        });
    }

    /// Whether audio is currently playing; drives idle animations. No-op once
    /// stopped.
    pub fn set_playing(&mut self, playing: bool) {
        let Some(id) = self.id else {
            return;
        };
        with_app(id, |app| {
            app.playing = playing;
        });
    }
}

impl Drop for WgpuHandle {
    fn drop(&mut self) {
        self.stop();
    }
}

struct App {
    window: web_sys::Window,
    canvas: HtmlCanvasElement,
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    /// One render pipeline per mode (index matches `mode`).
    pipelines: Vec<wgpu::RenderPipeline>,
    mode: usize,
    /// Seconds since the last mode switch; drives the 0.5 s mode fade-in.
    mode_time: f32,
    /// level, bass, mid, treble (all 0..1).
    audio: [f32; 4],
    beat: f32,
    playing: bool,
    spectrum: [f32; SPECTRUM_BINS],
    /// Decaying beat envelope derived from the latest `beat` value.
    beat_energy: f32,
    /// Dev slider values per mode: 0..3 -> `mode_params` (offset 320),
    /// 4..7 -> `extra_params` (offset 384).
    dev_params: [[f32; 8]; 4],
    /// Audio-integrated rotation (misc.x), advanced by dt * level.
    audio_rot: f32,
    /// Audio-integrated mid energy (misc.y), advanced by dt * mid; drives the
    /// Julia orbit phase.
    mid_rot: f32,
    bind_group: wgpu::BindGroup,
    uniform_buffer: wgpu::Buffer,
    config: wgpu::SurfaceConfiguration,
    raf: Option<Closure<dyn FnMut(f64)>>,
    raf_id: Option<i32>,
    started_at_ms: Option<f64>,
    last_ts_ms: Option<f64>,
    stopped: bool,
}

impl App {
    /// Resize the drawing buffer to `client size * devicePixelRatio` (clamped
    /// to the device's max texture dimension) and reconfigure the surface.
    fn sync_size(&mut self) -> bool {
        let dpr_raw = self.window.device_pixel_ratio();
        let dpr = if dpr_raw.is_finite() && dpr_raw > 0.0 {
            // Clamp to 2x as a performance guard for hi-DPI displays.
            dpr_raw.min(2.0)
        } else {
            1.0
        };

        let mut width = (self.canvas.client_width() as f64 * dpr).round() as i64;
        let mut height = (self.canvas.client_height() as f64 * dpr).round() as i64;

        // If the canvas is not laid out yet (0x0), fall back to its current
        // attribute size so the surface still has a valid non-zero extent.
        if width <= 0 || height <= 0 {
            width = self.canvas.width() as i64;
            height = self.canvas.height() as i64;
        }

        let max_dim = self.device.limits().max_texture_dimension_2d as i64;
        let width = width.clamp(1, max_dim) as u32;
        let height = height.clamp(1, max_dim) as u32;

        let size_changed = width != self.config.width || height != self.config.height;
        if size_changed {
            if self.canvas.width() != width {
                self.canvas.set_width(width);
            }
            if self.canvas.height() != height {
                self.canvas.set_height(height);
            }
            self.config.width = width;
            self.config.height = height;
            self.surface.configure(&self.device, &self.config);
        }
        size_changed
    }

    fn render(&mut self, timestamp_ms: f64) {
        if self.stopped {
            return;
        }

        // Keep the drawing buffer in sync with CSS size and DPR each frame.
        self.sync_size();

        let elapsed = match self.started_at_ms {
            Some(start) => ((timestamp_ms - start) / 1000.0).max(0.0) as f32,
            None => {
                self.started_at_ms = Some(timestamp_ms);
                0.0
            }
        };
        // Seconds since the previous frame, clamped to 0..0.1 (also guards
        // against first-frame and background-tab gaps).
        let dt = match self.last_ts_ms {
            Some(prev) => (((timestamp_ms - prev) / 1000.0) as f32).clamp(0.0, 0.1),
            None => 0.0,
        };
        self.last_ts_ms = Some(timestamp_ms);
        self.mode_time = (self.mode_time + dt).max(0.0);
        self.audio_rot += dt * self.audio[0];
        self.mid_rot += dt * self.audio[2];
        self.beat_energy = (self.beat_energy - dt * 4.0).max(self.beat);

        // Pack the single 448-byte uniform buffer (little-endian, 16-byte
        // aligned). Layout matches `struct Uniforms` in common.wgsl.
        let mut bytes = [0u8; UNIFORM_SIZE];
        put_f32(&mut bytes, 0, self.config.width as f32);
        put_f32(&mut bytes, 4, self.config.height as f32);
        put_f32(&mut bytes, 8, elapsed);
        put_f32(&mut bytes, 12, dt);
        put_f32(&mut bytes, 16, self.audio[0]);
        put_f32(&mut bytes, 20, self.audio[1]);
        put_f32(&mut bytes, 24, self.audio[2]);
        put_f32(&mut bytes, 28, self.audio[3]);
        put_f32(&mut bytes, 32, self.mode as f32);
        put_f32(&mut bytes, 36, self.beat_energy);
        put_f32(&mut bytes, 40, if self.playing { 1.0 } else { 0.0 });
        put_f32(&mut bytes, 44, (self.mode_time / 0.5).clamp(0.0, 1.0));
        put_f32(&mut bytes, 48, self.audio_rot);
        put_f32(&mut bytes, 52, self.mid_rot);
        put_f32(&mut bytes, 56, 0.0);
        put_f32(&mut bytes, 60, 0.0);
        for (index, bin) in self.spectrum.iter().enumerate() {
            put_f32(&mut bytes, 64 + index * 4, *bin);
        }
        for mode in 0..DEV_MODE_COUNT {
            for index in 0..DEV_PARAM_COUNT {
                let base = if index < 4 { 320 } else { 384 };
                put_f32(
                    &mut bytes,
                    base + mode * 16 + (index % 4) * 4,
                    self.dev_params[mode][index],
                );
            }
        }
        self.queue.write_buffer(&self.uniform_buffer, 0, &bytes);

        let frame = match self.surface.get_current_texture() {
            Ok(frame) => frame,
            Err(wgpu::SurfaceError::Lost | wgpu::SurfaceError::Outdated) => {
                // Surface was lost or resized underneath us: reconfigure and
                // try again on the next animation frame.
                self.surface.configure(&self.device, &self.config);
                return;
            }
            Err(wgpu::SurfaceError::Timeout) => return,
            Err(wgpu::SurfaceError::OutOfMemory) => {
                web_sys::console::error_1(&JsValue::from_str(
                    "[wgpu_game] surface out of memory; stopping render loop",
                ));
                self.stopped = true;
                return;
            }
            Err(wgpu::SurfaceError::Other) => return,
        };

        let view = frame
            .texture
            .create_view(&wgpu::TextureViewDescriptor::default());

        let mut encoder = self
            .device
            .create_command_encoder(&wgpu::CommandEncoderDescriptor {
                label: Some("wgpu_game frame encoder"),
            });
        {
            let mut pass = encoder.begin_render_pass(&wgpu::RenderPassDescriptor {
                label: Some("wgpu_game main pass"),
                color_attachments: &[Some(wgpu::RenderPassColorAttachment {
                    view: &view,
                    depth_slice: None,
                    resolve_target: None,
                    ops: wgpu::Operations {
                        load: wgpu::LoadOp::Clear(CLEAR_COLOR),
                        store: wgpu::StoreOp::Store,
                    },
                })],
                depth_stencil_attachment: None,
                timestamp_writes: None,
                occlusion_query_set: None,
            });
            pass.set_pipeline(&self.pipelines[self.mode]);
            pass.set_bind_group(0, &self.bind_group, &[]);
            pass.draw(0..3, 0..1);
        }

        self.queue.submit(Some(encoder.finish()));
        frame.present();
    }
}

/// Initialise WebGPU on `canvas` and start rendering the animation.
///
/// Returns a promise resolving to a `WgpuHandle`; rejects with an `Error`
/// describing the problem if WebGPU is unavailable, no adapter/device can be
/// created, or the canvas cannot provide a WebGPU context.
#[wasm_bindgen]
pub async fn start(canvas: HtmlCanvasElement) -> Result<WgpuHandle, JsValue> {
    console_error_panic_hook::set_once();

    let window = web_sys::window().ok_or_else(|| {
        js_error("wgpu_game: no browser window available (must run on the main thread)")
    })?;

    // Explicit, clear error when WebGPU is not exposed at all.
    let navigator = js_sys::Reflect::get(&js_sys::global(), &JsValue::from_str("navigator"))
        .ok()
        .filter(|v| !v.is_undefined() && !v.is_null())
        .ok_or_else(|| js_error("wgpu_game: navigator is unavailable"))?;
    let gpu = js_sys::Reflect::get(&navigator, &JsValue::from_str("gpu"))
        .ok()
        .filter(|v| !v.is_undefined() && !v.is_null());
    if gpu.is_none() {
        return Err(js_error(
            "WebGPU is not available: navigator.gpu is undefined. Use a WebGPU-capable \
             browser (Chrome/Edge 113+, Safari 26+, Firefox with WebGPU enabled) over \
             HTTPS or localhost.",
        ));
    }

    let instance = wgpu::Instance::new(&wgpu::InstanceDescriptor {
        backends: wgpu::Backends::BROWSER_WEBGPU,
        ..Default::default()
    });

    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
        .map_err(|e| js_error(format!("wgpu_game: failed to create WebGPU canvas surface: {e}")))?;

    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            compatible_surface: Some(&surface),
            force_fallback_adapter: false,
        })
        .await
        .map_err(|e| {
            js_error(format!(
                "wgpu_game: failed to acquire a WebGPU adapter (browser may not support WebGPU \
                 or the GPU is blocklisted): {e}"
            ))
        })?;

    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("wgpu_game device"),
            required_features: wgpu::Features::empty(),
            required_limits: wgpu::Limits::downlevel_webgl2_defaults()
                .using_resolution(adapter.limits()),
            memory_hints: wgpu::MemoryHints::default(),
            trace: wgpu::Trace::Off,
            experimental_features: wgpu::ExperimentalFeatures::disabled(),
        })
        .await
        .map_err(|e| js_error(format!("wgpu_game: failed to create WebGPU device: {e}")))?;

    let caps = surface.get_capabilities(&adapter);
    let format = caps
        .formats
        .iter()
        .copied()
        .find(|f| f.is_srgb())
        .or_else(|| caps.formats.first().copied())
        .ok_or_else(|| js_error("wgpu_game: surface reports no supported texture formats"))?;

    let alpha_mode = caps
        .alpha_modes
        .first()
        .copied()
        .unwrap_or(wgpu::CompositeAlphaMode::Auto);

    let dpr_raw = window.device_pixel_ratio();
    let dpr = if dpr_raw.is_finite() && dpr_raw > 0.0 {
        // Clamp to 2x as a performance guard for hi-DPI displays.
        dpr_raw.min(2.0)
    } else {
        1.0
    };
    let mut width = (canvas.client_width() as f64 * dpr).round() as i64;
    let mut height = (canvas.client_height() as f64 * dpr).round() as i64;
    if width <= 0 || height <= 0 {
        width = canvas.width() as i64;
        height = canvas.height() as i64;
    }
    let max_dim = device.limits().max_texture_dimension_2d as i64;
    let width = width.clamp(1, max_dim) as u32;
    let height = height.clamp(1, max_dim) as u32;
    canvas.set_width(width);
    canvas.set_height(height);

    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        width,
        height,
        present_mode: wgpu::PresentMode::AutoVsync,
        desired_maximum_frame_latency: 2,
        alpha_mode,
        view_formats: vec![],
    };
    surface.configure(&device, &config);

    let shader = device.create_shader_module(wgpu::ShaderModuleDescriptor {
        label: Some("wgpu_game shader"),
        source: wgpu::ShaderSource::Wgsl(SHADER_SRC.into()),
    });

    // Explicit bind group layout: one uniform buffer at binding 0, visible to
    // the fragment stage. No storage buffers (downlevel WebGL2 limits).
    let bind_group_layout = device.create_bind_group_layout(&wgpu::BindGroupLayoutDescriptor {
        label: Some("wgpu_game bind group layout"),
        entries: &[wgpu::BindGroupLayoutEntry {
            binding: 0,
            visibility: wgpu::ShaderStages::FRAGMENT,
            ty: wgpu::BindingType::Buffer {
                ty: wgpu::BufferBindingType::Uniform,
                has_dynamic_offset: false,
                min_binding_size: None,
            },
            count: None,
        }],
    });

    let pipeline_layout = device.create_pipeline_layout(&wgpu::PipelineLayoutDescriptor {
        label: Some("wgpu_game pipeline layout"),
        bind_group_layouts: &[&bind_group_layout],
        push_constant_ranges: &[],
    });

    // Four pipelines share the vertex entry `vs_main` and the uniform buffer;
    // switching modes only swaps the active pipeline.
    let pipelines: Vec<wgpu::RenderPipeline> = MODE_ENTRY_POINTS
        .iter()
        .map(|entry_point| {
            device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
                label: Some(&format!("wgpu_game pipeline ({entry_point})")),
                layout: Some(&pipeline_layout),
                vertex: wgpu::VertexState {
                    module: &shader,
                    entry_point: Some("vs_main"),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    buffers: &[],
                },
                fragment: Some(wgpu::FragmentState {
                    module: &shader,
                    entry_point: Some(entry_point),
                    compilation_options: wgpu::PipelineCompilationOptions::default(),
                    targets: &[Some(wgpu::ColorTargetState {
                        format,
                        blend: Some(wgpu::BlendState::REPLACE),
                        write_mask: wgpu::ColorWrites::ALL,
                    })],
                }),
                primitive: wgpu::PrimitiveState::default(),
                depth_stencil: None,
                multisample: wgpu::MultisampleState::default(),
                multiview: None,
                cache: None,
            })
        })
        .collect();

    let uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("wgpu_game uniforms"),
        size: UNIFORM_SIZE as u64,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("wgpu_game bind group"),
        layout: &bind_group_layout,
        entries: &[wgpu::BindGroupEntry {
            binding: 0,
            resource: uniform_buffer.as_entire_binding(),
        }],
    });

    let id = NEXT_ID.with(|next| {
        let id = next.get();
        next.set(id.wrapping_add(1).max(1));
        id
    });

    // Start with zeroed uniforms (except resolution) so the very first frame
    // looks right even before the RAF timestamp initialises `started_at_ms`.
    let mut initial = [0u8; UNIFORM_SIZE];
    put_f32(&mut initial, 0, width as f32);
    put_f32(&mut initial, 4, height as f32);
    for mode in 0..DEV_MODE_COUNT {
        for index in 0..DEV_PARAM_COUNT {
            let base = if index < 4 { 320 } else { 384 };
            put_f32(
                &mut initial,
                base + mode * 16 + (index % 4) * 4,
                DEV_DEFAULTS[mode][index],
            );
        }
    }
    queue.write_buffer(&uniform_buffer, 0, &initial);

    let app = Rc::new(RefCell::new(App {
        window: window.clone(),
        canvas,
        surface,
        device: device.clone(),
        queue,
        pipelines,
        mode: 0,
        mode_time: 0.0,
        audio: [0.0; 4],
        beat: 0.0,
        playing: false,
        spectrum: [0.0; SPECTRUM_BINS],
        beat_energy: 0.0,
        dev_params: DEV_DEFAULTS,
        audio_rot: 0.0,
        mid_rot: 0.0,
        bind_group,
        uniform_buffer,
        config,
        raf: None,
        raf_id: None,
        started_at_ms: None,
        last_ts_ms: None,
        stopped: false,
    }));

    // RAF callback captures only the handle id (through a Weak to the App),
    // so stopping/removing the App cleanly cancels the loop without cycles.
    let weak = Rc::downgrade(&app);
    let closure = Closure::wrap(Box::new(move |timestamp_ms: f64| {
        let Some(app_rc) = weak.upgrade() else {
            return;
        };
        let mut app = app_rc.borrow_mut();
        if app.stopped {
            return;
        }
        app.render(timestamp_ms);
        if app.stopped {
            return;
        }
        // Schedule the next frame using the stored closure.
        if let Some(cb) = app.raf.as_ref() {
            match app.window.request_animation_frame(cb.as_ref().unchecked_ref()) {
                Ok(handle) => app.raf_id = Some(handle),
                Err(_) => app.stopped = true,
            }
        }
    }) as Box<dyn FnMut(f64)>);

    {
        let mut app_mut = app.borrow_mut();
        app_mut.raf = Some(closure);
        let cb_ref = app_mut.raf.as_ref().unwrap().as_ref().unchecked_ref();
        match window.request_animation_frame(cb_ref) {
            Ok(handle) => app_mut.raf_id = Some(handle),
            Err(e) => {
                return Err(js_error(format!(
                    "wgpu_game: failed to schedule animation frame: {e:?}"
                )));
            }
        }
    }

    APPS.with(|apps| {
        apps.borrow_mut().insert(id, app);
    });

    // Graceful device-loss handling: log and stop the loop so the UI does not
    // keep drawing on a dead device. The handle remains safe to stop/destroy.
    let lost_id = id;
    device.set_device_lost_callback(move |reason, message| {
        web_sys::console::error_1(&JsValue::from_str(&format!(
            "[wgpu_game] WebGPU device lost ({reason:?}): {message}"
        )));
        stop_app(lost_id);
    });

    device.on_uncaptured_error(std::sync::Arc::new(|err: wgpu::Error| {
        web_sys::console::error_1(&JsValue::from_str(&format!(
            "[wgpu_game] WebGPU uncaptured error: {err}"
        )));
    }));

    Ok(WgpuHandle { id: Some(id) })
}

/// Stop and drop the render loop registered under `id`, if any.
fn stop_app(id: u32) {
    let app = APPS.with(|apps| apps.borrow_mut().remove(&id));
    if let Some(app) = app {
        let mut app = app.borrow_mut();
        app.stopped = true;
        if let Some(raf_id) = app.raf_id.take() {
            let _ = app.window.cancel_animation_frame(raf_id);
        }
        // Drop the RAF closure first so no new frames can be scheduled.
        app.raf = None;
        // Destroy the device (also releases GPU resources).
        app.device.destroy();
    }
}
