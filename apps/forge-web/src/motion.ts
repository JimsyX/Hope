import { useEffect } from 'react';

/**
 * Animations d'ambiance (phase 13a, décision U-2) : elles s'arrêtent quand l'appareil demande moins
 * d'animations, quand la fenêtre est cachée, quand la batterie est faible (et ne charge pas) ou quand
 * l'économie de données est active. L'interface reste identique, seul le mouvement s'arrête.
 */
export interface MotionSignals {
  reducedMotion: boolean;
  hidden: boolean;
  battery?: { level: number; charging: boolean };
  saveData?: boolean;
}

export const LOW_BATTERY = 0.2;

export function motionMode(s: MotionSignals): 'live' | 'still' {
  if (s.reducedMotion || s.hidden || s.saveData) return 'still';
  if (s.battery && !s.battery.charging && s.battery.level <= LOW_BATTERY) return 'still';
  return 'live';
}

interface BatteryLike extends EventTarget {
  level: number;
  charging: boolean;
}

/** Tient à jour `data-motion` sur la page (« live » ou « still ») ; les feuilles de style s'en servent. */
export function useMotionMode(): void {
  useEffect(() => {
    const root = document.documentElement;
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const nav = navigator as Navigator & { getBattery?: () => Promise<BatteryLike>; connection?: { saveData?: boolean } };
    let battery: BatteryLike | undefined;
    const apply = () => {
      root.dataset.motion = motionMode({
        reducedMotion: media.matches,
        hidden: document.visibilityState === 'hidden',
        battery: battery ? { level: battery.level, charging: battery.charging } : undefined,
        saveData: nav.connection?.saveData === true,
      });
    };
    apply();
    media.addEventListener('change', apply);
    document.addEventListener('visibilitychange', apply);
    let closed = false;
    void nav.getBattery?.().then(
      (b) => {
        if (closed) return;
        battery = b;
        b.addEventListener('levelchange', apply);
        b.addEventListener('chargingchange', apply);
        apply();
      },
      () => undefined,
    );
    return () => {
      closed = true;
      media.removeEventListener('change', apply);
      document.removeEventListener('visibilitychange', apply);
      battery?.removeEventListener('levelchange', apply);
      battery?.removeEventListener('chargingchange', apply);
    };
  }, []);
}
