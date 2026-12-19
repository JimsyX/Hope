//! Fondations du moteur graphique de l'écosystème (phases 14a et 14b).
//!
//! Ce crate ne dépend d'aucune carte graphique : il décrit le temps de jeu ([`clock`]),
//! la boucle de jeu à pas fixe ([`step`]), les capacités de l'appareil et le niveau de qualité
//! choisi ([`caps`]), et les calculs de la scène de démonstration ([`demo`]). Tout y est
//! testable sans GPU.

pub mod caps;
pub mod clock;
pub mod demo;
pub mod step;

/// Les calculs 3D (vecteurs, matrices, quaternions) : glam, la bibliothèque qu'utilise aussi Bevy.
pub use glam;

/// Version du moteur, affichée dans le Laboratoire moteur.
pub const ENGINE_VERSION: &str = env!("CARGO_PKG_VERSION");
