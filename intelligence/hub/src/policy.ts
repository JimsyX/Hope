import {
  AIPolicyPatchSchema,
  AIPolicySchema,
  DEFAULT_AI_POLICY,
  SENSITIVITIES,
  type AIPolicy,
  type AIPolicyPatch,
} from '@eco/contracts';
import { VersionedStore, type Gate, type StorageAdapter } from '@eco/core';

interface Stored {
  brand: AIPolicy;
  projects: Record<string, AIPolicyPatch>;
}

/**
 * Politique d'IA : une par marque, surchargeable par projet.
 * Élargir l'accès aux IA distantes (mode, sensibilités permises) est une autorisation
 * générale : elle passe par Forge Control (« ai.cloud.sensitive », toujours demandée).
 */
export class PolicyStore {
  private data: Stored = { brand: DEFAULT_AI_POLICY, projects: {} };
  private readonly store: VersionedStore<Stored>;
  private readonly listeners = new Set<() => void>();

  private constructor(
    storage: StorageAdapter,
    private readonly gate: Gate,
  ) {
    this.store = new VersionedStore<Stored>(storage, 'ai.policy', { version: 1, defaults: () => ({ brand: DEFAULT_AI_POLICY, projects: {} }) });
  }

  static async open(storage: StorageAdapter, gate: Gate): Promise<PolicyStore> {
    const p = new PolicyStore(storage, gate);
    const raw = await p.store.load();
    // Une politique illisible ou trafiquée est remplacée par la politique par défaut (la plus prudente).
    const brand = AIPolicySchema.safeParse(raw.brand);
    const projects: Record<string, AIPolicyPatch> = {};
    for (const [id, patch] of Object.entries(raw.projects ?? {})) {
      const parsed = AIPolicyPatchSchema.safeParse(patch);
      if (parsed.success) projects[id] = parsed.data;
    }
    p.data = { brand: brand.success ? brand.data : DEFAULT_AI_POLICY, projects };
    if (!brand.success || Object.keys(projects).length !== Object.keys(raw.projects ?? {}).length) await p.store.set(p.data);
    return p;
  }

  /** Politique en vigueur pour un projet (ou pour la marque). */
  get(projectId?: string): AIPolicy {
    const patch = projectId ? this.data.projects[projectId] : undefined;
    return patch ? AIPolicySchema.parse({ ...this.data.brand, ...patch }) : this.data.brand;
  }

  /** Réglage propre au projet (sans la politique de la marque). */
  projectPatch(projectId: string): AIPolicyPatch {
    return this.data.projects[projectId] ?? {};
  }

  async set(patch: AIPolicyPatch, projectId?: string): Promise<AIPolicy> {
    const parsed = AIPolicyPatchSchema.parse(patch);
    const before = this.get(projectId);
    const after = AIPolicySchema.parse({ ...before, ...parsed });
    const widened = widening(before, after);
    if (widened) {
      await this.gate.authorize({
        kind: 'ai.cloud.sensitive',
        target: projectId ?? 'ia:politique',
        reason: `Élargir l’accès aux IA distantes : ${widened}`,
        details: { avant: describe(before), après: describe(after) },
      });
    }
    this.data = await this.store.update((s) =>
      projectId
        ? { ...s, projects: { ...s.projects, [projectId]: { ...s.projects[projectId], ...parsed } } }
        : { ...s, brand: AIPolicySchema.parse({ ...s.brand, ...parsed }) },
    );
    this.listeners.forEach((l) => l());
    return this.get(projectId);
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}

/** Décrit ce qui s'élargit vers le distant, ou null si rien ne s'élargit. */
export function widening(before: AIPolicy, after: AIPolicy): string | null {
  const changes: string[] = [];
  if (before.mode === 'local-only' && after.mode !== 'local-only') changes.push(`mode « ${after.mode} »`);
  const added = after.allowCloudFor.filter((s) => !before.allowCloudFor.includes(s));
  // Ajouter « public » ou « internal » reste dans la politique par défaut ; au-delà, c'est une autorisation générale.
  const sensitive = added.filter((s) => SENSITIVITIES.indexOf(s) >= SENSITIVITIES.indexOf('confidential'));
  if (sensitive.length) changes.push(`envoi de données ${sensitive.join(', ')} sans demande`);
  // Baisser la sensibilité déclarée d'un projet confidentiel le rend envoyable vers le distant.
  const rank = (s: AIPolicy['dataSensitivity']) => SENSITIVITIES.indexOf(s ?? 'internal');
  if (rank(after.dataSensitivity) < rank(before.dataSensitivity) && rank(before.dataSensitivity) >= rank('confidential')) {
    changes.push(`données du projet déclarées « ${after.dataSensitivity ?? 'internal'} »`);
  }
  return changes.length ? changes.join(', ') : null;
}

const describe = (p: AIPolicy) => `mode ${p.mode}, distant permis pour : ${p.allowCloudFor.join(', ') || 'rien'}${p.allowPreview ? ', préversions permises' : ''}`;
