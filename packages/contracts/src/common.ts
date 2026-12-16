import { z } from 'zod';
import { isValidRange, isValidVersion } from '@eco/core';

/** Plateformes visées (voir docs/ARCHITECTURE.md §6). */
export const PLATFORMS = ['windows', 'linux', 'macos', 'web', 'android', 'ios'] as const;
export const PlatformSchema = z.enum(PLATFORMS);
export type Platform = z.infer<typeof PlatformSchema>;

/** Marques : leurs données, permissions et configurations restent isolées. */
export const BRANDS = ['forge', 'hope', 'boreal'] as const;
export const BrandIdSchema = z.enum(BRANDS);
export type BrandId = z.infer<typeof BrandIdSchema>;

/** Les six agents de l'Intelligence Hub (docs/AI_ARCHITECTURE.md §6). */
export const AGENT_ROLES = ['architect', 'developer', 'analyst', 'tester', 'optimizer', 'maintainer'] as const;
export const AgentRoleSchema = z.enum(AGENT_ROLES);
export type AgentRole = z.infer<typeof AgentRoleSchema>;

/** Applications de l'écosystème, telles que le cœur les connaît aujourd'hui. */
export const EcosystemAppSchema = z.enum(['forge', 'hope', 'boreal', 'shared']);
export const ModuleKindSchema = z.enum(['module', 'submodule', 'tool']);

/** Identifiant hiérarchique stable : « forge.ai.vision », « tool.data-studio ». */
export const ModuleIdSchema = z
  .string()
  .regex(/^[a-z][a-z0-9-]*(\.[a-z0-9-]+)*$/, 'identifiant attendu : segments en minuscules séparés par des points');

/** Version semver, validée par le moteur de versions du cœur. */
export const VersionSchema = z.string().refine(isValidVersion, 'version semver invalide');

/** Plage de versions, validée par le même moteur que le registre de modules. */
export const VersionRangeSchema = z.string().refine(isValidRange, 'plage de versions invalide');
