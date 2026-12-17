//! WebGPU ("wgpu") hello-world renderer compiled to WebAssembly.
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

const SHADER_SRC: &str = r#"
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

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> VsOut {
    // Oversized triangle covering the whole clip space: (-1,-1), (3,-1), (-1,3).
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

@fragment
fn fs_main(input: VsOut) -> @location(0) vec4<f32> {
    // Aspect-corrected coordinates centred on the canvas, y pointing up.
    let aspect = max(u.aspect, 0.0001);
    let p = vec2<f32>((input.uv.x - 0.5) * aspect, input.uv.y - 0.5);

    // Animated colourful background gradient.
    let t = u.time * 0.6;
    let wave_a = 0.5 + 0.5 * sin(p.x * 3.0 + t);
    let wave_b = 0.5 + 0.5 * cos(p.y * 4.0 - t * 1.3);
    let bg = vec3<f32>(
        0.08 + 0.22 * wave_a,
        0.10 + 0.24 * wave_b,
        0.24 + 0.34 * (1.0 - wave_a * wave_b),
    );

    // Rotating equilateral triangle defined by three half-planes.
    let angle = u.time * 1.1;
    let c = cos(angle);
    let s = sin(angle);
    let rot = vec2<f32>(c * p.x - s * p.y, s * p.x + c * p.y);
    let radius = 0.34;
    let inradius = radius * 0.5;
    let k = 1.7320508 * 0.5; // sqrt(3) / 2
    let d0 = dot(rot, vec2<f32>(0.0, -1.0));
    let d1 = dot(rot, vec2<f32>(k, 0.5));
    let d2 = dot(rot, vec2<f32>(-k, 0.5));
    let dist = max(d0, max(d1, d2)) - inradius;
    let mask = 1.0 - smoothstep(-0.006, 0.006, dist);

    // Rainbow fill for the triangle that shifts over time.
    let tri = 0.5 + 0.5 * cos(
        u.time * 1.5 + vec3<f32>(0.0, 2.094, 4.188) + p.x * 3.0
    );
    let tri_color = mix(tri, vec3<f32>(1.0, 0.97, 0.9), 0.2);

    var color = mix(bg, tri_color, mask);
    // Soft halo just outside the triangle.
    let halo = (1.0 - smoothstep(0.0, 0.05, abs(dist))) * 0.25;
    color = mix(color, tri_color, halo * (1.0 - mask));
    return vec4<f32>(color, 1.0);
}
"#;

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
    pipeline: wgpu::RenderPipeline,
    bind_group: wgpu::BindGroup,
    uniform_buffer: wgpu::Buffer,
    config: wgpu::SurfaceConfiguration,
    raf: Option<Closure<dyn FnMut(f64)>>,
    raf_id: Option<i32>,
    started_at_ms: Option<f64>,
    stopped: bool,
}

impl App {
    /// Resize the drawing buffer to `client size * devicePixelRatio` (clamped
    /// to the device's max texture dimension) and reconfigure the surface.
    fn sync_size(&mut self) -> bool {
        let dpr_raw = self.window.device_pixel_ratio();
        let dpr = if dpr_raw.is_finite() && dpr_raw > 0.0 {
            dpr_raw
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
        let aspect = self.config.width as f32 / self.config.height.max(1) as f32;
        let mut bytes = [0u8; 16];
        bytes[0..4].copy_from_slice(&elapsed.to_le_bytes());
        bytes[4..8].copy_from_slice(&aspect.to_le_bytes());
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
            pass.set_pipeline(&self.pipeline);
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
        dpr_raw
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

    let pipeline = device.create_render_pipeline(&wgpu::RenderPipelineDescriptor {
        label: Some("wgpu_game pipeline"),
        layout: None,
        vertex: wgpu::VertexState {
            module: &shader,
            entry_point: Some("vs_main"),
            compilation_options: wgpu::PipelineCompilationOptions::default(),
            buffers: &[],
        },
        fragment: Some(wgpu::FragmentState {
            module: &shader,
            entry_point: Some("fs_main"),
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
    });

    let uniform_buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("wgpu_game uniforms"),
        size: 16,
        usage: wgpu::BufferUsages::UNIFORM | wgpu::BufferUsages::COPY_DST,
        mapped_at_creation: false,
    });

    let bind_group = device.create_bind_group(&wgpu::BindGroupDescriptor {
        label: Some("wgpu_game bind group"),
        layout: &pipeline.get_bind_group_layout(0),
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

    // Start with identity-ish uniforms so the very first frame looks right
    // even before the RAF timestamp initialises `started_at_ms`.
    let aspect = width as f32 / height.max(1) as f32;
    let mut initial = [0u8; 16];
    initial[4..8].copy_from_slice(&aspect.to_le_bytes());
    queue.write_buffer(&uniform_buffer, 0, &initial);

    let app = Rc::new(RefCell::new(App {
        window: window.clone(),
        canvas,
        surface,
        device: device.clone(),
        queue,
        pipeline,
        bind_group,
        uniform_buffer,
        config,
        raf: None,
        raf_id: None,
        started_at_ms: None,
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
