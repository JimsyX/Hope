import { EngineError, type EngineModule } from '@eco/engine';

/**
 * Chargement du moteur graphique (phase 14a). Le module WebAssembly est produit par
 * « pnpm engine:build » dans packages/engine/pkg/ ; s'il est absent (clone sans Rust),
 * Forge démarre quand même et le Laboratoire moteur explique comment le compiler.
 * Le fichier .wasm n'est téléchargé qu'à l'ouverture du Laboratoire (chargement à la demande).
 */
interface WasmBindgenModule extends EngineModule {
  default: () => Promise<unknown>;
}

const found = import.meta.glob<WasmBindgenModule>('../../../packages/engine/pkg/engine_web.js');
export const engineBuilt = Object.keys(found).length > 0;

let ready: Promise<EngineModule> | undefined;

export function loadEngine(): Promise<EngineModule> {
  const importer = Object.values(found)[0];
  if (!importer) return Promise.reject(new EngineError('not-built'));
  ready ??= importer().then(async (m) => {
    await m.default();
    return m;
  });
  ready.catch(() => (ready = undefined));
  return ready;
}
