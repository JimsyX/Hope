// Shader de la scène (phases 14a et 14b) : des cubes éclairés par une lumière directionnelle,
// tous dessinés en un seul appel (« instances » : chaque cube apporte sa matrice et sa teinte).
// Les couleurs sont calculées en « linéaire ». Si l'écran n'est pas en sRGB (cas courant de
// WebGPU), le shader encode lui-même la couleur (params.x = 1).

struct Uniforms {
    view_proj: mat4x4<f32>,
    light: vec4<f32>,
    params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VertexIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
};

struct InstanceIn {
    @location(3) model_0: vec4<f32>,
    @location(4) model_1: vec4<f32>,
    @location(5) model_2: vec4<f32>,
    @location(6) model_3: vec4<f32>,
    @location(7) tint: vec4<f32>,
};

struct VertexOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
};

@vertex
fn vs_main(v: VertexIn, i: InstanceIn) -> VertexOut {
    var out: VertexOut;
    let model = mat4x4<f32>(i.model_0, i.model_1, i.model_2, i.model_3);
    let world = model * vec4<f32>(v.position, 1.0);
    out.clip = u.view_proj * world;
    // Taille identique sur les trois axes : la matrice tourne les normales sans les déformer.
    out.normal = (model * vec4<f32>(v.normal, 0.0)).xyz;
    out.color = v.color * i.tint.rgb;
    return out;
}

fn encode_srgb(c: vec3<f32>) -> vec3<f32> {
    let low = c * 12.92;
    let high = 1.055 * pow(c, vec3<f32>(1.0 / 2.4)) - vec3<f32>(0.055);
    return select(high, low, c <= vec3<f32>(0.0031308));
}

@fragment
fn fs_main(in: VertexOut) -> @location(0) vec4<f32> {
    let n = normalize(in.normal);
    let l = normalize(u.light.xyz);
    let diffuse = max(dot(n, l), 0.0);
    let linear = in.color * (0.25 + 0.75 * diffuse);
    let rgb = select(linear, encode_srgb(linear), u.params.x > 0.5);
    return vec4<f32>(rgb, 1.0);
}
