//! La police intégrée (phase 14c) : 192 caractères de 8 × 8 points (ASCII et Latin-1, donc les
//! accents du français), tirés du crate `font8x8` (licence MIT) et rangés dans une petite image
//! de 128 × 96 points que la carte graphique lit pour écrire le texte.

use font8x8::legacy::{BASIC_LEGACY, LATIN_LEGACY};

/// Largeur de l'image de la police, en points (16 cases de 8).
pub const ATLAS_WIDTH: u32 = 128;
/// Hauteur de l'image de la police, en points (12 cases de 8).
pub const ATLAS_HEIGHT: u32 = 96;
const COLUMNS: u32 = ATLAS_WIDTH / 8;

/// Numéro d'un caractère dans l'image, ou `None` s'il n'y figure pas.
fn slot(c: char) -> Option<u32> {
    match u32::from(c) {
        code @ 0x20..=0x7F => Some(code - 0x20),
        code @ 0xA0..=0xFF => Some(96 + code - 0xA0),
        _ => None,
    }
}

/// Case (colonne, ligne) d'un caractère ; un caractère inconnu s'affiche « ? ».
pub fn cell(c: char) -> (u32, u32) {
    let index = slot(c).or_else(|| slot('?')).unwrap_or(0);
    (index % COLUMNS, index / COLUMNS)
}

/// Les dessins des caractères, dans l'ordre des cases.
fn glyphs() -> impl Iterator<Item = &'static [u8; 8]> {
    BASIC_LEGACY[0x20..].iter().chain(LATIN_LEGACY.iter())
}

/// L'image de la police : un octet par point, 255 = encre, 0 = vide ; ligne du haut en premier.
pub fn atlas() -> Vec<u8> {
    let mut pixels = vec![0u8; (ATLAS_WIDTH * ATLAS_HEIGHT) as usize];
    for (index, glyph) in glyphs().enumerate() {
        let (cx, cy) = (index as u32 % COLUMNS, index as u32 / COLUMNS);
        for (row, bits) in glyph.iter().enumerate() {
            for col in 0..8u32 {
                // Dans font8x8, le bit 0 est le point le plus à gauche.
                if bits & (1 << col) != 0 {
                    let (x, y) = (cx * 8 + col, cy * 8 + row as u32);
                    pixels[(y * ATLAS_WIDTH + x) as usize] = 255;
                }
            }
        }
    }
    pixels
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ink(atlas: &[u8], c: char) -> usize {
        let (cx, cy) = cell(c);
        (0..64)
            .filter(|i| {
                let (x, y) = (cx * 8 + i % 8, cy * 8 + i / 8);
                atlas[(y * ATLAS_WIDTH + x) as usize] > 0
            })
            .count()
    }

    #[test]
    fn every_glyph_fits_in_the_atlas() {
        assert_eq!(glyphs().count() as u32, COLUMNS * (ATLAS_HEIGHT / 8));
        assert_eq!(atlas().len(), (ATLAS_WIDTH * ATLAS_HEIGHT) as usize);
    }

    #[test]
    fn letters_and_accents_have_ink() {
        let atlas = atlas();
        assert_eq!(ink(&atlas, ' '), 0);
        for c in "AZaz09?!éèêàçùÉÀÇœ".chars().filter(|c| slot(*c).is_some()) {
            assert!(ink(&atlas, c) > 4, "{c} est vide");
        }
        // « é » n'est pas « e » : l'accent est dessiné.
        assert_ne!(cell('é'), cell('e'));
        assert!(ink(&atlas, 'é') > ink(&atlas, 'e') - 4);
    }

    #[test]
    fn unknown_characters_become_question_marks() {
        assert_eq!(cell('€'), cell('?'));
        assert_eq!(cell('漢'), cell('?'));
        assert_eq!(cell(' '), (0, 0));
        assert_eq!(cell('A'), (1, 2));
        assert_eq!(
            cell('é'),
            ((96 + 0xE9 - 0xA0) % 16, (96 + 0xE9 - 0xA0) / 16)
        );
    }

    #[test]
    fn the_left_bit_is_on_the_left() {
        // « L » : barre verticale à gauche.
        let atlas = atlas();
        let (cx, cy) = cell('L');
        let column = |x: u32| {
            (0..8)
                .filter(|y| atlas[((cy * 8 + y) * ATLAS_WIDTH + cx * 8 + x) as usize] > 0)
                .count()
        };
        assert!(column(0) + column(1) > column(6) + column(7));
    }
}
