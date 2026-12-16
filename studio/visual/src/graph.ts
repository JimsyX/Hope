import { RELATION_KINDS, type BlueprintV1 } from '@eco/contracts';

export type RelationKind = (typeof RELATION_KINDS)[number];
export { RELATION_KINDS };

/** Ce que représente un nœud, d'après le préfixe de son identifiant. */
export type NodeKind = 'component' | 'module' | 'feature' | 'goal' | 'layer' | 'suite' | 'unknown';

export interface GraphNode {
  id: string;
  kind: NodeKind;
  label: string;
  /** Couche du composant (la première, s'il en a plusieurs) ; null : sans couche. */
  layer: string | null;
  /** Chemins du code (composants) ou référence (modules). */
  paths?: string[];
  ref?: string;
  description?: string;
  /** Vrai si l'élément est cité par une relation sans être déclaré dans le Blueprint. */
  missing?: boolean;
}

export interface GraphEdge {
  /** Stable : « de→vers:type ». */
  id: string;
  from: string;
  to: string;
  kind: RelationKind;
}

export interface GraphLayer {
  id: string;
  name: string;
  components: string[];
}

export interface Graph {
  layers: GraphLayer[];
  nodes: GraphNode[];
  edges: GraphEdge[];
}

export const RELATION_LABELS: Record<RelationKind, string> = {
  uses: 'utilise',
  'depends-on': 'dépend de',
  emits: 'émet vers',
  listens: 'écoute',
  implements: 'implémente',
  extends: 'étend',
};

const KINDS: Record<string, NodeKind> = { c: 'component', m: 'module', f: 'feature', g: 'goal', l: 'layer', t: 'suite' };
export const kindOf = (id: string): NodeKind => KINDS[id.split('.')[0] ?? ''] ?? 'unknown';

export const edgeId = (r: { from: string; to: string; kind: string }) => `${r.from}→${r.to}:${r.kind}`;

/**
 * Le graphe est une **vue** du Blueprint : il ne contient rien d'autre. Composants (rangés par
 * couche), modules, et tout élément cité par une relation (fonctionnalité, objectif…).
 */
export function blueprintToGraph(bp: BlueprintV1): Graph {
  const layers = (bp.architecture?.layers ?? []).map((l) => ({ id: l.id, name: l.name, components: [...l.components] }));
  const layerOf = new Map<string, string>();
  for (const l of layers) for (const c of l.components) if (!layerOf.has(c)) layerOf.set(c, l.id);

  const nodes = new Map<string, GraphNode>();
  for (const c of bp.architecture?.components ?? []) {
    nodes.set(c.id, {
      id: c.id,
      kind: 'component',
      label: c.name,
      layer: layerOf.get(c.id) ?? null,
      ...(c.paths && { paths: [...c.paths] }),
      ...(c.description && { description: c.description }),
    });
  }
  for (const m of bp.modules ?? []) if (!nodes.has(m.id)) nodes.set(m.id, { id: m.id, kind: 'module', label: m.ref, layer: null, ref: `${m.ref} ${m.version}` });

  const named = new Map<string, string>();
  for (const g of bp.goals) named.set(g.id, g.text);
  for (const f of bp.features ?? []) named.set(f.id, f.name);
  for (const l of layers) named.set(l.id, l.name);
  for (const s of bp.tests?.suites ?? []) named.set(s.id, `${s.id} (${s.kind})`);

  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  for (const r of bp.relations ?? []) {
    for (const end of [r.from, r.to]) {
      if (nodes.has(end)) continue;
      const label = named.get(end);
      nodes.set(end, { id: end, kind: kindOf(end), label: label ?? end, layer: null, ...(label === undefined && { missing: true }) });
    }
    const id = edgeId(r);
    if (seen.has(id)) continue;
    seen.add(id);
    edges.push({ id, from: r.from, to: r.to, kind: r.kind });
  }
  return { layers, nodes: [...nodes.values()], edges };
}

/** Lecture tolérante du Blueprint d'un brouillon (le texte peut être en cours d'édition). */
export function parseBlueprintText(text: string | undefined): { value?: unknown; error?: string } {
  if (text === undefined) return { error: 'Le brouillon ne contient pas de Blueprint.' };
  try {
    return { value: JSON.parse(text) as unknown };
  } catch (e) {
    return { error: `Le Blueprint n'est pas un JSON lisible : ${(e as Error).message}` };
  }
}

/** Même mise en forme que Forge partout ailleurs. */
export const blueprintText = (bp: BlueprintV1): string => `${JSON.stringify(bp, null, 2)}\n`;

/**
 * Vue allégée : un projet issu du questionnaire compte souvent une vingtaine de modules Forge.
 * Par défaut, seuls ceux reliés à un composant sont dessinés (les autres restent dans le
 * Blueprint, et on peut toujours les afficher). Les relations vers un nœud masqué sont masquées.
 */
export function focusGraph(graph: Graph, options: { modules: 'linked' | 'all' }): Graph & { hidden: number } {
  if (options.modules === 'all') return { ...graph, hidden: 0 };
  const components = new Set(graph.nodes.filter((n) => n.kind === 'component').map((n) => n.id));
  const linked = new Set<string>();
  for (const e of graph.edges) {
    if (components.has(e.from)) linked.add(e.to);
    if (components.has(e.to)) linked.add(e.from);
  }
  const nodes = graph.nodes.filter((n) => n.kind !== 'module' || linked.has(n.id));
  const kept = new Set(nodes.map((n) => n.id));
  return { layers: graph.layers, nodes, edges: graph.edges.filter((e) => kept.has(e.from) && kept.has(e.to)), hidden: graph.nodes.length - nodes.length };
}
