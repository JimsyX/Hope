import { z } from 'zod';
import { ok, err, type Result } from '@eco/core';
import {
  BrandIdSchema,
  EcosystemAppSchema,
  ModuleIdSchema,
  ModuleKindSchema,
  PlatformSchema,
  VersionRangeSchema,
  VersionSchema,
  type Platform,
} from './common.ts';
import { PermissionRequestSchema } from './permissions.ts';

const hasNoSelfDependency = (m: { id: string; dependencies?: Record<string, string> }) =>
  !m.dependencies || !(m.id in m.dependencies);
const noSelfDependency = { message: 'un module ne peut pas dépendre de lui-même', path: ['dependencies'] };

const v1Fields = {
  id: ModuleIdSchema,
  name: z.string().min(1),
  version: VersionSchema,
  description: z.string().optional(),
  kind: ModuleKindSchema.optional(),
  parent: ModuleIdSchema.optional(),
  apps: z.array(EcosystemAppSchema).optional(),
  dependencies: z.record(ModuleIdSchema, VersionRangeSchema).optional(),
  tags: z.array(z.string()).optional(),
  icon: z.string().optional(),
};

/**
 * Manifeste v1 : exactement la forme utilisée aujourd'hui par le registre du cœur
 * (core/src/registry.ts → ModuleManifest). Sert à valider l'existant.
 */
export const ModuleManifestV1Schema = z.strictObject(v1Fields).refine(hasNoSelfDependency, noSelfDependency);
export type ModuleManifestV1 = z.infer<typeof ModuleManifestV1Schema>;

/**
 * Manifeste v2 : v1 + ce qu'il faut pour installer un module en sécurité
 * (docs/ARCHITECTURE.md §4.2). Les champs inconnus sont refusés, pour qu'aucune
 * permission ne puisse se cacher dans un champ mal orthographié.
 */
export const ModuleManifestV2Schema = z
  .strictObject({
    manifestVersion: z.literal(2),
    ...v1Fields,
    description: z.string().min(1),
    dependencies: z.record(ModuleIdSchema, VersionRangeSchema),
    /** Ce que le module demande à Forge Control. */
    permissions: z.array(PermissionRequestSchema),
    /** Configuration : schéma JSON Schema et valeurs par défaut. */
    config: z.strictObject({
      schema: z.record(z.string(), z.unknown()),
      defaults: z.unknown(),
    }),
    /** Services fournis et consommés : permet de vérifier les dépendances sans charger le code. */
    contract: z.strictObject({
      provides: z.array(z.string().min(1)),
      consumes: z.array(z.string().min(1)),
    }),
    /** Chemin de la documentation du module ('' tant qu'elle n'existe pas). */
    docs: z.string(),
    /** Suites de tests à exécuter avant installation ou mise à jour. */
    tests: z.array(z.string().min(1)),
    compatibility: z.strictObject({
      /** Plage de versions du cœur supportée. */
      core: VersionRangeSchema,
      platforms: z.array(PlatformSchema).min(1),
      /** Absent = toutes les marques. */
      brands: z.array(BrandIdSchema).min(1).optional(),
    }),
    /** « algorithme:valeur » ; obligatoire pour un module téléchargé (vérifié à l'installation). */
    signature: z
      .string()
      .regex(/^[a-z0-9-]+:[A-Za-z0-9+/=_-]+$/, 'signature attendue : « algorithme:valeur »')
      .optional(),
  })
  .refine(hasNoSelfDependency, noSelfDependency);
export type ModuleManifestV2 = z.infer<typeof ModuleManifestV2Schema>;

export interface UpgradeOptions {
  /** Plage du cœur supportée ; par défaut la version majeure actuelle. */
  core?: string;
  /**
   * Plateformes sur lesquelles le module a réellement été vérifié.
   * Par défaut : le web uniquement. On ne suppose jamais qu'un module marche ailleurs.
   */
  platforms?: Platform[];
}

/**
 * Migration v1 → v2 avec des valeurs prudentes : aucune permission accordée,
 * configuration vide, plateformes limitées à celles vérifiées.
 */
export function upgradeManifest(v1: ModuleManifestV1, opts: UpgradeOptions = {}): ModuleManifestV2 {
  const dependencies = v1.dependencies ?? {};
  return {
    manifestVersion: 2,
    ...v1,
    description: v1.description ?? v1.name,
    dependencies,
    permissions: [],
    config: { schema: { type: 'object', properties: {}, additionalProperties: false }, defaults: {} },
    contract: { provides: [], consumes: Object.keys(dependencies) },
    docs: '',
    tests: [],
    compatibility: { core: opts.core ?? '^0.1.0', platforms: opts.platforms ?? ['web'] },
  };
}

export interface ContractIssue {
  path: string;
  message: string;
}

const toIssues = (e: z.ZodError): ContractIssue[] =>
  e.issues.map((i) => ({ path: i.path.map(String).join('.') || '(racine)', message: i.message }));

/**
 * Lit un manifeste v1 ou v2 et renvoie toujours un v2 valide, ou la liste précise des problèmes.
 */
export function parseManifest(input: unknown, opts?: UpgradeOptions): Result<ModuleManifestV2, ContractIssue[]> {
  const isV2 = typeof input === 'object' && input !== null && 'manifestVersion' in input;
  if (isV2) {
    const r = ModuleManifestV2Schema.safeParse(input);
    return r.success ? ok(r.data) : err(toIssues(r.error));
  }
  const r1 = ModuleManifestV1Schema.safeParse(input);
  if (!r1.success) return err(toIssues(r1.error));
  const r2 = ModuleManifestV2Schema.safeParse(upgradeManifest(r1.data, opts));
  return r2.success ? ok(r2.data) : err(toIssues(r2.error));
}

/** JSON Schema du manifeste v2, pour les outils externes et la documentation. */
export const manifestJsonSchema = () => z.toJSONSchema(ModuleManifestV2Schema, { unrepresentable: 'any' });
