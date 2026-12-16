import type { Graph, GraphNode } from './graph.ts';

/** Une bande horizontale du dessin : une couche, ou un regroupement de Forge. */
export interface Lane {
  /** Identifiant de la couche, ou « :sans-couche », « :modules », « :autres ». */
  id: string;
  title: string;
  /** Vrai si l'on peut y déposer un composant (couches et « sans couche »). */
  droppable: boolean;
  x: number;
  y: number;
  width: number;
  height: number;
  nodes: string[];
}

export interface Layout {
  lanes: Lane[];
  positions: Record<string, { x: number; y: number }>;
  width: number;
  height: number;
}

export const NO_LAYER = ':sans-couche';
export const MODULES = ':modules';
export const OTHERS = ':autres';

export const LAYOUT = { nodeWidth: 200, nodeHeight: 64, gapX: 32, gapY: 24, perLine: 5, laneHeader: 34, lanePad: 20, laneGap: 24 } as const;

/**
 * Disposition automatique et déterministe : une bande par couche (dans l'ordre du Blueprint),
 * puis les composants sans couche, les modules et les autres éléments. Aucune position n'est
 * enregistrée : le même Blueprint donne toujours le même dessin.
 */
export function layoutGraph(graph: Graph): Layout {
  const { nodeWidth, nodeHeight, gapX, gapY, perLine, laneHeader, lanePad, laneGap } = LAYOUT;
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const placed = new Set<string>();
  const rows: { id: string; title: string; droppable: boolean; nodes: GraphNode[] }[] = [];

  for (const l of graph.layers) {
    const nodes = l.components.map((c) => byId.get(c)).filter((n): n is GraphNode => !!n && n.kind === 'component' && n.layer === l.id && !placed.has(n.id));
    nodes.forEach((n) => placed.add(n.id));
    rows.push({ id: l.id, title: l.name, droppable: true, nodes });
  }
  const loose = graph.nodes.filter((n) => n.kind === 'component' && !placed.has(n.id));
  if (loose.length || graph.layers.length === 0 || graph.nodes.some((n) => n.kind === 'component')) {
    rows.push({ id: NO_LAYER, title: 'Sans couche', droppable: true, nodes: loose });
  }
  const modules = graph.nodes.filter((n) => n.kind === 'module');
  if (modules.length) rows.push({ id: MODULES, title: 'Modules Forge', droppable: false, nodes: modules });
  const others = graph.nodes.filter((n) => n.kind !== 'component' && n.kind !== 'module');
  if (others.length) rows.push({ id: OTHERS, title: 'Autres éléments cités', droppable: false, nodes: others });

  const widest = Math.min(perLine, Math.max(1, ...rows.map((r) => r.nodes.length)));
  const width = lanePad * 2 + widest * nodeWidth + (widest - 1) * gapX;
  const positions: Layout['positions'] = {};
  const lanes: Lane[] = [];
  let y = 0;
  for (const r of rows) {
    const lines = Math.max(1, Math.ceil(r.nodes.length / perLine));
    const height = laneHeader + lanePad + lines * nodeHeight + (lines - 1) * gapY + lanePad;
    r.nodes.forEach((n, i) => {
      positions[n.id] = { x: lanePad + (i % perLine) * (nodeWidth + gapX), y: y + laneHeader + lanePad + Math.floor(i / perLine) * (nodeHeight + gapY) };
    });
    lanes.push({ id: r.id, title: r.title, droppable: r.droppable, x: 0, y, width, height, nodes: r.nodes.map((n) => n.id) });
    y += height + laneGap;
  }
  return { lanes, positions, width, height: Math.max(0, y - laneGap) };
}

/** Bande sous un point (centre d'un nœud déposé), parmi celles qui acceptent un composant. */
export function laneAt(layout: Layout, point: { x: number; y: number }): Lane | undefined {
  return layout.lanes.find((l) => l.droppable && point.y >= l.y && point.y <= l.y + l.height);
}

/** Couche correspondant à une bande (null : « sans couche »). */
export const laneLayer = (lane: Lane): string | null => (lane.id === NO_LAYER ? null : lane.id);
