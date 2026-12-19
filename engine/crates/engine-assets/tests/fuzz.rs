//! Des milliers de fichiers abîmés au hasard : aucun ne doit faire planter le moteur.
//! Longs : `cargo test -p engine-assets --test fuzz -- --ignored`.

mod common;

use common::*;
use engine_assets::{Assets, Bundle, Limits, decode_model};

fn noise(seed: &mut u64) -> u64 {
    *seed ^= *seed << 13;
    *seed ^= *seed >> 7;
    *seed ^= *seed << 17;
    *seed
}

fn damage(bytes: &mut [u8], seed: &mut u64) {
    for _ in 0..1 + noise(seed) % 4 {
        let i = (noise(seed) % bytes.len() as u64) as usize;
        bytes[i] = noise(seed) as u8;
    }
}

/// Change les nombres du texte d'un modèle (indices, longueurs, décalages).
#[test]
#[ignore]
fn models_with_random_numbers_never_panic() {
    let json = triangle_json(r#"{"byteLength": 44}"#, INDICES, ONE_NODE);
    let values = [
        "0",
        "1",
        "2",
        "3",
        "4",
        "7",
        "36",
        "44",
        "4294967295",
        "18446744073709551615",
        "-1",
    ];
    let mut seed = 0x9E37_79B9_7F4A_7C15;
    for _ in 0..20_000 {
        let mut out = String::new();
        let mut rest = json.as_str();
        while let Some(start) = rest.find(|c: char| c.is_ascii_digit()) {
            let end = rest[start..]
                .find(|c: char| !c.is_ascii_digit())
                .map_or(rest.len(), |e| start + e);
            out.push_str(&rest[..start]);
            if noise(&mut seed).is_multiple_of(6) {
                out.push_str(values[(noise(&mut seed) % values.len() as u64) as usize]);
            } else {
                out.push_str(&rest[start..end]);
            }
            rest = &rest[end..];
        }
        out.push_str(rest);
        let _ = decode_model(
            &glb(&out, &triangle_bin()),
            Bundle::new(),
            Limits::default(),
        );
    }
}

/// Images et sons abîmés, chargés par le magasin comme dans le moteur.
#[test]
#[ignore]
fn damaged_images_and_sounds_never_panic() {
    let samples = [
        png(16, 16),
        wav(8_000, 300),
        include_bytes!("data/photo.jpg").to_vec(),
        include_bytes!("data/la.ogg").to_vec(),
    ];
    let mut seed = 0x2545_F491_4F6C_DD1D;
    let mut assets = Assets::new(Limits::default());
    let mut now = {
        let mut t = 0.0;
        move || {
            t += 1.0;
            t
        }
    };
    for round in 0..20_000 {
        let mut bytes = samples[round % samples.len()].clone();
        damage(&mut bytes, &mut seed);
        if let Ok(id) = assets.load("x", bytes, Bundle::new()) {
            while assets.pending() > 0 {
                assets.pump(5.0, &mut now);
            }
            assets.remove(id);
        }
    }
}
