//! La scène d'essai du Laboratoire moteur : une grille de cubes qui tournent, de 1 à 10 000.

use glam::Vec3;

use crate::{EntityDesc, MAX_ENTITIES, Scene, Shape, Spin, Tint, Transform};

/// Largeur de la grille, en unités de la scène : elle tient dans le champ de la caméra
/// (`engine_core::demo`) en paysage comme en carré.
pub const GRID_EXTENT: f32 = 2.6;

/// Les choix proposés dans le Laboratoire.
pub const COUNTS: [usize; 4] = [1, 100, 1_000, 10_000];

/// Nombre pseudo-aléatoire stable entre 0 et 1, tiré de `i` (même scène à chaque fois).
fn noise(i: u32, salt: u32) -> f32 {
    let mut x = i.wrapping_mul(0x9E37_79B9) ^ salt.wrapping_mul(0x85EB_CA6B);
    x ^= x >> 16;
    x = x.wrapping_mul(0x7FEB_352D);
    x ^= x >> 15;
    x = x.wrapping_mul(0x846C_A68B);
    x ^= x >> 16;
    (x >> 8) as f32 / (1u32 << 24) as f32
}

/// Position et taille du `i`-ème cube d'une grille de `count` cubes.
pub fn grid_slot(i: usize, count: usize) -> (Vec3, f32) {
    if count <= 1 {
        return (Vec3::ZERO, 1.0);
    }
    let side = (count as f32).sqrt().ceil() as usize;
    let spacing = GRID_EXTENT / side as f32;
    let centre = (side as f32 - 1.0) / 2.0;
    let (col, row) = ((i % side) as f32, (i / side) as f32);
    let pos = Vec3::new((col - centre) * spacing, (centre - row) * spacing, 0.0);
    (pos, spacing * 0.55)
}

/// Remplace le contenu de la scène par `count` cubes (borné à 1..=[`MAX_ENTITIES`]).
/// Renvoie le nombre d'objets créés.
pub fn fill(scene: &mut Scene, count: usize) -> usize {
    let count = count.clamp(1, MAX_ENTITIES);
    scene.clear();
    for i in 0..count {
        let (pos, scale) = grid_slot(i, count);
        let n = i as u32;
        let spin = if count == 1 {
            // Le cube seul garde l'allure de la phase 14a.
            Spin::new(Vec3::new(0.4, 0.9, 0.0), 1.0)
        } else {
            let axis = Vec3::new(noise(n, 1) - 0.5, noise(n, 2) - 0.5, noise(n, 3) - 0.5);
            Spin::new(axis, 0.6 + 1.8 * noise(n, 4))
        };
        let tint = if count == 1 {
            Vec3::ONE
        } else {
            Vec3::new(noise(n, 5), noise(n, 6), noise(n, 7)) * 0.45 + Vec3::splat(0.55)
        };
        scene.spawn(EntityDesc {
            transform: Transform::at(pos).with_scale(scale),
            spin: Some(spin),
            tint: Tint(tint),
            shape: Some(Shape::Cube),
        });
    }
    scene.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use engine_core::demo::view_projection;
    use glam::Vec4;

    #[test]
    fn every_count_is_created() {
        let mut scene = Scene::new();
        for count in COUNTS {
            assert_eq!(fill(&mut scene, count), count);
        }
        assert_eq!(fill(&mut scene, 0), 1, "au moins un cube");
        assert_eq!(fill(&mut scene, usize::MAX), MAX_ENTITIES);
    }

    #[test]
    fn the_grid_fits_in_the_camera() {
        for count in COUNTS {
            for i in [0, count / 2, count - 1] {
                let (pos, scale) = grid_slot(i, count);
                // Un cube tourné peut déborder de sa demi-diagonale (√3 / 2).
                let reach = scale * 0.87;
                for corner in [Vec3::new(-1.0, -1.0, 0.0), Vec3::new(1.0, 1.0, 0.0)] {
                    let p = pos + corner * reach;
                    let clip = view_projection(1.0) * Vec4::new(p.x, p.y, p.z, 1.0);
                    let ndc = clip.truncate() / clip.w;
                    assert!(
                        ndc.x.abs() <= 1.0 && ndc.y.abs() <= 1.0,
                        "{count} n°{i} : {ndc:?}"
                    );
                }
            }
        }
    }

    #[test]
    fn neighbours_do_not_overlap() {
        let (a, scale) = grid_slot(0, 100);
        let (b, _) = grid_slot(1, 100);
        assert!(a.distance(b) > scale * 1.6, "cubes trop proches");
    }

    #[test]
    fn noise_is_stable_and_bounded() {
        for i in 0..1000 {
            let v = noise(i, 3);
            assert!((0.0..1.0).contains(&v));
            assert_eq!(v, noise(i, 3));
        }
    }

    #[test]
    fn ten_thousand_objects_update() {
        let mut scene = Scene::new();
        fill(&mut scene, 10_000);
        let mut before = Vec::new();
        scene.draw_list(&mut before);
        let start = std::time::Instant::now();
        for _ in 0..60 {
            scene.fixed_update();
        }
        let per_step = start.elapsed().as_secs_f64() * 1000.0 / 60.0;
        let mut after = Vec::new();
        scene.draw_list(&mut after);
        assert_eq!(after.len(), 10_000);
        assert!(
            before.iter().zip(&after).all(|(b, a)| b.model != a.model),
            "tous tournent"
        );
        // Mesure indicative (version de test, non optimisée) ; le budget réel est vérifié dans le
        // navigateur, en WebAssembly optimisé.
        println!("10 000 objets : {per_step:.3} ms par pas");
    }
}
