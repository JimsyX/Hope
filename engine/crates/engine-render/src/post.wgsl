// Passe d'effets (phase 14c) : recopie l'image de la scène vers l'écran en y appliquant un effet
// d'image, dosé par une intensité de 0 à 1. C'est là que viendront les styles graphiques (phase
// 14k : animé, crayonné, comics, réaliste…). Effets actuels : 0 aucun, 1 noir et blanc.
// Si l'écran n'est pas en sRGB (cas courant de WebGPU), la passe encode elle-même la couleur.

struct Post {
    // x : effet, y : intensité, z : 1 = encoder en sRGB, w : inutilisé.
    params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> post: Post;
@group(0) @binding(1) var scene: texture_2d<f32>;
@group(0) @binding(2) var scene_sampler: sampler;

struct VertexOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) uv: vec2<f32>,
};

// Un seul triangle qui couvre tout l'écran.
@vertex
fn vs_main(@builtin(vertex_index) index: u32) -> VertexOut {
    let x = f32((index << 1u) & 2u);
    let y = f32(index & 2u);
    var out: VertexOut;
    out.clip = vec4<f32>(x * 2.0 - 1.0, 1.0 - y * 2.0, 0.0, 1.0);
    out.uv = vec2<f32>(x, y);
    return out;
}

fn encode_srgb(c: vec3<f32>) -> vec3<f32> {
    let low = c * 12.92;
    let high = 1.055 * pow(c, vec3<f32>(1.0 / 2.4)) - vec3<f32>(0.055);
    return select(high, low, c <= vec3<f32>(0.0031308));
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
    var rgb = textureSample(scene, scene_sampler, in.uv).rgb;
    let amount = clamp(post.params.y, 0.0, 1.0);
    if (post.params.x > 0.5 && post.params.x < 1.5) {
        let grey = dot(rgb, vec3<f32>(0.2126, 0.7152, 0.0722));
        rgb = mix(rgb, vec3<f32>(grey), amount);
    }
    rgb = select(rgb, encode_srgb(clamp(rgb, vec3<f32>(0.0), vec3<f32>(1.0))), post.params.z > 0.5);
    return vec4<f32>(rgb, 1.0);
}
