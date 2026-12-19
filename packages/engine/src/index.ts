/**
 * @eco/engine — chargeur du moteur graphique de l'écosystème (phases 14a à 14c, ADR-111 à 119).
 *
 * Le moteur est écrit en Rust (engine/) et compilé en WebAssembly. Ce paquet ne dessine rien
 * lui-même : il charge le module, démarre le moteur dans un `<canvas>`, fait tourner la boucle
 * d'images (requestAnimationFrame), suit la taille du canvas et met en pause quand la page est
 * cachée. Il est utilisé par le Laboratoire moteur de Forge et, plus tard, par le lecteur Boreal.
 *
 * Il ne dépend pas de Vite : l'application fournit `load` (voir apps/forge-web/src/engine.ts).
 */

/** Identifiants partagés avec engine-core (GraphicsApi::id). */
export type GraphicsApiId = 'webgpu' | 'webgl2' | 'vulkan' | 'metal' | 'dx12' | 'opengl' | 'autre';
/** Profils de rendu de Forge (packages/forge-domain/src/modules/render.ts). */
export type QualityProfile = 'rt-quality' | 'rt-low';

export interface EngineInfo {
  version: string;
  api: GraphicsApiId;
  adapter: string;
  software: boolean;
  mobile: boolean;
  /** Calculs sur GPU possibles (WebGPU ou natif) : nécessaires aux fonctions avancées. */
  compute: boolean;
  quality: QualityProfile;
  msaa: number;
  maxTexture: number;
  format: string;
  /** Nombre d'objets au-delà duquel la scène refuse d'en créer. */
  maxEntities: number;
}

export interface EngineStats {
  fps: number;
  frameMs: number;
  frames: number;
  skipped: number;
  errors: number;
  /** La carte graphique a été perdue (pilote redémarré, veille…) : il faut redémarrer le moteur. */
  lost: boolean;
  width: number;
  height: number;
  /** Objets dans la scène (entités de l'ECS). */
  entities: number;
  /** Temps de mise à jour de la scène par image (ECS), en millisecondes, lissé. */
  updateMs: number;
  /** Pas de jeu exécutés depuis le démarrage (60 par seconde). */
  steps: number;
  /** Pas abandonnés parce que l'appareil était en retard. */
  droppedSteps: number;
  /** Scène d'essai affichée. */
  scene: SceneId;
  /** Effet d'image et son intensité (0 à 1). */
  effect: EffectId;
  intensity: number;
}

/** Les scènes d'essai du Laboratoire (engine-scene : demo::Demo). */
export type SceneId = 'cubes' | 'objets' | 'plan';
export const SCENES: readonly { id: SceneId; label: string; hint: string }[] = [
  { id: 'cubes', label: 'Cubes', hint: 'De 1 à 10 000 cubes qui tournent.' },
  { id: 'objets', label: 'Objets 3D', hint: 'Formes, matériaux et lampes. Glisser pour tourner, molette ou pincement pour zoomer.' },
  { id: 'plan', label: 'Plan 2D', hint: 'Sprites, calques, transparence et texte.' },
];
export const isSceneId = (id: string): id is SceneId => SCENES.some((s) => s.id === id);

/** Les effets d'image de la passe d'effets (engine-render : PostEffect). Les styles graphiques viendront ici. */
export type EffectId = 'aucun' | 'noir-et-blanc';
export const EFFECTS: readonly { id: EffectId; label: string }[] = [
  { id: 'aucun', label: 'Aucun' },
  { id: 'noir-et-blanc', label: 'Noir et blanc' },
];
export const isEffectId = (id: string): id is EffectId => EFFECTS.some((e) => e.id === id);

/** Rotation de la caméra en orbite pour un glissement d'un pixel CSS, en radians. */
export const ORBIT_RADIANS_PER_PIXEL = 0.008;

/** Facteur de zoom pour un cran de molette (deltaY > 0 : on s'éloigne). */
export function wheelZoomFactor(deltaY: number): number {
  if (!Number.isFinite(deltaY)) return 1;
  return Math.exp(Math.max(-500, Math.min(500, deltaY)) * 0.0015);
}

/** Facteur de zoom d'un pincement : les doigts s'écartent → on se rapproche. */
export function pinchZoomFactor(previousDistance: number, distance: number): number {
  if (!(previousDistance > 0) || !(distance > 0)) return 1;
  return Math.max(0.5, Math.min(2, previousDistance / distance));
}

/** Les tailles de scène proposées dans le Laboratoire (engine-scene : demo::COUNTS). */
export const ENTITY_COUNTS = [1, 100, 1000, 10000] as const;

/**
 * Budget d'une image à 60 images par seconde (16,7 ms) : la mise à jour de la scène doit en
 * laisser la plus grande part au dessin. Au-delà de ce seuil, l'interface le signale.
 */
export const UPDATE_BUDGET_MS = 4;

/** Le moteur tel que wasm-bindgen l'expose (packages/engine/pkg/engine_web.d.ts). */
export interface RawEngine {
  frame(nowMs: number): void;
  resize(cssWidth: number, cssHeight: number, pixelRatio: number): void;
  info(): EngineInfo;
  stats(): EngineStats;
  capture(width: number, height: number): Promise<Uint8Array>;
  setEntityCount(count: number): number;
  setScene(id: string): number;
  orbit(dYaw: number, dPitch: number): boolean;
  zoom(factor: number): boolean;
  setEffect(id: string, intensity: number): void;
  free(): void;
}

/** Une photo de la scène : pixels RGBA (sRGB), ligne par ligne. */
export interface EnginePhoto {
  width: number;
  height: number;
  data: Uint8Array;
}

export interface EngineModule {
  startEngine(canvas: HTMLCanvasElement, forceWebgl2: boolean, mobile: boolean): Promise<RawEngine>;
  webgpuSelfTest(width: number, height: number): Promise<Uint8Array>;
  engineVersion(): string;
}

export type EngineErrorCode = 'not-built' | 'load-failed' | 'no-gpu' | 'no-device' | 'crashed';

export const ENGINE_MESSAGES: Record<EngineErrorCode, string> = {
  'not-built': 'Le moteur n’est pas compilé dans cette version de Forge (« pnpm engine:build »).',
  'load-failed': 'Le moteur n’a pas pu être chargé.',
  'no-gpu': 'Cet appareil ne permet pas de dessiner en 3D (ni WebGPU, ni WebGL2).',
  'no-device': 'La carte graphique a refusé de démarrer.',
  crashed: 'Le moteur s’est arrêté à cause d’une erreur.',
};

export class EngineError extends Error {
  constructor(
    readonly code: EngineErrorCode,
    detail?: string,
  ) {
    super(detail ? `${ENGINE_MESSAGES[code]} (${detail})` : ENGINE_MESSAGES[code]);
    this.name = 'EngineError';
  }
}

/** Le moteur renvoie « code: phrase » ; tout autre échec est un arrêt inattendu. */
export function toEngineError(error: unknown, fallback: EngineErrorCode = 'crashed'): EngineError {
  if (error instanceof EngineError) return error;
  const text = error instanceof Error ? error.message : String(error);
  const match = /^(no-gpu|no-device|crashed): (.*)$/s.exec(text);
  return match ? new EngineError(match[1] as EngineErrorCode, match[2]) : new EngineError(fallback, text);
}

export interface GraphicsSupport {
  webgpu: boolean;
  webgl2: boolean;
}

interface ProbeEnv {
  navigator?: { gpu?: { requestAdapter(): Promise<unknown> } };
  createCanvas?: () => { getContext(kind: string): unknown } | null;
}

/** Ce que l'appareil permet, sans démarrer le moteur (affiché avant le démarrage). */
export async function probeGraphics(env: ProbeEnv = globalThis as unknown as ProbeEnv): Promise<GraphicsSupport> {
  let webgpu = false;
  try {
    webgpu = Boolean(await env.navigator?.gpu?.requestAdapter());
  } catch {
    webgpu = false;
  }
  let webgl2 = false;
  try {
    const make = env.createCanvas ?? (() => (typeof document === 'undefined' ? null : document.createElement('canvas')));
    webgl2 = Boolean(make()?.getContext('webgl2'));
  } catch {
    webgl2 = false;
  }
  return { webgpu, webgl2 };
}

export interface Scheduler {
  request(callback: (nowMs: number) => void): number;
  cancel(id: number): void;
}

export interface StartOptions {
  /** Charge le module WebAssembly déjà initialisé. */
  load: () => Promise<EngineModule>;
  /** WebGL2 même si WebGPU est disponible (essai, appareils capricieux). */
  forceWebgl2?: boolean;
  /** Téléphone ou tablette : qualité légère. */
  mobile?: boolean;
  scheduler?: Scheduler;
  /** Appelé quand le moteur s'arrête sur une erreur. */
  onError?: (error: EngineError) => void;
  /** Densité de l'écran (devicePixelRatio). */
  pixelRatio?: () => number;
}

export interface EngineHandle {
  readonly info: EngineInfo;
  readonly running: boolean;
  readonly stopped: boolean;
  stats(): EngineStats;
  pause(): void;
  resume(): void;
  /** Photo de la scène telle qu'elle est maintenant (miniatures, lecteur Boreal, tests). */
  capture(width: number, height: number): Promise<EnginePhoto>;
  /** Nouvelle taille du canvas, en pixels CSS. */
  resize(cssWidth: number, cssHeight: number): void;
  /** Remplace la scène d'essai par `count` cubes ; renvoie le nombre réellement créé. */
  setEntityCount(count: number): number;
  /** Change de scène d'essai ; renvoie le nombre d'objets créés (0 si refusé). */
  setScene(id: SceneId): number;
  /** Tourne la caméra en orbite d'un glissement en pixels CSS ; `false` si la scène n'en a pas. */
  orbit(dxPixels: number, dyPixels: number): boolean;
  /** Zoom de la caméra en orbite (`factor` < 1 : plus près) ; `false` si la scène n'en a pas. */
  zoom(factor: number): boolean;
  /** Effet d'image et intensité (0 à 1). */
  setEffect(id: EffectId, intensity: number): void;
  /** Arrête la boucle et libère la mémoire du moteur. Sans effet la deuxième fois. */
  stop(): void;
}

const browserScheduler = (): Scheduler => ({
  request: (cb) => requestAnimationFrame(cb),
  cancel: (id) => cancelAnimationFrame(id),
});

/** Démarre le moteur dans `canvas` et lance la boucle d'images. */
export async function startEngine(canvas: HTMLCanvasElement, options: StartOptions): Promise<EngineHandle> {
  let module: EngineModule;
  try {
    module = await options.load();
  } catch (e) {
    throw toEngineError(e, 'load-failed');
  }
  let raw: RawEngine;
  try {
    raw = await module.startEngine(canvas, options.forceWebgl2 ?? false, options.mobile ?? false);
  } catch (e) {
    throw toEngineError(e, 'no-gpu');
  }
  const scheduler = options.scheduler ?? browserScheduler();
  const ratio = options.pixelRatio ?? (() => (typeof devicePixelRatio === 'number' ? devicePixelRatio : 1));
  const info = raw.info();
  let frameId: number | null = null;
  let stopped = false;
  let lastStats: EngineStats = raw.stats();

  const tick = (now: number) => {
    frameId = null;
    if (stopped) return;
    try {
      raw.frame(now);
    } catch (e) {
      crash(e);
      return;
    }
    frameId = scheduler.request(tick);
  };
  const crash = (e: unknown) => {
    handle.stop();
    options.onError?.(toEngineError(e));
  };

  const handle: EngineHandle = {
    info,
    get running() {
      return frameId !== null;
    },
    get stopped() {
      return stopped;
    },
    stats() {
      if (!stopped) lastStats = raw.stats();
      return lastStats;
    },
    pause() {
      if (frameId !== null) scheduler.cancel(frameId);
      frameId = null;
    },
    resume() {
      if (!stopped && frameId === null) frameId = scheduler.request(tick);
    },
    async capture(width, height) {
      if (stopped) throw new EngineError('crashed', 'moteur arrêté');
      const w = Math.max(1, Math.round(width));
      const h = Math.max(1, Math.round(height));
      try {
        return { width: w, height: h, data: await raw.capture(w, h) };
      } catch (e) {
        throw toEngineError(e);
      }
    },
    resize(cssWidth, cssHeight) {
      if (stopped) return;
      try {
        raw.resize(cssWidth, cssHeight, ratio());
      } catch (e) {
        crash(e);
      }
    },
    setEntityCount(count) {
      if (stopped) return 0;
      const wanted = Number.isFinite(count) ? Math.min(info.maxEntities ?? count, Math.max(1, Math.round(count))) : 1;
      try {
        return raw.setEntityCount(wanted);
      } catch (e) {
        crash(e);
        return 0;
      }
    },
    setScene(id) {
      if (stopped || !isSceneId(id)) return 0;
      try {
        return raw.setScene(id);
      } catch (e) {
        crash(e);
        return 0;
      }
    },
    orbit(dx, dy) {
      if (stopped || !Number.isFinite(dx) || !Number.isFinite(dy)) return false;
      try {
        // Glisser vers la droite fait tourner la scène vers la droite (la caméra part à gauche).
        return raw.orbit(-dx * ORBIT_RADIANS_PER_PIXEL, dy * ORBIT_RADIANS_PER_PIXEL);
      } catch (e) {
        crash(e);
        return false;
      }
    },
    zoom(factor) {
      if (stopped || !(factor > 0) || !Number.isFinite(factor)) return false;
      try {
        return raw.zoom(factor);
      } catch (e) {
        crash(e);
        return false;
      }
    },
    setEffect(id, intensity) {
      if (stopped || !isEffectId(id)) return;
      const amount = Number.isFinite(intensity) ? Math.min(1, Math.max(0, intensity)) : 0;
      try {
        raw.setEffect(id, amount);
      } catch (e) {
        crash(e);
      }
    },
    stop() {
      if (stopped) return;
      handle.pause();
      lastStats = raw.stats();
      stopped = true;
      raw.free();
    },
  };
  handle.resize(canvas.clientWidth, canvas.clientHeight);
  handle.resume();
  return handle;
}

/**
 * Suit la page et le canvas : pause quand la page est cachée (batterie des téléphones),
 * nouvelle taille quand le canvas change. Renvoie la fonction qui arrête ce suivi.
 */
export function followPage(handle: EngineHandle, canvas: HTMLCanvasElement): () => void {
  const onVisibility = () => (document.hidden ? handle.pause() : handle.resume());
  document.addEventListener('visibilitychange', onVisibility);
  const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(() => handle.resize(canvas.clientWidth, canvas.clientHeight));
  observer?.observe(canvas);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    observer?.disconnect();
  };
}

/** Couleur du fond de la scène d'essai, en sRGB (engine-render : BACKGROUND_SRGB). */
export const SCENE_BACKGROUND: readonly [number, number, number] = [15, 18, 28];

/** Couleur d'un pixel d'une photo. */
export function pixelAt(photo: EnginePhoto, x: number, y: number): [number, number, number] {
  const i = (Math.min(photo.height - 1, Math.max(0, y)) * photo.width + Math.min(photo.width - 1, Math.max(0, x))) * 4;
  return [photo.data[i] ?? 0, photo.data[i + 1] ?? 0, photo.data[i + 2] ?? 0];
}

/** La photo montre-t-elle la scène d'essai : le fond dans un coin, le cube au centre ? */
export function looksLikeTestScene(photo: EnginePhoto): boolean {
  const near = (a: number[], b: readonly number[], tolerance: number) => a.every((v, i) => Math.abs(v - b[i]!) <= tolerance);
  if (photo.data.length < photo.width * photo.height * 4 || photo.width < 8 || photo.height < 8) return false;
  return near(pixelAt(photo, 2, 2), SCENE_BACKGROUND, 6) && !near(pixelAt(photo, photo.width >> 1, photo.height >> 1), SCENE_BACKGROUND, 30);
}

/**
 * Diagnostic WebGPU sans canvas : le moteur dessine la scène d'essai hors écran et la relit.
 * Le résultat dit si la carte graphique dessine juste avec WebGPU sur cet appareil.
 */
export async function webgpuSelfTest(load: () => Promise<EngineModule>, width = 160, height = 100): Promise<EnginePhoto & { ok: boolean }> {
  let module: EngineModule;
  try {
    module = await load();
  } catch (e) {
    throw toEngineError(e, 'load-failed');
  }
  try {
    const data = await module.webgpuSelfTest(width, height);
    const photo = { width, height, data };
    return { ...photo, ok: looksLikeTestScene(photo) };
  } catch (e) {
    throw toEngineError(e, 'no-gpu');
  }
}

export const API_LABELS: Record<GraphicsApiId, string> = {
  webgpu: 'WebGPU',
  webgl2: 'WebGL2 (secours)',
  vulkan: 'Vulkan',
  metal: 'Metal',
  dx12: 'Direct3D 12',
  opengl: 'OpenGL',
  autre: 'Autre',
};

export const QUALITY_LABELS: Record<QualityProfile, string> = {
  'rt-quality': 'Standard',
  'rt-low': 'Légère',
};
