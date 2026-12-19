import { describe, expect, it, vi } from 'vitest';
import { EngineError, isSceneId, looksLikeTestScene, ORBIT_RADIANS_PER_PIXEL, pinchZoomFactor, wheelZoomFactor, probeGraphics, SCENE_BACKGROUND, startEngine, toEngineError, webgpuSelfTest, type EngineInfo, type EngineModule, type EngineStats, type RawEngine, type Scheduler } from '../src/index.ts';

const INFO: EngineInfo = { version: '0.1.0', api: 'webgpu', adapter: 'test', software: false, mobile: false, compute: true, quality: 'rt-quality', msaa: 4, maxTexture: 8192, format: 'Bgra8Unorm', maxEntities: 50000 };

function fakeRaw(overrides: Partial<RawEngine> = {}) {
  let frames = 0;
  const calls = { resize: [] as number[][], freed: 0, counts: [] as number[], scenes: [] as string[], orbits: [] as number[][], zooms: [] as number[], effects: [] as [string, number][] };
  const raw: RawEngine = {
    frame: () => void frames++,
    resize: (w, h, r) => void calls.resize.push([w, h, r]),
    info: () => INFO,
    stats: (): EngineStats => ({ fps: 60, frameMs: 16.7, frames, skipped: 0, errors: 0, lost: false, width: 1, height: 1, entities: 1, updateMs: 0.1, steps: frames, droppedSteps: 0, scene: 'cubes', effect: 'aucun', intensity: 1 }),
    setEntityCount: (n) => (calls.counts.push(n), n),
    setScene: (id) => (calls.scenes.push(id), 7),
    orbit: (a, b) => (calls.orbits.push([a, b]), true),
    zoom: (f) => (calls.zooms.push(f), true),
    setEffect: (id, i) => void calls.effects.push([id, i]),
    free: () => void calls.freed++,
    capture: async (w, h) => new Uint8Array(w * h * 4).fill(7),
    ...overrides,
  };
  return { raw, calls, frames: () => frames };
}

/** Une boucle d'images pilotée à la main. */
function manualScheduler() {
  let next = 1;
  const pending = new Map<number, (t: number) => void>();
  const scheduler: Scheduler = {
    request: (cb) => (pending.set(next, cb), next++),
    cancel: (id) => void pending.delete(id),
  };
  const step = (t: number) => {
    const callbacks = [...pending.values()];
    pending.clear();
    callbacks.forEach((cb) => cb(t));
  };
  return { scheduler, step, pending };
}

/** Une fausse photo : le fond partout, un carré coloré au centre. */
function scene(width: number, height: number, cube = true) {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const inside = cube && Math.abs(x - width / 2) < width / 5 && Math.abs(y - height / 2) < height / 5;
      data.set([...(inside ? [240, 110, 30] : SCENE_BACKGROUND), 255], (y * width + x) * 4);
    }
  return { width, height, data };
}

const canvas = { clientWidth: 320, clientHeight: 180 } as HTMLCanvasElement;
const moduleWith = (raw: RawEngine, startSpy = vi.fn()): EngineModule => ({
  startEngine: async (...args) => (startSpy(...args), raw),
  webgpuSelfTest: async (w, h) => scene(w, h).data,
  engineVersion: () => '0.1.0',
});

describe('chargeur du moteur', () => {
  it('démarre, dessine une image par tour de boucle et suit la taille', async () => {
    const { raw, calls, frames } = fakeRaw();
    const loop = manualScheduler();
    const start = vi.fn();
    const handle = await startEngine(canvas, { load: async () => moduleWith(raw, start), scheduler: loop.scheduler, mobile: true, pixelRatio: () => 3 });
    expect(start).toHaveBeenCalledWith(canvas, false, true);
    expect(handle.info.api).toBe('webgpu');
    expect(calls.resize).toEqual([[320, 180, 3]]);
    loop.step(16);
    loop.step(32);
    expect(frames()).toBe(2);
    expect(handle.running).toBe(true);
    handle.resize(640, 360);
    expect(calls.resize.at(-1)).toEqual([640, 360, 3]);
  });

  it('se met en pause, reprend, puis s’arrête en libérant la mémoire une seule fois', async () => {
    const { raw, calls, frames } = fakeRaw();
    const loop = manualScheduler();
    const handle = await startEngine(canvas, { load: async () => moduleWith(raw), scheduler: loop.scheduler });
    handle.pause();
    loop.step(16);
    expect(frames()).toBe(0);
    expect(handle.running).toBe(false);
    handle.resume();
    handle.resume();
    expect(loop.pending.size).toBe(1);
    loop.step(32);
    expect(frames()).toBe(1);
    handle.stop();
    handle.stop();
    expect(calls.freed).toBe(1);
    expect(handle.stopped).toBe(true);
    handle.resume();
    loop.step(48);
    expect(frames()).toBe(1);
    expect(handle.stats().frames).toBe(1);
  });

  it('un plantage pendant une image arrête le moteur et prévient l’interface', async () => {
    const { raw, calls } = fakeRaw({
      frame: () => {
        throw new Error('RuntimeError: unreachable');
      },
    });
    const loop = manualScheduler();
    const onError = vi.fn();
    const handle = await startEngine(canvas, { load: async () => moduleWith(raw), scheduler: loop.scheduler, onError });
    loop.step(16);
    expect(handle.stopped).toBe(true);
    expect(calls.freed).toBe(1);
    expect(onError.mock.calls[0]![0]).toBeInstanceOf(EngineError);
    expect(onError.mock.calls[0]![0].code).toBe('crashed');
    expect(loop.pending.size).toBe(0);
  });

  it('prend une photo de la scène, mais plus après l’arrêt', async () => {
    const handle = await startEngine(canvas, { load: async () => moduleWith(fakeRaw().raw), scheduler: manualScheduler().scheduler });
    const photo = await handle.capture(4.4, 0);
    expect([photo.width, photo.height, photo.data.length]).toEqual([4, 1, 16]);
    handle.stop();
    await expect(handle.capture(4, 4)).rejects.toMatchObject({ code: 'crashed' });
    const failing = await startEngine(canvas, { load: async () => moduleWith(fakeRaw({ capture: async () => Promise.reject(new Error('crashed: trop lent')) }).raw), scheduler: manualScheduler().scheduler });
    await expect(failing.capture(2, 2)).rejects.toThrow(/trop lent/);
  });

  it('transmet le choix de WebGL2 forcé', async () => {
    const start = vi.fn();
    await startEngine(canvas, { load: async () => moduleWith(fakeRaw().raw, start), scheduler: manualScheduler().scheduler, forceWebgl2: true });
    expect(start).toHaveBeenCalledWith(canvas, true, false);
  });

  it('traduit les erreurs du moteur en messages clairs', async () => {
    const noGpu: EngineModule = { startEngine: async () => Promise.reject(new Error('no-gpu: aucune carte graphique utilisable')), webgpuSelfTest: async () => Promise.reject(new Error('no-gpu: WebGPU absent')), engineVersion: () => '' };
    await expect(startEngine(canvas, { load: async () => noGpu })).rejects.toMatchObject({ code: 'no-gpu' });
    await expect(startEngine(canvas, { load: async () => Promise.reject(new EngineError('not-built')) })).rejects.toMatchObject({ code: 'not-built' });
    await expect(startEngine(canvas, { load: async () => Promise.reject(new Error('404')) })).rejects.toMatchObject({ code: 'load-failed' });
    expect(toEngineError(new Error('no-device: refus')).message).toContain('refus');
    expect(toEngineError('bizarre').code).toBe('crashed');
  });
});

describe('diagnostic WebGPU', () => {
  it('reconnaît la scène d’essai sur une photo', () => {
    expect(looksLikeTestScene(scene(40, 30))).toBe(true);
    expect(looksLikeTestScene(scene(40, 30, false))).toBe(false);
    expect(looksLikeTestScene({ width: 40, height: 30, data: new Uint8Array(40 * 30 * 4) })).toBe(false);
    expect(looksLikeTestScene({ width: 40, height: 30, data: new Uint8Array(10) })).toBe(false);
  });

  it('renvoie la photo et son verdict, ou une erreur claire', async () => {
    const result = await webgpuSelfTest(async () => moduleWith(fakeRaw().raw), 32, 20);
    expect([result.width, result.height, result.ok]).toEqual([32, 20, true]);
    const absent: EngineModule = { ...moduleWith(fakeRaw().raw), webgpuSelfTest: async () => Promise.reject(new Error('no-gpu: WebGPU absent')) };
    await expect(webgpuSelfTest(async () => absent)).rejects.toMatchObject({ code: 'no-gpu' });
    await expect(webgpuSelfTest(async () => Promise.reject(new EngineError('not-built')))).rejects.toMatchObject({ code: 'not-built' });
  });
});

describe('détection des capacités', () => {
  it('reconnaît WebGPU et WebGL2', async () => {
    const env = { navigator: { gpu: { requestAdapter: async () => ({}) } }, createCanvas: () => ({ getContext: (k: string) => (k === 'webgl2' ? {} : null) }) };
    expect(await probeGraphics(env)).toEqual({ webgpu: true, webgl2: true });
  });

  it('un appareil sans rien, ou qui lève une erreur, n’a ni l’un ni l’autre', async () => {
    expect(await probeGraphics({ navigator: {}, createCanvas: () => null })).toEqual({ webgpu: false, webgl2: false });
    const broken = { navigator: { gpu: { requestAdapter: async () => Promise.reject(new Error('x')) } }, createCanvas: () => ({ getContext: () => { throw new Error('y'); } }) };
    expect(await probeGraphics(broken)).toEqual({ webgpu: false, webgl2: false });
  });

  it('WebGPU présent sans adaptateur compte comme absent (cas de certains navigateurs)', async () => {
    expect((await probeGraphics({ navigator: { gpu: { requestAdapter: async () => null } }, createCanvas: () => null })).webgpu).toBe(false);
  });
});

describe('scène (ECS)', () => {
  it('change le nombre d’objets, borné entre 1 et le maximum du moteur', async () => {
    const { raw, calls } = fakeRaw();
    const handle = await startEngine(canvas, { load: async () => moduleWith(raw), scheduler: manualScheduler().scheduler });
    expect(handle.setEntityCount(1000)).toBe(1000);
    expect(handle.setEntityCount(0)).toBe(1);
    expect(handle.setEntityCount(2.6)).toBe(3);
    expect(handle.setEntityCount(1e9)).toBe(50000);
    expect(handle.setEntityCount(Number.NaN)).toBe(1);
    expect(calls.counts).toEqual([1000, 1, 3, 50000, 1]);
    handle.stop();
    expect(handle.setEntityCount(10)).toBe(0);
    expect(calls.counts).toHaveLength(5);
  });

  it('un plantage pendant le changement de scène arrête le moteur proprement', async () => {
    const onError = vi.fn();
    const { raw, calls } = fakeRaw({
      setEntityCount: () => {
        throw new Error('crashed: mémoire');
      },
    });
    const handle = await startEngine(canvas, { load: async () => moduleWith(raw), scheduler: manualScheduler().scheduler, onError });
    expect(handle.setEntityCount(10)).toBe(0);
    expect(handle.stopped).toBe(true);
    expect(calls.freed).toBe(1);
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(EngineError);
  });

  it('change de scène, tourne et zoome la caméra, choisit l’effet d’image', async () => {
    const { raw, calls } = fakeRaw();
    const handle = await startEngine(canvas, { load: async () => moduleWith(raw), scheduler: manualScheduler().scheduler });
    expect(handle.setScene('objets')).toBe(7);
    expect(handle.setScene('inconnue' as 'plan')).toBe(0);
    expect(calls.scenes).toEqual(['objets']);
    expect(handle.orbit(10, -5)).toBe(true);
    expect(calls.orbits[0]![0]).toBeCloseTo(-10 * ORBIT_RADIANS_PER_PIXEL);
    expect(calls.orbits[0]![1]).toBeCloseTo(-5 * ORBIT_RADIANS_PER_PIXEL);
    expect(handle.orbit(Number.NaN, 1)).toBe(false);
    expect(handle.zoom(0.9)).toBe(true);
    expect(handle.zoom(0)).toBe(false);
    expect(handle.zoom(Number.POSITIVE_INFINITY)).toBe(false);
    expect(calls.zooms).toEqual([0.9]);
    handle.setEffect('noir-et-blanc', 1.7);
    handle.setEffect('noir-et-blanc', Number.NaN);
    handle.setEffect('crayonné' as 'aucun', 0.5);
    expect(calls.effects).toEqual([
      ['noir-et-blanc', 1],
      ['noir-et-blanc', 0],
    ]);
    handle.stop();
    expect(handle.setScene('plan')).toBe(0);
    expect(handle.orbit(1, 1)).toBe(false);
  });

  it('un plantage pendant l’orbite arrête le moteur proprement', async () => {
    const onError = vi.fn();
    const { raw } = fakeRaw({
      orbit: () => {
        throw new Error('crashed: orbite');
      },
    });
    const handle = await startEngine(canvas, { load: async () => moduleWith(raw), scheduler: manualScheduler().scheduler, onError });
    expect(handle.orbit(3, 3)).toBe(false);
    expect(handle.stopped).toBe(true);
    expect(onError).toHaveBeenCalledOnce();
  });

  it('calcule le zoom de la molette et du pincement', () => {
    expect(wheelZoomFactor(0)).toBe(1);
    expect(wheelZoomFactor(100)).toBeGreaterThan(1);
    expect(wheelZoomFactor(-100)).toBeLessThan(1);
    expect(wheelZoomFactor(1e9)).toBe(wheelZoomFactor(500));
    expect(wheelZoomFactor(Number.NaN)).toBe(1);
    expect(pinchZoomFactor(100, 200)).toBe(0.5);
    expect(pinchZoomFactor(200, 100)).toBe(2);
    expect(pinchZoomFactor(100, 110)).toBeCloseTo(100 / 110);
    expect(pinchZoomFactor(0, 100)).toBe(1);
    expect(isSceneId('plan')).toBe(true);
    expect(isSceneId('autre')).toBe(false);
  });
});
