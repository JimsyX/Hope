import { describe, expect, it, vi } from 'vitest';
import { aiResolver, parseAIJson } from '../src/ai.ts';
import { LRUCache } from '../src/cache.ts';
import { ResolverChain } from '../src/resolver.ts';

describe('ResolverChain — IA en dernier recours', () => {
  const makeAI = () => {
    const complete = vi.fn(async () => '```json\n{"answer":"ia"}\n```');
    return { complete, resolver: aiResolver<string, string>({
      provider: { id: 'fake', label: 'Fake', complete },
      toRequest: (q) => ({ prompt: q, json: true }),
      parse: (raw) => parseAIJson<{ answer: string }>(raw)?.answer ?? null,
    }) };
  };

  it("n'appelle jamais l'IA quand une règle répond", async () => {
    const { complete, resolver } = makeAI();
    const chain = new ResolverChain<string, string>()
      .use(resolver)
      .use({ id: 'rules', tier: 'rules', resolve: (q) => (q === 'connu' ? { value: 'règle', confidence: 1 } : null) });
    const r = await chain.resolve('connu', { allowAI: true });
    expect(r).toMatchObject({ value: 'règle', tier: 'rules' });
    expect(complete).not.toHaveBeenCalled();
  });

  it("n'appelle pas l'IA sans autorisation", async () => {
    const { complete, resolver } = makeAI();
    const chain = new ResolverChain<string, string>().use(resolver);
    expect(await chain.resolve('inconnu')).toBeNull();
    expect(complete).not.toHaveBeenCalled();
  });

  it("appelle l'IA en dernier recours puis met en cache", async () => {
    const { complete, resolver } = makeAI();
    const chain = new ResolverChain<string, string>()
      .use(resolver)
      .use({ id: 'faible', tier: 'heuristic', resolve: () => ({ value: 'devinette', confidence: 0.2 }) });
    const r1 = await chain.resolve('inconnu', { allowAI: true });
    expect(r1).toMatchObject({ value: 'ia', tier: 'ai', cached: false });
    const r2 = await chain.resolve('inconnu', { allowAI: true });
    expect(r2?.cached).toBe(true);
    expect(complete).toHaveBeenCalledTimes(1);
  });

  it('passe au niveau suivant si un niveau échoue', async () => {
    const chain = new ResolverChain<string, string>()
      .use({ id: 'casse', tier: 'rules', resolve: () => { throw new Error('boum'); } })
      .use({ id: 'kb', tier: 'knowledge', resolve: () => ({ value: 'kb', confidence: 0.9 }) });
    expect((await chain.resolve('x'))?.resolvedBy).toBe('kb');
  });
});

describe('LRUCache', () => {
  it('évince le moins récemment utilisé', () => {
    const c = new LRUCache<string, number>(2);
    c.set('a', 1).set('b', 2);
    c.get('a');
    c.set('c', 3);
    expect(c.has('b')).toBe(false);
    expect(c.has('a')).toBe(true);
  });
});
