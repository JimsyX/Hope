//! La scène du moteur (phase 14b) : des entités, leurs composants et les systèmes qui les font
//! vivre.
//!
//! **Façade** : l'ECS est `bevy_ecs`, mais rien de Bevy ne sort de ce crate. Le reste du moteur,
//! l'éditeur et, plus tard, les projets ne voient que [`Scene`], [`EntityId`] et nos composants
//! ([`Transform`], [`Spin`], [`Tint`], [`Shape`]). On pourra changer d'ECS sans toucher aux
//! projets (ADR-112).
//!
//! > En clair : une **entité** est un objet du jeu (un cube, un personnage), sans rien dedans.
//! > On lui ajoute des **composants** (une position, une couleur, une vitesse de rotation), et
//! > des **systèmes** font évoluer tous les objets qui ont les mêmes composants, à chaque pas.

mod components;
pub mod demo;
mod scene;

pub use components::{Shape, Spin, Tint, Transform};
pub use scene::{Drawable, EntityDesc, EntityId, MAX_ENTITIES, Scene};
