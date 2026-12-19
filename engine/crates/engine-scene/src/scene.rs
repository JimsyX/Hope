use bevy_ecs::prelude::*;
use engine_core::step::FIXED_DT;
use glam::{Mat4, Quat, Vec3};

use crate::components::{Shape, Spin, Tint, Transform};

/// Garde-fou : au-delà, la scène refuse de nouveaux objets (mémoire d'un téléphone).
pub const MAX_ENTITIES: usize = 50_000;

/// Identifiant d'un objet de la scène, stable tant que l'objet existe.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct EntityId(u64);

impl EntityId {
    pub fn to_bits(self) -> u64 {
        self.0
    }
}

/// Ce qu'on donne pour créer un objet.
#[derive(Debug, Clone, Copy, Default)]
pub struct EntityDesc {
    pub transform: Transform,
    pub spin: Option<Spin>,
    pub tint: Tint,
    pub shape: Option<Shape>,
}

/// Un objet à dessiner : sa matrice et sa teinte.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Drawable {
    pub model: Mat4,
    pub tint: Vec3,
    pub shape: Shape,
}

/// Marque les objets de la scène. Dans bevy_ecs, les ressources sont aussi des entités : seules
/// celles qui portent cette marque sont des objets du jeu.
#[derive(Component, Debug, Clone, Copy)]
struct Object;

/// Le temps du pas en cours, lu par les systèmes.
#[derive(Resource, Debug, Clone, Copy)]
struct StepTime {
    dt: f32,
}

/// Fait tourner les objets qui ont un [`Spin`].
fn spin(time: Res<StepTime>, mut query: Query<(&mut Transform, &Spin)>) {
    let dt = time.dt;
    for (mut transform, spin) in &mut query {
        let turn = Quat::from_axis_angle(spin.axis, spin.speed * dt);
        transform.rotation = (turn * transform.rotation).normalize();
    }
}

/// Une scène : le monde de l'ECS et les systèmes du pas fixe.
pub struct Scene {
    world: World,
    fixed_update: Schedule,
    count: usize,
    elapsed: f64,
    steps: u64,
}

impl Default for Scene {
    fn default() -> Self {
        Self::new()
    }
}

impl Scene {
    pub fn new() -> Self {
        let mut world = World::new();
        world.insert_resource(StepTime { dt: FIXED_DT });
        let mut fixed_update = Schedule::default();
        // Un seul fil d'exécution : identique sur le web, l'ordinateur et Android.
        fixed_update.set_executor(bevy_ecs::schedule::SingleThreadedExecutor::new());
        fixed_update.add_systems(spin);
        Self {
            world,
            fixed_update,
            count: 0,
            elapsed: 0.0,
            steps: 0,
        }
    }

    /// Crée un objet. Renvoie `None` si la scène est pleine ([`MAX_ENTITIES`]).
    pub fn spawn(&mut self, desc: EntityDesc) -> Option<EntityId> {
        if self.len() >= MAX_ENTITIES {
            return None;
        }
        let mut entity = self.world.spawn((Object, desc.transform, desc.tint));
        if let Some(spin) = desc.spin {
            entity.insert(spin);
        }
        if let Some(shape) = desc.shape {
            entity.insert(shape);
        }
        let id = EntityId(entity.id().to_bits());
        self.count += 1;
        Some(id)
    }

    fn entity(&self, id: EntityId) -> Option<Entity> {
        let entity = Entity::try_from_bits(id.0)?;
        self.world.get::<Object>(entity).is_some().then_some(entity)
    }

    /// Retire un objet. Renvoie `false` s'il n'existait pas (ou plus).
    pub fn despawn(&mut self, id: EntityId) -> bool {
        match self.entity(id) {
            Some(entity) if self.world.despawn(entity) => {
                self.count -= 1;
                true
            }
            _ => false,
        }
    }

    pub fn contains(&self, id: EntityId) -> bool {
        self.entity(id).is_some()
    }

    /// Nombre d'objets dans la scène.
    pub fn len(&self) -> usize {
        self.count
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }

    /// Retire tous les objets.
    pub fn clear(&mut self) {
        let mut query = self.world.query_filtered::<Entity, With<Object>>();
        let all: Vec<Entity> = query.iter(&self.world).collect();
        for entity in all {
            self.world.despawn(entity);
        }
        self.count = 0;
    }

    pub fn transform(&self, id: EntityId) -> Option<Transform> {
        self.world.get::<Transform>(self.entity(id)?).copied()
    }

    pub fn set_transform(&mut self, id: EntityId, transform: Transform) -> bool {
        let Some(entity) = self.entity(id) else {
            return false;
        };
        match self.world.get_mut::<Transform>(entity) {
            Some(mut t) => {
                *t = transform;
                true
            }
            None => false,
        }
    }

    /// Exécute un pas de jeu de durée [`FIXED_DT`].
    pub fn fixed_update(&mut self) {
        self.world.resource_mut::<StepTime>().dt = FIXED_DT;
        self.fixed_update.run(&mut self.world);
        self.steps += 1;
        self.elapsed += f64::from(FIXED_DT);
    }

    /// Temps de jeu écoulé (somme des pas), en secondes.
    pub fn elapsed(&self) -> f64 {
        self.elapsed
    }

    /// Nombre de pas exécutés.
    pub fn steps(&self) -> u64 {
        self.steps
    }

    /// Remplit `out` avec les objets qui ont une forme (le contenu précédent est effacé).
    pub fn draw_list(&mut self, out: &mut Vec<Drawable>) {
        out.clear();
        let mut query = self.world.query::<(&Transform, &Tint, &Shape)>();
        out.extend(query.iter(&self.world).map(|(t, tint, shape)| Drawable {
            model: t.matrix(),
            tint: tint.0,
            shape: *shape,
        }));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f32::consts::PI;

    fn cube(at: Vec3) -> EntityDesc {
        EntityDesc {
            transform: Transform::at(at),
            shape: Some(Shape::Cube),
            ..Default::default()
        }
    }

    #[test]
    fn spawn_despawn_and_ids() {
        let mut scene = Scene::new();
        assert!(scene.is_empty());
        let a = scene.spawn(cube(Vec3::X)).unwrap();
        let b = scene.spawn(cube(Vec3::Y)).unwrap();
        assert_ne!(a, b);
        assert_eq!(scene.len(), 2);
        assert_eq!(scene.transform(a).unwrap().translation, Vec3::X);
        assert!(scene.despawn(a));
        assert!(!scene.despawn(a), "un objet ne disparaît qu'une fois");
        assert!(!scene.contains(a));
        assert_eq!(scene.transform(a), None);
        assert!(scene.contains(b));
        assert_eq!(scene.len(), 1);
        // Un identifiant fabriqué ne désigne rien.
        assert!(!scene.contains(EntityId(u64::MAX)));
        scene.clear();
        assert!(scene.is_empty());
    }

    #[test]
    fn set_transform_changes_only_that_object() {
        let mut scene = Scene::new();
        let a = scene.spawn(cube(Vec3::ZERO)).unwrap();
        let b = scene.spawn(cube(Vec3::ZERO)).unwrap();
        assert!(scene.set_transform(a, Transform::at(Vec3::Z).with_scale(2.0)));
        assert_eq!(scene.transform(a).unwrap().scale, 2.0);
        assert_eq!(scene.transform(b).unwrap(), Transform::default());
        scene.despawn(a);
        assert!(!scene.set_transform(a, Transform::default()));
    }

    #[test]
    fn spin_turns_by_speed_times_time() {
        let mut scene = Scene::new();
        let id = scene
            .spawn(EntityDesc {
                spin: Some(Spin::new(Vec3::Y, PI)),
                ..cube(Vec3::ZERO)
            })
            .unwrap();
        let still = scene.spawn(cube(Vec3::ZERO)).unwrap();
        for _ in 0..60 {
            scene.fixed_update();
        }
        // π rad/s pendant une seconde : un demi-tour.
        let r = scene.transform(id).unwrap().rotation;
        let expected = Quat::from_rotation_y(PI);
        assert!(r.dot(expected).abs() > 0.9999, "{r:?}");
        assert_eq!(scene.transform(still).unwrap().rotation, Quat::IDENTITY);
        assert_eq!(scene.steps(), 60);
        assert!((scene.elapsed() - 1.0).abs() < 1e-4);
    }

    #[test]
    fn the_same_steps_give_the_same_scene() {
        let run = || {
            let mut scene = Scene::new();
            crate::demo::fill(&mut scene, 500);
            for _ in 0..120 {
                scene.fixed_update();
            }
            let mut out = Vec::new();
            scene.draw_list(&mut out);
            out
        };
        assert_eq!(run(), run());
    }

    #[test]
    fn only_shapes_are_drawn() {
        let mut scene = Scene::new();
        scene.spawn(cube(Vec3::ZERO));
        scene.spawn(EntityDesc::default());
        let mut out = vec![];
        scene.draw_list(&mut out);
        assert_eq!(out.len(), 1);
        assert_eq!(out[0].tint, Vec3::ONE);
    }

    #[test]
    fn the_scene_has_a_limit() {
        let mut scene = Scene::new();
        for _ in 0..MAX_ENTITIES {
            scene.spawn(EntityDesc::default()).unwrap();
        }
        assert_eq!(scene.spawn(EntityDesc::default()), None);
        assert_eq!(scene.len(), MAX_ENTITIES);
    }

    #[test]
    fn invalid_spins_are_made_safe() {
        let s = Spin::new(Vec3::ZERO, f32::NAN);
        assert_eq!(s.axis, Vec3::Y);
        assert_eq!(s.speed, 0.0);
    }
}
