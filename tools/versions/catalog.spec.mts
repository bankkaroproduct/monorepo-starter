import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  isStable,
  latestStable,
  parseCatalog,
  rewriteCatalog,
  withPrefix,
} from './catalog.mts';

const SOURCE = `/**
 * Dependency versions written into generated projects.
 */
export const toolingVersions: Record<string, string> = {
  prettier: '3.8.1',
  'prettier-plugin-tailwindcss': '^0.7.4', // keep in step with tailwind
  '@scope/pkg.name': '~1.0.0',
};

const unrelated = { prettier: '0.0.0' };
`;

describe('parseCatalog', () => {
  it('reads quoted, unquoted and scoped package names', () => {
    expect(parseCatalog(SOURCE)).toEqual([
      { name: 'prettier', spec: '3.8.1' },
      { name: 'prettier-plugin-tailwindcss', spec: '^0.7.4' },
      { name: '@scope/pkg.name', spec: '~1.0.0' },
    ]);
  });

  it('returns nothing for an empty catalog', () => {
    expect(
      parseCatalog('export const webVersions: Record<string, string> = {};\n'),
    ).toEqual([]);
  });
});

describe('rewriteCatalog', () => {
  it('changes only the listed versions inside the catalog object', () => {
    const next = rewriteCatalog(
      SOURCE,
      new Map([
        ['prettier', '3.10.2'],
        ['prettier-plugin-tailwindcss', '^0.8.1'],
      ]),
    );
    expect(next).toContain("  prettier: '3.10.2',");
    expect(next).toContain(
      "  'prettier-plugin-tailwindcss': '^0.8.1', // keep in step with tailwind",
    );
    expect(next).toContain("  '@scope/pkg.name': '~1.0.0',");
    expect(next).toContain("const unrelated = { prettier: '0.0.0' };");
    expect(next.split('\n').length).toBe(SOURCE.split('\n').length);
  });

  it('is a no-op without updates', () => {
    expect(rewriteCatalog(SOURCE, new Map())).toBe(SOURCE);
  });
});

describe('latestStable', () => {
  it('uses the latest tag when it is a stable release', () => {
    expect(latestStable('3.10.2', ['3.10.2', '4.0.0-alpha.13'])).toBe('3.10.2');
  });

  it('skips a prerelease latest tag for the highest stable version', () => {
    expect(
      latestStable('5.0.0-rc.1', ['4.9.0', '4.10.0', '4.2.0', '5.0.0-rc.1']),
    ).toBe('4.10.0');
  });

  it('returns undefined when nothing stable exists', () => {
    expect(latestStable('1.0.0-beta.1', ['1.0.0-beta.1'])).toBeUndefined();
    expect(latestStable(undefined, [])).toBeUndefined();
  });
});

describe('version helpers', () => {
  it('recognises stable versions', () => {
    expect(isStable('1.2.3')).toBe(true);
    expect(isStable('1.2.3-rc.1')).toBe(false);
    expect(isStable('1.2.3+build')).toBe(false);
  });

  it('compares numerically', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(compareVersions('2.0.0', '2.0.0')).toBe(0);
  });

  it('keeps the range prefix', () => {
    expect(withPrefix('^1.0.0', '2.0.0')).toBe('^2.0.0');
    expect(withPrefix('~1.0.0', '1.0.5')).toBe('~1.0.5');
    expect(withPrefix('1.0.0', '2.0.0')).toBe('2.0.0');
  });
});
