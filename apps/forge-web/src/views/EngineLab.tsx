import { API_LABELS, EFFECTS, ENGINE_MESSAGES, ENTITY_COUNTS, EngineError, followPage, pinchZoomFactor, probeGraphics, QUALITY_LABELS, SCENES, startEngine, UPDATE_BUDGET_MS, webgpuSelfTest, wheelZoomFactor, type EffectId, type EngineHandle, type EnginePhoto, type EngineStats, type GraphicsSupport, type SceneId } from '@eco/engine';
import { useEffect, useRef, useState } from 'react';
import { Badge, Card } from '../components/ui.tsx';
import { engineBuilt, loadEngine } from '../engine.ts';
import { isMobileApp } from '../platform.ts';

const PHOTO = { width: 240, height: 150 };
const CHECK = { width: 160, height: 100 };

function draw(target: HTMLCanvasElement | null, shot: EnginePhoto) {
  target?.getContext('2d')?.putImageData(new ImageData(new Uint8ClampedArray(shot.data), shot.width, shot.height), 0, 0);
}
const number = new Intl.NumberFormat('fr-FR');
const mobile = isMobileApp || (typeof navigator !== 'undefined' && /Android|iPhone|iPad/i.test(navigator.userAgent));

/**
 * Laboratoire moteur (phases 14a à 14c) : le moteur graphique de Forge (Rust + wgpu, en
 * WebAssembly) dessine trois scènes d'essai : 1 à 10 000 cubes (chacun est un objet de l'ECS mis
 * à jour 60 fois par seconde), des objets 3D éclairés (caméra en orbite : glisser pour tourner,
 * molette ou pincement pour zoomer) et un plan 2D (sprites et texte). Un effet d'image, avec son
 * intensité, montre la passe d'effets où viendront les styles graphiques. On voit si l'appareil
 * utilise WebGPU ou WebGL2, la qualité choisie, les images par seconde et le temps de mise à
 * jour. C'est la base des futurs éditeurs de scène et du lecteur Boreal.
 */
export default function EngineLab() {
  const canvas = useRef<HTMLCanvasElement>(null);
  const photo = useRef<HTMLCanvasElement>(null);
  const [hasPhoto, setHasPhoto] = useState(false);
  const [support, setSupport] = useState<GraphicsSupport>();
  const [engine, setEngine] = useState<EngineHandle>();
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<EngineError>();
  const [forceWebgl2, setForceWebgl2] = useState(false);
  const [stats, setStats] = useState<EngineStats>();
  const [paused, setPaused] = useState(false);
  const [count, setCount] = useState<number>(ENTITY_COUNTS[0]);
  const [sceneId, setSceneId] = useState<SceneId>('cubes');
  const [effect, setEffect] = useState<EffectId>('aucun');
  const [intensity, setIntensity] = useState(1);
  const check = useRef<HTMLCanvasElement>(null);
  const [checking, setChecking] = useState(false);
  const [verdict, setVerdict] = useState<{ ok: boolean; text: string }>();

  useEffect(() => {
    void probeGraphics().then(setSupport);
  }, []);

  // Suivi de la page (pause quand elle est cachée, taille du canvas) et mesures deux fois par seconde.
  useEffect(() => {
    if (!engine || !canvas.current) return;
    const unfollow = followPage(engine, canvas.current);
    const timer = setInterval(() => setStats(engine.stats()), 500);
    return () => {
      unfollow();
      clearInterval(timer);
      engine.stop();
    };
  }, [engine]);

  // Caméra en orbite : un doigt (ou la souris) tourne, deux doigts pincent pour zoomer, la
  // molette zoome. Les gestes ne font rien dans les scènes sans orbite.
  useEffect(() => {
    const target = canvas.current;
    if (!engine || !target) return;
    const pointers = new Map<number, { x: number; y: number }>();
    const spread = () => {
      const [a, b] = [...pointers.values()];
      return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
    };
    const down = (e: PointerEvent) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      target.setPointerCapture?.(e.pointerId);
    };
    const move = (e: PointerEvent) => {
      const last = pointers.get(e.pointerId);
      if (!last) return;
      const before = spread();
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 1) engine.orbit(e.clientX - last.x, e.clientY - last.y);
      else if (pointers.size === 2) engine.zoom(pinchZoomFactor(before, spread()));
    };
    const up = (e: PointerEvent) => void pointers.delete(e.pointerId);
    const wheel = (e: WheelEvent) => {
      if (engine.zoom(wheelZoomFactor(e.deltaY))) e.preventDefault();
    };
    target.addEventListener('pointerdown', down);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    target.addEventListener('wheel', wheel, { passive: false });
    return () => {
      target.removeEventListener('pointerdown', down);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      target.removeEventListener('wheel', wheel);
    };
  }, [engine]);

  const start = async () => {
    if (!canvas.current || starting) return;
    setStarting(true);
    setError(undefined);
    try {
      const handle = await startEngine(canvas.current, {
        load: loadEngine,
        forceWebgl2,
        mobile,
        onError: (e) => (setError(e), setEngine(undefined)),
      });
      handle.setEntityCount(count);
      handle.setScene(sceneId);
      handle.setEffect(effect, intensity);
      setPaused(false);
      setEngine(handle);
    } catch (e) {
      setError(e instanceof EngineError ? e : new EngineError('crashed', String(e)));
    } finally {
      setStarting(false);
    }
  };

  const stop = () => {
    engine?.stop();
    setStats(engine?.stats());
    setEngine(undefined);
  };

  // Photo : le moteur redessine la scène hors écran et renvoie ses pixels.
  const takePhoto = async () => {
    if (!engine || !photo.current) return;
    try {
      draw(photo.current, await engine.capture(PHOTO.width, PHOTO.height));
      setHasPhoto(true);
    } catch (e) {
      setError(e instanceof EngineError ? e : new EngineError('crashed', String(e)));
    }
  };

  // Diagnostic WebGPU : dessin hors écran, relu puis vérifié (fond dans un coin, cube au centre).
  const verifyWebgpu = async () => {
    setChecking(true);
    setVerdict(undefined);
    try {
      const result = await webgpuSelfTest(loadEngine, CHECK.width, CHECK.height);
      draw(check.current, result);
      setVerdict(result.ok ? { ok: true, text: 'WebGPU dessine correctement sur cet appareil.' } : { ok: false, text: 'WebGPU répond, mais l’image n’est pas celle attendue : le moteur utilisera WebGL2 si besoin.' });
    } catch (e) {
      setVerdict({ ok: false, text: e instanceof Error ? e.message : String(e) });
    } finally {
      setChecking(false);
    }
  };

  const changeCount = (value: number) => {
    setCount(value);
    engine?.setEntityCount(value);
    if (engine) setStats(engine.stats());
  };

  const changeScene = (id: SceneId) => {
    setSceneId(id);
    engine?.setScene(id);
    if (engine) setStats(engine.stats());
  };

  const changeEffect = (id: EffectId, amount: number) => {
    setEffect(id);
    setIntensity(amount);
    engine?.setEffect(id, amount);
  };

  const togglePause = () => {
    if (!engine) return;
    if (paused) engine.resume();
    else engine.pause();
    setPaused(!paused);
  };

  const info = engine?.info;
  return (
    <div className="page">
      <header className="page-head">
        <div>
          <h1>Laboratoire moteur</h1>
          <p className="lead">
            Le moteur graphique de Forge, écrit en Rust et compilé pour fonctionner partout : ordinateur, téléphone et navigateur. Il dessine avec
            <strong> WebGPU</strong> quand l’appareil le permet, et avec <strong>WebGL2</strong> sinon. Cette scène d’essai est la première pierre des
            futurs jeux et applications créés avec Forge : chaque cube est un <strong>objet</strong> du jeu, mis à jour 60 fois par seconde.
          </p>
        </div>
        <Badge tone="info">prototype</Badge>
      </header>

      <div className="grid-2 engine-lab">
        <Card title="Scène d’essai" icon="🧊">
          <div className="engine-view">
            <canvas
              ref={canvas}
              className={sceneId === 'objets' ? 'engine-canvas engine-orbit' : 'engine-canvas'}
              data-engine-scene={stats?.scene ?? ''}
              aria-label="Scène 3D du moteur"
              data-engine-api={info?.api ?? ''}
              data-engine-frames={stats?.frames ?? 0}
            />
            {!engine && <div className="engine-overlay">{starting ? 'Démarrage du moteur…' : 'Moteur arrêté'}</div>}
          </div>
          <div className="row">
            {!engine ? (
              <button className="btn btn-primary" onClick={() => void start()} disabled={starting || !engineBuilt}>
                Démarrer le moteur
              </button>
            ) : (
              <>
                <button className="btn" onClick={togglePause}>{paused ? 'Reprendre' : 'Pause'}</button>
                <button className="btn" onClick={() => void takePhoto()}>📷 Photo</button>
                <button className="btn" onClick={stop}>Arrêter</button>
              </>
            )}
          </div>
          <canvas ref={photo} width={PHOTO.width} height={PHOTO.height} className="engine-photo" hidden={!hasPhoto} aria-label="Photo de la scène" />
          <div className="engine-controls">
            <label className="field">
              <span>Scène</span>
              <select value={sceneId} onChange={(e) => changeScene(e.target.value as SceneId)} data-testid="engine-scene">
                {SCENES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            </label>
            {sceneId === 'cubes' && (
              <label className="field">
                <span>Objets dans la scène</span>
                <select value={count} onChange={(e) => changeCount(Number(e.target.value))}>
                  {ENTITY_COUNTS.map((n) => (
                    <option key={n} value={n}>
                      {n === 1 ? '1 cube' : `${number.format(n)} cubes`}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>Effet d’image</span>
              <select value={effect} onChange={(e) => changeEffect(e.target.value as EffectId, intensity)} data-testid="engine-effect">
                {EFFECTS.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.label}
                  </option>
                ))}
              </select>
            </label>
            {effect !== 'aucun' && (
              <label className="field">
                <span>Intensité : {Math.round(intensity * 100)} %</span>
                <input type="range" min={0} max={1} step={0.05} value={intensity} onChange={(e) => changeEffect(effect, Number(e.target.value))} data-testid="engine-intensity" />
              </label>
            )}
          </div>
          <p className="muted">
            <small>{SCENES.find((s) => s.id === sceneId)?.hint} Les styles graphiques (animé, crayonné, comics, réaliste…) viendront dans la liste des effets.</small>
          </p>
          <label className="check">
            <input type="checkbox" checked={forceWebgl2} disabled={Boolean(engine)} onChange={(e) => setForceWebgl2(e.target.checked)} />
            <span>
              Forcer WebGL2 <small className="muted">(essai du mode de secours, celui de Linux et des anciens téléphones)</small>
            </span>
          </label>
          {!engineBuilt && (
            <div className="alert alert-warn" role="status">
              <p>{ENGINE_MESSAGES['not-built']}</p>
            </div>
          )}
          {stats?.lost && engine && (
            <div className="alert alert-warn" role="status">
              <p>La carte graphique a été perdue (veille, pilote redémarré…). Arrête puis redémarre le moteur.</p>
            </div>
          )}
          {error && (
            <div className="alert alert-danger" role="alert">
              <p>{error.message}</p>
            </div>
          )}
        </Card>

        <div className="stack">
          <Card title="Cet appareil" icon="🖥️">
            <dl className="engine-facts">
              <dt>WebGPU</dt>
              <dd>{support ? (support.webgpu ? <Badge tone="ok">disponible</Badge> : <Badge tone="neutral">absent</Badge>) : '…'}</dd>
              <dt>WebGL2</dt>
              <dd>{support ? (support.webgl2 ? <Badge tone="ok">disponible</Badge> : <Badge tone="danger">absent</Badge>) : '…'}</dd>
              <dt>Type</dt>
              <dd>{mobile ? 'Téléphone ou tablette' : 'Ordinateur'}</dd>
            </dl>
            {support && !support.webgpu && support.webgl2 && <p className="muted"><small>Le moteur utilisera WebGL2 : tout fonctionne, sauf les futures fonctions avancées (calculs sur GPU, path tracing).</small></p>}
            {support?.webgpu && engineBuilt && (
              <div className="row">
                <button className="btn btn-small" onClick={() => void verifyWebgpu()} disabled={checking}>
                  {checking ? 'Vérification…' : 'Vérifier WebGPU'}
                </button>
              </div>
            )}
            <canvas ref={check} width={CHECK.width} height={CHECK.height} className="engine-photo" hidden={!verdict?.ok && !verdict} aria-label="Image de vérification WebGPU" />
            {verdict && (
              <p className={verdict.ok ? 'status-ok' : 'status-warn'} role="status">
                {verdict.ok ? '✔ ' : '⚠ '}
                {verdict.text}
              </p>
            )}
          </Card>
          <Card title="Moteur" icon="⚙️">
            {info ? (
              <dl className="engine-facts" aria-label="État du moteur">
                <dt>Mode de dessin</dt>
                <dd data-testid="engine-api">{API_LABELS[info.api]}</dd>
                <dt>Carte graphique</dt>
                <dd>{info.adapter || 'non précisée par le navigateur'}{info.software && ' (rendu logiciel)'}</dd>
                <dt>Qualité</dt>
                <dd>{QUALITY_LABELS[info.quality]} <small className="muted">({info.quality})</small></dd>
                <dt>Anticrénelage</dt>
                <dd>{info.msaa > 1 ? `×${info.msaa}` : 'non'}</dd>
                <dt>Images par seconde</dt>
                <dd data-testid="engine-fps">{stats ? Math.round(stats.fps) : '…'}</dd>
                <dt>Objets</dt>
                <dd data-testid="engine-entities">{stats ? number.format(stats.entities) : '…'}</dd>
                <dt>Mise à jour de la scène</dt>
                <dd data-testid="engine-update" data-update-ms={stats?.updateMs ?? ''}>
                  {stats ? `${stats.updateMs.toFixed(2)} ms par image` : '…'}
                  {stats && stats.updateMs > UPDATE_BUDGET_MS && <> <Badge tone="warn">au-delà du budget ({UPDATE_BUDGET_MS} ms)</Badge></>}
                </dd>
                <dt>Pas de jeu</dt>
                <dd>{stats ? `60 par seconde (${number.format(stats.steps)} depuis le démarrage)` : '…'}</dd>
                <dt>Taille de dessin</dt>
                <dd>{stats ? `${stats.width} × ${stats.height}` : '…'}</dd>
                <dt>Version</dt>
                <dd>{info.version}</dd>
              </dl>
            ) : (
              <p className="muted">Démarre le moteur pour voir comment il utilise cet appareil.</p>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
