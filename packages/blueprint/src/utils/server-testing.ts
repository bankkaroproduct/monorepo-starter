import { updateJson, writeJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { resolveManifest, type ManifestInput } from '../manifest';
import { MANIFEST_FILE } from './manifest-file';

/**
 * A tree shaped like `create-nx-workspace --preset=ts --pm=pnpm` after the
 * preset generator ran: TypeScript project references, package-manager
 * workspaces and a `blueprint.json`. The Nx generators the server generators
 * build on only produce their package.json-based output in this setup.
 */
export function createServerTestTree(input: ManifestInput): Tree {
  const tree = createTreeWithEmptyWorkspace({
    // As create-nx-workspace --formatter=prettier leaves it. The default would
    // make the Nx generators download another formatter.
    formatter: 'prettier',
  });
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
  const workspaces = ['apps/*', 'libs/platform/*', 'packages/*'];
  tree.write(
    'pnpm-workspace.yaml',
    `packages:\n${workspaces.map((glob) => `  - '${glob}'`).join('\n')}\n`,
  );
  updateJson(tree, 'package.json', (json) => ({
    ...json,
    name: '@org/source',
    workspaces,
  }));
  tree.write(
    'docs/development/scaffold-commands.md',
    '# Scaffold commands\n\n```sh\n```\n',
  );
  writeJson(tree, MANIFEST_FILE, resolveManifest(input));
  return tree;
}

/** A project file as text; fails the test with the path when it is missing. */
export function readFile(tree: Tree, file: string): string {
  const content = tree.read(file, 'utf-8');
  if (content === null) throw new Error(`${file} was not generated`);
  return content;
}
