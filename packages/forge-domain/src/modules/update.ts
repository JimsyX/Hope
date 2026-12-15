import type { AvailableUpdate, HistoryEntry, ModuleDefinition, UpdateChannel, UpdateManager, UpdateTarget, UpdateTargetKind } from '@eco/core';
import { MANIFESTS } from '../manifests.ts';

export interface ForgeUpdateAPI {
  list(kind?: UpdateTargetKind): UpdateTarget[];
  check(ids?: string[]): Promise<AvailableUpdate[]>;
  apply(id: string, version?: string): Promise<UpdateTarget>;
  /** Applique toutes les mises à jour disponibles sans rupture (pas de version majeure). */
  applySafe(): Promise<{ applied: UpdateTarget[]; skipped: AvailableUpdate[] }>;
  rollback(id: string): Promise<UpdateTarget>;
  history(id: string): readonly HistoryEntry[];
  setChannel(id: string, channel: UpdateChannel): Promise<void>;
  pin(id: string, pinned: boolean): Promise<void>;
}

/** Interface de Forge sur le gestionnaire de mises à jour du cerveau. */
const definition: ModuleDefinition<ForgeUpdateAPI> = {
  manifest: MANIFESTS.update,
  setup(ctx) {
    const updates = ctx.service<UpdateManager>('updates');
    return {
      list: (kind) => updates.list(kind),
      check: (ids) => updates.check(ids),
      apply: (id, version) => updates.apply(id, version),
      async applySafe() {
        const skipped: AvailableUpdate[] = [];
        const safe: AvailableUpdate[] = [];
        for (const u of await updates.check()) (u.breaking || u.target.kind === 'project' ? skipped : safe).push(u);
        // Une seule demande d'approbation pour l'ensemble des mises à jour sans rupture.
        const { applied, failed } = await updates.applyMany(safe.map((u) => ({ id: u.target.id, version: u.release.version })));
        for (const f of failed) {
          ctx.logger.warn(`mise à jour de ${f.id} impossible : ${f.error}`);
          const u = safe.find((s) => s.target.id === f.id);
          if (u) skipped.push(u);
        }
        return { applied, skipped };
      },
      rollback: (id) => updates.rollback(id),
      history: (id) => updates.history(id),
      setChannel: (id, channel) => updates.setChannel(id, channel),
      pin: (id, pinned) => updates.pin(id, pinned),
    };
  },
};

export default definition;
