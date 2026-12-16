import '@xyflow/react/dist/style.css';
import type { CodeWorkspace } from '@eco/code-studio';
import type { Project } from '@eco/forge';
import {
  analyseDraft,
  applyToDraft,
  focusGraph,
  laneAt,
  laneLayer,
  layoutGraph,
  LAYOUT,
  RELATION_KINDS,
  RELATION_LABELS,
  slug,
  undoStep,
  type DraftStep,
  type GraphEdge,
  type GraphNode,
  type Lane,
  type RelationKind,
  type VisualAnalysis,
  type VisualEdit,
  type VisualIssue,
} from '@eco/visual-studio';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type ReactFlowInstance,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import { useEffect, useMemo, useState } from 'react';
import { explain, ProposeCard, useDraftTree, useOpenWorkspace } from '../components/Draft.tsx';
import { Badge, Card } from '../components/ui.tsx';
import { href } from '../router.ts';

type ElementData = { node: GraphNode; issues: VisualIssue[]; selected: boolean };
type LaneData = { lane: Lane };
type ElementNode = Node<ElementData, 'element'>;
type LaneNode = Node<LaneData, 'lane'>;
type AnyNode = ElementNode | LaneNode;

const ICON: Record<GraphNode['kind'], string> = { component: '🧩', module: '📦', feature: '✨', goal: '🎯', layer: '🗂️', suite: '✅', unknown: '❔' };
const KIND_LABEL: Record<GraphNode['kind'], string> = { component: 'Composant', module: 'Module Forge', feature: 'Fonctionnalité', goal: 'Objectif', layer: 'Couche', suite: 'Suite de tests', unknown: 'Élément' };

function ElementView({ data }: NodeProps<ElementNode>) {
  const { node, issues } = data;
  const errors = issues.filter((i) => i.level === 'error').length;
  return (
    <>
      <Handle type="target" position={Position.Left} />
      <div className={`vs-node vs-${node.kind}${errors ? ' vs-error' : ''}${node.missing ? ' vs-missing' : ''}${data.selected ? ' vs-selected' : ''}`} title={node.id}>
        <div className="vs-node-title">{ICON[node.kind]} {node.label}</div>
        <div className="vs-node-sub">
          {node.kind === 'component' ? (node.paths?.join(', ') || 'aucun chemin de code') : node.ref ?? node.id}
          {errors > 0 && <span className="vs-node-badge">{errors} ⚠</span>}
        </div>
      </div>
      <Handle type="source" position={Position.Right} />
    </>
  );
}

function LaneView({ data }: NodeProps<LaneNode>) {
  return (
    <div className={`vs-lane${data.lane.droppable ? '' : ' vs-lane-fixed'}`} style={{ width: data.lane.width, height: data.lane.height }}>
      <div className="vs-lane-title">{data.lane.title}</div>
    </div>
  );
}

const NODE_TYPES: NodeTypes = { element: ElementView, lane: LaneView };

/** Visual Studio (chargé à la demande) : le Blueprint du brouillon dessiné en graphe, modifiable. */
export default function VisualStudio({ project }: { project: Project }) {
  const { ws, error } = useOpenWorkspace(project);
  if (!ws) return <p className="empty">{error ?? 'Ouverture du Visual Studio…'}</p>;
  return <Studio ws={ws} project={project} />;
}

function Studio({ ws, project }: { ws: CodeWorkspace; project: Project }) {
  const tree = useDraftTree(ws);
  const [analysis, setAnalysis] = useState<VisualAnalysis>();
  const [selected, setSelected] = useState<{ node?: string; edge?: string }>({});
  const [history, setHistory] = useState<DraftStep[]>([]);
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [newKind, setNewKind] = useState<RelationKind>('uses');
  const [allModules, setAllModules] = useState(false);
  const [flow, setFlow] = useState<ReactFlowInstance<AnyNode, Edge>>();

  // Le validateur (3 niveaux) relit tout le brouillon à chaque changement, d'où qu'il vienne.
  useEffect(() => {
    let alive = true;
    void analyseDraft(tree).then((a) => alive && setAnalysis(a));
    return () => {
      alive = false;
    };
  }, [tree]);

  const graph = analysis?.graph;
  const visible = useMemo(() => (graph ? focusGraph(graph, { modules: allModules ? 'all' : 'linked' }) : undefined), [graph, allModules]);
  const layout = useMemo(() => (visible ? layoutGraph(visible) : undefined), [visible]);
  // Le dessin se recadre quand il change de taille (élément ajouté, modules affichés…).
  const shape = layout ? `${layout.width}x${layout.height}` : '';
  useEffect(() => {
    if (flow && shape) void flow.fitView({ duration: 200 });
  }, [flow, shape]);
  const issuesFor = useMemo(() => {
    const map = new Map<string, VisualIssue[]>();
    for (const i of analysis?.issues ?? []) {
      const key = i.node ?? i.edge;
      if (key) map.set(key, [...(map.get(key) ?? []), i]);
    }
    return map;
  }, [analysis]);

  const baseNodes = useMemo<AnyNode[]>(() => {
    if (!visible || !layout) return [];
    const lanes: LaneNode[] = layout.lanes.map((lane) => ({
      id: `lane:${lane.id}`,
      type: 'lane',
      position: { x: lane.x, y: lane.y },
      data: { lane },
      draggable: false,
      selectable: false,
      connectable: false,
      focusable: false,
      zIndex: -1,
      ariaRole: 'group',
    }));
    const elements: ElementNode[] = visible.nodes.filter((n) => layout.positions[n.id]).map((n) => ({
      id: n.id,
      type: 'element',
      position: layout.positions[n.id]!,
      data: { node: n, issues: issuesFor.get(n.id) ?? [], selected: selected.node === n.id },
      draggable: n.kind === 'component',
      style: { width: LAYOUT.nodeWidth, height: LAYOUT.nodeHeight },
      ariaLabel: `${KIND_LABEL[n.kind]} ${n.label}`,
    }));
    return [...lanes, ...elements];
  }, [visible, layout, issuesFor, selected.node]);

  const baseEdges = useMemo<Edge[]>(() => (visible?.edges ?? []).map((e) => ({
    id: e.id,
    source: e.from,
    target: e.to,
    label: RELATION_LABELS[e.kind],
    markerEnd: { type: MarkerType.ArrowClosed },
    className: `vs-edge vs-edge-${e.kind}${issuesFor.get(e.id)?.length ? ' vs-edge-error' : ''}${selected.edge === e.id ? ' vs-edge-selected' : ''}`,
    ariaLabel: `${e.from} ${RELATION_LABELS[e.kind]} ${e.to}`,
  })), [visible, issuesFor, selected.edge]);

  const [nodes, setNodes, onNodesChange] = useNodesState<AnyNode>(baseNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>(baseEdges);
  useEffect(() => setNodes(baseNodes), [baseNodes, setNodes]);
  useEffect(() => setEdges(baseEdges), [baseEdges, setEdges]);

  async function run(edit: VisualEdit, options: { starter?: boolean } = {}): Promise<string | undefined> {
    setBusy(true);
    setMessage(undefined);
    try {
      const r = await applyToDraft(ws, edit, options);
      if (!r.ok) {
        setMessage(r.error);
        return undefined;
      }
      setHistory((h) => [...h, r.step]);
      setMessage(r.step.summary);
      return r.created ?? '';
    } catch (e) {
      setMessage(explain(e));
      return undefined;
    } finally {
      setBusy(false);
    }
  }

  async function undo() {
    const step = history[history.length - 1];
    if (!step) return;
    const r = await undoStep(ws, step);
    if (r.ok) {
      setHistory((h) => h.slice(0, -1));
      setMessage(`Annulé : ${step.summary}`);
    } else setMessage(r.error);
  }

  function onDragStop(_: unknown, node: AnyNode) {
    if (node.type !== 'element' || !layout) return;
    const lane = laneAt(layout, { x: node.position.x + LAYOUT.nodeWidth / 2, y: node.position.y + LAYOUT.nodeHeight / 2 });
    const target = lane ? laneLayer(lane) : undefined;
    const current = (node.data as ElementData).node.layer;
    if (lane && target !== current) void run({ op: 'move-component', id: node.id, layer: target ?? null });
    else setNodes(baseNodes); // retour à sa place : seule la couche a un sens, pas la position
  }

  function onConnect(c: Connection) {
    if (c.source && c.target) void run({ op: 'connect', from: c.source, to: c.target, kind: newKind });
  }

  if (!analysis) return <p className="empty">Lecture du Blueprint…</p>;

  const errors = analysis.issues.filter((i) => i.level === 'error');
  const warnings = analysis.issues.filter((i) => i.level === 'warning');
  const layers = graph?.layers ?? [];
  const node = graph?.nodes.find((n) => n.id === selected.node);
  const edge = graph?.edges.find((e) => e.id === selected.edge);

  return (
    <>
      <Card title="Visual Studio" icon="🕸️" actions={
        <div className="vs-actions">
          {(visible?.hidden || allModules) ? (
            <label className="check"><input type="checkbox" checked={allModules} onChange={(e) => setAllModules(e.target.checked)} /> Tous les modules{visible?.hidden ? ` (${visible.hidden} masqués)` : ''}</label>
          ) : null}
          <button className="btn btn-small" disabled={!history.length || busy} onClick={() => void undo()} title={history.at(-1)?.summary}>↶ Annuler</button>
          <Badge tone={analysis.error ? 'danger' : errors.length ? 'danger' : 'ok'}>{analysis.error ? 'Blueprint illisible' : errors.length ? `${errors.length} erreur(s)` : 'Cohérent avec le code'}</Badge>
        </div>
      }>
        <p className="muted">
          Le graphe est dessiné à partir du <strong>Blueprint</strong> du brouillon : chaque modification visuelle le réécrit (visible dans l’onglet Code),
          et le validateur revérifie le plan et le code à chaque fois. Glissez un composant dans une autre bande pour changer sa couche ;
          tirez d’un point de connexion à un autre pour créer une relation. La version stable ne change qu’après « Proposer » puis intégration.
        </p>
        {analysis.error ? (
          <div className="alert alert-danger" role="alert">
            {analysis.error} <a href={href({ name: 'projet', id: project.id, tab: 'code' })}>Ouvrir l’onglet Code</a>
          </div>
        ) : (
          <div className="vs">
            <div className="vs-canvas" aria-label="Graphe du projet">
              <ReactFlow<AnyNode, Edge>
                nodes={nodes}
                edges={edges}
                nodeTypes={NODE_TYPES}
                onNodesChange={onNodesChange}
                onEdgesChange={onEdgesChange}
                onNodeDragStop={onDragStop}
                onConnect={onConnect}
                onNodeClick={(_, n) => n.type === 'element' && setSelected({ node: n.id })}
                onEdgeClick={(_, e) => setSelected({ edge: e.id })}
                onPaneClick={() => setSelected({})}
                onInit={setFlow}
                deleteKeyCode={null}
                nodesConnectable={!busy}
                fitView
                minZoom={0.2}
                forceColorMode="dark"
                ariaLabelConfig={{
                  'controls.ariaLabel': 'Commandes du graphe',
                  'controls.zoomIn.ariaLabel': 'Agrandir',
                  'controls.zoomOut.ariaLabel': 'Réduire',
                  'controls.fitView.ariaLabel': 'Tout afficher',
                  'controls.interactive.ariaLabel': 'Verrouiller',
                  'handle.ariaLabel': 'Point de connexion',
                  'node.a11yDescription.default': 'Entrée ou Espace pour sélectionner ; flèches pour déplacer un composant.',
                  'edge.a11yDescription.default': 'Entrée ou Espace pour sélectionner la relation.',
                }}
              >
                <Background gap={24} />
                <Controls showInteractive={false} />
              </ReactFlow>
            </div>
            <aside className="vs-side">
              <label className="field">
                <span>Élément sélectionné</span>
                <select aria-label="Élément sélectionné" value={selected.node ?? (selected.edge ? `edge:${selected.edge}` : '')} onChange={(e) => {
                  const v = e.target.value;
                  setSelected(v.startsWith('edge:') ? { edge: v.slice(5) } : v ? { node: v } : {});
                }}>
                  <option value="">— aucun —</option>
                  {graph?.nodes.map((n) => <option key={n.id} value={n.id}>{ICON[n.kind]} {n.label} ({n.id})</option>)}
                  {graph?.edges.map((e) => <option key={e.id} value={`edge:${e.id}`}>↗ {e.from} {RELATION_LABELS[e.kind]} {e.to}</option>)}
                </select>
              </label>
              {node && !visible?.nodes.some((n) => n.id === node.id) && <p className="muted">Cet élément est masqué dans le dessin (cochez « Tous les modules »).</p>}
              {node && <NodeInspector key={node.id} node={node} layers={layers} nodes={graph!.nodes} edges={graph!.edges} issues={issuesFor.get(node.id) ?? []} busy={busy} run={run} onRemoved={() => setSelected({})} onSelectEdge={(id) => setSelected({ edge: id })} />}
              {edge && <EdgeInspector key={edge.id} edge={edge} issues={issuesFor.get(edge.id) ?? []} busy={busy} run={run} onRemoved={() => setSelected({})} />}
              {!node && !edge && (
                <>
                  <AddComponent layers={layers} busy={busy} run={run} onCreated={(id) => setSelected({ node: id })} />
                  <Layers layers={layers} busy={busy} run={run} />
                  <label className="field">
                    <span>Type des relations tracées à la souris</span>
                    <select aria-label="Type des nouvelles relations" value={newKind} onChange={(e) => setNewKind(e.target.value as RelationKind)}>
                      {RELATION_KINDS.map((k) => <option key={k} value={k}>{RELATION_LABELS[k]}</option>)}
                    </select>
                  </label>
                </>
              )}
              {message && <p className="muted" role="status">{message}</p>}
            </aside>
          </div>
        )}
      </Card>

      <Card title="Validateur" icon="🔍">
        {analysis.error ? <p className="muted">Le Blueprint doit d’abord redevenir lisible.</p> : (
          <ul className="issues" aria-label="Validateur du Blueprint">
            {!errors.length && <li>✅ Blueprint valide et cohérent avec les fichiers du brouillon.</li>}
            {[...errors, ...warnings].map((i, k) => (
              <li key={k}>
                {i.level === 'error' ? '❌' : '💡'}{' '}
                {i.node || i.edge ? <a href="#" onClick={(e) => { e.preventDefault(); setSelected(i.node ? { node: i.node } : { edge: i.edge! }); }}>{i.node ?? i.edge}</a> : <code>{i.path}</code>}{' '}
                {i.message}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ProposeCard
        ws={ws}
        project={project}
        defaultTitle="Modification depuis le Visual Studio"
        {...(errors.length > 0 && { warning: `Le validateur signale ${errors.length} erreur(s) : la proposition sera marquée « À corriger » tant qu’elles restent.` })}
        onProposed={() => setHistory([])}
      />
    </>
  );
}

type Run = (edit: VisualEdit, options?: { starter?: boolean }) => Promise<string | undefined>;

function AddComponent({ layers, busy, run, onCreated }: { layers: { id: string; name: string }[]; busy: boolean; run: Run; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [layer, setLayer] = useState('');
  const [paths, setPaths] = useState('');
  const [starter, setStarter] = useState(true);
  const suggested = name.trim() ? `src/${slug(name) || 'composant'}/**` : '';
  return (
    <form className="vs-form" aria-label="Ajouter un composant" onSubmit={(e) => {
      e.preventDefault();
      const list = (paths.trim() || suggested).split('\n').map((p) => p.trim()).filter(Boolean);
      void run({ op: 'add-component', name, layer: layer || null, paths: list }, { starter }).then((id) => {
        if (id) {
          setName('');
          setPaths('');
          onCreated(id);
        }
      });
    }}>
      <h4>Ajouter un composant</h4>
      <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom (ex. Moteur physique)" aria-label="Nom du composant" maxLength={120} />
      <select value={layer} onChange={(e) => setLayer(e.target.value)} aria-label="Couche du composant">
        <option value="">Sans couche</option>
        {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
      </select>
      <textarea value={paths} onChange={(e) => setPaths(e.target.value)} placeholder={suggested || 'Chemins du code, un par ligne'} aria-label="Chemins du code" rows={2} />
      <label className="check"><input type="checkbox" checked={starter} onChange={(e) => setStarter(e.target.checked)} /> Créer un fichier de départ si le chemin est vide</label>
      <button className="btn btn-small" disabled={busy || !name.trim()}>Ajouter</button>
    </form>
  );
}

function Layers({ layers, busy, run }: { layers: { id: string; name: string; components: string[] }[]; busy: boolean; run: Run }) {
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ id: string; name: string }>();
  return (
    <div className="vs-form" aria-label="Couches">
      <h4>Couches</h4>
      <ul className="vs-layers">
        {layers.map((l) => (
          <li key={l.id}>
            {editing?.id === l.id ? (
              <form onSubmit={(e) => { e.preventDefault(); void run({ op: 'rename-layer', id: l.id, name: editing.name }).then((r) => r !== undefined && setEditing(undefined)); }}>
                <input value={editing.name} onChange={(e) => setEditing({ id: l.id, name: e.target.value })} aria-label={`Nouveau nom de la couche ${l.name}`} autoFocus />
                <button className="btn btn-small" disabled={busy}>OK</button>
              </form>
            ) : (
              <>
                <span>{l.name} <span className="muted">({l.components.length})</span></span>
                <button className="btn btn-small" onClick={() => setEditing({ id: l.id, name: l.name })} aria-label={`Renommer la couche ${l.name}`}>✎</button>
                <button className="btn btn-small" disabled={busy} onClick={() => void run({ op: 'remove-layer', id: l.id })} aria-label={`Retirer la couche ${l.name}`}>✕</button>
              </>
            )}
          </li>
        ))}
      </ul>
      <form onSubmit={(e) => { e.preventDefault(); void run({ op: 'add-layer', name }).then((r) => r !== undefined && setName('')); }}>
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nouvelle couche" aria-label="Nom de la nouvelle couche" maxLength={120} />
        <button className="btn btn-small" disabled={busy || !name.trim()}>Ajouter la couche</button>
      </form>
    </div>
  );
}

function NodeInspector({ node, layers, nodes, edges, issues, busy, run, onRemoved, onSelectEdge }: {
  node: GraphNode;
  layers: { id: string; name: string }[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  issues: VisualIssue[];
  busy: boolean;
  run: Run;
  onRemoved: () => void;
  onSelectEdge: (id: string) => void;
}) {
  const [name, setName] = useState(node.label);
  const [paths, setPaths] = useState((node.paths ?? []).join('\n'));
  const [description, setDescription] = useState(node.description ?? '');
  const [target, setTarget] = useState('');
  const [kind, setKind] = useState<RelationKind>('uses');
  const related = edges.filter((e) => e.from === node.id || e.to === node.id);
  const isComponent = node.kind === 'component';
  const label = (id: string) => nodes.find((n) => n.id === id)?.label ?? id;

  return (
    <div className="vs-form" aria-label="Inspecteur">
      <h4>{ICON[node.kind]} {KIND_LABEL[node.kind]} <code>{node.id}</code></h4>
      {node.missing && <p className="error">Cité par une relation mais absent du Blueprint.</p>}
      {issues.map((i, k) => <p key={k} className={i.level === 'error' ? 'error' : 'muted'}>{i.level === 'error' ? '❌' : '💡'} {i.message}</p>)}
      {isComponent ? (
        <form onSubmit={(e) => {
          e.preventDefault();
          void run({ op: 'update-component', id: node.id, name, paths: paths.split('\n').map((p) => p.trim()).filter(Boolean), description }, { starter: true });
        }}>
          <input value={name} onChange={(e) => setName(e.target.value)} aria-label="Nom" maxLength={120} />
          <textarea value={paths} onChange={(e) => setPaths(e.target.value)} aria-label="Chemins du code" rows={2} placeholder="src/dossier/**" />
          <input value={description} onChange={(e) => setDescription(e.target.value)} aria-label="Description" placeholder="Description (facultative)" />
          <button className="btn btn-small" disabled={busy}>Enregistrer</button>
        </form>
      ) : (
        <p className="muted">{node.ref ?? node.label}. {node.kind === 'module' ? 'Les modules se gèrent dans l’onglet Modules ; ici, on peut les relier.' : 'Se modifie dans l’onglet Code ; ici, on peut le relier.'}</p>
      )}
      {isComponent && (
        <label className="field">
          <span>Couche</span>
          <select aria-label="Couche" value={node.layer ?? ''} disabled={busy} onChange={(e) => void run({ op: 'move-component', id: node.id, layer: e.target.value || null })}>
            <option value="">Sans couche</option>
            {layers.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
      )}
      <h4>Relations</h4>
      <ul className="vs-layers" aria-label="Relations de l’élément">
        {related.map((e) => (
          <li key={e.id}><a href="#" onClick={(ev) => { ev.preventDefault(); onSelectEdge(e.id); }}>{e.from === node.id ? `${RELATION_LABELS[e.kind]} ${label(e.to)}` : `${label(e.from)} ${RELATION_LABELS[e.kind]} ceci`}</a></li>
        ))}
        {!related.length && <li className="muted">Aucune relation.</li>}
      </ul>
      {node.kind !== 'layer' && (
        <form onSubmit={(e) => { e.preventDefault(); void run({ op: 'connect', from: node.id, to: target, kind }).then((r) => r !== undefined && setTarget('')); }}>
          <select aria-label="Type de relation" value={kind} onChange={(e) => setKind(e.target.value as RelationKind)}>
            {RELATION_KINDS.map((k) => <option key={k} value={k}>{RELATION_LABELS[k]}</option>)}
          </select>
          <select aria-label="Relier à" value={target} onChange={(e) => setTarget(e.target.value)}>
            <option value="">Relier à…</option>
            {nodes.filter((n) => n.id !== node.id && !n.missing).map((n) => <option key={n.id} value={n.id}>{ICON[n.kind]} {n.label}</option>)}
          </select>
          <button className="btn btn-small" disabled={busy || !target}>Relier</button>
        </form>
      )}
      {isComponent && (
        <button className="btn btn-small btn-danger" disabled={busy} onClick={() => void run({ op: 'remove-component', id: node.id }).then((r) => r !== undefined && onRemoved())}>Retirer du Blueprint</button>
      )}
    </div>
  );
}

function EdgeInspector({ edge, issues, busy, run, onRemoved }: { edge: GraphEdge; issues: VisualIssue[]; busy: boolean; run: Run; onRemoved: () => void }) {
  return (
    <div className="vs-form" aria-label="Inspecteur">
      <h4>↗ Relation</h4>
      <p><code>{edge.from}</code> {RELATION_LABELS[edge.kind]} <code>{edge.to}</code></p>
      {issues.map((i, k) => <p key={k} className={i.level === 'error' ? 'error' : 'muted'}>{i.level === 'error' ? '❌' : '💡'} {i.message}</p>)}
      <label className="field">
        <span>Type</span>
        <select aria-label="Type de la relation" value={edge.kind} disabled={busy} onChange={(e) => void run({ op: 'change-relation', from: edge.from, to: edge.to, kind: edge.kind, newKind: e.target.value as RelationKind }).then((r) => r !== undefined && onRemoved())}>
          {RELATION_KINDS.map((k) => <option key={k} value={k}>{RELATION_LABELS[k]}</option>)}
        </select>
      </label>
      <button className="btn btn-small btn-danger" disabled={busy} onClick={() => void run({ op: 'disconnect', from: edge.from, to: edge.to, kind: edge.kind }).then((r) => r !== undefined && onRemoved())}>Retirer la relation</button>
    </div>
  );
}
