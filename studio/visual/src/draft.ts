import { checkCode, memoryProbe, validateBlueprint, type Issue } from '@eco/blueprint';
import { pathProblem, type CodeWorkspace } from '@eco/code-studio';
import type { BlueprintV1 } from '@eco/contracts';
import { BLUEPRINT_FILE } from '@eco/evolution';
import { applyEdit, type VisualEdit } from './edits.ts';
import { blueprintText, blueprintToGraph, edgeId, parseBlueprintText, type Graph } from './graph.ts';

type FileTree = Record<string, string>;

/** Une étape annulable : le Blueprint avant et après, et le fichier de départ éventuellement créé. */
export interface DraftStep {
  summary: string;
  before: string;
  after: string;
  starter?: { path: string; content: string };
}

export type DraftResult = { ok: true; step: DraftStep; created?: string } | { ok: false; error: string };

/** Un problème, rattaché si possible à un élément du graphe. */
export interface VisualIssue extends Issue {
  /** Composant, couche, module ou fonctionnalité concerné. */
  node?: string;
  /** Relation concernée. */
  edge?: string;
}

export interface VisualAnalysis {
  /** Le Blueprint du brouillon est-il lisible (JSON et structure) ? Sinon : pourquoi. */
  error?: string;
  blueprint?: BlueprintV1;
  graph?: Graph;
  /** Cohérence interne (niveau 2) et avec les fichiers du brouillon (niveau 3). */
  issues: VisualIssue[];
  ok: boolean;
}

const GLOB = /[*?[{]/;
const COMMENT: Record<string, (name: string) => string> = {
  ts: (n) => `// ${n} : composant décrit dans le Blueprint (forge.blueprint.json).\nexport {};\n`,
  tsx: (n) => `// ${n} : composant décrit dans le Blueprint (forge.blueprint.json).\nexport {};\n`,
  js: (n) => `// ${n} : composant décrit dans le Blueprint (forge.blueprint.json).\nexport {};\n`,
  rs: (n) => `//! ${n} : composant décrit dans le Blueprint (forge.blueprint.json).\n`,
  py: (n) => `"""${n} : composant décrit dans le Blueprint (forge.blueprint.json)."""\n`,
  md: (n) => `# ${n}\n\nComposant décrit dans le Blueprint (forge.blueprint.json).\n`,
};

/**
 * Fichier de départ qui fait exister un chemin de composant dans le code :
 * « src/physique/** » → « src/physique/index.ts », « lib/*.rs » → « lib/index.rs »,
 * « docs/guide.md » → lui-même. Null si le chemin est inutilisable.
 */
export function starterFile(pattern: string, name: string): { path: string; content: string } | null {
  const segments = pattern.replace(/\\/g, '/').replace(/^\.\//, '').split('/').filter(Boolean);
  const firstGlob = segments.findIndex((s) => GLOB.test(s));
  let path: string;
  if (firstGlob >= 0) {
    if (firstGlob === 0) return null;
    const last = segments[segments.length - 1]!;
    const ext = /^\*\.([a-z0-9]+)$/i.exec(last)?.[1] ?? 'ts';
    path = `${segments.slice(0, firstGlob).join('/')}/index.${ext}`;
  } else if (segments.length && /\.[a-z0-9]+$/i.test(segments[segments.length - 1]!)) {
    path = segments.join('/');
  } else if (segments.length) {
    path = `${segments.join('/')}/index.ts`;
  } else return null;
  if (pathProblem(path) || path === BLUEPRINT_FILE) return null;
  const ext = path.split('.').pop()!.toLowerCase();
  return { path, content: COMMENT[ext]?.(name) ?? '' };
}

/** Lit le Blueprint du brouillon. Les modifications visuelles exigent une structure valide. */
export function readDraftBlueprint(ws: Pick<CodeWorkspace, 'read'>): { blueprint?: BlueprintV1; error?: string } {
  const parsed = parseBlueprintText(ws.read(BLUEPRINT_FILE));
  if (parsed.error) return { error: parsed.error };
  const r = validateBlueprint(parsed.value);
  if (!r.blueprint) return { error: `Le Blueprint du brouillon est incomplet (${r.errors[0]?.path} : ${r.errors[0]?.message}). Corrigez-le dans l’onglet Code.` };
  return { blueprint: r.blueprint };
}

/**
 * Applique une modification visuelle au **brouillon** (jamais à la version stable) : le Blueprint
 * est réécrit, et, si demandé, un fichier de départ est créé pour chaque nouveau chemin de composant
 * qui ne correspond encore à aucun fichier. Le résultat se propose ensuite comme tout brouillon.
 */
export async function applyToDraft(ws: CodeWorkspace, edit: VisualEdit, options: { starter?: boolean } = {}): Promise<DraftResult> {
  const current = readDraftBlueprint(ws);
  if (!current.blueprint) return { ok: false, error: current.error! };
  const result = applyEdit(current.blueprint, edit);
  if (!result.ok) return result;

  const before = ws.read(BLUEPRINT_FILE)!;
  const after = blueprintText(result.blueprint);
  let starter: DraftStep['starter'];
  if (options.starter && (edit.op === 'add-component' || (edit.op === 'update-component' && edit.paths))) {
    const id = result.created ?? (edit as { id: string }).id;
    const c = result.blueprint.architecture?.components.find((x) => x.id === id);
    const files = ws.tree();
    const report = await checkCode(result.blueprint, memoryProbe(files));
    const missing = c?.paths?.find((_, j) => report.errors.some((e) => e.code === 'code.missing' && e.path === `architecture.components.${result.blueprint.architecture!.components.indexOf(c)}.paths.${j}`));
    const file = missing && c ? starterFile(missing, c.name) : null;
    if (file && !(file.path in files)) starter = file;
  }
  await ws.write(BLUEPRINT_FILE, after);
  if (starter) await ws.create(starter.path, starter.content);
  return { ok: true, step: { summary: result.summary + (starter ? ` · fichier de départ ${starter.path}` : ''), before, after, ...(starter && { starter }) }, ...(result.created && { created: result.created }) };
}

/**
 * Annule une étape, seulement si rien n'a changé depuis (sinon on n'écrase rien) :
 * le Blueprint reprend son texte d'avant, le fichier de départ est retiré s'il est intact.
 */
export async function undoStep(ws: CodeWorkspace, step: DraftStep): Promise<{ ok: boolean; error?: string }> {
  if (ws.read(BLUEPRINT_FILE) !== step.after) return { ok: false, error: 'Le Blueprint a changé depuis (onglet Code ?) : annulation impossible sans écraser ce changement.' };
  await ws.write(BLUEPRINT_FILE, step.before);
  if (step.starter && ws.read(step.starter.path) === step.starter.content) {
    if (ws.stableContent(step.starter.path) === undefined) await ws.revert(step.starter.path);
  }
  return { ok: true };
}

/** Rattache un problème du validateur à l'élément du graphe qu'il concerne. */
function locate(bp: BlueprintV1, issue: Issue): VisualIssue {
  const [a, b, c] = issue.path.split('.');
  const i = Number(a === 'architecture' ? c : b);
  if (a === 'architecture' && b === 'components') return { ...issue, ...(bp.architecture?.components[i] && { node: bp.architecture.components[i].id }) };
  if (a === 'architecture' && b === 'layers') return { ...issue, ...(bp.architecture?.layers[i] && { node: bp.architecture.layers[i].id }) };
  if (a === 'relations' && bp.relations?.[i]) return { ...issue, edge: edgeId(bp.relations[i]) };
  if (a === 'modules' && bp.modules?.[i]) return { ...issue, node: bp.modules[i].id };
  if (a === 'features' && bp.features?.[i]) return { ...issue, node: bp.features[i].id };
  return issue;
}

/**
 * Le validateur sur le brouillon entier : structure, cohérence interne, et correspondance avec
 * les fichiers (chemins des composants et des tests, versions des dépendances).
 */
export async function analyseDraft(files: FileTree, path = BLUEPRINT_FILE): Promise<VisualAnalysis> {
  const parsed = parseBlueprintText(files[path]);
  if (parsed.error) return { error: parsed.error, issues: [], ok: false };
  const structure = validateBlueprint(parsed.value);
  const bp = structure.blueprint;
  if (!bp) return { error: 'La structure du Blueprint est invalide : corrigez-la dans l’onglet Code.', issues: [...structure.errors], ok: false };
  const code = await checkCode(bp, memoryProbe(files));
  const issues = [...structure.errors, ...code.errors, ...structure.warnings, ...code.warnings].map((i) => locate(bp, i));
  return { blueprint: bp, graph: blueprintToGraph(bp), issues, ok: structure.ok && code.ok };
}
