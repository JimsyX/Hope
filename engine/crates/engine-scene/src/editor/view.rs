//! La vue de l'éditeur : elle tient les objets de la [`Scene`] (l'ECS) à jour d'après le
//! document. Seuls les objets qui ont changé sont recréés.

use std::collections::BTreeMap;

use engine_core::frame::ModelPiece;
use glam::{Mat4, Vec3};

use super::Editor;
use super::doc::{Object, ObjectId, ObjectKind};
use crate::components::{Material, Shape, Transform};
use crate::{EntityDesc, EntityId, Scene};

/// Un modèle importé, prêt à être dessiné : ses morceaux et sa boîte (dans ses propres unités).
#[derive(Debug, Clone, Copy)]
pub struct AssetShape<'a> {
    pub pieces: &'a [ModelPiece],
    pub min: Vec3,
    pub max: Vec3,
}

/// Où la vue trouve les modèles importés, d'après leur clé.
pub trait AssetSource {
    fn shape(&self, key: &str) -> Option<AssetShape<'_>>;
}

/// Aucune ressource : les modèles sont remplacés par une boîte grise.
pub struct NoAssets;

impl AssetSource for NoAssets {
    fn shape(&self, _key: &str) -> Option<AssetShape<'_>> {
        None
    }
}

#[derive(Debug)]
struct Shown {
    object: Object,
    entities: Vec<EntityId>,
    /// Un modèle encore introuvable est montré en boîte grise, puis remplacé dès qu'il arrive.
    placeholder: bool,
}

/// Le lien entre les objets du document et ceux de la scène.
#[derive(Debug, Default)]
pub struct EditorView {
    shown: BTreeMap<ObjectId, Shown>,
    revision: Option<u64>,
    outlined: Option<ObjectId>,
}

/// Couleur des modèles en attente.
const PLACEHOLDER: [u8; 3] = [150, 150, 155];

impl EditorView {
    pub fn new() -> Self {
        Self::default()
    }

    /// Nombre d'objets de la scène créés pour l'objet `id`.
    pub fn entities(&self, id: ObjectId) -> &[EntityId] {
        self.shown.get(&id).map_or(&[], |s| &s.entities)
    }

    /// Met la scène à jour. `assets_changed` : de nouvelles ressources sont arrivées (les
    /// boîtes grises sont réessayées).
    pub fn sync(
        &mut self,
        editor: &Editor,
        scene: &mut Scene,
        assets: &dyn AssetSource,
        assets_changed: bool,
    ) {
        if self.revision != Some(editor.revision()) || assets_changed {
            self.revision = Some(editor.revision());
            let doc = editor.doc();
            let gone: Vec<ObjectId> = self
                .shown
                .keys()
                .filter(|id| doc.get(**id).is_none())
                .copied()
                .collect();
            for id in gone {
                if let Some(shown) = self.shown.remove(&id) {
                    despawn(scene, &shown.entities);
                }
            }
            for object in doc.objects() {
                let fresh = match self.shown.get(&object.id) {
                    Some(s) => s.object != *object || (assets_changed && s.placeholder),
                    None => true,
                };
                if fresh {
                    if let Some(old) = self.shown.remove(&object.id) {
                        despawn(scene, &old.entities);
                    }
                    let shown = spawn(scene, object, assets);
                    self.shown.insert(object.id, shown);
                    if self.outlined == Some(object.id) {
                        self.outlined = None;
                    }
                }
            }
        }
        // Le contour suit l'objet choisi.
        let wanted = editor.selection();
        if wanted != self.outlined {
            for id in self.outlined.iter().chain(wanted.iter()) {
                let on = Some(*id) == wanted;
                for e in self.entities(*id).to_vec() {
                    scene.set_outlined(e, on);
                }
            }
            self.outlined = wanted;
        }
    }

    /// Retire de la scène tout ce que la vue y a mis.
    pub fn clear(&mut self, scene: &mut Scene) {
        for shown in std::mem::take(&mut self.shown).into_values() {
            despawn(scene, &shown.entities);
        }
        self.revision = None;
        self.outlined = None;
    }
}

fn despawn(scene: &mut Scene, entities: &[EntityId]) {
    for e in entities {
        scene.despawn(*e);
    }
}

/// La matrice qui fait tenir une boîte `min`..`max` dans la boîte unité (de -0,5 à 0,5 en largeur
/// et en profondeur, de 0 à 1 en hauteur) : les dimensions de l'objet sont alors exactement
/// celles du document.
pub fn unit_fit(min: Vec3, max: Vec3) -> Mat4 {
    let extent = (max - min).max(Vec3::splat(1e-6));
    let base = Vec3::new((min.x + max.x) * 0.5, min.y, (min.z + max.z) * 0.5);
    Mat4::from_scale(extent.recip()) * Mat4::from_translation(-base)
}

fn spawn(scene: &mut Scene, object: &Object, assets: &dyn AssetSource) -> Shown {
    let placement = object.placement();
    let tint = object.linear_color();
    let mut entities = Vec::new();
    let mut placeholder = false;
    let builtin = match &object.kind {
        ObjectKind::Cube => Some(Shape::Cube),
        ObjectKind::Sphere => Some(Shape::Sphere),
        ObjectKind::Cylinder => Some(Shape::Cylinder),
        // Une dalle est une boîte fine (au moins 1 cm) : elle a un dessous, des bords et un contour.
        ObjectKind::Plane => Some(Shape::Cube),
        ObjectKind::Asset { key } => match assets.shape(key) {
            Some(shape) => {
                let fit = placement * unit_fit(shape.min, shape.max);
                for piece in shape.pieces {
                    let (scale, rotation, translation) =
                        (fit * piece.transform).to_scale_rotation_translation();
                    if !(scale.is_finite() && rotation.is_finite() && translation.is_finite()) {
                        continue;
                    }
                    let mut material = piece.material;
                    material.color *= tint;
                    let desc = EntityDesc::shape(
                        Shape::Loaded(piece.mesh),
                        Transform {
                            translation,
                            rotation: rotation.normalize(),
                            scale,
                        },
                        Material(material),
                    );
                    entities.extend(scene.spawn(desc));
                }
                None
            }
            None => {
                placeholder = true;
                Some(Shape::Cube)
            }
        },
    };
    if let Some(shape) = builtin {
        // Les formes de base sont centrées sur leur milieu : on les remonte d'une demi-hauteur.
        let size = object.size_m();
        let transform = Transform {
            translation: placement.transform_point3(Vec3::new(0.0, 0.5, 0.0)),
            rotation: object.rotation(),
            scale: size,
        };
        let color = if placeholder {
            Vec3::from(PLACEHOLDER.map(super::srgb_to_linear))
        } else {
            tint
        };
        let material = Material::glossy(color, 0.2, 32.0);
        entities.extend(scene.spawn(EntityDesc::shape(shape, transform, material)));
    }
    Shown {
        object: object.clone(),
        entities,
        placeholder,
    }
}
