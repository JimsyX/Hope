import { MANIFESTS } from '../manifests.ts';
import { createReferencesModule, type Reference } from '../modules/ai/references.ts';

/** Forge AI · Références 1.1.0 : ajoute des banques de ressources libres. */
export const RESOURCES: Reference[] = [
  { id: 'ref.cc', name: 'Licences Creative Commons', kind: 'guide', url: 'https://creativecommons.org/licenses/', tags: ['all', 'goal:community', 'goal:commercial'], description: 'Comprendre les licences des ressources réutilisées.' },
  { id: 'ref.freesound', name: 'Freesound — sons libres', kind: 'ressources', url: 'https://freesound.org', tags: ['audio', 'type:game', 'type:video', 'type:podcast'] },
  { id: 'ref.opengameart', name: 'OpenGameArt — ressources de jeu', kind: 'ressources', url: 'https://opengameart.org', tags: ['type:game', '2d', '3d'] },
  { id: 'ref.polyhaven', name: 'Poly Haven — textures et modèles libres', kind: 'ressources', url: 'https://polyhaven.com', tags: ['3d', 'render'] },
];

export default createReferencesModule({ ...MANIFESTS.references, version: '1.1.0' }, RESOURCES);
