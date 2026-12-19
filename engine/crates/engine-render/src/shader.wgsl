// Shader de la scène de démonstration (phase 14a) : un cube éclairé par une lumière directionnelle.
// Les couleurs sont calculées en « linéaire ». Si l'écran n'est pas en sRGB (cas courant de
// WebGPU), le shader encode lui-même la couleur (params.x = 1).

struct Uniforms {
    view_proj: mat4x4<f32>,
    model: mat4x4<f32>,
    light: vec4<f32>,
    params: vec4<f32>,
};

@group(0) @binding(0) var<uniform> u: Uniforms;

struct VertexIn {
    @location(0) position: vec3<f32>,
    @location(1) normal: vec3<f32>,
    @location(2) color: vec3<f32>,
};

struct VertexOut {
    @builtin(position) clip: vec4<f32>,
    @location(0) normal: vec3<f32>,
    @location(1) color: vec3<f32>,
};

@vertex
fn vs_main(v: VertexIn) -> VertexOut {
    var out: VertexOut;
    let world = u.model * vec4<f32>(v.position, 1.0);
    out.clip = u.view_proj * world;
    out.normal = (u.model * vec4<f32>(v.normal, 0.0)).xyz;
    out.color = v.color;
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
