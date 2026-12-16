import type { LazyModule } from '@eco/core';
import { MANIFESTS } from '../manifests.ts';

/**
 * Modules de Forge, chargés à la demande : chaque import() devient un fichier séparé
 * au moment de l'assemblage, téléchargé seulement quand le module est activé.
 */
export const FORGE_MODULE_SOURCES: LazyModule[] = [
  { manifest: MANIFESTS.core, load: () => import('./core.ts') },
  { manifest: MANIFESTS.vision, load: () => import('./ai/vision.ts') },
  { manifest: MANIFESTS.analyse, load: () => import('./ai/analyse.ts') },
  { manifest: MANIFESTS.architecture, load: () => import('./ai/architecture.ts') },
  { manifest: MANIFESTS.aiDocs, load: () => import('./ai/documentation.ts') },
  { manifest: MANIFESTS.versions, load: () => import('./ai/versions.ts') },
  { manifest: MANIFESTS.tests, load: () => import('./ai/tests.ts') },
  { manifest: MANIFESTS.prototypes, load: () => import('./ai/prototypes.ts') },
  { manifest: MANIFESTS.references, load: () => import('./ai/references.ts') },
  { manifest: MANIFESTS.ai, load: () => import('./ai/index.ts') },
  { manifest: MANIFESTS.data, load: () => import('./data.ts') },
  { manifest: MANIFESTS.builder, load: () => import('./builder.ts') },
  { manifest: MANIFESTS.update, load: () => import('./update.ts') },
  { manifest: MANIFESTS.network, load: () => import('./network.ts') },
  { manifest: MANIFESTS.render, load: () => import('./render.ts') },
  { manifest: MANIFESTS.security, load: () => import('./security.ts') },
  { manifest: MANIFESTS.documentation, load: () => import('./documentation.ts') },
] as LazyModule[];
