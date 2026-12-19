//! Le magasin des ressources : il reçoit les fichiers, les décode **par petites étapes**, les
//! garde en mémoire sous un budget et libère les plus anciennes inutilisées.

use std::collections::{BTreeMap, VecDeque};
use std::sync::Arc;

use crate::image::{ImageData, PngJob};
use crate::model::{ModelData, ModelJob};
use crate::sound::{SoundData, SoundJob};
use crate::{AssetError, AssetKind, Bundle, Format, Limits, hash};

/// Le numéro d'une ressource.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct AssetId(pub u32);

/// Une ressource prête. Partagée sans copie (`Arc`).
#[derive(Debug, Clone)]
pub enum Asset {
    Image(Arc<ImageData>),
    Model(Arc<ModelData>),
    Sound(Arc<SoundData>),
}

impl Asset {
    pub fn kind(&self) -> AssetKind {
        match self {
            Asset::Image(_) => AssetKind::Image,
            Asset::Model(_) => AssetKind::Model,
            Asset::Sound(_) => AssetKind::Sound,
        }
    }

    /// Mémoire occupée.
    pub fn bytes(&self) -> u64 {
        match self {
            Asset::Image(image) => image.bytes(),
            Asset::Model(model) => model.bytes(),
            Asset::Sound(sound) => sound.bytes(),
        }
    }
}

/// Où en est une ressource.
#[derive(Debug, Clone, PartialEq)]
pub enum Status {
    /// En attente de son tour.
    Queued,
    /// En cours de décodage.
    Loading,
    Ready,
    Failed(AssetError),
}

impl Status {
    pub fn id(&self) -> &'static str {
        match self {
            Status::Queued => "queued",
            Status::Loading => "loading",
            Status::Ready => "ready",
            Status::Failed(_) => "failed",
        }
    }
}

/// Ce que l'on sait d'une ressource.
#[derive(Debug, Clone, PartialEq)]
pub struct AssetInfo {
    pub id: AssetId,
    pub name: String,
    pub format: Format,
    pub status: Status,
    /// De 0 à 1.
    pub progress: f32,
    /// Mémoire occupée une fois prête.
    pub bytes: u64,
    /// Nombre d'utilisateurs (0 : gardée en cache, libérable).
    pub refs: u32,
    /// Empreinte du contenu (chiffres hexadécimaux) : la même pour le même fichier, d'une visite à
    /// l'autre. Les documents de scène désignent les modèles importés par elle (14e).
    pub key: String,
}

/// La clé d'une empreinte de contenu.
fn key_of(print: (u64, u64)) -> String {
    format!("{:016x}-{:x}", print.0, print.1)
}

/// Ce qu'a fait un appel à [`Assets::pump`].
#[derive(Debug, Clone, Default, PartialEq)]
pub struct PumpReport {
    pub steps: u32,
    /// Ressources terminées (prêtes ou en échec) pendant cet appel.
    pub finished: Vec<AssetId>,
    /// Ressources libérées pour faire de la place (leurs copies ailleurs sont à libérer aussi).
    pub evicted: Vec<AssetId>,
    /// Ressources encore en attente.
    pub pending: usize,
}

enum Job {
    /// Rien n'est encore lu : même la lecture de l'en-tête attend son tour.
    Pending {
        bytes: Vec<u8>,
        bundle: Bundle,
    },
    Png(Box<PngJob>),
    Model(Box<ModelJob>),
    Sound(Box<SoundJob>),
}

impl Job {
    fn progress(&self) -> f32 {
        match self {
            Job::Pending { .. } => 0.0,
            Job::Png(job) => job.progress(),
            Job::Model(job) => job.progress(),
            Job::Sound(job) => job.progress(),
        }
    }

    fn step(&mut self, format: Format, limits: &Limits) -> Result<Option<Asset>, AssetError> {
        match self {
            Job::Pending { bytes, bundle } => {
                let bytes = std::mem::take(bytes);
                let bundle = std::mem::take(bundle);
                *self = match format {
                    Format::Png => Job::Png(Box::new(PngJob::start(bytes, limits)?)),
                    Format::Jpeg => {
                        let image = crate::image::decode_jpeg(&bytes, limits)?;
                        return Ok(Some(Asset::Image(Arc::new(image))));
                    }
                    Format::Glb | Format::Gltf => {
                        Job::Model(Box::new(ModelJob::start(&bytes, bundle, *limits)?))
                    }
                    Format::Wav => Job::Sound(Box::new(SoundJob::wav(bytes, *limits)?)),
                    Format::Ogg => Job::Sound(Box::new(SoundJob::ogg(bytes, *limits)?)),
                };
                Ok(None)
            }
            Job::Png(job) => Ok(job.step()?.map(|i| Asset::Image(Arc::new(i)))),
            Job::Model(job) => Ok(job.step()?.map(|m| Asset::Model(Arc::new(m)))),
            Job::Sound(job) => Ok(job.step()?.map(|s| Asset::Sound(Arc::new(s)))),
        }
    }
}

struct Entry {
    name: String,
    format: Format,
    print: (u64, u64),
    status: Status,
    job: Option<Job>,
    asset: Option<Asset>,
    refs: u32,
    last_used: u64,
}

/// Le magasin des ressources.
pub struct Assets {
    limits: Limits,
    entries: BTreeMap<AssetId, Entry>,
    queue: VecDeque<AssetId>,
    next: u32,
    used: u64,
    tick: u64,
}

impl Assets {
    pub fn new(limits: Limits) -> Self {
        Self {
            limits,
            entries: BTreeMap::new(),
            queue: VecDeque::new(),
            next: 1,
            used: 0,
            tick: 0,
        }
    }

    pub fn limits(&self) -> &Limits {
        &self.limits
    }

    /// Mémoire occupée par les ressources prêtes.
    pub fn used_bytes(&self) -> u64 {
        self.used
    }

    /// Ressources en attente ou en cours.
    pub fn pending(&self) -> usize {
        self.queue.len()
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    fn touch(&mut self) -> u64 {
        self.tick += 1;
        self.tick
    }

    /// Reçoit un fichier (et, pour un modèle `.gltf`, ses fichiers liés). Rien n'est décodé ici :
    /// le travail se fait dans [`Assets::pump`]. Un fichier identique déjà présent est réutilisé.
    pub fn load(
        &mut self,
        name: &str,
        bytes: Vec<u8>,
        bundle: Bundle,
    ) -> Result<AssetId, AssetError> {
        let total = bytes.len() as u64 + bundle.bytes();
        if total > self.limits.max_file_bytes {
            return Err(AssetError::FileTooLarge {
                bytes: total,
                limit: self.limits.max_file_bytes,
            });
        }
        let format = Format::detect(name, &bytes).ok_or(AssetError::UnknownFormat)?;
        let print = (bundle.hash(hash::update(hash::SEED, &bytes)), total);
        let tick = self.touch();
        let known = self
            .entries
            .iter_mut()
            .find(|(_, e)| e.print == print && !matches!(e.status, Status::Failed(_)));
        if let Some((&id, entry)) = known {
            entry.refs += 1;
            entry.last_used = tick;
            return Ok(id);
        }
        let id = AssetId(self.next);
        self.next = self.next.wrapping_add(1).max(1);
        self.entries.insert(
            id,
            Entry {
                name: name.chars().take(200).collect(),
                format,
                print,
                status: Status::Queued,
                job: Some(Job::Pending { bytes, bundle }),
                asset: None,
                refs: 1,
                last_used: tick,
            },
        );
        self.queue.push_back(id);
        Ok(id)
    }

    /// Avance les chargements pendant au plus `budget_ms` millisecondes (au moins une étape).
    /// `now` donne l'heure en millisecondes (horloge du navigateur ou du système).
    pub fn pump(&mut self, budget_ms: f64, now: &mut dyn FnMut() -> f64) -> PumpReport {
        let start = now();
        let mut report = PumpReport::default();
        while let Some(&id) = self.queue.front() {
            let limits = self.limits;
            let Some(entry) = self.entries.get_mut(&id) else {
                self.queue.pop_front();
                continue;
            };
            let Some(job) = entry.job.as_mut() else {
                self.queue.pop_front();
                continue;
            };
            entry.status = Status::Loading;
            let result = job.step(entry.format, &limits);
            report.steps += 1;
            match result {
                Ok(None) => {}
                Ok(Some(asset)) => {
                    self.queue.pop_front();
                    self.admit(id, asset, &mut report.evicted);
                    report.finished.push(id);
                }
                Err(error) => {
                    self.queue.pop_front();
                    if let Some(entry) = self.entries.get_mut(&id) {
                        entry.job = None;
                        entry.status = Status::Failed(error);
                    }
                    report.finished.push(id);
                }
            }
            if now() - start >= budget_ms {
                break;
            }
        }
        report.pending = self.queue.len();
        report
    }

    /// Range une ressource prête, en libérant de la place si besoin.
    fn admit(&mut self, id: AssetId, asset: Asset, evicted: &mut Vec<AssetId>) {
        let size = asset.bytes();
        while self.used + size > self.limits.budget_bytes {
            let oldest = self
                .entries
                .iter()
                .filter(|&(&other, e)| other != id && e.refs == 0 && e.asset.is_some())
                .min_by_key(|(_, e)| e.last_used)
                .map(|(&other, _)| other);
            match oldest {
                Some(other) => {
                    self.remove(other);
                    evicted.push(other);
                }
                None => break,
            }
        }
        let available = self.limits.budget_bytes.saturating_sub(self.used);
        let Some(entry) = self.entries.get_mut(&id) else {
            return;
        };
        entry.job = None;
        if size > available {
            entry.status = Status::Failed(AssetError::BudgetExceeded {
                needed: size,
                available,
            });
            return;
        }
        self.used += size;
        entry.status = Status::Ready;
        entry.asset = Some(asset);
    }

    pub fn status(&self, id: AssetId) -> Option<&Status> {
        self.entries.get(&id).map(|e| &e.status)
    }

    pub fn info(&self, id: AssetId) -> Option<AssetInfo> {
        self.entries.get(&id).map(|e| AssetInfo {
            id,
            name: e.name.clone(),
            format: e.format,
            status: e.status.clone(),
            progress: match (&e.status, &e.job) {
                (Status::Ready, _) => 1.0,
                (_, Some(job)) => job.progress(),
                _ => 0.0,
            },
            bytes: e.asset.as_ref().map_or(0, Asset::bytes),
            key: key_of(e.print),
            refs: e.refs,
        })
    }

    /// Toutes les ressources, dans l'ordre d'arrivée.
    /// La ressource (non refusée) dont le contenu a cette clé.
    pub fn find_key(&self, key: &str) -> Option<AssetId> {
        self.entries
            .iter()
            .find(|(_, e)| key_of(e.print) == key && !matches!(e.status, Status::Failed(_)))
            .map(|(id, _)| *id)
    }

    pub fn list(&self) -> Vec<AssetInfo> {
        self.entries
            .keys()
            .filter_map(|&id| self.info(id))
            .collect()
    }

    /// La ressource, si elle est prête (et la marque comme récemment utilisée).
    pub fn get(&mut self, id: AssetId) -> Option<Asset> {
        let tick = self.touch();
        let entry = self.entries.get_mut(&id)?;
        entry.last_used = tick;
        entry.asset.clone()
    }

    /// La ressource, si elle est prête, sans la marquer comme utilisée (pour l'afficher dans une
    /// liste, par exemple).
    pub fn peek(&self, id: AssetId) -> Option<Asset> {
        self.entries.get(&id)?.asset.clone()
    }

    /// Un utilisateur de plus.
    pub fn retain(&mut self, id: AssetId) -> bool {
        let tick = self.touch();
        match self.entries.get_mut(&id) {
            Some(entry) => {
                entry.refs += 1;
                entry.last_used = tick;
                true
            }
            None => false,
        }
    }

    /// Un utilisateur de moins. Sans utilisateur, une ressource prête reste en cache (libérable) ;
    /// une ressource pas encore prête ou en échec est abandonnée.
    pub fn release(&mut self, id: AssetId) {
        let Some(entry) = self.entries.get_mut(&id) else {
            return;
        };
        entry.refs = entry.refs.saturating_sub(1);
        if entry.refs == 0 && entry.asset.is_none() {
            self.remove(id);
        }
    }

    /// Retire une ressource tout de suite.
    pub fn remove(&mut self, id: AssetId) -> bool {
        let Some(entry) = self.entries.remove(&id) else {
            return false;
        };
        if let Some(asset) = entry.asset {
            self.used -= asset.bytes();
        }
        self.queue.retain(|&queued| queued != id);
        true
    }
}
