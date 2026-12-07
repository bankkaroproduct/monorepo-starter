import {
  formatFiles,
  generateFiles,
  installPackagesTask,
  joinPathFragments,
  updateJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/js';
import * as path from 'path';
import { hasMobile, readManifest } from '../../utils/manifest-file';
import { mobileTailwindVersion, mobileVersions } from '../../versions/mobile';
import {
  addTsReferences,
  ensureSourceCondition,
  setCompilerOptions,
  setPackageDependencies,
  sourceExport,
} from './lib/workspace';

export const TOKENS_ROOT = 'packages/design-system/tokens';
export const NATIVE_ROOT = 'packages/design-system/native';

/** Picks catalog versions by name; fails loudly on a name the catalog does not have. */
export function pickVersions(names: string[]): Record<string, string> {
  return Object.fromEntries(
    names.map((name) => {
      const version =
        name === 'tailwindcss' ? mobileTailwindVersion : mobileVersions[name];
      if (version === undefined) {
        throw new Error(`${name} is missing from src/versions/mobile.ts`);
      }
      return [name, version];
    }),
  );
}

/**
 * What the native design system needs installed to typecheck on its own.
 * It lists the same packages, at the same versions, as `apps/mobile`, so pnpm
 * resolves both to one copy of react-native and of NativeWind's runtime. A
 * second copy would be bundled by Metro alongside the first.
 */
export const NATIVE_UI_PEERS = [
  'nativewind',
  'react',
  'react-native',
  'react-native-reanimated',
  'react-native-safe-area-context',
  'react-native-worklets',
  'tailwindcss',
];

export async function designSystemNativeGenerator(
  tree: Tree,
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  if (!hasMobile(manifest)) {
    throw new Error(
      'The native design system is only generated for projects with a mobile app; blueprint.json has apps.mobile set to false.',
    );
  }
  const { scope } = manifest;

  await libraryGenerator(tree, {
    directory: TOKENS_ROOT,
    name: 'design-system-tokens',
    importPath: `${scope}/design-system-tokens`,
    bundler: 'none',
    unitTestRunner: 'vitest',
    linter: 'eslint',
    tags: 'scope:shared,type:lib',
    useProjectJson: false,
    skipFormat: true,
  });
  await libraryGenerator(tree, {
    directory: NATIVE_ROOT,
    name: 'design-system-native',
    importPath: `${scope}/design-system-native`,
    bundler: 'none',
    unitTestRunner: 'vitest',
    linter: 'eslint',
    tags: 'scope:mobile,type:ui',
    useProjectJson: false,
    skipFormat: true,
  });

  // Replace the placeholder sources the library generator writes.
  for (const root of [TOKENS_ROOT, NATIVE_ROOT]) {
    tree.delete(joinPathFragments(root, 'src/lib'));
    tree.delete(joinPathFragments(root, 'src/index.ts'));
    tree.delete(joinPathFragments(root, 'README.md'));
  }
  const templateOptions = { scope, tmpl: '' };
  generateFiles(
    tree,
    path.join(__dirname, 'files', 'tokens'),
    TOKENS_ROOT,
    templateOptions,
  );
  generateFiles(
    tree,
    path.join(__dirname, 'files', 'native'),
    NATIVE_ROOT,
    templateOptions,
  );

  ensureSourceCondition(tree, scope);

  // Both packages are consumed as TypeScript source by Metro, Tailwind's
  // config loader and Vitest, none of which map `./file.js` to `./file.ts`.
  // Bundler resolution lets the sources use extensionless relative imports.
  const bundlerResolution = { module: 'esnext', moduleResolution: 'bundler' };
  for (const root of [TOKENS_ROOT, NATIVE_ROOT]) {
    for (const file of ['tsconfig.lib.json', 'tsconfig.spec.json']) {
      setCompilerOptions(
        tree,
        joinPathFragments(root, file),
        bundlerResolution,
      );
    }
  }

  // tokens
  updateJson(tree, joinPathFragments(TOKENS_ROOT, 'package.json'), (json) => {
    json.exports = {
      '.': sourceExport(scope),
      './package.json': './package.json',
    };
    return json;
  });

  // native
  updateJson(tree, joinPathFragments(NATIVE_ROOT, 'package.json'), (json) => {
    json.exports = {
      '.': sourceExport(scope),
      './tailwind-preset': sourceExport(scope, './src/tailwind-preset.ts'),
      './package.json': './package.json',
    };
    return json;
  });
  const peers = pickVersions(NATIVE_UI_PEERS);
  setPackageDependencies(
    tree,
    NATIVE_ROOT,
    { [`${scope}/design-system-tokens`]: 'workspace:*' },
    { ...peers, ...pickVersions(['@types/react']) },
    Object.fromEntries(Object.keys(peers).map((name) => [name, '*'])),
  );
  updateJson(
    tree,
    joinPathFragments(NATIVE_ROOT, 'tsconfig.lib.json'),
    (json) => {
      json.compilerOptions.jsx = 'react-jsx';
      json.include = ['src/**/*.ts', 'src/**/*.tsx'];
      return json;
    },
  );
  addTsReferences(tree, joinPathFragments(NATIVE_ROOT, 'tsconfig.lib.json'), [
    '../tokens/tsconfig.lib.json',
  ]);

  await formatFiles(tree);
  return () => installPackagesTask(tree);
}

export default designSystemNativeGenerator;
