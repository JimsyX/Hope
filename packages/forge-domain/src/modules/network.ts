import type { ModuleDefinition } from '@eco/core';
import { hasTag } from '../blueprint.ts';
import { MANIFESTS } from '../manifests.ts';
import { FORGE_MODULES as M, type Blueprint, type PublishTarget } from '../types.ts';
import type { VirtualFile } from './builder.ts';
import type { ForgeCoreAPI } from './core.ts';

export interface PublishStep {
  target: PublishTarget;
  steps: string[];
  /** Un connecteur est branché : la publication peut être automatique. */
  automated: boolean;
}

export interface Connectivity {
  mode: 'hors ligne' | 'en ligne' | 'temps réel';
  services: string[];
  hosting: string;
}

/** Connecteur de publication vers une plateforme (hébergeur, store…). */
export interface Publisher {
  targetId: string;
  label: string;
  publish(files: VirtualFile[], meta: { name: string; version: string }): Promise<{ url?: string; message: string }>;
}

export interface ForgeNetworkAPI {
  targets(): PublishTarget[];
  publishPlan(bp: Blueprint): PublishStep[];
  connectivity(bp: Blueprint): Connectivity;
  registerPublisher(publisher: Publisher): void;
  publish(targetId: string, files: VirtualFile[], meta: { name: string; version: string }): Promise<{ url?: string; message: string }>;
  /** Archive portable du projet (JSON) : toujours disponible, sans service externe. */
  bundle(files: VirtualFile[]): string;
}

const definition: ModuleDefinition<ForgeNetworkAPI> = {
  manifest: MANIFESTS.network,
  setup(ctx) {
    const core = ctx.use<ForgeCoreAPI>(M.core);
    const publishers = new Map<string, Publisher>();

    return {
      targets: () => core.catalogs.publishTargets.all(),
      publishPlan(bp) {
        return bp.publishTargets.map(({ item }) => ({
          target: item,
          automated: publishers.has(item.id),
          steps: [
            'Audit Forge Security sans alerte critique',
            ...item.requirements.map((r) => `Préparer : ${r}`),
            'Rendu et export final (Forge Render)',
            publishers.has(item.id) ? `Publication automatique via ${publishers.get(item.id)?.label}` : 'Publication guidée pas à pas',
          ],
        }));
      },
      connectivity(bp) {
        const t = (tag: string) => hasTag(bp, tag);
        const services = [
          t('auth') && 'Authentification',
          t('payments') && 'Paiements',
          t('notifications') && 'Notifications',
          t('storage-cloud') && 'Base de données synchronisée',
          t('realtime-net') && 'Serveur temps réel',
          t('media-upload') && 'Stockage de fichiers',
        ].filter((s): s is string => !!s);
        const mode = t('realtime-net') ? 'temps réel' : services.length ? 'en ligne' : 'hors ligne';
        const hosting =
          mode === 'hors ligne'
            ? 'Hébergement statique (aucun serveur à gérer)'
            : t('scale')
              ? 'Serveurs dimensionnés pour le grand public'
              : 'Petit serveur ou service managé';
        return { mode, services, hosting };
      },
      registerPublisher(p) {
        publishers.set(p.targetId, p);
      },
      async publish(targetId, files, meta) {
        const p = publishers.get(targetId);
        if (!p) throw new Error(`Aucun connecteur de publication pour « ${targetId} » : suivez la publication guidée.`);
        return p.publish(files, meta);
      },
      bundle: (files) => JSON.stringify({ $forgeBundle: 1, files }, null, 2),
    };
  },
};

export default definition;
