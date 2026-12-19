//! Rendu du moteur avec wgpu (phases 14a et 14b : un seul appel de dessin pour tous les cubes).
//!
//! wgpu dessine avec WebGPU dans les navigateurs qui le permettent, avec WebGL2 sinon, et avec
//! Vulkan, Direct3D 12, Metal ou OpenGL en natif. Ce crate ne sait rien de la page web : il
//! reçoit un `Device`, une `Queue` et une texture où dessiner.

pub mod mesh;
mod renderer;

pub use renderer::{DEPTH_FORMAT, Instance, Renderer, supported_sample_count};

/// Le shader WGSL de la scène de démonstration.
pub const SHADER: &str = include_str!("shader.wgsl");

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

    #[test]
    fn the_shader_is_valid_wgsl() {
        let module = naga::front::wgsl::parse_str(SHADER).expect("WGSL illisible");
        naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&module)
        .expect("WGSL invalide");
        let entries: Vec<_> = module
            .entry_points
            .iter()
            .map(|e| e.name.as_str())
            .collect();
        assert_eq!(entries, ["vs_main", "fs_main"]);
    }

    #[test]
    fn the_shader_translates_to_webgl2() {
        // Avec WebGL2, wgpu traduit le WGSL en GLSL ES 3.00 : on vérifie que cette traduction réussit.
        use naga::back::glsl;
        let module = naga::front::wgsl::parse_str(SHADER).unwrap();
        let info = naga::valid::Validator::new(
            naga::valid::ValidationFlags::all(),
            naga::valid::Capabilities::empty(),
        )
        .validate(&module)
        .unwrap();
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
            .unwrap_or_else(|e| panic!("{entry} : {e}"));
            assert!(out.starts_with("#version 300 es"), "{out}");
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
