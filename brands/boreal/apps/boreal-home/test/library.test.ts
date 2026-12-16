import { describe, it, expect } from 'vitest';
import { MemoryStorage } from '@eco/core';
import { BorealLibrary, ImportRefusedError, readForgeArchive } from '../src/library.ts';

function archive(manifest: Record<string, unknown>, readme = '# Jeu\n\nUn jeu de plateforme sous les aurores.\n') {
  return JSON.stringify({
    $forgeBundle: 1,
    files: [
      { path: 'forge.json', content: JSON.stringify({ $forge: 1, name: 'Aurore', version: '1.0.0', type: 'game', technologies: ['godot'], ...manifest }) },
      { path: 'README.md', content: readme },
    ],
  });
}

describe('ludothèque de Boreal', () => {
  it('ajoute un jeu exporté par Forge, dans l’espace de la marque BOREAL', async () => {
    const root = new MemoryStorage();
    const lib = new BorealLibrary(root, () => new Date('2026-12-16T10:00:00Z'));
    const r = await lib.importArchive(archive({}));
    expect(r.status).toBe('added');
    expect(r.game).toMatchObject({ id: 'game_aurore', name: 'Aurore', version: '1.0.0', type: 'game', summary: 'Un jeu de plateforme sous les aurores.', technologies: ['godot'] });
    expect((await root.keys()).every((k) => k.startsWith('eco:boreal:'))).toBe(true);
    expect((await new BorealLibrary(root).list()).map((g) => g.name)).toEqual(['Aurore']);
  });

  it('passe à une version plus récente, garde la trace de l’ancienne, refuse un retour en arrière', async () => {
    const lib = new BorealLibrary(new MemoryStorage());
    await lib.importArchive(archive({}));
    expect((await lib.importArchive(archive({}))).status).toBe('same');
    const up = await lib.importArchive(archive({ version: '1.2.0' }));
    expect(up.status).toBe('updated');
    expect(up.game.previousVersions).toEqual(['1.0.0']);
    await expect(lib.importArchive(archive({ version: '1.1.0' }))).rejects.toThrow(/plus récent/);
    expect((await lib.list())[0]!.version).toBe('1.2.0');
  });

  it('refuse ce qui n’est pas un jeu de Forge', () => {
    expect(() => readForgeArchive('pas du json')).toThrow(ImportRefusedError);
    expect(() => readForgeArchive(JSON.stringify({ files: [] }))).toThrow(/archive de Forge/);
    expect(() => readForgeArchive(archive({ type: 'music' }))).toThrow(/n’est pas un jeu/);
    expect(() => readForgeArchive(archive({ version: 'v1' }))).toThrow(/version/);
    expect(() => readForgeArchive(JSON.stringify({ $forgeBundle: 1, files: [{ path: 'README.md', content: '' }] }))).toThrow(/forge.json/);
  });

  it('n’enregistre pas un résumé qui contient un secret', () => {
    const info = readForgeArchive(archive({}, `# Jeu\n\nclé : AIzaSy${'A'.repeat(33)}\n`));
    expect(info.summary).toBe('');
  });

  it('retire un jeu et peut l’annuler ; favoris en tête', async () => {
    const lib = new BorealLibrary(new MemoryStorage());
    await lib.importArchive(archive({}));
    await lib.importArchive(archive({ name: 'Banquise' }));
    await lib.setFavorite('game_banquise', true);
    expect((await lib.list()).map((g) => g.name)).toEqual(['Banquise', 'Aurore']);
    const removed = await lib.remove('game_aurore');
    expect((await lib.list()).map((g) => g.name)).toEqual(['Banquise']);
    await lib.restore(removed!);
    expect((await lib.list()).map((g) => g.name).sort()).toEqual(['Aurore', 'Banquise']);
  });
});
