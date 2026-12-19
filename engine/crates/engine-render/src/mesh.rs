//! Maillages : les sommets envoyés à la carte graphique.

use bytemuck::{Pod, Zeroable};

/// Un sommet : position, direction de la face (normale) et couleur linéaire.
#[repr(C)]
#[derive(Clone, Copy, Debug, PartialEq, Pod, Zeroable)]
pub struct Vertex {
    pub position: [f32; 3],
    pub normal: [f32; 3],
    pub color: [f32; 3],
}

impl Vertex {
    pub const ATTRIBUTES: [wgpu::VertexAttribute; 3] =
        wgpu::vertex_attr_array![0 => Float32x3, 1 => Float32x3, 2 => Float32x3];

    pub fn layout() -> wgpu::VertexBufferLayout<'static> {
        wgpu::VertexBufferLayout {
            array_stride: std::mem::size_of::<Vertex>() as wgpu::BufferAddress,
            step_mode: wgpu::VertexStepMode::Vertex,
            attributes: &Self::ATTRIBUTES,
        }
    }
}

/// Une face : normale, axe « droite », axe « haut », couleur.
type Face = ([f32; 3], [f32; 3], [f32; 3], [f32; 3]);

/// Un cube d'une unité de côté, centré, avec une couleur par face (couleurs de l'écosystème).
pub fn cube() -> (Vec<Vertex>, Vec<u16>) {
    let faces: [Face; 6] = [
        (
            [0.0, 0.0, 1.0],
            [1.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.95, 0.40, 0.10],
        ),
        (
            [0.0, 0.0, -1.0],
            [-1.0, 0.0, 0.0],
            [0.0, 1.0, 0.0],
            [0.10, 0.45, 0.95],
        ),
        (
            [1.0, 0.0, 0.0],
            [0.0, 0.0, -1.0],
            [0.0, 1.0, 0.0],
            [0.20, 0.80, 0.45],
        ),
        (
            [-1.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            [0.0, 1.0, 0.0],
            [0.85, 0.20, 0.55],
        ),
        (
            [0.0, 1.0, 0.0],
            [1.0, 0.0, 0.0],
            [0.0, 0.0, -1.0],
            [0.95, 0.80, 0.20],
        ),
        (
            [0.0, -1.0, 0.0],
            [1.0, 0.0, 0.0],
            [0.0, 0.0, 1.0],
            [0.45, 0.30, 0.90],
        ),
    ];
    let mut vertices = Vec::with_capacity(24);
    let mut indices = Vec::with_capacity(36);
    for (n, r, up, color) in faces {
        let base = vertices.len() as u16;
        for (sr, su) in [(-1.0, -1.0), (1.0, -1.0), (1.0, 1.0), (-1.0, 1.0)] {
            let p = |i: usize| 0.5 * (n[i] + sr * r[i] + su * up[i]);
            vertices.push(Vertex {
                position: [p(0), p(1), p(2)],
                normal: n,
                color,
            });
        }
        indices.extend_from_slice(&[base, base + 1, base + 2, base, base + 2, base + 3]);
    }
    (vertices, indices)
}

#[cfg(test)]
mod tests {
    use super::*;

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
    fn dot(a: [f32; 3], b: [f32; 3]) -> f32 {
        a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
    }

    #[test]
    fn a_cube_has_six_faces_of_two_triangles() {
        let (v, i) = cube();
        assert_eq!(v.len(), 24);
        assert_eq!(i.len(), 36);
        assert!(i.iter().all(|&k| (k as usize) < v.len()));
        assert!(v.iter().all(|x| x.position.iter().all(|c| c.abs() == 0.5)));
    }

    #[test]
    fn triangles_face_outwards_counter_clockwise() {
        let (v, i) = cube();
        for t in i.chunks(3) {
            let (a, b, c) = (v[t[0] as usize], v[t[1] as usize], v[t[2] as usize]);
            let face = cross(sub(b.position, a.position), sub(c.position, a.position));
            assert!(dot(face, a.normal) > 0.0, "triangle à l'envers : {t:?}");
            assert!(dot(a.position, a.normal) > 0.0, "normale vers l'intérieur");
        }
    }

    #[test]
    fn vertex_layout_matches_the_struct() {
        assert_eq!(Vertex::layout().array_stride, 36);
    }
}
