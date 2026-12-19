//! Photos JPEG et sons Ogg Vorbis (fichiers d'exemple dans `tests/data`).

mod common;

use engine_assets::{Asset, Assets, Bundle, Limits, Status};

const PHOTO: &[u8] = include_bytes!("data/photo.jpg"); // 300 × 200 : rouge à gauche, bleu à droite
const LA: &[u8] = include_bytes!("data/la.ogg"); // 0,5 s de « la » (440 Hz), 22 050 Hz, mono

fn load(limits: Limits, name: &str, bytes: &[u8]) -> (Assets, engine_assets::AssetId) {
    let mut assets = Assets::new(limits);
    let id = assets.load(name, bytes.to_vec(), Bundle::new()).unwrap();
    let mut t = 0.0;
    let mut now = move || {
        t += 1.0;
        t
    };
    while assets.pending() > 0 {
        assets.pump(4.0, &mut now);
    }
    (assets, id)
}

fn pixel(image: &engine_assets::ImageData, x: u32, y: u32) -> [u8; 4] {
    let i = ((y * image.width + x) * 4) as usize;
    image.pixels[i..i + 4].try_into().unwrap()
}

#[test]
fn a_photo_is_decoded_in_rgba() {
    let (mut assets, id) = load(Limits::default(), "photo.jpg", PHOTO);
    let Some(Asset::Image(image)) = assets.get(id) else {
        panic!("{:?}", assets.status(id));
    };
    assert_eq!((image.width, image.height), (300, 200));
    let left = pixel(&image, 20, 100);
    let right = pixel(&image, 280, 100);
    assert!(left[0] > 150 && left[2] < 90 && left[3] == 255, "{left:?}");
    assert!(right[2] > 150 && right[0] < 90, "{right:?}");
}

#[test]
fn a_photo_too_large_is_reduced_while_decoding() {
    let limits = Limits {
        max_image_side: 128,
        ..Limits::default()
    };
    let (mut assets, id) = load(limits, "photo.jpg", PHOTO);
    let Some(Asset::Image(image)) = assets.get(id) else {
        panic!("{:?}", assets.status(id));
    };
    // 300 / 2 = 150 dépasse encore 128 : réduite au quart.
    assert_eq!((image.width, image.height), (75, 50));
    assert!(pixel(&image, 5, 25)[0] > 150);

    let limits = Limits {
        max_image_side: 30,
        ..Limits::default()
    };
    let (assets, id) = load(limits, "photo.jpg", PHOTO);
    match assets.status(id) {
        Some(Status::Failed(error)) => assert_eq!(error.code(), "image-too-large"),
        other => panic!("{other:?}"),
    }
}

#[test]
fn an_ogg_sound_is_decoded() {
    let (mut assets, id) = load(Limits::default(), "la.ogg", LA);
    let Some(Asset::Sound(sound)) = assets.get(id) else {
        panic!("{:?}", assets.status(id));
    };
    assert_eq!((sound.sample_rate, sound.channels), (22_050, 1));
    assert!((sound.seconds() - 0.5).abs() < 0.05, "{}", sound.seconds());
    let peak = sound.samples.iter().fold(0f32, |m, s| m.max(s.abs()));
    assert!(peak > 0.05 && peak <= 1.0, "{peak}");

    let limits = Limits {
        max_sound_seconds: 0.2,
        ..Limits::default()
    };
    let (assets, id) = load(limits, "la.ogg", LA);
    match assets.status(id) {
        Some(Status::Failed(error)) => assert_eq!(error.code(), "sound-too-long"),
        other => panic!("{other:?}"),
    }
}
