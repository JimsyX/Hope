//! Les erreurs de chargement : un code stable (pour l'interface et les tests) et une phrase claire.

use std::fmt;

/// Pourquoi une ressource n'a pas pu être chargée.
#[derive(Debug, Clone, PartialEq)]
pub enum AssetError {
    /// Le fichier dépasse la taille permise.
    FileTooLarge { bytes: u64, limit: u64 },
    /// L'image est plus grande que permis (et ne peut pas être réduite).
    ImageTooLarge { width: u32, height: u32, limit: u32 },
    /// Le modèle 3D a trop de sommets ou de triangles.
    ModelTooLarge {
        what: &'static str,
        count: u64,
        limit: u64,
    },
    /// Le son est trop long pour être chargé d'un coup.
    SoundTooLong { seconds: f64, limit: f64 },
    /// La mémoire réservée aux ressources est pleine.
    BudgetExceeded { needed: u64, available: u64 },
    /// Format inconnu ou non pris en charge.
    UnknownFormat,
    /// Fichier abîmé ou incohérent.
    Corrupt(String),
    /// Possibilité du format que le moteur ne gère pas encore.
    Unsupported(String),
    /// Un fichier nécessaire (texture, données) est absent.
    MissingFile(String),
    /// Chemin refusé : adresse Internet, chemin absolu ou sortie du dossier.
    ForbiddenPath(String),
}

impl AssetError {
    /// Code stable, en anglais, pour l'interface.
    pub fn code(&self) -> &'static str {
        match self {
            AssetError::FileTooLarge { .. } => "file-too-large",
            AssetError::ImageTooLarge { .. } => "image-too-large",
            AssetError::ModelTooLarge { .. } => "model-too-large",
            AssetError::SoundTooLong { .. } => "sound-too-long",
            AssetError::BudgetExceeded { .. } => "budget-exceeded",
            AssetError::UnknownFormat => "unknown-format",
            AssetError::Corrupt(_) => "corrupt",
            AssetError::Unsupported(_) => "unsupported",
            AssetError::MissingFile(_) => "missing-file",
            AssetError::ForbiddenPath(_) => "forbidden-path",
        }
    }

    pub(crate) fn corrupt(what: impl fmt::Display) -> Self {
        AssetError::Corrupt(what.to_string())
    }
}

fn mib(bytes: u64) -> String {
    format!("{:.1} Mo", bytes as f64 / (1024.0 * 1024.0))
}

impl fmt::Display for AssetError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            AssetError::FileTooLarge { bytes, limit } => write!(
                f,
                "fichier trop lourd : {} (au plus {})",
                mib(*bytes),
                mib(*limit)
            ),
            AssetError::ImageTooLarge {
                width,
                height,
                limit,
            } => write!(
                f,
                "image trop grande : {width} × {height} points (au plus {limit} de côté)"
            ),
            AssetError::ModelTooLarge { what, count, limit } => {
                write!(f, "modèle trop détaillé : {count} {what} (au plus {limit})")
            }
            AssetError::SoundTooLong { seconds, limit } => write!(
                f,
                "son trop long : {seconds:.0} s (au plus {limit:.0} s ; les musiques longues seront lues en continu plus tard)"
            ),
            AssetError::BudgetExceeded { needed, available } => write!(
                f,
                "mémoire des ressources pleine : il faut {}, il reste {}",
                mib(*needed),
                mib(*available)
            ),
            AssetError::UnknownFormat => write!(
                f,
                "format inconnu (formats acceptés : PNG, JPEG, glTF/GLB, WAV, Ogg Vorbis)"
            ),
            AssetError::Corrupt(why) => write!(f, "fichier abîmé ou incohérent : {why}"),
            AssetError::Unsupported(what) => write!(f, "pas encore pris en charge : {what}"),
            AssetError::MissingFile(name) => write!(f, "fichier manquant : {name}"),
            AssetError::ForbiddenPath(path) => write!(
                f,
                "chemin refusé : {path} (seuls les fichiers fournis avec le modèle sont lus)"
            ),
        }
    }
}

impl std::error::Error for AssetError {}
