import { describe, it, expect } from 'vitest';
import { checkCaller, parseRelayRequest, MAX_BODY_BYTES } from '../server/relay-policy';

describe('relais IA de Hope — appelant', () => {
  const base = { host: 'localhost:3000', origin: undefined, allowRemote: false };
  it('accepte la machine locale', () => {
    expect(checkCaller({ ...base, remoteAddress: '127.0.0.1' }).ok).toBe(true);
    expect(checkCaller({ ...base, remoteAddress: '::1' }).ok).toBe(true);
  });
  it('refuse une autre machine du réseau', () => {
    expect(checkCaller({ ...base, remoteAddress: '192.168.1.20' }).ok).toBe(false);
  });
  it('refuse un autre site ouvert dans le navigateur', () => {
    expect(checkCaller({ ...base, remoteAddress: '127.0.0.1', origin: 'https://evil.example' }).ok).toBe(false);
    expect(checkCaller({ ...base, remoteAddress: '127.0.0.1', origin: 'http://localhost:3000' }).ok).toBe(true);
  });
});

describe('relais IA de Hope — requête', () => {
  const ok = { model: 'gemini-3-flash-preview', contents: 'Bonjour', config: { systemInstruction: 'x' } };
  it('accepte une requête attendue', () => {
    expect(parseRelayRequest(JSON.stringify(ok)).ok).toBe(true);
  });
  it('refuse un modèle non autorisé', () => {
    expect(parseRelayRequest(JSON.stringify({ ...ok, model: 'autre' })).ok).toBe(false);
  });
  it('refuse les options non prévues (outils, etc.)', () => {
    expect(parseRelayRequest(JSON.stringify({ ...ok, config: { tools: [] } })).ok).toBe(false);
  });
  it('refuse le JSON invalide et les requêtes trop grandes', () => {
    expect(parseRelayRequest('{').ok).toBe(false);
    expect(parseRelayRequest(JSON.stringify({ ...ok, contents: 'a'.repeat(MAX_BODY_BYTES) })).ok).toBe(false);
  });
});
