//! Rendu du moteur avec wgpu (phases 14a à 14d) : formes de base et formes chargées éclairées,
//! images de surface, couche 2D (sprites et texte) et passe d'effets. Il dessine un [`engine_core::frame::FrameData`] et ne connaît pas
//! l'ECS.
//!
//! wgpu dessine avec WebGPU dans les navigateurs qui le permettent, avec WebGL2 sinon, et avec
//! Vulkan, Direct3D 12, Metal ou OpenGL en natif. Ce crate ne sait rien de la page web : il
//! reçoit un `Device`, une `Queue` et une texture où dessiner.

pub mod font;
pub mod mesh;
pub mod model;
mod renderer;

pub use model::UploadedModel;
pub use renderer::{
    DEPTH_FORMAT, OUTLINE_COLOR, OUTLINE_WIDTH, PostEffect, Renderer, SCENE_FORMAT, UploadError,
    supported_sample_count,
};

/// Le shader de la passe 3D.
pub const SCENE_SHADER: &str = include_str!("scene.wgsl");
/// Le shader du contour de l'objet choisi (éditeur de scène, 14e).
pub const OUTLINE_SHADER: &str = include_str!("outline.wgsl");
/// Le shader de la couche 2D (sprites et lettres).
pub const OVERLAY_SHADER: &str = include_str!("overlay.wgsl");
/// Le shader de la passe d'effets.
pub const POST_SHADER: &str = include_str!("post.wgsl");
/// Tous les shaders, avec leur nom.
pub const SHADERS: [(&str, &str); 4] = [
    ("scene", SCENE_SHADER),
    ("contour", OUTLINE_SHADER),
    ("couche 2D", OVERLAY_SHADER),
    ("effets", POST_SHADER),
];

/// Couleur du fond, telle qu'on la voit à l'écran (sRGB).
pub const BACKGROUND_SRGB: [f64; 3] = [0.06, 0.07, 0.11];

/// Convertit une composante sRGB (ce qu'on voit) en valeur linéaire (ce que la carte calcule).
pub fn srgb_to_linear(c: f64) -> f64 {
    if c <= 0.04045 {
        c / 12.92
    } else {
        ((c + 0.055) / 1.055).powf(2.4)
    }
}

/// Couleur d'effacement selon le format de l'écran : un écran sRGB attend du linéaire.
pub fn clear_color(target_is_srgb: bool) -> wgpu::Color {
    let [r, g, b] = if target_is_srgb {
        BACKGROUND_SRGB.map(srgb_to_linear)
    } else {
        BACKGROUND_SRGB
    };
    wgpu::Color { r, g, b, a: 1.0 }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn parse(name: &str, source: &str) -> (naga::Module, naga::valid::ModuleInfo) {
        let module = naga::front::wgsl::parse_str(source)
            .unwrap_or_else(|e| panic!("{name} : WGSL illisible\n{}", e.emit_to_string(source)));
        let info = naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&module)
        .unwrap_or_else(|e| panic!("{name} : WGSL invalide {e:?}"));
        (module, info)
    }

    #[test]
    fn the_shaders_are_valid_wgsl() {
        for (name, source) in SHADERS {
            let (module, _) = parse(name, source);
            let entries: Vec<_> = module
                .entry_points
                .iter()
                .map(|e| e.name.as_str())
                .collect();
            assert_eq!(entries, ["vs_main", "fs_main"], "{name}");
        }
    }

    #[test]
    fn the_shaders_translate_to_webgl2() {
        // Avec WebGL2, wgpu traduit le WGSL en GLSL ES 3.00 : on vérifie que cette traduction réussit.
        use naga::back::glsl;
        for (name, source) in SHADERS {
            let (module, info) = parse(name, source);
            let options = glsl::Options {
                version: glsl::Version::Embedded {
                    version: 300,
                    is_webgl: true,
                },
                ..Default::default()
            };
            for (stage, entry) in [
                (naga::ShaderStage::Vertex, "vs_main"),
                (naga::ShaderStage::Fragment, "fs_main"),
            ] {
                let pipeline = glsl::PipelineOptions {
                    shader_stage: stage,
                    entry_point: entry.into(),
                    multiview: None,
                };
                let mut out = String::new();
                glsl::Writer::new(
                    &mut out,
                    &module,
                    &info,
                    &options,
                    &pipeline,
                    naga::proc::BoundsCheckPolicies::default(),
                )
                .and_then(|mut w| w.write())
                .unwrap_or_else(|e| panic!("{name} {entry} : {e}"));
                assert!(out.starts_with("#version 300 es"), "{out}");
            }
        }
    }

    #[test]
    fn clear_color_matches_the_screen_format() {
        let srgb = clear_color(true);
        let plain = clear_color(false);
        assert!((plain.r - 0.06).abs() < 1e-9);
        assert!(srgb.r < plain.r && srgb.r > 0.0);
        assert!((srgb_to_linear(1.0) - 1.0).abs() < 1e-9);
    }
}
