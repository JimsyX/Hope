//! Les limites des ressources : elles protègent la mémoire (surtout celle des téléphones) et
//! refusent proprement un fichier démesuré ou piégé, avant de le décoder.

use engine_core::caps::Quality;

/// Les limites d'un chargement.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Limits {
    /// Taille maximale d'un fichier (octets).
    pub max_file_bytes: u64,
    /// Côté maximal d'une image, en points. Une photo JPEG plus grande est réduite au décodage ;
    /// une image PNG plus grande est refusée.
    pub max_image_side: u32,
    /// Sommets au plus dans un modèle 3D (toutes ses parties).
    pub max_vertices: u64,
    /// Triangles au plus dans un modèle 3D.
    pub max_triangles: u64,
    /// Images au plus dans un modèle 3D.
    pub max_model_images: usize,
    /// Durée maximale d'un son chargé d'un coup, en secondes.
    pub max_sound_seconds: f64,
    /// Mémoire totale réservée aux ressources décodées (octets).
    pub budget_bytes: u64,
}

const MIB: u64 = 1024 * 1024;

impl Limits {
    /// Les limites selon la qualité choisie pour l'appareil.
    pub fn for_quality(quality: Quality) -> Self {
        match quality {
            Quality::Standard => Self {
                max_file_bytes: 64 * MIB,
                max_image_side: 4096,
                max_vertices: 2_000_000,
                max_triangles: 2_000_000,
                max_model_images: 32,
                max_sound_seconds: 180.0,
                budget_bytes: 512 * MIB,
            },
            Quality::Light => Self {
                max_file_bytes: 32 * MIB,
                max_image_side: 2048,
                max_vertices: 500_000,
                max_triangles: 500_000,
                max_model_images: 16,
                max_sound_seconds: 90.0,
                budget_bytes: 192 * MIB,
            },
        }
    }
}

impl Default for Limits {
    fn default() -> Self {
        Self::for_quality(Quality::Light)
    }
}
