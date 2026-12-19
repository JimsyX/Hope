//! Les composants proposés par le moteur. Ce sont de simples données, sans comportement caché.

use bevy_ecs::component::Component;
use glam::{Mat4, Quat, Vec3};

/// Où se trouve un objet, comment il est tourné et sa taille (identique sur les trois axes,
/// pour que l'éclairage reste juste sans calcul supplémentaire).
#[derive(Component, Debug, Clone, Copy, PartialEq)]
pub struct Transform {
    pub translation: Vec3,
    pub rotation: Quat,
    pub scale: f32,
}

impl Default for Transform {
    fn default() -> Self {
        Self {
            translation: Vec3::ZERO,
            rotation: Quat::IDENTITY,
            scale: 1.0,
        }
    }
}

impl Transform {
    pub fn at(translation: Vec3) -> Self {
        Self {
            translation,
            ..Self::default()
        }
    }

    pub fn with_scale(mut self, scale: f32) -> Self {
        self.scale = scale;
        self
    }

    /// La matrice « modèle » envoyée à la carte graphique.
    pub fn matrix(&self) -> Mat4 {
        Mat4::from_scale_rotation_translation(
            Vec3::splat(self.scale),
            self.rotation,
            self.translation,
        )
    }
}

/// L'objet tourne sur lui-même autour de `axis`, à `speed` radians par seconde.
#[derive(Component, Debug, Clone, Copy, PartialEq)]
pub struct Spin {
    pub axis: Vec3,
    pub speed: f32,
}

impl Spin {
    /// L'axe est normalisé ; un axe nul ou invalide devient l'axe vertical.
    pub fn new(axis: Vec3, speed: f32) -> Self {
        Self {
            axis: axis.try_normalize().unwrap_or(Vec3::Y),
            speed: if speed.is_finite() { speed } else { 0.0 },
        }
    }
}

/// Teinte multipliée par les couleurs de la forme (1, 1, 1 : couleurs d'origine).
#[derive(Component, Debug, Clone, Copy, PartialEq)]
pub struct Tint(pub Vec3);

impl Default for Tint {
    fn default() -> Self {
        Self(Vec3::ONE)
    }
}

/// La forme dessinée. Seul le cube existe en 14b ; les modèles importés arriveront en 14d.
#[derive(Component, Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum Shape {
    #[default]
    Cube,
}
