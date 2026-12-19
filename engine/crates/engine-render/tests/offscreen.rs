//! Rendu réel hors écran, sur l'ordinateur : on dessine une image et on lit ses pixels.
//!
//! Il faut une carte graphique ou un rendu logiciel (lavapipe/llvmpipe). Sans eux, le test est
//! ignoré, sauf si `ENGINE_REQUIRE_GPU=1` (c'est le cas dans la CI, qui installe lavapipe).

use engine_render::{BACKGROUND_SRGB, Renderer, supported_sample_count};

const W: u32 = 96;
const H: u32 = 64;

fn adapter() -> Option<(wgpu::Adapter, wgpu::Device, wgpu::Queue)> {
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
    Some((adapter, device, queue))
}

/// Dessine la scène au temps `t` et renvoie les pixels (RGBA, ligne par ligne).
fn draw(
    adapter: &wgpu::Adapter,
    device: &wgpu::Device,
    queue: &wgpu::Queue,
    format: wgpu::TextureFormat,
    msaa: u32,
    t: f32,
) -> Vec<[u8; 4]> {
    let samples = supported_sample_count(adapter, format, msaa);
    let renderer = Renderer::new(device, queue, format, W, H, samples);
    let target = device.create_texture(&wgpu::TextureDescriptor {
        label: Some("image"),
        size: wgpu::Extent3d {
            width: W,
            height: H,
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
    renderer.render(device, queue, &target.create_view(&Default::default()), t);

    let row =
        (W * 4).div_ceil(wgpu::COPY_BYTES_PER_ROW_ALIGNMENT) * wgpu::COPY_BYTES_PER_ROW_ALIGNMENT;
    let buffer = device.create_buffer(&wgpu::BufferDescriptor {
        label: Some("lecture"),
        size: u64::from(row * H),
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
                rows_per_image: Some(H),
            },
        },
        wgpu::Extent3d {
            width: W,
            height: H,
            depth_or_array_layers: 1,
        },
    );
    queue.submit([encoder.finish()]);
    buffer
        .slice(..)
        .map_async(wgpu::MapMode::Read, |r| r.expect("lecture de l'image"));
    device
        .poll(wgpu::PollType::wait_indefinitely())
        .expect("attente du GPU");
    let data = buffer.slice(..).get_mapped_range().expect("image lisible");
    (0..H)
        .flat_map(|y| (0..W).map(move |x| (y, x)))
        .map(|(y, x)| {
            let i = (y * row + x * 4) as usize;
            [data[i], data[i + 1], data[i + 2], data[i + 3]]
        })
        .collect()
}

fn at(pixels: &[[u8; 4]], x: u32, y: u32) -> [u8; 4] {
    pixels[(y * W + x) as usize]
}

fn close(a: [u8; 4], b: [u8; 4], tolerance: i32) -> bool {
    a.iter()
        .zip(b)
        .all(|(&x, y)| (i32::from(x) - i32::from(y)).abs() <= tolerance)
}

fn background() -> [u8; 4] {
    let [r, g, b] = BACKGROUND_SRGB.map(|c| (c * 255.0).round() as u8);
    [r, g, b, 255]
}

#[test]
fn draws_the_cube_on_the_background() {
    let Some((adapter, device, queue)) = adapter() else {
        return;
    };
    let pixels = draw(
        &adapter,
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8UnormSrgb,
        1,
        0.7,
    );
    // Les coins montrent le fond, le centre montre le cube.
    for (x, y) in [(0, 0), (W - 1, 0), (0, H - 1), (W - 1, H - 1)] {
        assert!(
            close(at(&pixels, x, y), background(), 2),
            "coin ({x},{y}) : {:?}",
            at(&pixels, x, y)
        );
    }
    let center = at(&pixels, W / 2, H / 2);
    assert!(
        !close(center, background(), 20),
        "le cube n'est pas dessiné : {center:?}"
    );
    let covered = pixels
        .iter()
        .filter(|p| !close(**p, background(), 4))
        .count();
    let share = covered as f32 / pixels.len() as f32;
    assert!(
        (0.05..0.6).contains(&share),
        "part de l'image couverte par le cube : {share}"
    );
}

#[test]
fn manual_srgb_encoding_matches_an_srgb_screen() {
    // WebGPU donne souvent un écran non sRGB : le shader encode alors lui-même. Le résultat
    // doit être le même qu'avec un écran sRGB.
    let Some((adapter, device, queue)) = adapter() else {
        return;
    };
    let srgb = draw(
        &adapter,
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8UnormSrgb,
        1,
        1.3,
    );
    let plain = draw(
        &adapter,
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8Unorm,
        1,
        1.3,
    );
    let differing = srgb
        .iter()
        .zip(&plain)
        .filter(|(a, b)| !close(**a, **b, 3))
        .count();
    assert!(differing < srgb.len() / 100, "{differing} pixels diffèrent");
}

#[test]
fn antialiasing_still_draws_the_same_scene() {
    let Some((adapter, device, queue)) = adapter() else {
        return;
    };
    let plain = draw(
        &adapter,
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8UnormSrgb,
        1,
        2.0,
    );
    let smooth = draw(
        &adapter,
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8UnormSrgb,
        4,
        2.0,
    );
    assert!(close(
        at(&smooth, W / 2, H / 2),
        at(&plain, W / 2, H / 2),
        6
    ));
    assert!(close(at(&smooth, 0, 0), background(), 2));
}

#[test]
fn the_cube_moves_over_time() {
    let Some((adapter, device, queue)) = adapter() else {
        return;
    };
    let a = draw(
        &adapter,
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8UnormSrgb,
        1,
        0.0,
    );
    let b = draw(
        &adapter,
        &device,
        &queue,
        wgpu::TextureFormat::Rgba8UnormSrgb,
        1,
        1.0,
    );
    assert_ne!(a, b);
}
