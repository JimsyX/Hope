//! Porte d'entrée WebAssembly du moteur (phases 14a à 14c).
//!
//! Le chargeur `@eco/engine` (TypeScript) appelle [`start_engine`] avec un `<canvas>`, puis
//! [`Engine::frame`] à chaque image (requestAnimationFrame). Le moteur choisit WebGPU si
//! l'appareil le permet, WebGL2 sinon, ou WebGL2 d'office si on le demande.
//!
//! À chaque image : l'horloge mesure le temps écoulé, la boucle à pas fixe dit combien de pas
//! de jeu exécuter (60 par seconde), la scène (ECS) avance d'autant et remplit la description de
//! l'image ([`FrameData`]), que le rendu dessine : 3D, couche 2D, puis passe d'effets.
//!
//! Trois scènes d'essai : « cubes » (1 à 10 000), « objets » (la scène 3D de référence, caméra en
//! orbite) et « plan » (la scène 2D de référence).
//!
//! Ce crate ne contient rien en dehors de WebAssembly : sur l'ordinateur, il est vide.
#![cfg(target_arch = "wasm32")]

use std::cell::Cell;
use std::rc::Rc;
use std::sync::Arc;
use std::sync::atomic::{AtomicU32, Ordering};

use engine_core::caps::{self, Device, GraphicsApi, Quality};
use engine_core::clock::FrameClock;
use engine_core::demo::cube_model;
use engine_core::frame::{DrawItem, FrameData, MaterialData, MeshKind};
use engine_core::step::{FixedStep, Smoothed};
use engine_render::{PostEffect, Renderer, supported_sample_count};
use engine_scene::{MAX_ENTITIES, Scene, demo};
use js_sys::{Object, Promise, Reflect, Uint8Array};
use wasm_bindgen::prelude::*;
use web_sys::HtmlCanvasElement;

/// Erreurs remontées au chargeur : un code stable, puis une phrase en français.
fn fail(code: &str, message: impl std::fmt::Display) -> JsError {
    JsError::new(&format!("{code}: {message}"))
}

fn set(target: &Object, key: &str, value: impl Into<JsValue>) {
    let _ = Reflect::set(target, &JsValue::from_str(key), &value.into());
}

/// Un plantage du moteur s'affiche dans la console au lieu d'un simple « unreachable ».
fn install_panic_hook() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(|| {
        std::panic::set_hook(Box::new(|info| {
            web_sys::console::error_1(&format!("moteur : {info}").into())
        }));
    });
}

#[wasm_bindgen(js_name = engineVersion)]
pub fn engine_version() -> String {
    engine_core::ENGINE_VERSION.to_string()
}

/// Vérification de WebGPU sans canvas : le moteur dessine la scène d'essai hors écran avec
/// WebGPU et renvoie ses pixels (RGBA, sRGB). Sert au diagnostic d'un appareil (« la carte
/// graphique dessine-t-elle juste ? ») et aux tests automatiques, car un navigateur sans écran
/// perd sa carte graphique dès qu'un canvas WebGPU est configuré.
#[wasm_bindgen(js_name = webgpuSelfTest)]
pub async fn webgpu_self_test(width: u32, height: u32) -> Result<Uint8Array, JsError> {
    install_panic_hook();
    if !wgpu::util::is_browser_webgpu_supported().await {
        return Err(fail(
            "no-gpu",
            "WebGPU n'est pas disponible sur cet appareil",
        ));
    }
    let mut desc = wgpu::InstanceDescriptor::new_without_display_handle();
    desc.backends = wgpu::Backends::BROWSER_WEBGPU;
    let instance = wgpu::Instance::new(desc);
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions::default())
        .await
        .map_err(|e| fail("no-gpu", format!("aucune carte graphique WebGPU ({e})")))?;
    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("verification"),
            required_limits: wgpu::Limits::downlevel_defaults().using_resolution(adapter.limits()),
            ..Default::default()
        })
        .await
        .map_err(|e| {
            fail(
                "no-device",
                format!("la carte graphique a refusé de démarrer ({e})"),
            )
        })?;
    let size = (width.clamp(1, 1024), height.clamp(1, 1024));
    let cube = FrameData {
        items: vec![DrawItem {
            model: cube_model(0.7),
            mesh: MeshKind::ColorCube,
            material: MaterialData::default(),
        }],
        ..Default::default()
    };
    let pixels = capture(&device, &queue, size, &cube, (PostEffect::None, 0.0))
        .await
        .map_err(|e| fail("crashed", e))?;
    device.destroy();
    Ok(Uint8Array::from(pixels.as_slice()))
}

/// Démarre le moteur dans `canvas`. `force_webgl2` sert aux tests et aux appareils capricieux ;
/// `mobile` vient de Forge (téléphone ou tablette) et choisit la qualité légère.
#[wasm_bindgen(js_name = startEngine)]
pub async fn start_engine(
    canvas: HtmlCanvasElement,
    force_webgl2: bool,
    mobile: bool,
) -> Result<Engine, JsError> {
    install_panic_hook();
    let backends = if force_webgl2 {
        wgpu::Backends::GL
    } else {
        wgpu::Backends::BROWSER_WEBGPU | wgpu::Backends::GL
    };
    let mut desc = wgpu::InstanceDescriptor::new_without_display_handle();
    desc.backends = backends;
    let instance = wgpu::util::new_instance_with_webgpu_detection(desc).await;

    let (css_width, css_height) = (
        canvas.client_width().max(1) as f32,
        canvas.client_height().max(1) as f32,
    );
    let surface = instance
        .create_surface(wgpu::SurfaceTarget::Canvas(canvas.clone()))
        .map_err(|e| {
            fail(
                "no-gpu",
                format!("impossible de dessiner dans la page ({e})"),
            )
        })?;
    let adapter = instance
        .request_adapter(&wgpu::RequestAdapterOptions {
            power_preference: wgpu::PowerPreference::HighPerformance,
            force_fallback_adapter: false,
            compatible_surface: Some(&surface),
            ..Default::default()
        })
        .await
        .map_err(|e| fail("no-gpu", format!("aucune carte graphique utilisable ({e})")))?;

    let info = adapter.get_info();
    let api = match info.backend {
        wgpu::Backend::BrowserWebGpu => GraphicsApi::WebGpu,
        wgpu::Backend::Gl => GraphicsApi::WebGl2,
        _ => GraphicsApi::Other,
    };
    let adapter_name = [
        info.name.as_str(),
        info.driver.as_str(),
        info.driver_info.as_str(),
    ]
    .into_iter()
    .find(|s| !s.trim().is_empty())
    .unwrap_or("")
    .to_string();
    let software =
        info.device_type == wgpu::DeviceType::Cpu || Device::looks_software(&adapter_name);
    let device_info = Device {
        api,
        adapter: adapter_name,
        mobile,
        software,
    };
    let quality = Quality::choose(&device_info);

    let base = if api == GraphicsApi::WebGl2 {
        wgpu::Limits::downlevel_webgl2_defaults()
    } else {
        wgpu::Limits::downlevel_defaults()
    };
    let (device, queue) = adapter
        .request_device(&wgpu::DeviceDescriptor {
            label: Some("moteur"),
            required_limits: base.using_resolution(adapter.limits()),
            ..Default::default()
        })
        .await
        .map_err(|e| {
            fail(
                "no-device",
                format!("la carte graphique a refusé de démarrer ({e})"),
            )
        })?;

    let errors = Arc::new(AtomicU32::new(0));
    let counter = errors.clone();
    device.on_uncaptured_error(Arc::new(move |error: wgpu::Error| {
        counter.fetch_add(1, Ordering::Relaxed);
        web_sys::console::error_1(&format!("moteur (GPU) : {error}").into());
    }));

    // Carte graphique perdue (pilote redémarré, appareil en veille, mémoire saturée…) : le moteur
    // le signale, et l'interface propose de le redémarrer.
    let lost = Arc::new(AtomicU32::new(0));
    let lost_flag = lost.clone();
    device.set_device_lost_callback(move |reason, message| {
        lost_flag.store(1, Ordering::Relaxed);
        web_sys::console::warn_1(
            &format!("moteur : carte graphique perdue ({reason:?}) {message}").into(),
        );
    });

    let max_texture = device.limits().max_texture_dimension_2d;
    let (width, height) = caps::drawing_size(css_width, css_height, 1.0, quality, max_texture);
    let surface_caps = surface.get_capabilities(&adapter);
    let format = surface_caps
        .formats
        .iter()
        .copied()
        .find(|f| f.has_srgb_suffix())
        .or_else(|| surface_caps.formats.first().copied())
        .ok_or_else(|| fail("no-gpu", "aucun format d'image accepté par l'écran"))?;
    let config = wgpu::SurfaceConfiguration {
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT,
        format,
        width,
        height,
        present_mode: wgpu::PresentMode::Fifo,
        desired_maximum_frame_latency: 2,
        alpha_mode: surface_caps
            .alpha_modes
            .first()
            .copied()
            .unwrap_or(wgpu::CompositeAlphaMode::Auto),
        view_formats: vec![],
        color_space: wgpu::SurfaceColorSpace::Auto,
    };
    configure(&canvas, &surface, &device, &config);
    let samples = supported_sample_count(&adapter, quality.settings().msaa);
    let renderer = Renderer::new(&device, &queue, format, width, height, samples);
    let mut scene = Scene::new();
    demo::fill(&mut scene, 1);

    let mut engine = Engine {
        canvas,
        surface,
        device,
        queue,
        config,
        renderer,
        clock: FrameClock::new(),
        device_info,
        quality,
        max_texture,
        errors,
        lost,
        skipped: 0,
        scene,
        step: FixedStep::new(),
        demo: demo::Demo::Cubes(1),
        frame: FrameData::default(),
        update_ms: Smoothed::default(),
        performance: web_sys::window().and_then(|w| w.performance()),
    };
    engine.collect();
    Ok(engine)
}

/// Attend `ms` millisecondes sans bloquer la page.
async fn sleep(ms: i32) {
    let promise = Promise::new(&mut |resolve, _| {
        if let Some(window) = web_sys::window() {
            let _ = window.set_timeout_with_callback_and_timeout_and_arguments_0(&resolve, ms);
        }
    });
    let _ = wasm_bindgen_futures::JsFuture::from(promise).await;
}

/// Dessine la scène hors écran puis relit ses pixels.
async fn capture(
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    (width, height): (u32, u32),
    frame: &FrameData,
    (effect, intensity): (PostEffect, f32),
) -> Result<Vec<u8>, String> {
    let format = wgpu::TextureFormat::Rgba8UnormSrgb;
    let mut renderer = Renderer::new(device, queue, format, width, height, 1);
    renderer.set_effect(effect, intensity);
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("photo"),
        size: wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format,
        usage: wgpu::TextureUsages::RENDER_ATTACHMENT | wgpu::TextureUsages::COPY_SRC,
        view_formats: &[],
        texture_binding_view_dimension: None,
    });
    renderer.render(
        device,
        queue,
        &target.create_view(&Default::default()),
        frame,
    );
    let row = (width * 4).div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT)
        * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("photo:lecture"),
        size: u64::from(row) * u64::from(height),
        usage: wgpu::BufferUsages::COPY_DST | wgpu::BufferUsages::MAP_READ,
        mapped_at_creation: false,
    });
    let mut encoder = device.create_command_encoder(&Default::default());
    encoder.copy_texture_to_buffer(
        target.as_image_copy(),
        wgpu::TexelCopyBufferInfo {
            buffer: &buffer,
            layout: wgpu::TexelCopyBufferLayout {
                offset: 0,
                bytes_per_row: Some(row),
                rows_per_image: Some(height),
            },
        },
        wgpu::Extent3d {
            width,
            height,
            depth_or_array_layers: 1,
        },
    );
    queue.submit([encoder.finish()]);

    // WebGPU prévient tout seul ; WebGL2 a besoin qu'on lui demande où il en est (poll).
    let done: Rc<Cell<Option<Result<(), wgpu::BufferAsyncError>>>> = Rc::new(Cell::new(None));
    let signal = done.clone();
    buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, move |r| signal.set(Some(r)));
    for _ in 0..1000 {
        let _ = device.poll(wgpu::PollType::Poll);
        if let Some(result) = done.take() {
            result.map_err(|e| format!("lecture de la photo impossible ({e})"))?;
            let data = buffer
                .slice(..)
                .get_mapped_range()
                .map_err(|e| format!("lecture de la photo impossible ({e})"))?;
            let mut pixels = Vec::with_capacity((width * height * 4) as usize);
            for y in 0..height as usize {
                let start = y * row as usize;
                pixels.extend_from_slice(&data[start..start + (width * 4) as usize]);
            }
            return Ok(pixels);
        }
        sleep(5).await;
    }
    Err("la carte graphique n'a pas rendu la photo à temps".into())
}

/// Règle la surface et la taille réelle du canvas (en pixels de l'écran).
fn configure(
    canvas: &HtmlCanvasElement,
    surface: &wgpu::Surface<'static>,
    device: &wgpu::Device,
    config: &wgpu::SurfaceConfiguration,
) {
    canvas.set_width(config.width);
    canvas.set_height(config.height);
    surface.configure(device, config);
}

/// Le moteur en marche dans un canvas.
#[wasm_bindgen]
pub struct Engine {
    canvas: HtmlCanvasElement,
    surface: wgpu::Surface<'static>,
    device: wgpu::Device,
    queue: wgpu::Queue,
    config: wgpu::SurfaceConfiguration,
    renderer: Renderer,
    clock: FrameClock,
    device_info: Device,
    quality: Quality,
    max_texture: u32,
    errors: Arc<AtomicU32>,
    lost: Arc<AtomicU32>,
    skipped: u64,
    scene: Scene,
    step: FixedStep,
    demo: demo::Demo,
    frame: FrameData,
    update_ms: Smoothed,
    performance: Option<web_sys::Performance>,
}

impl Engine {
    fn now(&self) -> f64 {
        self.performance.as_ref().map_or(0.0, |p| p.now())
    }

    /// Recopie la scène dans la description de l'image envoyée au rendu.
    fn collect(&mut self) {
        self.scene.frame(&mut self.frame);
    }

    fn load(&mut self, which: demo::Demo) -> u32 {
        self.demo = which;
        let created = demo::load(&mut self.scene, which);
        self.collect();
        created as u32
    }
}

#[wasm_bindgen]
impl Engine {
    /// Fait avancer le jeu puis dessine une image. `now_ms` : l'horodatage donné par
    /// requestAnimationFrame.
    pub fn frame(&mut self, now_ms: f64) {
        let delta = self.clock.tick(now_ms);
        let steps = self.step.advance(delta);
        if steps > 0 {
            let start = self.now();
            for _ in 0..steps {
                self.scene.fixed_update();
            }
            self.update_ms.push(self.now() - start);
            self.collect();
        }
        let texture = match self.surface.get_current_texture() {
            wgpu::CurrentSurfaceTexture::Success(t)
            | wgpu::CurrentSurfaceTexture::Suboptimal(t) => t,
            wgpu::CurrentSurfaceTexture::Outdated | wgpu::CurrentSurfaceTexture::Lost => {
                configure(&self.canvas, &self.surface, &self.device, &self.config);
                self.skipped += 1;
                return;
            }
            _ => {
                self.skipped += 1;
                return;
            }
        };
        let view = texture.texture.create_view(&Default::default());
        self.renderer
            .render(&self.device, &self.queue, &view, &self.frame);
        self.queue.present(texture);
    }

    /// La zone d'affichage a changé : taille en pixels CSS et densité de l'écran.
    pub fn resize(&mut self, css_width: f32, css_height: f32, pixel_ratio: f32) {
        let (width, height) = caps::drawing_size(
            css_width,
            css_height,
            pixel_ratio,
            self.quality,
            self.max_texture,
        );
        if (width, height) == (self.config.width, self.config.height) {
            return;
        }
        self.config.width = width;
        self.config.height = height;
        configure(&self.canvas, &self.surface, &self.device, &self.config);
        self.renderer.resize(&self.device, width, height);
    }

    /// Photo de la scène telle qu'elle est maintenant, en `width` × `height` pixels : une promesse
    /// d'octets RGBA (sRGB), ligne par ligne. Sert aux miniatures, au lecteur Boreal et aux tests
    /// (un navigateur sans écran ne montre pas toujours un canvas WebGPU dans ses captures).
    pub fn capture(&self, width: u32, height: u32) -> Promise {
        let device = self.device.clone();
        let queue = self.queue.clone();
        let frame = self.frame.clone();
        let effect = self.renderer.effect();
        let size = (
            width.clamp(1, self.max_texture.min(4096)),
            height.clamp(1, self.max_texture.min(4096)),
        );
        wasm_bindgen_futures::future_to_promise(async move {
            let pixels = capture(&device, &queue, size, &frame, effect)
                .await
                .map_err(|e| JsValue::from(fail("crashed", e)))?;
            Ok(Uint8Array::from(pixels.as_slice()).into())
        })
    }

    /// Remplace la scène d'essai par une grille de `count` cubes (au moins 1, au plus
    /// `MAX_ENTITIES`). Renvoie le nombre d'objets créés.
    #[wasm_bindgen(js_name = setEntityCount)]
    pub fn set_entity_count(&mut self, count: u32) -> u32 {
        self.load(demo::Demo::Cubes(count as usize))
    }

    /// Change de scène d'essai : « cubes » (garde le nombre choisi), « objets » ou « plan ».
    /// Renvoie le nombre d'objets créés.
    #[wasm_bindgen(js_name = setScene)]
    pub fn set_scene(&mut self, id: &str) -> Result<u32, JsError> {
        let count = match self.demo {
            demo::Demo::Cubes(count) => count,
            _ => 1,
        };
        let which = demo::Demo::parse(id, count)
            .ok_or_else(|| fail("bad-scene", format!("scène inconnue : {id}")))?;
        Ok(self.load(which))
    }

    /// Tourne la caméra en orbite autour de la scène (angles en radians : à gauche/droite, en
    /// haut/bas). Renvoie `false` si la scène n'a pas de caméra en orbite.
    pub fn orbit(&mut self, d_yaw: f32, d_pitch: f32) -> bool {
        let moved = self.scene.orbit(d_yaw, d_pitch);
        if moved {
            self.collect();
        }
        moved
    }

    /// Rapproche (`factor` < 1) ou éloigne (`factor` > 1) la caméra en orbite, dans ses limites.
    pub fn zoom(&mut self, factor: f32) -> bool {
        let moved = self.scene.zoom(factor);
        if moved {
            self.collect();
        }
        moved
    }

    /// Choisit l'effet d'image (« aucun » ou « noir-et-blanc ») et son intensité, de 0 à 1.
    #[wasm_bindgen(js_name = setEffect)]
    pub fn set_effect(&mut self, id: &str, intensity: f32) -> Result<(), JsError> {
        let effect = match id {
            "aucun" => PostEffect::None,
            "noir-et-blanc" => PostEffect::Monochrome,
            _ => return Err(fail("bad-effect", format!("effet inconnu : {id}"))),
        };
        self.renderer.set_effect(effect, intensity);
        Ok(())
    }

    /// Ce que le moteur sait de l'appareil (objet simple, lu par l'interface).
    pub fn info(&self) -> JsValue {
        let o = Object::new();
        set(&o, "version", engine_core::ENGINE_VERSION);
        set(&o, "api", self.device_info.api.id());
        set(&o, "adapter", self.device_info.adapter.as_str());
        set(&o, "software", self.device_info.software);
        set(&o, "mobile", self.device_info.mobile);
        set(&o, "compute", self.device_info.api.has_compute());
        set(&o, "quality", self.quality.profile_id());
        set(&o, "msaa", self.renderer.sample_count());
        set(&o, "maxTexture", self.max_texture);
        set(&o, "format", format!("{:?}", self.config.format));
        set(&o, "maxEntities", MAX_ENTITIES as u32);
        o.into()
    }

    /// Mesures du moment : images par seconde, durée d'une image, taille de dessin.
    pub fn stats(&self) -> JsValue {
        let o = Object::new();
        set(&o, "fps", self.clock.fps());
        set(&o, "frameMs", self.clock.average_frame_ms());
        set(&o, "frames", self.clock.frames() as f64);
        set(&o, "skipped", self.skipped as f64);
        set(&o, "errors", self.errors.load(Ordering::Relaxed));
        set(&o, "lost", self.lost.load(Ordering::Relaxed) == 1);
        set(&o, "width", self.config.width);
        set(&o, "height", self.config.height);
        set(&o, "entities", self.scene.len() as u32);
        set(
            &o,
            "scene",
            match self.demo {
                demo::Demo::Cubes(_) => "cubes",
                demo::Demo::Objects => "objets",
                demo::Demo::Flat => "plan",
            },
        );
        let (effect, intensity) = self.renderer.effect();
        set(
            &o,
            "effect",
            match effect {
                PostEffect::None => "aucun",
                PostEffect::Monochrome => "noir-et-blanc",
            },
        );
        set(&o, "intensity", intensity);
        set(&o, "updateMs", self.update_ms.value());
        set(&o, "steps", self.step.steps() as f64);
        set(&o, "droppedSteps", self.step.dropped() as f64);
        o.into()
    }
}
