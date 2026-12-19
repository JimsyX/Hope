//! Outils communs aux tests de rendu réel hors écran : on dessine une image et on lit ses pixels.
//!
//! Il faut une carte graphique ou un rendu logiciel (lavapipe/llvmpipe). Sans eux, le test est
//! ignoré, sauf si `ENGINE_REQUIRE_GPU=1` (c'est le cas dans la CI, qui installe lavapipe).

#![allow(dead_code)]

use engine_core::frame::FrameData;
use engine_render::{BACKGROUND_SRGB, PostEffect, Renderer, supported_sample_count};

pub struct Gpu {
    pub adapter: wgpu::Adapter,
    pub device: wgpu::Device,
    pub queue: wgpu::Queue,
}

pub fn gpu() -> Option<Gpu> {
    let mut desc = wgpu::InstanceDescriptor::new_without_display_handle_from_env();
    if std::env::var_os("WGPU_BACKEND").is_none() {
        desc.backends = wgpu::Backends::VULKAN | wgpu::Backends::GL;
    }
    let instance = wgpu::Instance::new(desc);
    let adapter =
        pollster::block_on(instance.request_adapter(&wgpu::RequestAdapterOptions::default())).ok();
    let Some(adapter) = adapter else {
        assert!(
            std::env::var_os("ENGINE_REQUIRE_GPU").is_none(),
            "aucune carte graphique alors que ENGINE_REQUIRE_GPU est demandé"
        );
        eprintln!("aucune carte graphique : test de rendu ignoré");
        return None;
    };
    let (device, queue) = pollster::block_on(adapter.request_device(&wgpu::DeviceDescriptor {
        required_limits:
            wgpu::Limits::downlevel_webgl2_defaults().using_resolution(adapter.limits()),
        ..Default::default()
    }))
    .expect("appareil graphique");
    eprintln!("rendu avec : {:?}", adapter.get_info());
    Some(Gpu {
        adapter,
        device,
        queue,
    })
}

/// Une image lue : largeur, hauteur et pixels RGBA ligne par ligne.
#[derive(Debug, Clone, PartialEq)]
pub struct Image {
    pub width: u32,
    pub height: u32,
    pub pixels: Vec<[u8; 4]>,
}

impl Image {
    pub fn at(&self, x: u32, y: u32) -> [u8; 4] {
        self.pixels[(y * self.width + x) as usize]
    }

    /// Part de l'image qui n'est pas le fond.
    pub fn covered(&self) -> f32 {
        self.pixels
            .iter()
            .filter(|p| !close(**p, background(), 4))
            .count() as f32
            / self.pixels.len() as f32
    }
}

pub struct Options {
    pub width: u32,
    pub height: u32,
    pub format: wgpu::TextureFormat,
    pub msaa: u32,
    pub effect: PostEffect,
    pub intensity: f32,
}

impl Default for Options {
    fn default() -> Self {
        Self {
            width: 96,
            height: 64,
            format: wgpu::TextureFormat::Rgba8UnormSrgb,
            msaa: 1,
            effect: PostEffect::None,
            intensity: 1.0,
        }
    }
}

/// Dessine `frame` et renvoie l'image.
pub fn draw(gpu: &Gpu, options: &Options, frame: &FrameData) -> Image {
    let mut renderer = renderer(gpu, options);
    capture(gpu, options, &mut renderer, frame)
}

/// Un moteur de rendu aux réglages donnés (pour lui envoyer des formes ou des images avant).
pub fn renderer(gpu: &Gpu, options: &Options) -> Renderer {
    let samples = supported_sample_count(&gpu.adapter, options.msaa);
    let mut renderer = Renderer::new(
        &gpu.device,
        &gpu.queue,
        options.format,
        options.width,
        options.height,
        samples,
    );
    renderer.set_effect(options.effect, options.intensity);
    renderer
}

/// Dessine `frame` avec ce moteur de rendu et renvoie l'image.
pub fn capture(gpu: &Gpu, options: &Options, renderer: &mut Renderer, frame: &FrameData) -> Image {
    let Gpu { device, queue, .. } = gpu;
    let (w, h) = (options.width, options.height);
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("image"),
        size: wgpu::Extent3d {
            width: w,
            height: h,
            depth_or_array_layers: 1,
        },
        mip_level_count: 1,
        sample_count: 1,
        dimension: wgpu::TextureDimension::D2,
        format: options.format,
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

    let row =
        (w * 4).div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("lecture"),
        size: u64::from(row * h),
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
                rows_per_image: Some(h),
            },
        },
        target.size(),
    );
    queue.submit([encoder.finish()]);
    buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, |r| r.expect("lecture de l'image"));
    device
        .poll(wgpu::PollType::wait_indefinitely())
        .expect("attente du GPU");
    let data = buffer.slice(..).get_mapped_range().expect("image lisible");
    let pixels = (0..h)
        .flat_map(|y| (0..w).map(move |x| (y, x)))
        .map(|(y, x)| {
            let i = (y * row + x * 4) as usize;
            [data[i], data[i + 1], data[i + 2], data[i + 3]]
        })
        .collect();
    Image {
        width: w,
        height: h,
        pixels,
    }
}

pub fn close(a: [u8; 4], b: [u8; 4], tolerance: i32) -> bool {
    a.iter()
        .zip(b)
        .all(|(&x, y)| (i32::from(x) - i32::from(y)).abs() <= tolerance)
}

pub fn background() -> [u8; 4] {
    let [r, g, b] = BACKGROUND_SRGB.map(|c| (c * 255.0).round() as u8);
    [r, g, b, 255]
}
