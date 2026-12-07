import { writeJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { resolveManifest, type ManifestInput } from '../manifest';
import { MANIFEST_FILE } from './manifest-file';

/**
 * A tree shaped like the workspace `create-nx-workspace --preset=ts --pm=pnpm` produces
 * (pnpm workspaces, TypeScript project references, the `@org/source` condition), with
 * the manifest the preset generator would have written. Used by the web generator specs.
 */
export function createWebWorkspaceTree(input: ManifestInput): Tree {
  const tree = createTreeWithEmptyWorkspace();

  writeJson(tree, 'package.json', {
    name: '@org/source',
    version: '0.0.0',
    private: true,
    scripts: {},
    dependencies: {},
    devDependencies: {},
  });
  tree.write(
    'pnpm-workspace.yaml',
    "packages:\n  - 'apps/*'\n  - 'packages/*'\n  - 'packages/design-system/*'\n",
  );
  writeJson(tree, 'tsconfig.base.json', {
    compilerOptions: {
      composite: true,
      declarationMap: true,
      emitDeclarationOnly: true,
      importHelpers: true,
      isolatedModules: true,
      lib: ['es2022'],
      module: 'nodenext',
      moduleResolution: 'nodenext',
      noEmitOnError: true,
      skipLibCheck: true,
      strict: true,
      target: 'es2022',
      customConditions: ['@org/source'],
    },
  });
  writeJson(tree, 'tsconfig.json', {
    extends: './tsconfig.base.json',
    compileOnSave: false,
    files: [],
    references: [],
  });
  writeJson(tree, 'nx.json', {
    namedInputs: {
      default: ['{projectRoot}/**/*', 'sharedGlobals'],
      production: ['default'],
      sharedGlobals: [],
    },
    plugins: [
      {
        plugin: '@nx/js/typescript',
        options: {
          typecheck: { targetName: 'typecheck' },
          build: {
            targetName: 'build',
            configName: 'tsconfig.lib.json',
            buildDepsName: 'build-deps',
            watchDepsName: 'watch-deps',
          },
        },
      },
    ],
  });
  writeJson(tree, MANIFEST_FILE, resolveManifest(input));

  return tree;
}
