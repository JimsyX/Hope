// Couche 2D (phase 14c) : rectangles, ellipses et lettres, dessinés par-dessus la 3D, dans
// l'ordre des calques, avec transparence. Chaque rectangle est une instance ; ses quatre coins
// sont calculés ici à partir du numéro du sommet (aucun maillage à envoyer).

struct Globals {
    view_proj: mat4x4<f32>,
    overlay: mat4x4<f32>,
};

@group(0) @binding(0) var<uniform> g: Globals;
@group(1) @binding(0) var atlas: texture_2d<f32>;
@group(1) @binding(1) var atlas_sampler: sampler;

struct QuadIn {
    // xy : centre, zw : taille.
    @location(0) rect: vec4<f32>,
    // x : rotation, y : sorte (0 rectangle, 1 ellipse, 2 lettre), zw : case de la lettre.
    @location(1) params: vec4<f32>,
    @location(2) color: vec4<f32>,
};

struct VertexOut {
    @builtin(position) clip: vec4<f32>,
    // Position dans le rectangle, de -1 à 1.
    @location(0) local: vec2<f32>,
    @location(1) color: vec4<f32>,
    @location(2) @interpolate(flat) params: vec4<f32>,
};

@vertex
fn vs_main(@builtin(vertex_index) index: u32, q: QuadIn) -> VertexOut {
    // Deux triangles : (0,1,2) et (0,2,3) des coins (-1,-1), (1,-1), (1,1), (-1,1).
    var corners = array<vec2<f32>, 6>(
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, -1.0), vec2<f32>(1.0, 1.0),
        vec2<f32>(-1.0, -1.0), vec2<f32>(1.0, 1.0), vec2<f32>(-1.0, 1.0),
    );
    let local = corners[index];
    let half = local * q.rect.zw * 0.5;
    let c = cos(q.params.x);
    let s = sin(q.params.x);
    let world = q.rect.xy + vec2<f32>(half.x * c - half.y * s, half.x * s + half.y * c);
    var out: VertexOut;
    out.clip = g.overlay * vec4<f32>(world, 0.0, 1.0);
    out.local = local;
    out.color = q.color;
    out.params = q.params;
    return out;
}

// La police : 16 cases de 8 × 8 points par ligne, 12 lignes.
const ATLAS_CELLS: vec2<f32> = vec2<f32>(16.0, 12.0);

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
    var alpha = in.color.a;
    // Lu sans condition : l'échantillonnage doit rester hors des branches.
    let uv = (in.params.zw + vec2<f32>(in.local.x + 1.0, 1.0 - in.local.y) * 0.5) / ATLAS_CELLS;
    let ink = textureSample(atlas, atlas_sampler, uv).r;
    let d = length(in.local);
    let edge = max(fwidth(d), 0.0001);
    if (in.params.y > 1.5) {
        alpha *= ink;
    } else if (in.params.y > 0.5) {
        // Bord adouci sur un point d'écran.
        alpha *= clamp((1.0 - d) / edge, 0.0, 1.0);
    }
    if (alpha <= 0.0) {
        discard;
    }
    return vec4<f32>(in.color.rgb, alpha);
}
