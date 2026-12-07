import { readJson, writeJson, type Tree } from '@nx/devkit';

import { createWebWorkspaceTree } from '../../utils/web-testing';
import { webVersions } from '../../versions/web';
import { apiClientGenerator, OPENAPI_FILE } from './generator';

// The Nx generators these build on take several seconds each.
vi.setConfig({ testTimeout: 180_000, hookTimeout: 180_000 });

describe('api-client generator', () => {
  let tree: Tree;

  beforeAll(async () => {
    tree = createWebWorkspaceTree({ name: 'example', platform: true });
    tree.write(
      '.github/workflows/ci.yml',
      'jobs:\n  main:\n    steps:\n      - run: pnpm nx affected -t lint typecheck test build\n',
    );
    await apiClientGenerator(tree);
  });

  it('creates the package with the source condition, tags and peer dependency', async () => {
    const pkg = readJson(tree, 'packages/api-client/package.json');
    expect(pkg.name).toBe('@example/api-client');
    expect(pkg.exports['.']['@example/source']).toBe('./src/index.ts');
    expect(pkg.nx.tags).toEqual(['scope:shared', 'type:lib']);
    expect(pkg.peerDependencies['@tanstack/react-query']).toBe('^5.0.0');

    expect(
      readJson(tree, 'tsconfig.base.json').compilerOptions.customConditions,
    ).toEqual(['@example/source']);
    expect(readJson(tree, 'package.json').name).toBe('@example/source');
  });

  it('writes the Orval config for React Query hooks with the fetch mutator', async () => {
    const orval = tree.read('orval.config.ts', 'utf-8');
    expect(orval).toContain("mode: 'tags-split'");
    expect(orval).toContain("client: 'react-query'");
    expect(orval).toContain("httpClient: 'fetch'");
    expect(orval).toContain("name: 'customFetch'");
    expect(orval).toContain("target: './packages/api-client/src/generated'");

    const mutator = tree.read('packages/api-client/src/mutator.ts', 'utf-8');
    expect(mutator).toContain('export function configureApiClient');
    expect(mutator).toContain('export async function customFetch');
    expect(mutator).toContain('export class ApiError');
    expect(mutator).toContain('getToken?:');
    expect(mutator).toContain('onUnauthorized?:');
    // Usable in React Native: nothing from the DOM.
    expect(mutator).not.toMatch(/\b(window|document|localStorage)\b/);

    const index = tree.read('packages/api-client/src/index.ts', 'utf-8');
    expect(index).toContain("export * from './generated/index.js';");
    expect(tree.exists('packages/api-client/src/lib')).toBe(false);
  });

  it('writes a placeholder OpenAPI document with the liveness route', async () => {
    const spec = readJson(tree, OPENAPI_FILE);
    expect(Object.keys(spec.paths)).toEqual(['/health/live']);
    expect(spec.paths['/health/live'].get.operationId).toBe('live');
  });

  it('keeps an OpenAPI document that is already there', async () => {
    const tree = createWebWorkspaceTree({ name: 'example', platform: true });
    writeJson(tree, OPENAPI_FILE, { openapi: '3.0.0', paths: { '/v1/a': {} } });

    await apiClientGenerator(tree);

    expect(Object.keys(readJson(tree, OPENAPI_FILE).paths)).toEqual(['/v1/a']);
  });

  it('adds the generate and check scripts and pinned root dependencies', async () => {
    const root = readJson(tree, 'package.json');
    expect(root.scripts['api-client:generate']).toBe(
      'node packages/api-client/scripts/generate.mjs',
    );
    expect(root.scripts['api-client:check']).toBe(
      'node packages/api-client/scripts/generate.mjs --check',
    );
    expect(root.devDependencies.orval).toBe(webVersions.orval);
    expect(root.dependencies['@tanstack/react-query']).toBe(
      webVersions['@tanstack/react-query'],
    );
    expect(root.devDependencies.vitest).toBe(webVersions.vitest);
    expect(tree.exists('packages/api-client/scripts/generate.mjs')).toBe(true);
  });

  it('does not lint generated code', async () => {
    expect(
      tree.read('packages/api-client/eslint.config.mjs', 'utf-8'),
    ).toContain("'src/generated/**'");
  });

  it('adds the freshness check to the CI workflow once', () => {
    const workflow = tree.read('.github/workflows/ci.yml', 'utf-8') ?? '';
    expect(workflow.endsWith('      - run: pnpm api-client:check\n')).toBe(
      true,
    );
    expect(workflow.match(/api-client:check/g)).toHaveLength(1);
  });
});
