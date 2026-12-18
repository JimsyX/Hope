import { newBuilderModule } from '@eco/contracts';
import { LOCAL_USER } from '@eco/control';
import { createBuilderHost, discoverBuilderModules, moduleTarget, type DiscoveredModule } from '@eco/forge-app/src/builder-modules.ts';
import { describe, expect, it } from 'vitest';
import { device, type Device } from './device.ts';

/** Un dossier « modules/<nom>/ » tel que le chargeur le découvre, avec son code. */
function folder(name: string, code?: string, patch: (files: Record<string, string>) => void = () => {}): DiscoveredModule {
  const files = Object.fromEntries(Object.entries(newBuilderModule({ folder: name, name: `Module ${name}`, description: 'Un module d’essai.' })).map(([p, c]) => [p.split('/').pop()!, c]));
  if (code) files['index.ts'] = code;
  patch(files);
  return { folder: name, files, load: () => import('../../modules/exemple/index.ts') };
}

const hostOn = (d: Device, modules: DiscoveredModule[]) => createBuilderHost({ modules, storage: d.storage, gate: d.gate });

describe('Modules créés avec Forge Builder : découverts, vérifiés, activés avec ton accord', () => {
  it('le chargeur trouve le module d’exemple du dépôt, valide', async () => {
    const found = discoverBuilderModules();
    expect(found.map((m) => m.folder)).toContain('exemple');
    const d = await device('Ordinateur');
    const list = await hostOn(d, found).list();
    const exemple = list.find((m) => m.id === 'builder.exemple')!;
    expect(exemple.problems).toEqual([]);
    expect(exemple.status).toBe('desactive');
  });

  it('désactivé au départ ; l’activation est demandée pour son contenu exact, puis il tourne dans son contexte restreint', async () => {
    const d = await device('Ordinateur');
    const host = hostOn(d, [folder('exemple')]);
    await host.start();
    expect(host.api('builder.exemple')).toBeUndefined();

    await host.enable('builder.exemple');
    const asked = d.human.asked.at(-1)!;
    expect(asked.kind).toBe('module.enable');
    const [info] = await host.list();
    expect(asked.scope.target).toBe(moduleTarget({ id: 'builder.exemple', version: '0.1.0', digest: info!.digest }));
    expect(info!.status).toBe('actif');

    const api = host.api<{ compter(): Promise<number> }>('builder.exemple')!;
    expect(await api.compter()).toBe(1);
    expect(await api.compter()).toBe(2);
    // Son stockage est à part : rien sous les clés de Forge.
    const keys = await d.storage.keys('builder-data:');
    expect(keys.every((k) => k.startsWith('builder-data:mod:builder.exemple:'))).toBe(true);
    expect(keys.length).toBeGreaterThan(0);
  });

  it('un refus n’active rien ; une règle « toujours autoriser » est impossible', async () => {
    const d = await device('Ordinateur');
    d.human.answer = () => 'reject';
    const host = hostOn(d, [folder('exemple')]);
    await expect(host.enable('builder.exemple')).rejects.toThrow();
    expect((await host.list())[0]!.status).toBe('desactive');
    await expect(d.control.setRule(LOCAL_USER, { kind: 'module.enable', decision: 'allow' })).rejects.toThrow();
  });

  it('au redémarrage : réactivé sans redemander, seulement si son contenu n’a pas changé', async () => {
    const d = await device('Ordinateur');
    await hostOn(d, [folder('exemple')]).enable('builder.exemple');
    const asked = d.human.asked.length;

    const again = hostOn(d, [folder('exemple')]);
    await again.start();
    expect(again.api('builder.exemple')).toBeDefined();
    expect(d.human.asked.length).toBe(asked);

    // Nouvelle version du code : il reste arrêté, « modifié », et une nouvelle activation est demandée.
    const changed = hostOn(d, [folder('exemple', undefined, (f) => (f['index.ts'] += '\n// v2\n'))]);
    await changed.start();
    expect(changed.api('builder.exemple')).toBeUndefined();
    expect((await changed.list())[0]!.status).toBe('modifie');
    await changed.enable('builder.exemple');
    expect(d.human.asked.length).toBe(asked + 1);
  });

  it('un module refusé par la vérification ne peut pas être activé, et rien n’est demandé', async () => {
    const d = await device('Ordinateur');
    const host = hostOn(d, [folder('reseau', `import type { BuilderModule } from '../contract.ts';\nexport default { setup() { return fetch('https://exemple.org'); } } as BuilderModule;\n`)]);
    const [info] = await host.list();
    expect(info!.status).toBe('invalide');
    await expect(host.enable('builder.reseau')).rejects.toThrow(/ne peut pas être activé/);
    expect(d.human.asked).toEqual([]);
  });

  it('désactiver ne demande rien et oublie l’accord', async () => {
    const d = await device('Ordinateur');
    const host = hostOn(d, [folder('exemple')]);
    await host.enable('builder.exemple');
    await host.disable('builder.exemple');
    expect(host.api('builder.exemple')).toBeUndefined();
    const again = hostOn(d, [folder('exemple')]);
    await again.start();
    expect(again.api('builder.exemple')).toBeUndefined();
  });

  it('le contexte restreint : messages en son nom seulement, rien de Forge', async () => {
    const d = await device('Ordinateur');
    const seen: string[] = [];
    let ctxKeys: string[] = [];
    const probe: DiscoveredModule = {
      ...folder('sonde'),
      load: async () => ({
        default: {
          setup(ctx: Record<string, unknown> & { emit(e: string): void; on(e: string, l: () => void): void }) {
            ctxKeys = Object.keys(ctx).sort();
            ctx.on('ping', () => seen.push('ping'));
            ctx.emit('ping');
            expect(() => ctx.on('builder.autre:x', () => {})).toThrow(/ses propres messages/);
            expect(() => ctx.on('module:activated', () => {})).toThrow(/ses propres messages/);
            expect(() => ctx.emit('../x')).toThrow(/invalide/);
            return {};
          },
        },
      }),
    };
    await hostOn(d, [probe]).enable('builder.sonde');
    expect(seen).toEqual(['ping']);
    expect(ctxKeys).toEqual(['emit', 'id', 'log', 'on', 'onDispose', 'storage', 'use', 'version']);
  });
});
