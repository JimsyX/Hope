//! La boucle de jeu à pas fixe (phase 14b).
//!
//! L'écran affiche des images à son rythme (30, 60, 120 par seconde…), mais le jeu, lui, avance
//! toujours par pas de même durée : [`FIXED_DT`]. Un jeu se comporte ainsi pareil sur un
//! téléphone lent et sur un ordinateur rapide, et deux exécutions donnent le même résultat.

/// Durée d'un pas de jeu : 60 mises à jour par seconde.
pub const FIXED_DT: f32 = 1.0 / 60.0;

/// Au plus autant de pas par image. Si l'appareil prend du retard, le temps en trop est
/// abandonné plutôt que de faire « rattraper » le jeu sans fin (l'image suivante serait encore
/// plus lente, puis la suivante…).
pub const MAX_STEPS_PER_FRAME: u32 = 5;

/// Accumule le temps des images et dit combien de pas de jeu exécuter.
#[derive(Debug, Clone, Default)]
pub struct FixedStep {
    accumulator: f32,
    steps: u64,
    last_steps: u32,
    dropped: u64,
}

impl FixedStep {
    pub fn new() -> Self {
        Self::default()
    }

    /// Ajoute la durée d'une image (en secondes) et renvoie le nombre de pas à exécuter.
    /// Une durée négative ou invalide compte pour zéro.
    pub fn advance(&mut self, delta_seconds: f32) -> u32 {
        if delta_seconds.is_finite() && delta_seconds > 0.0 {
            self.accumulator += delta_seconds;
        }
        let mut steps = 0;
        // Petite marge : 1/60 additionné soixante fois ne donne pas exactement 1 en flottants.
        while self.accumulator + 1e-6 >= FIXED_DT && steps < MAX_STEPS_PER_FRAME {
            self.accumulator = (self.accumulator - FIXED_DT).max(0.0);
            steps += 1;
        }
        if self.accumulator >= FIXED_DT {
            let lost = (self.accumulator / FIXED_DT) as u64;
            self.dropped += lost;
            self.accumulator -= lost as f32 * FIXED_DT;
        }
        self.steps += u64::from(steps);
        self.last_steps = steps;
        steps
    }

    /// Fraction du pas suivant déjà écoulée (0 à 1) : servira à adoucir l'affichage entre deux
    /// pas (interpolation, phase 14c).
    pub fn alpha(&self) -> f32 {
        (self.accumulator / FIXED_DT).clamp(0.0, 1.0)
    }

    /// Nombre total de pas exécutés depuis le début.
    pub fn steps(&self) -> u64 {
        self.steps
    }

    /// Pas exécutés lors de la dernière image.
    pub fn last_steps(&self) -> u32 {
        self.last_steps
    }

    /// Pas abandonnés parce que l'appareil était en retard.
    pub fn dropped(&self) -> u64 {
        self.dropped
    }
}

/// Moyenne glissante simple (lissage exponentiel), pour afficher une mesure qui ne saute pas.
#[derive(Debug, Clone, Copy, Default)]
pub struct Smoothed {
    value: Option<f64>,
}

impl Smoothed {
    const WEIGHT: f64 = 0.1;

    pub fn push(&mut self, sample: f64) {
        if !sample.is_finite() {
            return;
        }
        self.value = Some(match self.value {
            Some(v) => v + (sample - v) * Self::WEIGHT,
            None => sample,
        });
    }

    pub fn value(&self) -> f64 {
        self.value.unwrap_or(0.0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sixty_frames_per_second_gives_one_step_per_frame() {
        let mut s = FixedStep::new();
        let total: u32 = (0..60).map(|_| s.advance(1.0 / 60.0)).sum();
        assert_eq!(total, 60);
        assert_eq!(s.steps(), 60);
        assert_eq!(s.dropped(), 0);
    }

    #[test]
    fn a_fast_screen_steps_every_other_frame() {
        let mut s = FixedStep::new();
        let per_frame: Vec<u32> = (0..120).map(|_| s.advance(1.0 / 120.0)).collect();
        assert_eq!(per_frame.iter().sum::<u32>(), 60);
        assert!(per_frame.iter().all(|&n| n <= 1));
    }

    #[test]
    fn a_slow_screen_runs_several_steps() {
        let mut s = FixedStep::new();
        let total: u32 = (0..30).map(|_| s.advance(1.0 / 30.0)).sum();
        assert_eq!(total, 60);
        assert_eq!(s.last_steps(), 2);
    }

    #[test]
    fn a_long_pause_is_capped_and_counted() {
        let mut s = FixedStep::new();
        assert_eq!(s.advance(1.0), MAX_STEPS_PER_FRAME);
        assert!(s.dropped() >= 50, "abandonnés : {}", s.dropped());
        assert!(s.alpha() < 1.0);
        // L'image suivante, normale, ne rattrape pas le retard.
        assert_eq!(s.advance(1.0 / 60.0), 1);
    }

    #[test]
    fn invalid_durations_are_ignored() {
        let mut s = FixedStep::new();
        for d in [f32::NAN, f32::INFINITY, -1.0, 0.0] {
            assert_eq!(s.advance(d), 0);
        }
        assert_eq!(s.steps(), 0);
    }

    #[test]
    fn alpha_tracks_the_remainder() {
        let mut s = FixedStep::new();
        s.advance(FIXED_DT * 0.5);
        assert!((s.alpha() - 0.5).abs() < 1e-3);
    }

    #[test]
    fn smoothing_starts_at_the_first_sample_and_ignores_nan() {
        let mut m = Smoothed::default();
        assert_eq!(m.value(), 0.0);
        m.push(10.0);
        assert_eq!(m.value(), 10.0);
        m.push(f64::NAN);
        m.push(20.0);
        assert!((m.value() - 11.0).abs() < 1e-9);
    }
}
