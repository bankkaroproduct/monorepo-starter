import { updateJson, writeJson, type Tree } from '@nx/devkit';
import { createTreeWithEmptyWorkspace } from '@nx/devkit/testing';
import { resolveManifest, type ManifestInput } from '../../../manifest';
import { MANIFEST_FILE } from '../../../utils/manifest-file';

/**
 * A tree shaped like the workspace `create-nx-workspace --preset=ts` and the
 * preset generator leave behind: pnpm workspaces, TypeScript project
 * references and a manifest. Spec helper only.
 */
export function createBlueprintWorkspace(input: ManifestInput): Tree {
  const tree = createTreeWithEmptyWorkspace();
  const manifest = resolveManifest(input);

  writeJson(tree, MANIFEST_FILE, manifest);
  updateJson(tree, 'package.json', (json) => {
    json.packageManager = 'pnpm@10.28.1';
    json.workspaces = ['apps/*', 'packages/*', 'packages/design-system/*'];
    return json;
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
      module: 'nodenext',
      moduleResolution: 'nodenext',
      strict: true,
      customConditions: [`${manifest.scope}/source`],
    },
  });
  writeJson(tree, 'tsconfig.json', {
    extends: './tsconfig.base.json',
    compileOnSave: false,
    files: [],
    references: [],
  });
  updateJson(tree, 'nx.json', (json) => {
    json.plugins = [
      {
        plugin: '@nx/js/typescript',
        options: {
          typecheck: { targetName: 'typecheck' },
          build: { targetName: 'build', configName: 'tsconfig.lib.json' },
        },
      },
    ];
    return json;
  });
  tree.write('.gitignore', 'node_modules\n');
  // Format with Prettier, as generated workspaces do; the empty test
  // workspace defaults to oxfmt, which Nx would download.
  tree.delete('.oxfmtrc.json');
  tree.write('.prettierrc', '{ "singleQuote": true }\n');
  tree.write('.nvmrc', '24.3.0\n');
  return tree;
}
