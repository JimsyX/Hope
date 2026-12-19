//! Reconnaître le format d'un fichier par ses premiers octets (pas seulement par son nom).

/// Les formats que le moteur sait lire.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Format {
    Png,
    Jpeg,
    /// glTF binaire (un seul fichier).
    Glb,
    /// glTF texte (JSON), éventuellement avec des fichiers à côté.
    Gltf,
    Wav,
    Ogg,
}

/// La sorte de ressource obtenue.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AssetKind {
    Image,
    Model,
    Sound,
}

impl Format {
    /// Le format d'après le contenu ; le nom ne sert qu'à départager le JSON (`.gltf`).
    pub fn detect(name: &str, bytes: &[u8]) -> Option<Format> {
        let starts = |magic: &[u8]| bytes.starts_with(magic);
        if starts(b"\x89PNG\r\n\x1a\n") {
            Some(Format::Png)
        } else if starts(&[0xFF, 0xD8, 0xFF]) {
            Some(Format::Jpeg)
        } else if starts(b"glTF") {
            Some(Format::Glb)
        } else if bytes.len() >= 12 && starts(b"RIFF") && &bytes[8..12] == b"WAVE" {
            Some(Format::Wav)
        } else if starts(b"OggS") {
            Some(Format::Ogg)
        } else {
            let json = bytes
                .iter()
                .find(|b| !b.is_ascii_whitespace())
                .is_some_and(|&b| b == b'{');
            let named = name.to_ascii_lowercase().ends_with(".gltf");
            (json && named).then_some(Format::Gltf)
        }
    }

    pub fn kind(self) -> AssetKind {
        match self {
            Format::Png | Format::Jpeg => AssetKind::Image,
            Format::Glb | Format::Gltf => AssetKind::Model,
            Format::Wav | Format::Ogg => AssetKind::Sound,
        }
    }

    pub fn id(self) -> &'static str {
        match self {
            Format::Png => "png",
            Format::Jpeg => "jpeg",
            Format::Glb => "glb",
            Format::Gltf => "gltf",
            Format::Wav => "wav",
            Format::Ogg => "ogg",
        }
    }
}

impl AssetKind {
    pub fn id(self) -> &'static str {
        match self {
            AssetKind::Image => "image",
            AssetKind::Model => "model",
            AssetKind::Sound => "sound",
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_are_recognised_by_their_content() {
        assert_eq!(
            Format::detect("a.bin", b"\x89PNG\r\n\x1a\n...."),
            Some(Format::Png)
        );
        assert_eq!(
            Format::detect("x", &[0xFF, 0xD8, 0xFF, 0xE0]),
            Some(Format::Jpeg)
        );
        assert_eq!(Format::detect("m", b"glTF\x02\0\0\0"), Some(Format::Glb));
        assert_eq!(
            Format::detect("s", b"RIFF\0\0\0\0WAVEfmt "),
            Some(Format::Wav)
        );
        assert_eq!(Format::detect("s", b"OggS\0\x02"), Some(Format::Ogg));
        assert_eq!(
            Format::detect("m.GLTF", b"  {\"asset\":{}}"),
            Some(Format::Gltf)
        );
        // Un JSON quelconque n'est pas un modèle ; un faux nom ne trompe pas le moteur.
        assert_eq!(Format::detect("notes.json", b"{}"), None);
        assert_eq!(Format::detect("photo.png", b"MZ\x90\0"), None);
        assert_eq!(Format::detect("vide.png", b""), None);
        assert_eq!(Format::Glb.kind(), AssetKind::Model);
    }
}
