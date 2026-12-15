import { invoke } from '@tauri-apps/api/core';
import { GateRefusedError, type Gate, type GateRequest, type StorageAdapter } from '@eco/core';
import type { Actor, AuditEntry, Decision, PermissionKind } from '@eco/contracts';

/** Entrée du journal tenu par le backend (il ajoute quelques événements : secrets, exports). */
export type DesktopAuditEntry = Omit<AuditEntry, 'type'> & { type: string };

/**
 * Pont vers le backend Rust de Forge pour ordinateur (fichier chargé seulement sur desktop).
 * Chaque appel passe par une commande Tauri explicitement autorisée (capabilities/main.json).
 */

interface BackendError {
  code: 'denied' | 'rejected' | 'expired' | 'invalid' | 'internal';
  message: string;
}
const isBackendError = (e: unknown): e is BackendError =>
  typeof e === 'object' && e !== null && 'code' in e && 'message' in e;
const errorText = (e: unknown) => (isBackendError(e) ? e.message : e instanceof Error ? e.message : String(e));

async function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(command, args);
  } catch (e) {
    throw new Error(errorText(e));
  }
}

export const tauriStorage: StorageAdapter = {
  get: (key) => call<string | null>('storage_get', { key }),
  set: (key, value) => call<void>('storage_set', { key, value }),
  delete: (key) => call<void>('storage_delete', { key }),
  keys: (prefix = '') => call<string[]>('storage_keys', { prefix }),
};

const IMPORTED = '__desktop:navigateur-importe';
let importing: Promise<void> | null = null;
/**
 * Une seule fois : reprend les données que l'interface avait rangées dans le navigateur
 * intégré (versions précédentes). Rien n'est écrasé : une clé déjà en base est conservée.
 */
export function importBrowserData(): Promise<void> {
  return (importing ??= (async () => {
    if (await tauriStorage.get(IMPORTED)) return;
    const ls = globalThis.localStorage;
    let copied = 0;
    for (let i = 0; ls && i < ls.length; i++) {
      const key = ls.key(i);
      if (!key?.startsWith('eco:')) continue;
      const value = ls.getItem(key);
      if (value === null || (await tauriStorage.get(key)) !== null) continue;
      await tauriStorage.set(key, value);
      copied++;
    }
    await tauriStorage.set(IMPORTED, JSON.stringify({ at: new Date().toISOString(), copied }));
  })());
}

const LOCAL_USER: Actor = { kind: 'human', userId: 'local' };

/** Porte d'autorisation : c'est le backend qui décide, et qui demande dans une fenêtre du système. */
export function desktopGate(actor: Actor = LOCAL_USER): Gate {
  return {
    async authorize(request: GateRequest) {
      try {
        await invoke('control_authorize', { actor, request });
      } catch (e) {
        if (isBackendError(e) && (e.code === 'denied' || e.code === 'rejected' || e.code === 'expired')) {
          throw new GateRefusedError(e.message, request, e.code);
        }
        throw new Error(errorText(e));
      }
    },
  };
}

export interface PolicyLine {
  kind: PermissionKind;
  decision: Decision;
  locked: boolean;
}
export const controlPolicy = () => call<PolicyLine[]>('control_policy');
export const setControlRule = (kind: PermissionKind, decision: Decision) => call<void>('control_set_rule', { kind, decision });
export const controlAudit = (limit = 200) =>
  call<{ entries: DesktopAuditEntry[]; integrity: { ok: boolean; count: number; brokenAt?: number; problem?: string } }>('control_audit', { limit });

/** Le secret part dans le trousseau du système ; il ne revient jamais dans l'interface. */
export const saveSecret = (reference: string, value: string, actor: Actor = LOCAL_USER) => call<void>('secret_set', { actor, reference, value });
export const hasSecret = (reference: string) => call<boolean>('secret_exists', { reference });
export const deleteSecret = (reference: string, actor: Actor = LOCAL_USER) => call<void>('secret_delete', { actor, reference });

/** « Enregistrer sous » du système. Renvoie le nom du fichier écrit, ou null si annulé. */
export const exportFile = (name: string, contents: string) => call<string | null>('export_file', { name, contents });

/** Signale au backend que l'interface a démarré (sert au test de fumée du desktop). */
export async function reportReady(report: Record<string, unknown>): Promise<void> {
  await call<void>('app_ready', { report: { ...report, storage: 'desktop' } });
}
