import { Catalog, type CatalogEntry, type ModuleDefinition, type ModuleManifest } from '@eco/core';
import { MANIFESTS } from '../../manifests.ts';
import { FORGE_MODULES, type Blueprint } from '../../types.ts';
import type { ForgeCoreAPI } from '../core.ts';

export interface Reference extends CatalogEntry {
  url: string;
  kind: 'officiel' | 'guide' | 'norme' | 'ressources';
}

export interface ReferencesAPI {
  forBlueprint(bp: Blueprint): Reference[];
  search(text: string): Reference[];
  all(): Reference[];
}

/** Guides et normes reconnus, rattachés à des étiquettes du questionnaire. */
export const BASE_REFERENCES: Reference[] = [
  { id: 'ref.mdn', name: 'MDN Web Docs', kind: 'guide', url: 'https://developer.mozilla.org/fr/', tags: ['web', 'app', 'all'], description: 'La référence des technologies du web.' },
  { id: 'ref.webdev', name: 'web.dev — performance et PWA', kind: 'guide', url: 'https://web.dev', tags: ['web', 'app', 'offline'] },
  { id: 'ref.wcag', name: 'WCAG — accessibilité', kind: 'norme', url: 'https://www.w3.org/WAI/standards-guidelines/wcag/', tags: ['app', 'web', 'interactive'] },
  { id: 'ref.semver', name: 'Versionnement sémantique', kind: 'norme', url: 'https://semver.org/lang/fr/', tags: ['all'] },
  { id: 'ref.rgpd', name: 'CNIL — comprendre le RGPD', kind: 'guide', url: 'https://www.cnil.fr/fr/rgpd-de-quoi-parle-t-on', tags: ['personal-data', 'auth'] },
  { id: 'ref.r128', name: 'EBU R 128 — volume sonore', kind: 'norme', url: 'https://tech.ebu.ch/publications/r128', tags: ['audio'] },
  { id: 'ref.apple-hig', name: 'Apple Human Interface Guidelines', kind: 'guide', url: 'https://developer.apple.com/design/human-interface-guidelines', tags: ['platform:ios', 'type:app-mobile'] },
  { id: 'ref.android-quality', name: 'Android — qualité des applications', kind: 'guide', url: 'https://developer.android.com/quality', tags: ['platform:android', 'type:app-mobile'] },
  { id: 'ref.khronos', name: 'Khronos — standards graphiques', kind: 'norme', url: 'https://www.khronos.org', tags: ['3d', 'render'] },
];

/** Fabrique du module : une mise à jour peut livrer de nouvelles références sans toucher au reste. */
export function createReferencesModule(manifest: ModuleManifest, extra: Reference[] = []): ModuleDefinition<ReferencesAPI> {
  return {
    manifest,
    setup(ctx) {
      const core = ctx.use<ForgeCoreAPI>(FORGE_MODULES.core);
      const fromTech: Reference[] = core.catalogs.technologies.all().map((t) => ({
        id: `ref.tech.${t.id}`,
        name: `${t.name} — documentation officielle`,
        kind: 'officiel',
        url: t.url,
        tags: [`tech:${t.id}`, ...t.tags],
        description: t.description,
      }));
      const catalog = new Catalog<Reference>([...BASE_REFERENCES, ...extra, ...fromTech]);
      return {
        forBlueprint(bp) {
          const tags = ['all', ...bp.tags, ...bp.technologies.map((t) => `tech:${t.item.id}`)];
          const official = catalog.withAny(bp.technologies.map((t) => `tech:${t.item.id}`));
          const others = catalog.withAny(tags).filter((r) => r.kind !== 'officiel');
          return [...others, ...official];
        },
        search: (text) => catalog.search(text),
        all: () => catalog.all(),
      };
    },
  };
}

export default createReferencesModule(MANIFESTS.references);
