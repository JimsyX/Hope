import { z } from 'zod';
import { BrandIdSchema } from './common.ts';
import { SensitivitySchema } from './ai.ts';

/**
 * Contrats de Forge Sync (docs/ARCHITECTURE.md §4.6). Un « paquet de synchronisation » passe
 * d'un appareil à l'autre (fichier) : à la réception, c'est une donnée **extérieure**, validée
 * ici avant tout usage, puis élément par élément (empreinte, contenu, secrets).
 */

export const SYNC_FORMAT = 'forge-sync';
export const SYNC_FORMAT_VERSION = 1;

/** Ce qui se synchronise aujourd'hui. Les réglages de Control, de l'IA et les journaux, jamais. */
export const SYNC_ITEM_KINDS = ['project', 'history', 'draft'] as const;
export const SyncItemKindSchema = z.enum(SYNC_ITEM_KINDS);
export type SyncItemKind = z.infer<typeof SyncItemKindSchema>;

export const DeviceIdSchema = z.string().regex(/^dev_[a-z0-9]{6,40}$/, 'identifiant d’appareil invalide');
export const DeviceSchema = z.strictObject({ id: DeviceIdSchema, name: z.string().trim().min(1).max(60) });
export type Device = z.infer<typeof DeviceSchema>;

/** Horloge de version : un compteur par appareil (« vecteur de versions »). */
export const VersionClockSchema = z.record(DeviceIdSchema, z.number().int().positive().max(Number.MAX_SAFE_INTEGER));
export type VersionClock = z.infer<typeof VersionClockSchema>;

export const SyncItemIdSchema = z.string().regex(/^(project|history|draft):[A-Za-z0-9_-]{1,80}$/, 'identifiant d’élément invalide');
const Hash = z.string().regex(/^[0-9a-f]{64}$/, 'empreinte SHA-256 attendue');

export const SyncItemSchema = z.strictObject({
  id: SyncItemIdSchema,
  kind: SyncItemKindSchema,
  label: z.string().max(200),
  hash: Hash,
  clock: VersionClockSchema,
  sensitivity: SensitivitySchema.exclude(['secret']),
  content: z.unknown(),
});
export type SyncItem = z.infer<typeof SyncItemSchema>;

/** Paquet en clair. */
export const SyncPackageSchema = z.strictObject({
  format: z.literal(SYNC_FORMAT),
  version: z.literal(SYNC_FORMAT_VERSION),
  brand: BrandIdSchema,
  device: DeviceSchema,
  createdAt: z.iso.datetime(),
  items: z.array(SyncItemSchema).max(5_000),
  /** Ce qui n'a pas été mis dans le paquet, et pourquoi (jamais le contenu). */
  excluded: z.array(z.strictObject({ id: z.string().max(100), label: z.string().max(200), reason: z.string().max(300) })).max(5_000),
});
export type SyncPackage = z.infer<typeof SyncPackageSchema>;

/** Paquet chiffré par mot de passe : AES-256-GCM, clé dérivée par PBKDF2-SHA-256. */
export const EncryptedSyncPackageSchema = z.strictObject({
  format: z.literal(SYNC_FORMAT),
  version: z.literal(SYNC_FORMAT_VERSION),
  encrypted: z.literal(true),
  kdf: z.strictObject({ name: z.literal('PBKDF2'), hash: z.literal('SHA-256'), iterations: z.number().int().min(100_000).max(10_000_000), salt: z.base64() }),
  cipher: z.strictObject({ name: z.literal('AES-GCM'), iv: z.base64() }),
  data: z.base64(),
});
export type EncryptedSyncPackage = z.infer<typeof EncryptedSyncPackageSchema>;
