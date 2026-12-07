import {
  formatFiles,
  generateFiles,
  installPackagesTask,
  runTasksInSerial,
  updateJson,
  type GeneratorCallback,
  type Tree,
} from '@nx/devkit';
import { libraryGenerator } from '@nx/react';
import { configurationGenerator as storybookConfigurationGenerator } from '@nx/storybook';
import * as path from 'path';
import { readManifest } from '../../utils/manifest-file';
import {
  DESIGN_SYSTEM_ROOT,
  OUT_TSC_IGNORE,
  ensureSourceCondition,
  patchFile,
  pinDeclaredDependencies,
  setDependencies,
  sourceCondition,
} from '../../utils/web-workspace';
import { webVersions } from '../../versions/web';
import type { DesignSystemWebGeneratorSchema } from './schema';

function major(name: string): string {
  return webVersions[name].split('.')[0];
}

export async function designSystemWebGenerator(
  tree: Tree,
  options: DesignSystemWebGeneratorSchema = {},
): Promise<GeneratorCallback> {
  const manifest = readManifest(tree);
  const condition = sourceCondition(manifest);
  const importPath = `${manifest.scope}/design-system`;
  const tasks: GeneratorCallback[] = [];

  ensureSourceCondition(tree, manifest);

  tasks.push(
    await libraryGenerator(tree, {
      directory: DESIGN_SYSTEM_ROOT,
      name: 'design-system',
      importPath,
      bundler: 'vite',
      compiler: 'swc',
      linter: 'eslint',
      unitTestRunner: 'vitest',
      style: 'css',
      component: false,
      tags: 'scope:web,type:ui',
      useProjectJson: false,
      skipFormat: true,
    }),
  );
  tasks.push(
    await storybookConfigurationGenerator(tree, {
      project: 'design-system',
      uiFramework: '@storybook/react-vite',
      interactionTests: false,
      tsConfiguration: true,
      linter: 'eslint',
      skipFormat: true,
    }),
  );

  // Nx writes some files unformatted; format them so the edits below find their anchors.
  await formatFiles(tree);

  // The Nx Storybook config is replaced by the templates below (Tailwind entry, story glob).
  tree.delete(`${DESIGN_SYSTEM_ROOT}/.storybook/preview.ts`);
  generateFiles(tree, path.join(__dirname, 'files'), DESIGN_SYSTEM_ROOT, {
    ...manifest,
    importPath,
    tmpl: '',
  });

  // Tailwind runs in the library's Vite config, which Storybook shares; every bare
  // import stays external so the consuming app resolves and dedupes it.
  patchFile(tree, `${DESIGN_SYSTEM_ROOT}/vite.config.mts`, [
    [
      "import dts from 'vite-plugin-dts';",
      "import tailwindcss from '@tailwindcss/vite';\nimport dts from 'vite-plugin-dts';",
    ],
    ['    react(),\n', '    react(),\n    tailwindcss(),\n'],
    [
      "external: ['react', 'react-dom', 'react/jsx-runtime'],",
      "external: (id: string) =>\n        !id.startsWith('.') && !path.isAbsolute(id) && !id.startsWith('\\0'),",
    ],
  ]);

  // Stories are typechecked by tsconfig.storybook.json, which needs the DOM and the preview file.
  updateJson(tree, `${DESIGN_SYSTEM_ROOT}/tsconfig.storybook.json`, (json) => {
    json.compilerOptions.lib = ['es2022', 'dom', 'dom.iterable'];
    json.include = [...new Set([...json.include, '.storybook/*.tsx'])];
    return json;
  });
  updateJson(tree, `${DESIGN_SYSTEM_ROOT}/tsconfig.lib.json`, (json) => {
    json.compilerOptions.lib = ['es2022', 'dom', 'dom.iterable'];
    return json;
  });
  patchFile(tree, `${DESIGN_SYSTEM_ROOT}/eslint.config.mjs`, [
    [OUT_TSC_IGNORE, "ignores: ['**/out-tsc', '**/storybook-static']"],
  ]);

  updateJson(tree, `${DESIGN_SYSTEM_ROOT}/package.json`, (json) => {
    json.private = true;
    json.description =
      "The project's design system: Tailwind theme tokens, and every UI component and icon its web apps use.";
    json.sideEffects = ['**/*.css'];
    json.exports = {
      './package.json': './package.json',
      '.': {
        [condition]: './src/index.ts',
        types: './dist/index.d.ts',
        import: './dist/index.js',
        default: './dist/index.js',
      },
      './styles.css': './src/styles/styles.css',
      './theme.css': './src/styles/theme.css',
    };
    json.peerDependencies = {
      react: `^${major('react')}.0.0`,
      'react-dom': `^${major('react-dom')}.0.0`,
      tailwindcss: `^${major('tailwindcss')}.0.0`,
    };
    return json;
  });
  setDependencies(tree, `${DESIGN_SYSTEM_ROOT}/package.json`, [
    'clsx',
    'tailwind-merge',
  ]);

  pinDeclaredDependencies(tree, 'package.json');
  setDependencies(
    tree,
    'package.json',
    ['react', 'react-dom', 'clsx', 'tailwind-merge', 'tailwindcss'],
    [
      '@tailwindcss/vite',
      '@storybook/react',
      '@storybook/react-vite',
      'storybook',
      '@types/react',
      '@types/react-dom',
    ],
  );

  if (!tree.exists('.gitignore')) {
    tree.write('.gitignore', 'storybook-static\n');
  } else {
    const gitignore = tree.read('.gitignore', 'utf-8') ?? '';
    if (!gitignore.includes('storybook-static')) {
      tree.write('.gitignore', `${gitignore.trimEnd()}\nstorybook-static\n`);
    }
  }

  if (!options.skipFormat) {
    await formatFiles(tree);
  }
  // Workspace packages are linked by the install, even when the root package.json did not change.
  tasks.push(() => installPackagesTask(tree, true));
  return runTasksInSerial(...tasks);
}

export default designSystemWebGenerator;
