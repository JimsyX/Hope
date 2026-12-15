import { staticSource, type Release } from '@eco/core';
import { MANIFESTS } from '../manifests.ts';
import { TOOLS } from '../catalog/tools.ts';

const tool = (id: string) => TOOLS.find((t) => t.id === id)!;

/**
 * Flux de versions embarqué. Plus tard, Forge interrogera aussi un serveur de mises à jour :
 * il suffira d'ajouter une autre UpdateSource, rien d'autre ne change.
 */
export const BUILTIN_RELEASES: Release[] = [
  {
    targetId: MANIFESTS.references.id,
    version: '1.1.0',
    channel: 'stable',
    date: '2026-12-15',
    notes: 'Ajoute des banques de ressources libres (sons, textures, ressources de jeu) et un guide des licences.',
    payload: { manifest: { ...MANIFESTS.references, version: '1.1.0' }, load: () => import('./references-1.1.0.ts') },
  },
  {
    targetId: 'tool.publisher',
    version: '0.3.0',
    channel: 'stable',
    date: '2026-12-15',
    notes: 'Liste de contrôle par plateforme et archive portable du projet.',
    payload: { ...tool('tool.publisher'), description: 'Préparer, vérifier et suivre la publication ; exporter l’archive du projet.' },
  },
  {
    targetId: 'tool.data-studio',
    version: '0.3.0-beta.1',
    channel: 'beta',
    date: '2026-12-15',
    notes: 'Bêta : export JSON Schema des collections.',
    payload: { ...tool('tool.data-studio'), description: 'Définir ses données sans code, avec export JSON Schema (bêta).' },
  },
];

export const builtinReleaseSource = () => staticSource('forge.builtin', BUILTIN_RELEASES);
