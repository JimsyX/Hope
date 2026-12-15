import { z } from 'zod';
import { BrandIdSchema, PlatformSchema, VersionRangeSchema, VersionSchema } from './common.ts';
import { PermissionRequestSchema } from './permissions.ts';

/**
 * Forge Blueprint v1 : la carte d'identité et le plan d'un projet (docs/BLUEPRINT_SPEC.md).
 * Lisible par un humain, par Forge et par une IA. Aucun secret : seulement des références.
 */
export const BLUEPRINT_FORMAT = '1.0.0';

const id = (prefix: string, what: string) =>
  z.string().regex(new RegExp(`^${prefix}\\.[a-z0-9][a-z0-9.-]*$`), `${what} : identifiant attendu « ${prefix}.nom » en minuscules`);

export const GoalIdSchema = id('g', 'objectif');
export const FeatureIdSchema = id('f', 'fonctionnalité');
export const LayerIdSchema = id('l', 'couche');
export const ComponentIdSchema = id('c', 'composant');
export const BlueprintModuleIdSchema = id('m', 'module');
export const SuiteIdSchema = id('t', 'suite de tests');

/** Référence de secret : « secret://marque/projet/nom ». La valeur n'est jamais dans le Blueprint. */
export const SecretRefSchema = z
  .string()
  .regex(/^secret:\/\/(forge|hope|boreal)\/[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/, 'référence attendue : secret://marque/projet/nom');

const Text = z.string().min(1);

export const BlueprintIdentitySchema = z.strictObject({
  id: Text,
  slug: z.string().regex(/^[a-z0-9][a-z0-9-]*$/, 'slug : minuscules, chiffres et tirets'),
  name: Text,
  brand: BrandIdSchema,
  /** Ouvert : app, game, module, ai-system, engine, automation… */
  kind: z.string().regex(/^[a-z][a-z0-9-]*$/),
  description: z.string().optional(),
  license: z.string().optional(),
  owners: z.array(Text).optional(),
});

export const GoalSchema = z.strictObject({ id: GoalIdSchema, text: Text, metric: z.string().optional() });

export const FEATURE_STATUSES = ['idea', 'planned', 'in-progress', 'done', 'deprecated'] as const;
export const FeatureSchema = z.strictObject({
  id: FeatureIdSchema,
  name: Text,
  status: z.enum(FEATURE_STATUSES),
  goals: z.array(GoalIdSchema).optional(),
  modules: z.array(BlueprintModuleIdSchema).optional(),
  description: z.string().optional(),
});

export const ComponentSchema = z.strictObject({
  id: ComponentIdSchema,
  name: Text,
  /** Chemins ou motifs (glob) du code qui réalise ce composant. Relie le plan au code. */
  paths: z.array(Text).optional(),
  description: z.string().optional(),
});

export const ArchitectureSchema = z.strictObject({
  style: Text,
  layers: z.array(z.strictObject({ id: LayerIdSchema, name: Text, components: z.array(ComponentIdSchema) })),
  components: z.array(ComponentSchema),
});

export const BlueprintModuleSchema = z.strictObject({
  id: BlueprintModuleIdSchema,
  /** Module ou outil Forge référencé (ex. « forge.render », « tool.publisher »). */
  ref: Text,
  version: VersionRangeSchema,
  config: z.record(z.string(), z.unknown()).optional(),
});

export const DEPENDENCY_KINDS = ['npm', 'cargo', 'model', 'service', 'asset'] as const;
export const DependencySchema = z.strictObject({
  name: Text,
  kind: z.enum(DEPENDENCY_KINDS),
  version: z.string().min(1),
  purpose: Text,
  license: z.string().optional(),
  /** Manifeste où la dépendance est déclarée (défaut : package.json ou Cargo.toml à la racine). */
  manifest: z.string().optional(),
});

export const RELATION_KINDS = ['uses', 'depends-on', 'emits', 'listens', 'implements', 'extends'] as const;
export const RelationSchema = z.strictObject({ from: Text, to: Text, kind: z.enum(RELATION_KINDS) });

export const ConfigurationsSchema = z.strictObject({
  default: z.record(z.string(), z.unknown()),
  profiles: z.record(z.string(), z.record(z.string(), z.unknown())).optional(),
  secrets: z.array(z.strictObject({ ref: SecretRefSchema, purpose: Text })).optional(),
});

export const TestsSchema = z.strictObject({
  strategy: Text,
  suites: z.array(
    z.strictObject({
      id: SuiteIdSchema,
      kind: z.enum(['unit', 'integration', 'e2e', 'compat', 'manual']),
      paths: z.array(Text),
      covers: z.array(FeatureIdSchema).optional(),
    }),
  ),
});

export const ProvenanceSchema = z.strictObject({
  createdBy: Text,
  updatedBy: Text,
  updatedAt: Text,
});

const shape = {
  /** Chemin du JSON Schema, pour l'autocomplétion dans les éditeurs. */
  $schema: z.string().optional(),
  $blueprint: VersionSchema,
  identity: BlueprintIdentitySchema,
  version: VersionSchema,
  goals: z.array(GoalSchema).min(1, 'au moins un objectif'),
  features: z.array(FeatureSchema).optional(),
  architecture: ArchitectureSchema.optional(),
  modules: z.array(BlueprintModuleSchema).optional(),
  dependencies: z.array(DependencySchema).optional(),
  technologies: z.array(Text).optional(),
  relations: z.array(RelationSchema).optional(),
  platforms: z.array(PlatformSchema).optional(),
  configurations: ConfigurationsSchema.optional(),
  permissions: z.array(PermissionRequestSchema).optional(),
  tests: TestsSchema.optional(),
  history: z.strictObject({ vcs: Text, changelog: z.string().optional() }).optional(),
  provenance: ProvenanceSchema,
};
const KNOWN = new Set(Object.keys(shape));

/** Blueprint v1. Les champs inconnus sont refusés, sauf les extensions « x-… ». */
export const BlueprintV1Schema = z
  .object(shape)
  .catchall(z.unknown())
  .superRefine((value, ctx) => {
    for (const key of Object.keys(value)) {
      if (!KNOWN.has(key) && !key.startsWith('x-')) {
        ctx.addIssue({ code: 'custom', path: [key], message: `champ inconnu « ${key} » (les extensions commencent par « x- »)` });
      }
    }
  });
export type BlueprintV1 = z.infer<typeof BlueprintV1Schema>;

/** JSON Schema du Blueprint v1, pour les éditeurs et les outils externes. */
export const blueprintJsonSchema = () => z.toJSONSchema(BlueprintV1Schema, { unrepresentable: 'any', io: 'input' });
