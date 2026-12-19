//! Le magasin : chargement par étapes, cache, budget et erreurs.

mod common;

use common::*;
use engine_assets::{Asset, AssetKind, Assets, Bundle, Limits, Status};

/// Une horloge de test : chaque lecture avance d'une milliseconde.
fn clock() -> impl FnMut() -> f64 {
    let mut t = 0.0;
    move || {
        t += 1.0;
        t
    }
}

fn pump_all(assets: &mut Assets) -> u32 {
    let mut calls = 0;
    let mut now = clock();
    while assets.pending() > 0 {
        assets.pump(1.0, &mut now);
        calls += 1;
        assert!(calls < 10_000, "le chargement doit finir");
    }
    calls
}

#[test]
fn loading_happens_in_small_steps_and_frames_go_on() {
    let mut assets = Assets::new(Limits::default());
    let id = assets
        .load("grande.png", png(64, 600), Bundle::new())
        .unwrap();
    assert_eq!(
        assets.status(id),
        Some(&Status::Queued),
        "rien n'est décodé à la réception"
    );
    // Un budget d'une milliseconde par image : une seule étape à chaque fois.
    let calls = pump_all(&mut assets);
    assert!(
        calls > 10,
        "600 lignes : plusieurs images animées ({calls})"
    );
    assert_eq!(assets.status(id), Some(&Status::Ready));
    let info = assets.info(id).unwrap();
    assert_eq!(info.progress, 1.0);
    assert_eq!(info.bytes, 64 * 600 * 4);
    assert_eq!(assets.used_bytes(), info.bytes);
    let Some(Asset::Image(image)) = assets.get(id) else {
        panic!("une image est attendue");
    };
    assert_eq!((image.width, image.height), (64, 600));
}

#[test]
fn each_kind_of_file_is_loaded() {
    let mut assets = Assets::new(Limits::default());
    let model = assets
        .load("tri.glb", triangle_glb(), Bundle::new())
        .unwrap();
    let sound = assets
        .load("bip.wav", wav(22_050, 1000), Bundle::new())
        .unwrap();
    let image = assets.load("x.png", png(2, 2), Bundle::new()).unwrap();
    pump_all(&mut assets);
    assert_eq!(assets.get(model).unwrap().kind(), AssetKind::Model);
    assert_eq!(assets.get(sound).unwrap().kind(), AssetKind::Sound);
    assert_eq!(assets.get(image).unwrap().kind(), AssetKind::Image);
    assert_eq!(assets.list().len(), 3);
}

#[test]
fn the_same_file_is_loaded_once() {
    let mut assets = Assets::new(Limits::default());
    let a = assets.load("a.png", png(8, 8), Bundle::new()).unwrap();
    let b = assets.load("copie.png", png(8, 8), Bundle::new()).unwrap();
    assert_eq!(a, b);
    assert_eq!(assets.info(a).unwrap().refs, 2);
    let c = assets.load("autre.png", png(8, 9), Bundle::new()).unwrap();
    assert_ne!(a, c);
    // La clé ne dépend que du contenu : la même d'une visite à l'autre, autre pour un autre fichier.
    let key = assets.info(a).unwrap().key;
    assert!(key.len() <= 64 && key.bytes().all(|b| b.is_ascii_hexdigit() || b == b'-'));
    assert_eq!(
        Assets::new(Limits::default())
            .load("x.png", png(8, 8), Bundle::new())
            .map(|_| ()),
        Ok(())
    );
    let mut again = Assets::new(Limits::default());
    let d = again.load("renommé.png", png(8, 8), Bundle::new()).unwrap();
    assert_eq!(again.info(d).unwrap().key, key);
    assert_ne!(assets.info(c).unwrap().key, key);
    assert_eq!(assets.find_key(&key), Some(a));
    assert_eq!(assets.find_key("0-0"), None);
}

#[test]
fn unused_assets_are_freed_when_memory_runs_out() {
    let limits = Limits {
        budget_bytes: 100 * 100 * 4 + 100 * 101 * 4 + 10,
        ..Limits::default()
    };
    let mut assets = Assets::new(limits);
    let a = assets.load("a.png", png(100, 100), Bundle::new()).unwrap();
    let b = assets.load("b.png", png(100, 101), Bundle::new()).unwrap();
    pump_all(&mut assets);
    assert_eq!(
        assets.status(b),
        Some(&Status::Ready),
        "deux images tiennent"
    );

    // A n'est plus utilisée : elle reste en cache, puis laisse sa place.
    assets.release(a);
    assert_eq!(assets.status(a), Some(&Status::Ready));
    let c = assets.load("c.png", png(100, 99), Bundle::new()).unwrap();
    let mut now = clock();
    let mut evicted = Vec::new();
    while assets.pending() > 0 {
        evicted.extend(assets.pump(1.0, &mut now).evicted);
    }
    assert_eq!(evicted, [a]);
    // Regarder une ressource dans une liste ne la « rajeunit » pas.
    assert!(assets.peek(b).is_some());
    assert_eq!(assets.status(a), None);
    assert_eq!(assets.status(c), Some(&Status::Ready));

    // B et C sont utilisées : une quatrième ne trouve pas de place.
    let d = assets.load("d.png", png(100, 98), Bundle::new()).unwrap();
    pump_all(&mut assets);
    match assets.status(d) {
        Some(Status::Failed(error)) => assert_eq!(error.code(), "budget-exceeded"),
        other => panic!("{other:?}"),
    }
    assert!(assets.used_bytes() <= limits.budget_bytes);
}

#[test]
fn bad_files_are_refused_with_a_reason() {
    let limits = Limits {
        max_file_bytes: 1000,
        ..Limits::default()
    };
    let mut assets = Assets::new(limits);
    let error = assets
        .load("gros.png", vec![0; 1001], Bundle::new())
        .unwrap_err();
    assert_eq!(error.code(), "file-too-large");
    assert!(error.to_string().contains("trop lourd"));
    let error = assets
        .load("x.exe", b"MZ\x90\0".to_vec(), Bundle::new())
        .unwrap_err();
    assert_eq!(error.code(), "unknown-format");
    assert!(assets.is_empty());

    let broken = assets
        .load(
            "abime.glb",
            b"glTF\x02\0\0\0garbage".to_vec(),
            Bundle::new(),
        )
        .unwrap();
    pump_all(&mut assets);
    match assets.status(broken) {
        Some(Status::Failed(error)) => assert_eq!(error.code(), "corrupt"),
        other => panic!("{other:?}"),
    }
    // Un fichier en échec peut être retenté (pas de réutilisation d'un échec).
    let again = assets
        .load(
            "abime.glb",
            b"glTF\x02\0\0\0garbage".to_vec(),
            Bundle::new(),
        )
        .unwrap();
    assert_ne!(again, broken);
}

#[test]
fn releasing_a_pending_asset_cancels_it() {
    let mut assets = Assets::new(Limits::default());
    let id = assets.load("a.png", png(4, 4), Bundle::new()).unwrap();
    assets.release(id);
    assert_eq!(assets.status(id), None);
    assert_eq!(assets.pending(), 0);
    assert!(!assets.remove(id));
}
