import { describe, expect, it } from 'vitest';
import { containsSecret, redact } from '../src/secrets.ts';

describe('détection des secrets', () => {
  it('repère les clés connues et les affectations', () => {
    expect(containsSecret('AIzaSyA1234567890abcdefghijklmnopqrstuv')).toBe(true);
    expect(containsSecret('ghp_abcdefghijklmnopqrstuvwxyz0123456789')).toBe(true);
    expect(containsSecret('secret: hunter2hunter2')).toBe(true);
    expect(redact('token="abcd1234efgh"')).toBe('token=[masqué]');
  });
  it('ne prend pas une référence de secret pour un secret', () => {
    expect(containsSecret('secret://forge/projet/api-key')).toBe(false);
    expect(containsSecret('{"ref":"secret://hope/app/token"}')).toBe(false);
  });
});
