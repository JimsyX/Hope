import { describe, expect, it } from 'vitest';
import { bumpVersion, compareVersions, diffVersions, isValidRange, maxSatisfying, parseVersion, satisfies } from '../src/semver.ts';

describe('semver', () => {
  it('analyse et compare', () => {
    expect(parseVersion('1.2.3-beta.2')).toEqual({ major: 1, minor: 2, patch: 3, prerelease: ['beta', 2] });
    expect(parseVersion('1.2')).toBeNull();
    expect(compareVersions('1.0.0', '1.0.1')).toBe(-1);
    expect(compareVersions('2.0.0', '1.9.9')).toBe(1);
    expect(compareVersions('1.0.0-beta.1', '1.0.0')).toBe(-1);
    expect(compareVersions('1.0.0-beta.2', '1.0.0-beta.10')).toBe(-1);
    expect(compareVersions('1.0.0-alpha', '1.0.0-beta')).toBe(-1);
  });

  it('incrémente', () => {
    expect(bumpVersion('1.2.3', 'major')).toBe('2.0.0');
    expect(bumpVersion('1.2.3', 'minor')).toBe('1.3.0');
    expect(bumpVersion('1.2.3', 'patch')).toBe('1.2.4');
    expect(bumpVersion('1.2.3', 'prerelease')).toBe('1.2.4-beta.0');
    expect(bumpVersion('1.2.4-beta.0', 'prerelease')).toBe('1.2.4-beta.1');
    expect(bumpVersion('1.2.4-beta.1', 'patch')).toBe('1.2.4');
    expect(diffVersions('1.2.3', '2.0.0')).toBe('major');
    expect(diffVersions('1.2.3', '1.2.3')).toBeNull();
  });

  it('évalue les plages', () => {
    expect(satisfies('1.4.0', '^1.2.0')).toBe(true);
    expect(satisfies('2.0.0', '^1.2.0')).toBe(false);
    expect(satisfies('0.2.5', '^0.2.1')).toBe(true);
    expect(satisfies('0.3.0', '^0.2.1')).toBe(false);
    expect(satisfies('1.2.9', '~1.2.0')).toBe(true);
    expect(satisfies('1.3.0', '~1.2.0')).toBe(false);
    expect(satisfies('1.5.0', '>=1.0.0 <2.0.0')).toBe(true);
    expect(satisfies('1.5.0', '>= 1.0.0 < 1.5.0')).toBe(false);
    expect(satisfies('3.1.0', '1.x || 3.x')).toBe(true);
    expect(satisfies('9.9.9', '*')).toBe(true);
    expect(satisfies('1.2.3', '1.2.3')).toBe(true);
    expect(satisfies('1.3.0-beta.1', '^1.2.0')).toBe(false);
    expect(satisfies('1.3.0-beta.1', '^1.2.0', true)).toBe(true);
    expect(maxSatisfying(['1.0.0', '1.5.0', '2.0.0'], '^1.0.0')).toBe('1.5.0');
  });
});

describe('isValidRange', () => {
  it('accepte les plages comprises par le moteur', () => {
    for (const r of ['^1.0.0', '~0.3', '>=1.2.0 <2.0.0', '1.x', '*', '^1.0.0 || ^2.0.0', '0.3.0-beta.1']) {
      expect(isValidRange(r)).toBe(true);
    }
  });
  it('refuse les plages illisibles', () => {
    for (const r of ['', '   ', 'latest', '^abc', '>= deux']) expect(isValidRange(r)).toBe(false);
  });
});
