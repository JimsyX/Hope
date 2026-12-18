import { describe, expect, it } from 'vitest';
import { coreChanges, guardDecision, parseZoneMap, pathProblem, zoneOf, type PullRequestInfo } from '../src/zones.ts';

const map = parseZoneMap({
  format: 1,
  builder: ['apps/web/src/views/', 'apps/web/src/App.tsx', 'studio/code/', 'docs/ROADMAP.md'],
  protect: ['apps/web/src/views/Control.tsx', 'docs/SECURITY.md', '**/package.json'],
  guard: { forgeBranches: ['forge/'], forgeAuthors: ['forge-bot'] },
});
const zone = (p: string) => zoneOf(p, map).zone;

describe('Zones : classement des chemins', () => {
  it('Builder seulement pour ce qui est listé, Core pour tout le reste', () => {
    expect(zone('apps/web/src/views/Home.tsx')).toBe('builder');
    expect(zone('apps/web/src/views/sous/dossier/x.ts')).toBe('builder');
    expect(zone('apps/web/src/App.tsx')).toBe('builder');
    expect(zone('studio/code/src/workspace.ts')).toBe('builder');
    expect(zone('core/src/kernel.ts')).toBe('core');
    expect(zone('apps/web/src/control.ts')).toBe('core');
    expect(zone('nouveau-dossier/fichier.ts')).toBe('core');
    expect(zone('forge.zones.json')).toBe('core');
    expect(zoneOf('brands/hope/x.ts', map).reason).toMatch(/par défaut/);
  });

  it('un préfixe de dossier ne déborde pas sur un dossier voisin', () => {
    expect(zone('studio/code-evil/x.ts')).toBe('core');
    expect(zone('apps/web/src/App.tsx.bak')).toBe('core');
    expect(zone('apps/web/src/views')).toBe('core');
  });

  it('les fichiers protégés restent Core dans Builder, quelle que soit la casse', () => {
    expect(zone('apps/web/src/views/Control.tsx')).toBe('core');
    expect(zone('apps/web/src/views/control.tsx')).toBe('core');
    expect(zone('studio/code/package.json')).toBe('core');
    expect(zone('studio/code/sous/Package.JSON')).toBe('core');
  });

  it('Builder respecte la casse : une variante de nom n’est pas Builder', () => {
    expect(zone('Studio/code/x.ts')).toBe('core');
    expect(zone('docs/roadmap.md')).toBe('core');
  });

  it('chemins mal formés : toujours Core', () => {
    for (const p of [
      '',
      '/studio/code/x.ts',
      'studio/code/../../core/src/kernel.ts',
      'studio/code/./x.ts',
      'studio//code/x.ts',
      'studio\\code\\x.ts',
      'studio/code/x.ts.',
      'studio/code/x.ts ',
      'studio/code/.git/config',
      'studio/code/a\u0000b',
    ]) {
      expect(pathProblem(p), p).not.toBeNull();
      expect(zone(p), p).toBe('core');
    }
    expect(pathProblem('studio/code/src/a.ts')).toBeNull();
  });

  it('un renommage vérifie le chemin d’origine et le nouveau', () => {
    expect(coreChanges([{ path: 'studio/code/a.ts', previousPath: 'studio/code/b.ts' }], map)).toEqual([]);
    const out = coreChanges([{ path: 'studio/code/kernel.ts', previousPath: 'core/src/kernel.ts' }], map);
    expect(out.map((v) => v.path)).toEqual(['core/src/kernel.ts']);
  });
});

describe('Zones : lecture de la carte', () => {
  const base = { format: 1, builder: ['a/'], protect: [], guard: { forgeBranches: ['forge/'], forgeAuthors: [] } };
  it('refuse une carte mal formée', () => {
    expect(() => parseZoneMap(null)).toThrow(/objet/);
    expect(() => parseZoneMap({ ...base, format: 2 })).toThrow(/format/);
    expect(() => parseZoneMap({ ...base, builder: 'a/' })).toThrow(/listes/);
    expect(() => parseZoneMap({ ...base, guard: { forgeBranches: [], forgeAuthors: [] } })).toThrow(/branche/);
  });
  it('refuse les motifs trop larges ou ambigus', () => {
    for (const bad of ['**', '*', 'a/*.ts', 'a/**/b', '../a/', '/a/', 'a/../b']) {
      expect(() => parseZoneMap({ ...base, builder: [bad] }), bad).toThrow();
    }
    expect(() => parseZoneMap({ ...base, builder: ['**/x.ts'] })).toThrow(/Builder/);
    expect(() => parseZoneMap({ ...base, protect: ['**/a/b.json'] })).toThrow(/un seul nom/);
    expect(parseZoneMap({ ...base, protect: ['**/package.json'] }).protect).toEqual(['**/package.json']);
  });
});

describe('Garde du noyau (GitHub)', () => {
  const pr = (over: Partial<PullRequestInfo> = {}): PullRequestInfo => ({ headRef: 'forge/lab/123', author: 'JimsyX', fromFork: false, changedFiles: 1, ...over });

  it('une demande de Forge limitée à Builder passe', () => {
    const d = guardDecision(map, pr(), [{ path: 'studio/code/src/a.ts' }]);
    expect(d).toMatchObject({ strict: true, ok: true, core: [] });
  });

  it('une demande de Forge qui touche le Core est refusée', () => {
    const d = guardDecision(map, pr({ changedFiles: 2 }), [{ path: 'studio/code/src/a.ts' }, { path: 'forge.zones.json' }]);
    expect(d.ok).toBe(false);
    expect(d.core.map((v) => v.path)).toEqual(['forge.zones.json']);
    expect(d.problems[0]).toMatch(/Core/);
  });

  it('Forge est reconnu par sa branche, son auteur ou un fork', () => {
    const touch = [{ path: 'core/src/kernel.ts' }];
    expect(guardDecision(map, pr({ headRef: 'claude/x', author: 'forge-bot' }), touch).ok).toBe(false);
    expect(guardDecision(map, pr({ headRef: 'claude/x', author: 'FORGE-BOT' }), touch).ok).toBe(false);
    expect(guardDecision(map, pr({ headRef: 'main', fromFork: true }), touch).ok).toBe(false);
    expect(guardDecision(map, pr({ headRef: 'forgeron/x' }), touch).strict).toBe(false);
  });

  it('la voie de développement habituelle peut toucher le Core, signalé pour relecture', () => {
    const d = guardDecision(map, pr({ headRef: 'claude/phase-12' }), [{ path: 'core/src/kernel.ts' }]);
    expect(d).toMatchObject({ strict: false, ok: true });
    expect(d.core.map((v) => v.path)).toEqual(['core/src/kernel.ts']);
  });

  it('une liste de fichiers incomplète bloque une demande de Forge', () => {
    const d = guardDecision(map, pr({ changedFiles: 5000 }), [{ path: 'studio/code/src/a.ts' }]);
    expect(d.ok).toBe(false);
    expect(d.problems[0]).toMatch(/incomplète/);
  });
});
