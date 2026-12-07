import { readJson } from '@nx/devkit';
import { createServerTestTree, readFile } from '../../utils/server-testing';
import { schemasGenerator } from './generator';

describe('schemas generator', { timeout: 120_000 }, () => {
  it('creates the shared Zod package under the project scope', async () => {
    const tree = createServerTestTree({ name: 'demo', api: true });
    await schemasGenerator(tree, { skipFormat: true });

    const pkg = readJson(tree, 'packages/schemas/package.json');
    expect(pkg.name).toBe('@demo/schemas');
    expect(pkg.nx.tags).toEqual(['scope:shared', 'type:lib']);
    expect(pkg.exports['.']['@demo/source']).toBe('./src/index.ts');
    expect(pkg.dependencies.zod).toMatch(/^\^\d/);

    expect(readFile(tree, 'packages/schemas/src/index.ts')).toContain(
      './lib/item.js',
    );
    expect(readFile(tree, 'packages/schemas/src/lib/api-error.ts')).toContain(
      'apiErrorSchema',
    );
    expect(
      readJson(tree, 'tsconfig.base.json').compilerOptions.customConditions,
    ).toContain('@demo/source');
    expect(readFile(tree, 'packages/schemas/vitest.config.mts')).toContain(
      "conditions: ['@demo/source']",
    );
    expect(readFile(tree, 'docs/development/scaffold-commands.md')).toContain(
      'blueprint:schemas',
    );
  });

  it('refuses to run without an API', async () => {
    const tree = createServerTestTree({ name: 'site', marketing: true });
    await expect(schemasGenerator(tree, { skipFormat: true })).rejects.toThrow(
      /needs an API/,
    );
  });
});
