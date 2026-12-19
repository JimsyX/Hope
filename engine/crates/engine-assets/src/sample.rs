//! Un modèle d'exemple, fabriqué ici même : une petite maison (murs en briques avec une image,
//! toit, porte) au format GLB. Il sert au Laboratoire moteur et aux tests, sans rien télécharger,
//! et passe par tout le chemin réel : GLB → décodage → carte graphique.

/// Une forme en cours de construction.
#[derive(Default)]
struct Part {
    positions: Vec<[f32; 3]>,
    normals: Vec<[f32; 3]>,
    uvs: Vec<[f32; 2]>,
    indices: Vec<u16>,
}

impl Part {
    /// Un rectangle : coin, deux côtés (sens inverse des aiguilles d'une montre vu de devant) et
    /// combien de fois l'image s'y répète.
    fn quad(&mut self, origin: [f32; 3], u: [f32; 3], v: [f32; 3], repeat: [f32; 2]) {
        let n = normalize(cross(u, v));
        let base = self.positions.len() as u16;
        for (a, b) in [(0.0, 0.0), (1.0, 0.0), (1.0, 1.0), (0.0, 1.0)] {
            self.positions
                .push([0, 1, 2].map(|i| origin[i] + a * u[i] + b * v[i]));
            self.normals.push(n);
            self.uvs.push([a * repeat[0], (1.0 - b) * repeat[1]]);
        }
        self.indices
            .extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }

    fn triangle(&mut self, a: [f32; 3], b: [f32; 3], c: [f32; 3]) {
        let n = normalize(cross(sub(b, a), sub(c, a)));
        let base = self.positions.len() as u16;
        for p in [a, b, c] {
            self.positions.push(p);
            self.normals.push(n);
            self.uvs.push([0.5, 0.5]);
        }
        self.indices.extend_from_slice(&[base, base + 1, base + 2]);
    }

    /// Une boîte alignée sur les axes, de `min` à `max`.
    fn cuboid(&mut self, min: [f32; 3], max: [f32; 3], texels_per_unit: f32) {
        let [x0, y0, z0] = min;
        let [x1, y1, z1] = max;
        let (w, h, d) = (x1 - x0, y1 - y0, z1 - z0);
        let r = |a: f32, b: f32| [a * texels_per_unit, b * texels_per_unit];
        self.quad([x0, y0, z1], [w, 0.0, 0.0], [0.0, h, 0.0], r(w, h)); // devant
        self.quad([x1, y0, z0], [-w, 0.0, 0.0], [0.0, h, 0.0], r(w, h)); // derrière
        self.quad([x1, y0, z1], [0.0, 0.0, -d], [0.0, h, 0.0], r(d, h)); // droite
        self.quad([x0, y0, z0], [0.0, 0.0, d], [0.0, h, 0.0], r(d, h)); // gauche
        self.quad([x0, y1, z1], [w, 0.0, 0.0], [0.0, 0.0, -d], r(w, d)); // dessus
        self.quad([x0, y0, z0], [w, 0.0, 0.0], [0.0, 0.0, d], r(w, d)); // dessous
    }
}

fn sub(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}

fn cross(a: [f32; 3], b: [f32; 3]) -> [f32; 3] {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}

fn normalize(v: [f32; 3]) -> [f32; 3] {
    let l = (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]).sqrt().max(1e-12);
    v.map(|c| c / l)
}

/// L'image des briques : 32 × 32 points, deux rangées de briques décalées, joints clairs.
pub fn bricks_png() -> Vec<u8> {
    const SIZE: u32 = 32;
    let mut data = Vec::with_capacity((SIZE * SIZE * 3) as usize);
    for y in 0..SIZE {
        for x in 0..SIZE {
            let row = y / 8;
            let shift = if row % 2 == 0 { 0 } else { 8 };
            let joint = y % 8 == 7 || (x + shift) % 16 == 15;
            // Une légère variation d'une brique à l'autre.
            let brick = ((x + shift) / 16 + row * 3) % 4;
            let rgb = if joint {
                [214, 204, 190]
            } else {
                [168 + brick as u8 * 9, 74 + brick as u8 * 4, 52]
            };
            data.extend_from_slice(&rgb);
        }
    }
    let mut out = Vec::new();
    {
        let mut encoder = png::Encoder::new(&mut out, SIZE, SIZE);
        encoder.set_color(png::ColorType::Rgb);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder
            .write_header()
            .expect("écriture en mémoire de l'en-tête");
        writer
            .write_image_data(&data)
            .expect("écriture en mémoire de l'image");
    }
    out
}

/// La maison d'exemple, au format GLB. Elle mesure 1,2 m de large, environ 1,1 m de haut, et
/// repose sur le sol (y = 0).
pub fn house_glb() -> Vec<u8> {
    let mut walls = Part::default();
    walls.cuboid([-0.6, 0.0, -0.4], [0.6, 0.7, 0.4], 2.0);
    let mut roof = Part::default();
    let (l, r, f, b, eave, top) = (-0.68, 0.68, 0.48, -0.48, 0.7, 1.1);
    roof.quad(
        [l, eave, f],
        [r - l, 0.0, 0.0],
        [0.0, top - eave, -f],
        [1.0, 1.0],
    );
    roof.quad(
        [r, eave, b],
        [l - r, 0.0, 0.0],
        [0.0, top - eave, -b],
        [1.0, 1.0],
    );
    roof.triangle([r, eave, f], [r, eave, b], [r, top, 0.0]);
    roof.triangle([l, eave, b], [l, eave, f], [l, top, 0.0]);
    roof.quad(
        [l, eave, b],
        [r - l, 0.0, 0.0],
        [0.0, 0.0, f - b],
        [1.0, 1.0],
    );
    let mut door = Part::default();
    door.cuboid([-0.12, 0.0, 0.4], [0.12, 0.42, 0.43], 1.0);
    door.cuboid([0.25, 0.32, 0.4], [0.45, 0.52, 0.42], 1.0); // fenêtre
    let parts = [walls, roof, door];

    // Le binaire : pour chaque forme, positions, normales, coordonnées, indices ; puis l'image.
    let mut bin: Vec<u8> = Vec::new();
    let mut views = Vec::new();
    let mut accessors = Vec::new();
    let mut push_view = |bin: &mut Vec<u8>, bytes: &[u8]| {
        while !bin.len().is_multiple_of(4) {
            bin.push(0);
        }
        views.push(format!(
            r#"{{"buffer":0,"byteOffset":{},"byteLength":{}}}"#,
            bin.len(),
            bytes.len()
        ));
        bin.extend_from_slice(bytes);
        views.len() - 1
    };
    let mut meshes = Vec::new();
    for (i, part) in parts.iter().enumerate() {
        let count = part.positions.len();
        let flat = |v: &[f32]| v.iter().flat_map(|x| x.to_le_bytes()).collect::<Vec<u8>>();
        let (min, max) =
            part.positions
                .iter()
                .fold(([f32::MAX; 3], [f32::MIN; 3]), |(lo, hi), p| {
                    (
                        [0, 1, 2].map(|k| lo[k].min(p[k])),
                        [0, 1, 2].map(|k| hi[k].max(p[k])),
                    )
                });
        let p = push_view(&mut bin, &flat(part.positions.as_flattened()));
        accessors.push(format!(
            r#"{{"bufferView":{p},"componentType":5126,"count":{count},"type":"VEC3","min":{min:?},"max":{max:?}}}"#
        ));
        let n = push_view(&mut bin, &flat(part.normals.as_flattened()));
        accessors.push(format!(
            r#"{{"bufferView":{n},"componentType":5126,"count":{count},"type":"VEC3"}}"#
        ));
        let t = push_view(&mut bin, &flat(part.uvs.as_flattened()));
        accessors.push(format!(
            r#"{{"bufferView":{t},"componentType":5126,"count":{count},"type":"VEC2"}}"#
        ));
        let indices: Vec<u8> = part.indices.iter().flat_map(|x| x.to_le_bytes()).collect();
        let k = push_view(&mut bin, &indices);
        accessors.push(format!(
            r#"{{"bufferView":{k},"componentType":5123,"count":{},"type":"SCALAR"}}"#,
            part.indices.len()
        ));
        let a = i * 4;
        meshes.push(format!(
            r#"{{"name":"{}","primitives":[{{"attributes":{{"POSITION":{a},"NORMAL":{},"TEXCOORD_0":{}}},"indices":{},"material":{i}}}]}}"#,
            ["murs", "toit", "porte"][i],
            a + 1,
            a + 2,
            a + 3
        ));
    }
    let image = push_view(&mut bin, &bricks_png());
    while !bin.len().is_multiple_of(4) {
        bin.push(0);
    }
    let json = format!(
        r#"{{"asset":{{"version":"2.0","generator":"Forge (modèle d'exemple)"}},
"scene":0,"scenes":[{{"nodes":[0]}}],
"nodes":[{{"name":"maison","children":[1,2,3]}},{{"mesh":0}},{{"mesh":1}},{{"mesh":2}}],
"meshes":[{}],
"materials":[
 {{"name":"briques","pbrMetallicRoughness":{{"baseColorTexture":{{"index":0}},"metallicFactor":0,"roughnessFactor":0.9}}}},
 {{"name":"tuiles","pbrMetallicRoughness":{{"baseColorFactor":[0.42,0.09,0.06,1],"metallicFactor":0,"roughnessFactor":0.6}}}},
 {{"name":"bois","pbrMetallicRoughness":{{"baseColorFactor":[0.20,0.11,0.05,1],"metallicFactor":0,"roughnessFactor":0.8}}}}
],
"textures":[{{"source":0}}],
"images":[{{"bufferView":{image},"mimeType":"image/png"}}],
"accessors":[{}],
"bufferViews":[{}],
"buffers":[{{"byteLength":{}}}]}}"#,
        meshes.join(","),
        accessors.join(","),
        views.join(","),
        bin.len()
    );
    glb(&json, &bin)
}

/// Assemble un GLB : en-tête, morceau JSON (complété d'espaces), morceau binaire.
pub fn glb(json: &str, bin: &[u8]) -> Vec<u8> {
    let mut json = json.as_bytes().to_vec();
    while !json.len().is_multiple_of(4) {
        json.push(b' ');
    }
    let total = 12 + 8 + json.len() + 8 + bin.len();
    let mut out = Vec::with_capacity(total);
    out.extend_from_slice(b"glTF");
    out.extend_from_slice(&2u32.to_le_bytes());
    out.extend_from_slice(&(total as u32).to_le_bytes());
    out.extend_from_slice(&(json.len() as u32).to_le_bytes());
    out.extend_from_slice(b"JSON");
    out.extend_from_slice(&json);
    out.extend_from_slice(&(bin.len() as u32).to_le_bytes());
    out.extend_from_slice(b"BIN\0");
    out.extend_from_slice(bin);
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{Bundle, Limits, decode_model};

    #[test]
    fn the_sample_house_loads() {
        let bytes = house_glb();
        assert!(bytes.len() < 16 * 1024, "léger : {} octets", bytes.len());
        let model = decode_model(&bytes, Bundle::new(), Limits::default()).unwrap();
        assert_eq!(model.parts.len(), 3);
        assert_eq!(model.instances.len(), 3);
        assert_eq!(model.images.len(), 1);
        assert_eq!((model.images[0].width, model.images[0].height), (32, 32));
        assert_eq!(model.materials[0].base_color_image, Some(0));
        let b = model.bounds;
        assert!(
            (b.min.y).abs() < 1e-6 && (b.max.y - 1.1).abs() < 1e-5,
            "{b:?}"
        );
        assert!((b.size().x - 1.36).abs() < 1e-5);
        // Les normales données par le fichier pointent vers l'extérieur.
        let walls = &model.parts[0];
        assert_eq!(walls.normals[0], [0.0, 0.0, 1.0]);
    }
}
