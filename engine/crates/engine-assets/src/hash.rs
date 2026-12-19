//! Une empreinte rapide du contenu, pour reconnaître un fichier déjà chargé.
//! (Ce n'est pas une empreinte de sécurité : elle sert seulement au cache.)

const K: u64 = 0x9E37_79B9_7F4A_7C15;

fn mix(h: u64, word: u64) -> u64 {
    let x = (h ^ word).wrapping_mul(K);
    x ^ (x >> 29)
}

/// Ajoute des octets à l'empreinte, huit par huit.
pub(crate) fn update(mut h: u64, bytes: &[u8]) -> u64 {
    let (words, rest) = bytes.as_chunks::<8>();
    for word in words {
        h = mix(h, u64::from_le_bytes(*word));
    }
    let mut last = [0u8; 8];
    last[..rest.len()].copy_from_slice(rest);
    h = mix(h, u64::from_le_bytes(last));
    mix(h, bytes.len() as u64)
}

pub(crate) const SEED: u64 = 0x6A09_E667_F3BC_C908;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn different_contents_give_different_prints() {
        let a = update(SEED, b"bonjour");
        assert_eq!(a, update(SEED, b"bonjour"));
        assert_ne!(a, update(SEED, b"bonjouR"));
        assert_ne!(update(SEED, b""), update(SEED, b"\0"));
        assert_ne!(update(SEED, &[0; 8]), update(SEED, &[0; 16]));
    }
}
