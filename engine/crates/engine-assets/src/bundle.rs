//! Les fichiers fournis avec un modèle glTF (données, textures), et la lecture **sûre** des
//! adresses qu'il contient : seulement ces fichiers-là ou des données intégrées (`data:`), jamais
//! Internet, jamais un chemin absolu, jamais un `..` qui sortirait du dossier.

use std::collections::HashMap;

use crate::AssetError;

/// Les fichiers qui accompagnent le fichier principal, par nom relatif.
#[derive(Debug, Clone, Default)]
pub struct Bundle {
    files: HashMap<String, Vec<u8>>,
}

impl Bundle {
    pub fn new() -> Self {
        Self::default()
    }

    /// Ajoute un fichier (le nom est simplifié : barres obliques, sans `./`).
    pub fn insert(&mut self, name: &str, bytes: Vec<u8>) {
        self.files.insert(normalise(name), bytes);
    }

    pub fn len(&self) -> usize {
        self.files.len()
    }

    pub fn is_empty(&self) -> bool {
        self.files.is_empty()
    }

    /// Taille totale des fichiers.
    pub fn bytes(&self) -> u64 {
        self.files.values().map(|b| b.len() as u64).sum()
    }

    /// Empreinte de tous les fichiers (dans l'ordre des noms).
    pub(crate) fn hash(&self, mut h: u64) -> u64 {
        let mut names: Vec<&String> = self.files.keys().collect();
        names.sort();
        for name in names {
            h = crate::hash::update(h, name.as_bytes());
            h = crate::hash::update(h, &self.files[name]);
        }
        h
    }

    /// Le contenu désigné par `uri`, s'il est permis.
    pub fn resolve(&self, uri: &str) -> Result<Vec<u8>, AssetError> {
        if let Some(rest) = uri.strip_prefix("data:") {
            return decode_data_uri(rest);
        }
        let path = percent_decode(uri)?;
        let forbidden = path.contains("://")
            || path.starts_with('/')
            || path.starts_with('\\')
            || path.as_bytes().get(1) == Some(&b':')
            || path.split(['/', '\\']).any(|part| part == "..");
        if forbidden {
            return Err(AssetError::ForbiddenPath(uri.chars().take(120).collect()));
        }
        let key = normalise(&path);
        // Le nom seul suffit aussi (fichiers choisis sans leur dossier).
        let short = key.rsplit('/').next().unwrap_or(&key);
        self.files
            .get(&key)
            .or_else(|| self.files.get(short))
            .or_else(|| {
                self.files
                    .iter()
                    .find(|(name, _)| name.rsplit('/').next() == Some(short))
                    .map(|(_, b)| b)
            })
            .cloned()
            .ok_or_else(|| AssetError::MissingFile(key.chars().take(120).collect()))
    }
}

fn normalise(name: &str) -> String {
    let name = name.replace('\\', "/");
    name.trim_start_matches("./").to_string()
}

fn percent_decode(text: &str) -> Result<String, AssetError> {
    let bytes = text.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' {
            let hex = bytes
                .get(i + 1..i + 3)
                .and_then(|h| std::str::from_utf8(h).ok())
                .and_then(|h| u8::from_str_radix(h, 16).ok())
                .ok_or_else(|| AssetError::corrupt("adresse mal encodée"))?;
            out.push(hex);
            i += 3;
        } else {
            out.push(bytes[i]);
            i += 1;
        }
    }
    String::from_utf8(out).map_err(|_| AssetError::corrupt("adresse mal encodée"))
}

/// `data:[type][;base64],contenu`
fn decode_data_uri(rest: &str) -> Result<Vec<u8>, AssetError> {
    let (meta, data) = rest
        .split_once(',')
        .ok_or_else(|| AssetError::corrupt("données intégrées sans virgule"))?;
    if meta.ends_with(";base64") {
        base64(data)
    } else {
        percent_decode(data).map(String::into_bytes)
    }
}

/// Décodage base64 (alphabet standard, `=` final facultatif, espaces ignorés).
pub(crate) fn base64(text: &str) -> Result<Vec<u8>, AssetError> {
    let value = |c: u8| -> Option<u32> {
        Some(match c {
            b'A'..=b'Z' => c - b'A',
            b'a'..=b'z' => c - b'a' + 26,
            b'0'..=b'9' => c - b'0' + 52,
            b'+' | b'-' => 62,
            b'/' | b'_' => 63,
            _ => return None,
        } as u32)
    };
    let mut out = Vec::with_capacity(text.len() / 4 * 3);
    let (mut acc, mut bits) = (0u32, 0u32);
    for c in text.bytes() {
        if c == b'=' {
            break;
        }
        if c.is_ascii_whitespace() {
            continue;
        }
        let v = value(c).ok_or_else(|| AssetError::corrupt("base64 invalide"))?;
        acc = (acc << 6) | v;
        bits += 6;
        if bits >= 8 {
            bits -= 8;
            out.push((acc >> bits) as u8);
            acc &= (1 << bits) - 1;
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_bundled_files_and_embedded_data_are_read() {
        let mut b = Bundle::new();
        b.insert("textures\\bois.png", vec![1, 2, 3]);
        b.insert("./scene.bin", vec![9]);
        assert_eq!(b.resolve("textures/bois.png").unwrap(), [1, 2, 3]);
        assert_eq!(b.resolve("scene.bin").unwrap(), [9]);
        assert_eq!(
            b.resolve("ailleurs/bois.png").unwrap(),
            [1, 2, 3],
            "par le nom seul"
        );
        assert_eq!(
            b.resolve("data:application/octet-stream;base64,AQID")
                .unwrap(),
            [1, 2, 3]
        );
        assert_eq!(b.resolve("data:,a%20b").unwrap(), b"a b");
        for bad in [
            "https://exemple.com/x.bin",
            "file:///etc/passwd",
            "/etc/passwd",
            "C:/Windows/x",
            "\\\\serveur\\x",
            "../secret.bin",
            "a/../../b",
            "%2e%2e/secret.bin",
        ] {
            assert_eq!(
                b.resolve(bad).unwrap_err().code(),
                "forbidden-path",
                "{bad}"
            );
        }
        assert_eq!(b.resolve("absent.bin").unwrap_err().code(), "missing-file");
        assert_eq!(b.resolve("x%zz").unwrap_err().code(), "corrupt");
    }

    #[test]
    fn base64_matches_known_values() {
        assert_eq!(base64("SGVsbG8=").unwrap(), b"Hello");
        assert_eq!(base64("SGVsbG8").unwrap(), b"Hello");
        assert_eq!(base64("").unwrap(), b"");
        assert!(base64("@@@").is_err());
    }
}
