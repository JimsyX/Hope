import { globToRegExp, validateBlueprint } from '@eco/blueprint';
import type { BlueprintV1 } from '@eco/contracts';

export interface FileContext {
  /** Composants du Blueprint dont les chemins contiennent ce fichier. */
  components: { id: string; name: string }[];
  /** Suites de tests dont ce fichier fait partie. */
  suites: { id: string; kind: string }[];
  /** Fonctionnalités couvertes par ces suites. */
  features: { id: string; name: string; status: string }[];
}

const matches = (pattern: string, path: string) =>
  /[*?]/.test(pattern) ? globToRegExp(pattern).test(path) : pattern === path || path.startsWith(`${pattern.replace(/\/$/, '')}/`);

/** Ce que le Blueprint dit d'un fichier : à quel composant il appartient, quels tests le concernent. */
export function fileContext(blueprintText: string | undefined, path: string): FileContext {
  let bp: BlueprintV1 | undefined;
  try {
    bp = blueprintText ? validateBlueprint(JSON.parse(blueprintText)).blueprint : undefined;
  } catch {
    bp = undefined;
  }
  if (!bp) return { components: [], suites: [], features: [] };
  const components = (bp.architecture?.components ?? []).filter((c) => c.paths?.some((p) => matches(p, path))).map((c) => ({ id: c.id, name: c.name }));
  const suites = (bp.tests?.suites ?? []).filter((s) => s.paths.some((p) => matches(p, path)));
  const covered = new Set(suites.flatMap((s) => s.covers ?? []));
  return {
    components,
    suites: suites.map((s) => ({ id: s.id, kind: s.kind })),
    features: (bp.features ?? []).filter((f) => covered.has(f.id)).map((f) => ({ id: f.id, name: f.name, status: f.status })),
  };
}
